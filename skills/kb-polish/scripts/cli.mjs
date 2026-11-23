#!/usr/bin/env node
/**
 * cli.mjs — kb-polish dry-run shim
 *
 * 直接调 polish.mjs 并强制 --skip-publish（不推草稿箱），
 * 用于本地排版测试 / 调试。
 *
 * 用法：
 *   node skills/kb-polish/scripts/cli.mjs \
 *     --input output/004-*.md \
 *     --theme github \
 *     [--skip-images]
 *
 * 实际上等价于：
 *   node polish.mjs --input <X> --skip-publish [--skip-images]
 *
 * 保留这个 shim 是为了向后兼容早期文档（CONVENTIONS.md 提到 cli.mjs）。
 *
 * 注：raw 文本 → sources/ 的入口在 kb-extract 的 prepare-raw-source.mjs，
 * 完整流水线入口是 /kb-orchestrate（不是 cli.mjs）。
 */

import { main as polishMain } from "./polish.mjs";

const args = process.argv.slice(2);

// 如果用户没传 --skip-publish，强制加
if (!args.includes("--skip-publish")) {
  args.push("--skip-publish");
}

const inputIdx = args.indexOf("--input");
if (inputIdx === -1 || !args[inputIdx + 1]) {
  console.error("用法: cli.mjs --input <markdown 文件路径> [--theme <name>] [--skip-images]");
  process.exit(1);
}

console.log("=== kb-polish dry-run shim ===");
console.log("(等价于 polish.mjs --skip-publish，所有逻辑走 polish.mjs)");

// 复用 polish.mjs 主流程
await polishMain();
