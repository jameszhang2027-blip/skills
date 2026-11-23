/**
 * proxy-fetch.mjs — 代理感知的 fetch（支持多 profile）
 *
 * 用法：
 *   import { proxyFetch, setActiveProfile } from "./proxy-fetch.mjs";
 *
 *   // 在 polish.mjs 启动时：
 *   setActiveProfile("james");
 *
 *   // 各 publisher 调用 fetch 时无需传 profile：
 *   const resp = await proxyFetch(url, opts);
 *
 * 行为：
 *   - 当前 active profile 的 proxy.enabled = true → undici.ProxyAgent 走 socks5
 *   - enabled = false / 配置缺失 → 用原生 fetch（直连）
 *   - 切换 profile 后下一次调用会用新 profile 的 dispatcher（各自缓存）
 *
 * 缓存：
 *   - Map<profile, dispatcher>，按 profile 隔离
 *   - 同 profile 重复调用不重建
 *
 * 与 fetch 的兼容性：
 *   - 签名一致（url, opts）
 *   - 透传所有 fetch 选项（method/headers/body/signal）
 *   - 唯一区别：自动注入 dispatcher
 */

import { ProxyAgent, fetch as undiciFetch } from "undici";
import { loadProfileProxy } from "./tunnel.mjs";

// === 当前激活的 profile（polish.mjs 在循环 publisher 前 set）===
let activeProfile = "default";

// === 各 profile 的 dispatcher 缓存 ===
const dispatcherCache = new Map(); // profile → { dispatcher, proxy }

// === 测试 hook：让单测可以注入自己的 fetch 实现 ===
// 生产代码永远不设这个；只在 node:test 中短暂设置
let fetchOverride = null;

export function __setFetchOverride(fn) {
  fetchOverride = fn;
}

/**
 * 切换当前 profile（影响后续所有 proxyFetch 调用）
 *
 * @param {string} profileName
 */
export function setActiveProfile(profileName) {
  if (!profileName) return;
  activeProfile = profileName;
}

/**
 * 拿到当前 active profile 的 dispatcher（同步）
 */
async function getDispatcher() {
  // 1) cache 命中
  const cached = dispatcherCache.get(activeProfile);
  if (cached) return cached.dispatcher;

  // 2) 读 profile proxy
  const proxy = await loadProfileProxy(activeProfile);
  if (!proxy?.enabled || !proxy.url) {
    // 缓存 null 表示"这个 profile 明确走直连"
    dispatcherCache.set(activeProfile, { dispatcher: null, proxy: null });
    return null;
  }

  // 3) 建 dispatcher + 缓存
  const dispatcher = new ProxyAgent({ uri: proxy.url });
  dispatcherCache.set(activeProfile, { dispatcher, proxy });
  return dispatcher;
}

/**
 * 代理感知 fetch（按当前 active profile 走对应代理）
 */
export async function proxyFetch(url, opts = {}) {
  // 测试优先级最高
  if (fetchOverride) {
    return fetchOverride(url, opts);
  }
  const dispatcher = await getDispatcher();
  if (!dispatcher) {
    return fetch(url, opts);
  }
  return undiciFetch(url, { ...opts, dispatcher });
}
