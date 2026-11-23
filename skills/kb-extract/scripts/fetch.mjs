#!/usr/bin/env node

/**
 * fetch.mjs — 专用网页抓取脚本
 * 用 Playwright 渲染页面 + Readability 提取正文 + turndown 转换为干净 Markdown
 *
 * 用法:
 *   node skills/kb-extract/scripts/fetch.mjs <url> [--output <file>] [--keep-all] [--threshold N] [--timeout ms]
 *
 * 输出:
 *   stdout — 干净 Markdown
 *   stderr — 状态日志、过滤日志、错误信息
 */

import { chromium } from "playwright";
import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";
import TurndownService from "turndown";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

// --- CLI 参数解析 ---

const args = process.argv.slice(2);

function getArg(name) {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const help = args.includes("--help") || args.includes("-h");
const keepAll = args.includes("--keep-all");
const url = args.find((a) => !a.startsWith("--"));
const outputFile = getArg("output");
const threshold = parseInt(getArg("threshold") || "2", 10);
const timeout = parseInt(getArg("timeout") || "45000", 10);

if (help || !url) {
  const usage = `用法: fetch.mjs <url> [options]

选项:
  --output <file>    输出到文件（同时输出到 stdout）
  --keep-all         不过滤图片，全部保留
  --no-img-check     跳过图片链接可达性校验（默认 HEAD 探测，失败图剔除）
  --threshold N      图片过滤阈值，默认 2（≥N 条负面信号才丢弃）
  --timeout ms       页面加载超时，默认 45000ms
  --help, -h         显示用法`;
  console.error(usage);
  process.exit(help ? 0 : 1);
}

// --- U2: 核心抓取与转换 ---

async function fetchPage(pageUrl, timeoutMs) {
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-proxy-server", "--proxy-server=direct://", "--proxy-bypass-list=*"],
  });
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    // 使用 commit 阶段（HTML 文档接收完成即继续），避免重 JS 站点超时
    await page.goto(pageUrl, {
      waitUntil: "commit",
      timeout: timeoutMs,
    });

    // 等待 JS 渲染正文内容
    await page
      .waitForSelector("article, #js_content, .article-content, main", {
        timeout: 8000,
      })
      .catch(() => {
        // 无特定选择器，等待固定时间让 JS 渲染
        return page.waitForTimeout(3000);
      });
  } catch (err) {
    await browser.close();
    if (err.name === "TimeoutError") {
      console.error(`❌ 页面加载超时: ${pageUrl} (${timeoutMs}ms)`);
      process.exit(1);
    }
    console.error(`❌ 网络错误: ${pageUrl} — ${err.message}`);
    process.exit(1);
  }

  return { page, browser };
}

async function autoScroll(page) {
  const maxScrolls = 50;
  let previousHeight = 0;

  for (let i = 0; i < maxScrolls; i++) {
    const currentHeight = await page.evaluate(() => {
      window.scrollBy(0, window.innerHeight);
      return window.scrollY + window.innerHeight;
    });

    await page.waitForTimeout(500);

    const newHeight = await page.evaluate(
      () => document.documentElement.scrollHeight
    );
    if (newHeight === previousHeight) break;
    previousHeight = newHeight;
  }
}

async function expandContent(page) {
  const selectors = [
    ".read-more",
    ".expand-btn",
    "#js_read_area",
    ".article-show-more",
    ".content-expand",
    '[data-action="expand"]',
    'button:has-text("展开")',
    'button:has-text("查看更多")',
    'button:has-text("阅读更多")',
  ];

  for (const selector of selectors) {
    try {
      const locator = page.locator(selector).first();
      if ((await locator.count()) === 0) continue;

      await locator.scrollIntoViewIfNeeded();
      const currentUrl = page.url();
      await locator.click({ timeout: 2000 });
      await page.waitForTimeout(500);

      // 如果点击后 URL 变了（误点导航链接），返回原页面
      if (page.url() !== currentUrl) {
        await page.goBack();
        await page.waitForTimeout(500);
      }
    } catch {
      // 静默跳过
    }
  }
}

async function extractContent(page) {
  const html = await page.content();
  const dom = new JSDOM(html, { url: page.url() });
  const doc = dom.window.document;

  // 懒加载图提升：data-src / data-lazy-src / data-original → src（仅当 src 缺失或是占位 data:URI）
  for (const img of doc.querySelectorAll("img")) {
    const src = img.getAttribute("src") || "";
    if (!src || src.startsWith("data:")) {
      const lazy =
        img.getAttribute("data-src") ||
        img.getAttribute("data-lazy-src") ||
        img.getAttribute("data-original");
      if (lazy) img.setAttribute("src", lazy);
    }
  }

  // data:URI 占位图（1px svg 等）直接移除：turndown 会把超长 data:URI
  // 掰成 "' fill='%23FFFFFF'…" 这类垃圾行混进正文
  for (const img of doc.querySelectorAll("img")) {
    const src = img.getAttribute("src") || "";
    if (src.startsWith("data:")) img.remove();
  }

  // 提取页面标题（用于 H1）
  const pageTitle =
    doc.querySelector("h1")?.textContent?.trim() ||
    doc.querySelector("title")?.textContent?.trim() ||
    "";

  const reader = new Readability(doc);
  const article = reader.parse();

  let contentHtml;
  if (article && article.content) {
    contentHtml = article.content;
  } else {
    // Readability 失败，尝试启发式提取
    console.error("⚠️ Readability 提取失败，尝试启发式提取");
    const elements = doc.querySelectorAll("p, h1, h2, h3, h4, li, pre, table");
    if (elements.length > 0) {
      contentHtml = Array.from(elements)
        .map((el) => el.outerHTML)
        .join("\n");
    } else {
      console.error("⚠️ 启发式提取失败，回退到纯文本");
      return { html: "", title: pageTitle, isPlainText: true, text: doc.body.innerText };
    }
  }

  // 如果 Readability 输出中没有 H1，且提取到了标题，需要在 markdown 阶段补上
  const hasH1 = /<h1[\s>]/i.test(contentHtml);
  return { html: contentHtml, title: pageTitle, hasH1 };
}

function htmlToMarkdown(extractResult) {
  // 纯文本回退
  if (extractResult.isPlainText) {
    return extractResult.text;
  }

  const turndown = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
  });

  // 修复代码块语言标记
  turndown.addRule("fencedCodeBlock", {
    filter(node) {
      return (
        node.nodeName === "PRE" &&
        node.querySelector("code")
      );
    },
    replacement(content, node) {
      const code = node.querySelector("code");
      const className = code?.getAttribute("class") || "";
      const langMatch = className.match(/(?:language-|lang-)(\w+)/);
      const lang = langMatch ? langMatch[1] : "";
      const text = code?.textContent || node.textContent;
      return `\n\n\`\`\`${lang}\n${text}\n\`\`\`\n\n`;
    },
  });

  // 保留表格
  turndown.addRule("table", {
    filter: "table",
    replacement: (content, node) => {
      const rows = node.querySelectorAll("tr");
      if (rows.length === 0) return content;

      const result = [];
      for (let i = 0; i < rows.length; i++) {
        const cells = rows[i].querySelectorAll("th, td");
        const cellTexts = Array.from(cells).map((c) =>
          c.textContent.trim().replace(/\|/g, "\\|")
        );
        result.push("| " + cellTexts.join(" | ") + " |");
        if (i === 0) {
          result.push("| " + cellTexts.map(() => "---").join(" | ") + " |");
        }
      }
      return "\n\n" + result.join("\n") + "\n\n";
    },
  });

  let markdown = turndown.turndown(extractResult.html);

  // 如果 Readability 输出中没有 H1，补上页面标题
  if (!extractResult.hasH1 && extractResult.title) {
    markdown = `# ${extractResult.title}\n\n${markdown}`;
  }

  return markdown;
}

// --- U3: 图片评分与过滤 ---

const NEGATIVE_SIGNALS = {
  urlPatterns: ["/avatar/", "/logo/", "/icon/", "/ad/", "/ad-", "/banner/"],
  // alt 为空不算负面信号：大量正常站点（如微信文章）正文图无 alt，
  // 真正的无用图（头像/logo/图标）有 URL/class/尺寸信号兜底
  altEmpty: false,
  altPatterns: ["logo", "icon", "avatar", "advertisement", "广告"],
  classPatterns: ["icon", "avatar", "logo", "decoration", "ad-"],
};

const POSITIVE_SIGNALS = {
  altMinLength: 10,
  positionThreshold: 0.3, // 文章前 30%
};

function scoreImage(imgTag, htmlContent) {
  const urlMatch = imgTag.match(/src=["']([^"']+)["']/);
  const altMatch = imgTag.match(/alt=["']([^"']*)["']/);
  const classMatch = imgTag.match(/class=["']([^"']*)["']/);
  const widthMatch = imgTag.match(/width=["']?(\d+)["']?/);
  const heightMatch = imgTag.match(/height=["']?(\d+)["']?/);

  const imgUrl = urlMatch ? urlMatch[1] : "";
  const alt = altMatch ? altMatch[1] : "";
  const cssClass = classMatch ? classMatch[1] : "";
  const width = widthMatch ? parseInt(widthMatch[1], 10) : null;
  const height = heightMatch ? parseInt(heightMatch[1], 10) : null;

  let negativeCount = 0;
  const reasons = [];

  // 负面信号
  if (NEGATIVE_SIGNALS.urlPatterns.some((p) => imgUrl.includes(p))) {
    negativeCount++;
    reasons.push("URL 含无用模式");
  }

  if (NEGATIVE_SIGNALS.altEmpty && alt === "") {
    negativeCount++;
    reasons.push("alt 为空");
  }

  if (
    NEGATIVE_SIGNALS.altPatterns.some((p) =>
      alt.toLowerCase().includes(p.toLowerCase())
    )
  ) {
    negativeCount++;
    reasons.push(`alt 含 "${NEGATIVE_SIGNALS.altPatterns.find((p) => alt.toLowerCase().includes(p.toLowerCase()))}"`);
  }

  if (
    NEGATIVE_SIGNALS.classPatterns.some((p) =>
      cssClass.toLowerCase().includes(p.toLowerCase())
    )
  ) {
    negativeCount++;
    reasons.push("CSS class 含无用模式");
  }

  if (width !== null && width < 50) {
    negativeCount += 2;
    reasons.push(`尺寸过小 (${width}px)`);
  } else if (height !== null && height < 50) {
    negativeCount += 2;
    reasons.push(`尺寸过小 (${height}px)`);
  } else if (width !== null && width < 100) {
    negativeCount++;
    reasons.push(`尺寸较小 (${width}px)`);
  } else if (height !== null && height < 100) {
    negativeCount++;
    reasons.push(`尺寸较小 (${height}px)`);
  }

  // 第一阶段：≥2 负面信号直接丢弃
  if (negativeCount >= threshold) {
    return { url: imgUrl, alt, negativeCount, reasons, keep: false };
  }

  // 第二阶段：1 条负面信号时，正面信号作为 tiebreaker
  if (negativeCount === 1) {
    let hasPositive = false;

    if (alt.length >= POSITIVE_SIGNALS.altMinLength) {
      hasPositive = true;
    }

    // 检查位置（图片在文章前 30%）：markdown 图片拿不到原 img 标签，
    // 用图片 URL 定位（imgTag 在 markdown 里始终 indexOf = -1，此 tiebreaker 曾失效）
    const imgIndex = htmlContent.indexOf(imgTag) >= 0
      ? htmlContent.indexOf(imgTag)
      : htmlContent.indexOf(imgUrl);
    if (imgIndex >= 0 && imgIndex < htmlContent.length * POSITIVE_SIGNALS.positionThreshold) {
      hasPositive = true;
    }

    if (hasPositive) {
      return { url: imgUrl, alt, negativeCount, reasons, keep: true };
    }
    return { url: imgUrl, alt, negativeCount, reasons, keep: false };
  }

  // 0 条负面信号，保留
  return { url: imgUrl, alt, negativeCount, reasons, keep: true };
}

function filterImages(markdown, options) {
  if (options.keepAll) {
    return { markdown, filtered: [] };
  }

  const imgRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
  const htmlImgRegex = /<img[^>]+>/gi;
  const filtered = [];
  let result = markdown;

  // 处理 markdown 格式的图片
  const mdMatches = [...markdown.matchAll(imgRegex)];
  for (const match of mdMatches) {
    const fullTag = match[0];
    const alt = match[1];
    const src = match[2];
    const fakeTag = `<img src="${src}" alt="${alt}">`;
    const score = scoreImage(fakeTag, markdown);

    if (!score.keep) {
      result = result.replace(fullTag, "");
      filtered.push({ url: src, alt, reasons: score.reasons });
      console.error(
        `🖼️ 过滤图片: ${src} (原因: ${score.reasons.join(", ")})`
      );
    }
  }

  // 处理 HTML 格式的图片
  const htmlMatches = [...markdown.matchAll(htmlImgRegex)];
  for (const match of htmlMatches) {
    const fullTag = match[0];
    const score = scoreImage(fullTag, markdown);

    if (!score.keep) {
      result = result.replace(fullTag, "");
      const srcMatch = fullTag.match(/src=["']([^"']+)["']/);
      const altMatch = fullTag.match(/alt=["']([^"']*)["']/);
      filtered.push({
        url: srcMatch ? srcMatch[1] : "",
        alt: altMatch ? altMatch[1] : "",
        reasons: score.reasons,
      });
      console.error(
        `🖼️ 过滤图片: ${srcMatch ? srcMatch[1] : ""} (原因: ${score.reasons.join(", ")})`
      );
    }
  }

  // 清理多余空行
  result = result.replace(/\n{3,}/g, "\n\n").trim() + "\n";

  return { markdown: result, filtered };
}

// --- U3.5: 图片可达性校验 ---
// 保留的图片只带链接不下载，但链接要能访问——HEAD 探测（部分站点拒绝
// HEAD 时回退 GET 并在收到响应头后立刻中断），失败的从正文剔除。

const IMG_CHECK = { maxImages: 30, concurrency: 5, timeoutMs: 5000 };

async function checkImageUrl(src) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), IMG_CHECK.timeoutMs);
  try {
    let res = await fetch(src, {
      method: "HEAD",
      signal: ctrl.signal,
      headers: { "User-Agent": "Mozilla/5.0", Referer: src },
      redirect: "follow",
    });
    if (res.status === 405 || res.status === 501) {
      // 服务器不支持 HEAD → GET 探测
      const ctrl2 = new AbortController();
      setTimeout(() => ctrl2.abort(), IMG_CHECK.timeoutMs);
      res = await fetch(src, {
        method: "GET",
        signal: ctrl2.signal,
        headers: { "User-Agent": "Mozilla/5.0", Referer: src },
        redirect: "follow",
      });
      res.body?.cancel().catch(() => {});
    }
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function verifyImageLinks(markdown) {
  const imgRegex = /!\[([^\]]*)\]\((\s*<[^>]+>\s*|[^)\s]+)[^)]*\)/g;
  const seen = new Map(); // url → ok
  let m;
  while ((m = imgRegex.exec(markdown))) {
    let u = m[2].trim();
    if (u.startsWith("<")) u = u.slice(1, -1);
    if (/^https?:\/\//.test(u) && !seen.has(u)) seen.set(u, null);
  }
  const urls = [...seen.keys()].slice(0, IMG_CHECK.maxImages);
  let idx = 0;
  async function worker() {
    while (idx < urls.length) {
      const u = urls[idx++];
      seen.set(u, await checkImageUrl(u));
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(IMG_CHECK.concurrency, urls.length) }, worker)
  );

  let result = markdown;
  for (const [u, ok] of seen) {
    if (ok === false) {
      result = result.replace(new RegExp(`!\\[[^\\]]*\\]\\([^)]*${u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^)]*\\)\\s*\n?`, "g"), "");
      console.error(`🖼️ 剔除不可访问图片: ${u.slice(0, 100)}`);
    }
  }
  result = result.replace(/\n{3,}/g, "\n\n").trim() + "\n";
  return result;
}

// --- U4: 输出 ---

function outputResult(markdown) {
  process.stdout.write(markdown);

  if (outputFile) {
    mkdirSync(dirname(outputFile), { recursive: true });
    writeFileSync(outputFile, markdown, "utf8");
    console.error(`✅ 已写入: ${outputFile}`);
  }
}

// --- 主流程 ---

async function main() {
  try {
    console.error(`🔄 正在抓取: ${url}`);

    // 抓取页面
    const { page, browser } = await fetchPage(url, timeout);

    // 自动滚动触发懒加载
    console.error("📜 自动滚动中...");
    await autoScroll(page);

    // 点击展开全文按钮
    console.error("🔍 检测展开按钮...");
    await expandContent(page);

    // 提取正文
    console.error("📖 提取正文...");
    const extractResult = await extractContent(page);

    // 转换为 Markdown
    const markdown = htmlToMarkdown(extractResult);

    await browser.close();

    // 图片过滤
    console.error("🖼️ 图片过滤中...");
    const { markdown: filtered } = filterImages(markdown, {
      keepAll,
      threshold,
    });

    // 图片可达性校验（--no-img-check 跳过）
    let finalMd = filtered;
    if (!args.includes("--no-img-check")) {
      console.error("🔗 校验图片链接可达性...");
      finalMd = await verifyImageLinks(finalMd);
    }

    // 输出
    outputResult(finalMd);

    console.error("✅ 抓取完成");
  } catch (err) {
    console.error(`❌ 错误: ${err.message}`);
    process.exit(1);
  }
}

main();
