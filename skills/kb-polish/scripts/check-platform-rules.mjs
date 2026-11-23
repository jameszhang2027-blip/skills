#!/usr/bin/env node
/**
 * check-platform-rules.mjs — 文章合规校验
 *
 * 用途：在 polish.mjs 推送前自动检查 output/*.md 是否符合 platform-rules.md
 *      和 CLAUDE.md「写作偏好」段的所有规则。
 *
 * 用法：
 *   node skills/kb-polish/scripts/check-platform-rules.mjs <markdown_file>
 *   # 退出码 0 = 通过，1 = 有违规
 *
 * 检查项：
 *   - 标题 ≤ 30 字
 *   - 字数 1200-1800（三平台通用版区间）
 *   - 无绝对化用语（最好/最佳/100%/绝对/顶级/独一无二/国家级）
 *   - 无诱导性话术（不转不是中国人/转发保平安/加微信/扫码）
 *   - 无外链 https?://
 *   - 正文不含「全平台同名」（CLAUDE.md 写作偏好）
 *   - 正文不含「本文由 AI 辅助创作」（AIGC 应在 frontmatter，不在正文）
 *   - 至少 3 张配图
 *   - AIGC 标注（frontmatter.ai_generated == true）
 */

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import matter from "gray-matter";

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const args = process.argv.slice(2);
const target = args[0];

if (!target) {
  console.error("用法: check-platform-rules.mjs <output/*.md>");
  process.exit(1);
}

if (!existsSync(target)) {
  console.error(`✗ 文件不存在: ${target}`);
  process.exit(1);
}

const raw = await readFile(target, "utf-8");
const { data, content } = matter(raw);

const issues = [];
const warnings = [];

// === 1. 标题长度 ===
const title = data.title || "";
if (!title) {
  issues.push("frontmatter.title 缺失");
} else if (title.length > 30) {
  issues.push(`标题 ${title.length} 字，超过 30 字限制`);
}

// === 2. 字数区间 ===
// 只统计正文（去掉 frontmatter）的字符数
const bodyText = content.replace(/<!--[\s\S]*?-->/g, "").replace(/!\[[^\]]*\]\([^)]+\)/g, "");
const wordCount = bodyText.replace(/\s+/g, "").length;
if (wordCount < 1200 || wordCount > 1800) {
  warnings.push(`字数 ${wordCount} 不在 1200-1800 三平台通用版区间（微信可放宽到 2500-3000）`);
}

// === 3. 绝对化用语 ===
// 子串匹配：宁可误报不漏报；用 markdown code span 排除技术引用
const codeSpanRe = /`[^`]+`/g;
const stripped = content.replace(codeSpanRe, "");
const absoluteTerms = [
  "最好", "最佳", "顶级", "独一无二", "全网最低", "国家级",
  "100%有效", "绝对", "肯定是", "保证有效", "保证赚钱",
];
for (const term of absoluteTerms) {
  if (stripped.includes(term)) {
    issues.push(`正文含绝对化用语「${term}」（广告法红线）`);
  }
}
// 第一：要求后跟名词（"第一名""第一位"等），但要排除"第一"作为顺序词
if (/第一名|第一位|第一的|第一是|第一要/.test(stripped)) {
  issues.push("正文含「第一」作绝对化用语（广告法红线）");
}

// === 4. 诱导性话术 ===
const baitTerms = [
  "不转不是中国人", "转发保平安", "关注抽iPhone", "扫码领取", "加微信",
];
for (const term of baitTerms) {
  if (content.includes(term)) {
    issues.push(`正文含诱导性话术「${term}」`);
  }
}

// === 5. 外链（按平台分流） ===
const linkRegex = /https?:\/\/[^\s)>\]]+/g;
const links = content.match(linkRegex) || [];
// 排除图片路径（output/* 下的相对路径不会有 http）
const externalLinks = links.filter((l) => !l.includes("mmbiz.qpic.cn") && !l.includes("mmbiz.qlogo.cn"));
if (externalLinks.length > 0) {
  // 按 target_platforms 分流：
  //   - 含 wechat → block（wechat 公众号硬限制 errcode 45009/45166）
  //   - 仅 juejin/其他 → warning（掘金支持外链）
  //   - universal（无 target_platforms）→ block（默认 strict）
  const targets = Array.isArray(data.target_platforms) ? data.target_platforms : [];
  const targetsWechat = targets.includes("wechat");
  const targetsOnlyNonWechat = targets.length > 0 && !targetsWechat;

  if (process.env.KB_POLISH_ALLOW_EXTERNAL_LINKS === "1") {
    warnings.push(`正文含 ${externalLinks.length} 个外链（KB_POLISH_ALLOW_EXTERNAL_LINKS=1 已绕过）`);
  } else if (targetsOnlyNonWechat) {
    // 目标平台不包含 wechat（如纯 juejin）→ 掘金支持外链，只 warning
    warnings.push(`正文含 ${externalLinks.length} 个外链（目标平台 ${targets.join("/")} 支持外链，不 block）`);
  } else {
    // 含 wechat 或 universal（默认）→ block
    const targetDesc = targetsWechat ? `（target 含 wechat）` : "（默认 universal）";
    issues.push(`正文含 ${externalLinks.length} 个外链${targetDesc}（wechat 公众号禁止外链；用 KB_POLISH_ALLOW_EXTERNAL_LINKS=1 绕过）: ${externalLinks.slice(0, 3).join(", ")}`);
  }
}

// === 5b. IMAGE 占位符未替换（block） ===
// `<!-- IMAGE: ... -->` 是 polish 流程的"待生成图占位符"——
// 出现意味着图片没生成（通常是 --skip-images 跑过但没补生成）。
// wechat 端会以 errcode 45166 "invalid content" 拒收。
const imageComments = content.match(/<!--\s*IMAGE:[^>]*-->/g) || [];
if (imageComments.length > 0) {
  issues.push(`正文含 ${imageComments.length} 个未替换的 IMAGE 占位符（wechat 拒收 errcode 45166）。修法：跑完整 polish（不要用 --skip-images），让占位符替换为 <img> 标签`);
}

// === 6. CLAUDE.md 写作偏好：禁用"全平台同名" ===
if (content.includes("全平台同名")) {
  issues.push(`正文含「全平台同名」（CLAUDE.md 写作偏好禁止）`);
}

// === 7. CLAUDE.md 写作偏好：禁用正文 AIGC 签名 ===
if (content.match(/本文由\s*AI\s*辅助创作/) || content.match(/本文由人工智能/) || content.match(/AI\s*生成/)) {
  issues.push(`正文含 AIGC 签名（AIGC 应在 frontmatter.ai_generated 标记，不在正文显式）`);
}

// === 8. 配图数量 ===
const images = data.images || [];
const imageCount = images.length;
if (imageCount < 3) {
  warnings.push(`配图 ${imageCount} 张 < 3 张（小红书必须 3+）`);
}

// === 9. AIGC 标注 ===
if (data.ai_generated !== true) {
  issues.push(`frontmatter.ai_generated != true（违反 2025 各平台 AIGC 标注要求）`);
}

// === 10. rewrite_intensity 合法值 ===
const validIntensities = ["verbatim", "light", "medium", "heavy"];
if (data.rewrite_intensity && !validIntensities.includes(data.rewrite_intensity)) {
  issues.push(`frontmatter.rewrite_intensity="${data.rewrite_intensity}" 不合法（应为 ${validIntensities.join("/")}）`);
}

// === 输出结果 ===

console.log(`\n=== check-platform-rules: ${basename(target)} ===\n`);

if (issues.length === 0 && warnings.length === 0) {
  console.log("✓ 全部通过（0 issues, 0 warnings）");
  process.exit(0);
}

if (issues.length > 0) {
  console.log(`✗ ${issues.length} 项违规（必须修复）:`);
  for (const i of issues) {
    console.log(`  - ${i}`);
  }
}

if (warnings.length > 0) {
  console.log(`\n⚠ ${warnings.length} 项警告（建议修复）:`);
  for (const w of warnings) {
    console.log(`  - ${w}`);
  }
}

console.log("");
process.exit(issues.length > 0 ? 1 : 0);
