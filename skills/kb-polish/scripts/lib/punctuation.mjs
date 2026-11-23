/**
 * punctuation.mjs — 中英混排半角 → 全角修复
 *
 * 设计：
 *   - 仅在中文段落内替换半角 `,:;?!()"…` 为全角
 *   - 不动代码、URL、邮箱、英文段落
 *   - 检测简单启发式：替换位置周围 2 字符内有汉字 → 安全
 *
 * 与 xiaohu-wechat-format/scripts/zh_punctuation_fix.py 行为等价。
 */

// 半角符号 → 全角符号
const REPLACE_MAP = {
  ",": "，",
  ".": "。",
  ";": "；",
  ":": "：",
  "?": "？",
  "!": "！",
  "(": "（",
  ")": "）",
  "…": "…",  // 已是全角
  // 引号单独处理（需要配对检测）
};

// "X" → 「X」/'X' → 'X'（中文上下文）
const PAIR_REPLACE = {
  '"': ["「", "」"],
  "'": ["「", "」"],
};

/**
 * 检测位置 i 周围是否有中文字符（"上下文含汉字"）
 * 同时排除 markdown 语法：数字/字母 + 点号 = 有序列表编号
 */
function hasChineseContext(text, i) {
  // 前一是 ASCII 字母/数字 → 可能是 markdown 列表编号（"1.", "a)"）
  const prev = text[i - 1] || "";
  if (/[A-Za-z0-9]/.test(prev)) return false;
  // 看 i-1 到 i+1 是否含汉字
  for (let j = Math.max(0, i - 2); j <= Math.min(text.length - 1, i + 2); j++) {
    if (/[一-龥]/.test(text[j])) return true;
  }
  return false;
}

/**
 * 修复一段文字
 * @param {string} text
 * @returns {{ text: string, count: number }} 修复后 + 修复次数
 */
export function fix(text) {
  if (!text) return { text: "", count: 0 };

  // === 1. 保护 markdown 语法 ===
  // 找出所有 markdown 语法区段（图片、链接、行内代码、code fence），
  // 用 \0 占位符替换，修复完后还原
  const protectedSegments = [];
  function protect(str, pattern) {
    return str.replace(pattern, (m) => {
      const idx = protectedSegments.length;
      protectedSegments.push(m);
      return `\x00PROTECTED_${idx}\x00`;
    });
  }
  let safe = text;
  // code fence
  safe = protect(safe, /```[\s\S]*?```/g);
  // 行内代码
  safe = protect(safe, /`[^`\n]*`/g);
  // 图片 ![alt](url) — 非贪婪，alt 允许含 ) 和 (
  safe = protect(safe, /!\[[\s\S]*?\]\([^)]*\)/g);
  // 链接 [text](url) — 不带 !
  safe = protect(safe, /(?<!!)\[[\s\S]*?\]\([^)]*\)/g);
  // 自动链接 <http://...>
  safe = protect(safe, /<(?:https?:\/\/[^>]+|mailto:[^>]+)>/g);

  // === 2. 修复半角→全角 ===
  let out = "";
  let count = 0;
  for (let j = 0; j < safe.length; j++) {
    const ch = safe[j];
    const replacement = REPLACE_MAP[ch];
    if (replacement && hasChineseContext(safe, j)) {
      out += replacement;
      count++;
    } else {
      out += ch;
    }
  }

  // === 3. 还原 protected segments ===
  out = out.replace(/\x00PROTECTED_(\d+)\x00/g, (_, idx) => protectedSegments[+idx]);

  return { text: out, count };
}

/**
 * 阻断式检查：返回违规位置列表
 * @param {string} text
 * @returns {Array<{index: number, char: string, context: string}>}
 */
export function check(text) {
  if (!text) return [];
  const violations = [];
  const segments = text.split(/(```[\s\S]*?```|`[^`\n]*`|!\[[\s\S]*?\]\([^)]*\)|(?<!!)\[[\s\S]*?\]\([^)]*\))/g);
  for (const seg of segments) {
    if (!seg) continue;
    if (seg.startsWith("```") || seg.startsWith("`")) continue;
    for (let j = 0; j < seg.length; j++) {
      const ch = seg[j];
      if (REPLACE_MAP[ch] && hasChineseContext(seg, j)) {
        violations.push({
          index: j,
          char: ch,
          context: seg.slice(Math.max(0, j - 8), j + 8),
        });
      }
    }
  }
  return violations;
}

/**
 * 修复 markdown 文档（保留 frontmatter）
 * @param {string} markdown
 * @returns {{ text: string, count: number, violations: number }}
 */
export function fixMarkdown(markdown) {
  // 拆 frontmatter
  const fmMatch = markdown.match(/^---\n[\s\S]*?\n---\n/);
  const fm = fmMatch ? fmMatch[0] : "";
  const body = markdown.slice(fm.length);
  const { text, count } = fix(body);
  return { text: fm + text, count, violations: count };
}
