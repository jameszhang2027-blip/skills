/** Kokoro TTS engine (plan §3.2) — local model under /models/kokoro/.
 *  ALL inference (model + espeak Mandarin G2P) runs in src/engines/tts.worker.ts —
 *  the main thread only marshals messages, so switching voices / auditioning never
 *  freezes the UI. */
import { resolveModelDir, recordModelUsage, getModelSourceId, workerBaseFor, type ModelSourceId } from './modelsBase'
import { getLang } from '../i18n/index'

/* ---------- voice catalog ----------
 * English voices: kokoro-js 1.2 registry (af_/am_/bf_).
 * Chinese voices: Kokoro v1.0 ships zf_/zm_ style bins but kokoro-js neither lists
 * them nor provides zh G2P — we synthesize them via the worker's espeak-ng `cmn`
 * phonemizer + generate_from_ids (validation-free). Round-trip verified with
 * whisper-small: 「今天天气不错，我们出去走走吧」→ verbatim transcript. */
export const DUB_VOICES = [
  { id: 'af_heart', label: 'Heart (英语·女)', lang: 'en' },
  { id: 'af_bella', label: 'Bella (英语·女·活泼)', lang: 'en' },
  { id: 'af_sky', label: 'Sky (英语·女·轻快)', lang: 'en' },
  { id: 'am_adam', label: 'Adam (英语·男)', lang: 'en' },
  { id: 'am_michael', label: 'Michael (英语·男)', lang: 'en' },
  { id: 'bf_emma', label: 'Emma (英语·英式·女)', lang: 'en' },
  // v1.1-zh native Chinese voices (hexgrad/Kokoro-82M-v1.1-zh via onnx-community) —
  // 100 purpose-trained zh speakers, far more natural than v1.0's 8 experimental ones
  { id: 'zf_001', label: '女声 001 (中文·女·主打)', lang: 'zh' },
  { id: 'zf_002', label: '女声 002 (中文·女)', lang: 'zh' },
  { id: 'zf_003', label: '女声 003 (中文·女)', lang: 'zh' },
  { id: 'zf_004', label: '女声 004 (中文·女)', lang: 'zh' },
  { id: 'zf_005', label: '女声 005 (中文·女)', lang: 'zh' },
  { id: 'zf_006', label: '女声 006 (中文·女)', lang: 'zh' },
  { id: 'zf_007', label: '女声 007 (中文·女)', lang: 'zh' },
  { id: 'zf_008', label: '女声 008 (中文·女)', lang: 'zh' },
  { id: 'zf_017', label: '女声 017 (中文·女)', lang: 'zh' },
  { id: 'zf_018', label: '女声 018 (中文·女)', lang: 'zh' },
  { id: 'zf_019', label: '女声 019 (中文·女)', lang: 'zh' },
  { id: 'zf_021', label: '女声 021 (中文·女)', lang: 'zh' },
  { id: 'zf_022', label: '女声 022 (中文·女)', lang: 'zh' },
  { id: 'zf_023', label: '女声 023 (中文·女)', lang: 'zh' },
  { id: 'zf_024', label: '女声 024 (中文·女)', lang: 'zh' },
  { id: 'zf_026', label: '女声 026 (中文·女)', lang: 'zh' },
  { id: 'zf_027', label: '女声 027 (中文·女)', lang: 'zh' },
  { id: 'zf_028', label: '女声 028 (中文·女)', lang: 'zh' },
  { id: 'zf_032', label: '女声 032 (中文·女)', lang: 'zh' },
  { id: 'zf_036', label: '女声 036 (中文·女)', lang: 'zh' },
  { id: 'zf_038', label: '女声 038 (中文·女)', lang: 'zh' },
  { id: 'zf_039', label: '女声 039 (中文·女)', lang: 'zh' },
  { id: 'zf_040', label: '女声 040 (中文·女)', lang: 'zh' },
  { id: 'zf_042', label: '女声 042 (中文·女)', lang: 'zh' },
  { id: 'zf_043', label: '女声 043 (中文·女)', lang: 'zh' },
  { id: 'zf_044', label: '女声 044 (中文·女)', lang: 'zh' },
  { id: 'zf_046', label: '女声 046 (中文·女)', lang: 'zh' },
  { id: 'zf_047', label: '女声 047 (中文·女)', lang: 'zh' },
  { id: 'zf_048', label: '女声 048 (中文·女)', lang: 'zh' },
  { id: 'zf_049', label: '女声 049 (中文·女)', lang: 'zh' },
  { id: 'zf_051', label: '女声 051 (中文·女)', lang: 'zh' },
  { id: 'zf_059', label: '女声 059 (中文·女)', lang: 'zh' },
  { id: 'zf_060', label: '女声 060 (中文·女)', lang: 'zh' },
  { id: 'zf_067', label: '女声 067 (中文·女)', lang: 'zh' },
  { id: 'zf_070', label: '女声 070 (中文·女)', lang: 'zh' },
  { id: 'zf_071', label: '女声 071 (中文·女)', lang: 'zh' },
  { id: 'zf_072', label: '女声 072 (中文·女)', lang: 'zh' },
  { id: 'zf_073', label: '女声 073 (中文·女)', lang: 'zh' },
  { id: 'zf_074', label: '女声 074 (中文·女)', lang: 'zh' },
  { id: 'zf_075', label: '女声 075 (中文·女)', lang: 'zh' },
  { id: 'zf_076', label: '女声 076 (中文·女)', lang: 'zh' },
  { id: 'zf_077', label: '女声 077 (中文·女)', lang: 'zh' },
  { id: 'zf_078', label: '女声 078 (中文·女)', lang: 'zh' },
  { id: 'zf_079', label: '女声 079 (中文·女)', lang: 'zh' },
  { id: 'zf_083', label: '女声 083 (中文·女)', lang: 'zh' },
  { id: 'zf_084', label: '女声 084 (中文·女)', lang: 'zh' },
  { id: 'zf_085', label: '女声 085 (中文·女)', lang: 'zh' },
  { id: 'zf_086', label: '女声 086 (中文·女)', lang: 'zh' },
  { id: 'zf_087', label: '女声 087 (中文·女)', lang: 'zh' },
  { id: 'zf_088', label: '女声 088 (中文·女)', lang: 'zh' },
  { id: 'zf_090', label: '女声 090 (中文·女)', lang: 'zh' },
  { id: 'zf_092', label: '女声 092 (中文·女)', lang: 'zh' },
  { id: 'zf_093', label: '女声 093 (中文·女)', lang: 'zh' },
  { id: 'zf_094', label: '女声 094 (中文·女)', lang: 'zh' },
  { id: 'zf_099', label: '女声 099 (中文·女)', lang: 'zh' },
  { id: 'zm_009', label: '男声 009 (中文·男)', lang: 'zh' },
  { id: 'zm_010', label: '男声 010 (中文·男·主打)', lang: 'zh' },
  { id: 'zm_011', label: '男声 011 (中文·男)', lang: 'zh' },
  { id: 'zm_012', label: '男声 012 (中文·男)', lang: 'zh' },
  { id: 'zm_013', label: '男声 013 (中文·男)', lang: 'zh' },
  { id: 'zm_014', label: '男声 014 (中文·男)', lang: 'zh' },
  { id: 'zm_015', label: '男声 015 (中文·男)', lang: 'zh' },
  { id: 'zm_016', label: '男声 016 (中文·男)', lang: 'zh' },
  { id: 'zm_020', label: '男声 020 (中文·男)', lang: 'zh' },
  { id: 'zm_025', label: '男声 025 (中文·男)', lang: 'zh' },
  { id: 'zm_029', label: '男声 029 (中文·男)', lang: 'zh' },
  { id: 'zm_030', label: '男声 030 (中文·男)', lang: 'zh' },
  { id: 'zm_031', label: '男声 031 (中文·男)', lang: 'zh' },
  { id: 'zm_033', label: '男声 033 (中文·男)', lang: 'zh' },
  { id: 'zm_034', label: '男声 034 (中文·男)', lang: 'zh' },
  { id: 'zm_035', label: '男声 035 (中文·男)', lang: 'zh' },
  { id: 'zm_037', label: '男声 037 (中文·男)', lang: 'zh' },
  { id: 'zm_041', label: '男声 041 (中文·男)', lang: 'zh' },
  { id: 'zm_045', label: '男声 045 (中文·男)', lang: 'zh' },
  { id: 'zm_050', label: '男声 050 (中文·男)', lang: 'zh' },
  { id: 'zm_052', label: '男声 052 (中文·男)', lang: 'zh' },
  { id: 'zm_053', label: '男声 053 (中文·男)', lang: 'zh' },
  { id: 'zm_054', label: '男声 054 (中文·男)', lang: 'zh' },
  { id: 'zm_055', label: '男声 055 (中文·男)', lang: 'zh' },
  { id: 'zm_056', label: '男声 056 (中文·男)', lang: 'zh' },
  { id: 'zm_057', label: '男声 057 (中文·男)', lang: 'zh' },
  { id: 'zm_058', label: '男声 058 (中文·男)', lang: 'zh' },
  { id: 'zm_061', label: '男声 061 (中文·男)', lang: 'zh' },
  { id: 'zm_062', label: '男声 062 (中文·男)', lang: 'zh' },
  { id: 'zm_063', label: '男声 063 (中文·男)', lang: 'zh' },
  { id: 'zm_064', label: '男声 064 (中文·男)', lang: 'zh' },
  { id: 'zm_065', label: '男声 065 (中文·男)', lang: 'zh' },
  { id: 'zm_066', label: '男声 066 (中文·男)', lang: 'zh' },
  { id: 'zm_068', label: '男声 068 (中文·男)', lang: 'zh' },
  { id: 'zm_069', label: '男声 069 (中文·男)', lang: 'zh' },
  { id: 'zm_080', label: '男声 080 (中文·男)', lang: 'zh' },
  { id: 'zm_081', label: '男声 081 (中文·男)', lang: 'zh' },
  { id: 'zm_082', label: '男声 082 (中文·男)', lang: 'zh' },
  { id: 'zm_089', label: '男声 089 (中文·男)', lang: 'zh' },
  { id: 'zm_091', label: '男声 091 (中文·男)', lang: 'zh' },
  { id: 'zm_095', label: '男声 095 (中文·男)', lang: 'zh' },
  { id: 'zm_096', label: '男声 096 (中文·男)', lang: 'zh' },
  { id: 'zm_097', label: '男声 097 (中文·男)', lang: 'zh' },
  { id: 'zm_098', label: '男声 098 (中文·男)', lang: 'zh' },
  { id: 'zm_100', label: '男声 100 (中文·男)', lang: 'zh' },
] as const

export const DEFAULT_VOICE: string = DUB_VOICES[0].id
/** true when a persisted voice id is no longer offered */
export const isKnownVoice = (v: string): boolean => DUB_VOICES.some((x) => x.id === v)
/** the voice's own spoken language — the sample audition follows THIS (a 中文·女
 *  voice previews Chinese, an 英语·女 voice previews English), not the subtitle tab */
export const voiceLang = (v: string): 'zh' | 'en' =>
  DUB_VOICES.find((x) => x.id === v)?.lang ?? 'en'

export type DubVoice = (typeof DUB_VOICES)[number]['id']

/* ---------- worker bridge ---------- */

interface Pending {
  resolve: (wav: ArrayBuffer) => void
  reject: (e: Error) => void
  timer: ReturnType<typeof setTimeout>
  onProgress?: (p: { message: string; progress: number }) => void
}

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, Pending>()

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./tts.worker.ts', import.meta.url), { type: 'module' })
    worker.addEventListener('message', (e: MessageEvent) => {
      const d = e.data as { id?: number; type?: string; ok?: boolean; wav?: ArrayBuffer; error?: string; message?: string; progress?: number; dir?: string; url?: string }
      if (d?.type === 'model-loaded' && d.dir && d.url) {
        recordModelUsage(d.dir, d.url) // "current models come from here, last used X ago"
        return
      }
      if (d?.type === 'progress' && d.message) {
        // broadcast model-load progress to every waiter that asked for it
        for (const p of pending.values()) p.onProgress?.({ message: d.message!, progress: d.progress ?? -1 })
        return
      }
      const entry = d?.id != null ? pending.get(d.id) : undefined
      if (!entry) return
      pending.delete(d.id!)
      clearTimeout(entry.timer)
      if (d.ok) entry.resolve(d.wav!)
      else entry.reject(new Error(d.error || '语音合成失败'))
    })
  }
  return worker
}

/** request synth/warmup in the worker; rejects after ms so a stuck worker never spins the UI.
 *  The selected model source rides on every message — workers have no localStorage. */
function request(
  msg: { type: 'warmup' } | { type: 'synth'; text: string; voice: string; speed: number },
  ms: number,
  timeoutMessage = '语音合成超时（120s）',
  onProgress?: (p: { message: string; progress: number }) => void,
): Promise<ArrayBuffer> {
  const w = getWorker()
  const id = nextId++
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(timeoutMessage))
    }, ms)
    pending.set(id, { resolve, reject, timer, onProgress })
    w.postMessage({ id, source: getModelSourceId() as ModelSourceId, base: workerBaseFor(getModelSourceId()), locale: getLang(), ...msg })
  })
}

/* ---------- local voice-data cache (THE cold-start fix) ----------
 * kokoro-js hardcodes voice .bin fetches to huggingface.co — unreachable from CN
 * networks. We ship the bins under /models/kokoro/voices/ and pre-seed kokoro-js's
 * own 'kokoro-voices' Cache Storage (keyed by the HF URL), so its cache-hit path
 * never touches the network. EN voices only: zh voices (v1.1-zh engine) are loaded
 * by OUR worker code directly from /models/kokoro-zh/voices/ — no cache seeding. */
const HF_VOICE_URL = (v: string) =>
  `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/${v}.bin`

let voicesSeeded: Promise<void> | null = null
export function ensureVoicesCached(): Promise<void> {
  voicesSeeded ??= (async () => {
    if (typeof caches === 'undefined') return
    const cache = await caches.open('kokoro-voices')
    await Promise.all(
      DUB_VOICES.filter((v) => v.lang === 'en').map(async (v) => {
        try {
          if (await cache.match(HF_VOICE_URL(v.id))) return
          const res = await fetch(`${resolveModelDir('kokoro')}voices/${v.id}.bin`)
          if (res.ok) await cache.put(HF_VOICE_URL(v.id), res)
        } catch { /* best-effort */ }
      }),
    )
  })().catch(() => undefined)
  return voicesSeeded
}

/** preload the TTS model + espeak wasm + voice data in the background so the first
 *  real use pays no load cost (called on project open / after ASR) */
export function warmupTTS(): Promise<unknown> {
  return Promise.all([
    request({ type: 'warmup' }, 180_000, 'TTS 模型加载超时（180s）').catch(() => undefined),
    ensureVoicesCached(),
  ])
}

/**
 * Synthesize one line. Returns a WAV blob.
 * speed 1..1.25 — duration checker caps the value (plan §4.2)
 */
export async function synthesizeLine(
  text: string,
  voice: string,
  speed = 1,
  onProgress?: (p: { message: string; progress: number }) => void,
): Promise<Blob> {
  await ensureVoicesCached()
  // native speed = the MODEL's duration control — timbre/pitch stay intact
  // (kokoro accepts ~0.5–2.0; we allow 0.6–1.9 for two-pass fitting)
  const wav = await request({ type: 'synth', text, voice, speed: Math.min(1.9, Math.max(0.6, speed)) }, 120_000, '语音合成超时（120s）', onProgress)
  return new Blob([wav], { type: 'audio/wav' })
}

/* ---------- short voice-preview samples: cached per (voice, language) ---------- */

/** short sample text per language — short synthesis keeps the first preview ≈1s */
export const SAMPLE_TEXT = {
  zh: '你好，今天你过得开心吗？',
  en: 'Hi! This is a voice preview.',
} as const

const sampleCache = new Map<string, Promise<Blob>>()

/** voice sample for the picker: memory cache → persisted Cache Storage → synthesize.
 *  Language follows the CURRENT SUBTITLE LANGUAGE (user setting) — a Chinese voice
 *  audition speaks Chinese. Samples are stored in 'tabdub-voice-samples' so they
 *  survive page refreshes and switching voices is instant after the first time. */
export function synthesizeSample(voice: string, lang: 'zh' | 'en'): Promise<Blob> {
  // v5: zh voices switched to the v1.1-zh engine (round 33); v4 samples used the old
  // v1.0 experimental zh voices and must never be served again —
  // v3 samples carry espeak's foreign-accent phonemes and must never be served again
  const key = `v5:${voice}:${lang}`
  const hit = sampleCache.get(key)
  if (hit) return hit
  const p = (async () => {
    // 1) persisted cache from an earlier session
    try {
      if (typeof caches !== 'undefined') {
        const c = await caches.open('tabdub-voice-samples')
        const res = await c.match(`/voice-sample/v5/${voice}.${lang}.wav`)
        if (res) return await res.blob()
      }
    } catch { /* fall through to synthesis */ }
    // 2) synthesize now (in the worker — never blocks the UI) and persist
    const blob = await synthesizeLine(SAMPLE_TEXT[lang], voice, 1)
    try {
      if (typeof caches !== 'undefined') {
        const c = await caches.open('tabdub-voice-samples')
        await c.put(`/voice-sample/v5/${voice}.${lang}.wav`, new Response(blob, { headers: { 'Content-Type': 'audio/wav' } }))
      }
    } catch { /* cache write is best-effort */ }
    return blob
  })()
  p.catch(() => sampleCache.delete(key)) // allow retry after a failure
  sampleCache.set(key, p)
  return p
}

export function blobToAudioBuffer(blob: Blob): Promise<AudioBuffer> {
  return blob.arrayBuffer().then((buf) => {
    const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext
    const ctx = new AC()
    return ctx.decodeAudioData(buf).finally(() => void ctx.close())
  })
}
