#!/usr/bin/env node

/**
 * scan-sources.mjs — 扫描 sources/ 目录，输出已有标题和序号信息
 * 用于 kb-extract 的去重检查和文件名序号计算
 *
 * 用法:
 *   node skills/kb-extract/scripts/scan-sources.mjs --mode titles [--topic ai-ml]  → 输出 JSON [{title, file, topic}]
 *   node skills/kb-extract/scripts/scan-sources.mjs --mode next-seq --topic ai-ml → 输出下一个可用序号
 */

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import matter from "gray-matter";

const args = process.argv.slice(2);
function getArg(name) {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const mode = getArg("mode");
const topicFilter = getArg("topic");

if (!mode || !["titles", "next-seq"].includes(mode)) {
  console.error("用法: scan-sources.mjs --mode <titles|next-seq> [--topic <topic>]");
  process.exit(1);
}

const repoRoot = process.cwd();
const sourcesDir = join(repoRoot, "sources");

if (!existsSync(sourcesDir)) {
  console.error("❌ sources/ 目录不存在");
  process.exit(1);
}

// 获取所有 topic 目录
function getTopicDirs() {
  const entries = readdirSync(sourcesDir, { withFileTypes: true });
  return entries
    .filter(e => e.isDirectory() && !e.name.startsWith("."))
    .map(e => e.name);
}

// 解析单个 md 文件的 frontmatter
function parseFile(filePath) {
  try {
    const content = readFileSync(filePath, "utf8");
    const parsed = matter(content);
    return parsed.data;
  } catch {
    return null;
  }
}

// mode: titles — 输出已有文件的标题列表（用于去重）
if (mode === "titles") {
  const results = [];
  const dirs = topicFilter ? [topicFilter] : getTopicDirs();

  for (const dir of dirs) {
    const dirPath = join(sourcesDir, dir);
    if (!existsSync(dirPath)) continue;

    const files = readdirSync(dirPath).filter(f => f.endsWith(".md") && f !== "README.md");
    for (const file of files) {
      const filePath = join(dirPath, file);
      const data = parseFile(filePath);
      if (data && data.title) {
        results.push({
          title: data.title,
          file: `sources/${dir}/${file}`,
          topic: dir
        });
      }
    }
  }

  console.log(JSON.stringify(results, null, 2));
}

// mode: next-seq — 计算下一个可用序号
if (mode === "next-seq") {
  if (!topicFilter) {
    console.error("--topic 参数在 next-seq 模式下必填");
    process.exit(1);
  }

  const dirPath = join(sourcesDir, topicFilter);
  if (!existsSync(dirPath)) {
    // 目录不存在，序号从 1 开始
    console.log("1");
    process.exit(0);
  }

  const files = readdirSync(dirPath).filter(f => f.endsWith(".md") && f !== "README.md");
  let maxSeq = 0;
  for (const file of files) {
    const match = file.match(/^(\d{3})-/);
    if (match) {
      const seq = parseInt(match[1], 10);
      if (seq > maxSeq) maxSeq = seq;
    }
  }

  console.log(String(maxSeq + 1));
}
