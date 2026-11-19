import { useEffect, useRef, useState } from 'react'
import { Play, Pause, Maximize2, Minimize2, Upload, Loader2, Move, X } from 'lucide-react'
import { activeSegmentAt, drawSubtitle, drawCoverBand, subtitleAnchorPct } from '../lib/styleCanvas'
import { useProject, keptOf } from '../stores/project'
import { useVideoTime } from '../lib/useVideoTime'
import { srcToOutput, isKept } from '../lib/trim'
import { DubAudioScheduler } from '../lib/previewAudio'
import { useT } from '../i18n'

/** Video preview + WYSIWYG subtitle overlay (plan §4.4) + transport toolbar + fullscreen.
 *  The raw element runs on source coordinates; subtitles live on the output
 *  (compacted) timeline. Playback auto-skips cut regions.
 *  Trim tools live in the Timeline header; fullscreen keeps the same DOM element
 *  (CSS repositioning) so playback never resets. */
export default function PreviewPlayer() {
  const tt = useT()
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const row = useProject((s) => s.row)
  const videoUrl = useProject((s) => s.videoUrl)
  const videoLoading = useProject((s) => s.videoLoading)
  const setPlayerEl = useProject((s) => s.setPlayerEl)
  const attachVideo = useProject((s) => s.attachVideo)
  const setAspect = useProject((s) => s.setAspect)
  const setStyle = useProject((s) => s.setStyle)
  const deletedTracks = useProject((s) => s.deletedTracks)
  const hiddenTracks = useProject((s) => s.hiddenTracks)
  const t = useVideoTime()

  /** stage reserves the video's exact proportions from the persisted meta —
   *  no layout jump when the <video> element gets its real height */
  const stageAspect = String(row?.meta?.aspect ?? 16 / 9)

  const [playing, setPlaying] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  /* ---------- drag interactions: subtitle position + cover band ---------- */
  type DragKind = 'sub' | 'cover-move' | 'cover-size'
  const dragRef = useRef<{ kind: DragKind; startY: number; startYpct: number } | null>(null)
  const beginDrag = (e: React.PointerEvent, kind: DragKind, startYpct: number) => {
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    dragRef.current = { kind, startY: e.clientY, startYpct }
  }
  const moveDrag = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d || !row) return
    const h = stageRef.current?.getBoundingClientRect().height ?? 0
    if (h <= 0) return
    const dy = ((e.clientY - d.startY) / h) * 100
    if (d.kind === 'sub') {
      setStyle({ posYPct: Math.max(0, Math.min(90, d.startYpct + dy)) })
    } else if (d.kind === 'cover-move' && row.style.cover) {
      setStyle({ cover: { ...row.style.cover, yPct: Math.max(0, Math.min(99 - row.style.cover.hPct, d.startYpct + dy)) } })
    } else if (d.kind === 'cover-size' && row.style.cover) {
      setStyle({ cover: { ...row.style.cover, hPct: Math.max(2, Math.min(96 - row.style.cover.yPct, d.startYpct + dy)) } })
    }
  }
  const endDrag = () => { dragRef.current = null }

  const subAnchorPct = row ? Math.max(0, Math.min(90, subtitleAnchorPct(row.style))) : 80
  const cover = row?.style.cover?.enabled ? row.style.cover : null

  useEffect(() => {
    setPlayerEl(videoRef.current)
    return () => setPlayerEl(null)
  }, [setPlayerEl, videoUrl])

  // track play state for the toolbar icon
  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    const on = () => setPlaying(!el.paused)
    el.addEventListener('play', on)
    el.addEventListener('pause', on)
    return () => {
      el.removeEventListener('play', on)
      el.removeEventListener('pause', on)
    }
  }, [videoUrl])

  // dub audio scheduler: dub segments play with the video; hiding the original track
  // mutes the <video> element, hiding the dub track unschedules its segments (preview
  // mirrors the timeline; export defaults follow the same flags)
  const schedRef = useRef<DubAudioScheduler | null>(null)
  useEffect(() => {
    const sched = new DubAudioScheduler()
    schedRef.current = sched
    if (videoRef.current) sched.attach(videoRef.current)
    ;(window as any).__dubSched = sched // smoke-test introspection
    return () => { sched.dispose(); schedRef.current = null; delete (window as any).__dubSched }
  }, [])
  useEffect(() => {
    if (videoRef.current && schedRef.current) schedRef.current.attach(videoRef.current)
  }, [videoUrl])
  useEffect(() => {
    // segments live on the OUTPUT timeline; the raw video runs on SOURCE time —
    // the scheduler needs the kept ranges to map between them (cut-skip aware)
    schedRef.current?.setSegments(hiddenTracks.dub ? [] : row?.segments ?? [], keptOf(row))
  }, [row, hiddenTracks.dub])
  useEffect(() => {
    const el = videoRef.current
    if (el) el.muted = hiddenTracks.original || deletedTracks.original
  }, [hiddenTracks.original, deletedTracks.original, videoUrl])

  // subtitle overlay + playback auto-skip
  useEffect(() => {
    let raf = 0
    const loop = () => {
      const v = videoRef.current
      const c = canvasRef.current
      if (v && c && row) {
        const kept = keptOf(row)
        // playback auto-skip: never linger inside a cut region
        if (!v.paused && v.readyState >= 2 && kept.length > 0 && !isKept(kept, v.currentTime)) {
          const next = kept.find((i) => i.start > v.currentTime)
          if (next) v.currentTime = next.start
          else v.pause()
        }
        if (c.width !== v.videoWidth && v.videoWidth > 0) {
          c.width = v.videoWidth
          c.height = v.videoHeight
        }
        const ctx = c.getContext('2d')
        if (ctx && v.videoWidth > 0) {
          ctx.clearRect(0, 0, c.width, c.height)
          // cover band first (hides burned-in original subtitles), then the new subtitle on top
          drawCoverBand(ctx, row.style, { width: c.width, height: c.height })
          // hidden subtitle track → overlay canvas stays blank (preview mirrors the timeline)
          if (!hiddenTracks.sub) {
            const outT = srcToOutput(kept, v.currentTime)
            const seg = activeSegmentAt(row.segments, outT)
            if (seg) {
              drawSubtitle(ctx, seg, row.style, { width: c.width, height: c.height })
            }
          }
        }
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [row, hiddenTracks.sub])

  // Esc exits fullscreen
  useEffect(() => {
    if (!fullscreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreen])

  if (videoLoading) {
    // persisted video blob is being restored from IndexedDB — same proportions as
    // the real stage, so nothing shifts when the video appears
    return (
      <div
        className="panel fade-in flex max-h-full min-h-[240px] w-full flex-col items-center justify-center gap-3 p-6 text-center"
        style={{ aspectRatio: stageAspect }}
      >
        <Loader2 className="h-7 w-7 animate-spin text-sky-500" />
        <p className="text-sm text-zinc-300">{tt('正在恢复视频…')}</p>
        <p className="text-xs text-zinc-500">{tt('视频保存在浏览器本地，打开项目时自动恢复')}</p>
      </div>
    )
  }

  if (!videoUrl) {
    // legacy project (saved before videos were persisted) → re-attach zone
    return (
      <div
        className={`panel fade-in flex max-h-full min-h-[240px] w-full flex-col items-center justify-center gap-3 p-6 text-center transition-colors ${dragOver ? 'border-sky-500' : ''}`}
        style={{ aspectRatio: stageAspect }}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          const f = e.dataTransfer.files?.[0]
          if (f) attachVideo(f)
        }}
      >
        <Upload className="h-8 w-8 text-zinc-500" />
        <p className="text-sm text-zinc-300">{tt('旧项目未保存视频 — 拖入原视频以恢复预览/导出')}</p>
        <p className="text-xs text-zinc-500">{tt('恢复一次后会自动保存，之后刷新页面不再需要重选（请用与字幕对应的那个视频）')}</p>
        <button className="btn-primary" onClick={() => fileRef.current?.click()}>{tt('选择视频文件')}</button>
        <input
          ref={fileRef}
          type="file"
          accept="video/*,audio/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) attachVideo(f)
            e.target.value = ''
          }}
        />
      </div>
    )
  }

  const togglePlay = () => {
    const el = videoRef.current
    if (!el) return
    if (el.paused) void el.play()
    else el.pause()
  }

  const fmt = (x: number) => {
    const m = Math.floor(x / 60)
    const s = x - m * 60
    return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`
  }
  const duration = row?.meta.duration ?? 0

  return (
    <div
      className={fullscreen
        ? 'fixed inset-0 z-50 flex flex-col bg-black'
        : 'panel relative flex min-h-0 flex-1 flex-col overflow-hidden'}
    >
      {/* video stage — element stays mounted across mode switches (playback continuity).
          non-fullscreen: sized by the LEFTOVER height (flex-1), width follows the aspect
          ratio → the stage can never push the timeline below the fold */}
      <div
        className={fullscreen
          ? 'flex min-h-0 flex-1 items-center justify-center'
          : 'flex min-h-0 w-full flex-1 items-center justify-center'}
      >
        <div
          ref={stageRef}
          className="relative h-full max-w-full"
          style={fullscreen ? undefined : { aspectRatio: stageAspect }}
        >
          <video
            ref={videoRef}
            src={videoUrl}
            controls={fullscreen}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              if (v.videoWidth > 0 && v.videoHeight > 0) setAspect(v.videoWidth / v.videoHeight)
            }}
            className={fullscreen ? 'max-h-full max-w-full' : 'absolute inset-0 h-full w-full object-contain'}
          />
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
            style={{ objectFit: 'contain' }}
          />
          {/* cover band interaction layer (canvas paints the visible band — this
              transparent hit area drags to move, bottom edge drags to resize).
              z-10 → wins over the subtitle handle when the two bands overlap,
              otherwise the later-mounted handle would swallow the drag */}
          {cover && !fullscreen && (
            <div
              className="group/cover absolute inset-x-0 z-10 cursor-grab active:cursor-grabbing"
              style={{ top: `${cover.yPct}%`, height: `${cover.hPct}%` }}
              onPointerDown={(e) => beginDrag(e, 'cover-move', cover.yPct)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <span className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded bg-black/45 px-1.5 py-0.5 text-[10px] text-white/85 opacity-0 transition-opacity group-hover/cover:opacity-100">
                {tt('拖动调整遮挡条位置')}
              </span>
              <div
                className="absolute inset-x-0 -bottom-1 h-2 cursor-ns-resize"
                onPointerDown={(e) => beginDrag(e, 'cover-size', cover.hPct)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              />
            </div>
          )}
          {/* subtitle drag handle: grab anywhere on the subtitle's anchor band to
              re-position it vertically (covers a burned-in original subtitle) */}
          {row && !fullscreen && (
            <div
              className="group/sub absolute inset-x-0 cursor-grab active:cursor-grabbing"
              style={{ top: `${subAnchorPct - 4}%`, height: '9%' }}
              onPointerDown={(e) => beginDrag(e, 'sub', row.style.posYPct ?? subtitleAnchorPct(row.style))}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <span className="pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded bg-black/45 px-1.5 py-0.5 text-[10px] text-white/85 opacity-0 transition-opacity group-hover/sub:opacity-100">
                <Move className="h-3 w-3" /> {tt('上下拖动调整字幕位置')}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* transport only — trim tools live in the Timeline header */}
      <div className="flex shrink-0 items-center gap-2 border-t border-zinc-800/60 px-2 py-1.5">
        <button className="btn-ghost !px-2" onClick={togglePlay} title={tt('播放/暂停（空格）')}>
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
        <span className="font-mono text-xs text-zinc-300">{fmt(t)} / {fmt(duration)}</span>

        <span className="ml-auto flex items-center gap-1">
          <button className="btn-ghost !px-1.5 !py-1" onClick={() => setFullscreen(true)} title={tt('全屏预览（Esc 退出）')}>
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          {fullscreen && (
            <button className="btn-ghost !px-1.5 !py-1 text-red-300 hover:!bg-red-500/15" onClick={() => setFullscreen(false)} title={tt('关闭全屏（快捷键 Esc）')}>
              <X className="h-4 w-4" />
            </button>
          )}
        </span>
      </div>

      {/* fullscreen exit affordance */}
      {fullscreen && (
        <button
          className="absolute right-3 top-3 z-10 rounded-full bg-black/50 p-2 text-white/80 backdrop-blur transition hover:bg-black/70 hover:text-white"
          onClick={() => setFullscreen(false)}
          title={tt('退出全屏（Esc）')}
        >
          <Minimize2 className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}
