#!/usr/bin/env python3
"""compose_grid.py — 漫画拼版：四宫格（桌面）或竖排长图（公众号/手机端）+ 金句尾帧

用法:
  # 公众号/手机端：竖排长图 + 顶部标题 + 独立金句尾帧（大字楷体横排）
  python3 compose_grid.py --panels 第1格.png 第2格.png 第3格.png 第4格.png \
      --layout vertical --output 漫画长图.png --title "标题" \
      --quote "长大，就是自己把藏起来的卷子拿出来。"

  # 桌面浏览/打印：2x2 四宫格
  python3 compose_grid.py --panels 第1格.png 第2格.png 第3格.png 第4格.png \
      --layout grid --output 漫画.png --title "标题"

  # 代码贴字模式（某格 AI 写字总翻车时）：先让 AI 留白生成该格，再把台词贴上去
  python3 compose_grid.py --panels 第1格.png 第2格.png 第3格.png 第4格.png \
      --caption "4:很多烦恼不是解决了，是你懒得再想了" \
      --caption-pos bottom --output 漫画.png

依赖: pillow  (python3 -m pip install pillow)
"""
import argparse
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

VERMILION = (178, 58, 43)   # 朱砂红点缀
INK = (30, 30, 30)


def load_font(px: int, prefer_kaiti: bool = False) -> ImageFont.FreeTypeFont:
    """优先手写/楷体系（金句用），找不到回退默认字体。"""
    kaiti = [
        "/System/Library/Fonts/Supplemental/Kaiti.ttc",
        "/System/Library/Fonts/Supplemental/STKaiti.ttf",
        "/System/Library/Fonts/Supplemental/Songti.ttc",
    ]
    regular = [
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
        "/System/Library/Fonts/Supplemental/Songti.ttc",
    ]
    for path in (kaiti if prefer_kaiti else regular):
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, px)
            except OSError:
                continue
    return ImageFont.load_default()


def paste_caption(img: Image.Image, text: str, pos: str, px_ratio: float) -> Image.Image:
    """把台词贴到画面留白区。pos: bottom(下方居中) / top(上方居中)。"""
    draw = ImageDraw.Draw(img)
    px = max(20, int(img.width * px_ratio))
    font = load_font(px)
    while px > 16 and draw.textlength(text, font=font) > img.width * 0.92:
        px -= 2
        font = load_font(px)
    tw = draw.textlength(text, font=font)
    x = (img.width - tw) / 2
    y = img.height * 0.82 if pos == "bottom" else img.height * 0.06
    for dx in (-3, 0, 3):
        for dy in (-3, 0, 3):
            draw.text((x + dx, y + dy), text, font=font, fill=(255, 255, 255))
    draw.text((x, y), text, font=font, fill=INK)
    return img


def wrap_text(draw, text, font, max_w):
    """按宽度断行（中文逐字断行即可）。"""
    lines, cur = [], ""
    for ch in text:
        if draw.textlength(cur + ch, font=font) > max_w and cur:
            lines.append(cur)
            cur = ch
        else:
            cur += ch
    if cur:
        lines.append(cur)
    return lines


def quote_frame(width: int, quote: str, bg) -> Image.Image:
    """独立金句尾帧：纸色底、楷体大字横排居中、右下角朱砂印章点缀。"""
    h = int(width * 0.52)
    frame = Image.new("RGB", (width, h), bg)
    draw = ImageDraw.Draw(frame)
    pad = int(width * 0.07)
    max_w = width - pad * 2

    px = int(width * 0.075)
    font = load_font(px, prefer_kaiti=True)
    lines = wrap_text(draw, quote, font, max_w)
    while px > 24 and len(lines) > 4:          # 最多 4 行，超了就缩字号
        px -= 4
        font = load_font(px, prefer_kaiti=True)
        lines = wrap_text(draw, quote, font, max_w)
    line_h = int(px * 1.45)
    total_h = line_h * len(lines)
    y = (h - total_h) // 2
    for line in lines:
        lw = draw.textlength(line, font=font)
        draw.text(((width - lw) / 2, y), line, font=font, fill=INK)
        y += line_h

    # 朱砂印章：右下角小方章「完」
    seal = int(width * 0.062)
    sx, sy = width - pad - seal, h - pad - seal
    draw.rounded_rectangle([sx, sy, sx + seal, sy + seal],
                           radius=seal // 6, fill=VERMILION)
    sfont = load_font(int(seal * 0.52), prefer_kaiti=True)
    cw = draw.textlength("完", font=sfont)
    draw.text((sx + (seal - cw) / 2, sy + seal * 0.2), "完",
              font=sfont, fill=(250, 247, 240))
    return frame


def compose(panels, output, title=None, gap=24, bg=(250, 247, 240),
            numbering=False, title_ratio=0.0, layout="grid", quote=None,
            captions=None):
    """captions: {0-based格序: 文案}，竖排长图模式下每格上方渲染一条代码文案带
    （横排、等宽字体、绝对整齐——AI 画面内竖排文字易断行错位，故不用）。"""
    cell_w = max(p.width for p in panels)
    cell_h = max(p.height for p in panels)
    n = len(panels)
    is_vertical = layout == "vertical"
    quote_img = quote_frame(cell_w + gap * 2, quote, bg) if quote else None
    captions = captions or {}

    # 预渲染文案带
    band_h = int((cell_w + gap * 2) * 0.10)
    band_font_px = int((cell_w + gap * 2) * 0.040)
    bands = {}
    if is_vertical and captions:
        measure = ImageDraw.Draw(Image.new("RGB", (8, 8)))
        font = load_font(band_font_px, prefer_kaiti=True)
        for idx, text in captions.items():
            band = Image.new("RGB", (cell_w + gap * 2, band_h), bg)
            bd = ImageDraw.Draw(band)
            while band_font_px > 20 and measure.textlength(text, font=font) > cell_w * 0.9:
                band_font_px -= 2
                font = load_font(band_font_px, prefer_kaiti=True)
            tw = bd.textlength(text, font=font)
            bd.text(((cell_w + gap * 2 - tw) / 2, (band_h - band_font_px) / 2 - band_font_px * 0.08),
                    text, font=font, fill=INK)
            bands[idx] = band

    if is_vertical:
        W = cell_w + gap * 2
        H = sum(p.height for p in panels) + gap * (n + 1)
        H += sum(b.height + gap // 2 for b in bands.values())
    else:
        W = cell_w * 2 + gap * 3
        H = cell_h * 2 + gap * 3
    if title_ratio > 0:
        H += int(cell_h * title_ratio)
    if quote_img is not None:
        H += quote_img.height + gap

    canvas = Image.new("RGB", (W, H), bg)
    draw = ImageDraw.Draw(canvas)

    y0 = 0
    if title_ratio > 0:
        th = int(cell_h * title_ratio)
        font = load_font(int(th * 0.5))
        tw = draw.textlength(title, font=font)
        draw.text(((W - tw) / 2, (th - font.size) / 2), title,
                  font=font, fill=INK)
        y0 = th

    if is_vertical:
        y = gap + y0
        for i, panel in enumerate(panels):
            if i in bands:
                canvas.paste(bands[i], (0, y))
                y += bands[i].height + gap // 2
            x = (W - panel.width) // 2
            canvas.paste(panel, (x, y))
            if numbering:
                nf = load_font(int(panel.width * 0.035))
                draw.text((x + 12, y + 10), str(i + 1), font=nf,
                          fill=(160, 160, 160))
            y += panel.height + gap
        if quote_img is not None:
            canvas.paste(quote_img, (0, y))
    else:
        offsets = [(gap, gap + y0), (gap * 2 + cell_w, gap + y0),
                   (gap, gap * 2 + cell_h + y0), (gap * 2 + cell_w, gap * 2 + cell_h + y0)]
        for i, (panel, (ox, oy)) in enumerate(zip(panels, offsets)):
            canvas.paste(panel, (ox, oy))
            if numbering:
                nf = load_font(int(cell_w * 0.05))
                draw.text((ox + 12, oy + 10), str(i + 1), font=nf,
                          fill=(160, 160, 160))
        if quote_img is not None:
            canvas.paste(quote_img, (0, H - quote_img.height))

    canvas.save(output, quality=95)
    print(f"OK -> {output} ({canvas.width}x{canvas.height})")


def main():
    ap = argparse.ArgumentParser(description="漫画拼版（四宫格/竖排长图）+ 贴字 + 金句尾帧")
    ap.add_argument("--panels", nargs="+", required=True, help="单格图，按顺序")
    ap.add_argument("--output", required=True)
    ap.add_argument("--layout", choices=["grid", "vertical"], default="grid",
                    help="grid=2x2四宫格(桌面)；vertical=竖排长图(公众号/手机端)")
    ap.add_argument("--title", default=None, help="标题（加标题条）")
    ap.add_argument("--title-ratio", type=float, default=0.18, help="标题条高度占比")
    ap.add_argument("--gap", type=int, default=24)
    ap.add_argument("--numbering", action="store_true", help="角落加格编号")
    ap.add_argument("--quote", default=None, help="金句尾帧文字（竖排长图末尾，大字楷体）")
    ap.add_argument("--captions", action="append", default=[],
                    help="文案带: '格序:文案'，可多次 —— 竖排长图模式下在对应格上方渲染横排文字带（代码排版，整齐不断行）")
    ap.add_argument("--caption", action="append", default=[],
                    help="贴字: '格序:台词'，可多次 —— 直接写进对应单格")
    ap.add_argument("--caption-pos", choices=["bottom", "top"], default="bottom")
    args = ap.parse_args()

    panels = [Image.open(p).convert("RGB") for p in args.panels]

    cap_map = {}
    for cap in args.captions:
        idx_s, _, text = cap.partition(":")
        idx = int(idx_s) - 1
        if not (0 <= idx < len(panels)) or not text.strip():
            sys.exit(f"--captions 格式应为 '格序:文案'，收到: {cap}")
        cap_map[idx] = text.strip()

    for cap in args.caption:
        idx_s, _, text = cap.partition(":")
        idx = int(idx_s) - 1
        if not (0 <= idx < len(panels)) or not text.strip():
            sys.exit(f"--caption 格式应为 '格序:台词'，收到: {cap}")
        panels[idx] = paste_caption(panels[idx], text.strip(), args.caption_pos, 0.07)

    compose(panels, args.output, title=args.title, gap=args.gap,
            numbering=args.numbering,
            title_ratio=args.title_ratio if args.title else 0.0,
            layout=args.layout, quote=args.quote, captions=cap_map)


if __name__ == "__main__":
    main()
