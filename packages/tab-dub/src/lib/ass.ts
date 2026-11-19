/** ASS subtitle generation with full styling (plan §4.4) */
import type { Segment, SubtitleStyle } from '../types'
import type { VideoDims } from './styleCanvas'

export function fmtAssTime(t: number): string {
  const cs = Math.max(0, Math.round(t * 100))
  const h = Math.floor(cs / 360000)
  const m = Math.floor((cs % 360000) / 6000)
  const s = Math.floor((cs % 6000) / 100)
  const c = cs % 100
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${h}:${p(m)}:${p(s)}.${p(c)}`
}

function assColor(color: string, alpha = 0): string {
  // #RRGGBB or rgba(r,g,b,a) → &HAABBGGRR (ASS alpha: 0=opaque, 255=transparent)
  let r = 255, g = 255, b = 255
  const hex = color.match(/^#([0-9a-f]{6})$/i)
  const rgba = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i)
  let a = alpha
  if (hex) {
    r = parseInt(hex[1].slice(0, 2), 16)
    g = parseInt(hex[1].slice(2, 4), 16)
    b = parseInt(hex[1].slice(4, 6), 16)
  } else if (rgba) {
    r = Number(rgba[1]); g = Number(rgba[2]); b = Number(rgba[3])
    if (rgba[4] != null) a = Number(rgba[4]) // rgba's own alpha wins
  }
  const p = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16).padStart(2, '0').toUpperCase()
  return `&H${p(a)}${p(b)}${p(g)}${p(r)}`
}

function alignment(style: SubtitleStyle): number {
  // numpad alignment: 2 bottom-center, 5 middle, 8 top
  return style.align === 'bottom' ? 2 : style.align === 'middle' ? 5 : 8
}

export function buildAss(
  segments: Segment[],
  style: SubtitleStyle,
  dims: VideoDims,
  /** burn directly onto video: true = use primary line only when not bilingual */
  primaryIsEn = true,
): string {
  const playResX = dims.width
  const playResY = dims.height
  const fontSize = Math.max(12, Math.round((style.fontSizePct / 100) * playResY))
  const secondSize = Math.round(fontSize * style.secondaryScale)
  const marginV = Math.round((style.marginV / 100) * playResY)
  const outline = Math.max(0, (style.outlineWidth * playResY) / 720)
  const zhOnTop = style.zhOnTop !== false
  // bilingual stacking: 中文在上 (default) → secondary sits ABOVE primary (larger
  // marginV, bottom-anchored); 英文在上 → secondary sits BELOW (smaller marginV)
  const secMargin = zhOnTop
    ? marginV + Math.round(fontSize * 1.15)
    : Math.max(0, marginV - Math.round(secondSize * 1.3))
  // free vertical position (dragged in the preview) → \pos override, block hangs
  // from its TOP edge (alignment 8) to match the canvas renderer's blockTop
  const freePos = style.posYPct != null
    ? Math.round((style.posYPct / 100) * playResY)
    : null
  const posTag = freePos != null ? `{\\pos(${Math.round(playResX / 2)},${freePos})}` : ''
  const posAlign = freePos != null ? 8 : 0
  const header = `[Script Info]
Title: TabDub
ScriptType: v4.00+
PlayResX: ${playResX}
PlayResY: ${playResY}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Primary,${style.fontFamily.split(',')[0].replace(/'/g, '')},${fontSize},${assColor(style.primaryColor)},${assColor(style.primaryColor)},${assColor(style.outlineColor)},${assColor('#000000', 0.5)},0,0,0,0,100,100,0,0,${style.boxed ? 3 : 1},${style.boxed ? Math.max(2, outline) : outline},${style.shadow ? 1 : 0},${posAlign || alignment(style)},40,40,${marginV},1
Style: Secondary,${style.fontFamily.split(',')[0].replace(/'/g, '')},${secondSize},${assColor(style.secondaryColor)},${assColor(style.secondaryColor)},${assColor(style.outlineColor)},${assColor('#000000', 0.5)},0,0,0,0,100,100,0,0,${style.boxed ? 3 : 1},${style.boxed ? Math.max(2, outline) : outline},${style.shadow ? 1 : 0},${posAlign || alignment(style)},40,40,${secMargin},1
${style.cover?.enabled ? `Style: Band,Arial,20,${assColor(style.cover.color)},&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1\n` : ''}[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`

  const esc = (t: string) => t.replace(/\n/g, '\\N')
  const events: string[] = []
  // cover band: a full-width rectangle drawn from \pos(0, y) — layer 0 (behind text),
  // spans the whole video (players clamp the absurd end time to the duration)
  if (style.cover?.enabled) {
    const w = playResX
    const h = Math.max(2, Math.round((style.cover.hPct / 100) * playResY))
    const y = Math.round((style.cover.yPct / 100) * playResY)
    // feather → \blur on the drawing (same 720p scaling as the canvas renderer)
    const blur = Math.round(((style.cover.feather ?? 0) * playResY) / 720)
    const blurTag = blur > 0 ? `\\blur${blur}` : ''
    events.push(`Dialogue: 0,0:00:00.00,9:59:59.99,Band,,0,0,0,,{\\pos(0,${y})${blurTag}\\p1}m 0 0 l ${w} 0 ${w} ${h} 0 ${h}{\\p}`)
  }
  for (const seg of segments) {
    const primary = primaryIsEn ? seg.en || seg.zh : seg.zh || seg.en
    const secondary = primaryIsEn ? seg.zh : seg.en
    if (style.bilingual && secondary && secondary !== primary) {
      events.push(`Dialogue: 1,${fmtAssTime(seg.start)},${fmtAssTime(seg.end)},Secondary,,0,0,0,,${posTag}${esc(secondary)}`)
    }
    events.push(`Dialogue: 2,${fmtAssTime(seg.start)},${fmtAssTime(seg.end)},Primary,,0,0,0,,${posTag}${esc(primary)}`)
  }
  return header + events.join('\n') + '\n'
}
