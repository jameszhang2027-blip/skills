/**
 * frontmatter.mjs — YAML frontmatter 解析与生成
 *
 * 基于 gray-matter（kbase 已有依赖）。
 * 设计原则：
 *   - 一致的 parse/stringify 接口
 *   - 显式 schema（REQUIRED_FIELDS）防止遗漏
 *   - 顺序保留（保留字符串顺序用于 diff 友好）
 */

import matter from "gray-matter";

/**
 * 只表示"日期"（不含时间）的字段：归一为 YYYY-MM-DD
 * 其余字段遇到 Date（如 status_updated）按 ISO 时间戳处理
 */
const DATE_ONLY_FIELDS = new Set(["created", "published_date", "date"]);

/** Date.prototype.toString() 形态（"Wed Sep 16 2026 08:00:00 GMT+0800 ..."）的识别 */
const DATE_TOSTRING_RX = /(?:GMT[+-]\d{4}|UTC\b)|^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4} /;

/** 按本地时区格式化 YYYY-MM-DD（UTC 零点与本地零点两种来源都不跨日） */
function localDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 单个值 → 规范日期字符串；无法识别时原样返回 */
function normalizeDateValue(field, v) {
  if (v instanceof Date) {
    return DATE_ONLY_FIELDS.has(field) ? localDateStr(v) : v.toISOString();
  }
  if (typeof v !== "string") return v;
  if (DATE_ONLY_FIELDS.has(field) && DATE_TOSTRING_RX.test(v)) {
    const d = new Date(v);
    return isNaN(d) ? v : localDateStr(d);
  }
  return v;
}

/**
 * 归一 frontmatter 中的日期字段
 * js-yaml 会把未加引号的 `created: 2026-09-16` 解析成 Date 对象，
 * 直接 stringify 回写会变成 "2026-09-16T00:00:00.000Z" 或
 * "Wed Sep 16 2026 08:00:00 GMT+0800 (...)" —— 这里统一还原为规范字符串。
 */
function normalizeDates(data) {
  for (const k of Object.keys(data)) {
    const v = data[k];
    if (Array.isArray(v)) {
      data[k] = v.map((item) => (item && typeof item === "object" ? item : normalizeDateValue(k, item)));
    } else if (v && typeof v === "object" && !(v instanceof Date)) {
      continue; // 嵌套对象（images 等）不动
    } else {
      data[k] = normalizeDateValue(k, v);
    }
  }
  return data;
}

/**
 * 解析 markdown 文件内容为 { data, content }
 * @param {string} raw 文件全文
 * @returns {{ data: Record<string, any>, content: string }}
 */
export function parse(raw) {
  const parsed = matter(raw);
  return { data: normalizeDates(parsed.data || {}), content: parsed.content || "" };
}

/**
 * 从文件路径读取并解析
 * @param {string} filePath
 * @returns {Promise<{ data: Record<string, any>, content: string }>}
 */
export async function readFile(filePath) {
  const { readFile: read } = await import("node:fs/promises");
  const raw = await read(filePath, "utf-8");
  return parse(raw);
}

/**
 * 序列化 data + content 回 markdown 文本
 * @param {Record<string, any>} data
 * @param {string} content
 * @returns {string}
 */
export function stringify(data, content) {
  // 出口再归一一次：即使调用方从别处拿到含 Date 的 data 也不会写坏
  return matter.stringify(content || "", normalizeDates({ ...(data || {}) }));
}

/**
 * 校验必填字段（types: "required" | "optional"）
 * @param {Record<string, any>} data
 * @param {string[]} requiredFields
 * @returns {{ ok: boolean, missing: string[] }}
 */
export function validateRequired(data, requiredFields) {
  const missing = requiredFields.filter((f) => !(f in data) || data[f] === "" || data[f] === null);
  return { ok: missing.length === 0, missing };
}

/**
 * 计算下一个序号（NNN），扫描目录
 * @param {string} dirPath output/ 目录
 * @param {import("node:fs/promises")} fsPromises
 * @returns {Promise<number>} 下一个 NNN（3 位整数）
 */
export async function nextSeq(dirPath) {
  const { readdir } = await import("node:fs/promises");
  const { join } = await import("node:path");
  let maxSeq = 0;
  try {
    const files = await readdir(dirPath);
    for (const f of files) {
      const m = f.match(/^(\d{3,})-[\w-]+\.md$/);
      if (m) {
        const seq = parseInt(m[1], 10);
        if (seq > maxSeq) maxSeq = seq;
      }
    }
  } catch (e) {
    // 目录不存在
    return 1;
  }
  return maxSeq + 1;
}

/**
 * kebab-case slug 转换（保留中英文 + hyphen）
 * @param {string} title
 * @returns {string}
 */
export function toSlug(title) {
  const ascii = (title || "")
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (ascii.length >= 4) return ascii.slice(0, 60);
  // 中文标题的 fallback：取首 8 字 + 随机数
  const cnMatch = title.match(/[一-龥]+/g);
  const hint = cnMatch ? cnMatch.join("").slice(0, 12) : "post";
  return hint;
}
