/**
 * publishers/juejin.mjs — 掘金发布器（导出 md 模式）
 *
 * 掘金**没有可靠的开放 API**，cookie 模拟方案容易被风控。
 * 最务实的做法：把渲染好的 markdown 写到本地文件，用户手动复制到掘金编辑器。
 *
 * 工作流：
 *   1. kb-polish 已生成 article.html（针对掘金样式适配可复用 universal 主题）
 *   2. 本 publisher 调 renderMarkdown() 把内容写成 md 文件
 *   3. 写到 output/<slug>/juejin/<basename>.md
 *   4. 用户打开掘金编辑器 → 粘贴 → 发布
 *
 * 复用：
 *   - 4 个 hook 实现：getAccessToken / uploadThumbnail / uploadContentImage / createDraft
 *     这些方法在 BasePublisher 默认 publish() 中会被调用
 *   - 但本类**重写整个 publish()**，绕开默认上传/创建草稿流程
 *
 * 凭证：
 *   - cookie 字段在 profile 中是可选的（导出 md 不需要）
 *   - 但保留字段，便于未来切换到真正的 cookie 模拟实现
 */

import { mkdir, writeFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, join, dirname } from "node:path";
import { BasePublisher } from "./base.mjs";
import { renderMarkdown } from "../format/base.mjs";

export default class JuejinPublisher extends BasePublisher {
  constructor(config) {
    super(config);
    this.name = "juejin";
    this.displayName = "掘金";
    this._injectedCredentials = config?.credentials || null;
  }

  // === 4 个 hook（BasePublisher 默认 publish() 流程里会调，但我们重写 publish() 绕开） ===

  async getAccessToken() {
    return null; // 不需要
  }

  async uploadThumbnail(_localPath) {
    return ""; // 不需要：封面图已在公网
  }

  async uploadContentImage(localPath) {
    return localPath; // 不需要：图片保留原 URL / 本地路径
  }

  async createDraft(_opts) {
    throw new Error("JuejinPublisher 不支持 createDraft（已重写 publish）");
  }

  // === 自定义 publish() ===

  async publish(opts) {
    const { title, coverImagePath, markdownPath, author, data } = opts;

    console.log(`    [${this.name}] 开始导出 md: ${(title || "").slice(0, 30)}...`);

    // 1. 读源 markdown 内容
    if (!markdownPath || !existsSync(markdownPath)) {
      throw new Error(`markdown 文件不存在: ${markdownPath}`);
    }
    const raw = await readFile(markdownPath, "utf-8");

    // 2. 提取 markdown body（去掉 frontmatter）
    const fmMatch = raw.match(/^---\n[\s\S]*?\n---\n([\s\S]*)$/);
    const markdownBody = fmMatch ? fmMatch[1] : raw;

    // 3. 渲染成 md（带主题样式信息）
    const renderedMd = renderMarkdown(markdownBody);

    // 4. 拼装掘金友好的 frontmatter（掘金编辑器粘贴后自动识别）
    const tags = Array.isArray(data?.tags) ? data.tags : [];
    const juejinFrontmatter = this._buildFrontmatter({
      title: title || data?.title || basename(markdownPath, ".md"),
      tags,
      author,
      cover: coverImagePath,
    });

    // 5. 组装最终输出
    const finalContent = `${juejinFrontmatter}\n\n${renderedMd.trim()}\n`;

    // 6. 写文件
    // 新结构（v2）：写到 config.articleDir/juejin/<basename>.md
    // 兼容老结构（v1）：写到 output/juejin-exports/<basename>.md（如果 articleDir 不存在）
    const outputPath = this._resolveOutputPath(markdownPath);
    await mkdir(dirname(outputPath), { recursive: true });

    if (existsSync(outputPath)) {
      throw new Error(
        `文件已存在，拒绝覆盖: ${outputPath}\n` +
        `  如需重新生成，请先删除该文件。`
      );
    }
    await writeFile(outputPath, finalContent, "utf-8");
    console.log(`    [${this.name}] ✓ md 已写入: ${outputPath}`);
    console.log(`    [${this.name}] 💡 打开掘金编辑器 → 粘贴该文件 → 发布`);

    // 7. 返回结果（复用 polish.mjs 的 published_drafts 写回机制）
    return {
      mediaId: `juejin:${outputPath}`,
      filePath: outputPath,
    };
  }

  // === 辅助方法 ===

  /**
   * 拼装掘金格式的 frontmatter
   * 掘金编辑器粘贴后会识别这部分元数据
   */
  _buildFrontmatter({ title, tags, author, cover }) {
    const lines = ["---"];
    lines.push(`title: ${title}`);
    if (tags.length > 0) {
      lines.push(`tags: [${tags.join(", ")}]`);
    }
    if (author) {
      lines.push(`author: ${author}`);
    }
    if (cover && existsSync(cover)) {
      // 相对路径（掘金会下载到自己的 CDN）
      lines.push(`cover: ${cover}`);
    }
    lines.push("---");
    return lines.join("\n");
  }

  /**
   * 决定输出路径
   * 规则（v2）：<articleDir>/juejin/<basename>.md
   * 兼容（v1）：<JUEJIN_EXPORTS_DIR>/<basename>.md（如果 articleDir 未提供）
   */
  _resolveOutputPath(markdownPath) {
    const base = basename(markdownPath, ".md");
    const articleDir = this.config?.articleDir;
    if (articleDir) {
      return join(articleDir, "juejin", `${base}.md`);
    }
    // 兼容老结构（articleDir 不存在时）
    return join(process.cwd(), "output", "juejin-exports", `${base}.md`);
  }
}
