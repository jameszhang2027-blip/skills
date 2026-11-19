/** Core data model of TabDub */

export type SegmentFlag = 'ok' | 'warn' | 'over'

/** One subtitle line — the atom of the whole app. Timestamps are seconds. */
export interface Segment {
  id: string
  start: number
  end: number
  zh: string
  en: string
  /** per-segment synthesized dub audio (wav blob), kept out of persistence when large */
  audio?: Blob
  /** low ASR confidence → needs human review */
  lowConfidence?: boolean
  /** crosses a trim cut point → needs human review */
  crossTrim?: boolean
  /** timeline lane index within its track (0 = default; sub/dub tracks support multiple lanes) */
  lane?: number
  /** actual end of the dub audio on the timeline (smart fit may let it outlive the
   *  subtitle slot into the following gap — still never overlapping the next block) */
  audioEnd?: number
}

export interface SubtitleStyle {
  fontFamily: string
  fontSizePct: number // % of video height
  primaryColor: string // hex
  outlineColor: string
  outlineWidth: number // px at 720p baseline
  shadow: boolean
  boxed: boolean
  boxColor: string
  align: 'bottom' | 'middle' | 'top'
  marginV: number // % of video height
  bilingual: boolean
  secondaryScale: number // zh line scale relative to primary
  secondaryColor: string
  /** bilingual order: true = 中文在上一行 (default), false = 英文在上 */
  zhOnTop?: boolean
  /** free vertical position — block TOP as % of video height (drag the subtitle in
   *  the preview to set). null = use align/marginV (legacy positioning) */
  posYPct?: number | null
  /** cover band that hides burned-in original subtitles (纯浏览器无法抹除烧录字幕，
   *  用色块盖住 — 预览、烧录成片、ASS 导出都生效；SRT 不带任何样式)。
   *  feather: edge softness in px at the 720p baseline (canvas blur / ASS \blur) */
  cover?: { enabled: boolean; yPct: number; hPct: number; color: string; feather?: number } | null
}

export const DEFAULT_STYLE: SubtitleStyle = {
  fontFamily: "'Source Han Sans SC', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
  fontSizePct: 5.2,
  primaryColor: '#FFFFFF',
  outlineColor: '#000000',
  outlineWidth: 2,
  shadow: true,
  boxed: false,
  boxColor: 'rgba(0,0,0,0.55)',
  align: 'bottom',
  marginV: 6,
  bilingual: false,
  secondaryScale: 0.75,
  secondaryColor: '#B3B3B3',
  zhOnTop: true,
  posYPct: null,
  cover: null,
}

export interface ProjectMeta {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  duration: number
  videoName: string
  /** width/height of the video — persisted on first metadata load so the preview
   *  stage can reserve the exact height instantly on project switch (no layout jump) */
  aspect?: number
}

/** pipeline stage reported by engines */
export interface StageProgress {
  stage: 'idle' | 'extract' | 'asr' | 'dub' | 'export'
  message: string
  progress: number // 0..1, -1 = indeterminate
}

export type ExportFormat = 'srt-en' | 'srt-bilingual' | 'srt-zh' | 'ass' | 'txt'
