#!/usr/bin/env node
/**
 * retry-cli.mjs — 可选 TTY 交互重试包装器
 *
 * 用途：
 *   polish.mjs 撞 IP 白名单错误（exit code 2）时，自动 readline 询问并重试。
 *   非 TTY 环境（管道 / 重定向 / 自动化工具 / Claude Code）直接透传，不做任何交互。
 *
 * 用法（必须用 `--` 分隔 retry-cli 的参数和被包装的命令）：
 *   node skills/kb-polish/scripts/retry-cli.mjs -- \
 *     node skills/kb-polish/scripts/polish.mjs --input output/xxx.md --platforms wechat
 *
 *   # 包装 preflight
 *   node skills/kb-polish/scripts/retry-cli.mjs -- \
 *     node skills/kb-polish/scripts/preflight.mjs --platform wechat
 *
 * 设计原则：
 *   - TTY 环境才交互；非 TTY（stdin 是管道 / 重定向 / Claude Code 调）完全透传
 *   - 不修改被包装命令的 stdout / stderr，只是根据 exit code 决定是否重试
 *   - 最多 3 次重试（防微信白名单风控：1 分钟 1 次 / 每月 50 次）
 *   - 重试间隔 15 秒（白名单实时生效，15s 留微信缓存余地）
 *
 * 退出码：
 *   - 透传被包装命令的 exit code（0 / 1 / 2 / ...）
 *   - 130 = 用户在 readline 阶段按 Ctrl+C
 *
 * 不适用场景（用 polish.mjs 直接调即可）：
 *   - Claude Code 调用（Claude 自己做 AskUserQuestion 引导）
 *   - CI / 自动化脚本（看 exit code 自己重试）
 *   - IDE 插件（自己 UI 引导）
 */

import { spawn } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { stdin, stdout, exit } from "node:process";

const MAX_RETRIES = 3;
const RETRY_WAIT_SEC = 15;
const IP_WHITELIST_EXIT_CODE = 2;

const sepIdx = process.argv.indexOf("--");
if (sepIdx === -1 || sepIdx === process.argv.length - 1) {
  console.error("用法: retry-cli.mjs -- <command> [args...]");
  console.error("示例: retry-cli.mjs -- node polish.mjs --input output/xxx.md --platforms wechat");
  exit(1);
}

const cmdArgs = process.argv.slice(sepIdx + 1);
const isTTY = stdin.isTTY && stdout.isTTY;

/**
 * 执行一次被包装命令，把 stdout/stderr 透传给当前进程
 * @returns {Promise<number>} exit code
 */
function runCommand() {
  return new Promise((resolve, reject) => {
    const [cmd, ...args] = cmdArgs;
    const child = spawn(cmd, args, { stdio: "inherit" });
    child.on("exit", (code) => resolve(code ?? 1));
    child.on("error", reject);
  });
}

async function askRetry() {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    console.error(`\n  → IP 白名单配置后，回复 y 等 ${RETRY_WAIT_SEC} 秒后重试；回复 n 退出。`);
    const answer = await rl.question(`  已配置好? [y/n]: `);
    return answer.trim().toLowerCase() === "y";
  } finally {
    rl.close();
  }
}

async function sleep(sec) {
  process.stderr.write(`  等待 ${sec} 秒让白名单生效...\n`);
  await new Promise((r) => setTimeout(r, sec * 1000));
}

async function main() {
  // === 非 TTY：完全透传，不做任何交互 ===
  if (!isTTY) {
    const code = await runCommand();
    exit(code);
  }

  // === TTY：第一次执行，撞 2 才进入重试循环 ===
  let code = await runCommand();
  let retries = 0;

  while (code === IP_WHITELIST_EXIT_CODE && retries < MAX_RETRIES) {
    retries++;
    const ok = await askRetry();
    if (!ok) {
      console.error(`\n  已退出。配置好白名单后重跑本命令即可。\n`);
      exit(code);
    }
    await sleep(RETRY_WAIT_SEC);
    console.error(`\n  [重试 ${retries}/${MAX_RETRIES}]`);
    code = await runCommand();
  }

  if (code === IP_WHITELIST_EXIT_CODE) {
    console.error(`\n  ✗ 已重试 ${MAX_RETRIES} 次仍失败，请确认白名单配置正确后手动重跑。\n`);
  }

  exit(code);
}

main().catch((e) => {
  console.error(`retry-cli 内部错误: ${e.message}`);
  exit(1);
});
