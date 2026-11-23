/**
 * credentials.mjs — 多 profile 凭证统一加载
 *
 * Profile 文件位置（按优先级）：
 *   1. <cwd>/.config/<profile>.config.json   ← 主路径（项目级，团队成员各自维护）
 *   2. ~/.config/kb-polish/<profile>.config.json   ← 旧路径（个人级，保留兼容）
 *   3. ~/.config/kb-polish/credentials.json   ← 兼容老的"单 profile"格式（仅 wechat 段）
 *
 * 注意：所有真实凭证文件都不应进 git（仓库根 .gitignore 已忽略 .config/）。
 * 参考：kbase/.config/default.config.json.template 是占位模板，唯一进 git 的凭证文件。
 *
 * 用法：
 *   import { loadProfile, loadCredentials } from "./lib/credentials.mjs";
 *   const profile = loadProfile("default");
 *   const wechat = loadCredentials("wechat", { profile: "default" });
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PROJECT_CONFIG_DIR = join(process.cwd(), ".config");
const GLOBAL_KB_DIR = join(homedir(), ".config", "kb-polish");
const LEGACY_PERSONAL_CRED = join(GLOBAL_KB_DIR, "credentials.json");

/**
 * 候选 profile 文件路径（按优先级）
 */
function candidateProfilePaths(profileName) {
  return [
    join(PROJECT_CONFIG_DIR, `${profileName}.config.json`),
    join(GLOBAL_KB_DIR, `${profileName}.config.json`),
  ];
}

/**
 * 加载整个 profile 配置
 *
 * @param {string} [profileName="default"]
 * @returns {object|null} profile 对象；找不到返回 null
 */
export function loadProfile(profileName = "default") {
  for (const p of candidateProfilePaths(profileName)) {
    if (existsSync(p)) {
      try {
        return JSON.parse(readFileSync(p, "utf-8"));
      } catch (e) {
        throw new Error(`凭证文件解析失败: ${p}\n  ${e.message}`);
      }
    }
  }
  return null;
}

/**
 * 加载指定平台的凭证
 *
 * 优先级：
 *   1. 项目的 profile 文件 → profile[platformName]
 *   2. 兼容老位置 ~/.config/kb-polish/credentials.json[platformName]（迁移期）
 *   3. 返回 null（由调用方报错）
 *
 * @param {string} platformName  "wechat" | "juejin" | ...
 * @param {object} [opts]
 * @param {string} [opts.profile="default"]
 * @returns {object|null} 平台凭证段；找不到返回 null
 */
export function loadCredentials(platformName, { profile = "default" } = {}) {
  // 1) 项目级 profile
  const p = loadProfile(profile);
  if (p && p[platformName]) return p[platformName];

  // 2) 兼容老位置 ~/.config/kb-polish/credentials.json 顶层字段
  if (existsSync(LEGACY_PERSONAL_CRED)) {
    try {
      const legacy = JSON.parse(readFileSync(LEGACY_PERSONAL_CRED, "utf-8"));
      if (legacy[platformName]) return legacy[platformName];
    } catch {
      // ignore parse error, fall through
    }
  }

  return null;
}

/**
 * 加载整个凭证文件（用于 image-gen.mjs 这种需要整份配置的场景）
 *
 * 同样按 profile 找，但合并：项目级 profile 优先，老 credentials.json 兜底。
 *
 * @param {string} [profileName="default"]
 * @returns {object|null} 整份凭证对象；找不到任何配置返回 null
 */
export function loadFullProfile(profileName = "default") {
  const p = loadProfile(profileName);
  if (p) return p;

  if (existsSync(LEGACY_PERSONAL_CRED)) {
    try {
      return JSON.parse(readFileSync(LEGACY_PERSONAL_CRED, "utf-8"));
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * 列出当前可用的 profile 名（仅扫描项目级目录，团队可见性最高）
 *
 * @returns {string[]}
 */
export function listProfiles() {
  if (!existsSync(PROJECT_CONFIG_DIR)) return [];
  return readdirSync(PROJECT_CONFIG_DIR)
    .filter((f) => f.endsWith(".config.json"))
    .map((f) => f.replace(/\.config\.json$/, ""))
    .filter((n) => n !== "default.config.json.template");
}
