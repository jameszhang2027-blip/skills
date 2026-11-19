"""PDF → PNG：PyMuPDF 逐页渲染（跨平台）。

多页 PDF 逐页输出 <out_base>_p1.png、_p2.png …；单页直接 <out_base>.png。
"""
from __future__ import annotations

try:  # pymupdf >= 1.24 推荐 import pymupdf；旧版用 fitz
    import pymupdf as _mu
except ImportError:  # pragma: no cover
    import fitz as _mu

# 单页渲染像素上限（约 40MP，RGBA 下 ~160MB 缓冲），超出自动降 zoom，
# 避免灯箱/广告等超大页面（如 21259×12755pt）按默认 150 DPI 直接爆内存。
MAX_PAGE_PIXELS = 40_000_000


def convert(src: str, out_base: str, dpi: int = 150, **kw) -> list[str]:
    """逐页渲染 PDF 为 PNG，返回生成路径列表。超大页面自动降精度。"""
    doc = _mu.open(src)
    outs: list[str] = []
    try:
        npages = doc.page_count
        for i, page in enumerate(doc, start=1):
            zoom = float(dpi) / 72.0
            est_px = (page.rect.width * zoom) * (page.rect.height * zoom)
            if est_px > MAX_PAGE_PIXELS:
                zoom *= (MAX_PAGE_PIXELS / est_px) ** 0.5
            mat = _mu.Matrix(zoom, zoom)
            pix = page.get_pixmap(matrix=mat, alpha=False)
            out = f"{out_base}_p{i}.png" if npages > 1 else f"{out_base}.png"
            pix.save(out)
            outs.append(out)
    finally:
        doc.close()
    if not outs:
        raise RuntimeError("PDF 无页面可渲染")
    return outs