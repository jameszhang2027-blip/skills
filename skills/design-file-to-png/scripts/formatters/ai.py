"""AI (Adobe Illustrator) → PNG。

新版 .ai 本质是 PDF（文件头含 %PDF），直接走 PyMuPDF 渲染；
老版 .ai（EPS 风格 PostScript）走 Inkscape 兜底。
"""
from __future__ import annotations

import os

from . import pdf
from . import convert_with_inkscape


def _looks_like_pdf(src: str) -> bool:
    """判断文件是否为 PDF 兼容（新版 .ai 或普通 PDF）。"""
    try:
        with open(src, "rb") as f:
            head = f.read(8192)
    except OSError:
        return False
    # 新版 .ai 常以 %PDF 开头；部分 .ai 把 PDF 数据内嵌在前几 KB
    return head.startswith(b"%PDF") or b"%PDF-" in head[:4096]


def convert(src: str, out_base: str, **kw) -> list[str]:
    if _looks_like_pdf(src):
        return pdf.convert(src, out_base, **kw)

    # 老版 AI（EPS-ish）→ Inkscape
    out = f"{out_base}.png"
    convert_with_inkscape(src, out)
    if not os.path.isfile(out):
        raise RuntimeError("AI → Inkscape 转换未生成 PNG")
    return [out]