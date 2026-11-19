/**
 * 导出面板（plan §4.5，本轮 UX 重构）：
 * - 副产物：SRT/ASS/TXT（保留快捷下载）
 * - 成片：单一「导出成片」按钮 → 确认弹框（轨道勾选 + 音量 + 说明 + 动态预估时长）
 *   → 确认后弹框关闭、整个内容区变为导出中动效，rail tab 标题出现状态点
 *   （导出中=黄色脉冲 / 完成=绿色，hover 有 tooltip；状态存 store 供 App 共享）
 * - WebCodecs 硬件烧录（默认）/ ffmpeg 兜底 / 视频流直拷快速路径
 */
import { useState } from 'react'
import { Download, Loader2, Music, AudioLines, Video, Captions, CheckCircle2, Film } from 'lucide-react'
import { useProject, keptOf } from '../../stores/project'
import { buildSrt, buildTxt } from '../../lib/srt'
import { buildAss } from '../../lib/ass'
import { webcodecsSupported, exportBurnIn } from '../../engines/export/webcodecs'
import { exportBurnInFallback } from '../../engines/export/fallback'
import { muxDubOnly } from '../../engines/ffmpeg'
import { blobToAudioBuffer } from '../../engines/tts'
import { useT } from '../../i18n'

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
}

/** confirm-dialog options: one checkbox per track (视频/字幕/配音/原音) + audio volumes */
interface ExportOpts {
  video: boolean // re-encode + (optionally) burn subtitles; off = stream-copy the picture
  sub: boolean
  dub: boolean
  orig: boolean
  dubVolume: number
  origVolume: number
}

const fmtDur = (s: number, t: (k: string, p?: Record<string, string | number>) => string) => {
  const m = Math.floor(s / 60)
  const r = Math.round(s % 60)
  return m > 0 ? t('约 {m} 分 {r} 秒', { m, r }) : t('约 {r} 秒', { r })
}

export default function ExportPanel() {
  const t = useT()
  const row = useProject((s) => s.row)
  const videoFile = useProject((s) => s.videoFile)
  const subtitleLang = useProject((s) => s.subtitleLang)
  const hiddenTracks = useProject((s) => s.hiddenTracks)
  const deletedTracks = useProject((s) => s.deletedTracks)
  const setExportStatus = useProject((s) => s.setExportStatus)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [ratio, setRatio] = useState(0)
  // dialog options are (re)initialized every time the dialog opens → always reflect
  // the current hidden-state of the original track
  const [opts, setOpts] = useState<ExportOpts>({
    video: true,
    sub: true,
    dub: true,
    orig: false,
    dubVolume: 1,
    origVolume: 0.5,
  })

  if (!row || !videoFile) return null
  const proj = row // narrowed alias for use inside async closures
  const base = proj.meta.name
  const dubCount = row.segments.filter((s) => s.audio).length
  const origAvailable = !hiddenTracks.original && !deletedTracks.original

  const openConfirm = () => {
    setOpts((o) => ({ ...o, orig: origAvailable }))
    setMsg('')
    setConfirmOpen(true)
  }

  const downloadText = (text: string, filename: string) => download(filename, new Blob([text], { type: 'text/plain;charset=utf-8' }))

  const doDownloadText = (kind: string) => {
    const segs = row.segments
    if (kind === 'srt-cur') {
      const lang = subtitleLang === 'zh' ? 'zh' : 'en'
      downloadText(buildSrt(segs, lang), `${base}.${lang}.srt`)
    }
    if (kind === 'srt-en') downloadText(buildSrt(segs, 'en'), `${base}.en.srt`)
    if (kind === 'srt-bilingual') downloadText(buildSrt(segs, 'bilingual'), `${base}.bilingual.srt`)
    if (kind === 'srt-zh') downloadText(buildSrt(segs, 'zh'), `${base}.zh.srt`)
    if (kind === 'ass') downloadText(buildAss(segs, row.style, { width: 1920, height: 1080 }, true), `${base}.ass`)
    if (kind === 'txt') downloadText(buildTxt(segs, 'en'), `${base}.en.txt`)
  }

  /** 把启用中的配音段渲染成一条按时间轴摆放的完整音轨（未启用 → null） */
  async function buildDubBuffer(): Promise<AudioBuffer | null> {
    if (!opts.dub) return null
    const dubSegs = proj.segments.filter((s) => s.audio)
    if (!dubSegs.length) return null
    const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext
    const probe = new AC()
    const buffers = await Promise.all(dubSegs.map((s) => blobToAudioBuffer(s.audio!)))
    let maxEnd = proj.meta.duration
    dubSegs.forEach((s, i) => { maxEnd = Math.max(maxEnd, s.start + buffers[i].duration) })
    const offline = new (window as any).OfflineAudioContext(2, Math.ceil((maxEnd + 1) * 48000), 48000)
    dubSegs.forEach((s, i) => {
      const src = offline.createBufferSource()
      src.buffer = buffers[i]
      src.connect(offline.destination)
      src.start(s.start)
    })
    const rendered = await offline.startRendering()
    await probe.close()
    return rendered
  }

  /** dynamic duration estimate for the confirm dialog (WebCodecs hardware path) */
  const estimate = (() => {
    const dur = proj.meta.duration || 0
    const anyAudio = opts.dub || opts.orig
    if (!opts.video) return fmtDur(dur * 0.08 + 6, t) // stream-copy + remux audio
    return fmtDur(dur * (anyAudio ? 0.55 : 0.45) + 15, t) // decode → draw → hw encode
  })()

  const exportVideo = async () => {
    setConfirmOpen(false)
    setBusy(true)
    setMsg('')
    setRatio(0)
    setExportStatus('running')
    try {
      if (!opts.dub && !opts.orig) {
        throw new Error(t('至少要保留一条音轨（配音或原音）— 成片不能没有声音'))
      }
      if (opts.video && opts.sub && row.segments.length === 0) {
        throw new Error(t('还没有字幕可烧录 — 先识别或手动添加字幕，或取消勾选「字幕」'))
      }

      // prep stages surface in the progress line — without these the bar sits at 0%
      // for tens of seconds (audio decode + offline mix) and export feels hung
      setRatio(0.01)
      setMsg(opts.orig ? t('解码原声…') : t('准备中…'))
      const origBuf = opts.orig
        ? await blobToAudioBuffer(videoFile).catch(() => {
            setMsg(t('原音轨解码失败，将只使用其余音轨'))
            return null
          })
        : null
      setRatio(0.03)
      setMsg(opts.dub ? t('混音配音轨…') : t('准备中…'))
      const dubBuffer = await buildDubBuffer()
      if (!dubBuffer && !origBuf) {
        throw new Error(t('没有可用的声音：配音轨尚未合成语音，原音轨也无法解码'))
      }
      setRatio(0.05)
      setMsg(opts.video ? t('开始编码视频…') : t('封装音视频…'))

      let blob: Blob
      if (!opts.video) {
        // fast path: video stream copy (kept intervals) + replaced mixed audio, seconds-level
        const { renderMixToWav } = await import('../../engines/export/webcodecs')
        const mixedWav = await renderMixToWav({
          dubBuffer, originalAudioBuffer: origBuf, dubVolume: opts.dubVolume, originalVolume: opts.origVolume, duration: proj.meta.duration, kept: keptOf(proj),
        })
        blob = await muxDubOnly(videoFile, mixedWav!, (r) => setRatio(r), keptOf(proj))
      } else if (!webcodecsSupported()) {
        // ffmpeg fallback: offline-mix to wav first, then ASS burn-in
        const { renderMixToWav } = await import('../../engines/export/webcodecs')
        const mixedWav = await renderMixToWav({
          dubBuffer, originalAudioBuffer: origBuf, dubVolume: opts.dubVolume, originalVolume: opts.origVolume, duration: proj.meta.duration, kept: keptOf(proj),
        })
        blob = await exportBurnInFallback({
          videoFile,
          segments: opts.sub ? proj.segments : [],
          style: proj.style,
          dims: { width: 1920, height: 1080 },
          dubWav: mixedWav,
          kept: keptOf(proj),
          onProgress: (r, m) => { setRatio(r); setMsg(m) },
        })
      } else {
        // WebCodecs primary; ANY failure (odd containers mp4box can't parse, encoder
        // limits, …) automatically degrades to the ffmpeg.wasm fallback so the export
        // still succeeds instead of dead-ending
        try {
          blob = await exportBurnIn({
            videoFile,
            segments: opts.sub ? proj.segments : [],
            style: proj.style,
            dubBuffer,
            originalAudioBuffer: origBuf,
            dubVolume: opts.dubVolume,
            originalVolume: opts.origVolume,
            kept: keptOf(proj),
            onProgress: (r, m) => { setRatio(r); setMsg(m) },
          })
        } catch (hwErr) {
          setMsg(t('硬件导出失败（{msg}）— 自动切换 ffmpeg 兜底…', { msg: (hwErr as Error).message.slice(0, 80) }))
          setRatio(0.02)
          const { renderMixToWav } = await import('../../engines/export/webcodecs')
          const mixedWav = await renderMixToWav({
            dubBuffer, originalAudioBuffer: origBuf, dubVolume: opts.dubVolume, originalVolume: opts.origVolume, duration: proj.meta.duration, kept: keptOf(proj),
          })
          blob = await exportBurnInFallback({
            videoFile,
            segments: opts.sub ? proj.segments : [],
            style: proj.style,
            dims: { width: 1920, height: 1080 },
            dubWav: mixedWav,
            kept: keptOf(proj),
            onProgress: (r, m) => { setRatio(r); setMsg(m) },
          })
        }
      }
      download(`${base}.burned.mp4`, blob)
      setMsg(t('导出完成'))
      setExportStatus('done')
    } catch (e) {
      setMsg(t('导出失败：{msg}', { msg: (e as Error).message }))
      setExportStatus('idle') // failed → no status dot (error is surfaced in the panel)
    } finally {
      setBusy(false)
    }
  }

  /* ---------- exporting: the WHOLE panel content becomes the loading state ---------- */
  if (busy) {
    return (
      <div className="panel flex min-h-[420px] flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="relative">
          <Loader2 className="h-10 w-10 animate-spin text-sky-500" />
          <Film className="absolute inset-0 m-auto h-4 w-4 text-sky-300/70" />
        </div>
        <p className="text-sm font-medium text-zinc-100">{t('正在导出成片…')}</p>
        <div className="h-1.5 w-64 overflow-hidden rounded bg-zinc-800">
          <div className="h-full bg-sky-500 transition-all" style={{ width: `${Math.max(3, Math.round(ratio * 100))}%` }} />
        </div>
        <p className="text-xs text-zinc-400">{msg || t('处理中…')}（{Math.round(ratio * 100)}%）</p>
        <p className="text-[11px] text-amber-400/90">{t('导出期间请不要刷新或关闭页面 — 完成后「导出」标签会出现绿点，文件自动下载')}</p>
      </div>
    )
  }

  return (
    <div className="panel space-y-3 p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-200">
        <Download className="h-4 w-4" /> {t('导出')}
      </h3>

      <div className="flex flex-wrap gap-1.5">
        <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => doDownloadText('srt-cur')}>
          {subtitleLang === 'zh' ? t('中文字幕 SRT（当前语言）') : t('英文字幕 SRT（当前语言）')}
        </button>
        <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => doDownloadText('srt-bilingual')}>{t('中英双语 SRT')}</button>
        <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => doDownloadText(subtitleLang === 'zh' ? 'srt-en' : 'srt-zh')}>
          {subtitleLang === 'zh' ? t('英文字幕 SRT') : t('中文字幕 SRT')}
        </button>
        <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => doDownloadText('ass')}>{t('带样式 ASS')}</button>
        <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => doDownloadText('txt')}>{t('英文文本 TXT')}</button>
      </div>
      <p className="text-[11px] text-zinc-500">{t('「当前语言」跟随字幕列表的中文/英文 tab；双语 = 英文在上、中文在下。')}</p>

      {/* single CTA per user spec — all options live in the confirm dialog */}
      <button className="btn-primary w-full justify-center !py-2.5" onClick={openConfirm}>
        <Video className="h-4 w-4" /> {t('导出成片')}
      </button>
      <p className="text-[11px] text-zinc-500">
        {t('在弹窗中选择要包含的轨道（默认 视频 + 字幕 + 配音；{note}）。', {
          note: origAvailable ? t('原音未隐藏，默认一并导出') : t('原音已隐藏，默认不导出'),
        })}
        {webcodecsSupported() ? t('当前浏览器支持硬件加速导出。') : t('当前浏览器不支持 WebCodecs，将使用 ffmpeg 兜底（较慢）。')}
      </p>

      {msg && !busy && <p className={`text-xs ${msg.startsWith('导出完成') ? 'text-emerald-400' : 'text-zinc-400'}`}>{msg}</p>}

      {/* ---------- confirm dialog (Apple-style dimmed backdrop + blur card) ---------- */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => setConfirmOpen(false)}>
          <div
            className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-700 bg-zinc-900/95 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Video className="h-4 w-4 text-sky-400" /> {t('导出成片')}
              </h3>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                {t('选择要包含的轨道，确认后开始在本地渲染。输出为 MP4（H.264 + AAC），文件完成后自动下载到你的下载目录。')}
              </p>
            </div>

            {/* per-track options (one per track, per user spec) */}
            <div className="space-y-1.5">
              {([
                ['video', Video, t('视频（重新编码画面）'), t('勾选 = 重编码并按所选区间裁切；不勾 = 原画面直出（秒级，但无法烧字幕）')],
                ['sub', Captions, t('字幕（烧录进画面）'), t('把字幕样式直接画进视频帧；需要同时勾选「视频」')],
                ['dub', AudioLines, t('配音轨（已合成 {n} 段）', { n: dubCount }), t('按时间轴把每段配音混成完整音轨')],
                ['orig', Music, t('原音轨（视频自带声音）'), hiddenTracks.original ? t('原音已隐藏 — 勾选可强行包含') : t('保留视频原本的人声/环境音/配乐')],
              ] as const).map(([key, Icon, label, desc]) => {
                const disabled = key === 'sub' && !opts.video
                const on = opts[key]
                return (
                  <label
                    key={key}
                    className={`flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors ${
                      on ? 'border-zinc-700 bg-zinc-800/60' : 'border-zinc-800 opacity-60'
                    } ${disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer hover:border-zinc-600'}`}
                    title={desc}
                  >
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-sky-500"
                      checked={on}
                      disabled={disabled}
                      onChange={(e) => {
                        const v = e.target.checked
                        setOpts((o) => {
                          const n = { ...o, [key]: v }
                          if (key === 'video' && !v) n.sub = false // burning needs a re-encode
                          return n
                        })
                      }}
                    />
                    <Icon className="h-4 w-4 shrink-0 text-zinc-400" />
                    <span className="min-w-0 flex-1 truncate text-xs text-zinc-200">{label}</span>
                    {(key === 'dub' || key === 'orig') && on && (
                      <span
                        className="flex shrink-0 items-center gap-1.5 text-[10px] text-zinc-400"
                        onClick={(e) => e.preventDefault()}
                      >
                        {t('音量')}
                        <input
                          type="range" min={0} max={1} step={0.05}
                          value={key === 'dub' ? opts.dubVolume : opts.origVolume}
                          onChange={(e) => setOpts((o) => (key === 'dub' ? { ...o, dubVolume: Number(e.target.value) } : { ...o, origVolume: Number(e.target.value) }))}
                        />
                      </span>
                    )}
                  </label>
                )
              })}
            </div>

            {/* what / how / how long */}
            <div className="space-y-1 rounded-lg bg-zinc-800/50 p-3 text-[11px] leading-relaxed text-zinc-400">
              <p>· {t('时长 {d} 秒的成片，{est}左右完成（视设备性能浮动）', { d: proj.meta.duration.toFixed(1), est: estimate })}</p>
              <p>· {webcodecsSupported() ? t('使用浏览器硬件加速编码；若失败会自动降级 ffmpeg 兜底（更慢，可能 2–4 倍时长）') : t('当前浏览器不支持硬件编码，将使用 ffmpeg 软件编码，耗时明显更长')}</p>
              <p>· {t('全程在你的浏览器本地进行，视频不会上传')}</p>
            </div>

            <div className="flex justify-end gap-2">
              <button className="btn-ghost !px-4" onClick={() => setConfirmOpen(false)}>{t('取消')}</button>
              <button
                className="btn-primary !px-4"
                disabled={!opts.dub && !opts.orig}
                title={!opts.dub && !opts.orig ? t('至少保留一条音轨') : t('开始导出')}
                onClick={() => void exportVideo()}
              >
                <CheckCircle2 className="h-4 w-4" /> {t('确认导出')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
