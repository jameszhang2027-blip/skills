/**
 * image-providers/index.mjs — Provider 注册表
 *
 * 新增 provider：在此文件中加一行 `import + register`
 */

import MinimaxProvider from "./minimax.mjs";

const PROVIDERS = {
  minimax: MinimaxProvider,
};

export { BaseProvider, selectProvider } from "./base.mjs";

/**
 * 按 provider id 取实现类
 * @param {string} id  provider id（如 "minimax"）
 * @returns {typeof BaseProvider|null}
 */
export function getProviderClass(id) {
  return PROVIDERS[id] || null;
}

/**
 * 列出已注册的所有 provider id
 */
export function listProviders() {
  return Object.keys(PROVIDERS);
}