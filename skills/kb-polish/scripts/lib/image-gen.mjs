/**
 * image-gen.mjs — 图片生成统一入口（provider 调度）
 *
 * 设计：
 *   - 凭证从 ~/.config/kb-polish/credentials.json 加载
 *   - 用 image-providers/base.mjs#selectProvider 选默认 provider
 *   - 用 image-providers/index.mjs#getProviderClass 拿实现
 *   - 调用 provider.generate() 拿 URL[]
 *   - sanitizePrompt 仍然在这里（所有 provider 共用）
 *
 * 凭证 schema（兼容旧 + 支持多 provider）:
 *   {
 *     "image_api": { "provider": "minimax", "api_key": "sk-..." },
 *     // 或：
 *     "image_providers": {
 *       "minimax": { "provider": "minimax", "api_key": "..." },
 *       "openai-dalle": { "provider": "openai", "api_key": "sk-..." }
 *     }
 *   }
 *
 * Prompt sanitization：
 *   - 中文触发部分图片生成 provider 走"降级渲染"路径（整图虚化）
 *   - 强制剥离所有 CJK 字符，保留英文/数字/标点
 *   - 兜底：剥离后 < 30 字符 → 用占位 prompt
 *
 * 后续扩展：
 *   - 新增 provider：在 image-providers/<name>.mjs 实现 BaseProvider，
 *     再到 image-providers/index.mjs 注册
 */

import { writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { selectProvider, getProviderClass, listProviders as _listProviders } from "./image-providers/index.mjs";
import { loadFullProfile as _loadFullProfile } from "./credentials.mjs";

/**
 * 读取整份 profile 凭证（支持多 profile：默认读 default profile）
 *
 * @param {object} [opts]
 * @param {string} [opts.profile="default"]
 */
function loadCredentials({ profile = "default" } = {}) {
  return _loadFullProfile(profile);
}

/**
 * Prompt 质量检查：检测可能触发部分图片生成 provider 走"降级渲染"路径的内容，自动清洗
 *
 * 已知问题（2026-07 测试）：
 *   - prompt 里含中文（无论引号内外），部分 provider 走"中文降级渲染"路径，
 *     整图变成水彩晕染 + 边缘虚化。中文越多越严重。
 *
 * 根治策略：
 *   - 所有中文字符（CJK 统一表意文字）从 prompt 中**完全剥离**
 *   - 保留英文/数字/标点/空格
 *   - 如果原 prompt 全是中文，剥离后用占位 "[image prompt]" 兜底
 *
 * 注：sanitize 只针对已知走"降级渲染"路径的 provider；其他 provider 可能不需要这么激进。
 *     如未来有 provider 想保留中文，可以加 opt-out 选项。
 *
 * @param {string} prompt
 * @returns {{ cleaned: string, warnings: string[], stripped: number }}
 */
export function sanitizePrompt(prompt) {
  const warnings = [];
  const stripped = (prompt.match(/[一-龥]/g) || []).length;
  if (stripped > 0) {
    warnings.push(
      `prompt 含 ${stripped} 个中文字符，已自动剥离。` +
      `部分 provider 对中文 prompt 走降级渲染路径（整图虚化）。` +
      `建议直接写英文 prompt（参考 SKILL.md Step 2 的模板）。`
    );
  }

  // 移除所有中文字符（CJK 统一表意文字基本平面 + 扩展 A 区）
  // 也移除常见中文标点（避免残留「」、『』、， 。）
  let cleaned = prompt
    .replace(/[一-鿿㐀-䶿]/g, "")
    .replace(/[，。；：、！？「」『』""''（）《》【】·]/g, " ")
    .replace(/[一-龥]/g, "");  // 双保险

  // 清理多余空白
  cleaned = cleaned
    .replace(/[ \t]+/g, " ")
    .replace(/ *\| */g, " | ")
    .replace(/\n\s*\n/g, "\n")
    .trim();

  // 如果剥离后 prompt 几乎空了（< 30 字符），兜底成最小可工作 prompt
  if (cleaned.length < 30) {
    cleaned = "[image prompt: clean visual illustration]";
  }

  return { cleaned, warnings, stripped };
}

/**
 * 调用配置的 image provider 生成图片
 *
 * @param {object} opts
 * @param {string} opts.prompt
 * @param {string} [opts.aspect_ratio="16:9"]
 * @param {number} [opts.n=1]
 * @param {boolean} [opts.prompt_optimizer=true]
 * @param {boolean} [opts.silent=false] true 则不打印 sanitize 警告
 * @returns {Promise<string[]>} 图片 URL 列表
 */
export async function generate(opts) {
  const credentials = loadCredentials();
  const selection = selectProvider(credentials);
  if (!selection) {
    throw new Error(
      "图片生成凭证未配置。请在 ~/.config/kb-polish/credentials.json 设置 image_api（或 image_providers）。"
    );
  }

  const ProviderClass = getProviderClass(selection.provider);
  if (!ProviderClass) {
    throw new Error(
      `未注册的 image provider: "${selection.provider}"。` +
      `已注册: ${listProviders().join(", ") || "(无)"}。` +
      `新增 provider：在 skills/kb-polish/scripts/lib/image-providers/ 实现并注册。`
    );
  }

  const provider = new ProviderClass(selection.config);

  // 验证配置（实例方法）
  try {
    provider.validateConfig(selection.config);
  } catch (e) {
    throw new Error(`Provider ${selection.provider} 配置无效: ${e.message}`);
  }

  // Prompt sanitization（防止中文触发模糊滤镜）
  const { cleaned, warnings, stripped } = sanitizePrompt(opts.prompt);
  if (!opts.silent) {
    for (const w of warnings) console.log(`    ⚠ ${w}`);
    if (stripped > 0) console.log(`    ✂ 已自动剥离 ${stripped} 个中文字符`);
    console.log(`    🎨 使用 image provider: ${selection.provider}`);
  }
  const finalPrompt = cleaned || opts.prompt;

  return await provider.generate({
    prompt: finalPrompt,
    aspect_ratio: opts.aspect_ratio || "16:9",
    n: opts.n || 1,
    prompt_optimizer: opts.prompt_optimizer !== false,
  });
}

/**
 * 列出已注册的 image provider ids
 */
export function listProviders() {
  return _listProviders();
}

/**
 * 下载 URL 图片到本地
 */
export async function downloadImage(url, destPath) {
  const resp = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(60000),
  });
  if (!resp.ok) throw new Error(`下载图片失败 ${resp.status}: ${url}`);
  const buf = Buffer.from(await resp.arrayBuffer());
  await mkdir(dirname(destPath), { recursive: true });
  await writeFile(destPath, buf);
  return destPath;
}

/**
 * 一站式：生成 + 下载第一张图
 */
export async function generateAndSave(prompt, destPath, opts = {}) {
  const urls = await generate({ prompt, ...opts });
  return await downloadImage(urls[0], destPath);
}