/** Shared canvas subtitle renderer — WYSIWYG: preview overlay AND WebCodecs burn-in use the same draw call. */
import type { Segment, SubtitleStyle } from '../types'

export interface VideoDims {
  width: number
  height: number
}

function hexToRgba(hex: string, alpha: number): string {
  const m = hex.match(/^#([0-9a-f]{6})$/i)
  if (!m) return hex
  const r = parseInt(m[1].slice(0, 2), 16)
  const g = parseInt(m[1].slice(2, 4), 16)
  const b = parseInt(m[1].slice(4, 6), 16)
  return `rgba(${r},${g},${b},${alpha})`
}

export function layoutLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const chars = Array.from(text)
  const lines: string[] = []
  let cur = ''
  for (const ch of chars) {
    const test = cur + ch
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur)
      cur = ch
    } else {
      cur = test
    }
  }
  if (cur) lines.push(cur)
  return lines.slice(0, 3) // ≤3 lines, subtitle norm
}

/**
 * Draw the burned-in-subtitle cover band (if enabled) — call BEFORE drawSubtitle so
 * the new subtitle renders on top of the band. Preview and burn-in share this.
 */
export function drawCoverBand(
  ctx: CanvasRenderingContext2D,
  style: SubtitleStyle,
  dims: VideoDims,
): void {
  const c = style.cover
  if (!c?.enabled) return
  ctx.save()
  // feather > 0 → soft edges (blur scaled from the 720p baseline, same as outline)
  const blur = ((c.feather ?? 0) * dims.height) / 720
  if (blur > 0) ctx.filter = `blur(${blur}px)`
  ctx.fillStyle = c.color
  ctx.fillRect(0, (c.yPct / 100) * dims.height, dims.width, (c.hPct / 100) * dims.height)
  ctx.restore()
}

/** anchor Y (% of height) of the subtitle block — shared by the canvas renderer and
 *  the preview drag handle so the handle always sits on the subtitle */
export function subtitleAnchorPct(style: SubtitleStyle): number {
  if (style.posYPct != null) return style.posYPct
  return style.align === 'top' ? style.marginV : style.align === 'middle' ? 50 - style.marginV / 2 : 100 - style.marginV
}

/**
 * Draw one segment's subtitle centered on the canvas.
 * Same function powers the preview overlay and the WebCodecs burn-in,
 * guaranteeing WYSIWYG (plan §4.4).
 */
export function drawSubtitle(
  ctx: CanvasRenderingContext2D,
  seg: Segment,
  style: SubtitleStyle,
  dims: VideoDims,
): void {
  const zhOnTop = style.zhOnTop !== false
  const primary = zhOnTop ? seg.en || seg.zh : seg.zh || seg.en
  const secondary = style.bilingual ? (zhOnTop ? seg.zh : seg.en) : ''
  if (!primary.trim() && !secondary.trim()) return

  const fontSize = Math.max(12, (style.fontSizePct / 100) * dims.height)
  const secondSize = fontSize * style.secondaryScale
  const marginV = (style.marginV / 100) * dims.height
  const outline = (style.outlineWidth * dims.height) / 720

  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'

  // measure
  ctx.font = `600 ${fontSize}px ${style.fontFamily}`
  const maxW = dims.width * 0.86
  const primaryLines = layoutLines(ctx, primary, maxW)
  let secondaryLines: string[] = []
  if (secondary) {
    ctx.font = `500 ${secondSize}px ${style.fontFamily}`
    secondaryLines = layoutLines(ctx, secondary, maxW)
  }

  const lineH = fontSize * 1.25
  const secondH = secondaryLines.length ? secondSize * 1.3 + fontSize * 0.25 : 0
  const blockH = primaryLines.length * lineH + secondH

  let blockTop: number
  if (style.posYPct != null) blockTop = (style.posYPct / 100) * dims.height
  else if (style.align === 'top') blockTop = marginV
  else if (style.align === 'middle') blockTop = (dims.height - blockH) / 2
  else blockTop = dims.height - marginV - blockH

  const cx = dims.width / 2

  const strokeFill = (text: string, x: number, y: number, size: number, color: string) => {
    ctx.font = `600 ${size}px ${style.fontFamily}`
    ctx.lineJoin = 'round'
    if (style.boxed) {
      const w = ctx.measureText(text).width
      ctx.fillStyle = style.boxColor
      const padX = size * 0.35
      const padY = size * 0.22
      ctx.fillRect(x - w / 2 - padX, y - size - padY + size * 0.18, w + padX * 2, size + padY * 2)
    }
    if (outline > 0 && !style.boxed) {
      ctx.strokeStyle = style.outlineColor
      ctx.lineWidth = outline
      ctx.strokeText(text, x, y)
    }
    if (style.shadow && !style.boxed) {
      ctx.shadowColor = 'rgba(0,0,0,0.6)'
      ctx.shadowBlur = size * 0.12
      ctx.shadowOffsetY = size * 0.05
    } else {
      ctx.shadowColor = 'transparent'
      ctx.shadowBlur = 0
      ctx.shadowOffsetY = 0
    }
    ctx.fillStyle = color
    ctx.fillText(text, x, y)
    ctx.shadowColor = 'transparent'
  }

  // zhOnTop (default) → zh above primary, en below — matches the ASS layout
  let y = blockTop
  const drawLines = (lines: string[], size: number, color: string, gap: number) => {
    for (const line of lines) {
      y += size * 1.05
      strokeFill(line, cx, y, size, color)
      y += gap
    }
  }
  const drawSecondary = () => {
    ctx.font = `500 ${secondSize}px ${style.fontFamily}`
    drawLines(secondaryLines, secondSize, style.secondaryColor, secondSize * 0.25)
    y += fontSize * 0.25
  }
  const drawPrimary = () => {
    ctx.font = `600 ${fontSize}px ${style.fontFamily}`
    drawLines(primaryLines, fontSize, style.primaryColor, fontSize * 0.2)
  }
  if (secondaryLines.length && zhOnTop) {
    drawSecondary()
    drawPrimary()
  } else if (secondaryLines.length) {
    drawPrimary()
    y += fontSize * 0.25
    drawSecondary()
  } else {
    drawPrimary()
  }
  ctx.restore()
}

/** which segment (if any) is active at time t */
export function activeSegmentAt(segments: Segment[], t: number): Segment | null {
  // binary search
  let lo = 0
  let hi = segments.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const s = segments[mid]
    if (t < s.start) hi = mid - 1
    else if (t > s.end) lo = mid + 1
    else return s
  }
  return null
}
