#!/usr/bin/env python3
"""
bs4_scraper.py — Reusable documentation-site scraper (BeautifulSoup based).

Fetches pages (from a sitemap, explicit URLs, or BFS link-crawl), extracts the
main content, converts it to clean AI-friendly Markdown, and writes one .md
file per page mirroring the URL path. Designed to save LLM tokens: raw pages
never enter a context window — only the resulting corpus files are read.

Dependencies: requests, beautifulsoup4, lxml
  pip install beautifulsoup4 requests lxml

Usage examples:
  # Sitemap mode (recommended for doc sites)
  python3 bs4_scraper.py --sitemap https://example.com/sitemap.xml \
      --prefix https://example.com/docs/ --output ./corpus \
      --site-name "Example Docs" --concurrency 8 --delay 0.2

  # Crawl mode (BFS over internal links)
  python3 bs4_scraper.py --crawl-start https://example.com/docs \
      --prefix https://example.com/docs/ --max-pages 500 --output ./corpus

  # Explicit URLs
  python3 bs4_scraper.py --url https://example.com/a --url https://example.com/b \
      --output ./corpus

  # Resume / refresh
  python3 bs4_scraper.py ... --state ./corpus/state.json            # resume (default)
  python3 bs4_scraper.py ... --refresh                              # re-fetch everything
"""

import argparse
import concurrent.futures as cf
import datetime
import json
import re
import subprocess
import sys
import threading
import time
import urllib.parse as up
import xml.etree.ElementTree as ET
from pathlib import Path

import requests
from bs4 import BeautifulSoup, NavigableString, Tag

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")

STRIP_TAGS = {"script", "style", "noscript", "template", "iframe", "svg",
              "form", "button", "input", "select", "textarea", "video", "audio"}
CONTENT_CANDIDATES = [
    "article", "main", "[role=main]", "[role=article]",
    ".doc-content", ".documentation", ".docs-content", ".markdown-body",
    "#content", "#main-content", "#main",
]
SKIP_CONTAINERS = ["nav", "footer", "header", "aside"]

_print_lock = threading.Lock()


def log(msg: str) -> None:
    with _print_lock:
        print(msg, flush=True)


def normalize_url(url: str) -> str:
    p = up.urlsplit(url)
    path = p.path.rstrip("/")
    # hostname is case-insensitive — lowercase it so case variants dedupe
    netloc = p.netloc
    if "@" in netloc:  # keep userinfo case, lowercase host part only
        userinfo, _, host = netloc.rpartition("@")
        netloc = f"{userinfo}@{host.lower()}"
    else:
        netloc = netloc.lower()
    # sort query params so ?b=1&a=2 and ?a=2&b=1 normalize to one URL
    query = p.query
    if query:
        query = up.urlencode(sorted(up.parse_qsl(query, keep_blank_values=True)))
    return up.urlunsplit((p.scheme, netloc, path, query, ""))


# Windows reserved device names — invalid as filenames even with an extension
_WIN_RESERVED = {"con", "prn", "aux", "nul",
                 *(f"com{i}" for i in range(1, 10)),
                 *(f"lpt{i}" for i in range(1, 10))}


def url_to_path(url: str, out_dir: Path) -> Path:
    p = up.urlsplit(url)
    rel = p.path.strip("/")
    rel = re.sub(r"[^A-Za-z0-9._/-]", "_", rel)
    # flatten path-traversal segments so output stays inside out_dir
    parts = [seg for seg in rel.split("/") if seg not in ("", ".", "..")]
    # a reserved name in any segment would be an unwritable file on Windows
    parts = [f"_{seg}" if seg.split(".")[0].lower() in _WIN_RESERVED else seg
             for seg in parts]
    rel = "/".join(parts) if parts else "index"
    candidate = out_dir / (rel + ".md")
    # collision guard (query-string URLs etc.). Reserved set closes the
    # TOCTOU gap: two threads picking the same not-yet-written path.
    with _path_lock:
        n = 1
        while (str(candidate) in _RESERVED_PATHS
               or (candidate.exists() and not candidate_matches(candidate, url))):
            candidate = out_dir / f"{rel}__{n}.md"
            n += 1
        _RESERVED_PATHS.add(str(candidate))
    return candidate


_URL_MAP = {}
_path_lock = threading.Lock()
_RESERVED_PATHS: set[str] = set()


def candidate_matches(path: Path, url: str) -> bool:
    if _URL_MAP.get(str(path)) == url:
        return True
    if not path.exists():
        return False
    # cross-process check: the in-memory map is empty on fresh runs, so
    # verify against the existing file's front-matter source_url
    try:
        m = re.search(r"^source_url: (.*)$", path.read_text(encoding="utf-8")[:2000], re.M)
        return bool(m and m.group(1).strip() == url)
    except Exception:
        return False


def load_state(path: Path) -> dict:
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"ok": {}, "failed": {}}


def save_state(path: Path, state: dict) -> None:
    tmp = path.with_suffix(".tmp")
    # encoding is mandatory: Windows defaults to a locale codec (gbk/cp1252)
    # and non-ASCII titles in state would crash or corrupt
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def fetch(session: requests.Session, url: str, retries: int = 3, timeout: int = 30):
    last_err = None
    for attempt in range(retries):
        try:
            r = session.get(url, timeout=timeout)
            if r.status_code == 429 or r.status_code >= 500:
                wait = 2 ** attempt * 2
                time.sleep(wait)
                last_err = f"HTTP {r.status_code}"
                continue
            if 400 <= r.status_code < 500:
                # other 4xx are permanent (401/403/410...) — retrying just
                # burns time; the "HTTP 404" message shape is load-bearing
                # (worker log filtering keys on it)
                return None, f"HTTP {r.status_code}"
            r.raise_for_status()
            if not r.encoding or r.encoding.lower() in ("iso-8859-1", "latin-1"):
                r.encoding = r.apparent_encoding or "utf-8"
            if "text/html" not in r.headers.get("content-type", "html"):
                return None, "not-html"
            return r.text, None
        except requests.RequestException as e:
            last_err = str(e)[:120]
            time.sleep(2 ** attempt)
    return None, last_err or "unknown"


# ---------------------------------------------------------------- HTML -> MD

def detect_lang(pre: Tag) -> str:
    cls = " ".join(pre.get("class", []) or []) + " " + " ".join(
        " ".join(c.get("class", []) or []) for c in pre.find_parents())
    m = re.search(r"language-([\w+-]+)", cls)
    if m:
        return m.group(1)
    for child in pre.find_all(True):
        c = " ".join(child.get("class", []) or [])
        m = re.search(r"language-([\w+-]+)", c)
        if m:
            return m.group(1)
    return ""


def render_inline(node) -> str:
    """Convert inline content of a tag to markdown text."""
    parts = []
    for child in node.children:
        if isinstance(child, NavigableString):
            parts.append(str(child))
        elif isinstance(child, Tag):
            name = child.name.lower()
            if name in ("strong", "b"):
                parts.append(f"**{render_inline(child).strip()}**")
            elif name in ("em", "i"):
                parts.append(f"*{render_inline(child).strip()}*")
            elif name == "code":
                parts.append(f"`{child.get_text()}`")
            elif name == "a":
                href = child.get("href") or ""
                text = render_inline(child).strip()
                if href.startswith(("javascript:", "#")):
                    parts.append(text)
                else:
                    parts.append(f"[{text}]({href})" if text else href)
            elif name == "br":
                parts.append("\n")
            elif name == "img":
                src = child.get("src") or child.get("data-src") or ""
                alt = child.get("alt", "")
                parts.append(f"![{alt}]({src})")
            elif name in STRIP_TAGS:
                continue
            else:
                parts.append(render_inline(child))
    return "".join(parts)


def pre_text(pre: Tag) -> str:
    """Extract code text; reconstruct newlines for highlighters that use
    per-line containers (e.g. div.token-line) instead of literal newlines."""
    lines = pre.find_all(class_=re.compile(r"token-line|code-line|highlight-line"))
    if lines:
        return "\n".join(l.get_text() for l in lines).rstrip("\n")
    return pre.get_text().rstrip("\n")


def render_block(node: Tag, base_url: str, indent: int = 0) -> list[str]:
    """Render a block-level element into a list of markdown lines."""
    name = node.name.lower()
    out: list[str] = []
    pad = "  " * indent

    if name in ("h1", "h2", "h3", "h4", "h5", "h6"):
        level = int(name[1])
        text = render_inline(node).strip()
        if text:
            out.append(f"\n{'#' * min(level, 6)} {text}\n")

    elif name in ("p", "dd"):
        text = render_inline(node).strip()
        if text:
            out.append(f"\n{text}\n")

    elif name == "pre":
        code = pre_text(node)
        lang = detect_lang(node)
        code = code.rstrip("\n")
        out.append(f"\n```{lang}\n{code}\n```\n")

    elif name in ("ul", "ol"):
        items = [c for c in node.find_all("li", recursive=False)]
        for i, li in enumerate(items, 1):
            marker = f"{i}." if name == "ol" else "-"
            # pull nested lists out; they are rendered recursively below
            nested = [c for c in li.find_all(["ul", "ol"], recursive=False)]
            for nst in nested:
                nst.extract()
            # render li children: merge adjacent inline content; real blocks for pre/table
            buf, blocks = [], []
            for c in li.children:
                if isinstance(c, NavigableString):
                    buf.append(str(c))
                elif isinstance(c, Tag):
                    cn = c.name.lower()
                    if cn == "pre":
                        code = pre_text(c)
                        blocks.append(f"\n```{detect_lang(c)}\n{code}\n```\n")
                    elif cn == "table":
                        blocks.extend(render_block(c, base_url, indent + 1))
                    else:
                        buf.append(render_inline(c))
            first = re.sub(r"\s+", " ", "".join(buf)).strip()
            text_parts = [first] if first else []
            first = text_parts[0] if text_parts else ""
            if first or blocks:
                first = re.sub(r"\s*\n\s*", " ", first)
                out.append(f"{pad}{marker} {first}\n")
            for t in text_parts[1:]:
                out.append(f"{pad}  {t}\n")
            for b in blocks:
                out.append(b)
            for nst in nested:
                out.extend(render_block(nst, base_url, indent + 1))

    elif name == "table":
        rows = node.find_all("tr")
        table_rows = []
        for tr in rows:
            cells = tr.find_all(["th", "td"])
            # escape pipes & newlines so cell content cannot break the table
            table_rows.append(
                [re.sub(r"\s+", " ", render_inline(c)).strip()
                 .replace("|", "\\|").replace("\n", " ") or " " for c in cells])
        if table_rows:
            width = max(len(r) for r in table_rows)
            for r in table_rows:
                r += [" "] * (width - len(r))
            out.append("\n" + "| " + " | ".join(table_rows[0]) + " |")
            out.append("|" + " --- |" * width)
            for r in table_rows[1:]:
                out.append("| " + " | ".join(r) + " |")
            out.append("\n")

    elif name == "blockquote":
        inner = []
        for c in node.find_all(True, recursive=False):
            inner.extend(render_block(c, base_url, indent))
        if not inner:
            inner = [render_inline(node).strip() + "\n"]
        text = "".join(inner).strip()
        for line in text.split("\n"):
            out.append(f"> {line}\n")
        out.append("\n")

    elif name == "hr":
        out.append("\n---\n")

    else:
        # generic container: recurse into children
        for c in node.find_all(True, recursive=False):
            out.extend(render_block(c, base_url, indent))
        # top-level stray text
        if not node.find_all(True, recursive=False):
            text = render_inline(node).strip()
            if text:
                out.append(f"\n{text}\n")

    return out


def absolutize(md: str, base_url: str) -> str:
    def fix(m):
        url = m.group(2)
        if url.startswith(("http://", "https://", "mailto:", "data:")):
            return m.group(0)
        return f"{m.group(1)}{up.urljoin(base_url, url)}{m.group(3)}"

    def fix_segment(seg: str) -> str:
        seg = re.sub(r"(\]\()([^)\s]+)(\))", fix, seg)
        return re.sub(r'(!\[[^\]]*\]\()([^)\s]+)(\))', fix, seg)

    # do NOT touch fenced code blocks: code may legitimately contain
    # markdown-link-like text (e.g. DQL/SQL string literals) that must stay as-is
    parts = re.split(r"(```.*?(?:```|\Z))", md, flags=re.S)
    return "".join(p if p.startswith("```") else fix_segment(p) for p in parts)


def extract_content(soup: BeautifulSoup, selector: str | None) -> Tag:
    if selector:
        node = soup.select_one(selector)
        if node:
            return node
    for sel in CONTENT_CANDIDATES:
        node = soup.select_one(sel)
        if node and len(node.get_text(strip=True)) > 100:
            return node
    body = soup.body or soup
    for sc in body.find_all(SKIP_CONTAINERS):
        sc.decompose()
    return body


def html_to_markdown(html: str, url: str, content_selector: str | None) -> dict:
    soup = BeautifulSoup(html, "lxml")
    for t in soup.find_all(STRIP_TAGS):
        t.decompose()
    for t in soup.find_all(SKIP_CONTAINERS):
        t.decompose()
    for t in soup.find_all(attrs={"aria-hidden": "true"}):
        t.decompose()

    title = ""
    h1 = soup.find("h1")
    if h1:
        title = h1.get_text(" ", strip=True)
    if not title and soup.title:
        title = soup.title.get_text(" ", strip=True)

    content = extract_content(soup, content_selector)
    blocks = render_block(content, url, 0)
    md = "".join(blocks)
    md = absolutize(md, url)
    # tidy
    md = re.sub(r"\n{3,}", "\n\n", md)
    md = re.sub(r"[ \t]+\n", "\n", md).strip()
    return {"title": title, "markdown": md}


# ------------------------------------------------- headless browser fallback
# Last-resort for pages that are fully client-rendered and not recoverable
# from the RSC payload: dump the DOM with headless Chrome/Chromium/Edge.

BROWSER_CANDIDATES = [
    # macOS
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    # Linux
    "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable", "/usr/bin/microsoft-edge",
    "/snap/bin/chromium", "/snap/bin/chromium-browser",
    "/opt/google/chrome/chrome", "/opt/microsoft/msedge/msedge",
    # Windows
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]

_browser_lock = threading.Semaphore(2)  # limit concurrent headless renders
_browser_bin: str | None = None
_browser_checked = False


def find_browser(explicit: str | None = None) -> str | None:
    global _browser_bin, _browser_checked
    if explicit == "off":
        return None
    if _browser_checked:
        return _browser_bin
    _browser_checked = True
    if explicit and explicit != "auto":
        _browser_bin = explicit if Path(explicit).exists() else None
        return _browser_bin
    import shutil
    for name in ("chromium", "chromium-browser", "google-chrome", "chrome"):
        p = shutil.which(name)
        if p:
            _browser_bin = p
            return p
    for cand in BROWSER_CANDIDATES:
        if Path(cand).exists():
            _browser_bin = cand
            return cand
    return None


def _chrome_dump(browser_bin: str, url: str, extra: list[str], timeout_s: int) -> str | None:
    try:
        with _browser_lock:
            proc = subprocess.run(
                [browser_bin, "--headless", "--disable-gpu", *extra, "--dump-dom", url],
                capture_output=True, timeout=timeout_s)
        dom = proc.stdout.decode("utf-8", "replace")
        return dom if len(dom) > 1000 else None
    except Exception:
        return None


def render_with_browser(browser_bin: str, url: str, budget_ms: int = 10000,
                        timeout_s: int = 60) -> str | None:
    """Best-effort JS-rendered DOM, or None. Strategy chain:
      1. --virtual-time-budget=budget  (best: waits for client hydration)
      2. retry with 4x budget          (covers slow pages)
      3. bare --dump-dom               (always returns, but may be pre-hydration)
    NOTE: virtual time stalls INDEFINITELY when the page holds long-lived
    connections (websockets/polling) even on fast sites — observed flaky on
    docs.dynatrace.com within one hour. That is why tiers 2-3 exist and why
    failed pages stay retryable via --retry-failed.
    Flag-set warnings: --user-data-dir/--timeout caused SIGTRAP crashes
    (Chrome 153 macOS); --headless=new produced empty output."""
    dom = _chrome_dump(browser_bin, url, [f"--virtual-time-budget={budget_ms}"], timeout_s)
    if dom:
        return dom
    dom = _chrome_dump(browser_bin, url, [f"--virtual-time-budget={budget_ms * 4}"], timeout_s)
    if dom:
        return dom
    return _chrome_dump(browser_bin, url, [], timeout_s)


# ------------------------------------------------------- Next.js RSC fallback
# Many modern doc sites (Next.js App Router) stream page data as an RSC flight
# payload via self.__next_f.push([1,"..."]) script tags. Pages whose visible
# content is client-rendered can often be recovered from this payload without
# a headless browser.

def extract_nextjs_payload(html: str) -> str:
    chunks = re.findall(r'self\.__next_f\.push\(\[1,"(.*?)"\]\)</script>', html, re.S)
    parts = []
    for c in chunks:
        try:
            parts.append(json.loads('"' + c + '"'))  # proper JS string decode
        except Exception:
            parts.append(c.encode().decode("unicode_escape", "ignore"))
    return "".join(parts)


_HEX_ROW = re.compile(r"([0-9a-f]+):")


def parse_rsc_stream(payload: str) -> dict:
    """Parse an RSC flight stream into {row_id: ('J', obj) | ('T', text)}.
    Stream-based (raw_decode + T-row hex length), not line-based: JSON values
    may contain literal newlines after decoding, which breaks naive splitting.
    Uses a compiled pattern matched at a position (no slicing) to stay O(n)."""
    dec = json.JSONDecoder()
    rows, i, n = {}, 0, len(payload)
    while i < n:
        m = _HEX_ROW.match(payload, i)
        if not m:
            j = payload.find("\n", i)
            if j == -1:
                break
            i = j + 1
            continue
        rid = m.group(1)
        # m.end() is an ABSOLUTE position when matching at a pos (match(payload, i))
        i = m.end()
        if i < n and payload[i] == "T":
            try:
                j = payload.index(",", i)
                ln = int(payload[i + 1:j], 16)
                rows[rid] = ("T", payload[j + 1:j + 1 + ln])
                i = j + 1 + ln
            except Exception:
                j = payload.find("\n", i)
                if j == -1:
                    break
                i = j + 1
        else:
            try:
                obj, end = dec.raw_decode(payload, i)
                rows[rid] = ("J", obj)
                i = end
            except Exception:
                j = payload.find("\n", i)
                if j == -1:
                    break
                i = j + 1
        while i < n and payload[i] == "\n":
            i += 1
    return rows


def _find_page_data(obj, depth: int = 0):
    """Locate the dict containing page model {metadata, result} in a row JSON."""
    if depth > 15:
        return None
    if isinstance(obj, dict):
        if "metadata" in obj and "result" in obj:
            return obj
        for v in obj.values():
            r = _find_page_data(v, depth + 1)
            if r:
                return r
    elif isinstance(obj, list):
        for v in obj:
            r = _find_page_data(v, depth + 1)
            if r:
                return r
    return None


_SKIP_COMPONENTS = {"Labels", "TranslationBanner", "Script", "Icon"}


def _rsc_inline(node) -> str:
    """Inline text of an RSC node (text/element/component), markdown-ish."""
    if isinstance(node, str):
        return node
    if not isinstance(node, dict):
        return ""
    t = node.get("type")
    tag = (node.get("tagName") or "").lower()
    children = node.get("children") or []
    props = node.get("properties") or {}
    if t == "text":
        return str(node.get("value", ""))
    if t == "component":
        if tag in _SKIP_COMPONENTS:
            return ""
        if tag == "a" or tag == "link":
            link = props.get("link") or props
            href = link.get("url") or link.get("href") or ""
            text = link.get("text") or "".join(_rsc_inline(c) for c in children).strip()
            if href and text:
                return f"[{text}]({href})"
            return text or href
        return "".join(_rsc_inline(c) for c in children)
    # element or unknown: render children; handle basic inline semantics
    inner = "".join(_rsc_inline(c) for c in children)
    if tag in ("strong", "b") and inner.strip():
        return f"**{inner.strip()}**"
    if tag in ("em", "i") and inner.strip():
        return f"*{inner.strip()}*"
    if tag == "code" and inner.strip():
        return f"`{inner.strip()}`"
    if tag == "br":
        return "\n"
    return inner


def render_rsc_tree(nodes, base_url: str, indent: int = 0) -> list[str]:
    """Render RSC component/element tree into markdown lines."""
    out: list[str] = []
    pad = "  " * indent
    if isinstance(nodes, dict):
        nodes = [nodes]
    for node in nodes or []:
        if isinstance(node, str):
            s = node.strip()
            if s:
                out.append(f"\n{s}\n")
            continue
        if not isinstance(node, dict):
            continue
        t = node.get("type")
        tag = (node.get("tagName") or "").lower()
        props = node.get("properties") or {}
        children = node.get("children") or []

        if t == "text":
            s = str(node.get("value", "")).strip()
            if s:
                out.append(f"\n{s}\n")
        elif t == "component" and tag in _SKIP_COMPONENTS:
            continue
        elif t == "component" and tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            text = _rsc_inline(node).strip()
            if text:
                out.append(f"\n{'#' * min(int(tag[1]), 6)} {text}\n")
        elif t == "component" and tag in ("p", "dd", "dt"):
            text = _rsc_inline(node).strip()
            if text:
                out.append(f"\n{text}\n")
        elif t == "component" and tag == "pre":
            code = node.get("properties", {}).get("code") or _rsc_inline(node)
            out.append(f"\n```\n{str(code).rstrip()}\n```\n")
        elif t == "component" and tag in ("ul", "ol"):
            for i, li in enumerate([c for c in children if isinstance(c, dict)], 1):
                marker = f"{i}." if tag == "ol" else "-"
                # inline text of li WITHOUT its nested lists (they are
                # rendered separately below — otherwise content duplicates)
                li_text = "".join(
                    c if isinstance(c, str) else _rsc_inline(c)
                    for c in (li.get("children") or [])
                    if not isinstance(c, dict)
                    or (c.get("tagName") or "").lower() not in ("ul", "ol")
                ).strip()
                if li_text:
                    out.append(f"{pad}{marker} {re.sub(r'[ ]*\n[ ]*', ' ', li_text)}\n")
                out.extend(render_rsc_tree(
                    [c for c in (li.get("children") or []) if isinstance(c, dict) and (c.get("tagName") or "").lower() in ("ul", "ol")],
                    base_url, indent + 1))
        elif t == "component" and tag == "card":
            link = props.get("link") or {}
            title = link.get("text") or link.get("title") or ""
            desc = link.get("title") if link.get("text") else ""
            href = link.get("url") or ""
            title_md = f"[{title}]({href})" if title and href else title
            bullet = f"{pad}- {title_md}" if title_md else f"{pad}-"
            if desc:
                bullet += f" — {desc}"
            out.append(bullet + "\n")
            out.extend(render_rsc_tree(children, base_url, indent + 1))
        elif t == "component" and tag == "listpages":
            note = f"{pad}- _(dynamic page listing component — see child section pages)_\n"
            out.append(note)
        elif t == "component" and tag == "table":
            # best-effort: rows may be nested elements
            rows = [c for c in children if isinstance(c, dict)]
            rendered = []
            for tr in rows:
                cells = [_rsc_inline(td).strip() or " " for td in (tr.get("children") or []) if isinstance(td, dict)]
                if cells:
                    rendered.append(cells)
            if rendered:
                width = max(len(r) for r in rendered)
                for r in rendered:
                    r += [" "] * (width - len(r))
                out.append("\n| " + " | ".join(rendered[0]) + " |")
                out.append("|" + " --- |" * width)
                for r in rendered[1:]:
                    out.append("| " + " | ".join(r) + " |")
                out.append("\n")
        else:
            # generic element/component: recurse
            out.extend(render_rsc_tree(children, base_url, indent))
            if t == "component" and tag == "cardgrid" and out and not out[-1].endswith("\n"):
                out.append("\n")
    return out


def nextjs_flight_to_markdown(html: str, url: str) -> dict | None:
    """Extract page content from a Next.js RSC flight payload. Returns
    {title, markdown, meta} or None when no page model is found."""
    try:
        payload = extract_nextjs_payload(html)
        rows = parse_rsc_stream(payload)
    except Exception:
        return None
    for rid, (kind, val) in rows.items():
        if kind != "J":
            continue
        page = _find_page_data(val)
        if not page:
            continue
        md_meta = page.get("metadata") or {}
        title = md_meta.get("title", "")
        lines: list[str] = []
        desc = md_meta.get("description", "")
        if desc:
            lines.append(f"\n{desc}\n")
        lines.extend(render_rsc_tree((page.get("result") or {}).get("children"), url, 0))
        md = "".join(lines)
        md = re.sub(r"\n{3,}", "\n\n", md).strip()
        md = absolutize(md, url)
        crumbs = md_meta.get("breadcrumbs") or []
        extra = {"description": desc, "breadcrumbs": crumbs}
        return {"title": title, "markdown": md, "meta": extra}
    return None


def build_section_index(url: str, title: str, all_urls: set) -> str:
    """Fallback for hub pages: generate a section index of known child URLs."""
    p = up.urlsplit(url)
    base = up.urlunsplit((p.scheme, p.netloc, p.path.rstrip("/"), "", ""))
    direct, deeper = [], {}
    for u in all_urls:
        if u.startswith(base + "/"):
            rest = u[len(base) + 1:]
            first = rest.split("/")[0]
            child = base + "/" + first
            deeper.setdefault(child, 0)
            deeper[child] += 1
            if "/" not in rest:
                direct.append(child)
    lines = [f"\n_This page is a section index generated from the sitemap "
             f"(original page content is rendered client-side)._\n"]
    if direct:
        lines.append("\n## Child pages\n")
        for c in sorted(set(direct)):
            lines.append(f"- [{c}]({c})\n")
    indirect = sorted((c, n) for c, n in deeper.items() if c not in direct)
    if indirect:
        lines.append("\n## Sub-sections\n")
        for c, n in indirect:
            lines.append(f"- [{c}]({c}) ({n} descendant pages)\n")
    return "".join(lines)


# ---------------------------------------------------------------- discovery

SITEMAP_NS = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}


def parse_sitemap(session: requests.Session, url: str, seen: set) -> list[str]:
    try:
        r = session.get(url, timeout=30)
        r.raise_for_status()
        root = ET.fromstring(r.content)
    except Exception as e:
        log(f"[sitemap] failed to fetch {url}: {e}")
        return []
    if root.tag.endswith("sitemapindex"):
        urls = []
        for loc in root.findall(".//sm:sitemap/sm:loc", SITEMAP_NS) or root.findall(".//{*}sitemap/{*}loc"):
            child = loc.text.strip()
            if child not in seen:
                seen.add(child)
                urls.extend(parse_sitemap(session, child, seen))
        return urls
    return [loc.text.strip() for loc in root.findall(".//sm:url/sm:loc", SITEMAP_NS) or root.findall(".//{*}url/{*}loc")]


def crawl_discover(session: requests.Session, start: str, prefix: str, max_pages: int, delay: float) -> list[str]:
    from collections import deque
    found, queue, seen = [], deque([start]), {normalize_url(start)}
    while queue and len(found) < max_pages:
        url = queue.popleft()
        html, err = fetch(session, url)
        time.sleep(delay)
        if err or not html:
            continue
        found.append(url)
        soup = BeautifulSoup(html, "lxml")
        for a in soup.find_all("a", href=True):
            absu = up.urljoin(url, a["href"].split("#")[0])
            if not absu.startswith(prefix):
                continue
            nu = normalize_url(absu)
            if nu not in seen:
                seen.add(nu)
                queue.append(nu)
        if len(found) % 50 == 0:
            log(f"[crawl] discovered {len(found)} pages, queue={len(queue)}")
    return found


# ---------------------------------------------------------------- main loop

def process_page(session: requests.Session, url: str, out_dir: Path, args, state: dict,
                 all_urls: set | None = None) -> str:
    nu = normalize_url(url)
    if not args.refresh and nu in state["ok"]:
        return "skip"
    path = url_to_path(nu, out_dir)
    _URL_MAP[str(path)] = nu
    html, err = fetch(session, nu)
    if err:
        state["failed"][nu] = err
        return f"fail:{err}"
    try:
        result = html_to_markdown(html, nu, args.selector)
    except Exception as e:
        result = {"title": "", "markdown": ""}
    md = result["markdown"]
    extraction = "html"

    # Fallback 1: Next.js RSC flight payload (client-rendered pages)
    if len(md) < int(args.min_chars) and "self.__next_f" in html:
        try:
            flight = nextjs_flight_to_markdown(html, nu)
        except Exception:
            flight = None
        if flight and len(flight["markdown"]) >= len(md):
            result = flight
            md = flight["markdown"]
            extraction = "nextjs-flight"

    # Fallback 2: headless-browser DOM dump (fully client-rendered leaf pages)
    if len(md) < int(args.min_chars):
        browser_bin = find_browser(getattr(args, "browser", "auto"))
        if browser_bin:
            dom = render_with_browser(browser_bin, nu,
                                      budget_ms=int(getattr(args, "browser_budget", 10000)))
            if dom:
                try:
                    rendered = html_to_markdown(dom, nu, args.selector)
                    if len(rendered["markdown"]) > len(md):
                        result = rendered
                        md = rendered["markdown"]
                        extraction = "browser"
                except Exception:
                    pass

    # Fallback 3: section index generated from known child URLs (hub pages)
    if len(md) < int(args.min_chars) and all_urls:
        title = result.get("title") or nu
        md = build_section_index(nu, title, all_urls)
        extraction = "section-index"
        if not result.get("title"):
            result["title"] = title
    if len(md) < int(args.min_chars):
        state["failed"][nu] = "too-thin"
        return "fail:too-thin"
    extra = ""
    if result.get("meta", {}).get("description"):
        extra += f"description: {json.dumps(result['meta']['description'], ensure_ascii=False)}\n"
    front = (f"---\ntitle: {json.dumps(result['title'], ensure_ascii=False)}\n"
             f"source_url: {nu}\nsite: {args.site_name}\n"
             f"crawled_at: {datetime.date.today().isoformat()}\n"
             f"extraction: {extraction}\n{extra}---\n\n")
    body = md
    if result["title"]:
        h1_re = re.compile(rf"^# {re.escape(result['title'])}\s*$", re.M)
        if not h1_re.search(md):
            body = f"# {result['title']}\n\n" + md
    path.parent.mkdir(parents=True, exist_ok=True)
    # atomic write: a crash mid-write must not leave a partial file that
    # state already records as ok
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(front + body, encoding="utf-8")
    tmp.replace(path)
    state["ok"][nu] = {"path": str(path), "chars": len(md)}
    state["failed"].pop(nu, None)
    return "ok"


def main() -> None:
    # Windows consoles/redirects default to a locale codec; URLs with
    # non-ASCII chars would raise UnicodeEncodeError mid-run
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    ap = argparse.ArgumentParser(description="BeautifulSoup doc-site scraper -> markdown corpus")
    ap.add_argument("--sitemap", help="sitemap URL (auto-expands sitemap indexes)")
    ap.add_argument("--crawl-start", help="start URL for BFS link crawl")
    ap.add_argument("--url", action="append", default=[], help="explicit URL (repeatable)")
    ap.add_argument("--prefix", default="", help="only keep URLs starting with this prefix")
    ap.add_argument("--exclude", action="append", default=[], help="regex: skip matching URLs (repeatable)")
    ap.add_argument("--output", required=True, help="output directory for .md files")
    ap.add_argument("--state", default="", help="state file for resume/dedup (default: <output>/_state.json)")
    ap.add_argument("--selector", default=None, help="CSS selector for the main content container")
    ap.add_argument("--max-pages", type=int, default=100000)
    ap.add_argument("--concurrency", type=int, default=6)
    ap.add_argument("--delay", type=float, default=0.2, help="per-thread delay between requests (s)")
    ap.add_argument("--min-chars", type=int, default=200, help="minimum markdown chars to accept a page")
    ap.add_argument("--site-name", default="", help="site label written into front matter")
    ap.add_argument("--refresh", action="store_true", help="re-fetch pages even if already in state")
    ap.add_argument("--retry-failed", action="store_true",
                    help="only re-process URLs recorded as failed in the state file")
    ap.add_argument("--browser", default="auto",
                    help="headless browser for JS-rendered pages: auto | off | path to binary")
    ap.add_argument("--browser-budget", type=int, default=10000,
                    help="virtual-time-budget (ms) for headless rendering")
    ap.add_argument("--index", action="store_true", help="write _INDEX.md listing all pages")
    args = ap.parse_args()
    args.concurrency = max(1, args.concurrency)
    args.delay = max(0.0, args.delay)

    # crawl mode without an explicit prefix would follow external links
    # forever ("".startswith("") is always True) — scope it to the origin
    if args.crawl_start and not args.prefix:
        cp = up.urlsplit(args.crawl_start)
        scheme = cp.scheme or "https"
        netloc = cp.netloc or cp.path.split("/")[0]
        args.prefix = f"{scheme}://{netloc}"
        log(f"[crawl] no --prefix given, defaulting to origin {args.prefix}")

    out_dir = Path(args.output).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    state_path = Path(args.state) if args.state else out_dir / "_state.json"
    if args.state:
        state_path.parent.mkdir(parents=True, exist_ok=True)
    state = load_state(state_path)

    session = requests.Session()
    session.headers.update({"User-Agent": UA, "Accept-Language": "en"})

    # ---- build URL list
    urls: list[str] = list(args.url)
    if args.sitemap:
        log(f"[sitemap] fetching {args.sitemap}")
        seen_sm: set = set()
        urls += parse_sitemap(session, args.sitemap, seen_sm)
        log(f"[sitemap] total URLs: {len(urls)}")
    if args.crawl_start:
        log(f"[crawl] starting BFS at {args.crawl_start}")
        urls += crawl_discover(session, args.crawl_start, args.prefix, args.max_pages, args.delay)

    # normalize + dedup + filter
    final, seen = [], set()
    excl = [re.compile(p) for p in args.exclude]
    for u in urls:
        nu = normalize_url(u)
        if not nu.startswith(("http://", "https://")):
            continue
        if args.prefix and not nu.startswith(args.prefix):
            continue
        if any(rx.search(nu) for rx in excl):
            continue
        if nu in seen:
            continue
        seen.add(nu)
        final.append(nu)
    final = final[: args.max_pages]
    if args.retry_failed:
        failed_keys = set(state["failed"])
        final = [u for u in final if u in failed_keys]
        log(f"[retry-failed] {len(final)} previously failed URLs")
    log(f"[plan] {len(final)} unique URLs to fetch -> {out_dir}")
    all_urls = set(final) | set(state["ok"])

    # ---- fetch loop
    stats = {"ok": 0, "skip": 0, "fail": 0}
    done = 0
    lock = threading.Lock()
    _tls = threading.local()

    def get_session() -> requests.Session:
        # one session per worker thread -> connection/TLS reuse across pages
        s = getattr(_tls, "session", None)
        if s is None:
            s = requests.Session()
            s.headers.update({"User-Agent": UA, "Accept-Language": "en"})
            _tls.session = s
        return s

    def worker(u):
        nonlocal done
        checkpoint = None
        try:
            r = process_page(get_session(), u, out_dir, args, state, all_urls)
        except Exception as e:
            # never let one bad page kill the whole run
            r = "fail:worker:" + str(e)[:80]
            state["failed"][u] = f"worker:{str(e)[:100]}"
        with lock:
            done += 1
            if r == "ok":
                stats["ok"] += 1
            elif r == "skip":
                stats["skip"] += 1
            else:
                stats["fail"] += 1
            if r.startswith("fail") and not r.startswith("fail:HTTP 404"):
                log(f"[{done}/{len(final)}] FAIL {u} :: {r[5:]}")
            elif done % 100 == 0:
                log(f"[{done}/{len(final)}] ok={stats['ok']} skip={stats['skip']} fail={stats['fail']}")
            # snapshot under the lock, dump outside it: json.dumps iterates the
            # dicts and process_page mutates them concurrently (unlocked), so
            # serializing live state here could raise "dict changed size"
            if done % 250 == 0:
                checkpoint = {"ok": dict(state["ok"]), "failed": dict(state["failed"])}
        if checkpoint is not None:
            try:
                save_state(state_path, checkpoint)
            except Exception as e:
                # a failed checkpoint (disk full, permissions) must not kill
                # the run — the final save in `finally` is the real safety net
                log(f"[warn] checkpoint save failed: {str(e)[:100]}")
        if r != "skip":  # no politeness delay for cache hits on resume runs
            time.sleep(args.delay)

    try:
        with cf.ThreadPoolExecutor(max_workers=args.concurrency) as ex:
            list(ex.map(worker, final))
    finally:
        # pool has fully exited here -> no concurrent mutation, safe to dump live state
        save_state(state_path, state)

    # ---- index
    if args.index:
        lines = [f"# {args.site_name or 'Corpus'} index", "",
                 f"{len(state['ok'])} pages crawled from {args.prefix or args.sitemap}", ""]
        for u in sorted(state["ok"]):
            info = state["ok"][u]
            lines.append(f"- [{u}]({u}) -> `{info['path']}` ({info['chars']} chars)")
        (out_dir / "_INDEX.md").write_text("\n".join(lines), encoding="utf-8")

    log(f"[done] ok={stats['ok']} skip(already)= {stats['skip']} fail={stats['fail']} "
        f"state={state_path}")
    if state["failed"]:
        log(f"[note] {len(state['failed'])} failed URLs recorded in state file")
    sys.exit(0 if stats["fail"] == 0 else 1)


if __name__ == "__main__":
    main()
