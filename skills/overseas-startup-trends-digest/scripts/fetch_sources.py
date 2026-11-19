#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
海外产品 / 独立创业热点 —— 原始素材抓取器

用途：给「每日创业热点情报」定时任务提供当天可直接消费的原始素材。
只用标准库，无需安装任何依赖。

用法：
    python3 fetch_sources.py                 # 输出 markdown 到 stdout
    python3 fetch_sources.py --out raw.md    # 同时写入文件
    python3 fetch_sources.py --reddit-sleep 4

设计原则：
  - 单个源失败不影响其他源，失败会以 "!! 抓取失败" 形式如实写进输出，绝不编造。
  - 所有条目保留可点击链接，便于进一步深挖。
  - Reddit 有频率限制，源之间有间隔；被 429 时自动重试一次。
"""

import argparse
import html
import json
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
)

TAG_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"\s+")


# --------------------------------------------------------------------------- #
# 基础工具
# --------------------------------------------------------------------------- #

def fetch(url, timeout=30, retries=2, backoff=(8, 20, 45), must_contain=None):
    """带重试的 GET，返回文本。失败抛异常。

    must_contain: 若给定字符串，则响应体不包含它时视作失败并重试
                  （用于识别 429/验证页这类「200 但内容无效」的响应）。
    """
    last = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(
                url,
                headers={
                    "User-Agent": UA,
                    "Accept": "application/rss+xml, application/atom+xml, application/json, text/html, */*",
                    "Accept-Language": "en-US,en;q=0.9",
                    "Cache-Control": "no-cache",
                },
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                body = resp.read().decode("utf-8", "replace")
            if must_contain and must_contain not in body:
                raise RuntimeError(f"响应中没有 {must_contain!r}（疑似被限流/验证页）")
            return body
        except Exception as exc:  # noqa: BLE001
            last = exc
            if attempt < retries:
                wait = backoff[min(attempt, len(backoff) - 1)]
                time.sleep(wait)
    raise last


def strip_tags(text):
    """彻底清理：反复「去标签 + 反转义」，直到稳定。

    这一步不能只做一次 —— RSS 里的正文常常是双重转义的 HTML
    （`&lt;a href=...&gt;`），去标签发生在反转义之前会漏掉一整层标签。
    """
    text = text or ""
    prev = None
    for _ in range(5):
        if prev == text:
            break
        prev = text
        text = TAG_RE.sub(" ", html.unescape(text))
    return WS_RE.sub(" ", text).strip()


def clip(text, n=240):
    text = strip_tags(text)
    return text if len(text) <= n else text[:n].rstrip() + "…"


def unescape(text):
    return html.unescape(text or "").strip()


def parse_entries(xml):
    """极简 Atom / RSS 条目切分，避免依赖 feedparser。"""
    blocks = re.findall(r"<entry\b.*?</entry>", xml, re.S)
    if not blocks:
        blocks = re.findall(r"<item\b.*?</item>", xml, re.S)
    out = []
    for b in blocks:
        entry = {"raw": b}
        m = re.search(r"<title[^>]*>(.*?)</title>", b, re.S)
        entry["title"] = strip_tags(m.group(1)) if m else ""
        # 优先 rel=alternate 的链接
        m = re.search(r'<link[^>]*rel="alternate"[^>]*href="([^"]+)"', b)
        if not m:
            m = re.search(r'<link[^>]*href="([^"]+)"', b)
        if not m:
            m = re.search(r"<link[^>]*>\s*(?:<!\[CDATA\[)?(https?://[^\s<\]]+)", b)
        entry["link"] = unescape(m.group(1)) if m else ""
        m = re.search(r"<updated>(.*?)</updated>", b) or re.search(r"<pubDate>(.*?)</pubDate>", b) or re.search(r"<published>(.*?)</published>", b)
        entry["date"] = strip_tags(m.group(1)) if m else ""
        m = re.search(r"<content[^>]*>(.*?)</content>", b, re.S) or re.search(r"<description[^>]*>(.*?)</description>", b, re.S)
        entry["body"] = strip_tags(m.group(1)) if m else ""
        out.append(entry)
    return out


def section(title, lines, error=None):
    buf = ["", f"## {title}", ""]
    if error:
        buf.append(f"!! 抓取失败：{error}")
        buf.append("")
        return "\n".join(buf)
    if not lines:
        buf.append("(本次无有效条目)")
        buf.append("")
        return "\n".join(buf)
    buf.extend(lines)
    buf.append("")
    return "\n".join(buf)


# --------------------------------------------------------------------------- #
# 各数据源
# --------------------------------------------------------------------------- #

def src_producthunt():
    xml = fetch("https://www.producthunt.com/feed")
    entries = parse_entries(xml)[:25]
    lines = []
    for e in entries:
        body = re.sub(r"Discussion\s*\|\s*Link\s*\|?", "", e["body"]).strip(" |")
        lines.append(f"- {e['title']} | {clip(body, 150)} | {e['link']}")
    return lines


def src_hackernews():
    api = "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30"
    data = json.loads(fetch(api))
    lines = []
    for h in data.get("hits", []):
        title = h.get("title") or "(no title)"
        url = h.get("url") or f"https://news.ycombinator.com/item?id={h.get('objectID')}"
        lines.append(
            f"- {title} | {h.get('points', 0)} 分 | {h.get('num_comments', 0)} 评论 | {url}"
        )
    return lines


def src_show_hn():
    # 时间窗必须是 48h、门槛 40 分：HN 首页能进榜的 Show HN 往往已经 24-48h 老，
    # 用 24h + 60 分会长期返回空集（2026-10-02 实测：24h/60 分 → 0 条；48h/40 分 → 3 条）。
    since = int((datetime.now(timezone.utc) - timedelta(hours=48)).timestamp())
    api = (
        "https://hn.algolia.com/api/v1/search?tags=show_hn"
        f"&numericFilters=points%3E40,created_at_i%3E{since}"
        "&hitsPerPage=25"
    )
    data = json.loads(fetch(api))
    lines = []
    for h in data.get("hits", []):
        title = h.get("title") or "(no title)"
        url = h.get("url") or f"https://news.ycombinator.com/item?id={h.get('objectID')}"
        lines.append(
            f"- {title} | {h.get('points', 0)} 分 | {h.get('num_comments', 0)} 评论 | {url}"
        )
    return lines


def src_reddit(sub, window="day", sleep_before=0, limit=20):
    if sleep_before:
        time.sleep(sleep_before)
    url = f"https://www.reddit.com/r/{sub}/top/.rss?t={window}&limit=50"
    xml = fetch(url, retries=3, backoff=(15, 30, 60), must_contain="<entry")
    lines = []
    for e in parse_entries(xml)[:limit]:
        body = re.sub(r"submitted by\s*/u/\S+", "", e["body"])
        body = re.sub(r"\[(?:link|comments)\]", "", body).strip(" |")
        lines.append(f"- {e['title']} | {clip(body, 180)} | {e['link']}")
    return lines


def src_google_trends(geo="US"):
    url = f"https://trends.google.com/trending/rss?geo={geo}"
    xml = fetch(url)
    lines = []
    for b in re.findall(r"<item\b.*?</item>", xml, re.S):
        m = re.search(r"<title[^>]*>(.*?)</title>", b, re.S)
        title = strip_tags(m.group(1)) if m else ""
        m = re.search(r"<ht:approx_traffic>(.*?)</ht:approx_traffic>", b)
        traffic = strip_tags(m.group(1)) if m else ""
        news = re.findall(r"<ht:news_item_title>(.*?)</ht:news_item_title>", b, re.S)
        news = [strip_tags(n) for n in news[:2]]
        line = f"- {title}"
        if traffic:
            line += f" | 搜索量 {traffic}"
        if news:
            line += f" | 相关报道：{' / '.join(news)}"
        lines.append(line)
    return lines


def src_indiehackers():
    page = fetch("https://www.indiehackers.com/")
    lines, seen, seen_titles = [], set(), set()
    for href, inner in re.findall(r'<a[^>]+href="(/post/[^"]+)"[^>]*>(.*?)</a>', page, re.S):
        text = strip_tags(inner)
        if not text or len(text) < 18 or text in seen_titles:
            continue
        seen_titles.add(text)
        url = "https://www.indiehackers.com" + href
        if url in seen:
            continue
        seen.add(url)
        lines.append(f"- {text} | {url}")
    return lines[:20]


def src_betalist():
    xml = fetch("https://feeds.feedburner.com/BetaList")
    lines = []
    for e in parse_entries(xml)[:25]:
        lines.append(f"- {e['title']} | {clip(e['body'], 180)} | {e['link']}")
    return lines


def src_techcrunch():
    xml = fetch("https://techcrunch.com/feed/")
    lines = []
    for e in parse_entries(xml)[:20]:
        lines.append(f"- {e['title']} | {e['date']} | {clip(e['body'], 180)} | {e['link']}")
    return lines


# --------------------------------------------------------------------------- #
# 主流程
# --------------------------------------------------------------------------- #

SOURCES = [
    ("Product Hunt - 最新发布（RSS）", lambda a: src_producthunt()),
    ("Hacker News - 首页热榜", lambda a: src_hackernews()),
    ("Hacker News - Show HN（48h 内 40 分以上）", lambda a: src_show_hn()),
    ("Reddit r/SideProject - 24h Top", lambda a: src_reddit("SideProject", sleep_before=a.reddit_sleep)),
    ("Reddit r/startups - 24h Top", lambda a: src_reddit("startups", sleep_before=a.reddit_sleep)),
    ("Reddit r/Entrepreneur - 24h Top", lambda a: src_reddit("Entrepreneur", sleep_before=a.reddit_sleep)),
    ("Google Trends 美国 - 每日热搜", lambda a: src_google_trends()),
    ("Indie Hackers - 首页精选", lambda a: src_indiehackers()),
    ("BetaList - 最新上线产品", lambda a: src_betalist()),
    ("TechCrunch - 最新", lambda a: src_techcrunch()),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=None, help="同时写入的文件路径")
    ap.add_argument("--reddit-sleep", type=float, default=8.0, help="Reddit 请求间隔秒数")
    args = ap.parse_args()

    now = datetime.now(timezone.utc)
    header = [
        "# 海外创业热点原始素材",
        "",
        f"- 抓取时间（UTC）：{now.strftime('%Y-%m-%d %H:%M')}",
        f"- 抓取时间（北京）：{(now + timedelta(hours=8)).strftime('%Y-%m-%d %H:%M')}",
        "- 说明：以下为未经加工的一手素材，由 fetch_sources.py 抓取；"
        "标注“抓取失败”的源当次不可用，汇总时请如实说明缺失。",
    ]

    body, ok, failed = [], [], []
    for title, fn in SOURCES:
        try:
            lines = fn(args)
            body.append(section(title, lines))
            ok.append((title, len(lines)))
        except Exception as exc:  # noqa: BLE001
            body.append(section(title, [], error=f"{type(exc).__name__}: {exc}"))
            failed.append(title)

    overview = ["", "## 抓取概况", ""]
    overview += [f"- OK   {t}（{n} 条）" for t, n in ok]
    overview += [f"- FAIL {t}" for t in failed]

    text = "\n".join(header + overview + body)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            fh.write(text)
        print(f"wrote {args.out}", file=sys.stderr)
    else:
        print(text)

    if failed:
        print(f"\n[fetch_sources] 失败源：{failed}", file=sys.stderr)


if __name__ == "__main__":
    main()
