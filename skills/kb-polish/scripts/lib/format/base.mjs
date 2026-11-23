/**
 * format/base.mjs — 核心排版引擎 (marked v18 适配版, walkTokens 策略)
 *
 * 设计：
 *   1. walkTokens 阶段遍历每个 token，给它附加 _html（pre-rendered 样式化 HTML）
 *   2. 简单 renderer 返回 token._html
 *   3. 这样 list/blockquote/嵌套 paragraph 等包含 children token 的情况也能正确处理
 *      （因为 marked 默认先 walk children，再 walk parent）
 */

import { Marked, Parser, Lexer } from "marked";
import { flattenStyle, escapeHtml, escapeAttr, wrapperStyle } from "./inline-styles.mjs";

/**
 * styles dict + darkmode → HTML 属性的 helper
 */
function stylesToAttrs(styles, darkOverrides) {
  if (!styles && !darkOverrides) return "";
  const parts = [];
  if (styles && Object.keys(styles).length) {
    const flat = flattenStyle(styles);
    if (flat) parts.push(`style="${flat}"`);
  }
  if (darkOverrides) {
    for (const [k, v] of Object.entries(darkOverrides)) {
      if (v === null || v === undefined || v === "") continue;
      if (k === "bgcolor") parts.push(`data-darkmode-bgcolor="${escapeAttr(v)}"`);
      else if (k === "color") parts.push(`data-darkmode-color="${escapeAttr(v)}"`);
    }
  }
  return parts.join(" ");
}

/**
 * 把 styles dict 应用到 HTML 字符串上 —— 给已渲染好的 inline HTML（如 <em>foo</em>）
 * 套上主题样式。如果直接 wrap 在外层（不修改内部 <em>），那 <em> 会是默认浏览器样式。
 *
 * 简化策略：把样式应用到最外层 wrapper，内部 inline tags（如 <strong><em>）也各自带样式，
 * 实际 inline 部分由 marked 解析时已经用我的 inline renderer 处理过。
 */

export function render(markdown, theme) {
  const styles = theme.styles || {};
  const dark = theme.dark_mode || {};

  const m = new Marked({ gfm: true, breaks: false });

  // === Inline renderer: 处理 marked 解析出的 inline tokens (strong/em/codespan/link/image) ===
  const inlineRenderer = {
    strong(token) {
      return `<strong ${stylesToAttrs(styles.strong)}>${token.text || ""}</strong>`;
    },
    em(token) {
      return `<em ${stylesToAttrs(styles.em)}>${token.text || ""}</em>`;
    },
    codespan(token) {
      return `<code ${stylesToAttrs(styles.code, dark.code)}>${escapeHtml(token.text || "")}</code>`;
    },
    link(token) {
      const href = escapeAttr(token.href || "#");
      const titleAttr = token.title ? ` title="${escapeAttr(token.title)}"` : "";
      return `<a ${stylesToAttrs(styles.a)} href="${href}"${titleAttr} target="_blank" rel="noopener noreferrer">${token.text || ""}</a>`;
    },
    image(token) {
      const wrapStyle = styles.img_wrapper || {};
      const imgStyle = styles.img || {};
      const alt = escapeAttr(token.text || "");
      const src = escapeAttr(token.href || "");
      const titleAttr = token.title ? ` title="${escapeAttr(token.title)}"` : "";
      return `<section ${stylesToAttrs(wrapStyle, dark.img_wrapper)}>` +
        `<img ${stylesToAttrs(imgStyle)} alt="${alt}"${titleAttr} src="${src}" />` +
        `</section>`;
    },
    br() {
      return `<br />`;
    },
    del(token) {
      return `<del>${token.text || ""}</del>`;
    },
    text(token) {
      // marked v18: text token 的 tokens 子数组包含嵌套 inline (strong/em/codespan/...)
      // 必须递归处理
      if (token.tokens && token.tokens.length) {
        return inlineParser.parseInline(token.tokens);
      }
      return escapeHtml(token.text || "");
    },
    html(token) {
      return token.text || "";
    },
  };

  const inlineParser = new Parser({ renderer: inlineRenderer });

  // === Block-level: walkTokens 阶段预渲染 ===
  m.use({
    walkTokens(token) {
      // 注意：marked 默认 post-order（先 children 再 parent），所以等子 token._html 已填充好
      // ⚠️ marked v18 的 walkTokens 不会自动遍历 token.items（GFM list 特有字段）
      // → 我们直接在 list case 里手动处理 items（不用依赖 list_item 已 set _html）

      switch (token.type) {
        case "heading": {
          const depth = token.depth || 1;
          const tagName = `h${depth}`;
          token._html = `<${tagName} ${stylesToAttrs(styles[tagName], dark[tagName])}>${inlineParser.parseInline(token.tokens || [])}</${tagName}>`;
          break;
        }
        case "paragraph": {
          token._html = `<p ${stylesToAttrs(styles.p)}>${inlineParser.parseInline(token.tokens || [])}</p>`;
          break;
        }
        case "code": {
          const lang = token.lang || "";
          const label = lang ? `<span style="font-size:11px;color:#59636e">${escapeHtml(lang)}</span>` : "";
          token._html =
            `<section ${stylesToAttrs(styles.code_block)}>` +
            `<div ${stylesToAttrs(styles.code_header)}>${label}</div>` +
            `<pre ${stylesToAttrs(styles.pre, dark.pre)}><code class="language-${escapeAttr(lang)}">${escapeHtml(token.text || "")}</code></pre>` +
            `</section>`;
          break;
        }
        case "blockquote": {
          // ⚠️ marked v18 walkTokens 顺序是 parent-first（blockquote → paragraph → text），
          // 子 paragraph 的 _html 还没填充。直接用 inlineParser 处理子段落文本。
          const inner = (token.tokens || [])
            .map((t) => {
              if (t.type === "paragraph" || t.type === "heading") {
                return inlineParser.parseInline(t.tokens || []);
              }
              if (t.type === "code") {
                return `<pre><code>${escapeHtml(t.text || "")}</code></pre>`;
              }
              return t._html || "";
            })
            .join("");
          token._html = `<blockquote ${stylesToAttrs(styles.blockquote, dark.blockquote)}>${inner}</blockquote>`;
          break;
        }
        case "list": {
          // ⚠️ marked v18 walkTokens 不递归 token.items；直接在这里处理每个 list_item
          const ordered = !!token.ordered;
          const wrapStyle = styles.list_wrapper || {};
          const startAttr = ordered && token.start && token.start !== 1 ? ` start="${token.start}"` : "";
          const items = (token.items || []).map((item) => {
            const inner = inlineParser.parseInline(item.tokens || []);
            const checkedAttr = item.checked !== undefined ? ` data-checked="${item.checked}"` : "";
            return `<li${checkedAttr}>${inner}</li>`;
          }).join("");
          const tag = ordered ? "ol" : "ul";
          token._html = `<${tag} ${stylesToAttrs(wrapStyle)}${startAttr}>${items}</${tag}>`;
          break;
        }
        case "listitem":
        case "list_item": {
          // 兜底：list 已处理 items；但万一外面 list 不走，这里也支持
          const inner = inlineParser.parseInline(token.tokens || []);
          const checkedAttr = token.checked !== undefined ? ` data-checked="${token.checked}"` : "";
          token._html = `<li${checkedAttr}>${inner}</li>`;
          break;
        }
        case "hr": {
          token._html = `<hr ${stylesToAttrs(styles.hr)} />`;
          break;
        }
        case "table": {
          // 单元格内容走 inlineParser，保留 strong/em/code/link 样式
          let headerHtml = "<tr>";
          for (const cell of token.header) {
            const align = cell.align ? `;text-align:${cell.align}` : "";
            const baseStyle = flattenStyle(styles.th || {});
            const inner = cell.tokens && cell.tokens.length
              ? inlineParser.parseInline(cell.tokens)
              : escapeHtml(cell.text || "");
            headerHtml += `<th style="${baseStyle}${align}" ${stylesToAttrs({}, dark.th)}>${inner}</th>`;
          }
          headerHtml += "</tr>";
          let bodyHtml = "";
          for (const row of token.rows) {
            bodyHtml += "<tr>";
            for (let i = 0; i < row.length; i++) {
              const cell = row[i];
              const headerCell = token.header[i];
              const align = headerCell && headerCell.align ? `;text-align:${headerCell.align}` : "";
              const baseStyle = flattenStyle(styles.td || {});
              const inner = cell.tokens && cell.tokens.length
                ? inlineParser.parseInline(cell.tokens)
                : escapeHtml(cell.text || "");
              bodyHtml += `<td style="${baseStyle}${align}">${inner}</td>`;
            }
            bodyHtml += "</tr>";
          }
          token._html = `<table ${stylesToAttrs(styles.table, dark.table)}>${headerHtml}${bodyHtml}</table>`;
          break;
        }
        case "html": {
          token._html = token.text || "";
          break;
        }
        case "space": {
          token._html = "";
          break;
        }
        default:
          // 未知 token 类型，尝试 fallback
          if (token.tokens && token.tokens.length) {
            token._html = (token.tokens || []).map((t) => t._html || "").join("");
          } else if (token.text) {
            token._html = escapeHtml(token.text);
          }
      }
    },
  });

  // === Block renderer: 简单返回 _html ===
  const blockRenderer = {};
  for (const t of ["heading", "paragraph", "code", "blockquote", "list", "listitem", "hr", "table", "html", "space"]) {
    blockRenderer[t] = (token) => token._html || "";
  }
  m.use({ renderer: blockRenderer });

  const bodyHtml = m.parse(markdown || "");
  return wrapHTML(bodyHtml, theme);
}

function wrapHTML(bodyHtml, theme) {
  const wrapper = theme.styles?.wrapper || {};
  const darkWrapper = theme.dark_mode?.wrapper || {};
  return `<section ${stylesToAttrs(wrapper, darkWrapper)}>${bodyHtml}</section>`;
}

export async function loadTheme(name) {
  // normalize：去掉用户可能误传的 .mjs 后缀
  const normalized = name.replace(/\.mjs$/, "");
  const url = new URL(`../../../themes/${normalized}.mjs`, import.meta.url);
  try {
    const mod = await import(url);
    return mod.default || mod;
  } catch (e) {
    if (e.code === "ERR_MODULE_NOT_FOUND") {
      const available = await listThemes();
      throw new Error(
        `主题 '${name}' 不存在。可用主题（${available.length}）: ${available.slice(0, 10).join(", ")}...`
      );
    }
    throw e;
  }
}

export async function listThemes() {
  const { readdir } = await import("node:fs/promises");
  const url = new URL("../../../themes/", import.meta.url);
  try {
    const files = await readdir(url);
    return files
      .filter((f) => f.endsWith(".mjs"))
      .map((f) => f.replace(/\.mjs$/, ""))
      .sort();
  } catch {
    return [];
  }
}

/**
 * renderMarkdown — 把 markdown 字符串做简单 normalize，输出干净的 md
 *
 * 用途：juejin publisher 写 md 文件时使用
 *
 * 重要说明：
 *   - 源 markdown 已经是 kb-polish Step 4 处理过的（图片已下载到本地/已是公网 URL）
 *   - 掘金编辑器自带样式，不需要"渲染"成 HTML
 *   - marked v18 **不支持**从 tokens 反推 md（Parser.parse(tokens) 不存在）
 *   - 本函数做轻量 normalize：trim 行尾空格、合并连续空行
 *
 * 如果未来掘金需要"主题化 md"（如自定义标题前缀），扩展点在这里加。
 *
 * @param {string} markdown
 * @returns {string} md 字符串
 */
export function renderMarkdown(markdown) {
  if (!markdown) return "";
  return markdown
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, "")) // trim 行尾空格
    .join("\n")
    .replace(/\n{3,}/g, "\n\n") // 合并 3+ 连续空行
    .trim() + "\n";
}
