"""design-file-to-png 转换器注册表与公共助手。

统一接口：
    convert(src: str, out_base: str, **kw) -> list[str]
    src      源文件绝对路径
    out_base 输出基础路径（不含扩展名，镜像源目录结构后的绝对路径）
    kw       透传参数（如 dpi）
    返回     生成的 PNG 绝对路径列表（PDF/AI 多页会返回多个）

按扩展名懒加载对应 formatter，避免某一格式依赖缺失时拖垮其他格式。
"""
from __future__ import annotations

import os
import shutil
import subprocess

# 扩展名（小写、不含点）→ formatter 模块名
EXT_MAP = {
    "psd": "psd",
    "pdf": "pdf",
    "ai": "ai",
    "cdr": "cdr",
    "cad": "cad",  # 占位，待支持
}

# 本轮实际可执行的扩展名（cad 仅占位，不参与扫描）
SUPPORTED_EXTENSIONS = [".psd", ".pdf", ".ai", ".cdr"]


def find_inkscape() -> str | None:
    """返回可用的 inkscape 可执行文件路径，找不到返回 None。"""
    exe = shutil.which("inkscape")
    if exe:
        return exe
    # 常见安装路径兜底（Windows / macOS）
    candidates = [
        r"C:\Program Files\Inkscape\bin\inkscape.exe",
        r"C:\Program Files\Inkscape\inkscape.exe",
        r"C:\Program Files (x86)\Inkscape\inkscape.exe",
        "/Applications/Inkscape.app/Contents/MacOS/inkscape",
        "/Applications/Inkscape.app/Contents/Resources/bin/inkscape",
        "/opt/homebrew/bin/inkscape",
        "/usr/local/bin/inkscape",
    ]
    for c in candidates:
        if os.path.isfile(c):
            return c
    return None


# ---------------------------------------------------------------------------
# CDR/Inkscape 增强处理
# ---------------------------------------------------------------------------
# Inkscape 导出 PNG 的默认最大边长（96 DPI 下超大页面会爆内存，须限宽）
INKSCAPE_MAX_PX = 4096


def _prepare_inkscape_input(src: str) -> tuple[str, str | None]:
    """转换前预处理输入文件。

    CDR 有两种 zip 外壳变体（文件头 PK..），Inkscape/libcdr 只认 RIFF 魔数：
      - X4~X7 zip 压缩包：zip 内含 content/riffData.cdr（RIFF 流）→ 抽出临时文件
      - CorelDRAW 2020+ ZCF 格式：zip 内是 content/data/pageN.dat → 明确报错并给出路
    其他文件原样返回。返回 (实际输入路径, 需清理的临时文件路径或 None)。
    """
    try:
        with open(src, "rb") as f:
            head = f.read(4)
    except OSError:
        return src, None
    if not head.startswith(b"PK"):
        return src, None

    import tempfile
    import zipfile

    try:
        zf = zipfile.ZipFile(src)
    except zipfile.BadZipFile:
        return src, None  # 不是合法 zip，交给 Inkscape 自己报错

    with zf:
        names = zf.namelist()
        mime = ""
        if "mimetype" in names:
            try:
                mime = zf.read("mimetype").decode("utf-8", "ignore")
            except Exception:
                pass
        inner = None
        if "content/riffData.cdr" in names:
            inner = "content/riffData.cdr"
        else:
            for n in names:
                if n.lower().endswith(".cdr"):
                    inner = n
                    break
        if inner is None or "zcf" in mime.lower():
            raise RuntimeError(
                "CDR 为 CorelDRAW 2020+ 的新版 ZCF 格式（zip 容器内无 RIFF 数据流），"
                "Inkscape/libcdr 不支持。请在 CorelDRAW 中「另存为」X7 或更早版本，"
                "或直接导出 PDF 后重试。"
            )
        fd, tmp = tempfile.mkstemp(suffix=".cdr")
        with os.fdopen(fd, "wb") as out:
            out.write(zf.read(inner))
    return tmp, tmp


def _query_inkscape_size(exe: str, input_path: str) -> tuple[float, float] | None:
    """查询文档尺寸（px，96dpi 用户单位），失败返回 None。"""
    import subprocess as _sp

    def _one(flag: str) -> float | None:
        try:
            r = _sp.run([exe, flag, input_path], capture_output=True, text=True, timeout=180)
        except Exception:
            return None
        s = (r.stdout or "").strip().splitlines()
        if not s:
            return None
        try:
            return float(s[-1])
        except ValueError:
            return None

    w, h = _one("--query-width"), _one("--query-height")
    if w and h and w > 0 and h > 0:
        return w, h
    return None


def _looks_blank(png_path: str) -> bool:
    """检测 PNG 是否为空白（整图单一颜色，如白页/黑页）。异常时按非空白处理。"""
    try:
        from PIL import Image

        img = Image.open(png_path)
        try:
            rgba = img.convert("RGBA")
            bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
            bg.alpha_composite(rgba)
            extrema = bg.convert("RGB").getextrema()
            return all(lo == hi for lo, hi in extrema)
        finally:
            img.close()
    except Exception:
        return False


def convert_with_inkscape(src: str, out_png: str, max_px: int = INKSCAPE_MAX_PX) -> None:
    """用 Inkscape 把矢量/专有格式转成 PNG（兼容新旧版本 CLI）。

    增强：
      1. CDR zip 外壳自动解包（X4~X7）；ZCF 新版给出明确报错。
      2. 导出前查询页面尺寸，超过 max_px 自动限宽，避免超大页面爆内存。
      3. 页面区域导出后若整图空白（设计常摆在页面外），自动改按内容区域
         （--export-area-drawing）重导。
    """
    exe = find_inkscape()
    if exe is None:
        raise RuntimeError(
            "未找到 Inkscape（CDR 转换、老版 AI 兜底必需）。请安装并确保 inkscape 在 PATH 中，"
            "详见 SKILL.md「环境准备」。"
        )
    input_path, tmp_in = _prepare_inkscape_input(src)
    try:
        # 尺寸上限：查询页面尺寸，超限则按比例限宽导出
        extra: list[str] = []
        size = _query_inkscape_size(exe, input_path)
        if size:
            w, h = size
            scale = max_px / max(w, h)
            if scale < 1:
                extra = ["--export-width", str(int(w * scale)),
                         "--export-height", str(int(h * scale))]

        base = [exe, "--export-type=png", "--export-filename", out_png]
        ok = False
        try:
            # 1) 按页面区域导出（Inkscape >= 1.0 默认即页面区域）
            subprocess.run(base + extra + [input_path], check=True,
                           capture_output=True, text=True, timeout=600)
            ok = os.path.isfile(out_png)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            ok = False
        # 旧版 CLI 兜底（Inkscape < 1.0）
        if not ok:
            try:
                subprocess.run([exe, "--export-png", out_png] + extra + [input_path],
                               check=True, capture_output=True, text=True, timeout=600)
                ok = os.path.isfile(out_png)
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
                ok = False
        # 2) 空白检测 → 按内容区域重导（CorelDRAW 设计常摆在页面区域外）
        if ok and _looks_blank(out_png):
            try:
                subprocess.run(
                    base + extra + ["--export-area-drawing", "--export-background=white",
                                    input_path],
                    check=True, capture_output=True, text=True, timeout=600)
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
                pass  # 重导失败则保留原页面区域结果
        if not os.path.isfile(out_png):
            raise RuntimeError("Inkscape 转换未生成 PNG（格式可能不受支持，或转换超时）")
    finally:
        if tmp_in and os.path.isfile(tmp_in):
            try:
                os.remove(tmp_in)
            except OSError:
                pass


def dispatch(ext: str, src: str, out_base: str, **kw) -> list[str]:
    """按扩展名分派到对应 formatter 的 convert()。"""
    key = ext.lower().lstrip(".").strip()
    name = EXT_MAP.get(key)
    if name is None:
        raise ValueError(f"不支持的设计文件格式: {ext!r}")

    if key == "psd":
        from . import psd

        return psd.convert(src, out_base, **kw)
    if key == "pdf":
        from . import pdf

        return pdf.convert(src, out_base, **kw)
    if key == "ai":
        from . import ai

        return ai.convert(src, out_base, **kw)
    if key == "cdr":
        from . import cdr

        return cdr.convert(src, out_base, **kw)
    if key == "cad":
        from . import cad

        return cad.convert(src, out_base, **kw)

    raise ValueError(f"未实现的分派: {key!r}")