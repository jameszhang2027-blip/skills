#!/usr/bin/env node
/**
 * prepare-raw-source.mjs — 原始文章 → sources/<topic>/NNN-<slug>.md
 *
 * 用途：把纯文本原始文章（无 frontmatter、可能没有 markdown 结构）转成符合
 * CLAUDE.md 规范的 sources/<topic>/NNN-<slug>.md（status: extracted）。
 *
 * 这是 kb-extract 在「粘贴文本」输入场景下的辅助脚本，对应 SKILL.md
 * Step 4-6 的 deterministic 部分（推断文件名 + 写文件）。Step 1-3
 * （推断 title/topic/tags/images）由 Claude 完成。
 *
 * 用法（典型由 /kb-orchestrate skill 在 Claude 端调用）：
 *   node prepare-raw-source.mjs \
 *     --title "孩子最烦"下命令"" \
 *     --topic parenting \
 *     --tags "parenting,family-communication" \
 *     --body-file /tmp/article.txt \
 *     [--slug <slug>] [--source-url <url>] [--language <zh|en>]
 *
 * 必需参数：--title, --topic, --body-file
 *
 * 退出码：0 成功；1 参数错误；2 写文件失败
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// === 1. 解析 CLI 参数 ===

const args = process.argv.slice(2);
function getArg(name) {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const title = getArg("title");
const topic = getArg("topic");
const bodyFile = getArg("body-file");
const slug = getArg("slug");
const tagsArg = getArg("tags") || "";
const sourceUrl = getArg("source-url") || "";
const language = getArg("language") || "zh";

if (!title || !topic || !bodyFile) {
  console.error(
    "用法: prepare-raw-source.mjs --title <标题> --topic <topic> --body-file <path>\n" +
      "        [--slug <slug>] [--tags <t1,t2>] [--source-url <url>] [--language <zh|en>]"
  );
  process.exit(1);
}

if (!existsSync(bodyFile)) {
  console.error(`✗ body 文件不存在: ${bodyFile}`);
  process.exit(1);
}

// === 2. 读取 body / 计算字数 / 派生 slug ===

const rawBody = await readFile(bodyFile, "utf-8");
const body = rawBody.trim().replace(/\r\n/g, "\n");
const wordCount = body.replace(/\s+/g, "").length;

function toSlug(t) {
  const ascii = t
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (ascii.length >= 4) return ascii.slice(0, 60);
  const cn = t.match(/[一-龥]+/g);
  return cn ? cn.join("").slice(0, 12) : "post";
}
const finalSlug = slug || toSlug(title);

// === 3. 拿 NNN（用本地 scan-sources.mjs）===

function nextSeq(topicName) {
  try {
    const out = execFileSync(
      "node",
      [join(__dirname, "scan-sources.mjs"), "--mode", "next-seq", "--topic", topicName],
      { encoding: "utf-8", cwd: process.cwd() }
    ).trim();
    return parseInt(out, 10) || 1;
  } catch (e) {
    console.warn(`  ⚠ scan-sources 调用失败，退化 NNN=1: ${e.message.slice(0, 80)}`);
    return 1;
  }
}

const seq = nextSeq(topic);
const seqPadded = String(seq).padStart(3, "0");
const filename = `${seqPadded}-${finalSlug}.md`;
const sourcePath = join("sources", topic, filename);

console.log("=== prepare-raw-source ===");
console.log(`  标题:     ${title}`);
console.log(`  topic:    ${topic}`);
console.log(`  slug:     ${finalSlug}`);
console.log(`  NNN:      ${seqPadded}`);
console.log(`  字数:     ${wordCount}`);
console.log(`  source:   ${sourcePath}`);

// === 4. 写 sources/<topic>/NNN-<slug>.md ===

const now = new Date();
const date = now.toISOString().split("T")[0];
const timestamp = now.toISOString();

const tags = tagsArg
  .split(",")
  .map((t) => t.trim())
  .filter(Boolean);

const sourceFrontmatter = [
  "---",
  `title: "${title.replace(/"/g, '\\"')}"`,
  `tags: [${tags.map((t) => `"${t}"`).join(", ")}]`,
  `topic: ${topic}`,
  "type: article",
  "status: extracted",
  `created: ${date}`,
  `status_updated: ${timestamp}`,
  `source_url: "${sourceUrl}"`,
  "author: \"\"",
  "published_date: \"\"",
  `language: ${language}`,
  `word_count: ${wordCount}`,
  "images: []",
  "---",
].join("\n");

// body 转 markdown 形式：保留段落结构（不强制加 # 标题 — frontmatter 已有 title）
const sourceBody = `\n${body}\n`;

await mkdir(dirname(sourcePath), { recursive: true });
await writeFile(sourcePath, sourceFrontmatter + sourceBody, "utf-8");
console.log(`  ✓ ${sourcePath}`);

// === 5. 返回 JSON 结果（让调用方拿到路径）===

const result = {
  sourcePath,
  seq: seqPadded,
  slug: finalSlug,
  topic,
  title,
  wordCount,
};
console.log("\n" + JSON.stringify(result, null, 2));
