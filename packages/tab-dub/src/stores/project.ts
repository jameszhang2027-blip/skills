/** Global project store (Zustand) */
import { create } from 'zustand'
import type { Segment, SubtitleStyle, StageProgress, ProjectMeta, SegmentFlag } from '../types'
import { DEFAULT_STYLE } from '../types'
import { classifyAll } from '../lib/duration'
import { autosave, newProject, saveProject, saveVideo, type ProjectRow, type TrackFlagMap } from '../lib/db'
import { applyTrim, cutKept, keptFromDuration, outputToSrc, type Interval, type TrimRegion } from '../lib/trim'
import { synthesizeLine, blobToAudioBuffer, voiceLang, isKnownVoice, DEFAULT_VOICE } from '../engines/tts'
import { fitDubAudio } from '../lib/audioFit'
import { tNow } from '../i18n/index'

/** timeline track ids (video track is display-only filmstrip) */
export type TrackId = 'video' | 'original' | 'dub' | 'sub'

const UNDO_LIMIT = 30

/** timbre-preserving dub-fit limits (see DubPanel for the rationale):
 *  NATIVE = kokoro's own duration control (pitch intact); RESIDUAL = tiny
 *  playbackRate touch-up after native speed — kept small enough to be inaudible */
const NATIVE_SPEED_CAP = 1.9
const RESIDUAL_RATE_CAP = 1.15

export interface TabDubState {
  row: ProjectRow | null
  videoFile: File | null
  videoUrl: string | null
  /** true while the persisted video blob is being restored from IndexedDB */
  videoLoading: boolean
  duration: number
  flags: Map<string, SegmentFlag>
  progress: StageProgress
  dubVoice: string
  dubbingBusy: boolean
  /** multi-level undo stack (in-memory, newest last, capped) */
  undoStack: ProjectRow[]
  undoAvailable: boolean
  /** preview <video> element, registered by PreviewPlayer; timeline/list read time from it */
  playerEl: HTMLVideoElement | null
  /** ids selected on the timeline / list (click = single, ⌘/Ctrl+click toggles) */
  selectedIds: string[]
  /** which language tab the subtitle list shows; also drives default SRT export */
  subtitleLang: 'zh' | 'en'
  /** speech language hint for ASR (Whisper auto-detect often mislabels short
   *  Chinese audio as English) — 'auto' | forced 'zh' | forced 'en';
   *  persisted in localStorage (a global preference, not per-project) */
  asrLang: 'auto' | 'zh' | 'en'
  /** dub duration strategy (global preference, localStorage):
   *  'smart' = 优先自然语速，可借字幕后的空隙，必要时轻度加速（推荐）
   *  'strict' = 配音严格与字幕同长，放不下就加速/截断 */
  dubFitMode: 'smart' | 'strict'
  /** per-track edit locks (JianYing-style: locked track blocks are read-only) */
  trackLocks: Record<TrackId, boolean> & Partial<Record<`${'sub' | 'dub'}:${number}`, boolean>>
  /** tracks deleted by the user: original = export-mute flag (reversible in place);
   *  dub/sub = real data removal (restorable via the undo stack) */
  deletedTracks: Record<TrackId, boolean>
  /** per-track visibility (eye icon): hidden original = muted preview, hidden dub =
   *  not scheduled in preview, hidden sub = not drawn; persisted + drives export defaults */
  hiddenTracks: Record<TrackId, boolean>
  /** export pipeline status for the rail-tab status dot (idle: none, running: yellow,
   *  done: green) — shared between ExportPanel and the App tab bar */
  exportStatus: 'idle' | 'running' | 'done'
  /** trim in/out marks shared between the preview toolbar and timeline overlay */
  trimIn: number | null
  trimOut: number | null

  initProject: (file: File, duration: number) => void
  /** re-attach a video file to a restored project (File objects are not persisted) */
  attachVideo: (file: File) => void
  loadFromDb: (id: string) => Promise<void>
  setSegments: (segments: Segment[], stage?: StageProgress['stage'], message?: string) => void
  updateSegment: (id: string, patch: Partial<Segment>) => void
  /** translate a set of selected segments by the same delta (multi-block move) */
  shiftSegments: (ids: string[], delta: number) => void
  deleteSegment: (id: string) => void
  /** batch delete selected blocks from the timeline (single undo step); sub block = whole segment, dub block selection uses clearDubAudio */
  deleteSegments: (ids: string[]) => void
  /** remove synthesized audio from the selected dub blocks (keeps the subtitle text; single undo step) */
  clearDubAudio: (ids: string[]) => void
  mergeWithNext: (id: string) => void
  /** split a block into two at the given (output) time — JianYing-style 分割.
   *  Text stays on the left half; synthesized audio is dropped on both (needs re-dub). */
  splitSegment: (id: string, at: number) => boolean
  /** split the VIDEO track at the given output time (adds a cut marker → two selectable clips) */
  splitVideo: (at: number) => boolean
  setStyle: (patch: Partial<SubtitleStyle>) => void
  setProgress: (p: StageProgress) => void
  setDubVoice: (v: string) => void
  setDubbingBusy: (b: boolean) => void
  /** synthesize dub audio for every segment that has an English line, using the
   *  current dubVoice (two-pass: natural speed first, native speed re-synth when
   *  cramped). Shared by the DubPanel button and the timeline's empty-dub CTA.
   *  Returns { done, cramped } or null when a run was already in progress. */
  /** dub every segment that has text in the given language (default = the selected
   *  voice's own language); two-pass synthesis, timbre-preserving fit */
  dubAllNow: (lang?: 'zh' | 'en') => Promise<{ done: number; cramped: number } | null>
  setPlayerEl: (el: HTMLVideoElement | null) => void
  /** persist video width/height ratio once (first metadata load wins) —
   *  lets the preview stage reserve its height instantly on project switch */
  setAspect: (a: number) => void
  selectSegment: (id: string | null) => void
  toggleSegment: (id: string) => void
  /** ⌘/Ctrl+A select-all, KIND-AWARE: it extends the block type the user is
   *  operating on (the block they last clicked). dub locked + sub clicked →
   *  every segment whose SUB side is unlocked gets selected — the dub lock
   *  must not block sub-block selection (and vice versa). */
  selectAllSegments: (kind: 'sub' | 'dub') => void
  /** shift+click range selection: select the given ids outright */
  selectMany: (ids: string[]) => void
  setSubtitleLang: (l: 'zh' | 'en') => void
  setAsrLang: (l: 'auto' | 'zh' | 'en') => void
  setDubFitMode: (m: 'smart' | 'strict') => void
  /** add a new empty subtitle segment (zh/en pair) at the playhead or after the last one */
  addSegment: () => void
  toggleTrackLock: (t: TrackId | `${'sub' | 'dub'}:${number}`) => void
  /** add one more lane to the sub / dub track (multi-track timeline, hard cap 3) */
  addLane: (t: 'sub' | 'dub') => void
  /** delete ONE lane of the sub/dub track: removes its blocks (sub) or dub audio (dub),
   *  shifts lower lanes up… rather: renumbers higher lanes down, decrements the lane count */
  deleteLane: (t: 'sub' | 'dub', lane: number) => void
  deleteTrack: (t: TrackId) => void
  restoreTrack: (t: TrackId) => void
  toggleTrackHidden: (t: TrackId) => void
  setExportStatus: (s: 'idle' | 'running' | 'done') => void
  setTrimMark: (which: 'in' | 'out', t: number | null) => void
  trimTo: (region: TrimRegion) => { removed: number; shifted: number; flagged: number } | null
  undoLast: () => void
  persist: () => Promise<void>
}

export const useProject = create<TabDubState>((set, get) => ({
  row: null,
  videoFile: null,
  videoUrl: null,
  videoLoading: false,
  duration: 0,
  flags: new Map(),
  progress: { stage: 'idle', message: '', progress: 0 },
  dubVoice: 'af_heart',
  dubbingBusy: false,
  undoStack: [],
  undoAvailable: false,
  playerEl: null,
  selectedIds: [],
  subtitleLang: 'zh',
  asrLang: ((): 'auto' | 'zh' | 'en' => {
    const v = localStorage.getItem('tabdub.asrLang')
    return v === 'zh' || v === 'en' ? v : 'auto'
  })(),
  dubFitMode: (localStorage.getItem('tabdub.dubFitMode') === 'strict' ? 'strict' : 'smart') as 'smart' | 'strict',
  trackLocks: { video: false, original: false, dub: false, sub: false },
  deletedTracks: { video: false, original: false, dub: false, sub: false },
  hiddenTracks: { video: false, original: false, dub: false, sub: false },
  exportStatus: 'idle',
  trimIn: null,
  trimOut: null,

  initProject: (file, duration) => {
    const row = newProject(file.name.replace(/\.[^.]+$/, ''), file.name, duration)
    row.style = { ...DEFAULT_STYLE }
    row.meta.id = row.id
    const url = URL.createObjectURL(file)
    set({ row, videoFile: file, videoUrl: url, videoLoading: false, duration, flags: new Map(), undoAvailable: false, undoStack: [], deletedTracks: { video: false, original: false, dub: false, sub: false }, hiddenTracks: { video: false, original: false, dub: false, sub: false }, trackLocks: { video: false, original: false, dub: false, sub: false }, exportStatus: 'idle' })
    void saveProject(row)
    void saveVideo(row.id, file) // persist the video itself → survives refresh
  },

  attachVideo: (file) => {
    const row = get().row
    set({ videoFile: file, videoUrl: URL.createObjectURL(file), videoLoading: false })
    if (row) void saveVideo(row.id, file) // re-attach also persists (legacy projects get upgraded)
  },

  loadFromDb: async (id) => {
    const row = get().row // noop keep types happy
    void row
    // implemented in App via db.projects.get
  },

  setSegments: (segments, stage = 'idle', message = '') => {
    const row = get().row
    if (!row) return
    const next = { ...row, segments }
    set({ row: next, flags: classifyAll(segments), progress: { stage, message, progress: get().progress.progress } })
    autosave(next)
  },

  updateSegment: (id, patch) => {
    const row = get().row
    if (!row) return
    const segments = row.segments.map((s) => (s.id === id ? { ...s, ...patch } : s))
    const next = { ...row, segments }
    set({ row: next, flags: classifyAll(segments) })
    autosave(next)
  },

  shiftSegments: (ids, delta) => {
    if (delta === 0 || ids.length === 0) return
    const row = get().row
    if (!row) return
    const idSet = new Set(ids)
    const segments = row.segments.map((s) => {
      if (!idSet.has(s.id)) return s
      // clamp: nothing goes before 0 or beyond the (output) timeline end
      const dur = s.end - s.start
      const ns = Math.max(0, Math.min(row.meta.duration - dur, s.start + delta))
      return { ...s, start: ns, end: ns + dur }
    })
    const next = { ...row, segments }
    set({ row: next, flags: classifyAll(segments) })
    autosave(next)
  },

  deleteSegment: (id) => {
    const row = get().row
    if (!row) return
    pushUndo(set, get)
    const segments = row.segments.filter((s) => s.id !== id)
    const next = { ...row, segments }
    set({
      row: next,
      flags: classifyAll(segments),
      selectedIds: get().selectedIds.filter((x) => x !== id),
    })
    autosave(next)
  },

  deleteSegments: (ids) => {
    const row = get().row
    if (!row || ids.length === 0) return
    pushUndo(set, get)
    const drop = new Set(ids)
    const segments = row.segments.filter((s) => !drop.has(s.id))
    const next = { ...row, segments }
    set({
      row: next,
      flags: classifyAll(segments),
      selectedIds: get().selectedIds.filter((x) => !drop.has(x)),
    })
    autosave(next)
  },

  clearDubAudio: (ids) => {
    const row = get().row
    if (!row || ids.length === 0) return
    pushUndo(set, get)
    const drop = new Set(ids)
    const segments = row.segments.map((s) => {
      if (!drop.has(s.id) || !s.audio) return s
      const { audio: _audio, audioEnd: _audioEnd, ...rest } = s
      return { ...rest } as Segment
    })
    const next = { ...row, segments }
    set({
      row: next,
      flags: classifyAll(segments),
    })
    autosave(next)
  },

  splitSegment: (id, at) => {
    const row = get().row
    if (!row) return false
    const idx = row.segments.findIndex((s) => s.id === id)
    if (idx < 0) return false
    const seg = row.segments[idx]
    if (at <= seg.start + 0.2 || at >= seg.end - 0.2) return false // must cut strictly inside
    pushUndo(set, get)
    const left: Segment = { ...seg, end: at, audio: undefined }
    const right: Segment = {
      ...seg,
      id: `seg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      start: at,
      zh: '',
      en: '',
      audio: undefined,
    }
    const segments = [...row.segments]
    segments.splice(idx, 1, left, right)
    const next = { ...row, segments }
    set({ row: next, flags: classifyAll(segments) })
    autosave(next)
    return true
  },

  splitVideo: (at) => {
    const row = get().row
    if (!row) return false
    const dur = get().duration || row.meta.duration
    if (at < 0.2 || at > dur - 0.2) return false // must cut strictly inside the video
    const cuts = row.videoCuts ?? []
    if (cuts.some((c) => Math.abs(c - at) < 0.2)) return false // duplicate cut point
    pushUndo(set, get)
    const next = { ...row, videoCuts: [...cuts, at].sort((a, b) => a - b) }
    set({ row: next })
    autosave(next)
    return true
  },

  mergeWithNext: (id) => {    const row = get().row
    if (!row) return
    const idx = row.segments.findIndex((s) => s.id === id)
    if (idx < 0 || idx >= row.segments.length - 1) return
    pushUndo(set, get)
    const cur = row.segments[idx]
    const nxt = row.segments[idx + 1]
    const merged: Segment = {
      ...cur,
      end: Math.max(cur.end, nxt.end),
      zh: cur.zh + nxt.zh,
      en: [cur.en, nxt.en].filter(Boolean).join(' '),
      audio: undefined, // merged text needs re-synthesis
      lowConfidence: cur.lowConfidence || nxt.lowConfidence,
      crossTrim: cur.crossTrim || nxt.crossTrim,
    }
    const segments = [...row.segments]
    segments.splice(idx, 2, merged)
    const next = { ...row, segments }
    set({
      row: next,
      flags: classifyAll(segments),
      selectedIds: get().selectedIds.filter((x) => x !== nxt.id),
    })
    autosave(next)
  },

  setStyle: (patch) => {
    const row = get().row
    if (!row) return
    const next = { ...row, style: { ...row.style, ...patch } }
    set({ row: next })
    autosave(next)
  },

  setProgress: (p) => set({ progress: p }),
  setDubVoice: (v) => set({ dubVoice: v }),
  setDubbingBusy: (b) => set({ dubbingBusy: b }),

  dubAllNow: async (langArg) => {
    if (get().dubbingBusy) return null
    const row = get().row
    if (!row) return null
    // fall back if the persisted voice no longer exists (e.g. zh voices moved to
    // the v1.1-zh engine — old zf_xiaobei-style ids are gone)
    const dubVoice = isKnownVoice(get().dubVoice) ? get().dubVoice : DEFAULT_VOICE
    // dub language: explicit choice (CTA dialog) or the selected voice's own language
    const lang = langArg ?? voiceLang(dubVoice)
    const fitMode = get().dubFitMode
    set({ dubbingBusy: true })
    const withText = row.segments.filter((s) => (lang === 'zh' ? s.zh : s.en).trim())
    let done = 0
    let cramped = 0 // segments that needed compression/truncation (surface after the run)
    const next = [...row.segments]
    // smart mode: a dub may outlive its subtitle into the following gap — room ends
    // where the NEXT dub on the same lane starts (blocks must never overlap)
    const laneRoom = (seg: Segment): number => {
      const lane = seg.lane ?? 0
      const nextStart = withText
        .filter((s) => s !== seg && (s.lane ?? 0) === lane && s.start > seg.start)
        .sort((a, b) => a.start - b.start)[0]?.start
      return Math.max(seg.end - seg.start, Math.min((nextStart ?? row.meta.duration) - seg.start, row.meta.duration - seg.start))
    }
    for (const seg of withText) {
      set({ progress: { stage: 'dub', message: `${tNow('配音')} ${done + 1}/${withText.length}`, progress: done / withText.length } })
      try {
        const room = fitMode === 'smart' ? laneRoom(seg) : seg.end - seg.start
        // pass 1: natural speed — best timbre, no change at all when it fits
        let raw = await synthesizeLine(lang === 'zh' ? seg.zh : seg.en, dubVoice, 1)
        let ab = await blobToAudioBuffer(raw)
        let dur = ab.duration
        let rate = dur / room
        if (rate > 1.02) {
          // pass 2: re-synthesize at the engine's NATIVE speed (phoneme-duration
          // scaling → 语速加快但音色/音调完全不变), instead of resampling the audio
          const native = Math.min(rate, NATIVE_SPEED_CAP)
          raw = await synthesizeLine(lang === 'zh' ? seg.zh : seg.en, dubVoice, native)
          ab = await blobToAudioBuffer(raw)
          dur = ab.duration
          rate = dur / room
          if (native > 1.3) cramped++ // very fast speech — worth mentioning
          if (rate > 1.02) {
            // residual: a tiny playbackRate touch-up (≤1.15 → imperceptible pitch
            // shift); beyond that the tail is truncated and counted for the warning
            const fit = await fitDubAudio(raw, room, RESIDUAL_RATE_CAP)
            raw = fit.blob
            dur = fit.dur
            rate = fit.rate
            if (fit.truncated) cramped++
          }
        }
        const patch: Partial<Segment> = { audio: raw, audioEnd: seg.start + dur }
        const idx = next.findIndex((s) => s.id === seg.id)
        next[idx] = { ...next[idx], ...patch }
        get().setSegments(next, 'dub', `${tNow('配音')} ${done + 1}/${withText.length}`)
      } catch (e) {
        set({ progress: { stage: 'idle', message: '', progress: 0 }, dubbingBusy: false })
        throw e
      }
      done++
    }
    set({ progress: { stage: 'idle', message: '', progress: 0 }, dubbingBusy: false })
    return { done, cramped }
  },
  setPlayerEl: (el) => set({ playerEl: el }),

  setAspect: (a) => {
    const row = get().row
    if (!row || !Number.isFinite(a) || a <= 0.2 || a > 10) return // sanity bounds
    if (row.meta.aspect) return // first metadata wins — never fight later reloads
    const next = { ...row, meta: { ...row.meta, aspect: a } }
    set({ row: next })
    autosave(next)
  },

  selectSegment: (id) => set({ selectedIds: id ? [id] : [] }),
  toggleSegment: (id) => {
    const cur = get().selectedIds
    set({ selectedIds: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] })
  },
  selectAllSegments: (kind) => {
    const segs = get().row?.segments ?? []
    const locks = get().trackLocks
    // only THIS kind's track/lane locks participate: selecting sub blocks while
    // the dub track is locked is exactly the workflow the user asked for
    const sel = segs.filter((s) => {
      const lane = s.lane ?? 0
      return kind === 'sub'
        ? !(locks.sub || locks[`sub:${lane}`])
        : !(locks.dub || locks[`dub:${lane}`])
    })
    set({ selectedIds: sel.map((s) => s.id) })
  },
  /** shift+click range selection: select the given ids outright */
  selectMany: (ids) => set({ selectedIds: ids }),
  setSubtitleLang: (l) => set({ subtitleLang: l }),
  setAsrLang: (l) => {
    localStorage.setItem('tabdub.asrLang', l)
    set({ asrLang: l })
  },

  setDubFitMode: (m) => {
    localStorage.setItem('tabdub.dubFitMode', m)
    set({ dubFitMode: m })
  },

  /** add one new subtitle segment (zh + en created together as an empty pair):
   *  at the playhead when free, otherwise appended after the last segment */
  addSegment: () => {
    const row = get().row
    if (!row) return
    pushUndo(set, get)
    const dur = 2
    const sorted = [...row.segments].sort((a, b) => a.start - b.start)
    let start = Math.max(0, get().playerEl?.currentTime ?? 0)
    const overlaps = sorted.some((s) => start < s.end - 0.05 && start + dur > s.start + 0.05)
    if (overlaps) start = sorted.length ? sorted[sorted.length - 1].end + 0.2 : 0
    start = Math.max(0, Math.min(Math.max(0, row.meta.duration - dur), start))
    const seg: Segment = {
      id: `seg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      start: Math.round(start * 10) / 10,
      end: Math.round(Math.min(row.meta.duration, start + dur) * 10) / 10,
      zh: '',
      en: '',
      lowConfidence: false,
    }
    const segments = [...row.segments, seg].sort((a, b) => a.start - b.start)
    // adding a subtitle back means the sub track is gone no more — clear a stale
    // deleted flag so the "用原声重新识别" button doesn't resurface over content
    const deletedTracks = get().deletedTracks.sub ? { ...get().deletedTracks, sub: false } : get().deletedTracks
    const next = { ...row, segments, deletedTracks }
    set({ row: next, flags: classifyAll(segments), selectedIds: [seg.id], deletedTracks })
    autosave(next)
  },
  toggleTrackLock: (t) => {
    const trackLocks = { ...get().trackLocks, [t]: !get().trackLocks[t] } as Record<string, boolean>
    set({ trackLocks: trackLocks as TabDubState['trackLocks'] })
    // persist on the row → lock icons survive a refresh (same as hidden/deleted)
    const row = get().row
    if (row) autosave({ ...row, trackLocks })
  },

  addLane: (t) => {
    const row = get().row
    if (!row) return
    const key = t === 'sub' ? 'subLanes' : 'dubLanes'
    const cur = row[key] ?? 1
    if (cur >= 3) return // hard cap: 3 lanes per track
    const next = { ...row, [key]: cur + 1 }
    set({ row: next })
    autosave(next)
  },

  deleteLane: (t, lane) => {
    const row = get().row
    if (!row) return
    const key = t === 'sub' ? 'subLanes' : 'dubLanes'
    const cur = row[key] ?? 1
    if (cur <= 1) return // last lane → use deleteTrack (whole-track semantics)
    pushUndo(set, get)
    // sub lane: remove its segments entirely; dub lane: strip the synthesized audio (text survives)
    let segments = row.segments
    if (t === 'sub') {
      segments = segments.filter((s) => (s.lane ?? 0) !== lane)
    } else {
      segments = segments.map((s) => ((s.lane ?? 0) === lane && s.audio ? { ...s, audio: undefined } : s))
    }
    // higher lanes renumber down to fill the gap (sub/dub share the per-segment lane field)
    segments = segments.map((s) => ((s.lane ?? 0) > lane ? { ...s, lane: (s.lane ?? 0) - 1 } : s))
    const next = { ...row, segments, [key]: cur - 1 }
    set({
      row: next,
      flags: classifyAll(segments),
      selectedIds: get().selectedIds.filter((id) => segments.some((s) => s.id === id)),
    })
    autosave(next)
  },

  deleteTrack: (t) => {
    if (t === 'video') return // video is the project itself — not deletable
    const row = get().row
    if (!row) return
    if (t === 'dub') {
      // real removal: clear every synthesized dub audio blob (undoable)
      pushUndo(set, get)
      const segments = row.segments.map((s) => (s.audio ? { ...s, audio: undefined } : s))
      const deletedTracks = { ...get().deletedTracks, dub: true }
      const next = { ...row, segments, deletedTracks }
      set({ row: next, flags: classifyAll(segments), deletedTracks })
      autosave(next)
      return
    }
    if (t === 'sub') {
      // real removal: drop all segments (dub audio lives on segments, goes with them; undoable)
      pushUndo(set, get)
      const deletedTracks = { ...get().deletedTracks, sub: true }
      const next = { ...row, segments: [], deletedTracks }
      set({ row: next, flags: new Map(), selectedIds: [], deletedTracks })
      autosave(next)
      return
    }
    // original: legacy path — the eye (hide) toggle replaced "delete" for 原声
    toggleHidden(set, get, t, true)
  },

  restoreTrack: (t) => {
    if (t === 'original') { toggleHidden(set, get, t, false); return }
    const row = get().row
    if (!row) return
    const deletedTracks = { ...get().deletedTracks, [t]: false }
    const next = { ...row, deletedTracks }
    set({ deletedTracks })
    autosave(next)
  },

  toggleTrackHidden: (t) => {
    if (t === 'video') return // video is the picture itself — always visible
    toggleHidden(set, get, t, !get().hiddenTracks[t])
  },

  setExportStatus: (exportStatus) => set({ exportStatus }),
  setTrimMark: (which, t) => set(which === 'in' ? { trimIn: t } : { trimOut: t }),

  trimTo: (region) => {
    const row = get().row
    if (!row) return null
    pushUndo(set, get)
    const result = applyTrim(row.segments, region, row.meta.duration)
    // real media cutting: compact the kept source intervals in sync (plan §4.3).
    // UI marks are in OUTPUT coords (post-cut timeline); cutKept needs SOURCE coords.
    const prevKept: Interval[] = row.kept?.length ? row.kept : keptFromDuration(row.meta.duration)
    const srcStart = outputToSrc(prevKept, region.start)
    const srcEnd = outputToSrc(prevKept, region.end)
    const kept = cutKept(prevKept, srcStart, srcEnd)
    // remap video cut points: drop those inside the removed region, shift the rest left
    const cuts = (row.videoCuts ?? [])
      .filter((c) => c < region.start - 0.05 || c > region.end + 0.05)
      .map((c) => (c > region.end ? c - (region.end - region.start) : c))
    const next = {
      ...row,
      segments: result.segments,
      meta: { ...row.meta, duration: result.newDuration },
      trims: [...(row.trims ?? []), { ...region }],
      kept,
      videoCuts: cuts,
    }
    set({ row: next, duration: result.newDuration, flags: classifyAll(result.segments), trimIn: null, trimOut: null })
    void saveProject(next)
    return { removed: result.removed, shifted: result.shifted, flagged: result.flagged }
  },

  undoLast: () => {
    const stack = get().undoStack
    if (stack.length === 0) return
    const prev = stack[stack.length - 1]
    set({
      row: prev,
      duration: prev.meta.duration,
      flags: classifyAll(prev.segments),
      undoStack: stack.slice(0, -1),
      undoAvailable: stack.length > 1,
      selectedIds: [],
      trimIn: null,
      trimOut: null,
      // row snapshot restores dub/sub data; restore the persisted flags with it
      // (legacy rows kept "original deleted" as the old mute flag → migrate to hidden)
      ...flagsFromSnapshot(prev),
    })
    void saveProject(prev)
  },

  persist: async () => {
    const row = get().row
    if (row) await saveProject(row)
  },
}))

/** push current row onto the undo stack before a destructive change */
function pushUndo(set: (p: Partial<TabDubState>) => void, get: () => TabDubState) {
  const row = get().row
  if (!row) return
  const stack = [...get().undoStack, row]
  if (stack.length > UNDO_LIMIT) stack.shift()
  set({ undoStack: stack, undoAvailable: true })
}

/** restore per-track flags from a row snapshot (undo / project open);
 *  legacy rows kept "original deleted" as the old mute flag → migrate to hidden */
function flagsFromSnapshot(prev: ProjectRow): {
  deletedTracks: Record<TrackId, boolean>
  hiddenTracks: Record<TrackId, boolean>
  trackLocks: TabDubState['trackLocks']
} {
  const deleted = { video: false, original: false, dub: false, sub: false, ...prev.deletedTracks }
  const hidden = { video: false, original: false, dub: false, sub: false, ...prev.hiddenTracks }
  const locks = { video: false, original: false, dub: false, sub: false, ...prev.trackLocks }
  if (prev.deletedTracks?.original) hidden.original = true
  deleted.original = false // original never uses the real-delete flag anymore
  return {
    deletedTracks: deleted,
    hiddenTracks: hidden,
    trackLocks: locks as unknown as TabDubState['trackLocks'],
  }
}

/** set one track's hidden flag, persist it on the row (survives refresh) + autosave */
function toggleHidden(
  set: (p: Partial<TabDubState>) => void,
  get: () => TabDubState,
  t: TrackId,
  hidden: boolean,
) {
  const row = get().row
  const hiddenTracks = { ...get().hiddenTracks, [t]: hidden }
  set({ hiddenTracks })
  if (row) autosave({ ...row, hiddenTracks })
}

export type { ProjectMeta }

/** effective kept source intervals (legacy rows without kept → whole source) */
export function keptOf(row: ProjectRow | null | undefined): Interval[] {
  if (!row) return []
  return row.kept?.length ? (row.kept as Interval[]) : keptFromDuration(row.meta.duration)
}
