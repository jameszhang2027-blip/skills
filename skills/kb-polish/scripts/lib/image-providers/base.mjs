/**
 * image-providers/base.mjs — 图片生成 Provider 抽象基类
 *
 * 设计：所有 image provider 实现统一接口 4 个方法：
 *   - async generate({ prompt, aspect_ratio, n, ... }) → URL[]
 *   - validateConfig(config) → throws if invalid
 *
 * 注册：每个 provider 一个文件，文件名 = provider id（如 "minimax.mjs"），
 *        export default 一个 class extends BaseProvider
 *
 * Credentials schema:
 *   {
 *     "image_api": { "provider": "minimax", ...common fields... },
 *     // 多 provider 备选：
 *     "image_providers": {
 *       "minimax": { "provider": "minimax", "api_key": "...", ... },
 *       "openai-dalle": { "provider": "openai", "api_key": "sk-..." }
 *     }
 *   }
 *
 * image_api 是默认 provider（兼容旧配置）；image_providers 用于多 provider 注册。
 * polish.mjs 调用 getProvider(config) 自动选择：先用 image_api，找不到再 fallback 到 image_providers[id]。
 */

export class BaseProvider {
  /**
   * @param {object} config  provider 配置（每个 provider schema 不同）
   */
  constructor(config) {
    this.config = config || {};
    this.name = "base";
  }

  /**
   * 子类必须实现
   * @param {object} opts
   * @param {string} opts.prompt
   * @param {string} [opts.aspect_ratio="16:9"]
   * @param {number} [opts.n=1]
   * @returns {Promise<string[]>} 图片 URL 列表
   */
  async generate(_opts) {
    throw new Error(`Provider ${this.name}: generate() not implemented`);
  }

  /**
   * 验证 provider 配置（启动时调用一次）
   * @param {object} config
   * @throws {Error} if invalid
   */
  validateConfig(_config) {
    throw new Error(`Provider ${this.name}: validateConfig() not implemented`);
  }
}

/**
 * 凭证加载（兼容 image_api 单 provider + image_providers 多 provider 两种格式）
 *
 * 单 provider 格式（最常见）：
 *   { "image_api": { "provider": "minimax", "api_key": "...", ... } }
 *
 * 多 provider 格式（image_api.provider 作为默认 id，配置在 image_providers）：
 *   {
 *     "image_api": { "provider": "minimax" },
 *     "image_providers": {
 *       "minimax": { "provider": "minimax", "api_key": "...", ... },
 *       "openai-dalle": { "provider": "openai", "api_key": "sk-..." }
 *     }
 *   }
 *
 * @param {object} credentials 完整 credentials.json 对象
 * @returns {object|null} { provider: "minimax", config: {...} } 或 null
 */
export function selectProvider(credentials) {
  if (!credentials?.image_api) return null;

  const defaultId = credentials.image_api.provider || "minimax";

  // 多 provider 模式：image_providers[id] 优先
  if (credentials.image_providers?.[defaultId]) {
    return {
      provider: defaultId,
      config: credentials.image_providers[defaultId],
    };
  }

  // 单 provider 模式：image_api 自身就是 config
  if (credentials.image_api.api_key) {
    return {
      provider: defaultId,
      config: credentials.image_api,
    };
  }

  return null;
}