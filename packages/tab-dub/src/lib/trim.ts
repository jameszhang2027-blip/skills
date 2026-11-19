/** Trim cascade logic (plan §4.3) — pure functions, unit-testable */
import type { Segment } from '../types'

export interface TrimRegion {
  start: number
  end: number
}

export interface TrimResult {
  segments: Segment[]
  removed: number // segments fully inside the cut region
  shifted: number // segments moved forward
  flagged: number // segments crossing the cut → need human review
  newDuration: number
}

function overlapKind(seg: Segment, r: TrimRegion): 'inside' | 'cross' | 'after' | 'before' {
  if (seg.end <= r.start) return 'before'
  if (seg.start >= r.end) return 'after'
  if (seg.start >= r.start && seg.end <= r.end) return 'inside'
  return 'cross'
}

/**
 * Remove [start,end] from the timeline. Segments fully inside are dropped;
 * segments after shift left by (end-start); crossing segments are clamped and flagged.
 * For "trim head", pass start=0.
 */
export function applyTrim(segments: Segment[], region: TrimRegion, videoDuration: number): TrimResult {
  const cut = region.end - region.start
  if (cut <= 0) return { segments, removed: 0, shifted: 0, flagged: 0, newDuration: videoDuration }

  let removed = 0
  let shifted = 0
  let flagged = 0

  const next: Segment[] = []
  for (const seg of segments) {
    const kind = overlapKind(seg, region)
    if (kind === 'inside') {
      removed++
      continue
    }
    if (kind === 'before') {
      next.push(seg)
      continue
    }
    if (kind === 'after') {
      next.push({ ...seg, start: seg.start - cut, end: seg.end - cut })
      shifted++
      continue
    }
    // cross: clamp to the kept side that has more overlap, flag for review
    const leftOverlap = Math.max(0, Math.min(seg.end, region.start) - seg.start)
    const rightOverlap = Math.max(0, seg.end - Math.max(seg.start, region.end))
    if (rightOverlap >= leftOverlap) {
      const shift = region.start - seg.start // keep right part, re-anchor at region.start then shift by cut
      const s2 = { ...seg, start: seg.start + cut + shift - shift + (region.start - seg.start), end: seg.end - cut, crossTrim: true }
      // simpler: right part survives at [region.start, seg.end - cut]
      s2.start = region.start
      s2.end = seg.end - cut
      next.push(s2)
    } else {
      next.push({ ...seg, end: region.start, crossTrim: true })
    }
    flagged++
  }

  return { segments: next, removed, shifted, flagged, newDuration: videoDuration - cut }
}

/** cumulative trims → ffmpeg trim filter args (used by fallback export path) */
export function ffmpegTrimArgs(regions: TrimRegion[]): string[] {
  // head trim only fast path
  if (regions.length === 1 && regions[0].start === 0) return ['-ss', '0', '-to', String(regions[0].end)]
  return []
}

/* ------------------------------------------------------------------ */
/* 真实剪切模型（plan §4.3 落到媒体层）：kept = 源视频中保留的区间列表。  */
/* 字幕/配音时间戳在裁剪时已压实到输出坐标系；导出与预览用以下函数把      */
/* 源视频映射到输出坐标系（跳过被剪帧/音频段），保证媒体与字幕对齐。      */
/* ------------------------------------------------------------------ */

export interface Interval {
  start: number
  end: number
}

/** fresh project: keep the whole source */
export function keptFromDuration(d: number): Interval[] {
  return d > 0 ? [{ start: 0, end: d }] : []
}

/** total output duration = sum of kept intervals */
export function keptDuration(kept: Interval[]): number {
  return kept.reduce((s, i) => s + i.end - i.start, 0)
}

/** is source time t inside a kept interval? */
export function isKept(kept: Interval[], t: number): boolean {
  return kept.some((i) => t >= i.start && t < i.end)
}

/**
 * Remove output-time range [a,b] from the kept intervals.
 * Intervals fully inside vanish; straddling intervals are clamped on the cut side.
 * Pure function — returns a new array.
 */
export function cutKept(kept: Interval[], a: number, b: number): Interval[] {
  const cut = b - a
  if (cut <= 0) return kept
  const out: Interval[] = []
  let outT = 0 // output time at the start of the current interval
  for (const iv of kept) {
    const len = iv.end - iv.start
    const ivEnd = outT + len
    if (b <= outT || a >= ivEnd) {
      out.push(iv)
    } else {
      // overlaps the cut region: keep head (before a) and/or tail (after b)
      if (a > outT) out.push({ start: iv.start, end: iv.start + (a - outT) })
      if (b < ivEnd) out.push({ start: iv.end - (ivEnd - b), end: iv.end })
    }
    outT = ivEnd
  }
  return out.filter((i) => i.end - i.start > 1e-6)
}

/** source time → output time (t inside a removed region maps to the region's output start) */
export function srcToOutput(kept: Interval[], t: number): number {
  let outT = 0
  for (const iv of kept) {
    if (t < iv.start) return outT
    if (t <= iv.end) return outT + (t - iv.start)
    outT += iv.end - iv.start
  }
  return outT
}

/** output time → source time (clamped to the nearest kept moment) */
export function outputToSrc(kept: Interval[], t: number): number {
  let outT = 0
  for (const iv of kept) {
    const len = iv.end - iv.start
    if (t < outT + len) return iv.start + (t - outT)
    outT += len
  }
  const last = kept[kept.length - 1]
  return last ? last.end : 0
}
