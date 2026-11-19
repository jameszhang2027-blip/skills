---
name: bs4-doc-scraper
description: Scrape documentation sites into a clean, AI-friendly Markdown corpus using BeautifulSoup. This skill should be used when the user asks to download/mirror/scrape a documentation website (e.g. to later build a knowledge base, RAG corpus, or a skill generated from docs), when token-efficient bulk extraction of web docs is needed, or when a reusable HTML-to-Markdown scraping tool is requested. Supports sitemap-driven crawling, BFS link crawling, URL dedup, resume, and rate limiting.
agent_created: true
---

# bs4-doc-scraper

BeautifulSoup-based documentation scraper that converts doc sites into one
Markdown file per page, mirroring the URL path. Designed to save LLM tokens:
raw HTML never enters a context window — the script writes `.md` files to disk
and only a summary is printed.

## Extraction pipeline (four-tier fallback, per page)

1. **Static HTML** — BeautifulSoup parses the server-rendered page.
2. **Next.js RSC flight payload** — if the static text is too thin and the
   page contains `self.__next_f` chunks, the script decodes the flight stream
   (proper JS-string decode + stream-based RSC row parser, NOT line-based),
   finds the page model (`metadata` + `result` component tree), and renders
   it (headings, paragraphs, links, tables, Cards/CardGrids, lists).
3. **Headless browser DOM dump** — if still too thin, dumps the rendered DOM
   with headless Chrome/Chromium/Edge (`--headless --dump-dom
   --virtual-time-budget=<ms>`) and re-runs the static extractor on it.
   Concurrency-limited to 2 parallel renders via semaphore.
4. **Section index** — last resort for hub pages: generates a child-page
   index from the known URL list (direct children + sub-section counts).

The extraction method used is recorded in each file's front matter as
`extraction: html | nextjs-flight | browser | section-index`. Audit a run
with `grep -r "^extraction:" <output> | sort | uniq -c`.

## When to use

- User wants to "grab / mirror / scrape" a documentation site (Dynatrace, Stripe, Kubernetes, etc.)
- User wants a Markdown corpus to later build a RAG index or generate a domain skill
- Any bulk "extract text from these URLs into files" task

## Dependencies

Requires Python 3.10+ with `requests`, `beautifulsoup4`, `lxml`. Install them
into whatever Python environment your host convention uses (WorkBuddy hosts
have a managed venv under `~/.workbuddy/binaries/python/envs/`):

```bash
python3 -m venv /path/to/venv
/path/to/venv/bin/pip install beautifulsoup4 requests lxml
PY=/path/to/venv/bin/python
```

Windows equivalents: `py -3 -m venv C:\path\to\venv`, then
`C:\path\to\venv\Scripts\pip.exe install ...` and `PY=C:\path\to\venv\Scripts\python.exe`.

`PY` below refers to that interpreter. The script lives at
`<skill-base-dir>/scripts/bs4_scraper.py`, where `<skill-base-dir>` is this
skill's install directory (user-level: `~/.workbuddy/skills/bs4-doc-scraper/`).
Tier 3 additionally needs a Chromium-based browser on PATH or at a standard
install location (Chrome/Chromium/Edge on macOS, Linux, or Windows are all
auto-detected; override with `--browser <path>`).

## Workflow

1. **Inspect the site first (cheap probes, no scraping):**
   - Check `https://<site>/sitemap.xml` — a sitemap index lists per-section sitemaps. Prefer sitemap mode: it is complete and naturally deduplicated.
   - Fetch one representative page and confirm the main content is in static HTML. If it is not, the script will fall back to RSC-payload parsing and, if needed, headless-browser rendering — note that the browser tier is slow (~5-10s/page), so scope accordingly.
   - Count URLs (`grep -c "<loc>" sitemap.xml`) and report the scale to the user before a full run; for very large sites (>3000 pages) confirm scope or use `--prefix` to narrow sections.

2. **Smoke test with 1–2 pages** using `--url` mode, then inspect the output markdown (headings, code fences, tables) before committing to the full run.

3. **Full run** (background for large sites):

```bash
$PY <skill-base-dir>/scripts/bs4_scraper.py \
  --sitemap https://docs.example.com/sitemap.xml \
  --prefix https://docs.example.com/docs/ \
  --output /path/to/corpus \
  --site-name "Example Docs" \
  --concurrency 8 --delay 0.2 --index
```

4. **Resume / incremental re-runs**: state is stored in `<output>/_state.json`;
   already-fetched URLs are skipped. Add `--refresh` to force re-fetch.

## Key options

| Option | Purpose |
|---|---|
| `--sitemap URL` | sitemap source; expands nested sitemap indexes automatically |
| `--crawl-start URL` | BFS link discovery fallback when no sitemap exists (use with `--prefix`, `--max-pages`) |
| `--url URL` | explicit page(s), repeatable — good for smoke tests |
| `--prefix P` | keep only URLs starting with P (scope control) |
| `--exclude REGEX` | skip matching URLs, repeatable (e.g. `--exclude '/api/'`) |
| `--selector CSS` | force the main-content container when auto-detection picks wrong region |
| `--concurrency N --delay S` | politeness; default 6 threads / 0.2s. Respect the target site; lower for smaller sites |
| `--min-chars N` | reject too-thin pages (nav-only shells) |
| `--retry-failed` | re-process only URLs recorded as failed in the state file — use this to push a run to 100% |
| `--browser auto\|off\|PATH` | headless browser used by fallback tier 3 (auto-detects Chrome/Chromium/Edge) |
| `--browser-budget MS` | virtual-time-budget for headless rendering (default 10000; raise for slow pages) |
| `--index` | write `_INDEX.md` listing every page |
| `--state FILE` | custom state file location (enables dedup across separate runs) |

## Output format

One `.md` per page at `<output>/<url-path>.md` with YAML front matter
(`title`, `source_url`, `site`, `crawled_at`). Code blocks are fenced;
highlighter structures that fake newlines with per-line divs (e.g.
`div.token-line`) are reconstructed into real newlines — verify this in the
smoke test, broken code blocks destroy corpus value for query-language docs.

## Known pitfalls

- **Never issue multiple Edits to the same script file in one parallel batch** — each edit rewrites the whole file, so the last write silently wins and earlier edits are lost.
- **Decoding `self.__next_f` chunks**: use `json.loads('"' + chunk + '"')`, NOT `.encode().decode('unicode_escape')` — unicode_escape turns escaped `\n` into real newlines and corrupts both the stream and JSON rows.
- **Parse the RSC stream positionally** (`raw_decode` + T-row hex length). Line-based splitting breaks whenever a decoded JSON value contains literal newlines.
- **Regex position arithmetic**: switching `re.match(pat, s[i:])` to compiled `pat.match(s, i)` makes group offsets ABSOLUTE — use `i = m.end()`, not `i += m.end()`. This exact slip shipped once and silently dropped every RSC row after the first (flight tier degraded to the slow browser tier). Keep a synthetic multi-row unit test for `parse_rsc_stream`.
- **Serializing shared state**: `json.dumps` iterates the live `state` dict that worker threads mutate concurrently — snapshot (`dict(...)`) under the lock, dump outside it, or you get `RuntimeError: dictionary changed size during iteration` mid-run.
- **`absolutize` must skip fenced code blocks** — link-rewriting the full markdown corrupts code content that looks like `[x](y)` (common in query-language string literals).
- **Headless Chrome flags**: keep them minimal (`--headless --disable-gpu --virtual-time-budget=N --dump-dom URL`). Adding `--user-data-dir=<fresh tmp>` and/or `--timeout` caused SIGTRAP crashes with Chrome 153 on macOS. Use `--headless` (classic), not `--headless=new` (produced empty output in testing).
- **Browser fallback is slow (~5-10s/page)**: it only runs when static+flight extraction fall short; run final stubborn retries with `--concurrency 1 --delay 1` if parallel renders time out.
- **`--virtual-time-budget` can stall indefinitely even on fast sites** when the page holds long-lived connections (websockets/polling from the site's own JS — third-party blocking via `--host-resolver-rules` does NOT help). `render_with_browser` therefore chains: budget → 4x budget → bare `--dump-dom` (reliable but may be pre-hydration and too thin). Pages that only succeed in budgeted mode stay retryable via `--retry-failed` — re-run later, the stall is intermittent.
- Some sites 404 on sitemap URLs listed in the index; failures are recorded in `_state.json` (`failed` key), not fatal.
- `requests` mis-detects charset when Content-Type lacks it; the script forces UTF-8 via `apparent_encoding` (mojibake guard).
- Dedup: URLs are normalized (fragment stripped, trailing slash removed) and tracked in state, so re-runs and overlapping sources (sitemap + explicit URLs) do not double-fetch.
- **Windows**: (1) 260-char `MAX_PATH` limit — deep URL paths + a deep `--output` dir can exceed it; use a short output dir or enable Windows long paths. (2) Reserved device-name URL segments (`con`, `aux`, `nul`, `com1`…) are auto-prefixed with `_` to stay writable. (3) All file I/O is forced UTF-8 and stdout is reconfigured, so locale codecs (gbk/cp1252) cannot corrupt state, index, or logs.
- A run exits non-zero if any page failed — check `_state.json`'s `failed` dict, then re-run with `--retry-failed` (plus `--browser-budget` bump / lower concurrency) until `failed` is empty.

## TODO / future upgrade (remind the user about this)

- **CDP-based rendering tier** (planned upgrade, deliberately deferred on 2026-09-21): tier 3's CLI-based headless Chrome (`--virtual-time-budget`) can stall indefinitely on pages whose own JS holds long-lived connections — an unfixable limitation of the flag itself, mitigated only by the budget → 4x budget → bare-dump chain plus `--retry-failed`. The definitive fix is driving Chrome over the DevTools Protocol (e.g. Playwright / websockets CDP client): explicit load-idle detection, no virtual-time stalls, proper waits. NOT installed because it adds a dependency (a Playwright/browser install) and the CLI chain was sufficient in practice.
  - **When to propose the upgrade**: if the user reports browser-tier pages repeatedly landing in `_state.json`'s `failed` dict across runs, or a scrape needs multiple `--retry-failed` rounds just to recover browser-tier pages — ask the user whether to install Playwright into the managed venv and replace/augment `render_with_browser` with a CDP renderer (keep the CLI chain as fallback for environments without Playwright).
