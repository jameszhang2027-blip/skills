#!/usr/bin/env node
/**
 * migrate-credentials.mjs — 凭证迁移到多 profile 模式
 *
 * 旧模型：所有凭证在 ~/.config/kb-polish/credentials.json（单 profile）
 * 新模型：每个 profile 一份 <cwd>/.config/<name>.config.json（项目级，多用户隔离）
 *
 * 行为：
 *   1. 扫描老位置（项目级 mp.config.json + 个人级 mp.config.json + 个人级 credentials.json）
 *   2. 收集 wechat / image_api 凭证
 *   3. 生成 <cwd>/.config/default.config.json（**自动 git ignored**）
 *   4. 生成 <cwd>/.config/default.config.json.template（**git tracked**，占位参考）
 *   5. 迁移完成后**删除**老的 <cwd>/.config/mp.config.json
 *   6. 旧位置 ~/.config/kb-polish/credentials.json 保留（兼容期，不动）
 *
 * 幂等：default.config.json 已存在则跳过（不覆盖用户手动修改）。
 *
 * 用法：
 *   node skills/kb-polish/scripts/migrate-credentials.mjs
 *   # 或带参数：
 *   node skills/kb-polish/scripts/migrate-credentials.mjs --image-api-key sk-cp-...
 */

import { readFile, writeFile, mkdir, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PROJECT_CONFIG_DIR = join(process.cwd(), ".config");
const PROJECT_MP_CONFIG = join(PROJECT_CONFIG_DIR, "mp.config.json");
const GLOBAL_MP_CONFIG = join(homedir(), ".config", "mp.config.json");
const LEGACY_PERSONAL_CRED = join(homedir(), ".config", "kb-polish", "credentials.json");
const XIAOHU_COVER_CONFIG = join(homedir(), "Github", "xiaohu-wechat-format", "cover", "config.json");

const DEFAULT_CONFIG = join(PROJECT_CONFIG_DIR, "default.config.json");
const DEFAULT_CONFIG_TEMPLATE = join(PROJECT_CONFIG_DIR, "default.config.json.template");

const args = process.argv.slice(2);
function getArg(name) {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] : undefined;
}

function mask(value, head = 4, tail = 4) {
  if (!value) return value;
  if (value.length <= head + tail) return "***";
  return value.slice(0, head) + "..." + value.slice(-tail);
}

/**
 * 收集 wechat 凭证（按优先级扫描多个位置）
 */
async function collectWechat() {
  // 1) 项目级 mp.config.json
  if (existsSync(PROJECT_MP_CONFIG)) {
    const mp = JSON.parse(await readFile(PROJECT_MP_CONFIG, "utf-8"));
    if (mp.appId || mp.AppSecret) {
      console.log(`✓ wechat 凭证来源: ${PROJECT_MP_CONFIG}`);
      return {
        app_id: mp.appId || "",
        app_secret: mp.AppSecret || "",
        author: mp.author || "",
      };
    }
  }

  // 2) 全局 mp.config.json
  if (existsSync(GLOBAL_MP_CONFIG)) {
    const mp = JSON.parse(await readFile(GLOBAL_MP_CONFIG, "utf-8"));
    if (mp.appId || mp.AppSecret) {
      console.log(`✓ wechat 凭证来源: ${GLOBAL_MP_CONFIG}`);
      return {
        app_id: mp.appId || "",
        app_secret: mp.AppSecret || "",
        author: mp.author || "",
      };
    }
  }

  // 3) 老的 ~/.config/kb-polish/credentials.json
  if (existsSync(LEGACY_PERSONAL_CRED)) {
    const cred = JSON.parse(await readFile(LEGACY_PERSONAL_CRED, "utf-8"));
    if (cred.wechat) {
      console.log(`✓ wechat 凭证来源: ${LEGACY_PERSONAL_CRED}`);
      return cred.wechat;
    }
  }

  // 4) 环境变量
  if (process.env.WECHAT_APP_ID && process.env.WECHAT_APP_SECRET) {
    console.log(`✓ wechat 凭证来源: 环境变量 WECHAT_APP_ID/WECHAT_APP_SECRET`);
    return {
      app_id: process.env.WECHAT_APP_ID,
      app_secret: process.env.WECHAT_APP_SECRET,
      author: process.env.WECHAT_AUTHOR || "",
    };
  }

  console.log(`⚠ wechat 凭证未找到（mp.config.json / 老 credentials.json / 环境变量）`);
  return null;
}

/**
 * 收集 image_api 凭证
 */
async function collectImageApi() {
  // 1) CLI 参数
  if (getArg("image-api-key")) {
    console.log(`✓ image_api 凭证来源: --image-api-key 参数`);
    return {
      provider: "minimax",
      api_key: getArg("image-api-key"),
      base_url: getArg("image-base-url") || "https://api.minimaxi.com",
      model: getArg("image-model") || "image-01",
    };
  }

  // 2) 老的 credentials.json 已经有 image_api
  if (existsSync(LEGACY_PERSONAL_CRED)) {
    const cred = JSON.parse(await readFile(LEGACY_PERSONAL_CRED, "utf-8"));
    if (cred.image_api) {
      console.log(`✓ image_api 凭证来源: ${LEGACY_PERSONAL_CRED}`);
      return cred.image_api;
    }
  }

  // 3) xiaohu-wechat-format/cover/config.json
  if (existsSync(XIAOHU_COVER_CONFIG)) {
    const xc = JSON.parse(await readFile(XIAOHU_COVER_CONFIG, "utf-8"));
    if (xc.secrets?.api_key) {
      console.log(`✓ image_api 凭证来源: ${XIAOHU_COVER_CONFIG}`);
      return {
        provider: "minimax",
        api_key: xc.secrets.api_key,
        base_url: xc.settings?.base_url || "https://api.minimaxi.com",
        model: xc.settings?.model || "image-01",
      };
    }
  }

  // 4) 环境变量
  if (process.env.MINIMAX_API_KEY) {
    console.log(`✓ image_api 凭证来源: 环境变量 MINIMAX_API_KEY`);
    return {
      provider: "minimax",
      api_key: process.env.MINIMAX_API_KEY,
      base_url: process.env.MINIMAX_BASE_URL || "https://api.minimaxi.com",
      model: process.env.MINIMAX_MODEL || "image-01",
    };
  }

  console.log(`⚠ image_api 凭证未找到（--image-api-key / 老 credentials.json / xiaohu config / 环境变量）`);
  return null;
}

/**
 * 收集 proxy 配置（如果存在 mp.config.json 里的 proxy 段）
 */
async function collectProxy() {
  for (const path of [PROJECT_MP_CONFIG, GLOBAL_MP_CONFIG]) {
    if (existsSync(path)) {
      const mp = JSON.parse(await readFile(path, "utf-8"));
      if (mp.proxy) {
        console.log(`✓ proxy 配置来源: ${path}`);
        return mp.proxy;
      }
    }
  }
  return null;
}

async function writeTemplate() {
  if (existsSync(DEFAULT_CONFIG_TEMPLATE)) {
    return false; // 已存在，不覆盖
  }
  const template = {
    _comment: "占位模板（git tracked）。复制为 default.config.json 并填入真实凭证。",
    _warning: "真实凭证文件（*.config.json，但 .template 除外）不要 commit！",
    wechat: {
      app_id: "wx...",
      app_secret: "<your-app-secret>",
      author: "<your-pen-name>",
    },
    juejin: {
      cookie: "<your-juejin-cookie>",
    },
    image_api: {
      provider: "minimax",
      api_key: "sk-...",
      base_url: "https://api.minimaxi.com",
      model: "image-01",
    },
    proxy: {
      enabled: false,
      type: "socks5",
      url: "socks5://127.0.0.1:1080",
      tunnel: {
        command: "ssh",
        args: ["-D", "1080", "-N", "-f", "kb-tunnel"],
        checkCommand: "lsof -nP -iTCP:1080 -sTCP:LISTEN -t",
        checkPattern: "\\d+",
      },
    },
  };
  await writeFile(DEFAULT_CONFIG_TEMPLATE, JSON.stringify(template, null, 2), "utf-8");
  console.log(`✓ 生成 template: ${DEFAULT_CONFIG_TEMPLATE}`);
  return true;
}

async function main() {
  await mkdir(PROJECT_CONFIG_DIR, { recursive: true });

  // 1) 写 template（idempotent）
  await writeTemplate();

  // 2) 检查 default.config.json 是否已存在
  if (existsSync(DEFAULT_CONFIG)) {
    console.log(`\n⚠ default.config.json 已存在，跳过生成（避免覆盖手动修改的内容）`);
    console.log(`  路径: ${DEFAULT_CONFIG}`);
    console.log(`  如需重新迁移，请先删除该文件。`);
    return;
  }

  // 3) 收集凭证
  const wechat = await collectWechat();
  const imageApi = await collectImageApi();
  const proxy = await collectProxy();

  if (!wechat && !imageApi) {
    console.log(`\n✗ 没有任何凭证可迁移（未找到 wechat 和 image_api），退出`);
    process.exit(1);
  }

  // 4) 组装 default profile
  const profile = {};
  if (wechat) profile.wechat = wechat;
  if (imageApi) profile.image_api = imageApi;
  if (proxy) profile.proxy = proxy;

  await writeFile(DEFAULT_CONFIG, JSON.stringify(profile, null, 2), "utf-8");
  console.log(`\n✓ 生成 default profile: ${DEFAULT_CONFIG}`);

  // 5) 打印脱敏摘要
  console.log(`\n配置内容（脱敏）：`);
  for (const [k, v] of Object.entries(profile)) {
    if (v && typeof v === "object") {
      const masked = JSON.parse(JSON.stringify(v));
      if (masked.app_secret) masked.app_secret = mask(masked.app_secret, 4, 4);
      if (masked.api_key) masked.api_key = mask(masked.api_key, 6, 4);
      if (masked.cookie) masked.cookie = mask(masked.cookie, 8, 4);
      console.log(`  ${k}: ${JSON.stringify(masked)}`);
    }
  }

  // 6) 删除老 mp.config.json（如果存在）
  if (existsSync(PROJECT_MP_CONFIG)) {
    try {
      await unlink(PROJECT_MP_CONFIG);
      console.log(`\n✓ 删除老文件: ${PROJECT_MP_CONFIG}`);
    } catch (e) {
      console.log(`\n⚠ 删除老文件失败: ${e.message}`);
    }
  }

  console.log(`\n💡 下一步：`);
  console.log(`  - 用 --profile default 跑 polish（默认就用 default）`);
  console.log(`  - 添加新 profile：cp ${DEFAULT_CONFIG_TEMPLATE} .config/james.config.json`);
  console.log(`  - 列出 profile：ls .config/*.config.json`);
  console.log(`  - 切换 profile：node polish.mjs --profile james --platforms wechat,juejin`);
}

main().catch((e) => {
  console.error("✗ 迁移失败:", e.message);
  console.error(e.stack);
  process.exit(1);
});
