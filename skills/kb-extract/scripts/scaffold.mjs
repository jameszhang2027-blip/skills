#!/usr/bin/env node

/**
 * scaffold.mjs — 生成带 frontmatter 的源文件
 * 替代 templates/source-article.md 和 templates/source-note.md
 *
 * 用法: node skills/kb-extract/scripts/scaffold.mjs --type article --title "标题" --output path/to/file.md [--source-url https://...]
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const args = process.argv.slice(2);
function getArg(name) {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const type = getArg("type");
const title = getArg("title");
const output = getArg("output");
const sourceUrl = getArg("source-url") || "";

if (!type || !title || !output) {
  console.error("用法: scaffold.mjs --type <article|note> --title <标题> --output <路径> [--source-url <URL>]");
  process.exit(1);
}

if (!["article", "note"].includes(type)) {
  console.error(`无效的 type: "${type}"，有效值: article, note`);
  process.exit(1);
}

const now = new Date();
const date = now.toISOString().split("T")[0];
const timestamp = now.toISOString();

const frontmatter = [
  "---",
  `title: "${title.replace(/"/g, '\\"')}"`,
  "tags: []",
  "topic: \"\"",
  `type: ${type}`,
  "status: extracted",
  `created: ${date}`,
  `status_updated: ${timestamp}`,
  `source_url: "${sourceUrl}"`,
  "author: \"\"",
  "published_date: \"\"",
  "language: zh",
  "word_count: 0",
  "images: []",
  "---",
].join("\n");

const body = `\n# ${title}\n\n`;

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, frontmatter + body, "utf8");
console.log(`✅ 已生成: ${output}`);
