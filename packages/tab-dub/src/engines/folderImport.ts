/** Folder import — lets the user point TabDub at an already-downloaded models
 *  folder on disk. Files are read with a webkitdirectory picker, stored into
 *  Cache Storage ('tabdub-local-models') under /local-models/<relative-path>,
 *  and later served same-origin by the app's Service Worker (public/sw.js).
 *
 *  Expected folder layout (same tree as the repo's models/):
 *    kokoro/  kokoro-zh/  whisper-base/  whisper-small/  (+ optionally ort/)
 *  Nested pickers are handled: if the picked folder itself contains a single
 *  models/ child (or the dir layout starts one level down), we strip the
 *  prefix so URLs land at /local-models/kokoro/... either way.
 */
import {
  FOLDER_CACHE, FOLDER_URL_PREFIX, ensureLocalModelSW, setImportSummary,
  getImportSummary, clearImportedModels, type ImportSummary,
} from './modelsBase'

export { getImportSummary, clearImportedModels }
export type { ImportSummary }

/** dirs whose presence we recognise as "the actual model root" */
const KNOWN_ROOTS = new Set(['models'])
const MODEL_DIRS = ['kokoro', 'kokoro-zh', 'whisper-base', 'whisper-small', 'espeak', 'ort']

/** find how many leading path segments to strip so the remainder starts at a
 *  model dir (kokoro/…). Handles picking models/ itself, or its parent. */
function computeStripPrefix(paths: string[]): string {
  // webkitRelativePath = "<pickedFolderName>/<sub>/…". If the picked folder is
  // named models/, strip 1; if it CONTAINS models/ as first segment, strip 1 too
  // (keep the 'models' segment out — layout must be kokoro/ at root).
  const first = paths[0] ?? ''
  const root = first.split('/')[0] ?? ''
  if (root === 'models') return root + '/'
  // picked some other parent: if every file begins "<x>/kokoro/" or "<x>/whisper-…"
  // strip "<x>/" as well
  const second = first.split('/')[1] ?? ''
  if (MODEL_DIRS.includes(second)) return root + '/'
  return ''
}

export interface ImportProgress {
  done: number
  total: number
  currentFile: string
  /** cumulative bytes written so far */
  bytes: number
}

/**
 * Import a user-selected models folder. Returns the written summary.
 * onProgress is called after every file.
 */
export async function importModelFolder(
  files: FileList | File[],
  onProgress?: (p: ImportProgress) => void,
): Promise<ImportSummary> {
  const arr = Array.from(files)
  if (arr.length === 0) throw new Error('未选择任何文件')

  // strip prefix so files land at /local-models/kokoro/... regardless of which
  // folder level the user picked
  const relPaths = arr.map((f) => (f as File & { webkitRelativePath?: string }).webkitRelativePath ?? f.name)
  const strip = computeStripPrefix(relPaths)

  // sanity check: must contain at least one known model dir after stripping
  const rels = relPaths.map((p) => (strip && p.startsWith(strip) ? p.slice(strip.length) : p))
  if (!rels.some((p) => MODEL_DIRS.some((d) => p.startsWith(d + '/')))) {
    throw new Error('所选文件夹里没有找到模型目录（需要包含 kokoro/ 或 whisper-base/ 等）。请选择 TabDub 的 models 文件夹本身。')
  }

  // SW must control the origin before any /local-models fetch happens
  await ensureLocalModelSW()

  const cache = await caches.open(FOLDER_CACHE)
  // start clean: leftovers from an older import would masquerade as present
  const existing = await cache.keys()
  await Promise.all(existing.map((req) => cache.delete(req)))

  const filesRecord: Record<string, number> = {}
  let totalBytes = 0
  let done = 0

  for (let i = 0; i < arr.length; i++) {
    const f = arr[i]
    const rel = rels[i]
    if (!rel || rel.endsWith('/')) { done++; continue } // directory entries (some browsers)
    // skip invisible junk
    if (rel.split('/').some((seg) => seg === '.DS_Store' || seg.startsWith('._'))) { done++; continue }
    const url = FOLDER_URL_PREFIX + rel
    // Response with a content-type guesses from extension — transformers.js only
    // fetches bytes, but a JSON content-type keeps some parsers happy
    const body = await f.arrayBuffer()
    await cache.put(url, new Response(body, { headers: { 'Content-Type': guessType(rel) } }))
    filesRecord[rel] = body.byteLength
    totalBytes += body.byteLength
    done++
    onProgress?.({ done, total: arr.length, currentFile: rel, bytes: totalBytes })
  }

  const summary: ImportSummary = { files: filesRecord, totalBytes, ts: Date.now() }
  setImportSummary(summary)
  return summary
}

function guessType(path: string): string {
  if (path.endsWith('.json')) return 'application/json'
  if (path.endsWith('.txt')) return 'text/plain'
  if (path.endsWith('.onnx')) return 'application/octet-stream'
  if (path.endsWith('.bin')) return 'application/octet-stream'
  if (path.endsWith('.wasm')) return 'application/wasm'
  if (path.endsWith('.mjs')) return 'text/javascript'
  if (path.endsWith('.js')) return 'text/javascript'
  if (path.endsWith('.model')) return 'application/octet-stream'
  return 'application/octet-stream'
}

export function formatBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${n} B`
}
