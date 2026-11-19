import { useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useProject } from './stores/project'
import { decodeToPcm16k, transcribe } from './engines/whisper'
import { warmupTTS } from './engines/tts'
import { classifyAll } from './lib/duration'
import { detectLang } from './lib/lang'
import { loadT2S, simplifyZh } from './lib/zh'
import { loadVideo, type ProjectRow } from './lib/db'
import { useT } from './i18n'
import Sidebar from './components/Sidebar'
import UploadZone from './components/UploadZone'
import PreviewPlayer from './components/PreviewPlayer'
import Timeline from './components/timeline/Timeline'
import SegmentList from './components/editor/SegmentList'
import TranslatePanel from './components/editor/TranslatePanel'
import StylePanel from './components/editor/StylePanel'
import DubPanel from './components/editor/DubPanel'
import ExportPanel from './components/editor/ExportPanel'
import { TooltipLayer } from './components/Tooltip'

type Phase = 'upload' | 'asr' | 'edit'
type RailTab = 'sub' | 'style' | 'dub' | 'export'

export default function App() {
  const t = useT()
  const row = useProject((s) => s.row)
  const progress = useProject((s) => s.progress)
  const setProgress = useProject((s) => s.setProgress)
  const exportStatus = useProject((s) => s.exportStatus)
  const initProject = useProject((s) => s.initProject)
  const setSegments = useProject((s) => s.setSegments)
  const [phase, setPhase] = useState<Phase>('upload')
  const [railTab, setRailTab] = useState<RailTab>('sub')
  /** collapsed sidebar (icon rail) — remembered across sessions */
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('tabdub-sidebar') === 'collapsed')
  const toggleSidebar = () =>
    setSidebarCollapsed((v) => {
      localStorage.setItem('tabdub-sidebar', v ? 'open' : 'collapsed')
      return !v
    })

  const openRow = (r: ProjectRow) => {
    // restore persisted per-track flags; legacy "original deleted" was the old mute
    // flag → migrate it to hidden (same user intent, better semantics)
    const persistedDeleted = { ...r.deletedTracks }
    delete persistedDeleted.original // original now lives under hiddenTracks
    const persistedHidden = { ...r.hiddenTracks }
    persistedHidden.original = r.hiddenTracks?.original ?? r.deletedTracks?.original ?? false
    useProject.setState({
      row: r,
      duration: r.meta.duration,
      flags: classifyAll(r.segments),
      selectedIds: [],
      undoStack: [],
      undoAvailable: false,
      videoFile: null,
      videoUrl: null,
      videoLoading: true, // until the persisted video blob is restored (or found missing)
      deletedTracks: { video: false, original: false, dub: false, sub: false, ...persistedDeleted },
      hiddenTracks: { video: false, original: false, dub: false, sub: false, ...persistedHidden },
      trackLocks: { video: false, original: false, dub: false, sub: false, ...r.trackLocks },
      exportStatus: 'idle',
    })
    setPhase('edit')
    // warm the TTS model in the background so a later 试听 doesn't pay the cold load
    void warmupTTS()
    // restore the persisted video (File survives in IndexedDB as a Blob)
    void loadVideo(r.id)
      .then((rec) => {
        if (useProject.getState().row?.id !== r.id) return // user switched away meanwhile
        if (rec) {
          const file = new File([rec.blob], rec.name, { type: rec.type })
          const url = URL.createObjectURL(file)
          useProject.setState({ videoFile: file, videoUrl: url, videoLoading: false })
        } else {
          useProject.setState({ videoLoading: false }) // legacy project → re-attach zone
        }
      })
      .catch(() => useProject.setState({ videoLoading: false }))
  }

  const newProject = () => {
    useProject.setState({ row: null, videoFile: null, videoUrl: null, selectedIds: [] })
    setPhase('upload')
  }

  const handleFile = async (file: File, duration: number) => {
    initProject(file, duration)
    setPhase('asr')
    try {
      setProgress({ stage: 'asr', message: t('读取音频…'), progress: -1 })
      const pcm = await decodeToPcm16k(file)
      // speech language hint (user-selectable): Whisper auto-detect often mislabels
      // short Chinese audio as English — a forced 'zh'/'en' avoids that entirely
      const asrLang = useProject.getState().asrLang
      const segs = await transcribe(pcm, 16000, {
        size: 'whisper-small',
        language: asrLang === 'auto' ? 'auto' : asrLang,
        onProgress: (p) => setProgress({ stage: 'asr', message: p.message, progress: p.progress }),
      })
      // forced language → transcript goes straight into that field; auto → infer
      // from the transcript itself (English text must land in `en`, not `zh`)
      const lang = asrLang === 'auto' ? detectLang(segs.map((s) => s.text)) : asrLang
      // 中文必须输出简体（Whisper-small 常输出繁体）— OpenCC t→s 懒加载转换
      if (lang === 'zh') await loadT2S()
      setSegments(
        segs.map((s, i) => ({
          id: `seg_${Date.now()}_${i}`,
          start: s.start,
          end: Math.max(s.end, s.start + 0.4),
          zh: lang === 'zh' ? simplifyZh(s.text) : '',
          en: lang === 'en' ? s.text : '',
          lowConfidence: false,
        })),
        'asr',
        t('识别完成'),
      )
      useProject.setState({ subtitleLang: lang })
      setPhase('edit')
      setProgress({ stage: 'idle', message: '', progress: 0 })
      // warm the TTS model in the background NOW so a later 试听 doesn't pay the cold load
      void warmupTTS()
    } catch (e) {
      setProgress({ stage: 'idle', message: '', progress: 0 })
      setPhase('upload')
      alert(t('识别失败：{msg}\n\n请确认 models/ 下的模型文件存在（pnpm models）', { msg: (e as Error).message }))
    }
  }

  let content: React.ReactNode
  if (phase === 'upload' && !row) {
    content = <UploadZone onFile={(f, d) => void handleFile(f, d)} />
  } else if (phase === 'asr' || (!row && phase === 'edit')) {
    content = (
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 p-6">
        <Loader2 className="h-8 w-8 animate-spin text-sky-500" />
        <p className="text-sm text-zinc-300">{progress.message || t('处理中…')}</p>
        {progress.progress >= 0 ? (
          <div className="h-1.5 w-72 overflow-hidden rounded bg-zinc-800">
            <div className="h-full bg-sky-500 transition-all" style={{ width: `${Math.round(progress.progress * 100)}%` }} />
          </div>
        ) : (
          /* indeterminate bar — transform-only animation keeps running even under load */
          <div className="relative h-1.5 w-72 overflow-hidden rounded bg-zinc-800">
            <div className="indet-bar absolute h-full w-1/3 rounded bg-sky-500" />
          </div>
        )}
        <p className="text-xs text-zinc-500">{t('识别在你的浏览器本地进行（Web Worker），视频不会上传')}</p>
      </div>
    )
  } else {
    content = (
      <div key={row?.id ?? 'edit'} className="fade-in flex min-h-0 flex-1 flex-col gap-3 p-3">
        <header className="flex items-center justify-between px-1">
          <p className="truncate text-xs text-zinc-500">
            {t('当前项目：')}<span className="text-zinc-300">{row?.meta?.name}</span> · {row?.meta?.videoName}
          </p>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[1fr_400px]">
          {/* left: preview + timeline, height-constrained — the ONLY scrollbars live
              inside the timeline's horizontal scroller, the middle column never scrolls */}
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
            <PreviewPlayer />
            <Timeline />
          </div>
          {/* right rail: fixed height, tabbed (字幕+样式 / 配音 / 导出) */}
          <div className="flex min-h-0 flex-col max-lg:min-h-[560px]">
            <div className="mb-2 flex shrink-0 gap-1 rounded-lg bg-zinc-900 p-1" role="tablist">
              {([['sub', t('字幕')], ['style', t('样式')], ['dub', t('配音')], ['export', t('导出')]] as const).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={railTab === id}
                  className={`flex-1 rounded-md px-3 py-1 text-xs font-medium transition-colors duration-150 ${
                    railTab === id ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                  onClick={() => setRailTab(id)}
                >
                  {label}
                  {/* export status dot: running = pulsing yellow, done = green (hover for details) */}
                  {id === 'export' && exportStatus !== 'idle' && (
                    <span
                      className={`ml-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${
                        exportStatus === 'running' ? 'animate-pulse bg-amber-400' : 'bg-emerald-400'
                      }`}
                      title={exportStatus === 'running' ? t('正在导出，请不要刷新页面') : t('导出完成 — 文件已开始下载')}
                    />
                  )}
                </button>
              ))}
            </div>
            {/* keyed wrapper → gentle fade when switching rail tabs */}
            <div key={railTab} className="fade-in flex min-h-0 min-w-0 flex-1 flex-col">
              {railTab === 'sub' && (
                <>
                  <h2 className="mb-2 shrink-0 text-sm font-semibold text-zinc-300">
                    {t('字幕（{n} 段）— 点击时间播放，双击编辑；行内彩色图标悬停可查看说明', { n: row?.segments.length ?? 0 })}
                  </h2>
                  <SegmentList />
                  <TranslatePanel />
                </>
              )}
              {railTab === 'style' && (
                <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
                  <StylePanel />
                </div>
              )}
              {railTab === 'dub' && (
                <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
                  <DubPanel />
                </div>
              )}
              {railTab === 'export' && (
                <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
                  <ExportPanel />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full w-full">
      <Sidebar currentId={row?.id} onOpen={openRow} onNew={newProject} collapsed={sidebarCollapsed} onToggleCollapse={toggleSidebar} />
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">{content}</main>
      {/* 全局自定义 tooltip 浮层（原生 title 在部分环境不弹/延迟不可控） */}
      <TooltipLayer />
    </div>
  )
}
