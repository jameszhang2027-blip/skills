/**
 * publishers/xiaohongshu.mjs — 小红书发布器（占位）
 *
 * 小红书**没有官方开放 API**，不能直接推草稿箱。
 *
 * 工作流：
 *   1. kb-polish 已生成 article.html（针对小红书样式适配）
 *   2. 用户手动复制到小红书创作者后台
 *
 * 该 publisher 在 publish() 中返回 { skipped: true, message: "..." }，
 * 提示用户手动操作。
 */

import { BasePublisher } from "./base.mjs";

export default class XiaohongshuPublisher extends BasePublisher {
  constructor(config) {
    super(config);
    this.name = "xiaohongshu";
    this.displayName = "小红书";
  }

  async publish(opts) {
    return {
      skipped: true,
      message: "小红书暂无开放 API。请打开 preview.html，复制内容到小红书创作者后台手动粘贴。",
    };
  }
}
