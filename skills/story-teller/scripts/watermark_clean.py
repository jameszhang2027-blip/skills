#!/usr/bin/env python3
"""watermark_clean.py — 去除图片角落的平台水印（如「AI生成」角标）

原理：水印是平台固定加在角落的半透明灰字，底色是纸纹理/纯色。
用同一张图另一侧的干净同尺寸区块（水平镜像，保持纹理方向自然）
覆盖水印区域，边缘做羽化融合。

用法:
  python3 watermark_clean.py 输入.png 输出.png --corner bottom-right
  python3 watermark_clean.py 输入.png 输出.png --corner bottom-left \
      --box 860,950,1014,1014   # 可选：手动指定水印区域(x1,y1,x2,y2)
"""
import argparse
import sys
from pathlib import Path

from PIL import Image, ImageFilter


def auto_box(img, corner):
    """默认水印区域：右/左下角约 13%x8% 的范围（实测 AI生成 角标位置）。"""
    w, h = img.size
    bw, bh = int(w * 0.14), int(h * 0.08)
    if corner == "bottom-right":
        return (w - bw, h - bh, w, h)
    if corner == "bottom-left":
        return (0, h - bh, bw, h)
    sys.exit("corner 只支持 bottom-right / bottom-left（其余角落请用 --box 手动指定）")


def clean(img, box):
    x1, y1, x2, y2 = box
    w, h = x2 - x1, y2 - y1
    if w <= 0 or h <= 0:
        sys.exit("--box 区域无效")
    # 取同图另一侧同尺寸干净块（左右镜像），避免颜色/纹理突兀
    if x2 <= img.width // 2:          # 水印在左半 → 从右半取
        src = img.crop((img.width - w - 8, y1, img.width - 8, y2)).transpose(
            Image.FLIP_LEFT_RIGHT)
    else:                              # 水印在右半 → 从左半取
        src = img.crop((8, y1, 8 + w, y2)).transpose(
            Image.FLIP_LEFT_RIGHT)
    # 轻微模糊边缘做羽化，再贴回
    mask = Image.new("L", (w, h), 255)
    from PIL import ImageDraw
    feather = 6
    d = ImageDraw.Draw(mask)
    for i in range(feather):
        v = int(255 * (i + 1) / feather)
        d.rectangle([i, i, w - 1 - i, h - 1 - i], outline=v)
    src = src.filter(ImageFilter.GaussianBlur(0.6))
    img.paste(src, (x1, y1), mask)
    return img


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--corner", default="bottom-right")
    ap.add_argument("--box", default=None, help="手动指定水印区 x1,y1,x2,y2")
    args = ap.parse_args()

    img = Image.open(args.input).convert("RGB")
    box = (tuple(int(v) for v in args.box.split(",")) if args.box
           else auto_box(img, args.corner))
    clean(img, box)
    img.save(args.output, quality=95)
    print(f"OK -> {args.output}")


if __name__ == "__main__":
    main()
