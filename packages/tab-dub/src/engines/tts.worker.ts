/// <reference lib="webworker" />
/** TTS worker — Kokoro synthesis + Mandarin G2P run OFF the main thread so the UI
 *  never freezes (the wasm inference otherwise blocks for seconds).
 *
 *  Two engines, routed by VOICE:
 *   - v1.0 ('kokoro', 115-token IPA vocab): en voices (af_/am_/bf_/bm_) AND any CJK
 *     text read by an en voice — CJK goes through pinyin-pro → misaki legacy IPA +
 *     tone arrows (the exact v1.0 training distribution; espeak's IPA conventions
 *     were out-of-distribution and gave Mandarin a foreign accent).
 *   - v1.1-zh ('kokoro-zh', Bopomofo vocab): the 100 native zh voices (zf_NNN/zm_NNN).
 *     misaki ZHFrontend format: 注音符号 + per-syllable tone digits (ㄋㄧ2ㄏㄠ3),
 *     word boundaries '/' — built via pinyin-pro → ZH_MAP. This engine is purpose-
 *     trained for Chinese and far more natural than v1.0's experimental zh voices.
 */
import { env as transformersEnv, Tensor } from '@huggingface/transformers'
import { KokoroTTS, env as kokoroEnv } from 'kokoro-js'
import { pinyin } from '../vendor/pinyin-pro/index.mjs'
import { resolveModelDirIn, ORT_BASE, type ModelSourceId } from './modelsBase'

let ttsV1: any = null
let ttsZh: any = null
/** which base each loaded engine came from — a source switch (settings page)
 *  must not keep serving the old engine, so getTTS re-checks per message */
let ttsV1Key = ''
let ttsZhKey = ''
/** voice style vectors, loaded straight from our own server (kokoro-js hardcodes
 *  the huggingface.co v1.0 voice URL — fine for en voices via the main-thread
 *  prefetch cache, useless for the v1.1-zh voices) */
const voiceData = new Map<string, Float32Array>()
/** voice bin fetches are keyed by (base) — a switch re-fetches transparently */
let voiceDataBase = ''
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
  '音色文件加载失败：{voice}（{status}）': 'Voice file load failed: {voice} ({status})',
  '加载 TTS 模型 {file}': 'Loading TTS model {file}',
  '下载/加载 TTS 模型 {file}': 'Downloading/loading TTS model {file}',
  '模型下载失败（{host}）。请到侧栏「模型与网络设置」更换模型来源（如切换镜像或自建 CDN），或检查网络后重试。':
    'Model download failed ({host}). Switch the model source in "Model & network settings" in the sidebar (e.g. a mirror or your own CDN), or check your network and retry.',
  '（{msg}）': ' ({msg})',
  '模型加载失败：{msg}': 'Model load failed: {msg}',
}
function L(key: string, params?: Record<string, string | number>): string {
  let s = locale === 'en' ? (M[key] ?? key) : key
  if (params) s = s.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`))
  return s
}

async function loadVoiceLocal(voice: string): Promise<Float32Array> {
  const base = resolveModelDirIn(mainSource, 'kokoro-zh', mainBase)
  if (voiceDataBase !== base) { voiceData.clear(); voiceDataBase = base }
  const hit = voiceData.get(voice)
  if (hit) return hit
  const res = await fetch(`${base}voices/${voice}.bin`)
  if (!res.ok) throw new Error(L('音色文件加载失败：{voice}（{status}）', { voice, status: res.status }))
  const buf = await res.arrayBuffer()
  const data = new Float32Array(buf)
  voiceData.set(voice, data)
  return data
}

function post(msg: unknown, transfer?: Transferable[]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(self as any).postMessage(msg, transfer ?? [])
}

/* ================= shared pinyin frontend ================= */

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/
const wordSegmenter = new Intl.Segmenter('zh', { granularity: 'word' })

/** pinyin-pro final → pypinyin FINAL_TONE3 style: y/w merge into the final,
 *  j/q/x+u is ü (spelled v), abbreviations iu/ui/un expand */
function normFinal(init: string, fin: string): string {
  let f = fin
  if (init === 'y') {
    f = ({ u: 'v', e: 'ie', a: 'ia', an: 'ian', ao: 'iao', ou: 'iou', ai: 'ai', ei: 'ei',
      en: 'en', in: 'in', eng: 'eng', ing: 'ing', ong: 'iong', un: 'vn', ue: 've', uan: 'van',
      ang: 'iang' } as Record<string, string>)[f] ?? f
  } else if (init === 'w') {
    f = ({ u: 'u', a: 'ua', o: 'uo', ai: 'uai', ei: 'uei', an: 'uan', en: 'uen', ang: 'uang', eng: 'ueng' } as Record<string, string>)[f] ?? f
  } else if (init === 'j' || init === 'q' || init === 'x') {
    if (f === 'u') f = 'v'
    else if (f === 'ue') f = 've'
    else if (f === 'uan') f = 'van'
    else if (f === 'un') f = 'vn'
  }
  if (f === 'un') f = 'uen'
  else if (f === 'iu') f = 'iou'
  else if (f === 'ui') f = 'uei'
  return f
}

/** misaki map_punctuation: zh punctuation → ASCII with trailing space */
function mapPunctuation(s: string): string {
  return s
    .replace(/、|，/g, ', ')
    .replace(/。|．/g, '. ')
    .replace(/！/g, '! ')
    .replace(/：/g, ': ')
    .replace(/；/g, '; ')
    .replace(/？/g, '? ')
    .replace(/[«「【《]/g, ' “')
    .replace(/[»」】》]/g, '” ')
}

/** modal particles are always unstressed → force neutral tone (char-aligned) */
const PARTICLES: Record<string, string> = {
  呀: 'ya', 啦: 'la', 嘛: 'ma', 哟: 'yo', 咯: 'lo', 呗: 'bei',
  喔: 'wo', 噢: 'o', 哦: 'o', 诶: 'ei', 哇: 'wa',
}
function neutralize(word: string, pys: string[]): string[] {
  if (word.length === pys.length) {
    for (let i = 0; i < word.length; i++) {
      const base = PARTICLES[word[i]]
      if (base && pys[i].startsWith(base)) pys[i] = base + '0'
    }
  }
  return pys
}

/** tone sandhi (misaki ToneSandhi main rules): 不→bú before tone 4; 一→yí before
 *  tone 4 / yì before tones 1-3; 3-3 → 2-3 (adjacent, left-to-right) */
function sandhi(pys: string[]): string[] {
  for (let i = 0; i < pys.length; i++) {
    const cur = pys[i]
    const nxt = pys[i + 1]
    if (cur === 'bu4' && nxt?.endsWith('4')) pys[i] = 'bu2'
    if (cur === 'yi1' && nxt) {
      if (nxt.endsWith('4')) pys[i] = 'yi2'
      else if (!nxt.endsWith('5') && !nxt.endsWith('0')) pys[i] = 'yi4'
    }
    if (cur.endsWith('3') && nxt?.endsWith('3')) pys[i] = cur.slice(0, -1) + '2'
  }
  return pys
}

function wordPinyin(word: string): string[] {
  return sandhi(neutralize(word, [...pinyin(word, { toneType: 'num', type: 'array', v: true }) as string[]]))
}

/** segment text into (word | other) runs, applying sandhi per zh word */
function segmentZh(text: string): { zh: string[]; pys: string[][]; other: string }[] {
  const runs: { zh: string[]; pys: string[][]; other: string }[] = []
  let cur: { zh: string[]; pys: string[][]; other: string } | null = null
  for (const s of wordSegmenter.segment(text)) {
    const w = s.segment
    if (CJK_RE.test(w)) {
      if (!cur) runs.push((cur = { zh: [], pys: [], other: '' }))
      cur.zh.push(w)
      cur.pys.push(wordPinyin(w))
    } else {
      if (cur) { runs.push(cur); cur = null }
      runs.push({ zh: [], pys: [], other: mapPunctuation(w) })
    }
  }
  if (cur) runs.push(cur)
  return runs
}

/* ================= v1.1-zh engine: Bopomofo phonemes ================= */

// misaki zh_frontend.py ZH_MAP (v1.1 training format): 注音符号 + digit tones.
// ii/iii (zi/zhi buzz vowels) and some finals borrow hanzi glyph tokens — exactly
// as the training data does.
const ZH_MAP: Record<string, string> = {
  b: 'ㄅ', p: 'ㄆ', m: 'ㄇ', f: 'ㄈ', d: 'ㄉ', t: 'ㄊ', n: 'ㄋ', l: 'ㄌ', g: 'ㄍ', k: 'ㄎ',
  h: 'ㄏ', j: 'ㄐ', q: 'ㄑ', x: 'ㄒ', zh: 'ㄓ', ch: 'ㄔ', sh: 'ㄕ', r: 'ㄖ', z: 'ㄗ',
  c: 'ㄘ', s: 'ㄙ', a: 'ㄚ', o: 'ㄛ', e: 'ㄜ', ie: 'ㄝ', ai: 'ㄞ', ei: 'ㄟ', ao: 'ㄠ',
  ou: 'ㄡ', an: 'ㄢ', en: 'ㄣ', ang: 'ㄤ', eng: 'ㄥ', er: 'ㄦ', i: 'ㄧ', u: 'ㄨ',
  v: 'ㄩ', ii: 'ㄭ', iii: '十', ve: '月', ia: '压', ian: '言', iang: '阳', iao: '要',
  in: '阴', ing: '应', iong: '用', iou: '又', ong: '中', ua: '穵', uai: '外', uan: '万',
  uang: '王', uei: '为', uen: '文', ueng: '瓮', uo: '我', van: '元', vn: '云',
}
for (const p of ';:,.!?/—…"()“” 12345R') ZH_MAP[p] = p

/** one pinyin syllable ("ni3") → bopomofo token list ["ㄋ","ㄧ","2"]; pinyin-pro
 *  marks neutral tone 0 → training format uses 5 (pypinyin neutral_tone_with_five) */
function syllableBopomofo(py: string): string[] {
  const m = py.match(/^([a-z]+?)(\d)$/)
  if (!m) return [py] // non-zh passthrough
  const raw = m[1]
  const digit = m[2] === '0' ? '5' : m[2]
  if (raw === 'n' || raw === 'ng') return [ZH_MAP.n, digit] // syllabic nasal
  if (raw === 'm') return [ZH_MAP.m, digit]
  // split initial, longest first
  let init = ''
  let fin = raw
  for (const cand of ['zh', 'ch', 'sh', ...'bpmfdtnlgkhjqxrzcsyw']) {
    if (raw.startsWith(cand)) { init = cand; fin = raw.slice(cand.length); break }
  }
  fin = normFinal(init, fin)
  let key = fin
  if (fin === 'i') {
    if (['z', 'c', 's'].includes(init)) key = 'ii'
    else if (['zh', 'ch', 'sh', 'r'].includes(init)) key = 'iii'
  }
  const toks: string[] = []
  if (init) toks.push(ZH_MAP[init])
  toks.push(ZH_MAP[key], digit)
  return toks
}

/** Mandarin → misaki ZHFrontend phonemes (注音+digits, '/' between words).
 *  Verified: zero OOV against models/kokoro-zh/tokenizer.json. */
function phonemizeZhBopomofo(text: string): string {
  let out = ''
  let prevWord = false
  for (const run of segmentZh(text)) {
    if (run.other) { out += run.other; prevWord = false; continue }
    run.zh.forEach((w, i) => {
      if (prevWord || i > 0) out += '/' // word boundary token (misaki whitespace)
      out += run.pys[i].map(syllableBopomofo).flat().join('')
    })
    prevWord = true
  }
  return out.trim().replace(/ {2,}/g, ' ')
}

/* ================= v1.0 engine: legacy IPA + tone arrows ================= */

// ---- misaki legacy mapping (hexgrad/misaki transcription.py, first variant each) ----
// unaspirated stops are UNVOICED symbols (b→p, d→t, g→k) — the exact convention the
// model was trained on; espeak's voiced b/d/g is what caused the foreign accent.
const INITIAL_MAP: Record<string, string> = {
  b: 'p', p: 'pʰ', m: 'm', f: 'f', d: 't', t: 'tʰ', n: 'n', l: 'l',
  g: 'k', k: 'kʰ', h: 'x', j: 'ʨ', q: 'ʨʰ', x: 'ɕ',
  zh: 'ꭧ', ch: 'ꭧʰ', sh: 'ʂ', r: 'ɻ', z: 'ʦ', c: 'ʦʰ', s: 's',
}
// tone digit → arrow, misaki retone: ˧˩˧→↓ ˧˥→↗ ˥˩→↘ ˥→→ (pinyin-pro marks neutral as 0)
const TONE_ARROW: Record<string, string> = { 0: '', 1: '→', 2: '↗', 3: '↓', 4: '↘', 5: '' }
// final → phonemes with '0' as the tone placeholder. ̯ (U+032F) deleted and
// ɻ̩/ɹ̩ → ɨ per misaki's retone/legacy_call — matches the 115-token vocab exactly.
const FINAL_MAP: Record<string, string[]> = {
  a: ['a0'], o: ['ɔ0'], e: ['ɤ0'], er: ['ɚ0'],
  ai: ['ai0'], ei: ['ei0'], ao: ['au0'], ou: ['ou0'],
  an: ['a0', 'n'], en: ['ə0', 'n'], ang: ['a0', 'ŋ'], eng: ['ə0', 'ŋ'], ong: ['ʊ0', 'ŋ'],
  i: ['i0'], ia: ['j', 'a0'], ie: ['j', 'e0'], iao: ['j', 'au0'], iou: ['j', 'ou0'],
  ian: ['j', 'ɛ0', 'n'], in: ['i0', 'n'], iang: ['j', 'a0', 'ŋ'], ing: ['i0', 'ŋ'], iong: ['j', 'ʊ0', 'ŋ'],
  u: ['u0'], ua: ['w', 'a0'], uo: ['w', 'o0'], uai: ['w', 'ai0'], uei: ['w', 'ei0'],
  uan: ['w', 'a0', 'n'], uen: ['w', 'ə0', 'n'], uang: ['w', 'a0', 'ŋ'], ueng: ['w', 'ə0', 'ŋ'],
  ü: ['y0'], üe: ['ɥ', 'e0'], üan: ['ɥ', 'ɛ0', 'n'], ün: ['y0', 'n'],
}

/** one pinyin syllable ("ni3") → IPA with tone arrow, misaki legacy format */
function syllableIPA(py: string): string {
  const m = py.match(/^([a-z]+?)(\d)$/)
  if (!m) return py // non-zh passthrough
  const raw = m[1]
  const tone = TONE_ARROW[m[2]] ?? ''
  if (raw === 'n' || raw === 'ng' || raw === 'm') {
    return (raw === 'm' ? 'm0' : 'n0').replace('0', tone)
  }
  // split initial, longest first
  let init = ''
  let fin = raw
  for (const cand of ['zh', 'ch', 'sh', ...'bpmfdtnlgkhjqxrzcsyw']) {
    if (raw.startsWith(cand)) { init = cand; fin = raw.slice(cand.length); break }
  }
  fin = normFinal(init, fin)
  let ph: string[] | undefined
  if (fin === 'i' && ['zh', 'ch', 'sh', 'r', 'z', 'c', 's'].includes(init)) ph = ['ɨ0'] // zhi/zi buzz vowel → ɨ (retone)
  else if (fin === 'o' && init === '') ph = ['ɔ0'] // interjection o
  else if (fin === 'ê' && init === '') ph = ['ɛ0']
  else ph = FINAL_MAP[fin]
  if (!ph) return '' // unknown final — drop (never observed in practice)
  const body = init ? INITIAL_MAP[init] : ''
  return body + ph.map((x) => x.replace('0', tone)).join('')
}

/** Mandarin → misaki legacy phonemes (IPA + tone arrows, words space-separated) —
 *  for the v1.0 model when an EN voice reads CJK text. */
function phonemizeZhIpa(text: string): string {
  let out = ''
  for (const run of segmentZh(text)) {
    if (run.other) { out += run.other; continue }
    out += run.pys.map((pys) => pys.map(syllableIPA).join('')).join(' ') + ' '
  }
  return out.trim().replace(/ {2,}/g, ' ')
}

/* ================= model loading ================= */

function progressCallback(onProgress?: (p: { message: string; progress: number }) => void) {
  return (info: any) => {
    if (info?.status === 'progress' && typeof info.progress === 'number') {
      post({ type: 'progress', message: L('加载 TTS 模型 {file}', { file: info.file ?? '' }), progress: info.progress / 100 })
      onProgress?.({ message: L('下载/加载 TTS 模型 {file}', { file: info.file ?? '' }), progress: info.progress / 100 })
    }
  }
}

async function loadModel(dir: 'kokoro' | 'kokoro-zh', onProgress?: (p: { message: string; progress: number }) => void): Promise<any> {
  kokoroEnv.wasmPaths = ORT_BASE
  transformersEnv.allowLocalModels = true
  transformersEnv.allowRemoteModels = true
  transformersEnv.localModelPath = '/models/'
  const cb = progressCallback(onProgress)
  // full directory URL (same-origin path or https://…) — transformers.js fetches
  // it directly; remote sources land in the browser HTTP cache on first load
  const url = resolveModelDirIn(mainSource, dir, mainBase)
  try {
    const tts = await KokoroTTS.from_pretrained(url, { dtype: 'q8', device: 'wasm', progress_callback: cb } as any)
    // report success → main thread records (dir, url, time) for the settings page
    post({ type: 'model-loaded', dir, url })
    return tts
  } catch (e) {
    const msg = String((e as Error)?.message ?? e)
    if (url.startsWith('http')) {
      throw new Error(
        L('模型下载失败（{host}）。请到侧栏「模型与网络设置」更换模型来源（如切换镜像或自建 CDN），或检查网络后重试。', { host: url.split('/')[2] }) +
        L('（{msg}）', { msg: msg.slice(0, 120) }),
      )
    }
    throw new Error(L('模型加载失败：{msg}', { msg: msg.slice(0, 160) }))
  }
}

/** 16-bit PCM mono WAV encoder (same output as transformers.js RawAudio.toWav) */
function toWavBuffer(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  const w = (off: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)) }
  w(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE')
  w(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  w(36, 'data'); view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true)
  }
  return buffer
}

async function getTTS(which: 'v1' | 'zh', onProgress?: (p: { message: string; progress: number }) => void): Promise<any> {
  if (which === 'zh') {
    // re-resolve per call: the source may have changed since the last load
    // (rides on every message from the main thread); a switch drops the old engine
    const key = resolveModelDirIn(mainSource, 'kokoro-zh', mainBase)
    if (!ttsZh || ttsZhKey !== key) {
      ttsZh = await loadModel('kokoro-zh', onProgress)
      ttsZhKey = key
    }
    return ttsZh
  }
  const key = resolveModelDirIn(mainSource, 'kokoro', mainBase)
  if (!ttsV1 || ttsV1Key !== key) {
    ttsV1 = await loadModel('kokoro', onProgress)
    ttsV1Key = key
  }
  return ttsV1
}
interface SynthReq {
  id: number
  type: 'warmup' | 'synth'
  text?: string
  voice?: string
  speed?: number
  /** current model source from the main thread (workers have no localStorage) */
  source?: ModelSourceId
  /** effective base for that source (proxy domain / custom base) — '' = defaults */
  base?: string
  /** UI locale for user-facing messages (workers have no localStorage) */
  locale?: 'zh' | 'en'
}

/** one inference at a time — the ORT wasm session is not safe for concurrent run()
 *  calls, and interleaved phonemize/model work would only add latency */
let chain: Promise<unknown> = Promise.resolve()

self.onmessage = (e: MessageEvent<SynthReq>) => {
  const { id, type } = e.data
  // the selected model source + effective base ride on every message — workers
  // have no localStorage, so this is the ONLY way they learn about a switch
  if (e.data.source) mainSource = e.data.source
  if (typeof e.data.base === 'string') mainBase = e.data.base
  if (e.data.locale === 'zh' || e.data.locale === 'en') locale = e.data.locale
  chain = chain.then(() => handle(id, type, e.data)).catch(() => undefined)
}

async function handle(id: number, type: SynthReq['type'], data: SynthReq) {
  try {
    if (type === 'warmup') {
      await getTTS('v1')
      // v1.1-zh loads lazily on first zh voice use (90 MB, HTTP-cached)
      post({ id, ok: true })
      return
    }
    const text = data.text ?? ''
    const voice = data.voice ?? 'af_heart'
    // native speed = duration control inside the model → pitch/timbre preserved
    // (only the bridge clamps harder for API misuse; here we allow 0.6–1.9)
    const speed = Math.min(1.9, Math.max(0.6, data.speed ?? 1))
    let audio: any
    if (voice.startsWith('z')) {
      // zh voice → v1.1-zh engine (bopomofo phonemes). Voice style vectors load
      // from our own server; the ONNX call mirrors kokoro-js generate_from_ids
      // (style slice windows over the 510×256 voice matrix by phoneme length).
      const model = await getTTS('zh')
      const phon = phonemizeZhBopomofo(text)
      if (!phon) throw new Error('中文音素化为空')
      const { input_ids } = model.tokenizer(phon, { truncation: true })
      const styleData = await loadVoiceLocal(voice)
      const offset = 256 * Math.min(Math.max((input_ids.dims?.at(-1) ?? 0) - 2, 0), 509)
      const style = new Tensor('float32', styleData.slice(offset, offset + 256), [1, 256])
      const spd = new Tensor('float32', [speed], [1])
      const { waveform } = await model.model({ input_ids, style, speed: spd })
      audio = { toWav: () => toWavBuffer(waveform.data, 24000) }
    } else if (CJK_RE.test(text)) {
      // en voice reading CJK → v1.0 engine with the legacy-IPA pipeline
      const model = await getTTS('v1')
      const phon = phonemizeZhIpa(text)
      if (!phon) throw new Error('中文音素化为空')
      const { input_ids } = model.tokenizer(phon, { truncation: true })
      audio = await model.generate_from_ids(input_ids, { voice, speed })
    } else {
      const model = await getTTS('v1')
      audio = await model.generate(text, { voice, speed })
    }
    const wav: ArrayBuffer = audio.toWav()
    post({ id, ok: true, wav }, [wav])
  } catch (err) {
    post({ id, ok: false, error: String((err as Error)?.message ?? err) })
  }
}
