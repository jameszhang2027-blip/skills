"""CDR (CorelDRAW) → PNG：Inkscape 命令行（libcdr 导入）导出 PNG。

CDR 为专有格式，Inkscape 经 libcdr 解析，保真度会打折（渐变/特效/字体/复杂曲线
可能走样或丢失），详见 SKILL.md。这是目前唯一的低成本跨平台可行路径。

CorelDRAW 2020+ 的 ZCF 新格式 libcdr 无法解析；此时兜底提取文件内嵌的
页面预览图（CorelDRAW 保存时写入的低清 PNG/BMP），保证至少有图可交。
"""
from __future__ import annotations

import os
import re

from . import convert_with_inkscape

# 内嵌预览的候选路径（按优先级）
_PAGE_PREVIEW_RE = re.compile(r"previews/page\d+\.png$", re.IGNORECASE)
_THUMB_CANDIDATES = (
    "previews/thumbnail.png",
    "metadata/thumbnails/page1.bmp",
    "metadata/thumbnails/thumbnail.bmp",
)


def _extract_cdr_previews(src: str, out_base: str) -> list[str]:
    """从 CDR zip 容器提取内嵌预览图。多页文件逐页提取；失败返回空列表。"""
    import zipfile

    try:
        zf = zipfile.ZipFile(src)
    except zipfile.BadZipFile:
        return []

    outs: list[str] = []
    with zf:
        names = zf.namelist()
        pages = sorted(
            (n for n in names if _PAGE_PREVIEW_RE.search(n)),
            key=lambda n: int(re.search(r"\d+", n).group()),
        )
        if pages:
            for i, n in enumerate(pages, 1):
                suffix = f"_preview_p{i}.png" if len(pages) > 1 else "_preview.png"
                out = f"{out_base}{suffix}"
                try:
                    with open(out, "wb") as f:
                        f.write(zf.read(n))
                    outs.append(out)
                except OSError:
                    continue
            return outs

        # 无分页预览则退回整体缩略图
        for cand in _THUMB_CANDIDATES:
            if cand not in names:
                continue
            out = f"{out_base}_preview.png"
            try:
                if cand.lower().endswith(".bmp"):
                    import io

                    from PIL import Image

                    img = Image.open(io.BytesIO(zf.read(cand)))
                    img.save(out, "PNG")
                    img.close()
                else:
                    with open(out, "wb") as f:
                        f.write(zf.read(cand))
                outs.append(out)
            except Exception:
                continue
            break
    return outs


def convert(src: str, out_base: str, **kw) -> list[str]:
    out = f"{out_base}.png"
    try:
        convert_with_inkscape(src, out)
    except RuntimeError:
        # 矢量转换失败（ZCF 新版格式等）→ 兜底提取内嵌预览
        previews = _extract_cdr_previews(src, out_base)
        if not previews:
            raise
        print(
            f"[警告] CDR 为 CorelDRAW 2020+ 新版格式，矢量转换不支持；"
            f"已提取内嵌预览图 {len(previews)} 张（低清，仅供预览/归档参考，非完整还原）"
        )
        return previews
    if not os.path.isfile(out):
        raise RuntimeError("CDR → Inkscape 转换失败，未生成 PNG")
    return [out]