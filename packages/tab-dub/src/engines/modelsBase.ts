/**
 * Model-source resolver — WHERE all AI assets (TTS kokoro, ASR whisper, voice
 * bins) load from. RUNTIME-configurable: the user picks a source in the app's
 * model-settings page; the choice persists in localStorage and applies on the
 * next model load (workers re-read it per message, no rebuild needed).
 *
 * Sources:
 *   local    — same-origin '/models/' (files shipped beside the site; dev +
 *              self-hosted; always works offline once fetched)
 *   hf       — huggingface.co official model repos (onnx-community/Xenova);
 *              needs international connectivity
 *   mirror   — hf-mirror.com, byte-identical layout of hf (CN-friendly)
 *   folder   — user-imported local model folder (file picker with
 *              webkitdirectory) → files stored in Cache Storage under
 *              'tabdub-local-models' → served same-origin by the app's
 *              Service Worker at /local-models/<rel-path>. Lets users who
 *              already downloaded the models (e.g. via a mirror or wget)
 *              point TabDub at them without hosting anything.
 *   custom   — any user URL with the same tree layout (kokoro/, kokoro-zh/,
 *              whisper-base/, whisper-small/)
 *
 * ORT runtime wasm is NOT part of this: it always loads same-origin from
 * '/ort/' (copied to public/, tiny 21MB) so remote model sources never need
 * the local models tree at all. espeak-ng data ships INSIDE the kokoro-js
 * bundle (base64-inlined) — no extra files needed for the folder source.
 *
 * NOTE: only 'local' preserves the original zero-external-request property.
 * The build-time VITE_MODELS_BASE env remains as the DEFAULT for 'local'
 * (root-absolute or fully-absolute; never "./"-relative — module workers
 * resolve relative URLs against their own script URL and would silently 404).
 */

export type ModelSourceId = 'local' | 'hf' | 'mirror' | 'folder' | 'custom'

export interface ModelSource {
  id: ModelSourceId
  label: string
  /** base URL with trailing slash */
  base: string
  desc: string
}

/** official repos, only used by hf/mirror sources (transformers.js path form) */
export const HF_REPOS = {
  kokoro: 'onnx-community/kokoro-82M-v1.0-ONNX',
  kokoroZh: 'onnx-community/Kokoro-82M-v1.1-zh-ONNX',
  whisper: 'onnx-community/whisper-small',
} as const

const LS_KEY = 'tabdub-model-source'
const LS_USAGE = 'tabdub-model-usage'
const LS_IMPORT = 'tabdub-model-import'

const LOCAL_BASE: string = ((import.meta as any).env?.VITE_MODELS_BASE ?? '/models/') as string

/** cache + URL prefix for the user-imported folder source */
export const FOLDER_CACHE = 'tabdub-local-models'
export const FOLDER_URL_PREFIX = '/local-models/'

/** all providers expose the identical directory layout under their base */
export const MODEL_SOURCES: ModelSource[] = [
  { id: 'local', label: '本站内置', base: LOCAL_BASE, desc: '模型文件与网站同源部署，加载最快、可离线复用（默认）' },
  {
    id: 'folder',
    label: '本机模型文件夹',
    base: FOLDER_URL_PREFIX,
    desc: '已自己下载好模型？选择磁盘上的 models 文件夹导入浏览器，之后无需网络（数据存在本机浏览器里）',
  },
  { id: 'mirror', label: '国内镜像 hf-mirror.com', base: 'https://hf-mirror.com/', desc: '国内直连无需 VPN；但该镜像 CDN 的跨域缓存不稳定，探测不通时请改用其他来源' },
  { id: 'hf', label: 'HuggingFace 官方', base: 'https://huggingface.co/', desc: '模型官方发布渠道，需国际网络环境（VPN）' },
  { id: 'custom', label: '自定义地址', base: '', desc: '自建对象存储 / CDN，目录结构与 models/ 一致：kokoro/、kokoro-zh/、whisper-small/' },
]

/** read the persisted choice; falls back to 'local' (original behaviour).
 *  NOTE: only meaningful on the MAIN thread — Dedicated Workers have no
 *  localStorage, so workers must receive the source via messages instead. */
export function getModelSourceId(): ModelSourceId {
  try {
    const v = localStorage.getItem(LS_KEY)
    if (v && MODEL_SOURCES.some((s) => s.id === v)) return v as ModelSourceId
  } catch { /* workers (no localStorage) / SSR / privacy mode */ }
  return 'local'
}

export function setModelSourceId(id: ModelSourceId): void {
  try { localStorage.setItem(LS_KEY, id) } catch { /* ignore */ }
}

/** full source descriptor for the current choice */
export function getModelSource(): ModelSource {
  const id = getModelSourceId()
  const s = MODEL_SOURCES.find((x) => x.id === id)
  if (s && s.id !== 'custom') return s
  let base = ''
  try { base = localStorage.getItem(LS_KEY + ':custom') ?? '' } catch { /* ignore */ }
  return { id: 'custom', label: '自定义地址', base: base ? (base.endsWith('/') ? base : base + '/') : LOCAL_BASE, desc: s?.desc ?? '' }
}

export function setCustomBase(url: string): void {
  try { localStorage.setItem(LS_KEY + ':custom', url.trim()) } catch { /* ignore */ }
}

export function getCustomBase(): string {
  try { return localStorage.getItem(LS_KEY + ':custom') ?? '' } catch { return '' }
  return ''
}

/**
 * Resolve a model directory (kokoro | kokoro-zh | whisper-small | whisper-base)
 * to its loadable base for the ACTIVE source. For hf/mirror this yields the
 * repo root on the chosen host; for local/folder/custom the plain directory URL.
 *
 * IMPORTANT: workers have no localStorage — inside a worker this ALWAYS
 * resolves 'local'. Workers must instead use resolveModelDirIn(sourceOverride)
 * fed by the main thread (see tts.ts / whisper.ts bridges).
 */
export function resolveModelDir(dir: 'kokoro' | 'kokoro-zh' | 'whisper-small' | 'whisper-base'): string {
  return resolveModelDirIn(getModelSourceId(), dir)
}

/** same as resolveModelDir but with an explicit source (worker-safe).
 *  baseOverride: the source's effective base sent from the main thread with
 *  every message (workers have no localStorage) — covers hf/mirror proxy
 *  domains AND the custom base; without it 'custom' would silently fall back
 *  to the local path inside workers. */
export function resolveModelDirIn(
  source: ModelSourceId,
  dir: 'kokoro' | 'kokoro-zh' | 'whisper-small' | 'whisper-base',
  baseOverride?: string,
): string {
  if (source === 'hf' || source === 'mirror') {
    const base = normBase(baseOverride || (source === 'hf' ? 'https://huggingface.co/' : 'https://hf-mirror.com/'))
    const repo = dir === 'kokoro' ? HF_REPOS.kokoro : dir === 'kokoro-zh' ? HF_REPOS.kokoroZh : `onnx-community/${dir}`
    return `${base}${repo}/resolve/main/`
  }
  if (source === 'folder') return `${FOLDER_URL_PREFIX}${dir}/`
  if (source === 'custom') {
    let base = baseOverride ?? ''
    if (!base) { try { base = localStorage.getItem(LS_KEY + ':custom') ?? '' } catch { /* worker / private */ } }
    if (base) return `${normBase(base)}${dir}/`
  }
  if (source === 'local' && baseOverride) return `${normBase(baseOverride)}${dir}/`
  return `${LOCAL_BASE}${dir}/`
}

/** ensure a trailing slash on a base URL/path */
function normBase(b: string): string {
  return b.endsWith('/') ? b : b + '/'
}

/** per-source base override — lets users point a source at their own
 *  reverse-proxy domain (hf proxy, self-hosted models tree, …) while keeping
 *  the same repo/directory layout. Empty string = use the default base. */
export function getModelBaseOverride(id: 'hf' | 'mirror' | 'local'): string {
  try { return localStorage.getItem(LS_KEY + ':base:' + id) ?? '' } catch { return '' }
}

export function setModelBaseOverride(id: 'hf' | 'mirror' | 'local', base: string): void {
  try {
    const b = base.trim()
    if (b) localStorage.setItem(LS_KEY + ':base:' + id, b)
    else localStorage.removeItem(LS_KEY + ':base:' + id)
  } catch { /* ignore */ }
}

/** default base per source id (what MODEL_SOURCES ships) */
export function defaultSourceBase(id: ModelSourceId): string {
  return MODEL_SOURCES.find((s) => s.id === id)?.base ?? ''
}

/** effective base for a source: user override wins over the default */
export function effectiveSourceBase(id: 'hf' | 'mirror' | 'local'): string {
  return getModelBaseOverride(id) || defaultSourceBase(id)
}

/** the base the main thread must send to workers along with `source` —
 *  covers hf/mirror proxy overrides and the custom base ('' otherwise;
 *  workers can't read localStorage themselves) */
export function workerBaseFor(id: ModelSourceId): string {
  if (id === 'custom') return getCustomBase()
  if (id === 'hf' || id === 'mirror' || id === 'local') return getModelBaseOverride(id)
  return ''
}

/** the four model dirs with names/versions + upstream repos — the settings
 *  panel lists these under the active source so users can copy exact URLs */
export const MODEL_CATALOG: { dir: 'kokoro' | 'kokoro-zh' | 'whisper-base' | 'whisper-small'; label: string; repo: string }[] = [
  { dir: 'kokoro', label: 'TTS 英文 Kokoro v1.0', repo: HF_REPOS.kokoro },
  { dir: 'kokoro-zh', label: 'TTS 中文 Kokoro v1.1-zh', repo: HF_REPOS.kokoroZh },
  { dir: 'whisper-base', label: '识别 Whisper base', repo: 'onnx-community/whisper-base' },
  { dir: 'whisper-small', label: '识别 Whisper small', repo: 'onnx-community/whisper-small' },
]

/**
 * Externally-downloadable address for a model dir — the hf-mirror repo root
 * (byte-identical layout to what 'local' ships in /models/<dir>/). Used by the
 * settings panel when the in-use URL is same-origin (/models/…,
 * /local-models/…): those can't be copied out for a manual download, so we
 * offer the mirror URL of the EXACT same repo/version instead.
 */
export function recommendedDownloadUrl(dir: 'kokoro' | 'kokoro-zh' | 'whisper-base' | 'whisper-small'): string {
  const repo = dir === 'kokoro' ? HF_REPOS.kokoro : dir === 'kokoro-zh' ? HF_REPOS.kokoroZh : `onnx-community/${dir}`
  return `https://hf-mirror.com/${repo}/resolve/main/`
}

/** probe a source's reachability + latency (GET the kokoro-zh config.json).
 *  hfStyle: hf/mirror (incl. user-proxy domains) keep the repo path layout —
 *  pass id so a renamed proxy domain still probes the right URL. */
export async function probeSource(base: string, hfStyle = false): Promise<{ ok: boolean; ms: number; status?: number }> {
  const t0 = performance.now()
  const b = base.endsWith('/') ? base : base + '/'
  const url = hfStyle
    ? `${b}onnx-community/Kokoro-82M-v1.1-zh-ONNX/resolve/main/config.json`
    : `${b}kokoro-zh/config.json`
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 8000)
    const res = await fetch(url, { method: 'GET', cache: 'no-store', signal: ctrl.signal })
    clearTimeout(timer)
    return { ok: res.ok, ms: Math.round(performance.now() - t0), status: res.status }
  } catch {
    return { ok: false, ms: Math.round(performance.now() - t0) }
  }
}

/* ================= usage tracking =================
 * Workers report every model load that SUCCEEDED; we persist dir → URL +
 * timestamp so the settings page can show "where do my models come from
 * right now" and the user can copy the exact address instead of hunting.
 */

export interface ModelUsage {
  url: string
  ts: number
}

/** record a successful load of a model dir (called from the main thread) */
export function recordModelUsage(dir: string, url: string): void {
  try {
    const all = getUsageAll()
    all[dir] = { url, ts: Date.now() }
    localStorage.setItem(LS_USAGE, JSON.stringify(all))
  } catch { /* ignore */ }
}

function getUsageAll(): Record<string, ModelUsage> {
  try { return JSON.parse(localStorage.getItem(LS_USAGE) ?? '{}') } catch { return {} }
}

/** usage entries sorted by recency (newest first) */
export function getModelUsage(): { dir: string; usage: ModelUsage }[] {
  return Object.entries(getUsageAll())
    .map(([dir, usage]) => ({ dir, usage }))
    .sort((a, b) => b.usage.ts - a.usage.ts)
}

/* ================= folder-import manifest =================
 * After a successful folder import we remember { fileName → bytes, ts } so
 * the settings page can show what's stored and how much space it takes.
 */

export interface ImportSummary {
  files: Record<string, number>
  totalBytes: number
  ts: number
}

export function getImportSummary(): ImportSummary | null {
  try {
    const raw = localStorage.getItem(LS_IMPORT)
    return raw ? (JSON.parse(raw) as ImportSummary) : null
  } catch { return null }
}

export function setImportSummary(s: ImportSummary | null): void {
  try {
    if (s) localStorage.setItem(LS_IMPORT, JSON.stringify(s))
    else localStorage.removeItem(LS_IMPORT)
  } catch { /* ignore */ }
}

/** delete every stored file of a previous folder import */
export async function clearImportedModels(): Promise<void> {
  try {
    if (typeof caches !== 'undefined') await caches.delete(FOLDER_CACHE)
  } catch { /* ignore */ }
  setImportSummary(null)
}

/* ================= Service Worker (serves /local-models/*) =================
 * The folder source needs same-origin URLs; a tiny SW intercepts
 * /local-models/<path> and answers from Cache Storage. Registered lazily on
 * first import — no SW in the default local/remote flows.
 */

let swReg: ServiceWorkerRegistration | null = null
let swPromise: Promise<ServiceWorkerRegistration | null> | null = null

export function ensureLocalModelSW(): Promise<ServiceWorkerRegistration | null> {
  swPromise ??= (async () => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null
    try {
      swReg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
      return swReg
    } catch (e) {
      console.warn('[tabdub] local-model service worker failed to register', e)
      return null
    }
  })()
  return swPromise
}

/** ORT wasm: ALWAYS same-origin (public/ort) — remote model sources must not
 *  require a local models tree, and this file is host-agnostic */
export const ORT_BASE = '/ort/'
