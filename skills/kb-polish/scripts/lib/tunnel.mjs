/**
 * tunnel.mjs — SOCKS5 隧道自动管理
 *
 * 职责：
 *   1. 从指定 profile 加载 proxy 配置
 *   2. 检测 SOCKS5 隧道（默认 1080）是否已在运行
 *   3. 未运行则按配置 spawn 启动，等就绪
 *   4. 报告状态：disabled / already-running / started / failed
 *
 * 设计要点：
 *   - 支持多 profile：ensureTunnel({ profile }) 用 profile.proxy 段
 *   - 兼容老位置：profile 找不到时 fallback 到 .config/mp.config.json（迁移期）
 *   - 用 spawn + detached + unref（避免 npm test 时残留子进程）
 *   - 检测方式：lsof 监听端口（mac/linux 都有，跨平台）
 *   - 容错：失败不抛错（让 polish.mjs 决定怎么处理）
 */

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { join } from "node:path";
import { homedir } from "node:os";
import { loadProfile as _loadProfile } from "./credentials.mjs";

// 老位置候选（迁移期 fallback）
const LEGACY_CONFIG_CANDIDATES = [
  ".config/mp.config.json",                                  // 项目根（kb-polish 从 repo 根跑）
  join(homedir(), ".config", "kb-polish", "mp.config.json"), // 全局配置
  join(homedir(), ".config", "mp.config.json"),              // 老路径
];

/**
 * 加载老 mp.config.json（找不到返回 null）—— 仅作迁移期 fallback
 */
async function loadLegacyMpConfig() {
  for (const p of LEGACY_CONFIG_CANDIDATES) {
    if (existsSync(p)) {
      try {
        const raw = await readFile(p, "utf-8");
        return JSON.parse(raw);
      } catch {
        continue;
      }
    }
  }
  return null;
}

/**
 * 加载指定 profile 的 proxy 配置
 *
 * @param {string} [profileName="default"]
 * @returns {Promise<object|null>}
 */
export async function loadProfileProxy(profileName = "default") {
  const p = _loadProfile(profileName);
  if (p?.proxy) return p.proxy;
  // fallback 到老位置（迁移期）
  const legacy = await loadLegacyMpConfig();
  return legacy?.proxy || null;
}

/**
 * 探测端口是否有进程在 LISTEN（macOS / Linux 通用）
 */
function isPortListening(port) {
  try {
    const out = execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], {
      stdio: ["ignore", "pipe", "ignore"],
    }).toString().trim();
    return out.length > 0;
  } catch {
    return false;
  }
}

/**
 * 启动隧道（detached，unref 避免阻塞 node 退出）
 */
function spawnTunnel(tunnelCfg) {
  const { command, args } = tunnelCfg;
  const child = spawn(command, args, {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  return child.pid;
}

/**
 * 等待端口就绪
 */
async function waitForPort(port, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (isPortListening(port)) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

/**
 * 从 socks5://host:port URL 提取端口
 */
function extractPort(url) {
  const m = String(url).match(/:(\d+)/);
  return m ? parseInt(m[1], 10) : 1080;
}

/**
 * 主入口：确保 SOCKS5 隧道在跑
 *
 * @param {object} [opts]
 * @param {string} [opts.profile="default"]  哪个 profile 的 proxy 配置
 * @returns {Promise<{
 *   enabled: boolean,
 *   url?: string,
 *   status?: 'already-running' | 'started',
 *   reason?: string,
 *   port?: number,
 *   profile?: string,
 * }>}
 */
export async function ensureTunnel({ profile = "default" } = {}) {
  const proxy = await loadProfileProxy(profile);

  // === 1. 未配置 / 关闭 ===
  if (!proxy) {
    return { enabled: false, reason: `no proxy config (profile=${profile})`, profile };
  }
  if (proxy.enabled !== true) {
    return { enabled: false, reason: "proxy disabled in config", profile };
  }
  if (!proxy.tunnel?.command || !Array.isArray(proxy.tunnel.args)) {
    return { enabled: false, reason: "invalid tunnel config (need command + args[])", profile };
  }
  if (!proxy.url) {
    return { enabled: false, reason: "proxy.url missing", profile };
  }

  const port = extractPort(proxy.url);

  // === 2. 检测是否在跑 ===
  if (isPortListening(port)) {
    return { enabled: true, url: proxy.url, status: "already-running", port, profile };
  }

  // === 3. 启动 ===
  let pid;
  try {
    pid = spawnTunnel(proxy.tunnel);
  } catch (e) {
    return { enabled: false, reason: `failed to spawn: ${e.message}`, port, profile };
  }

  // === 4. 等就绪 ===
  const ready = await waitForPort(port, 5000);
  if (!ready) {
    return {
      enabled: false,
      reason: `tunnel spawned (pid=${pid}) but port ${port} not listening within 5s`,
      port,
      profile,
    };
  }

  return { enabled: true, url: proxy.url, status: "started", port, pid, profile };
}
