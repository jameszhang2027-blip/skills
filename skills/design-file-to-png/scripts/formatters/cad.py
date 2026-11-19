"""CAD（DWG/DXF 等）→ PNG：占位（待支持）。

CAD 因格式专有、精确矢量/标注/布局渲染复杂，本轮不做，仅在 formatters 中预留占位。
后续若需支持，可考虑 ODA File Converter / Teigha，或 LibreCAD、ezdxf（仅 DXF 部分）。
"""
from __future__ import annotations


def convert(src: str, out_base: str, **kw) -> list[str]:
    raise NotImplementedError("CAD 转换暂未支持（本轮仅预留占位，待支持）")