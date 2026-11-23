#!/usr/bin/env node
/**
 * preflight.mjs — 推送前预检（支持多 profile + juejin）
 *
 * 用途：在调用 polish.mjs 推草稿箱之前，检查：
 *   1. 指定 profile 的凭证是否存在且字段完整
 *   2. wechat 平台：access_token 是否能成功获取（隐式验证 IP 白名单）
 *   3. 当前出口 IP（让用户知道需加白名单的 IP）
 *   4. 封面图是否存在
 *   5. 平台规则检查
 *
 * 用法：
 *   node skills/kb-polish/scripts/preflight.mjs \
 *     --platform wechat \
 *     --profile james \
 *     --input output/001-foo.md
 *
 *   # 不指定 --profile → 默认 "default"
 *   node skills/kb-polish/scripts/preflight.mjs --platform wechat
 *
 * 退出码：
 *   0 = 全部通过
 *   1 = 通用失败
 *   2 = IP 白名单未配置（40164）
 *   3 = profile 不存在
 *
 * 输出格式：人类可读（每行 ✓/✗）+ 末尾 JSON 摘要（机器可读）
 */

import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, basename } from "node:path";
import { IpWhitelistError, detectPublicIp } from "./lib/errors.mjs";
import { proxyFetch, setActiveProfile } from "./lib/proxy-fetch.mjs";
import { loadProfile, loadCredentials } from "./lib/credentials.mjs";

const args = process.argv.slice(2);
function getArg(name) {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const platform = getArg("platform") || "wechat";
const profile = getArg("profile") || "default";
const input = getArg("input");

// 同步切换 proxy-fetch 的 active profile
setActiveProfile(profile);

const results = { checks: [], passed: 0, failed: 0, profile, platform };

function record(name, ok, message) {
  results.checks.push({ name, ok, message });
  if (ok) results.passed++;
  else results.failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}: ${message}`);
}

console.log(`\n=== preflight: ${platform} (profile=${profile}) ===\n`);

// === 1. profile 存在 ===
const profileObj = loadProfile(profile);
if (!profileObj && !existsSync(join(process.cwd(), ".config", "mp.config.json"))) {
  record(
    `profile "${profile}" 存在`,
    false,
    `未找到 .config/${profile}.config.json。运行 npm run migrate:credentials 生成 default，或手动创建`
  );
  console.log(`\n=== 总结 ===`);
  console.log(`  ✓ ${results.passed} 通过`);
  console.log(`  ✗ ${results.failed} 失败`);
  console.log(`\n机器可读摘要：`);
  console.log(JSON.stringify(results, null, 2));
  process.exit(3);
} else if (profileObj) {
  record(`profile "${profile}" 存在`, true, `加载到 ${Object.keys(profileObj).join(", ")}`);
} else {
  record(`profile "${profile}" 存在（fallback）`, true, `.config/mp.config.json（迁移期兼容）`);
}

// === 2. 平台凭证字段完整 ===
const cred = loadCredentials(platform, { profile });
if (cred) {
  const missing = [];
  if (platform === "wechat") {
    if (!cred.app_id) missing.push("app_id");
    if (!cred.app_secret) missing.push("app_secret");
  } else if (platform === "juejin") {
    // juejin 段存在即可。cookie 字段可选（导出 md 模式不需要；未来切到 cookie 模拟时再加）
    if (cred.cookie) {
      // 长度校验留到 3b 段
    }
  }
  if (missing.length === 0) {
    const summary = platform === "wechat"
      ? `app_id=${(cred.app_id || "").slice(0, 8)}...`
      : `cookie ${cred.cookie ? `长度 ${cred.cookie.length}` : "为空（导出 md 模式，不需要）"}`;
    record(`${platform} 凭证字段完整`, true, summary);
  } else {
    record(
      `${platform} 凭证字段完整`,
      false,
      `profile "${profile}" 缺失: ${missing.join(", ")}`
    );
  }
} else {
  record(
    `${platform} 凭证存在`,
    false,
    `profile "${profile}" 无 "${platform}" 字段。请编辑 .config/${profile}.config.json 补充。`
  );
}

// === 3. wechat 平台：access_token 试获取（隐式验证 IP 白名单）===
if (platform === "wechat" && cred?.app_id && cred?.app_secret) {
  try {
    const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${cred.app_id}&secret=${cred.app_secret}`;
    const resp = await proxyFetch(url, { signal: AbortSignal.timeout(15_000) });
    const data = await resp.json();
    if (data.access_token) {
      record(
        "access_token 可获取（IP 白名单通过）",
        true,
        `token 长度 ${data.access_token.length}`
      );
    } else if (data.errcode === 40164) {
      const currentIp = await detectPublicIp();
      const ipErr = new IpWhitelistError({
        platform: "wechat",
        currentIp: currentIp || "<未能自动获取，请手动查看>",
        appId: cred.app_id,
        fixUrl: "https://mp.weixin.qq.com",
        expectedTimeSec: 15,
        hint: "同一 appid 每月最多修改 50 次 IP 白名单；修改后实时生效",
      });
      record("access_token 可获取（IP 白名单通过）", false, `errcode=40164: 当前出口 IP (${ipErr.currentIp}) 不在白名单中`);
      console.error(ipErr.toHuman());
      console.error(`\n  错误摘要（JSON，可被 Claude / 自动化工具解析）:`);
      console.error(JSON.stringify(ipErr.toJSON()));
      console.error(``);
    } else {
      let hint = "";
      if (data.errcode === 40001 || data.errcode === 40125) {
        hint = " → AppSecret 无效，请检查 profile 凭证";
      }
      record(
        "access_token 可获取（IP 白名单通过）",
        false,
        `errcode=${data.errcode}: ${data.errmsg}${hint}`
      );
    }
  } catch (e) {
    record("access_token 可获取（IP 白名单通过）", false, e.message);
  }
}

// === 3b. juejin 平台：cookie 简单校验（不调 API，避免触发风控）===
if (platform === "juejin" && cred?.cookie) {
  // 掘金 cookie 一般是长字符串，含特定字段（不能直接 ping 验证）
  // 只做基本长度 + 格式校验
  if (cred.cookie.length < 50) {
    record("juejin cookie 格式", false, `cookie 长度 ${cred.cookie.length} 过短，疑似无效`);
  } else {
    record("juejin cookie 格式", true, `cookie 长度 ${cred.cookie.length}（首次粘贴后建议跑一次手动发布验证）`);
  }
}

// === 4. 封面图存在（如果有 --input）===
if (input) {
  try {
    const raw = await readFile(input, "utf-8");
    const fmMatch = raw.match(/^---\n([\s\S]*?)\n---/);
    if (fmMatch) {
      const coverMatch = fmMatch[1].match(/^cover_image:\s*(.+)$/m);
      if (coverMatch) {
        const coverName = basename(coverMatch[1].trim().replace(/^["']|["']$/g, ""));
        const inputDir = input.includes("/") ? input.slice(0, input.lastIndexOf("/")) : ".";
        const candidates = [
          join(inputDir, coverName),
          coverName,
        ];
        let found = null;
        for (const c of candidates) {
          if (existsSync(c)) {
            found = c;
            break;
          }
        }
        if (found) {
          const s = await stat(found);
          record("封面图存在", true, `${found} (${(s.size / 1024).toFixed(1)} KB)`);
        } else {
          record("封面图存在", false, `${coverName} 在以下位置都不存在: ${candidates.join(", ")}`);
        }
      } else {
        record("封面图存在", true, "frontmatter 无 cover_image，跳过");
      }
    }
  } catch (e) {
    record("封面图存在", false, e.message);
  }
}

// === 5. 平台规则检查（如果 --input）===
if (input) {
  const { execFileSync } = await import("node:child_process");
  const force = process.env.KB_POLISH_FORCE === "1";
  try {
    execFileSync(
      "node",
      [join(import.meta.dirname || ".", "check-platform-rules.mjs"), input],
      { stdio: "pipe", cwd: process.cwd() }
    );
    record("平台规则检查", true, "0 issues");
  } catch (e) {
    if (e.status === 1) {
      const output = e.stdout?.toString() || e.stderr?.toString() || "";
      const issuesMatch = output.match(/(\d+)\s*项违规/);
      const count = issuesMatch ? issuesMatch[1] : "?";
      if (force) {
        // KB_POLISH_FORCE=1 → 平台规则违规当成 warn，不算 failed
        record("平台规则检查", true, `⚠ ${count} 项违规（KB_POLISH_FORCE=1 已强制跳过）`);
      } else {
        record("平台规则检查", false, `${count} 项违规（用 KB_POLISH_FORCE=1 强制推送）`);
      }
    } else {
      record("平台规则检查", false, e.message);
    }
  }
}

// === 总结 ===
console.log(`\n=== 总结 ===`);
console.log(`  ✓ ${results.passed} 通过`);
console.log(`  ✗ ${results.failed} 失败`);

if (results.failed > 0) {
  console.log(`\n✗ preflight 失败，请修复后重试`);
  console.log(`\n机器可读摘要：`);
  console.log(JSON.stringify(results, null, 2));
  // 退出码语义：1 = 通用失败；2 = IP 白名单未配置
  const hasIpError = (JSON.stringify(results).includes("errcode=40164"));
  process.exit(hasIpError ? 2 : 1);
} else {
  console.log(`\n✓ preflight 全部通过，可以推送`);
  process.exit(0);
}
