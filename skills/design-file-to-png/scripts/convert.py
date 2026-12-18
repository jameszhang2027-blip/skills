#!/usr/bin/env python3
"""design-file-to-png —— 批量把设计文件转成 PNG，并做压缩 +（可选）AI 内容分类。

四个子命令：
  convert  —— 递归扫描源目录 → 按扩展名分派转换 → 压缩到 ~200KB → 生成 manifest + 报告
  classify —— 依据 AI 视觉分类结果，把 PNG 归档到输出目录下的「分类/<类别>/」子文件夹
  preview  —— 依 manifest 生成一个本地 HTML 相册页（分类浏览 + 搜索 + 点击放大）
  check    —— 环境自检：列出各格式转换器依赖/工具是否可用

源文件全程只读，绝不改动；产物一律写到独立输出目录。
"""
from __future__ import annotations

import argparse
import datetime as _dt
import json
import os
import shutil
import subprocess
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

# 上架包限两级目录：formatters/ 打为 scripts/formatters.zip。
# 本地仓库存在 formatters/ 目录时优先用目录；打包版只有 zip，走 Python 原生 zipimport。
_fmt_dir = os.path.join(_HERE, "formatters")
_fmt_zip = os.path.join(_HERE, "formatters.zip")
if not os.path.isdir(_fmt_dir) and os.path.isfile(_fmt_zip):
    sys.path.insert(0, _fmt_zip)

from formatters import (  # noqa: E402
    EXT_MAP,
    SUPPORTED_EXTENSIONS,
    dispatch,
    find_inkscape,
)

# ---------------------------------------------------------------------------
# 分类类别（key 英文稳定名 → 中文标签 / 落盘安全文件夹名）。可扩展。
# 注意：文件夹名不能含 "/" 等路径分隔符。
# ---------------------------------------------------------------------------
CATEGORIES = {
    "portrait": {"label": "人像", "folder": "人像"},
    "product": {"label": "产品", "folder": "产品"},
    "icon": {"label": "图标/Logo", "folder": "图标Logo"},
    "poster": {"label": "海报", "folder": "海报"},
    "screenshot": {"label": "界面/截图", "folder": "界面截图"},
    "typography": {"label": "文字排版", "folder": "文字排版"},
    "illustration": {"label": "插画", "folder": "插画"},
    "other": {"label": "其他", "folder": "其他"},
}
_FALLBACK_CATEGORY = "other"


def resolve_category(value: str) -> str:
    """把用户给的类别名（英文 key / 中文标签 / 文件夹名）归一成稳定 key，未知归 other。"""
    v = (value or "").strip()
    if not v:
        return _FALLBACK_CATEGORY
    for key, meta in CATEGORIES.items():
        if v in (key, meta["label"], meta["folder"]):
            return key
    return _FALLBACK_CATEGORY


def category_folder(key: str) -> str:
    return CATEGORIES[key]["folder"]


def category_label(key: str) -> str:
    return CATEGORIES[key]["label"]


# ---------------------------------------------------------------------------
# 压缩：尽力而为 ~target_kb，不缩尺寸、不转格式
# ---------------------------------------------------------------------------
def _try_pngquant(exe: str, src: str, dst: str, colors: int) -> int | None:
    cmd = [exe, "--force", "--strip", str(colors), "--output", dst, "--", src]
    try:
        r = subprocess.run(cmd, capture_output=True, timeout=120)
    except Exception:
        return None
    if r.returncode == 0 and os.path.isfile(dst) and os.path.getsize(dst) > 0:
        return os.path.getsize(dst)
    return None


def _pillow_write(src: str, dst: str, colors: int | None = None) -> int:
    from PIL import Image

    img = Image.open(src)
    try:
        if colors:
            img = img.convert("RGB").quantize(
                colors=colors,
                method=Image.Quantize.MEDIANCUT,
                dither=Image.Dither.FLOYDSTEINBERG,
            )
        img.save(dst, "PNG", optimize=True)
    finally:
        img.close()
    return os.path.getsize(dst)


def compress_png(png_path: str, target_kb: int = 200) -> dict:
    """压缩单张 PNG。返回 {size_after, method, reached_target}。"""
    target = int(target_kb) * 1024
    best_file = png_path
    best_size = os.path.getsize(png_path)
    best_label = "原样（未压缩）"

    seq = [0]
    temps: list[str] = []

    def _temp(suffix: str) -> str:
        seq[0] += 1
        p = f"{png_path}.tmp{os.getpid()}_{seq[0]}_{suffix}.png"
        temps.append(p)
        return p

    def consider(label: str, size: int | None, path: str) -> None:
        nonlocal best_file, best_size, best_label
        if size is not None and 0 < size < best_size:
            best_file, best_size, best_label = path, size, label

    # 1) pngquant 优先，逐级降色
    pq = shutil.which("pngquant")
    if pq:
        for colors in (256, 192, 128, 64, 32, 16, 8):
            tmp = _temp(f"pq{colors}")
            sz = _try_pngquant(pq, png_path, tmp, colors)
            if sz:
                consider(f"pngquant-{colors}色", sz, tmp)
                if sz <= target:
                    break

    # 2) Pillow 回退 / 补充（optimize + 量化，逐级降色到 8 色）
    try:
        t_opt = _temp("opt")
        consider("Pillow optimize", _pillow_write(png_path, t_opt), t_opt)
        for c in (256, 128, 64, 32, 16, 8):
            t_q = _temp(f"q{c}")
            sz = _pillow_write(png_path, t_q, colors=c)
            consider(f"Pillow 量化{c}色", sz, t_q)
            if sz <= target:
                break  # 达标即止，不再降色
    except Exception:
        pass

    # 3) 最佳结果落盘回原路径
    if best_file != png_path:
        os.replace(best_file, png_path)

    # 4) 清理临时文件
    for t in temps:
        if os.path.isfile(t):
            try:
                os.remove(t)
            except OSError:
                pass

    final = os.path.getsize(png_path)
    return {
        "size_after": final,
        "method": best_label,
        "reached_target": final <= target,
    }


# ---------------------------------------------------------------------------
# 扫描
# ---------------------------------------------------------------------------
def _is_subpath(child: str, parent: str) -> bool:
    child = os.path.abspath(child)
    parent = os.path.abspath(parent)
    try:
        return os.path.commonpath([child, parent]) == parent
    except ValueError:
        return False


def scan_files(src_dir: str, exts: list[str]) -> list[str]:
    """递归扫描，返回相对源目录的路径列表（去重、按路径排序）。"""
    exts_lower = {e.lower() if e.startswith(".") else "." + e.lower() for e in exts}
    found = []
    for root, dirs, files in os.walk(src_dir):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for f in files:
            ext = os.path.splitext(f)[1].lower()
            if ext in exts_lower:
                found.append(os.path.relpath(os.path.join(root, f), src_dir))
    return sorted(found)


# ---------------------------------------------------------------------------
# convert 子命令
# ---------------------------------------------------------------------------
def _format_bytes(n: int) -> str:
    if n >= 1024 * 1024:
        return f"{n / 1024 / 1024:.2f} MB"
    if n >= 1024:
        return f"{n / 1024:.1f} KB"
    return f"{n} B"


def run_convert(args: argparse.Namespace) -> int:
    src_dir = os.path.abspath(args.source)
    out_dir = os.path.abspath(args.output) if args.output else os.path.join(
        os.path.dirname(src_dir), os.path.basename(src_dir.rstrip(os.sep)) + "_png_out"
    )
    exts = [e for e in (args.ext or [])] or SUPPORTED_EXTENSIONS
    target_kb = args.target_kb
    dpi = args.dpi

    if not os.path.isdir(src_dir):
        print(f"[错误] 源目录不存在: {src_dir}", file=sys.stderr)
        return 2
    if _is_subpath(out_dir, src_dir) or out_dir == src_dir:
        print(
            "[错误] 输出目录不能与源目录相同，也不能位于源目录内（会污染源目录/重复扫描）。"
            "请指定一个独立目录。",
            file=sys.stderr,
        )
        return 2

    files = scan_files(src_dir, exts)
    print("=" * 60)
    print(f"源目录:   {src_dir}")
    print(f"输出目录: {out_dir}")
    print(f"目标格式: {', '.join(exts)}")
    print(f"待处理文件: {len(files)} 个")
    for rel in files:
        print(f"  - {rel}  ({_format_bytes(os.path.getsize(os.path.join(src_dir, rel)))})")
    print("=" * 60)

    if not files:
        print("未发现任何目标格式文件。")
        return 0

    os.makedirs(out_dir, exist_ok=True)

    manifest_path = os.path.join(out_dir, "manifest.json")

    # 读取历史 manifest：convert 改为「合并式」写入，多次运行（如按 --ext 分批）
    # 不会互相清空；同源文件覆盖更新，其余历史条目保留。
    old_items: list[dict] = []
    if os.path.isfile(manifest_path):
        try:
            with open(manifest_path, encoding="utf-8") as f:
                old = json.load(f)
            if isinstance(old, dict) and isinstance(old.get("items"), list):
                old_items = old["items"]
        except Exception:
            old_items = []

    manifest = {
        "skill": "design-file-to-png",
        "source_dir": src_dir,
        "output_dir": out_dir,
        "target_kb": target_kb,
        "dpi": dpi,
        "generated_at": _dt.datetime.now().isoformat(timespec="seconds"),
        "items": [],
    }

    n_ok = n_fail = 0
    for rel in files:
        src = os.path.join(src_dir, rel)
        ext = os.path.splitext(rel)[1]
        rel_noext = os.path.splitext(rel)[0]
        out_base = os.path.join(out_dir, rel_noext)
        os.makedirs(os.path.dirname(out_base) or out_dir, exist_ok=True)

        item = {
            "source": rel,
            "source_bytes": os.path.getsize(src),
            "outputs": [],
            "category": None,
            "status": "ok",
            "error": None,
        }
        try:
            pngs = dispatch(ext, src, out_base, dpi=dpi)
            for p in pngs:
                p_rel = os.path.relpath(p, out_dir)
                comp = compress_png(p, target_kb) if target_kb > 0 else {
                    "size_after": os.path.getsize(p),
                    "method": "未压缩",
                    "reached_target": None,
                }
                item["outputs"].append(
                    {
                        "path": p_rel,
                        "size_after": comp["size_after"],
                        "method": comp["method"],
                        "reached_target": comp["reached_target"],
                    }
                )
            n_ok += 1
            tag = "✓"
        except Exception as e:  # noqa: BLE001
            item["status"] = "failed"
            item["error"] = f"{type(e).__name__}: {e}"
            n_fail += 1
            tag = "✗"
        manifest["items"].append(item)
        print(f"  [{tag}] {rel}")

    # ---- 合并：新条目按 source 覆盖旧条目，历史条目保留；沿用旧分类结果 ----
    old_by_src = {it.get("source"): it for it in old_items if isinstance(it, dict)}
    for it in manifest["items"]:
        old_it = old_by_src.pop(it["source"], None)
        if old_it and it["status"] == "ok" and old_it.get("category"):
            it.setdefault("category", old_it["category"])
            for o in it.get("outputs", []):
                o.setdefault("category", old_it["category"])
    merged = [it for src, it in old_by_src.items() if src not in
              {i["source"] for i in manifest["items"]}] + manifest["items"]
    manifest["items"] = merged
    n_ok_all = sum(1 for i in merged if i["status"] == "ok")
    manifest["summary"] = {
        "total": len(merged),
        "ok": n_ok_all,
        "failed": len(merged) - n_ok_all,
    }
    if old_items:
        manifest["note"] = "manifest 为合并式：含历次运行条目，本轮运行覆盖了同源文件条目"

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    report_path = write_report(manifest, out_dir)

    print("\n" + "=" * 60)
    print(f"完成：本轮成功 {n_ok}，本轮失败 {n_fail}；清单累计 {len(merged)} 项")
    print(f"清单: {manifest_path}")
    print(f"报告: {report_path}")
    if n_fail:
        print("失败项（详见报告）：")
        for it in manifest["items"]:
            if it["status"] == "failed":
                print(f"  - {it['source']}: {it['error']}")
    return 0


def write_report(manifest: dict, out_dir: str) -> str:
    lines = []
    lines.append("# design-file-to-png 处理清单")
    lines.append("")
    lines.append(f"- 源目录: `{manifest['source_dir']}`")
    lines.append(f"- 输出目录: `{manifest['output_dir']}`")
    lines.append(f"- 压缩目标: {manifest['target_kb']} KB")
    lines.append(f"- 生成时间: {manifest['generated_at']}")
    s = manifest.get("summary", {})
    lines.append(f"- 汇总: 共 {s.get('total', 0)} 个，成功 {s.get('ok', 0)}，失败 {s.get('failed', 0)}")
    lines.append("")
    lines.append("| 源文件 | 输出路径 | 分类 | 转换前 | 转换后 | 压缩方式 | 达标 | 状态 |")
    lines.append("|---|---|---|---|---|---|---|---|")
    for it in manifest["items"]:
        src = it["source"]
        before = _format_bytes(it["source_bytes"])
        cat = category_label(it["category"]) if it["category"] else "—"
        if it["status"] == "failed":
            lines.append(f"| {src} | — | — | {before} | — | — | — | ✗ {it['error']} |")
            continue
        for o in it["outputs"]:
            after = _format_bytes(o["size_after"])
            reached = "是" if o["reached_target"] else ("—" if o["reached_target"] is None else "否")
            lines.append(
                f"| {src} | `{o['path']}` | {cat} | {before} | {after} | {o['method']} | {reached} | ✓ |"
            )
    lines.append("")
    report_path = os.path.join(out_dir, "report.md")
    with open(report_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    return report_path


# ---------------------------------------------------------------------------
# classify 子命令
# ---------------------------------------------------------------------------
def run_classify(args: argparse.Namespace) -> int:
    out_dir = os.path.abspath(args.output)
    manifest_path = args.manifest or os.path.join(out_dir, "manifest.json")
    mapping_raw = args.mapping  # 可为 JSON 文件路径 或 内联 JSON 字符串

    if not os.path.isdir(out_dir):
        print(f"[错误] 输出目录不存在: {out_dir}", file=sys.stderr)
        return 2
    if not os.path.isfile(manifest_path):
        print(f"[错误] manifest 不存在: {manifest_path}", file=sys.stderr)
        return 2

    mapping = _load_mapping(mapping_raw)

    with open(manifest_path, encoding="utf-8") as f:
        manifest = json.load(f)

    # 建立 输出相对路径 → item/output 索引
    idx = {}
    for it in manifest["items"]:
        for o in it["outputs"]:
            idx[o["path"]] = (it, o)

    classify_root = os.path.join(out_dir, "分类")
    stats = {}
    # 先给所有 output 默认 other
    for it in manifest["items"]:
        for o in it["outputs"]:
            o.setdefault("category", _FALLBACK_CATEGORY)

    for path, cat_val in mapping.items():
        p = path.strip().lstrip("./\\")
        if p not in idx:
            print(f"[警告] mapping 中的路径在 manifest 里不存在，跳过: {path}")
            continue
        key = resolve_category(cat_val)
        it, o = idx[p]
        o["category"] = key
        src_png = os.path.join(out_dir, p)
        dst_png = os.path.join(classify_root, category_folder(key), p)
        os.makedirs(os.path.dirname(dst_png), exist_ok=True)
        if os.path.isfile(src_png):
            shutil.copy2(src_png, dst_png)
            stats[key] = stats.get(key, 0) + 1
        else:
            print(f"[警告] 找不到待分类 PNG: {src_png}")

    # 落入「其他」的（含未在 mapping 出现的）也复制过去
    for it in manifest["items"]:
        for o in it["outputs"]:
            key = o.get("category") or _FALLBACK_CATEGORY
            p = o["path"]
            if key == _FALLBACK_CATEGORY:
                src_png = os.path.join(out_dir, p)
                dst_png = os.path.join(classify_root, category_folder(key), p)
                if os.path.isfile(src_png):
                    os.makedirs(os.path.dirname(dst_png), exist_ok=True)
                    shutil.copy2(src_png, dst_png)
                    stats[key] = stats.get(key, 0) + 1

    # 回写 manifest
    for it in manifest["items"]:
        cats = [o.get("category") for o in it["outputs"] if o.get("category")]
        it["category"] = cats[0] if cats else _FALLBACK_CATEGORY
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    # 分类报告
    report_path = os.path.join(out_dir, "classification-report.md")
    lines = ["# 分类结果", ""]
    lines.append(f"- 分类根目录: `{classify_root}`")
    lines.append("")
    lines.append("| 类别 | 数量 |")
    lines.append("|---|---|")
    for key, meta in CATEGORIES.items():
        lines.append(f"| {meta['label']} | {stats.get(key, 0)} |")
    lines.append("")
    with open(report_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    print("分类完成，统计：")
    for key, meta in CATEGORIES.items():
        print(f"  {meta['label']}: {stats.get(key, 0)}")
    print(f"分类目录: {classify_root}")
    print(f"报告: {report_path}")
    return 0


def _load_mapping(mapping_raw: str) -> dict:
    if not mapping_raw:
        return {}
    s = mapping_raw.strip()
    # 先当 JSON 文件路径，失败再当内联 JSON
    if os.path.isfile(s):
        with open(s, encoding="utf-8") as f:
            return json.load(f)
    try:
        data = json.loads(s)
        if isinstance(data, dict):
            return data
    except json.JSONDecodeError:
        pass
    print(f"[错误] 无法解析 mapping: {mapping_raw}", file=sys.stderr)
    return {}


# ---------------------------------------------------------------------------
# preview 子命令：生成本地 HTML 相册（分类浏览 + 点击放大）
# ---------------------------------------------------------------------------
def _resolve_image_path(out_dir: str, path: str, category_key: str) -> str | None:
    """图库要引用的相对路径：优先「分类/<类别>/…」下的已分类副本，否则镜像源结构。"""
    folder = category_folder(category_key)
    for cand in (os.path.join("分类", folder, path), path):
        if os.path.isfile(os.path.join(out_dir, cand)):
            return cand
    return None


def build_gallery_items(manifest: dict, out_dir: str) -> list[dict]:
    """从 manifest 提取可展示的图片条目（仅成功项，按分类归组所需字段）。

    category 兼容英文 key / 中文标签 / 文件夹名，统一经 resolve_category 归一。
    """
    items: list[dict] = []
    for it in manifest.get("items", []):
        if it.get("status") != "ok":
            continue
        source = it.get("source", "")
        before = it.get("source_bytes", 0)
        for o in it.get("outputs", []):
            path = o.get("path", "")
            if not path:
                continue
            key = resolve_category(o.get("category") or it.get("category") or _FALLBACK_CATEGORY)
            img = _resolve_image_path(out_dir, path, key)
            if img is None:
                continue
            items.append(
                {
                    "cat": key,
                    "label": category_label(key),
                    "src": img,
                    "name": os.path.basename(path),
                    "source": source,
                    "before": before,
                    "after": o.get("size_after", 0),
                    "method": o.get("method", ""),
                    "reached": o.get("reached_target"),
                    "preview": "_preview" in os.path.basename(path),
                }
            )
    return items


def run_preview(args: argparse.Namespace) -> int:
    out_dir = os.path.abspath(args.output)
    manifest_path = args.manifest or os.path.join(out_dir, "manifest.json")
    if not os.path.isfile(manifest_path):
        print(f"[错误] manifest 不存在: {manifest_path}（请先跑 convert / classify）", file=sys.stderr)
        return 2
    with open(manifest_path, encoding="utf-8") as f:
        manifest = json.load(f)

    items = build_gallery_items(manifest, out_dir)
    failed = sum(1 for it in manifest.get("items", []) if it.get("status") != "ok")

    title = args.title or "设计文件转换预览"
    generated = _dt.datetime.now().isoformat(timespec="seconds")

    data_json = json.dumps(items, ensure_ascii=False).replace("</", "<\\/")
    html = (
        _PREVIEW_TEMPLATE
        .replace("__TITLE__", title)
        .replace("__DATA__", data_json)
        .replace("__FAILED__", str(failed))
        .replace("__GENERATED__", generated)
    )

    out_html = os.path.join(out_dir, "preview.html")
    with open(out_html, "w", encoding="utf-8") as f:
        f.write(html)

    print(f"预览页已生成: {out_html}")
    print(f"图片 {len(items)} 张，失败 {failed} 项（失败详情见 report.md）")
    print("用浏览器打开该 HTML 即可分类浏览、搜索、点击放大。")
    return 0


_PREVIEW_TEMPLATE = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>__TITLE__</title>
<style>
:root{--bg:#f5f6f8;--card:#fff;--border:#e6e8ec;--text:#1f2329;--muted:#8a919c;--accent:#3b82f6;--ok:#16a34a;--warn:#d97706;}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;}
header{position:sticky;top:0;z-index:5;background:rgba(245,246,248,.92);backdrop-filter:blur(8px);border-bottom:1px solid var(--border);padding:14px 20px;}
header h1{margin:0;font-size:18px}
.sub{color:var(--muted);font-size:12px;margin-top:2px}
.toolbar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:12px}
#search{flex:1;min-width:200px;padding:8px 12px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:#fff;color:var(--text)}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chip{border:1px solid var(--border);background:#fff;color:var(--text);padding:6px 12px;border-radius:999px;cursor:pointer;font-size:13px}
.chip.active{background:var(--accent);color:#fff;border-color:var(--accent)}
#total{color:var(--muted);font-size:12px}
main{padding:18px 20px 40px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px}
.card{background:var(--card);border:1px solid var(--border);border-radius:10px;overflow:hidden;cursor:pointer;transition:transform .1s,box-shadow .1s}
.card:hover{transform:translateY(-2px);box-shadow:0 6px 18px rgba(0,0,0,.08)}
.thumb{width:100%;height:150px;background:#f0f1f3;display:flex;align-items:center;justify-content:center;overflow:hidden}
.thumb img{width:100%;height:100%;object-fit:contain}
.info{padding:8px 10px}
.nm{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.meta{color:var(--muted);font-size:12px;margin-top:2px}
.badge{display:inline-block;font-size:11px;padding:1px 7px;border-radius:4px;margin-top:6px;margin-right:4px}
.badge.ok{background:#e8f7ee;color:var(--ok)}
.badge.warn{background:#fdf3e3;color:var(--warn)}
.empty{color:var(--muted);text-align:center;padding:60px 0}
#lb{position:fixed;inset:0;background:rgba(15,18,23,.88);display:none;align-items:center;justify-content:center;z-index:50;flex-direction:column}
#lb.open{display:flex}
#lbwrap{position:relative;max-width:92vw;max-height:80vh;display:flex;flex-direction:column;align-items:center}
#lbimg{max-width:90vw;max-height:72vh;border-radius:6px;box-shadow:0 10px 40px rgba(0,0,0,.5);background:#fff}
#lbmeta{background:#fff;margin-top:12px;border-radius:8px;padding:12px 16px;min-width:280px;max-width:90vw;font-size:13px}
#lbmeta .row{display:flex;justify-content:space-between;gap:16px;padding:2px 0}
#lbmeta .k{color:var(--muted)}
#lbclose{position:absolute;top:-38px;right:0;background:none;border:none;color:#fff;font-size:30px;cursor:pointer}
#lbprev,#lbnext{position:absolute;top:50%;transform:translateY(-50%);background:rgba(255,255,255,.12);color:#fff;border:none;font-size:30px;width:44px;height:44px;border-radius:50%;cursor:pointer}
#lbprev{left:-56px}#lbnext{right:-56px}
@media(max-width:640px){#lbprev{left:6px}#lbnext{right:6px}}
.flex{display:flex;gap:8px;flex-wrap:wrap}
</style>
</head>
<body>
<header>
  <h1>__TITLE__</h1>
  <div class="sub">生成时间 __GENERATED__ · <span id="total"></span><span id="failednote" style="margin-left:8px"></span></div>
  <div class="toolbar">
    <input id="search" type="text" placeholder="搜索文件名 / 源文件…">
    <div class="chips" id="chips"></div>
  </div>
</header>
<main><div class="grid" id="grid"></div></main>
<div id="lb">
  <div id="lbwrap">
    <button id="lbclose" title="关闭 (Esc)">&times;</button>
    <button id="lbprev" title="上一张 (←)">&#8249;</button>
    <button id="lbnext" title="下一张 (→)">&#8250;</button>
    <img id="lbimg" src="" alt="">
    <div id="lbmeta"></div>
  </div>
</div>
<script>
var DATA = __DATA__;
var FAILED = __FAILED__;
var cur='全部', q='', shop=[], shopIdx=0;
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function enc(p){return p.split('/').map(encodeURIComponent).join('/');}
function fmt(n){if(n==null)return '—';if(n>=1048576)return (n/1048576).toFixed(2)+' MB';if(n>=1024)return (n/1024).toFixed(1)+' KB';return n+' B';}
var counts={}, cats=['全部'];
DATA.forEach(function(d){counts[d.label]=(counts[d.label]||0)+1; if(cats.indexOf(d.label)<0)cats.push(d.label);});
counts['全部']=DATA.length;
function renderChips(){
  var w=document.getElementById('chips'); w.innerHTML='';
  cats.forEach(function(c){
    var b=document.createElement('button');
    b.className='chip'+(c===cur?' active':''); b.textContent=c+' ('+counts[c]+')';
    b.onclick=function(){cur=c;renderChips();render();};
    w.appendChild(b);
  });
}
function filtered(){
  var ql=q.toLowerCase();
  return DATA.filter(function(d){
    var okc = cur==='全部' || d.label===cur;
    var okq = q==='' || (d.name+' '+d.source).toLowerCase().indexOf(ql)>=0;
    return okc && okq;
  });
}
function render(){
  var list=filtered(), g=document.getElementById('grid'); g.innerHTML='';
  document.getElementById('total').textContent='共 '+DATA.length+' 张，当前显示 '+list.length+' 张';
  var fn=document.getElementById('failednote');
  fn.textContent = FAILED>0 ? ('· 失败 '+FAILED+' 项（见 report.md）') : '';
  if(!list.length){g.innerHTML='<div class="empty">没有匹配的图片</div>';return;}
  list.forEach(function(d){
    var c=document.createElement('div'); c.className='card';
    c.innerHTML='<div class="thumb"><img loading="lazy" src="'+enc(d.src)+'" alt="'+esc(d.name)+'"></div>'
      +'<div class="info"><div class="nm" title="'+esc(d.name)+'">'+esc(d.name)+'</div>'
      +'<div class="meta">'+fmt(d.after)+'</div>'
      +'<div class="flex">'+(d.preview?'<span class="badge warn">低清预览</span>':'')+(d.reached===true?'<span class="badge ok">达标</span>':'')+'</div></div>';
    c.onclick=(function(d){return function(){open(list, d);};})(d);
    g.appendChild(c);
  });
  shop=list;
}
function open(list, d){ shop=list; shopIdx=list.indexOf(d); if(shopIdx<0)shopIdx=0; show(); }
function show(){
  var d=shop[shopIdx]; if(!d)return;
  document.getElementById('lbimg').src=enc(d.src);
  var reach = d.reached===true?'是':(d.reached===false?'否':'—');
  document.getElementById('lbmeta').innerHTML=
    '<div class="row"><span class="k">文件</span><span>'+esc(d.name)+'</span></div>'
    +'<div class="row"><span class="k">源文件</span><span>'+esc(d.source)+'</span></div>'
    +'<div class="row"><span class="k">分类</span><span>'+esc(d.label)+(d.preview?'（低清内嵌预览）':'')+'</span></div>'
    +'<div class="row"><span class="k">体积</span><span>'+fmt(d.before)+' → '+fmt(d.after)+'</span></div>'
    +'<div class="row"><span class="k">压缩</span><span>'+esc(d.method)+'</span></div>'
    +'<div class="row"><span class="k">200KB 达标</span><span>'+reach+'</span></div>';
  document.getElementById('lb').classList.add('open');
}
function close(){document.getElementById('lb').classList.remove('open');}
function nav(dir){shopIdx=(shopIdx+dir+shop.length)%shop.length;show();}
document.getElementById('search').addEventListener('input',function(e){q=e.target.value;render();});
document.getElementById('lbclose').onclick=close;
document.getElementById('lbprev').onclick=function(){nav(-1);};
document.getElementById('lbnext').onclick=function(){nav(1);};
document.getElementById('lb').addEventListener('click',function(e){if(e.target===this)close();});
document.addEventListener('keydown',function(e){
  if(!document.getElementById('lb').classList.contains('open'))return;
  if(e.key==='Escape')close(); else if(e.key==='ArrowLeft')nav(-1); else if(e.key==='ArrowRight')nav(1);
});
renderChips();render();
</script>
</body>
</html>
"""


# ---------------------------------------------------------------------------
# check 子命令
# ---------------------------------------------------------------------------
def run_check(_: argparse.Namespace) -> int:
    print("design-file-to-png 环境自检\n")

    def _ok(name: str, ok: bool, hint: str = ""):
        print(f"  [{'✓' if ok else '✗'}] {name}" + (f"  ({hint})" if hint else ""))

    # Python 依赖
    try:
        import psd_tools  # noqa: F401

        _ok("psd-tools", True, getattr(psd_tools, "__version__", ""))
    except Exception as e:
        _ok("psd-tools", False, f"缺少依赖: {e}")
    try:
        import PIL  # noqa: F401

        _ok("Pillow", True, PIL.__version__)
    except Exception as e:
        _ok("Pillow", False, f"缺少依赖: {e}")
    try:
        try:
            import pymupdf  # noqa: F401
        except ImportError:
            import fitz  # noqa: F401

        _ok("PyMuPDF", True)
    except Exception as e:
        _ok("PyMuPDF", False, f"缺少依赖: {e}")

    # 系统工具
    _ok("pngquant（压缩，可选）", bool(shutil.which("pngquant")), "缺失则自动降级 Pillow")
    _ok("inkscape（CDR 必需）", find_inkscape() is not None)

    # 格式可用性
    supported = {
        "PSD": "psd-tools/Pillow 可用",
        "PDF": "PyMuPDF 可用（超大页面自动降精度）",
        "AI": "新版(PDF)走 PyMuPDF / 老版走 Inkscape",
        "CDR": "X4~X7（含 zip 外壳）走 Inkscape；2020+ ZCF 不支持，请导 PDF",
        "CAD": "待支持（占位）",
    }
    print("\n格式支持：")
    for fmt, note in supported.items():
        print(f"  - {fmt}: {note}")
    return 0


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="convert.py", description="设计文件批量转 PNG + 压缩 + AI 分类")
    sub = p.add_subparsers(dest="command", required=True)

    c = sub.add_parser("convert", help="批量转换 + 压缩")
    c.add_argument("--source", required=True, help="源目录（只读）")
    c.add_argument("--output", default=None, help="输出目录（默认 源目录同级 _png_out）")
    c.add_argument("--target-kb", type=int, default=200, help="压缩目标 KB（0=不压缩，默认 200）")
    c.add_argument("--dpi", type=int, default=150, help="PDF/AI 渲染精度（默认 150）")
    c.add_argument("--ext", action="append", default=None, help="仅处理指定扩展名，如 --ext .psd --ext .pdf")
    c.set_defaults(func=run_convert)

    cl = sub.add_parser("classify", help="按 AI 分类结果归档到「分类/<类别>/」")
    cl.add_argument("--output", required=True, help="输出目录（与 convert 相同）")
    cl.add_argument("--mapping", required=True, help="分类映射：JSON 文件路径或内联 JSON 字符串")
    cl.add_argument("--manifest", default=None, help="manifest 路径（默认 output/manifest.json）")
    cl.set_defaults(func=run_classify)

    pv = sub.add_parser("preview", help="生成本地 HTML 相册预览页（分类浏览 + 点击放大）")
    pv.add_argument("--output", required=True, help="输出目录（与 convert/classify 相同）")
    pv.add_argument("--manifest", default=None, help="manifest 路径（默认 output/manifest.json）")
    pv.add_argument("--title", default=None, help="预览页标题（默认「设计文件转换预览」）")
    pv.set_defaults(func=run_preview)

    ch = sub.add_parser("check", help="环境自检")
    ch.set_defaults(func=run_check)

    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())