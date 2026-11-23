/**
 * image-providers/minimax.mjs — MiniMax image_generation API
 *
 * API doc: https://platform.minimaxi.com/docs/api-reference/image-generation-t2i
 *
 * Config schema:
 *   {
 *     "provider": "minimax",      // 必填（用于 disambiguation）
 *     "api_key": "sk-cp-...",     // 必填
 *     "base_url": "https://api.minimaxi.com",  // 可选，默认 api.minimaxi.com
 *     "model": "image-01"         // 可选，默认 image-01
 *   }
 */

import { BaseProvider } from "./base.mjs";

export default class MinimaxProvider extends BaseProvider {
  constructor(config) {
    super(config);
    this.name = "minimax";
  }

  validateConfig(config) {
    if (!config) throw new Error("minimax: config is required");
    if (!config.api_key) throw new Error("minimax: api_key is required in credentials.image_providers.minimax");
  }

  async generate({ prompt, aspect_ratio = "16:9", n = 1, prompt_optimizer = true } = {}) {
    this.validateConfig(this.config);

    const baseUrl = (this.config.base_url || "https://api.minimaxi.com").replace(/\/$/, "");
    const url = `${baseUrl}/v1/image_generation`;

    const payload = {
      model: this.config.model || "image-01",
      prompt,
      aspect_ratio,
      response_format: "url",
      n,
      prompt_optimizer,
    };

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.config.api_key}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(120000),
    });

    if (!response.ok) {
      throw new Error(`MiniMax API ${response.status}: ${await response.text()}`);
    }

    const data = await response.json();

    // base_resp 检查
    if (data.base_resp && data.base_resp.status_code !== 0) {
      throw new Error(`MiniMax API 错误 ${data.base_resp.status_code}: ${data.base_resp.status_msg}`);
    }

    const urls = data.data?.image_urls || [];
    if (urls.length === 0) {
      throw new Error("MiniMax 返回但没找到 image_urls");
    }
    return urls;
  }
}