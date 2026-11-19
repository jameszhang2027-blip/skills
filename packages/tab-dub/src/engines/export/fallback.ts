/** ffmpeg.wasm fallback burn-in (plan §4.5 tier-2) — Safari / unsupported codecs */
import { burnInFallback } from '../ffmpeg'
import { buildAss } from '../../lib/ass'
import type { Segment, SubtitleStyle } from '../../types'
import type { Interval } from '../../lib/trim'

export interface FallbackExportOptions {
  videoFile: File
  segments: Segment[]
  style: SubtitleStyle
  dims: { width: number; height: number }
  dubWav: Blob | null
  /** kept source intervals for real cutting (plan §4.3); default = whole source */
  kept?: Interval[]
  onProgress?: (ratio: number, message: string) => void
}

export async function exportBurnInFallback(opts: FallbackExportOptions): Promise<Blob> {
  const ass = buildAss(opts.segments, opts.style, opts.dims, true)
  return burnInFallback(opts.videoFile, ass, opts.dubWav, {
    preset: 'ultrafast',
    kept: opts.kept,
    onProgress: (r) => opts.onProgress?.(r, '兜底编码中（ffmpeg）'),
  })
}
