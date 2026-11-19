"""PSD → PNG：psd-tools 合成所有可见图层导出（跨平台）。"""
from __future__ import annotations


def convert(src: str, out_base: str, **kw) -> list[str]:
    """把 PSD 合成为一张 PNG。out_base 不含扩展名。返回生成 PNG 路径列表。"""
    from psd_tools import PSDImage

    psd = PSDImage.open(src)
    try:
        # 合成所有可见图层（含 alpha）
        img = psd.composite()
        if img is None:
            # 无合成信息时兜底：展平
            img = psd.topil()
        if img is None:
            raise RuntimeError("PSD 无法合成任何像素（可能为空或损坏）")
        # 规范化到 PNG 支持的模式（保留透明用 RGBA，否则转 8bit RGB/RGBA）
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGBA")
        out = out_base + ".png"
        img.save(out, "PNG")
        return [out]
    finally:
        psd.close() if hasattr(psd, "close") else None