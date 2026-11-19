/** Duration checker (plan §4.2): does the text fit its time slot? */
import type { Segment, SegmentFlag } from '../types'

export const SPOKEN_WPS = 2.5 // English words per second at natural pace
export const READING_CPS = 17 // English chars per second comfortable reading
export const MAX_SPEEDUP = 1.25 // TTS auto speedup cap

export function countWords(en: string): number {
  return en.trim().split(/\s+/).filter(Boolean).length
}

export function estimateSpokenSeconds(en: string): number {
  return countWords(en) / SPOKEN_WPS
}

export function slotSeconds(seg: Segment): number {
  return Math.max(0.2, seg.end - seg.start)
}

/** classify one segment: ok fits naturally; warn fits with ≤1.25x speedup; over needs shorter text */
export function classify(seg: Segment, opts?: { spokenOnly?: boolean }): SegmentFlag {
  const text = seg.en || seg.zh
  if (!text.trim()) return 'ok'
  const slot = slotSeconds(seg)
  const need = opts?.spokenOnly
    ? estimateSpokenSeconds(text)
    : estimateSpokenSeconds(text)
  if (need <= slot) return 'ok'
  if (need <= slot * MAX_SPEEDUP) return 'warn'
  return 'over'
}

export function classifyAll(segments: Segment[]): Map<string, SegmentFlag> {
  const map = new Map<string, SegmentFlag>()
  for (const s of segments) map.set(s.id, classify(s))
  return map
}

export function speedupNeeded(seg: Segment): number {
  const slot = slotSeconds(seg)
  const need = estimateSpokenSeconds(seg.en || seg.zh)
  if (need <= slot) return 1
  return Math.min(MAX_SPEEDUP, need / slot)
}

export function maxWordsForSlot(seg: Segment): number {
  return Math.max(3, Math.floor(slotSeconds(seg) * SPOKEN_WPS))
}
