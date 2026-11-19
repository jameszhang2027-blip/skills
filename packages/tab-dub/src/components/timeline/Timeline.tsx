/**
 * 三轨时间轴（plan §6 二期）+ 视频帧缩略图轨：
 * - 视频轨：胶片式帧缩略图（隐藏 video 惰性抽帧，小尺寸缓存，性能优先）
 * - 原声波形 / 配音块（块内波形）/ 字幕块 + 播放头联动
 * - 块可自由拖动重排（同轨碰撞钳制）、⌘/Ctrl+点击多选、整体平移；轨道可锁定
 * - 裁剪入出点标记在预览控制条（store 共享），此处只画选区覆盖层
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Lock, Unlock, Scissors, Undo2, Trash2, RotateCcw, ZoomIn, ZoomOut, RefreshCw, Loader2, HelpCircle, X, Plus, Eye, EyeOff, Clapperboard, Music, AudioLines, Captions } from 'lucide-react'
import { useProject, keptOf, type TrackId } from '../../stores/project'
import { useVideoTime, seekTo } from '../../lib/useVideoTime'
import { outputToSrc } from '../../lib/trim'
import { blobToAudioBuffer, DUB_VOICES, synthesizeSample, voiceLang } from '../../engines/tts'
import { decodeToPcm16k, transcribe } from '../../engines/whisper'
import { detectLang } from '../../lib/lang'
import { loadT2S, simplifyZh } from '../../lib/zh'
import { tipProps } from '../Tooltip'
import { useT, tNow } from '../../i18n'
import type { Segment } from '../../types'

/* ---------- original-audio waveform peak cache (one decode per project) ---------- */
const peakCache = new Map<string, Float32Array>() // row.id → peaks (max abs, 100 buckets/s)
const PEAKS_PER_SEC = 100

async function ensurePeaks(rowId: string, videoFile: File): Promise<void> {
  if (peakCache.has(rowId)) return
  try {
    const buf = await blobToAudioBuffer(videoFile)
    const data = buf.getChannelData(0)
    const n = Math.floor(buf.duration * PEAKS_PER_SEC)
    const peaks = new Float32Array(n)
    const step = Math.max(1, Math.floor(data.length / n))
    for (let i = 0; i < n; i++) {
      let max = 0
      const from = i * step
      const to = Math.min(data.length, from + step)
      for (let j = from; j < to; j += 4) {
        const v = Math.abs(data[j])
        if (v > max) max = v
      }
      peaks[i] = max
    }
    peakCache.set(rowId, peaks)
  } catch {
    peakCache.set(rowId, new Float32Array(0)) // decode failed → draw flat
  }
}

/* ---------- dub waveform cache (per segment, re-decoded only if blob changed) ---------- */
const dubPeakCache = new Map<string, { blob: Blob; peaks: Float32Array }>()
const DUB_PEAKS_PER_SEC = 50

async function ensureDubPeaks(seg: Segment): Promise<Float32Array | null> {
  if (!seg.audio) return null
  const hit = dubPeakCache.get(seg.id)
  if (hit && hit.blob === seg.audio) return hit.peaks
  try {
    const buf = await blobToAudioBuffer(seg.audio)
    const data = buf.getChannelData(0)
    const n = Math.max(4, Math.floor(buf.duration * DUB_PEAKS_PER_SEC))
    const peaks = new Float32Array(n)
    const step = Math.max(1, Math.floor(data.length / n))
    for (let i = 0; i < n; i++) {
      let max = 0
      for (let j = i * step, to = Math.min(data.length, (i + 1) * step); j < to; j += 2) {
        const v = Math.abs(data[j])
        if (v > max) max = v
      }
      peaks[i] = max
    }
    dubPeakCache.set(seg.id, { blob: seg.audio, peaks })
    return peaks
  } catch {
    return null
  }
}

/* ---------- video filmstrip thumbnails (lazy, small, cached) ---------- */
const thumbCache = new Map<string, Map<number, string>>() // row.id → (0.5s-quantized src time → jpeg dataURL)
const THUMB_W = 96
const THUMB_H = 54

function fmt(t: number): string {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`
}

/** ruler steps adapt to zoom: minor ticks keep ≥8px apart (no mush at low zoom),
 *  labels keep ≥90px apart (dense enough to read at any zoom level) */
const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600]
function tickMinor(pxPerSec: number): number {
  return TICK_STEPS.find((s) => s * pxPerSec >= 8) ?? 900
}
function tickMajor(pxPerSec: number): number {
  return TICK_STEPS.find((s) => s * pxPerSec >= 90) ?? 900
}

/** single-lane height per track; sub/dub tracks stack `lanes` of these */
const BASE_H: Record<TrackId, number> = { video: 40, original: 44, dub: 34, sub: 34 }
const RULER_H = 24
const LABEL_OF: Record<TrackId, string> = { video: '视频', original: '原声', dub: '配音', sub: '字幕' }
/** gutter shows a track-type ICON instead of the text label (the text used to get
 *  crushed by the action buttons) — hover shows what the track is */
const ICON_OF: Record<TrackId, typeof Clapperboard> = { video: Clapperboard, original: Music, dub: AudioLines, sub: Captions }
/** 轨道说明（tooltip 第二行；第一行是「视频轨/原声轨/…」）— keys are Chinese, translated via t() */
const TIP_OF: Record<TrackId, string> = {
  video: '画面本体，不可删除。点选片段后可在播放头处分割或删除片段',
  original: '视频自带的声音。点眼睛隐藏后预览静音、导出默认不含，可随时恢复',
  dub: '在右侧「配音」面板合成/管理配音块，可添加多层（最多 3 层）',
  sub: '点选块可编辑字幕文本，可添加多层（最多 3 层），隐藏后预览不显示',
}
/** 每种轨道的专属色（徽章底色/图标/文字） — 与时间轴块颜色呼应 */
const ACCENT: Record<TrackId, { badge: string; icon: string; text: string }> = {
  video: { badge: 'border-amber-500/25 bg-amber-500/10', icon: 'text-amber-300', text: 'text-amber-100/90' },
  original: { badge: 'border-sky-500/25 bg-sky-500/10', icon: 'text-sky-300', text: 'text-sky-100/90' },
  dub: { badge: 'border-violet-500/25 bg-violet-500/10', icon: 'text-violet-300', text: 'text-violet-100/90' },
  sub: { badge: 'border-emerald-500/25 bg-emerald-500/10', icon: 'text-emerald-300', text: 'text-emerald-100/90' },
}

export default function Timeline() {
  const tt = useT()
  const row = useProject((s) => s.row)
  const videoFile = useProject((s) => s.videoFile)
  const videoUrl = useProject((s) => s.videoUrl)
  const duration = useProject((s) => s.duration)
  const updateSegment = useProject((s) => s.updateSegment)
  const shiftSegments = useProject((s) => s.shiftSegments)
  const selectSegment = useProject((s) => s.selectSegment)
  const toggleSegment = useProject((s) => s.toggleSegment)
  const selectMany = useProject((s) => s.selectMany)
  const selectAllSegments = useProject((s) => s.selectAllSegments)
  const selectedIds = useProject((s) => s.selectedIds)
  const deleteSegments = useProject((s) => s.deleteSegments)
  const clearDubAudio = useProject((s) => s.clearDubAudio)
  const trackLocks = useProject((s) => s.trackLocks)
  const dubbingBusy = useProject((s) => s.dubbingBusy)
  const toggleTrackLock = useProject((s) => s.toggleTrackLock)
  const deletedTracks = useProject((s) => s.deletedTracks)
  const hiddenTracks = useProject((s) => s.hiddenTracks)
  const toggleTrackHidden = useProject((s) => s.toggleTrackHidden)
  const deleteTrack = useProject((s) => s.deleteTrack)
  const restoreTrack = useProject((s) => s.restoreTrack)
  const addLane = useProject((s) => s.addLane)
  const deleteLane = useProject((s) => s.deleteLane)
  const splitSegment = useProject((s) => s.splitSegment)
  const splitVideo = useProject((s) => s.splitVideo)
  const trimTo = useProject((s) => s.trimTo)
  const subtitleLang = useProject((s) => s.subtitleLang)
  const undoAvailable = useProject((s) => s.undoAvailable)
  const undoLast = useProject((s) => s.undoLast)
  const setSegments = useProject((s) => s.setSegments)
  const progress = useProject((s) => s.progress)
  const setProgress = useProject((s) => s.setProgress)

  const t = useVideoTime()
  const scrollRef = useRef<HTMLDivElement>(null)
  const waveRef = useRef<HTMLCanvasElement>(null)

  const [pps, setPps] = useState(60) // px per second (zoom: header buttons + trackpad pinch)
  const ppsRef = useRef(pps)
  ppsRef.current = pps
  const [playing, setPlaying] = useState(false)
  const [, forceTick] = useState(0) // re-render after async thumb/dub-peak batches
  const [hintMsg, setHintMsg] = useState('')
  const [confirmDel, setConfirmDel] = useState<{ kind: TrackId; lane?: number } | null>(null)
  const [reSubBusy, setReSubBusy] = useState(false)
  /** empty-dub CTA dialog: pick a voice (with audition) → dub everything right here.
   *  dubCtaLang: dub language, user-switchable; null = follow the selected voice's language */
  const [dubCta, setDubCta] = useState(false)
  const [dubCtaVoice, setDubCtaVoice] = useState<string | null>(null)
  const [dubCtaLang, setDubCtaLang] = useState<'zh' | 'en' | null>(null)
  const [dubCtaBusy, setDubCtaBusy] = useState(false)
  /** re-recognize language dialog (auto/zh/en) — remembers the choice via asrLang */
  const [reLangOpen, setReLangOpen] = useState(false)
  const [reLangSel, setReLangSel] = useState<'auto' | 'zh' | 'en'>('auto')
  const [videoSel, setVideoSel] = useState<{ start: number; end: number } | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const helpBtnRef = useRef<HTMLButtonElement>(null)
  /** fixed-position anchor for the help popover (viewport coords, opens upward) */
  const [helpPos, setHelpPos] = useState<{ right: number; bottom: number } | null>(null)

  const toggleHelp = () => {
    if (helpOpen) { setHelpOpen(false); return }
    const r = helpBtnRef.current?.getBoundingClientRect()
    if (r) setHelpPos({ right: Math.max(8, window.innerWidth - r.right), bottom: window.innerHeight - r.top + 8 })
    setHelpOpen(true)
  }

  const totalPx = Math.max(320, duration * pps)
  const segs = row?.segments ?? []
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const kept = keptOf(row)

  /* ---------- multi-lane track geometry (sub/dub support up to 3 stacked lanes) ---------- */
  // auto-grow: a segment whose lane exceeds the stored lane count must STILL render —
  // with the stored count the block would sit past the scroll container's fixed
  // height and get clipped away entirely (user-visible: "块消失了"). Growing the
  // effective count self-heals any legacy/partial state.
  const maxLaneOf = (k: 'sub' | 'dub'): number =>
    segs.reduce((m, s) => {
      const l = s.lane ?? 0
      if (l <= m) return m
      return k === 'dub' ? (s.audio ? l : m) : l
    }, 0)
  const laneCount = (k: TrackId): number => {
    if (k === 'video' || k === 'original') return 1
    const base = k === 'sub' ? row?.subLanes ?? 1 : row?.dubLanes ?? 1
    return Math.min(3, Math.max(base, maxLaneOf(k as 'sub' | 'dub') + 1))
  }
  const trackH = (k: TrackId): number => BASE_H[k] * laneCount(k)
  const topOf = (track: TrackId): number => {
    let y = RULER_H
    for (const k of ['video', 'original', 'dub', 'sub'] as TrackId[]) {
      if (k === track) return y
      y += trackH(k)
    }
    return y
  }
  const tracksHeight = RULER_H + trackH('video') + trackH('original') + trackH('dub') + trackH('sub')

  // video clips: the output timeline cut at videoCuts points (JianYing 分割 on the video track)
  const videoClips = useMemo(() => {
    const cuts = [...(row?.videoCuts ?? [])].sort((a, b) => a - b)
    const bounds = [0, ...cuts, duration]
    const out: { start: number; end: number }[] = []
    for (let i = 0; i < bounds.length - 1; i++) {
      if (bounds[i + 1] - bounds[i] > 0.05) out.push({ start: bounds[i], end: bounds[i + 1] })
    }
    return out
  }, [row?.videoCuts, duration])

  // original waveform decode (once per project)
  useEffect(() => {
    if (row && videoFile) void ensurePeaks(row.id, videoFile).then(() => forceTick((x) => x + 1))
  }, [row, videoFile])

  // track play state (playhead follow)
  useEffect(() => {
    const el = useProject.getState().playerEl
    if (!el) return
    const on = () => setPlaying(!el.paused)
    el.addEventListener('play', on)
    el.addEventListener('pause', on)
    return () => {
      el.removeEventListener('play', on)
      el.removeEventListener('pause', on)
    }
  }, [])

  /* ---------- filmstrip extraction (hidden video, batched, lowest priority) ---------- */
  const extractRef = useRef<HTMLVideoElement | null>(null)
  const genRef = useRef(false)
  const thumbGrid = Math.max(0.5, Math.round((72 / pps) * 2) / 2) // seconds between thumbs (0.5s quantized)

  useEffect(() => {
    if (!row || !videoUrl) return
    // dedicated muted video element for frame extraction (never touches the preview)
    const v = document.createElement('video')
    v.src = videoUrl
    v.muted = true
    v.preload = 'auto'
    extractRef.current = v
    return () => {
      extractRef.current = null
      v.removeAttribute('src')
    }
  }, [row, videoUrl])

  useEffect(() => {
    if (!row || !extractRef.current) return
    const v = extractRef.current
    const store = thumbCache.get(row.id) ?? new Map<number, string>()
    thumbCache.set(row.id, store)
    if (store.size > 400) { // cap memory: drop everything on overflow, regenerate lazily
      store.clear()
    }

    const slots: number[] = []
    for (let ot = thumbGrid / 2; ot < duration; ot += thumbGrid) {
      const srcT = outputToSrc(kept, ot)
      const key = Math.round(srcT * 2) / 2
      if (!store.has(key) && !slots.includes(key)) slots.push(key)
    }
    slots.sort((a, b) => a - b)
    if (slots.length === 0) return

    let cancelled = false
    const canvas = document.createElement('canvas')
    canvas.width = THUMB_W
    canvas.height = THUMB_H
    const ctx = canvas.getContext('2d')!

    const grab = (time: number) => new Promise<string | null>((resolve) => {
      const done = () => {
        v.removeEventListener('seeked', done)
        try {
          // letterbox-safe draw: fit video into 16:9-ish thumb
          ctx.fillStyle = '#111'
          ctx.fillRect(0, 0, THUMB_W, THUMB_H)
          const vr = v.videoWidth / v.videoHeight
          const tr = THUMB_W / THUMB_H
          let dw = THUMB_W, dh = THUMB_H, dx = 0, dy = 0
          if (vr > tr) { dh = THUMB_W / vr; dy = (THUMB_H - dh) / 2 } else { dw = THUMB_H * vr; dx = (THUMB_W - dw) / 2 }
          ctx.drawImage(v, dx, dy, dw, dh)
          resolve(canvas.toDataURL('image/jpeg', 0.5))
        } catch {
          resolve(null)
        }
      }
      v.addEventListener('seeked', done)
      v.currentTime = time
      setTimeout(() => { v.removeEventListener('seeked', done); resolve(null) }, 2000)
    })

    ;(async () => {
      genRef.current = true
      let batch = 0
      for (const time of slots) {
        if (cancelled || !extractRef.current) break
        const url = v.readyState >= 1 ? await grab(time) : null
        if (url) store.set(time, url)
        if (++batch % 8 === 0) forceTick((x) => x + 1) // progressive fill
        await new Promise((r) => setTimeout(r, 0)) // yield to UI
      }
      genRef.current = false
      if (!cancelled) forceTick((x) => x + 1)
    })()

    return () => { cancelled = true }
  }, [row, duration, thumbGrid, kept, pps, videoUrl])

  /* ---------- original waveform drawing (kept-mapped, gain-normalized) ---------- */
  useEffect(() => {
    const c = waveRef.current
    if (!c) return
    const peaks = row ? peakCache.get(row.id) : undefined
    const w = Math.min(32000, Math.round(totalPx))
    if (c.width !== w) c.width = w
    c.height = BASE_H.original
    c.style.width = `${totalPx}px`
    const ctx = c.getContext('2d')
    if (!ctx) return
    const cw = c.width, ch = c.height
    ctx.clearRect(0, 0, cw, ch)
    const mid = ch / 2
    ctx.fillStyle = 'rgba(56,189,248,0.55)'
    if (!peaks || peaks.length === 0) {
      ctx.fillRect(0, mid - 0.5, cw, 1)
      return
    }
    let peakMax = 0
    for (let i = 0; i < peaks.length; i++) if (peaks[i] > peakMax) peakMax = peaks[i]
    const gain = peakMax > 0 ? Math.min(20, Math.max(1, 0.85 / peakMax)) : 1
    const step = totalPx / cw
    for (let x = 0; x < cw; x++) {
      const outT = (x * step) / pps
      const srcT = outputToSrc(kept, outT)
      const p0 = srcT * PEAKS_PER_SEC
      const p1 = outputToSrc(kept, ((x + 1) * step) / pps) * PEAKS_PER_SEC
      let max = 0
      for (let i = Math.floor(p0); i < Math.max(Math.floor(p0) + 1, Math.ceil(p1)); i++) {
        const v = peaks[Math.min(peaks.length - 1, i)] ?? 0
        if (v > max) max = v
      }
      const h = Math.max(1, Math.min(mid - 2, max * gain * (mid - 2)))
      ctx.fillRect(x, mid - h, 1, h * 2)
    }
  }, [row, totalPx, pps, segs])

  // follow the playhead while playing
  useEffect(() => {
    const wrap = scrollRef.current
    if (!wrap || !playing) return
    const x = t * pps
    if (x < wrap.scrollLeft + 24 || x > wrap.scrollLeft + wrap.clientWidth - 48) {
      wrap.scrollLeft = Math.max(0, x - wrap.clientWidth * 0.3)
    }
  }, [t, pps, playing])

  /* ---------- ruler scrub ---------- */
  const scrubbing = useRef(false)
  // coalesce seeks to one per animation frame: setting video.currentTime on every
  // pointermove forces a media seek per event (janky playhead, choppy dragging)
  const pendingSeekT = useRef<number | null>(null)
  const seekRaf = useRef(0)
  const flushSeek = () => {
    seekRaf.current = 0
    if (pendingSeekT.current != null) {
      seekTo(pendingSeekT.current)
      pendingSeekT.current = null
    }
  }
  const cancelFlush = () => {
    if (seekRaf.current) { cancelAnimationFrame(seekRaf.current); seekRaf.current = 0 }
    pendingSeekT.current = null
  }
  const seekFromEvent = (e: React.PointerEvent | React.MouseEvent) => {
    const wrap = scrollRef.current
    if (!wrap) return
    const rect = wrap.getBoundingClientRect()
    const x = e.clientX - rect.left + wrap.scrollLeft
    pendingSeekT.current = Math.max(0, Math.min(duration, x / pps))
    if (!seekRaf.current) seekRaf.current = requestAnimationFrame(flushSeek)
  }

  /* ---------- zoom: header buttons + trackpad pinch (macOS pinch = wheel + ctrlKey) ---------- */
  const pendingAnchor = useRef<{ timeAt: number; anchorX: number } | null>(null)
  const zoomAt = (factor: number, anchorX: number) => {
    const wrap = scrollRef.current
    if (!wrap) return
    const old = ppsRef.current
    const next = Math.max(0.6, Math.min(600, old * factor)) // 1%–1000% of the 60px/s baseline
    if (next === old) return
    // keep the timeline time under the anchor point visually fixed
    const timeAt = (anchorX + wrap.scrollLeft) / old
    pendingAnchor.current = { timeAt, anchorX }
    setPps(next)
  }
  // apply the pending scroll anchor after re-render with the new pps
  useLayoutEffect(() => {
    const wrap = scrollRef.current
    const a = pendingAnchor.current
    if (!wrap || !a) return
    wrap.scrollLeft = Math.max(0, a.timeAt * pps - a.anchorX)
    pendingAnchor.current = null
  }, [pps])

  useEffect(() => {
    const wrap = scrollRef.current
    if (!wrap) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return // plain two-finger scroll = native horizontal pan
      e.preventDefault()
      zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - wrap.getBoundingClientRect().left)
    }
    wrap.addEventListener('wheel', onWheel, { passive: false })
    return () => wrap.removeEventListener('wheel', onWheel)
  }, [])

  /* ---------- block dragging: single (collision-clamped) or multi (selected set) ---------- */
  // a pointerdown on a block/handle must suppress the container's click-to-deselect ONCE:
  // the trailing click event still bubbles up from the block and would undo the selection
  const blockDownSeen = useRef(false)
  /** which track the most recently clicked block lives on — decides what Delete does */
  const lastSelKind = useRef<'dub' | 'sub'>('sub')
  /** shift+click range anchor: the last plain-clicked (or ⌘-toggled) segment */
  const selAnchor = useRef<string | null>(null)
  const drag = useRef<{
    id: string; mode: 'move' | 'start' | 'end'; grabOffset: number; orig: Segment; multi: boolean; lastDelta: number
    /** plain click inside a multi-selection: collapse to this block on pointer-up
     *  UNLESS the pointer moved (= it became a multi-drag instead of a click) */
    pendingCollapse: boolean
    kind: 'dub' | 'sub'; trackTop: number; base: number; lanes: number; rectTop: number
    /** block element(s) for DIRECT DOM preview — store is only written once on pointerup */
    el: HTMLElement | null
    els: { id: string; seg: Segment; el: HTMLElement | null }[]
    result: { start?: number; end?: number; lane?: number }
  } | null>(null)

  const trackOf = (kind: 'dub' | 'sub'): TrackId => kind

  /** clientX → timeline content seconds (same conversion as ruler scrubbing).
   *  BUGFIX: resize used raw e.clientX/pps — missing the container's window offset,
   *  so grabbing an edge made the block teleport sideways before tracking the pointer. */
  const contentX = (e: React.PointerEvent | React.MouseEvent): number => {
    const wrap = scrollRef.current
    if (!wrap) return e.clientX / pps
    return (e.clientX - wrap.getBoundingClientRect().left + wrap.scrollLeft) / pps
  }

  const onBlockDown = (e: React.PointerEvent, seg: Segment, mode: 'move' | 'start' | 'end', kind: 'dub' | 'sub') => {
    e.stopPropagation()
    blockDownSeen.current = true
    lastSelKind.current = kind // Delete key: dub block → clear audio, sub block → delete segment
    if (trackLocks[`${kind}:${seg.lane ?? 0}`] || trackLocks[trackOf(kind)]) return // per-lane or whole-track lock
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    // selection semantics: ⌘/Ctrl toggles · Shift+click range-selects · plain
    // click selects ONLY this block (collapses any multi-selection)
    if (e.metaKey || e.ctrlKey) {
      toggleSegment(seg.id)
      selAnchor.current = seg.id
      return
    }
    // Shift+click = RANGE select: everything between the anchor (last plain/
    // ⌘-clicked segment) and this block, by timeline order — blocks on locked
    // tracks are skipped. Gesture ends here (no drag on a shift-click).
    if (e.shiftKey) {
      const anchorId = selAnchor.current
      const anchor = anchorId ? segs.find((s) => s.id === anchorId) : null
      if (anchor && anchor.id !== seg.id) {
        const lo = Math.min(anchor.start, seg.start)
        const hi = Math.max(anchor.start, seg.start)
        const range = segs
          .filter((s) => s.start >= lo - 0.01 && s.start <= hi + 0.01)
          .filter((s) => {
            const lane = s.lane ?? 0
            // same kind-aware rule as ⌘/Ctrl+A: only THIS kind's locks matter
            return kind === 'sub'
              ? !(trackLocks.sub || trackLocks[`sub:${lane}`])
              : !(trackLocks.dub || trackLocks[`dub:${lane}`])
          })
        selectMany(range.map((s) => s.id))
      } else {
        selectSegment(seg.id)
        selAnchor.current = seg.id
      }
      return
    }
    // plain click selects ONLY this block — any select-all/multi-selection
    // collapses (user rule: 点一个块 = 只选一个块). Exception: a click on a block
    // already inside a multi-selection MAY become a multi-drag, so the collapse
    // is deferred to pointer-up and only fires when the pointer never moved.
    const inMulti = selectedSet.has(seg.id) && selectedIds.length > 1
    if (!inMulti || mode !== 'move') {
      selectSegment(seg.id)
      selAnchor.current = seg.id
    }
    const multi = mode === 'move' && inMulti
    // resolve DOM elements NOW (before any re-render): dragged block + every selected block for multi-move
    const container = scrollRef.current
    const el = ((e.target as HTMLElement).closest('[data-seg-id]') as HTMLElement) ?? null
    const els: { id: string; seg: Segment; el: HTMLElement | null }[] = []
    if (multi && container) {
      for (const id of selectedIds) {
        const s = segs.find((x) => x.id === id)
        if (s) els.push({ id, seg: s, el: container.querySelector<HTMLElement>(`[data-seg-id="${id}"]`) })
      }
    }
    drag.current = {
      id: seg.id,
      mode,
      grabOffset: mode === 'move' ? contentX(e) - seg.start : 0,
      orig: seg,
      multi,
      lastDelta: 0,
      kind,
      trackTop: topOf(trackOf(kind)),
      base: BASE_H[trackOf(kind)],
      lanes: laneCount(trackOf(kind)),
      pendingCollapse: multi,
      // no vertical scrolling inside the tracks area → container top = geometry origin
      rectTop: container?.getBoundingClientRect().top ?? 0,
      el,
      els,
      result: {},
    }
  }

  // PERFORMANCE-CRITICAL: this runs on every pointermove. It must NOT write to the
  // store (one write here re-renders the whole app ~90ms/frame → jerky rubber-band
  // jumps). Instead the dragged block's DOM style is patched directly (compositor-
  // cheap) and the final geometry is committed ONCE in onBlockUp.
  const onBlockMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const xSec = contentX(e)
    if (d.mode === 'move') {
      if (d.multi) {
        const delta = Math.round((xSec - d.grabOffset - d.orig.start) * 10) / 10
        if (delta === d.lastDelta) return
        d.lastDelta = delta
        for (const { seg, el } of d.els) {
          if (!el) continue
          const dur = seg.end - seg.start
          const ns = Math.max(0, Math.min(duration - dur, seg.start + delta))
          el.style.left = `${ns * pps}px`
        }
        return
      }
      const dur = d.orig.end - d.orig.start
      let ns = Math.max(0, Math.min(duration - dur, xSec - d.grabOffset))
      // vertical lane switch (multi-lane sub/dub tracks): pick the lane under the pointer
      let lane = d.orig.lane ?? 0
      if (d.lanes > 1) {
        const y = e.clientY - d.rectTop
        const want = Math.max(0, Math.min(d.lanes - 1, Math.floor((y - d.trackTop) / d.base)))
        // a locked target lane can't receive the block
        if (!trackLocks[`${d.kind}:${want}`] || want === (d.orig.lane ?? 0)) lane = want
      }
      // collision clamp within the same lane (JianYing-style: no overlap)
      // for dub lanes only segments with audio are neighbors; sub lanes use all
      const laneSegs = (d.kind === 'dub' ? segs.filter((s) => s.audio) : segs).filter((s) => (s.lane ?? 0) === lane)
      const prev = laneSegs.filter((s) => s.id !== d.id && s.end <= d.orig.start + 0.01).sort((a, b) => b.end - a.end)[0]
      const next = laneSegs.filter((s) => s.id !== d.id && s.start >= d.orig.end - 0.01).sort((a, b) => a.start - b.start)[0]
      if (prev) ns = Math.max(ns, prev.end)
      if (next) ns = Math.min(ns, next.start - dur)
      ns = Math.max(0, ns)
      if (d.el) {
        d.el.style.left = `${ns * pps}px`
        if (d.lanes > 1) d.el.style.top = `${2 + lane * d.base}px`
      }
      d.result = { start: ns, end: ns + dur, lane }
    } else if (d.mode === 'start') {
      // collision clamp (JianYing-style): the left edge may not cross the left neighbor
      const laneSegs = (d.kind === 'dub' ? segs.filter((s) => s.audio) : segs).filter((s) => s.id !== d.id && (s.lane ?? 0) === (d.orig.lane ?? 0))
      const prevEnd = Math.max(0, ...laneSegs.filter((s) => s.end <= d.orig.end - 0.01).map((s) => s.end))
      const ns = Math.max(0, prevEnd, Math.min(d.orig.end - 0.2, xSec))
      if (d.el) {
        d.el.style.left = `${ns * pps}px`
        d.el.style.width = `${Math.max(6, (d.orig.end - ns) * pps)}px`
      }
      d.result = { start: ns }
    } else {
      // …and the right edge may not cross the right neighbor (no overlap possible)
      const laneSegs = (d.kind === 'dub' ? segs.filter((s) => s.audio) : segs).filter((s) => s.id !== d.id && (s.lane ?? 0) === (d.orig.lane ?? 0))
      const nextStart = Math.min(duration, ...laneSegs.filter((s) => s.start >= d.orig.start + 0.01).map((s) => s.start))
      const ne = Math.max(d.orig.start + 0.2, Math.min(duration, nextStart, xSec))
      if (d.el) d.el.style.width = `${Math.max(6, (ne - d.orig.start) * pps)}px`
      d.result = { end: ne }
    }
  }
  const onBlockUp = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    // single store commit per gesture (one re-render, one autosave)
    if (d.mode === 'move' && d.multi) {
      if (d.lastDelta !== 0) shiftSegments(d.els.map((x) => x.id), d.lastDelta)
      else if (d.pendingCollapse) { selectSegment(d.id); selAnchor.current = d.id } // plain click inside a multi-selection → collapse to this block
      return
    }
    if (d.result.start !== undefined || d.result.end !== undefined) updateSegment(d.id, d.result)
  }

  if (!row) return null

  /* ---------- split tool (JianYing 分割): video clip OR selected block at the playhead ---------- */
  const sel = selectedIds.length === 1 ? segs.find((s) => s.id === selectedIds[0]) : null
  const canSplit = videoSel
    ? t > videoSel.start + 0.2 && t < videoSel.end - 0.2
    : !!sel && t > sel.start + 0.2 && t < sel.end - 0.2

  const hint = (m: string, ms = 5000) => {
    setHintMsg(m)
    setTimeout(() => setHintMsg((cur) => (cur === m ? '' : cur)), ms)
  }

  const doSplit = () => {
    if (videoSel) {
      const at = Math.round(t * 10) / 10
      if (at <= videoSel.start + 0.2 || at >= videoSel.end - 0.2) {
        hint(tt('播放头需在选中视频段内部（距两端 ≥0.2s）才能分割'))
        return
      }
      hint(splitVideo(at) ? tt('视频已分割 — 点某段选中后可「删除片段」（可撤销）') : tt('该位置已有分割点'))
      return
    }
    if (!sel) {
      hint(tt('先点选一个块（或点视频轨选中一段），再把播放头移到其内部'))
      return
    }
    const at = Math.round(t * 10) / 10
    if (splitSegment(sel.id, at)) {
      hint(tt('已分割 — 后半段文字为空请补写；两段的配音需重新合成'))
    } else {
      hint(tt('播放头需在选中块内部（距两端 ≥0.2s）才能分割'))
    }
  }

  /** remove the selected video clip: real media cut — region dropped, later content shifts left */
  const deleteVideoClip = () => {
    if (!videoSel) return
    const region = { start: videoSel.start, end: videoSel.end }
    const r = trimTo(region)
    setVideoSel(null)
    hint(r ? tt('已删除视频段 {a} → {b}，后续内容前移（可撤销）', { a: fmt(region.start), b: fmt(region.end) }) : tt('删除视频段失败'))
  }

  /** click on the video track selects the clip under the cursor (locked track → no selection) */
  const selectVideoClipFromEvent = (clientX: number) => {
    if (trackLocks.video) return
    const wrap = scrollRef.current
    if (!wrap) return
    const rect = wrap.getBoundingClientRect()
    const time = Math.max(0, Math.min(duration, (clientX - rect.left + wrap.scrollLeft) / pps))
    selectSegment(null)
    setVideoSel(videoClips.find((c) => time >= c.start && time <= c.end) ?? null)
  }

  const dubCount = segs.filter((s) => s.audio).length

  /** a locked track's block NEVER shows selected: selection is stored per
   *  segment (sub + dub blocks share the id), but the ring must not light up
   *  on locked tracks (user rule: 锁定轨道的块不可被选中) */
  const blockSelected = (s: Segment, kind: 'dub' | 'sub'): boolean =>
    selectedSet.has(s.id) && !trackLocks[trackOf(kind)] && !trackLocks[`${kind}:${s.lane ?? 0}`]

  /* ---------- keyboard: ⌘/Ctrl+A select-all + Delete — WINDOW-level ----------
   * previously bound to the scroller's onKeyDown, which only fired while the
   * scroller itself had focus — clicking a block (plain div) leaves focus on
   * <body>, so the shortcut silently died in real use. window-level + typing
   * guards fix it; the scroller's own onKeyDown is gone (would double-fire). */
  useEffect(() => {
    if (!row) return
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      // don't hijack typing (segment editors, AI-translate box, selects) or keys
      // pressed while one of the timeline's confirm/CTA dialogs is open
      if (t && t.closest('input, textarea, select, [contenteditable="true"]')) return
      if (confirmDel || dubCta || reLangOpen) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        // select every block on UNLOCKED tracks (locked ones are skip-by-design) —
        // handy for "select all then delete" cleanup passes
        e.preventDefault()
        selectAllSegments(lastSelKind.current) // kind-aware: locks of the track being operated on
        setVideoSel(null)
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (videoSel) {
          e.preventDefault()
          deleteVideoClip()
        } else if (selectedIds.length > 0) {
          // sub block → delete the whole segment(s); dub block → drop only the synthesized audio
          e.preventDefault()
          if (lastSelKind.current === 'dub') clearDubAudio(selectedIds)
          else deleteSegments(selectedIds)
          selectSegment(null)
        }
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [row, videoSel, selectedIds, confirmDel, dubCta, reLangOpen, selectAllSegments, deleteVideoClip, deleteSegments, clearDubAudio, selectSegment, setVideoSel])

  /** render-time overlap guard (user rule: NO block may overlap, dub or sub):
   *  a block never paints past the start of the next block on its lane. New dubs
   *  are slot-fitted at synthesis, but legacy projects may still carry extended
   *  ends — clamping the display keeps the timeline honest either way. */
  const clampedEnd = (kind: 'dub' | 'sub', s: Segment): number => {
    // dub blocks show the ACTUAL audio extent (smart fit may borrow the gap after
    // the subtitle: audioEnd > end); sub blocks use the subtitle slot as-is
    let end = kind === 'dub' ? Math.max(s.end, s.audioEnd ?? s.end) : s.end
    for (const o of segs) {
      if (o.id === s.id || (o.lane ?? 0) !== (s.lane ?? 0)) continue
      if (kind === 'dub' && !o.audio) continue
      if (o.start > s.start && o.start < end) end = o.start
    }
    return Math.max(end, s.start + 0.1)
  }

  /* ---------- re-recognize subtitles from the original audio (only when there are NO subtitles) ---------- */
  // purely emptiness-driven: a stale deleted-flag (e.g. subtitles re-added by hand)
  // must NOT resurface the button when the sub track has content again
  const subGone = segs.length === 0
  const reRecognize = async () => {
    if (!videoFile) {
      setHintMsg(tt('重新识别需要原视频文件 — 请先在预览区重新附上视频（打开旧项目不会保留视频）'))
      setTimeout(() => setHintMsg(''), 6000)
      return
    }
    setReSubBusy(true)
    try {
      setProgress({ stage: 'asr', message: tt('读取音频…'), progress: -1 })
      const pcm = await decodeToPcm16k(videoFile)
      // speech language hint (same preference as the upload screen) — forced
      // 'zh'/'en' avoids Whisper's auto-detect mislabeling Chinese as English
      const asrLang = useProject.getState().asrLang
      const out = await transcribe(pcm, 16000, {
        size: 'whisper-small',
        language: asrLang === 'auto' ? 'auto' : asrLang,
        onProgress: (p) => setProgress({ stage: 'asr', message: p.message, progress: p.progress }),
      })
      const lang = asrLang === 'auto' ? detectLang(out.map((s) => s.text)) : asrLang
      // 中文必须输出简体（Whisper-small 常输出繁体）— OpenCC t→s 懒加载转换
      if (lang === 'zh') await loadT2S()
      setSegments(
        out.map((s, i) => ({
          id: `seg_${Date.now()}_${i}`,
          start: s.start,
          end: Math.max(s.end, s.start + 0.4),
          zh: lang === 'zh' ? simplifyZh(s.text) : '',
          en: lang === 'en' ? s.text : '',
          lowConfidence: false,
        })),
        'asr',
        tt('重新识别完成'),
      )
      useProject.setState({ subtitleLang: lang })
      if (deletedTracks.sub) restoreTrack('sub')
      setProgress({ stage: 'idle', message: '', progress: 0 })
      setHintMsg(tt('已重新识别出 {n} 条字幕（配音需重新合成）', { n: out.length }))
      setTimeout(() => setHintMsg(''), 6000)
    } catch (e) {
      setProgress({ stage: 'idle', message: '', progress: 0 })
      setHintMsg(tt('识别失败：{msg}', { msg: (e as Error).message }))
      setTimeout(() => setHintMsg(''), 6000)
    } finally {
      setReSubBusy(false)
    }
  }

  const DEL_DESC: Partial<Record<TrackId, string>> = {
    original: tt('导出成片将不再包含原声（配音不受影响）。原声数据仍在视频里，随时可点轨道标签上的 ↺ 恢复。'),
    dub: tt('将删除全部 {n} 段已合成的配音音频（字幕文字保留）。误删可通过「撤销」恢复。', { n: dubCount }),
    sub: tt('将删除全部 {n} 条字幕及其配音音频，字幕轨会清空。误删可通过「撤销」恢复。', { n: segs.length }),
  }

  /** "+" (add lane) availability — only dub/sub tracks support extra lanes (cap 3) */
  const addInfo = (k: 'dub' | 'sub'): { disabled: boolean; title: string } => {
    const label = k === 'dub' ? tt('配音') : tt('字幕')
    if (deletedTracks[k]) return { disabled: true, title: tt('该轨道已删除 — 撤销后可再添加') }
    if (laneCount(k) >= 3) return { disabled: true, title: tt('最多 3 条轨道') }
    return { disabled: false, title: tt('添加一条{label}轨（最多 3 条，每条可单独锁定/删除）', { label }) }
  }

  /** ask before deleting a track or single lane; empty lanes go instantly */
  const askDeleteTrack = (kind: TrackId, lane?: number) => {
    if (lane != null && laneCount(kind) > 1) {
      const n =
        kind === 'sub'
          ? segs.filter((s) => (s.lane ?? 0) === lane).length
          : segs.filter((s) => s.audio && (s.lane ?? 0) === lane).length
      if (n === 0) {
        deleteLane(kind as 'sub' | 'dub', lane)
        hint(tt('已删除空的{label}轨 {lane}', { label: tt(LABEL_OF[kind]), lane: lane + 1 }))
        return
      }
    }
    setConfirmDel({ kind, lane })
  }

  return (
    <div className="panel shrink-0 select-none space-y-2 p-3">
      {/* header: split tool + undo + fixed-height hint zone (no layout shift → no jitter) */}
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-xs text-zinc-400">{tt('时间轴')}</span>
        <span className="mx-1 h-4 w-px shrink-0 bg-zinc-800" />

        <button
          className="btn-ghost !px-2 !py-1 text-xs"
          onClick={doSplit}
          title={tt('选中视频段：在播放头处分割视频；选中字幕/配音块：在播放头处切成两块')}
        >
          <Scissors className="h-3.5 w-3.5" /> {tt('分割')}
        </button>
        {videoSel && (
          <button className="btn-danger !px-2 !py-1 text-xs" onClick={deleteVideoClip} title={tt('删除选中的视频段（后续内容前移，可撤销）')}>
            <Trash2 className="h-3.5 w-3.5" /> {tt('删除片段')}
          </button>
        )}
        <button className="btn-ghost !px-2 !py-1 text-xs" disabled={!undoAvailable} onClick={undoLast} title={tt('撤销上一步（分割/删除/合并，可多级）')}>
          <Undo2 className="h-3.5 w-3.5" /> {tt('撤销')}
        </button>
        {/* always-mounted single-line hint: appearing text never changes the panel height */}
        <span className="min-w-0 flex-1 truncate whitespace-nowrap text-xs text-sky-400">
          {hintMsg ||
            (videoSel
              ? tt('已选视频段 {a} → {b} — 播放头移到段内可分割，或删除片段', { a: fmt(videoSel.start), b: fmt(videoSel.end) })
              : selectedIds.length > 0
                ? tt('已选 {n} 段（拖动整体平移；Delete 删除{kind}；⌘/Ctrl+点击增减，Shift+点击连选，⌘/Ctrl+A 全选）', {
                    n: selectedIds.length,
                    kind: lastSelKind.current === 'dub' ? tt('配音') : tt('字幕块'),
                  })
                : sel && !canSplit
                  ? tt('播放头在「{a} → {b}」块外 — 移到块内即可分割', { a: fmt(sel.start), b: fmt(sel.end) })
                  : '')}
        </span>
        <span className="ml-auto flex items-center gap-1">
          <button
            className="btn-ghost !px-1.5 !py-1"
            onClick={() => zoomAt(1 / 1.5, (scrollRef.current?.clientWidth ?? 400) / 2)}
            title={tt('缩小时间轴（也可以在时间轴上双指捏合缩小）')}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono text-[10px] text-zinc-500">{Math.round((pps / 60) * 100)}%</span>
          <button
            className="btn-ghost !px-1.5 !py-1"
            onClick={() => zoomAt(1.5, (scrollRef.current?.clientWidth ?? 400) / 2)}
            title={tt('放大时间轴（也可以在时间轴上双指张开放大）')}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          {/* help: the old bottom hint paragraph — a REAL popover rendered through a
              portal with fixed positioning, so it can never stretch the layout or
              create scrollbars (the previous in-flow absolute card did exactly that) */}
          <button
            ref={helpBtnRef}
            className={`btn-ghost !px-1.5 !py-1 ${helpOpen ? 'text-sky-400' : ''}`}
            onClick={toggleHelp}
            title={tt('时间轴操作说明')}
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>

      {/* tracks: fixed left gutter (labels never scroll, never cover the playhead) + scrollable area.
          dub/sub render ONE gutter row per lane (配音 / 配音 2 / …) — each lane has its own lock + delete;
          video/original never show "+" (single fixed track). */}
      <div className="flex gap-1.5">
        {/* gutter */}
        <div className="w-[130px] shrink-0 select-none">
          <div style={{ height: RULER_H }} />
          {(['video', 'original', 'dub', 'sub'] as TrackId[]).map((k) => {
            const lanes = laneCount(k)
            const laneTrack = k === 'dub' || k === 'sub'
            const perLane = laneTrack && lanes > 1 && !deletedTracks[k]
            const rowLanes = perLane ? Array.from({ length: lanes }, (_, i) => i) : [0]
            return (
              <div key={k} className="flex flex-col justify-between" style={{ height: trackH(k) }}>
                {rowLanes.map((lane) => {
                  const lockKey = laneTrack ? (`${k}:${lane}` as const) : k
                  const deletable =
                    k === 'original'
                      ? false // 原声用「隐藏」替代删除（更安全、可逆）
                      : laneTrack
                        ? perLane
                          ? !deletedTracks[k]
                          : k === 'dub'
                            ? dubCount > 0 && !deletedTracks.dub
                            : segs.length > 0 && !deletedTracks.sub
                        : false
                  const isLastLane = lane === lanes - 1
                  const add = laneTrack && isLastLane && !deletedTracks[k] ? addInfo(k) : null
                  // whole-track eye: on the first row of multi-lane tracks (one toggle per track)
                  const showEye = k !== 'video' && (!perLane || lane === 0)
                  return (
                    <div key={lane} className="flex items-center" style={{ height: perLane ? BASE_H[k] : trackH(k) }}>
                      <TrackLabel
                        track={k}
                        icon={ICON_OF[k]}
                        name={laneTrack && lane > 0 ? `${tt(LABEL_OF[k])} ${lane + 1}` : tt(LABEL_OF[k])}
                        desc={laneTrack && lane > 0 ? `${tt(TIP_OF[k])}（${tt('当前是第 {n} 层', { n: lane + 1 })}）` : tt(TIP_OF[k])}
                        hidden={hiddenTracks[k]}
                        hideable={showEye}
                        onToggleHide={() => toggleTrackHidden(k)}
                        locked={!!trackLocks[lockKey]} onToggleLock={() => toggleTrackLock(lockKey)}
                        deletable={deletable}
                        deleted={deletedTracks[k]}
                        onAskDelete={() => askDeleteTrack(k, perLane ? lane : undefined)}
                        onRestore={k === 'original' ? () => restoreTrack('original') : undefined}
                        onAdd={add ? () => addLane(k as 'sub' | 'dub') : undefined}
                        addDisabled={add?.disabled}
                        addTitle={add?.title}
                      />
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
        <div className="relative min-w-0 flex-1">
        <div
          ref={scrollRef}
          tabIndex={0}
          className="relative overflow-x-auto overflow-y-hidden rounded-lg border border-zinc-800 bg-zinc-950/60 outline-none [scrollbar-gutter:stable]"
          style={{ height: RULER_H + tracksHeight + 12 }} /* fixed height: the horizontal scrollbar appearing/disappearing while zooming must NOT change the panel height (it used to push the preview area around) */
          onPointerMove={(e) => { if (scrubbing.current) seekFromEvent(e); onBlockMove(e) }}
          onPointerUp={() => {
            scrubbing.current = false
            // apply the last coalesced scrub position before ending the gesture
            if (seekRaf.current) { cancelAnimationFrame(seekRaf.current); seekRaf.current = 0 }
            if (pendingSeekT.current != null) { seekTo(pendingSeekT.current); pendingSeekT.current = null }
            onBlockUp()
          }}
          onClick={() => {
            if (blockDownSeen.current) { blockDownSeen.current = false; return } // click after a block pointerdown — keep the selection
            selectSegment(null); setVideoSel(null)
          }}
        >
        <div className="relative" style={{ width: totalPx, minWidth: '100%' }}>
          {/* ruler */}
          <div
            className="relative cursor-pointer border-b border-zinc-800 bg-zinc-900/60"
            style={{ height: RULER_H }}
            onPointerDown={(e) => { scrubbing.current = true; seekFromEvent(e) }}
            onClick={(e) => e.stopPropagation()}
          >
            {Array.from({ length: Math.floor(duration / tickMinor(pps)) + 1 }, (_, i) => {
              const t = i * tickMinor(pps)
              return (
                <div key={t} className="absolute top-0 h-full" style={{ left: t * pps }}>
                  <div className="h-1.5 w-px bg-zinc-600" />
                </div>
              )
            })}
            {Array.from({ length: Math.floor(duration / tickMajor(pps)) + 1 }, (_, i) => {
              const t = i * tickMajor(pps)
              return (
                <div key={t} className="absolute top-0 h-full" style={{ left: t * pps }}>
                  <div className="h-2.5 w-px bg-zinc-400" />
                  <span className="absolute left-1 top-0.5 font-mono text-[10px] leading-none text-zinc-300">
                    {fmt(t)}
                  </span>
                </div>
              )
            })}
          </div>

          {/* 视频轨：filmstrip — click selects the clip under the cursor; amber lines = split points.
              click 也必须停在这里：否则会冒泡到滚动容器的 onClick 把刚选中的 videoSel 清空（选中即被取消的根因） */}
          <div
            className="absolute left-0 w-full cursor-pointer overflow-hidden bg-black/40"
            style={{ top: topOf('video'), height: trackH('video') }}
            onPointerDown={(e) => { e.stopPropagation(); selectVideoClipFromEvent(e.clientX) }}
            onClick={(e) => e.stopPropagation()}
          >
            {segSlots(duration, thumbGrid).map((ot) => {
              const srcT = outputToSrc(kept, ot)
              const url = row ? thumbCache.get(row.id)?.get(Math.round(srcT * 2) / 2) : undefined
              return url ? (
                <img
                  key={ot}
                  src={url}
                  className="absolute top-1/2 -translate-y-1/2 rounded-sm opacity-90"
                  style={{ left: ot * pps, width: thumbGrid * pps - 2, maxWidth: THUMB_W, height: BASE_H.video - 8, objectFit: 'cover' }}
                  draggable={false}
                  alt=""
                />
              ) : null
            })}
            {(row?.videoCuts ?? []).map((c) => (
              <div key={c} className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-amber-400/90" style={{ left: c * pps }} />
            ))}
          </div>
          {/* selected video clip highlight */}
          {videoSel && (
            <div
              className="pointer-events-none absolute z-10 rounded ring-2 ring-inset ring-sky-300/90"
              style={{ left: videoSel.start * pps, width: (videoSel.end - videoSel.start) * pps, top: topOf('video'), height: trackH('video') }}
            />
          )}

          {/* 原声轨：waveform（隐藏态仅由徽章/波形的透明度表达，不再叠加文字说明） */}
          <canvas
            ref={waveRef}
            className="absolute left-0 transition-opacity"
            style={{ top: topOf('original'), height: trackH('original'), opacity: hiddenTracks.original ? 0.2 : 1 }}
          />

          {/* 配音轨：blocks with waveform（多 lane 时块带 lane 偏移） */}
          <div className="absolute left-0 w-full transition-opacity" style={{ top: topOf('dub'), height: trackH('dub'), opacity: hiddenTracks.dub ? 0.3 : 1 }}>
            {laneCount('dub') > 1 &&
              Array.from({ length: laneCount('dub') - 1 }, (_, i) => (
                <div key={`dv${i}`} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-zinc-800" style={{ top: (i + 1) * BASE_H.dub }} />
              ))}
            {segs.filter((s) => s.audio).map((s) => (
              <TimelineBlock
                key={s.id} seg={s} pps={pps} y={2 + (s.lane ?? 0) * BASE_H.dub} h={BASE_H.dub - 4}
                kind="dub" selected={blockSelected(s, 'dub')} endT={clampedEnd('dub', s)}
                onDown={onBlockDown} onDoubleClick={() => seekTo(s.start)}
              />
            ))}
          </div>

          {/* 字幕轨 */}
          <div className="absolute left-0 w-full transition-opacity" style={{ top: topOf('sub'), height: trackH('sub'), opacity: hiddenTracks.sub ? 0.3 : 1 }}>
            {laneCount('sub') > 1 &&
              Array.from({ length: laneCount('sub') - 1 }, (_, i) => (
                <div key={`sv${i}`} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-zinc-800" style={{ top: (i + 1) * BASE_H.sub }} />
              ))}
            {segs.map((s) => (
              <TimelineBlock
                key={s.id} seg={s} pps={pps} y={2 + (s.lane ?? 0) * BASE_H.sub} h={BASE_H.sub - 4}
                kind="sub" selected={blockSelected(s, 'sub')} lang={subtitleLang} endT={clampedEnd('sub', s)}
                onDown={onBlockDown} onDoubleClick={() => seekTo(s.start)}
              />
            ))}
          </div>

          <div style={{ height: tracksHeight }} />

          {/* playhead — handle sits at the ruler's BOTTOM edge: at the top it used to
              cover the tick labels (the first 00:00.0 lost its leading 0). The handle
              is clamped horizontally so it never pokes out of the content area and
              gets half-clipped at the left/right edge (playhead at 00:00.0) */}
          <div className="pointer-events-none absolute z-20 w-px bg-sky-400" style={{ left: t * pps, top: 0, height: tracksHeight }}>
            <div
              className="absolute w-3.5 rounded-t bg-sky-400"
              style={{ top: RULER_H - 9, height: 9, left: Math.max(-t * pps, Math.min(-6, totalPx - t * pps - 14)) }}
            />
          </div>
        </div>
        </div>

        {/* fixed overlay — pinned to the visible tracks area: hints & progress (labels live in the gutter now) */}
        <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden rounded-lg">
          {/* empty dub track → voice CTA — pinned to the visible dub lane, always
              centered, never moves with zoom/scroll (same treatment as the sub hint).
              Shows even when the dub TRACK was deleted: starting a dub re-uses it.
              Hidden while a dub run is in progress → the loading pill takes over */}
          {segs.every((s) => !s.audio) && !dubbingBusy && (
            <div className="absolute inset-x-0" style={{ top: topOf('dub') + BASE_H.dub / 2 }}>
              <div className="flex -translate-y-1/2 justify-center">
                <button
                  className="pointer-events-auto flex items-center gap-1.5 rounded-md border border-dashed border-zinc-600 bg-zinc-900/90 px-2.5 py-1 text-[11px] text-zinc-300 transition-colors hover:border-sky-500 hover:text-sky-300"
                  onClick={(e) => { e.stopPropagation(); setDubCta(true) }}
                  title={tt('选择音色（可试听）并直接为全部字幕配音')}
                >
                  <AudioLines className="h-3.5 w-3.5" /> {tt('还没有配音 — 点这里选择音色开始')}
                </button>
              </div>
            </div>
          )}
          {/* empty / deleted sub track → re-recognize from original audio (fixed in view) */}
          {subGone && !reSubBusy && (
            <div className="absolute inset-x-0" style={{ top: topOf('sub') + BASE_H.sub / 2 }}>
              <div className="flex -translate-y-1/2 justify-center">
                <button
                  className="pointer-events-auto flex items-center gap-1.5 rounded-md border border-dashed border-zinc-600 bg-zinc-900/90 px-2.5 py-1 text-[11px] text-zinc-300 transition-colors hover:border-sky-500 hover:text-sky-300"
                  onClick={(e) => {
                    e.stopPropagation()
                    // language choice dialog first (remembered across sessions via asrLang)
                    setReLangSel(useProject.getState().asrLang)
                    setReLangOpen(true)
                  }}
                  title={tt('用视频里的原声音频重新跑一遍语音识别，生成字幕')}
                >
                  <RefreshCw className="h-3 w-3" />
                  {deletedTracks.sub ? tt('字幕轨已删除 — 用原声重新识别字幕') : tt('还没有字幕 — 用原声识别')}
                </button>
              </div>
            </div>
          )}
          {/* dub progress pill — pinned to the visible dub lane center (same look as
              the recognition pill): blocks fill in progressively beneath it, the CTA
              button yields its spot for the duration */}
          {dubbingBusy && (
            <div className="absolute inset-x-0" style={{ top: topOf('dub') + BASE_H.dub / 2 }}>
              <div className="flex -translate-y-1/2 justify-center">
                <div className="flex items-center gap-2 rounded-full border border-sky-700/60 bg-zinc-900/95 px-4 py-1.5 text-xs text-sky-300 shadow-2xl backdrop-blur">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{progress.stage === 'dub' ? progress.message || tt('正在配音…') : tt('正在配音…')}</span>
                  {progress.stage === 'dub' && progress.progress >= 0 && (
                    <span className="font-mono">{Math.round(progress.progress * 100)}%</span>
                  )}
                </div>
              </div>
            </div>
          )}
          {/* recognition progress pill — pinned to the visible timeline, unaffected by scrolling */}
          {reSubBusy && (
            <div className="absolute bottom-3 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-sky-700/60 bg-zinc-900/95 px-4 py-1.5 text-xs text-sky-300 shadow-2xl backdrop-blur">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{progress.message || tt('识别中…')}</span>
              {progress.progress >= 0 && <span className="font-mono">{Math.round(progress.progress * 100)}%</span>}
            </div>
          )}
        </div>
        </div>
      </div>

      {/* track delete confirm dialog (Apple-style: dimmed backdrop + blur card) */}
      {confirmDel && (() => {
        const { kind, lane } = confirmDel
        const laneDel = lane != null && laneCount(kind) > 1
        const laneN =
          kind === 'sub'
            ? segs.filter((s) => (s.lane ?? 0) === lane).length
            : segs.filter((s) => s.audio && (s.lane ?? 0) === lane).length
        const title = laneDel ? tt('删除「{label}轨 {n}」？', { label: tt(LABEL_OF[kind]), n: lane + 1 }) : tt('删除「{label}轨」？', { label: tt(LABEL_OF[kind]) })
        const desc = laneDel
          ? kind === 'sub'
            ? tt('将删除该轨道上的 {n} 条字幕（含其配音音频），下方轨道上移补位。误删可通过「撤销」恢复。', { n: laneN })
            : tt('将删除该轨道上的 {n} 段配音音频（字幕文字保留），下方轨道上移补位。误删可通过「撤销」恢复。', { n: laneN })
          : DEL_DESC[kind]
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
            onClick={() => setConfirmDel(null)}
          >
            <div
              className="w-[400px] rounded-2xl border border-zinc-700/60 bg-zinc-900/95 p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h4 className="text-sm font-semibold text-zinc-100">{title}</h4>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">{desc}</p>
              <div className="mt-4 flex justify-end gap-2">
                <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setConfirmDel(null)}>{tt('取消')}</button>
                <button
                  className="btn-danger !px-3 !py-1.5 text-xs"
                  onClick={() => {
                    if (laneDel) deleteLane(kind as 'sub' | 'dub', lane)
                    else deleteTrack(kind)
                    setConfirmDel(null)
                  }}
                >
                  {tt('删除')}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* empty-dub CTA: pick a voice (with audition) and dub everything right here —
          no need to visit the dub panel first */}
      {dubCta && (() => {
        // default voice = the one selected in the dub tab; default language = that
        // voice's own language (user: "默认是目标语言的配音")
        const storeVoice = useProject.getState().dubVoice
        const known = DUB_VOICES.find((v) => v.id === (dubCtaVoice ?? storeVoice)) ?? DUB_VOICES[0]
        const lang = dubCtaLang ?? voiceLang(known.id)
        const langVoices = DUB_VOICES.filter((v) => voiceLang(v.id) === lang)
        const firstVoiceOf = (l: 'zh' | 'en') => DUB_VOICES.find((v) => voiceLang(v.id) === l)?.id ?? DUB_VOICES[0].id
        const switchLang = (l: 'zh' | 'en') => {
          setDubCtaLang(l)
          // switching language must keep voice & language consistent
          if (voiceLang(known.id) !== l) setDubCtaVoice(firstVoiceOf(l))
        }
        const dubCount = segs.filter((s) => (lang === 'zh' ? s.zh : s.en).trim()).length
        const audition = async () => {
          setDubCtaBusy(true)
          try {
            const blob = await synthesizeSample(known.id, voiceLang(known.id))
            const url = URL.createObjectURL(blob)
            const a = new Audio(url)
            a.onended = () => URL.revokeObjectURL(url)
            void a.play()
          } catch { /* ignore */ } finally {
            setDubCtaBusy(false)
          }
        }
        const start = () => {
          setDubCta(false)
          const s = useProject.getState()
          s.setDubVoice(known.id)
          if (s.deletedTracks.dub) s.restoreTrack('dub') // dubbing re-uses the deleted track
          void s.dubAllNow(lang).catch(() => undefined) // progress shows on the timeline overlay
        }
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
            onClick={() => setDubCta(false)}
          >
            <div
              className="w-[420px] rounded-2xl border border-zinc-700/60 bg-zinc-900/95 p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h4 className="text-sm font-semibold text-zinc-100">{tt('选择配音音色')}</h4>
              <div className="mt-3 flex items-center gap-2 text-xs">
                <span className="shrink-0 text-zinc-400">{tt('配音语言')}</span>
                <div className="flex gap-1 rounded-lg bg-zinc-900 p-1">
                  {([['zh', '中文配音'], ['en', '英文配音']] as const).map(([id, label]) => (
                    <button
                      key={id}
                      className={`rounded-md px-2.5 py-1 transition-colors ${
                        lang === id ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                      onClick={() => switchLang(id)}
                    >
                      {tt(label)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <select
                  className="input min-w-0 flex-1"
                  value={known.id}
                  onChange={(e) => setDubCtaVoice(e.target.value)}
                >
                  {langVoices.map((v) => (
                    <option key={v.id} value={v.id}>{v.label}</option>
                  ))}
                </select>
                <button className="btn-ghost shrink-0 !px-2.5 !py-1.5 text-xs" disabled={dubCtaBusy} onClick={() => void audition()}>
                  {dubCtaBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AudioLines className="h-3.5 w-3.5" />}
                  {tt('试听')}
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                {tt('将为 {n} 段有{lang}文案的字幕段合成配音（{m} 种{lang}音色可选）。', {
                  n: dubCount,
                  m: langVoices.length,
                  lang: lang === 'zh' ? tt('中文') : tt('英文'),
                })}
                {tt('时长策略与试听完整配音轨在右侧「配音」面板。')}
              </p>
              {dubCount === 0 && (
                <p className="mt-1.5 text-xs text-amber-400">
                  {tt('当前没有{lang}文案的字幕段 — 请先在字幕面板补充或翻译文案', { lang: lang === 'zh' ? tt('中文') : tt('英文') })}
                </p>
              )}
              <div className="mt-4 flex justify-end gap-2">
                <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setDubCta(false)}>{tt('取消')}</button>
                <button className="btn-primary !px-3 !py-1.5 text-xs" disabled={dubCount === 0} onClick={start}>{tt('开始配音')}</button>
              </div>
            </div>
          </div>
        )
      })()}
      {reLangOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setReLangOpen(false)}
        >
          <div
            className="w-[420px] rounded-2xl border border-zinc-700/60 bg-zinc-900/95 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-sm font-semibold text-zinc-100">{tt('重新识别字幕 — 选择语音语言')}</h4>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              {tt('用视频原声重新跑语音识别。选择会被记住，之后的识别都按它来，直到你再改。')}
            </p>
            <div className="mt-3 space-y-1.5">
              {([
                ['auto', '自动检测', '由 Whisper 自动判断（短音频偶尔会认错）'],
                ['zh', '中文', '强制中文识别 — 中文视频推荐；输出为简体'],
                ['en', 'English', 'Force English recognition'],
              ] as const).map(([id, label, desc]) => (
                <button
                  key={id}
                  className={`flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors ${
                    reLangSel === id
                      ? 'border-sky-500 bg-sky-500/10'
                      : 'border-zinc-700/60 hover:border-zinc-500 hover:bg-zinc-800/60'
                  }`}
                  onClick={() => setReLangSel(id)}
                >
                  <span
                    className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                      reLangSel === id ? 'border-sky-400' : 'border-zinc-600'
                    }`}
                  >
                    {reLangSel === id && <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />}
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-xs font-medium ${reLangSel === id ? 'text-sky-300' : 'text-zinc-200'}`}>{tt(label)}</span>
                    <span className="block text-[10px] text-zinc-500">{tt(desc)}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setReLangOpen(false)}>{tt('取消')}</button>
              <button
                className="btn-primary !px-3 !py-1.5 text-xs"
                onClick={() => {
                  useProject.getState().setAsrLang(reLangSel) // remember for future recognitions
                  setReLangOpen(false)
                  void reRecognize()
                }}
              >
                {tt('开始识别')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* help popover — portaled to <body> with fixed viewport coords (opens upward,
          away from the viewport edges), so opening/closing can never change document
          flow or spawn scrollbars */}
      {helpOpen && helpPos && createPortal(
        <div className="fixed inset-0 z-[60]" onClick={() => setHelpOpen(false)}>
          <div
            className="absolute w-[440px] max-w-[calc(100vw-16px)] rounded-xl border border-zinc-700 bg-zinc-900/95 p-3.5 text-[11px] leading-relaxed text-zinc-300 shadow-2xl backdrop-blur"
            style={{ right: helpPos.right, bottom: helpPos.bottom }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-100">{tt('时间轴操作')}</span>
              <button className="text-zinc-500 hover:text-zinc-300" onClick={() => setHelpOpen(false)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <ul className="list-disc space-y-1 pl-4">
              <li><b>{tt('分割')}</b>：{tt('点选一个块（或点视频轨选一段），播放头移到其内部，点「分割」切成两块，可继续分割。')}</li>
              <li><b>{tt('视频段')}</b>：{tt('点视频轨选中某段 →「删除片段」真实剪掉该段（后续内容前移，可撤销）。')}</li>
              <li>{tt('拖动块平移（同轨同层自动防重叠，上下拖可换到其他字幕/配音层），拖动块边缘白色把手调整起止；双击块跳转播放。')}</li>
              <li>{tt('⌘/Ctrl+点击多选后整体平移；焦点在时间轴时 ')}<b>{tt('⌘/Ctrl+A 全选')}</b>，<b>{tt('Delete/退格')}</b>：{tt('视频段→删除片段；字幕块→删除该段；配音块→仅去掉配音（字幕保留）。都可撤销。')}</li>
              <li>{tt('锁图标锁定轨道防误触，垃圾桶图标删除轨道（有二次确认），')}{tt('⨁ 图标添加字幕/配音轨')}</li>
              <li>{tt('右上角 ⨁/⊖ 或在时间轴上')}{tt('双指捏合 / 张开')}{tt('缩放时间轴（1%–1000%）。')}</li>
              <li><b>{tt('预览播放')}</b>：{tt('点击预览的播放键，视频、原声（若未删除）、配音与字幕按时间轴一起播放；删除的原声轨不会发声。')}</li>
            </ul>
            <div className="mt-2.5 border-t border-zinc-800 pt-2 text-[10px] text-zinc-500">
              {tt('本产品使用了多项开源软件与开放权重模型 ——')}
              <a href={`${((import.meta as any).env?.BASE_URL ?? '/')}third-party.html`} target="_blank" rel="noreferrer" className="ml-1 text-sky-400 hover:text-sky-300">{tt('查看开源许可与第三方声明')}</a>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

/** output-time slots for filmstrip thumbs */
function segSlots(duration: number, grid: number): number[] {
  const out: number[] = []
  for (let ot = grid / 2; ot < duration; ot += grid) out.push(Math.round(ot * 10) / 10)
  return out
}

/**
 * 轨道标签（gutter 行）—— 全部常显、无淡入淡出：
 *   [类型徽章] [轨道名]  ……  [⨁] [🔒] [👁] [🗑]
 * - tooltip 只绑定在徽章 icon 上（hover 徽章 → 轨道说明；离开即消失）
 * - 操作按钮各自 hover 出对应 tooltip（添加/锁定/隐藏/删除/恢复）
 * - 视频轨只有锁定按钮；已删除轨显示恢复按钮
 */
function TrackLabel({ track, icon: Icon, name, desc, hidden, hideable, onToggleHide, locked, onToggleLock, deletable, deleted, onAskDelete, onRestore, onAdd, addDisabled, addTitle }: {
  /** 所属轨道（决定徽章配色） */
  track: TrackId
  icon: typeof Clapperboard
  /** 轨道名，如「配音 2」 */
  name: string
  /** 轨道说明（tooltip 第二行） */
  desc: string
  hidden?: boolean
  hideable?: boolean
  onToggleHide?: () => void
  locked: boolean
  onToggleLock: () => void
  deletable?: boolean
  deleted?: boolean
  onAskDelete?: () => void
  onRestore?: () => void
  onAdd?: () => void
  addDisabled?: boolean
  addTitle?: string
}) {
  const t = useT()
  const accent = ACCENT[track]
  const dimmed = hidden || deleted
  const btn = 'flex h-4 w-4 shrink-0 items-center justify-center rounded transition-colors'
  return (
    <div
      className="group relative flex h-7 w-full items-center gap-1 px-1"
      onClick={(e) => e.stopPropagation()}
    >
      {/* 类型徽章：tooltip 唯一触发区（仅 hover 这个 icon 时出现） */}
      <span
        className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md border ${dimmed ? 'border-zinc-700/80 bg-zinc-800/60' : accent.badge}`}
        {...tipProps({ label: t('{name}轨', { name }), desc }, 2000)}
        aria-label={t('{name}轨', { name })}
      >
        <Icon className={`h-3 w-3 ${dimmed ? 'text-zinc-500' : accent.icon}`} />
      </span>
      <span className={`min-w-0 flex-1 truncate text-[11px] leading-none ${dimmed ? 'text-zinc-500' : accent.text}`}>
        {name}
      </span>
      {/* 操作按钮：常显，各自独立 tooltip */}
      <div className="flex shrink-0 items-center gap-0.5">
        {onAdd && (
          <button
            className={`${btn} ${addDisabled ? 'cursor-not-allowed opacity-30' : 'text-zinc-500 hover:bg-zinc-700/70 hover:text-zinc-200'}`}
            disabled={addDisabled}
            onClick={onAdd}
            {...tipProps({ label: t('添加一层{label}轨', { label: t(LABEL_OF[track]) }), desc: addTitle }, 2000)}
            aria-label={t('添加一层{label}轨', { label: t(LABEL_OF[track]) })}
          >
            <Plus className="h-3 w-3" />
          </button>
        )}
        <button
          className={`${btn} ${locked ? 'text-amber-400 hover:bg-zinc-700/70' : 'text-zinc-500 hover:bg-zinc-700/70 hover:text-zinc-200'}`}
          onClick={onToggleLock}
          {...tipProps({ label: locked ? t('解锁轨道') : t('锁定轨道'), desc: t('锁定后该轨内容不可拖动、编辑') }, 2000)}
          aria-label={locked ? t('解锁轨道') : t('锁定轨道')}
        >
          {locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
        </button>
        {hideable && onToggleHide && (
          <button
            className={`${btn} ${hidden ? 'text-sky-400 hover:bg-zinc-700/70' : 'text-zinc-500 hover:bg-zinc-700/70 hover:text-zinc-200'}`}
            onClick={onToggleHide}
            {...tipProps(
              hidden
                ? { label: t('显示轨道'), desc: t('恢复预览播放/显示，导出重新包含') }
                : { label: t('隐藏轨道'), desc: t('预览不再播放/显示，导出默认不含（可随时恢复）') },
              2000,
            )}
            aria-label={hidden ? t('显示轨道') : t('隐藏轨道')}
          >
            {hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          </button>
        )}
        {deleted && onRestore && (
          <button
            className={`${btn} text-sky-400 hover:bg-zinc-700/70`}
            onClick={onRestore}
            {...tipProps({ label: t('恢复轨道'), desc: t('删除只是标记，数据仍在，可随时还原') }, 2000)}
            aria-label={t('恢复轨道')}
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        )}
        {deletable && !deleted && onAskDelete && (
          <button
            className={`${btn} text-zinc-500 hover:bg-red-500/15 hover:text-red-400`}
            onClick={onAskDelete}
            {...tipProps({ label: t('删除轨道'), desc: t('有二次确认；误删可通过撤销恢复') }, 2000)}
            aria-label={t('删除轨道')}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  )
}

function TimelineBlock({
  seg, pps, y, h, kind, selected, onDown, onDoubleClick, lang, endT,
}: {
  seg: Segment
  pps: number
  y: number
  h: number
  kind: 'dub' | 'sub'
  selected: boolean
  lang?: 'zh' | 'en'
  /** display end (clamped against the next block on the lane — no overlaps) */
  endT?: number
  onDown: (e: React.PointerEvent, seg: Segment, mode: 'move' | 'start' | 'end', kind: 'dub' | 'sub') => void
  onDoubleClick: () => void
}) {
  const left = seg.start * pps
  const width = Math.max(6, ((endT ?? seg.end) - seg.start) * pps)
  const over = seg.crossTrim
  const color = over
    ? 'bg-amber-600/80 border-amber-400'
    : kind === 'dub'
      ? 'bg-violet-600/70 border-violet-400'
      : 'bg-sky-700/70 border-sky-500'
  const label = kind === 'dub' ? '' : trimLabel(seg, lang ?? 'zh')
  return (
    <div
      data-seg-id={seg.id}
      className={`group absolute cursor-grab touch-none select-none overflow-hidden rounded border text-[9px] leading-none transition-[filter,box-shadow] hover:brightness-110 hover:shadow-md hover:shadow-black/40 active:cursor-grabbing ${color} ${selected ? 'ring-2 ring-sky-300/80' : 'hover:ring-1 hover:ring-white/30'}`}
      style={{ left, width, top: y, height: h }}
      onPointerDown={(e) => onDown(e, seg, 'move', kind)}
      onDoubleClick={onDoubleClick}
      title={`${fmt(seg.start)} → ${fmt(seg.end)}：${seg.zh || seg.en}`}
    >
      {/* edge handles: wide hit zone (10px) + visible white grip when selected —
          从左/右边缘向内(或向外)拖即可压缩/拉伸时长；选中后把手常显 */}
      <div
        className={`absolute left-0 top-0 h-full w-2.5 cursor-ew-resize transition-colors ${
          selected ? 'bg-white/25' : 'bg-white/0 group-hover:bg-white/20 hover:bg-white/40'
        }`}
        onPointerDown={(e) => onDown(e, seg, 'start', kind)}
      >
        {selected && <div className="absolute left-[3px] top-1/2 h-3 w-0.5 -translate-y-1/2 rounded-full bg-white" />}
      </div>
      <div
        className={`absolute right-0 top-0 h-full w-2.5 cursor-ew-resize transition-colors ${
          selected ? 'bg-white/25' : 'bg-white/0 group-hover:bg-white/20 hover:bg-white/40'
        }`}
        onPointerDown={(e) => onDown(e, seg, 'end', kind)}
      >
        {selected && <div className="absolute right-[3px] top-1/2 h-3 w-0.5 -translate-y-1/2 rounded-full bg-white" />}
      </div>
      {kind === 'dub' && <DubWave seg={seg} width={width} height={h} />}
      {label && <span className="pointer-events-none block truncate px-1.5 py-0.5 text-white/95">{label}</span>}
    </div>
  )
}

/** in-block waveform for dub audio (decoded once per segment blob) */
function DubWave({ seg, width, height }: { seg: Segment; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let cancelled = false
    void ensureDubPeaks(seg).then((peaks) => {
      if (cancelled || !peaks || !ref.current) return
      const c = ref.current
      const w = Math.min(4000, Math.max(2, Math.round(width)))
      if (c.width !== w) c.width = w
      c.height = height
      const ctx = c.getContext('2d')
      if (!ctx) return
      ctx.clearRect(0, 0, w, height)
      ctx.fillStyle = 'rgba(255,255,255,0.65)'
      const mid = height / 2
      const pxPerPeak = w / peaks.length
      for (let x = 0; x < w; x++) {
        const p = peaks[Math.min(peaks.length - 1, Math.floor(x / pxPerPeak))] ?? 0
        const bh = Math.max(1, Math.min(height - 2, p * (height - 2)))
        ctx.fillRect(x, mid - bh / 2, 1, bh)
      }
    })
    return () => { cancelled = true }
  }, [seg, width, height])
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full opacity-80" />
}

function trimLabel(seg: Segment, lang: 'zh' | 'en'): string {
  const text = lang === 'en' ? (seg.en || seg.zh) : (seg.zh || seg.en)
  if (!text) return lang === 'en' ? tNow('（待翻译）') : tNow('（待编辑）')
  return text.length > 12 ? `${text.slice(0, 12)}…` : text
}
