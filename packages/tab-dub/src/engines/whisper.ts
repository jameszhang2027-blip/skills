/** Whisper ASR engine — inference runs in a Web Worker (src/engines/asr.worker.ts)
 *  so the main thread stays responsive (spinner animates, UI never freezes). */
import { recordModelUsage, getModelSourceId, workerBaseFor, type ModelSourceId } from './modelsBase'
import { tNow, getLang } from '../i18n/index'

export interface AsrSegment {
  start: number
  end: number
  text: string
  confidence?: number
}

export interface AsrProgress {
  message: string
  progress: number // 0..1, -1 indeterminate
}

export type WhisperSize = 'whisper-base' | 'whisper-small'

let worker: Worker | null = null

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./asr.worker.ts', import.meta.url), { type: 'module' })
  }
  return worker
}

/**
 * Transcribe 16k mono Float32 PCM audio. The PCM buffer is transferred to the
 * worker (detached afterwards — caller must not reuse it).
 * Chunked >30s windows with overlap; sentence timestamps from the pipeline.
 */
export function transcribe(
  audioF32: Float32Array,
  sampleRate: number,
  opts: { size?: WhisperSize; language?: string; onProgress?: (p: AsrProgress) => void } = {},
): Promise<AsrSegment[]> {
  return new Promise((resolve, reject) => {
    const w = getWorker()
    const onMsg = (e: MessageEvent) => {
      const d = e.data
      if (d?.type === 'model-loaded' && d.dir && d.url) {
        recordModelUsage(d.dir, d.url) // "current models come from here, last used X ago"
        return
      }
      if (d?.type === 'progress') {
        opts.onProgress?.(d.progress as AsrProgress)
      } else if (d?.type === 'done') {
        cleanup()
        resolve(d.segments as AsrSegment[])
      } else if (d?.type === 'error') {
        cleanup()
        reject(new Error(d.message))
      }
    }
    const onErr = () => {
      cleanup()
      reject(new Error(tNow('识别 worker 崩溃，请刷新重试')))
    }
    const cleanup = () => {
      w.removeEventListener('message', onMsg)
      w.removeEventListener('error', onErr)
    }
    w.addEventListener('message', onMsg)
    w.addEventListener('error', onErr)
    w.postMessage(
      // source + its effective base + locale ride on the message — workers have no localStorage
      { type: 'transcribe', pcm: audioF32, sampleRate, size: opts.size ?? 'whisper-base', language: opts.language ?? 'auto', source: getModelSourceId() as ModelSourceId, base: workerBaseFor(getModelSourceId()), locale: getLang() },
      [audioF32.buffer], // transfer, zero-copy
    )
  })
}

/**
 * Background-speech suppression (two-speaker mixes: foreground speaker is loud,
 * background chatter / room noise is much quieter). Energy gate on 30 ms windows:
 * when the loud/quiet split is clear (p95 ≥ 5× p20), windows near the noise floor
 * are zeroed so Whisper only sees the foreground speaker. Conservative — no-op
 * on uniform-level recordings.
 */
export function suppressBackground(pcm: Float32Array, sampleRate = 16000): Float32Array {
  const WIN = Math.floor(sampleRate * 0.03) // 30 ms
  const n = Math.floor(pcm.length / WIN)
  if (n < 20) return pcm
  const rms = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let j = i * WIN; j < (i + 1) * WIN; j++) s += pcm[j] * pcm[j]
    rms[i] = Math.sqrt(s / WIN)
  }
  const sorted = Float32Array.from(rms).sort()
  const p20 = sorted[Math.floor(n * 0.2)]
  const p95 = sorted[Math.floor(n * 0.95)]
  if (p20 <= 1e-5 || p95 / p20 < 5) return pcm // no clear fg/bg separation → leave as-is
  const thr = p20 * 2.2
  const out = pcm.slice()
  let gated = 0
  let i = 0
  while (i < n) {
    if (rms[i] >= thr) { i++; continue }
    let j = i
    while (j < n && rms[j] < thr) j++
    for (let w = i; w < j; w++) out.fill(0, w * WIN, (w + 1) * WIN)
    // 1-window soft fades at both edges to avoid clicks
    if (i > 0) { const s = i * WIN; for (let k = 0; k < WIN; k++) out[s + k] *= k / WIN }
    if (j < n) { const s = j * WIN; for (let k = 0; k < WIN; k++) out[s + k] *= 1 - k / WIN }
    gated += j - i
    i = j
  }
  const pct = Math.round((gated / n) * 100)
  if (pct > 0) console.log(`[tabdub-asr] background gate: suppressed ${pct}% of windows (thr=${thr.toFixed(4)})`)
  return out
}

/** decode any media file to 16kHz mono Float32 via WebAudio (main thread — fast & async) */
export async function decodeToPcm16k(file: Blob): Promise<Float32Array> {
  const buf = await file.arrayBuffer()
  const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext
  const ctx = new AC({ sampleRate: 16000 })
  const audio = await ctx.decodeAudioData(buf)
  await ctx.close()
  // mono mixdown
  const ch = audio.numberOfChannels
  const out = new Float32Array(audio.length)
  for (let c = 0; c < ch; c++) {
    const data = audio.getChannelData(c)
    for (let i = 0; i < audio.length; i++) out[i] += data[i] / ch
  }
  // peak normalization (plan §8 risk#4 mitigation): faint audio (e.g. quiet screencasts)
  // makes Whisper hallucinate. Boost peak to -1 dBFS, gain capped at 20x to avoid
  // amplifying pure noise floor.
  let peak = 0
  for (let i = 0; i < out.length; i += 4) peak = Math.max(peak, Math.abs(out[i]))
  if (peak > 1e-4 && peak < 0.89) {
    const gain = Math.min(0.89 / peak, 20)
    for (let i = 0; i < out.length; i++) out[i] *= gain
    console.log(`[tabdub-asr] normalized: peak ${peak.toFixed(4)} → gain x${gain.toFixed(2)}`)
  }
  // background-speech / noise gate (quieter second voice, room chatter)
  return suppressBackground(out, 16000)
}
