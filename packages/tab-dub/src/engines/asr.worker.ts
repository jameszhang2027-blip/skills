/** ASR worker: Whisper inference off the main thread (fix: UI froze during 识别中).
 *  Receives { type:'transcribe', pcm: Float32Array, sampleRate, size, language },
 *  posts { type:'progress', progress } / { type:'done', segments } / { type:'error', message }. */
import { pipeline, env } from '@huggingface/transformers'
import type { AsrSegment, AsrProgress } from './whisper'
import { resolveModelDirIn, ORT_BASE, type ModelSourceId } from './modelsBase'

// Model source resolves at RUNTIME (per transcribe message) — the user can
// switch between 本站内置 / hf-mirror.com / huggingface.co / 自定义 in the
// app's model-settings page. ORT runtime wasm always comes same-origin (/ort/).
if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = ORT_BASE

interface AsrSegmentInternal {
  start: number
  end: number
  text: string
}

let asr: any = null
let loadedKey = ''
/** which model source the MAIN THREAD currently has selected (workers have no
 *  localStorage — the source + its effective base ride along with every message) */
let mainSource: ModelSourceId = 'local'
/** effective base for that source (proxy domain / custom base) — '' = defaults */
let mainBase = ''
/** UI locale for user-facing progress/error strings (workers have no localStorage) */
let locale: 'zh' | 'en' = 'zh'
/** tiny message map (zh keys → en); mirrors the main i18n dictionary, kept local
 *  because workers cannot import the React context module */
const M: Record<string, string> = {
  '加载 {size} 模型…': 'Loading the {size} model…',
  '加载模型 {file}': 'Loading model {file}',
  '模型就绪': 'Model ready',
  '识别中…': 'Transcribing…',
  '识别中 {i}/{n} 段': 'Transcribing {i}/{n}',
  '模型下载失败（{host}）。请到侧栏「模型与网络设置」更换模型来源，或检查网络后重试。（{msg}）':
    'Model download failed ({host}). Switch the model source in "Model & network settings" in the sidebar, or check your network and retry. ({msg})',
  '模型加载失败：{msg}': 'Model load failed: {msg}',
}
function L(key: string, params?: Record<string, string | number>): string {
  let s = locale === 'en' ? (M[key] ?? key) : key
  if (params) s = s.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`))
  return s
}

async function getPipeline(size: string, onProgress: (p: AsrProgress) => void) {
  // source may have changed since the last load → key includes it; a switch
  // after a cached load re-uses the browser HTTP cache transparently
  const modelDir = resolveModelDirIn(mainSource, size as 'whisper-small' | 'whisper-base', mainBase)
  const key = `${modelDir}|${size}`
  if (asr && loadedKey === key) return asr
  onProgress({ message: L('加载 {size} 模型…', { size }), progress: -1 })
  // wasm q8: accurate and near-real-time for whisper-base/small (WebGPU+q8 garbles on some setups)
  try {
    asr = await pipeline('automatic-speech-recognition', modelDir, {
      device: 'wasm',
      dtype: 'q8',
      progress_callback: (info: any) => {
        if (info?.status === 'progress' && typeof info.progress === 'number') {
          onProgress({ message: L('加载模型 {file}', { file: info.file ?? '' }), progress: info.progress / 100 })
        }
      },
    } as any)
  } catch (e) {
    asr = null
    const msg = String((e as Error)?.message ?? e)
    if (modelDir.startsWith('http')) {
      throw new Error(
        L('模型下载失败（{host}）。请到侧栏「模型与网络设置」更换模型来源，或检查网络后重试。（{msg}）', { host: modelDir.split('/')[2], msg: msg.slice(0, 120) }),
      )
    }
    throw new Error(L('模型加载失败：{msg}', { msg: msg.slice(0, 160) }))
  }
  loadedKey = key
  onProgress({ message: L('模型就绪'), progress: 1 })
  // report success → main thread records (dir, url, time) for the settings page
  ;(self as any).postMessage({ type: 'model-loaded', dir: size, url: modelDir })
  return asr
}

function rms(d: Float32Array): number {
  let sum = 0
  for (let i = 0; i < d.length; i += 16) sum += d[i] * d[i]
  return Math.sqrt(sum / (d.length / 16))
}

self.onmessage = async (e: MessageEvent) => {
  const d = e.data
  if (d?.type !== 'transcribe') return
  // the selected model source + effective base ride on every message — workers
  // have no localStorage, so this is the ONLY way they learn about a switch
  if (d.source) mainSource = d.source as ModelSourceId
  if (typeof d.base === 'string') mainBase = d.base
  if (d.locale === 'zh' || d.locale === 'en') locale = d.locale
  const onProgress = (p: AsrProgress) => (self as any).postMessage({ type: 'progress', progress: p })
  try {
    const audioF32: Float32Array = d.pcm
    const sampleRate: number = d.sampleRate
    const pipe = await getPipeline(d.size ?? 'whisper-base', onProgress)
    const language: string = d.language ?? 'auto' // 'auto' → let Whisper detect zh/en by itself
    const task = 'transcribe'

    onProgress({ message: L('识别中…'), progress: 0 })
    const CHUNK = 30 * sampleRate
    const OVERLAP = 1 * sampleRate
    const chunks: { start: number; data: Float32Array }[] = []
    if (audioF32.length <= CHUNK + OVERLAP) {
      chunks.push({ start: 0, data: audioF32 })
    } else {
      let pos = 0
      while (pos < audioF32.length) {
        const end = Math.min(pos + CHUNK, audioF32.length)
        chunks.push({ start: pos / sampleRate, data: audioF32.subarray(pos, end) })
        if (end >= audioF32.length) break
        pos = end - OVERLAP
      }
    }

    const out: AsrSegmentInternal[] = []
    for (let ci = 0; ci < chunks.length; ci++) {
      const c = chunks[ci]
      console.log(`[tabdub-asr] chunk ${ci + 1}/${chunks.length}, samples=${c.data.length}, rms=${rms(c.data)}`)
      const res = await pipe(c.data, {
        ...(language !== 'auto' ? { language } : {}),
        task,
        return_timestamps: true,
        chunk_length_s: 30,
        stride_length_s: 5,
      })
      if (res?.chunks) {
        for (const ch of res.chunks as { timestamp: [number, number | null]; text: string }[]) {
          const text = ch.text?.trim()
          if (!text) continue
          out.push({
            start: c.start + (ch.timestamp[0] ?? 0),
            end: c.start + (ch.timestamp[1] ?? (ch.timestamp[0] ?? 0) + 2),
            text,
          })
        }
      }
      onProgress({ message: L('识别中 {i}/{n} 段', { i: ci + 1, n: chunks.length }), progress: (ci + 1) / chunks.length })
    }

    // merge adjacent duplicates from overlap regions
    const merged: AsrSegment[] = []
    for (const seg of out) {
      const prev = merged[merged.length - 1]
      if (prev && seg.text === prev.text && seg.start - prev.end < 1.5) {
        prev.end = seg.end
        continue
      }
      if (prev && prev.end > seg.start && (seg.text.includes(prev.text) || prev.text.includes(seg.text))) {
        const longer = seg.text.length >= prev.text.length ? seg : prev
        prev.start = Math.min(prev.start, seg.start)
        prev.end = Math.max(prev.end, seg.end)
        prev.text = longer.text
        continue
      }
      merged.push({ ...seg })
    }
    ;(self as any).postMessage({ type: 'done', segments: merged })
  } catch (err: any) {
    console.error('[tabdub-asr] worker error', err)
    ;(self as any).postMessage({ type: 'error', message: String(err?.message ?? err) })
  }
}
