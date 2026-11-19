/** 模型与网络设置（B 方案引导页）— 运行时选择 AI 模型的加载来源。
 *  解决：Pages 部署时 630MB 模型放不进 git 仓库 → 默认远程（HF 官方 /
 *  hf-mirror 镜像）按需下载进浏览器缓存；国内用户给出 VPN / 镜像建议；
 *  自建部署的用户可指回同源 models/ 或任意自建 CDN。
 *  五个来源均为运行时切换（localStorage），保存后重载页面生效。
 *
 *  「当前使用的模型」区块：常驻四行单行排版（label | 地址 | 时间 | 复制 |
 *  查看文件）。worker 每次成功加载都会回报 (dir, url, ts)；无记录时展示
 *  当前来源的预计地址 +「尚未加载」。每行的「查看文件」展开真实文件清单：
 *  folder 来源读导入清单；hf/mirror/远程读浏览器 Cache Storage 实际缓存；
 *  其他来源按已知目录清单逐个探测（Range 探测，不下载大文件）。
 *  「本机模型文件夹」来源：选择磁盘上的 models 文件夹导入浏览器缓存，
 *  之后完全离线可用（数据存本机，不上传）。 */
import { useEffect, useState } from 'react'
import {
  CheckCircle2, XCircle, Loader2, Globe, HardDrive, Cloud, Server, RefreshCw,
  FolderOpen, Copy, Check, Clock, Trash2, Info, X, ChevronDown, ChevronUp, FileText,
} from 'lucide-react'
import {
  MODEL_SOURCES, MODEL_CATALOG, getModelSourceId, setModelSourceId, getModelSource,
  getCustomBase, setCustomBase, probeSource, getModelUsage,
  resolveModelDirIn, recommendedDownloadUrl, FOLDER_CACHE,
  getModelBaseOverride, setModelBaseOverride, effectiveSourceBase, defaultSourceBase,
  type ModelSourceId,
} from '../../engines/modelsBase'
import { importModelFolder, getImportSummary, clearImportedModels, formatBytes, type ImportProgress } from '../../engines/folderImport'

type ProbeState = { ok: boolean; ms: number; status?: number } | 'loading' | null

/** relative time in Chinese, minute precision */
function timeAgo(ts: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (s < 60) return '刚刚'
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} 分钟前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时前`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d} 天前`
  return new Date(ts).toLocaleDateString('zh-CN')
}

const DIR_LABEL: Record<string, string> = {
  kokoro: 'TTS 英文 (kokoro v1.0)',
  'kokoro-zh': 'TTS 中文 (kokoro v1.1-zh)',
  'whisper-base': '识别 Whisper base',
  'whisper-small': '识别 Whisper small',
}

/** row order for the "current models" block (usage records may cover a subset) */
const MODEL_ROWS = ['kokoro-zh', 'kokoro', 'whisper-base', 'whisper-small'] as const

/** files transformers.js / kokoro-js load from each model dir (probe list for
 *  sources without an enumerable cache). Extra entries just 404 → shown as ✗. */
const KNOWN_FILES: Record<string, string[]> = {
  kokoro: ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model.onnx', 'onnx/model_quantized.onnx', 'onnx/model_q4f16.onnx'],
  'kokoro-zh': ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model.onnx', 'onnx/model_quantized.onnx', 'onnx/model_q4f16.onnx'],
  'whisper-base': ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model.onnx', 'onnx/model_quantized.onnx', 'onnx/model_quantized_q4f16.onnx'],
  'whisper-small': ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model.onnx', 'onnx/model_quantized.onnx', 'onnx/model_quantized_q4f16.onnx'],
}

interface BrowseFile { name: string; size: number | null; ok: boolean | null }
interface BrowseData { loading: boolean; error?: string; note?: string; files: BrowseFile[] }

/** ranged probe — reads only headers (Range: bytes=0-0), never the big body */
async function probeFile(url: string): Promise<{ ok: boolean; size: number | null }> {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 6000)
    const res = await fetch(url, { headers: { Range: 'bytes=0-0' }, cache: 'no-store', signal: ctrl.signal })
    clearTimeout(timer)
    ctrl.abort() // stop any body transfer — we only wanted headers
    if (!res.ok && res.status !== 206) return { ok: false, size: null }
    let size: number | null = null
    const len = Number(res.headers.get('content-length') ?? '')
    if (Number.isFinite(len) && len > 0) size = len
    const cr = res.headers.get('content-range') // "bytes 0-0/123456"
    if (cr?.includes('/')) {
      const tot = Number(cr.split('/')[1])
      if (Number.isFinite(tot) && tot > 0) size = tot
    }
    return { ok: true, size }
  } catch {
    return { ok: false, size: null }
  }
}

/** same-origin bases can't be downloaded from outside — for those rows the
 *  copy button offers the hf-mirror URL of the exact same repo/version */
function copyableUrl(dir: string, url: string): string {
  return /^https?:\/\//i.test(url) ? url : recommendedDownloadUrl(dir as 'kokoro' | 'kokoro-zh' | 'whisper-base' | 'whisper-small')
}

/** sources whose base the user may replace with their own proxy/self-hosted URL */
const EDITABLE_BASE = new Set<ModelSourceId>(['hf', 'mirror', 'local'])

export default function ModelSettingsPanel({ onClose }: { onClose: () => void }) {
  const [sel, setSel] = useState<ModelSourceId>(() => getModelSourceId())
  const [custom, setCustom] = useState(() => getCustomBase())
  const [probe, setProbe] = useState<Record<string, ProbeState>>({})
  const [saved, setSaved] = useState(false)
  const [usage, setUsage] = useState(() => getModelUsage())
  const [copied, setCopied] = useState<string | null>(null)

  // folder import state
  const [importing, setImporting] = useState<ImportProgress | null>(null)
  const [importErr, setImportErr] = useState('')
  const [importDone, setImportDone] = useState(() => getImportSummary())
  const [folderSel, setFolderSel] = useState(getModelSourceId() === 'folder')

  // per-dir file browser (one open at a time)
  const [browse, setBrowse] = useState<{ dir: string; data: BrowseData } | null>(null)

  // per-source editable base (proxy domains) + the model catalog listing
  const [baseDraft, setBaseDraft] = useState<Record<string, string>>({
    hf: getModelBaseOverride('hf'), mirror: getModelBaseOverride('mirror'), local: getModelBaseOverride('local'),
  })
  const [catalogOpen, setCatalogOpen] = useState(false)

  const current = getModelSource()

  // probe the active source on open
  useEffect(() => {
    void runProbe(current.id, current.base)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const runProbe = async (id: string, base: string) => {
    if (!base) return
    setProbe((p) => ({ ...p, [id]: 'loading' }))
    const r = await probeSource(base, id === 'hf' || id === 'mirror')
    setProbe((p) => ({ ...p, [id]: r }))
  }

  const pick = async (id: ModelSourceId) => {
    setSel(id)
    setFolderSel(id === 'folder')
    setModelSourceId(id)
    setBrowse(null) // expected URLs change with the source → close stale listing
    setCatalogOpen(false)
    if (id === 'custom' && custom) {
      setCustomBase(custom)
      await runProbe('custom', custom)
    }
  }

  /** save a proxy/self-hosted base for a source and re-probe it */
  const saveBase = async (id: 'hf' | 'mirror' | 'local') => {
    const url = (baseDraft[id] ?? '').trim()
    setModelBaseOverride(id, url)
    setSel(id)
    setModelSourceId(id)
    setBrowse(null)
    await runProbe(id, url || defaultSourceBase(id))
  }

  /** reset a source's base override to the shipped default */
  const saveBase2 = async (id: 'hf' | 'mirror' | 'local', url: string) => {
    setModelBaseOverride(id, url)
    setBrowse(null)
    await runProbe(id, defaultSourceBase(id))
  }

  /** effective base for the selected source (override > default; custom handled apart) */
  const baseOf = (id: ModelSourceId): string =>
    id === 'custom' ? custom : EDITABLE_BASE.has(id) ? effectiveSourceBase(id as 'hf' | 'mirror' | 'local') : (MODEL_SOURCES.find((s) => s.id === id)?.base ?? '')

  const saveCustom = async () => {
    const url = custom.trim()
    if (!url) return
    setCustomBase(url)
    setSel('custom')
    setModelSourceId('custom')
    await runProbe('custom', url)
  }

  const apply = () => {
    setSaved(true)
    setTimeout(() => window.location.reload(), 700)
  }

  const copy = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(tag)
      setTimeout(() => setCopied((c) => (c === tag ? null : c)), 1600)
    } catch { /* clipboard denied */ }
  }

  const onFolderPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    setImportErr('')
    if (!files || files.length === 0) return
    setImporting({ done: 0, total: files.length, currentFile: '', bytes: 0 })
    try {
      const summary = await importModelFolder(files, (p) => setImporting(p))
      setImportDone(summary)
      setUsage(getModelUsage())
      // refresh an open browse panel for a folder dir with the new manifest
      if (browse) await toggleBrowse(browse.dir, true)
    } catch (err) {
      setImportErr(String((err as Error)?.message ?? err))
    } finally {
      setImporting(null)
      e.target.value = '' // allow re-picking the same folder
    }
  }

  const onClearImport = async () => {
    await clearImportedModels()
    setImportDone(null)
    setUsage(getModelUsage())
    setBrowse(null)
  }

  /** open/close the file listing for one model dir */
  const toggleBrowse = async (dir: string, forceOpen = false) => {
    if (!forceOpen && browse?.dir === dir) { setBrowse(null); return }
    setBrowse({ dir, data: { loading: true, files: [] } })
    try {
      if (sel === 'folder') {
        const s = importDone ?? getImportSummary()
        if (!s) {
          setBrowse({ dir, data: { loading: false, note: '尚未导入模型文件夹 — 先在下方选择 models 文件夹导入', files: [] } })
          return
        }
        const files: BrowseFile[] = Object.entries(s.files)
          .filter(([p]) => p.startsWith(dir + '/'))
          .map(([p, size]) => ({ name: p.slice(dir.length + 1), size, ok: true }))
        setBrowse({
          dir,
          data: { loading: false, files, note: files.length ? `已导入的本机文件，共 ${files.length} 个（存于浏览器缓存）` : '该目录未包含在导入的文件夹中' },
        })
        return
      }
      // 1) real files downloaded by transformers.js live in Cache Storage
      const fromCache = new Map<string, BrowseFile>()
      try {
        const names = await caches.keys()
        for (const n of names) {
          if (n === FOLDER_CACHE) continue
          const c = await caches.open(n)
          for (const req of await c.keys()) {
            const u = req.url
            if (!/^https?:/i.test(u) || !u.includes(`/${dir}/`)) continue
            const res = await c.match(req)
            // content-length is often absent on stored responses — fall back
            // to the actual body length (response is already in memory)
            let len = Number(res?.headers.get('content-length') ?? '')
            if (!(Number.isFinite(len) && len > 0)) len = await res?.clone().arrayBuffer().then((b) => b.byteLength).catch(() => 0) ?? 0
            const rel = u.split(`/${dir}/`)[1]?.split('?')[0] ?? u
            if (rel) fromCache.set(rel, { name: rel, size: Number.isFinite(len) && len > 0 ? len : null, ok: true })
          }
        }
      } catch { /* Cache API unavailable */ }
      if (fromCache.size > 0) {
        setBrowse({ dir, data: { loading: false, files: [...fromCache.values()].sort((a, b) => a.name.localeCompare(b.name)), note: '浏览器缓存中已下载的文件（真实清单，按需累积）' } })
        return
      }
      // 2) no cache entries → probe the known directory layout by headers
      const base = resolveModelDirIn(sel, dir as 'kokoro' | 'kokoro-zh' | 'whisper-base' | 'whisper-small')
      const known = KNOWN_FILES[dir] ?? []
      const probed = await Promise.all(known.map(async (f) => {
        const r = await probeFile(base + f)
        return { name: f, size: r.size, ok: r.ok } as BrowseFile
      }))
      const files: BrowseFile[] = [...probed]
      if (dir === 'kokoro' || dir === 'kokoro-zh') {
        files.push({ name: 'voices/*.bin（音色文件，按需加载）', size: null, ok: null })
      }
      setBrowse({ dir, data: { loading: false, files, note: '目录清单探测（✗ = 该文件不存在或尚未下载，首次使用时按需获取）' } })
    } catch (err) {
      setBrowse({ dir, data: { loading: false, error: String((err as Error)?.message ?? err), files: [] } })
    }
  }

  const ProbeIcon = ({ id }: { id: string }) => {
    const st = probe[id]
    if (st === 'loading') return <Loader2 className="h-3 w-3 animate-spin text-sky-400" />
    if (!st) return null
    return st.ok
      ? <span className="flex items-center gap-1 text-[10px] text-emerald-400"><CheckCircle2 className="h-3 w-3" />{st.ms}ms</span>
      : <span className="flex items-center gap-1 text-[10px] text-red-400"><XCircle className="h-3 w-3" />不通</span>
  }

  const SourceIcon = ({ id }: { id: ModelSourceId }) =>
    id === 'local' ? <HardDrive className="h-3.5 w-3.5 shrink-0" />
    : id === 'folder' ? <FolderOpen className="h-3.5 w-3.5 shrink-0" />
    : id === 'custom' ? <Server className="h-3.5 w-3.5 shrink-0" />
    : <Cloud className="h-3.5 w-3.5 shrink-0" />

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="fade-in flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl border border-zinc-700/80 bg-zinc-900 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {/* header */}
        <div className="flex items-center gap-2 border-b border-zinc-800 px-5 py-3">
          <Globe className="h-4.5 w-4.5 shrink-0 text-sky-400" />
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-zinc-100">模型与网络设置</h3>
            <p className="truncate text-[10px] text-zinc-500">模型约 630MB，首次使用时下载并缓存到浏览器，之后可离线复用</p>
          </div>
          <button className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300" onClick={onClose} title="关闭">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* body — compact enough to avoid scrolling on typical screens */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-3">
          {/* ===== currently-in-use models (always visible, one line per model) ===== */}
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-300">
              <Clock className="h-3.5 w-3.5 text-sky-400" />当前使用的模型
            </div>
            <div className="space-y-1">
              {MODEL_ROWS.map((dir) => {
                const u = usage.find((x) => x.dir === dir)?.usage ?? null
                const url = u?.url ?? resolveModelDirIn(sel, dir)
                const copyUrl = copyableUrl(dir, url)
                const open = browse?.dir === dir
                return (
                  <div key={dir} className="rounded border border-zinc-800 bg-zinc-950/60">
                    <div className="flex items-center gap-2 px-2 py-1.5">
                      <span className="w-36 shrink-0 truncate text-[11px] font-medium text-zinc-300" title={DIR_LABEL[dir]}>{DIR_LABEL[dir] ?? dir}</span>
                      <code className="min-w-0 flex-1 truncate text-[10px] text-zinc-500" title={copyUrl}>{url}</code>
                      {u
                        ? <span className="shrink-0 text-[10px] text-zinc-600">{timeAgo(u.ts)}</span>
                        : <span className="shrink-0 text-[10px] text-amber-500/80" title="本项目还没用到过这个模型，浏览器里没有它的缓存。在编辑器里做一次对应的操作（中文/英文配音会加载 TTS 模型，点「识别」会加载 Whisper），首次会自动从上方所选来源下载并缓存">尚未加载</span>}
                      <button
                        className="shrink-0 rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                        title={copyUrl === url ? '复制下载地址' : '复制可下载的镜像地址（站内路径无法直接下载）'}
                        onClick={() => void copy(copyUrl, dir)}
                      >
                        {copied === dir ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        className="shrink-0 rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                        title={open ? '收起文件列表' : '查看该目录的文件'}
                        onClick={() => void toggleBrowse(dir)}
                      >
                        {open ? <ChevronUp className="h-3.5 w-3.5" /> : <FolderOpen className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                    {open && (
                      <div className="border-t border-zinc-800/80 px-2 py-1.5">
                        {browse!.data.loading && (
                          <p className="flex items-center gap-1.5 py-1 text-[10px] text-zinc-500">
                            <Loader2 className="h-3 w-3 animate-spin text-sky-400" />正在读取文件列表…
                          </p>
                        )}
                        {browse!.data.error && <p className="py-1 text-[10px] text-red-400">{browse!.data.error}</p>}
                        {!browse!.data.loading && !browse!.data.error && (
                          <>
                            {browse!.data.note && <p className="pb-1 text-[10px] leading-relaxed text-zinc-600">{browse!.data.note}</p>}
                            <div className="max-h-36 space-y-px overflow-y-auto font-mono text-[10px]">
                              {browse!.data.files.map((f) => (
                                <div key={f.name} className="flex items-center justify-between gap-2 rounded px-1 py-0.5 odd:bg-zinc-900/70">
                                  <span className={`flex min-w-0 items-center gap-1 ${f.ok === false ? 'text-zinc-600' : 'text-zinc-300'}`}>
                                    {f.ok === true ? <Check className="h-2.5 w-2.5 shrink-0 text-emerald-500" />
                                      : f.ok === false ? <X className="h-2.5 w-2.5 shrink-0 text-zinc-700" />
                                      : <FileText className="h-2.5 w-2.5 shrink-0 text-zinc-600" />}
                                    <span className="truncate" title={f.name}>{f.name}</span>
                                  </span>
                                  <span className="shrink-0 text-zinc-600">{f.size != null ? formatBytes(f.size) : ''}</span>
                                </div>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* ===== sources ===== */}
          <div>
            <div className="mb-1.5 text-xs font-medium text-zinc-300">从哪里下载</div>
            <div className="space-y-1">
              {MODEL_SOURCES.map((s) => {
                const active = sel === s.id
                return (
                  <div key={s.id} className={`rounded border ${active ? 'border-sky-500 bg-sky-950/40' : 'border-zinc-800 bg-zinc-950/60'}`}>
                    <button
                      onClick={() => void pick(s.id)}
                      className="flex w-full items-center gap-2 px-2 py-1.5 text-left transition-colors hover:border-zinc-600"
                    >
                      <span className={active ? 'text-sky-400' : 'text-zinc-500'}><SourceIcon id={s.id} /></span>
                      <span className={`text-xs font-medium ${active ? 'text-sky-300' : 'text-zinc-200'}`}>{s.label}</span>
                      {s.id === 'folder' && importDone && (
                        <span className="rounded bg-emerald-950/60 px-1.5 py-0.5 text-[10px] text-emerald-400">已导入 {formatBytes(importDone.totalBytes)}</span>
                      )}
                      <span className="ml-auto"><ProbeIcon id={s.id} /></span>
                      {!active && s.id !== 'folder' && (
                        <button
                          className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                          title="测试连通性"
                          onClick={(e) => { e.stopPropagation(); void runProbe(s.id, s.base || custom) }}
                        >
                          <RefreshCw className="h-3 w-3" />
                        </button>
                      )}
                    </button>
                    {active && <p className="px-2 pb-1.5 text-[10px] leading-relaxed text-zinc-500">{s.desc}</p>}

                    {/* proxy / self-hosted base override for hf / mirror / local */}
                    {active && EDITABLE_BASE.has(s.id) && (
                      <div className="border-t border-sky-900/50 px-2 py-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[10px] text-zinc-400" title="换成你自己的反向代理域名或自建目录，保持模型目录结构不变即可">下载地址{baseDraft[s.id] ? '（自定义代理）' : ''}</label>
                          {(baseDraft[s.id] ?? '') !== '' && (
                            <button
                              className="rounded p-0.5 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-sky-400"
                              title="恢复默认地址"
                              onClick={() => { setBaseDraft((b) => ({ ...b, [s.id]: '' })); void saveBase2(s.id as 'hf' | 'mirror' | 'local', '') }}
                            >
                              恢复默认
                            </button>
                          )}
                        </div>
                        <div className="mt-1 flex gap-1.5">
                          <input
                            value={baseDraft[s.id] ?? ''}
                            onChange={(e) => setBaseDraft((b) => ({ ...b, [s.id]: e.target.value }))}
                            placeholder={defaultSourceBase(s.id)}
                            className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[10px] text-zinc-200 outline-none focus:border-sky-600"
                          />
                          <button className="btn-ghost shrink-0 !py-1 text-[10px]" onClick={() => void saveBase(s.id as 'hf' | 'mirror' | 'local')}>保存并测试</button>
                        </div>
                        <p className="mt-1 truncate font-mono text-[10px] text-zinc-600" title={baseOf(s.id)}>当前生效：{baseOf(s.id)}</p>
                      </div>
                    )}

                    {/* model catalog: names/versions + exact download URLs for the active source */}
                    {active && s.id !== 'folder' && (
                      <div className="border-t border-zinc-800/80 px-2 py-2" onClick={(e) => e.stopPropagation()}>
                        <button className="flex w-full items-center gap-1 text-[10px] text-zinc-400 hover:text-zinc-200" onClick={() => setCatalogOpen((o) => !o)}>
                          {catalogOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                          模型清单（名称 / 版本 / 下载地址）
                        </button>
                        {catalogOpen && (
                          <div className="mt-1.5 space-y-1">
                            {MODEL_CATALOG.map((m) => {
                              const url = resolveModelDirIn(sel, m.dir, baseOf(sel))
                              return (
                                <div key={m.dir} className="rounded border border-zinc-800 bg-zinc-950/60 px-1.5 py-1">
                                  <div className="flex items-center gap-2">
                                    <span className="shrink-0 text-[10px] font-medium text-zinc-300">{m.label}</span>
                                    <code className="min-w-0 flex-1 truncate font-mono text-[10px] text-zinc-500" title={m.repo}>{m.repo}</code>
                                    <button
                                      className="shrink-0 rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                                      title="复制该模型的下载地址"
                                      onClick={() => void copy(url, 'cat-' + m.dir)}
                                    >
                                      {copied === 'cat-' + m.dir ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                                    </button>
                                  </div>
                                  <code className="mt-0.5 block truncate font-mono text-[10px] text-zinc-600" title={url}>{url}</code>
                                </div>
                              )
                            })}
                            <p className="text-[10px] leading-relaxed text-zinc-600">
                              地址跟随上方来源与代理设置；网络受限时可复制后自行下载，再用「本机模型文件夹」导入。
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {s.id === 'custom' && active && (
                      <div className="flex gap-2 px-2 pb-2" onClick={(e) => e.stopPropagation()}>
                        <input
                          value={custom}
                          onChange={(e) => setCustom(e.target.value)}
                          placeholder="https://your-cdn.example.com/models/"
                          className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200 outline-none focus:border-sky-600"
                        />
                        <button className="btn-ghost shrink-0 !py-1 text-xs" onClick={() => void saveCustom()}>保存并测试</button>
                      </div>
                    )}

                    {/* folder source: import UI when active */}
                    {s.id === 'folder' && active && (
                      <div className="border-t border-sky-900/50 p-2" onClick={(e) => e.stopPropagation()}>
                        <input id="tabdub-model-folder" type="file" multiple hidden onChange={(e) => void onFolderPicked(e)}
                          // @ts-expect-error non-standard but widely supported (Chrome/Edge/Safari)
                          webkitdirectory="" directory=""
                        />
                        {!importing && (
                          <button className="btn-primary w-full !py-1.5 text-xs" onClick={() => document.getElementById('tabdub-model-folder')?.click()}>
                            <span className="flex items-center justify-center gap-1.5"><FolderOpen className="h-3.5 w-3.5" />选择 models 文件夹导入</span>
                          </button>
                        )}
                        {importing && (
                          <div className="space-y-1">
                            <div className="flex justify-between text-[10px] text-zinc-400">
                              <span>导入中 {importing.done}/{importing.total}</span>
                              <span>{formatBytes(importing.bytes)}</span>
                            </div>
                            <div className="h-1 overflow-hidden rounded-full bg-zinc-800">
                              <div className="h-full bg-sky-500 transition-all" style={{ width: `${Math.round((importing.done / Math.max(1, importing.total)) * 100)}%` }} />
                            </div>
                            <p className="truncate text-[10px] text-zinc-600">{importing.currentFile}</p>
                          </div>
                        )}
                        {importErr && <p className="mt-1.5 text-[10px] leading-relaxed text-red-400">{importErr}</p>}
                        {importDone && (
                          <div className="mt-1.5 rounded border border-zinc-800 bg-zinc-950/60 p-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] text-emerald-400">已导入 {Object.keys(importDone.files).length} 个文件 · {formatBytes(importDone.totalBytes)}</span>
                              <button className="flex items-center gap-1 rounded p-0.5 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-red-400" onClick={() => void onClearImport()}>
                                <Trash2 className="h-3 w-3" />清除
                              </button>
                            </div>
                            <p className="mt-1 text-[10px] leading-relaxed text-zinc-500">
                              {['kokoro', 'kokoro-zh', 'whisper-base', 'whisper-small'].map((d) => {
                                const has = Object.keys(importDone.files).some((f) => f.startsWith(d + '/'))
                                return <span key={d} className={`mr-2 ${has ? 'text-zinc-400' : 'text-zinc-700'}`}>{has ? '✓' : '✗'} {d}</span>
                              })}
                              — 缺失的目录在用到时才需要。
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* CN guidance — one compact line */}
          <p className="flex items-start gap-1 text-[10px] leading-relaxed text-amber-200/70">
            <Info className="mt-0.5 h-3 w-3 shrink-0" />
            中国大陆用户：直连 HuggingFace 需自备 VPN；镜像探测不通时可改用官方源 + VPN，或将已下载的模型文件夹直接导入（本机模型文件夹）。
          </p>
        </div>

        {/* footer */}
        <div className="flex items-center justify-between gap-3 border-t border-zinc-800 px-5 py-2.5">
          <p className="truncate text-[10px] text-zinc-500">切换来源后需刷新生效{folderSel && <span className="ml-1 text-sky-400">（文件夹来源即时生效）</span>}{saved && <span className="ml-1 text-emerald-400">即将刷新…</span>}</p>
          <div className="flex shrink-0 gap-2">
            <button className="btn-ghost !py-1 text-xs" onClick={onClose}>关闭</button>
            <button className="btn-primary !py-1 text-xs" onClick={apply} disabled={saved}>
              应用并刷新
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
