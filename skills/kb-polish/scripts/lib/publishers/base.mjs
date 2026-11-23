/**
 * publishers/base.mjs — Publisher 抽象基类（模板方法模式）
 *
 * 子类只需实现 4 个 hook：
 *   - getAccessToken()         → string
 *   - uploadThumbnail(path)    → media_id（封面）
 *   - uploadContentImage(path) → 平台 URL（正文图片）
 *   - createDraft({...})       → media_id / draft_id
 *
 * 通用流程由基类 publish() 实现：
 *   1. 上传封面 → 拿 thumbMediaId
 *   2. 处理 articleHtml：找出所有 <img src="本地路径">，上传并替换为平台 URL
 *   3. 创建草稿
 *
 * 小红书等 manual 平台：重写 publish() 返回 { skipped: true }。
 */

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname, basename } from "node:path";
import { loadCredentials as _loadCredentialsFromLib } from "../credentials.mjs";

const CRED_PATH = join(homedir(), ".config", "kb-polish", "credentials.json");
const FALLBACK_CRED_PATH = join(homedir(), ".config", "mp.config.json");

/**
 * 读取凭证（按平台名键）
 *
 * 支持多 profile：新签名 loadCredentials(platformName, { profile })
 * 旧签名 loadCredentials(platformName) 仍可用（默认 profile = "default"）
 *
 * 解析顺序（见 lib/credentials.mjs）：
 *   1. <cwd>/.config/<profile>.config.json
 *   2. ~/.config/kb-polish/<profile>.config.json
 *   3. ~/.config/kb-polish/credentials.json 顶层字段（兼容老位置）
 */
export function loadCredentials(platformName, opts = {}) {
  // 新路径：profile-aware 加载
  const fromProfile = _loadCredentialsFromLib(platformName, opts);
  if (fromProfile) return fromProfile;

  // 兼容老位置 ~/.config/mp.config.json（迁移期）
  if (existsSync(FALLBACK_CRED_PATH)) {
    const fb = JSON.parse(readFileSync(FALLBACK_CRED_PATH, "utf-8"));
    if (platformName === "wechat" && (fb.appId || fb.AppSecret)) {
      return { app_id: fb.appId, app_secret: fb.AppSecret };
    }
  }

  return null;
}

export class BasePublisher {
  /**
   * @param {object} config
   * @param {string} config.articleDir    输出目录（含 fig*.jpg）
   * @param {string} config.markdownPath  markdown 路径
   */
  constructor(config) {
    this.config = config;
    this.name = "base";
  }

  /**
   * 模板方法：通用发布流程
   * 子类实现 4 个 hook 即可（getAccessToken / uploadThumbnail / uploadContentImage / createDraft）
   * 如果子类有特殊流程（如小红书 manual），重写整个 publish()
   */
  async publish(opts) {
    const { articleHtml, coverImagePath, title, author } = opts;

    console.log(`    [${this.name}] 开始推送: ${(title || "").slice(0, 30)}...`);

    // 1) 上传封面
    if (!coverImagePath) {
      throw new Error("缺少封面图（frontmatter.cover_image 或 --cover 指定）");
    }
    console.log(`    [${this.name}] 上传封面...`);
    const thumbMediaId = await this.uploadThumbnail(coverImagePath);
    console.log(`    [${this.name}] cover media_id: ${String(thumbMediaId).slice(0, 16)}...`);

    // 2) 处理 HTML：找出所有 img src=本地路径或远程 URL
    //    - 本地路径：上传到平台 CDN 替换
    //    - 已经是 http(s) 的：跳过（不重新上传）
    const imgRegex = /<img\s+[^>]*src="([^"]+)"[^>]*>/g;
    const matches = [...articleHtml.matchAll(imgRegex)];
    console.log(`    [${this.name}] 文章含 ${matches.length} 张图片`);

    let processedHtml = articleHtml;
    let uploadedCount = 0;
    for (const m of matches) {
      const fullTag = m[0];
      const src = m[1];
      if (src.startsWith("http://") || src.startsWith("https://")) continue;
      const localPath = this._resolveLocalPath(opts, src);
      if (!existsSync(localPath)) {
        console.log(`    [${this.name}] 跳过（文件不存在）: ${localPath}`);
        continue;
      }
      try {
        const cdnUrl = await this.uploadContentImage(localPath);
        const newTag = fullTag.replace(src, cdnUrl);
        processedHtml = processedHtml.replace(fullTag, newTag);
        uploadedCount++;
      } catch (e) {
        console.log(`    [${this.name}] ⚠ 上传失败（${e.message.slice(0, 40)}），原图保留: ${src}`);
      }
    }
    console.log(`    [${this.name}] ✓ 上传 ${uploadedCount}/${matches.length} 张`);

    // 3) 创建草稿
    console.log(`    [${this.name}] 创建草稿...`);
    const mediaId = await this.createDraft({
      title,
      content: processedHtml,
      thumbMediaId,
      author,
    });
    console.log(`    [${this.name}] ✓ 草稿 media_id: ${mediaId}`);

    return { mediaId };
  }

  /**
   * 解析 <img src="..."> 中的相对路径为绝对路径
   * 默认实现（v2）：相对 articleDir（即 markdown 所在目录 = fig 所在目录）
   * 兼容（v1）：src 含 "<slug>/" 前缀时，回退到 articleDir 的父级
   * 子类可重写
   */
  _resolveLocalPath(opts, src) {
    const articleDir = this.config.articleDir;
    if (!articleDir) return src;
    // v2 形式：src = "fig2.jpg"，相对 articleDir → output/<slug>/fig2.jpg
    // v1 兼容：src = "<slug>/fig2.jpg"，相对 articleDir 的父级 → output/<slug>/fig2.jpg
    if (src.startsWith("./") || src.startsWith("../")) {
      return src.startsWith("/") ? src : join(articleDir, src);
    }
    // 检测 v1 形式：src 第一段就是 articleDir 的 basename（即 slug）
    const slug = basename(articleDir);
    if (src.startsWith(`${slug}/`)) {
      return join(dirname(articleDir), src);
    }
    return join(articleDir, src);
  }

  // === 4 个 hook（子类必须实现） ===

  async getAccessToken() {
    throw new Error(`${this.name}: getAccessToken() not implemented`);
  }

  async uploadContentImage(_localPath) {
    throw new Error(`${this.name}: uploadContentImage() not implemented`);
  }

  async uploadThumbnail(_localPath) {
    throw new Error(`${this.name}: uploadThumbnail() not implemented`);
  }

  async createDraft(_opts) {
    throw new Error(`${this.name}: createDraft() not implemented`);
  }
}