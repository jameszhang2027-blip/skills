/** SRT generation — plain, per plan §4.5 */
import type { Segment } from '../types'

export function fmtSrtTime(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000))
  const h = Math.floor(ms / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  const mss = ms % 1000
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${p(h)}:${p(m)}:${p(s)},${p(mss, 3)}`
}

export function buildSrt(segments: Segment[], mode: 'en' | 'zh' | 'bilingual'): string {
  const out: string[] = []
  segments.forEach((seg, i) => {
    out.push(String(i + 1))
    out.push(`${fmtSrtTime(seg.start)} --> ${fmtSrtTime(seg.end)}`)
    if (mode === 'bilingual') {
      out.push(seg.en || seg.zh)
      if (seg.zh) out.push(seg.zh)
    } else if (mode === 'zh') {
      out.push(seg.zh || seg.en)
    } else {
      out.push(seg.en || seg.zh)
    }
    out.push('')
  })
  return out.join('\n')
}

export function buildTxt(segments: Segment[], lang: 'en' | 'zh'): string {
  return segments.map((s) => (lang === 'en' ? s.en || s.zh : s.zh || s.en)).join('\n')
}
