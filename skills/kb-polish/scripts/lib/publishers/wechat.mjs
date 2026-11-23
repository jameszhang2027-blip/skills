/**
 * publishers/wechat.mjs — 微信公众号 OpenAPI 实现
 *
 * 完整流程由 BasePublisher.publish() 模板方法驱动：
 *   1. getAccessToken (cgi-bin/token)
 *   2. uploadThumbnail (cgi-bin/material/add_material)
 *   3. uploadContentImage (cgi-bin/media/uploadimg) × N
 *   4. createDraft (cgi-bin/draft/add)
 *
 * 本类只实现 4 个 hook。
 *
 * 凭证路径：~/.config/kb-polish/credentials.json (key: "wechat")
 *   { "app_id": "wx...", "app_secret": "...", "author": "name" }
 */

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { BasePublisher, loadCredentials } from "./base.mjs";
import { IpWhitelistError, detectPublicIp } from "../errors.mjs";
import { proxyFetch } from "../proxy-fetch.mjs";
import { buildMultipartBuffer } from "../multipart.mjs";

const CRED_PATH = join(homedir(), ".config", "kb-polish", "credentials.json");
const FALLBACK_CRED_PATH = join(homedir(), ".config", "mp.config.json");

export default class WechatPublisher extends BasePublisher {
  constructor(config) {
    super(config);
    this.name = "wechat";
    this.displayName = "微信公众号";
    this.token = null;
    this.tokenExpiresAt = 0;
    // 允许测试时注入凭证（避免依赖 ~/.config/kb-polish/credentials.json）
    this._injectedCredentials = config?.credentials || null;
  }

  _getCredentials() {
    if (this._injectedCredentials) return this._injectedCredentials;
    const cred = loadCredentials("wechat");
    if (!cred || !cred.app_id || !cred.app_secret) {
      throw new Error(
        `微信公众号凭证未配置。请在 ~/.config/kb-polish/credentials.json 设置:\n` +
          `  { "wechat": { "app_id": "wx...", "app_secret": "...", "author": "..." } }`
      );
    }
    return cred;
  }

  async getAccessToken() {
    if (this.token && Date.now() < this.tokenExpiresAt - 60_000) {
      return this.token;
    }
    const cred = this._getCredentials();
    const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${cred.app_id}&secret=${cred.app_secret}`;
    const resp = await proxyFetch(url, { signal: AbortSignal.timeout(15_000) });
    const data = await resp.json();
    if (!data.access_token) {
      // === IP 白名单错误（40164）→ 抛结构化错误供顶层处理 ===
      if (data.errcode === 40164) {
        const currentIp = await detectPublicIp();
        throw new IpWhitelistError({
          platform: "wechat",
          currentIp: currentIp || "<未能自动获取，请手动查看>",
          appId: cred.app_id,
          fixUrl: "https://mp.weixin.qq.com",
          expectedTimeSec: 15,
          hint: "同一 appid 每月最多修改 50 次 IP 白名单；修改后实时生效",
        });
      }
      // === 其他错误：保留原行为 ===
      const hint = data.errcode === 40001 || data.errcode === 40125
        ? "AppSecret 无效，请检查 credentials.json"
        : "";
      throw new Error(`access_token 获取失败 (errcode=${data.errcode}: ${data.errmsg})。${hint}`);
    }
    this.token = data.access_token;
    this.tokenExpiresAt = Date.now() + data.expires_in * 1000;
    return this.token;
  }

  async uploadThumbnail(localPath) {
    if (!existsSync(localPath)) {
      throw new Error(`封面图不存在: ${localPath}`);
    }
    const token = await this.getAccessToken();
    const buf = await readFile(localPath);
    const ext = localPath.toLowerCase().endsWith(".png") ? "png" : "jpeg";

    // 不用 FormData：undici v7 + Node v24 的 ProxyAgent + FormData 在 SOCKS5 下 body 丢失
    // 改用手动构造 multipart body 并累积成 Buffer（不是 stream）——
    // wechat API 不支持 chunked transfer encoding (HTTP 412)，
    // Buffer 模式走 Content-Length 才是兼容的
    const { stream, contentType, bodyBuf } = await buildMultipartBuffer([
      { name: "access_token", data: token },
      { name: "type", data: "image" },
      { name: "media", filename: `cover.${ext}`, contentType: `image/${ext}`, data: buf },
    ]);

    const url = `https://api.weixin.qq.com/cgi-bin/material/add_material?access_token=${token}&type=image`;
    const resp = await proxyFetch(url, {
      method: "POST",
      body: bodyBuf,
      headers: { "Content-Type": contentType, "Content-Length": String(bodyBuf.length) },
      signal: AbortSignal.timeout(30_000),
    });
    const respText = await resp.text();
    let data;
    try {
      data = JSON.parse(respText);
    } catch (e) {
      throw new Error(
        `封面上传响应解析失败: status=${resp.status}, text="${respText.slice(0, 200)}"`
      );
    }
    if (!data.media_id) {
      throw new Error(`封面上传失败: ${JSON.stringify(data)}`);
    }
    return data.media_id;
  }

  async uploadContentImage(localPath) {
    if (!existsSync(localPath)) {
      throw new Error(`图片不存在: ${localPath}`);
    }
    const token = await this.getAccessToken();
    const buf = await readFile(localPath);
    const ext = localPath.toLowerCase().endsWith(".png") ? "png" : "jpeg";

    // 不用 FormData（理由见 uploadThumbnail），不用 stream（wechat 不支持 chunked）
    const { bodyBuf, contentType } = await buildMultipartBuffer([
      { name: "access_token", data: token },
      { name: "media", filename: `image.${ext}`, contentType: `image/${ext}`, data: buf },
    ]);

    const url = `https://api.weixin.qq.com/cgi-bin/media/uploadimg?access_token=${token}`;
    const resp = await proxyFetch(url, {
      method: "POST",
      body: bodyBuf,
      headers: { "Content-Type": contentType, "Content-Length": String(bodyBuf.length) },
      signal: AbortSignal.timeout(30_000),
    });
    const respText = await resp.text();
    let data;
    try {
      data = JSON.parse(respText);
    } catch (e) {
      throw new Error(
        `正文图片上传响应解析失败: status=${resp.status}, text="${respText.slice(0, 200)}"`
      );
    }
    if (!data.url) {
      throw new Error(`正文图片上传失败: ${JSON.stringify(data)}`);
    }
    return data.url;
  }

  async createDraft({ title, content, thumbMediaId, author, sourceUrl }) {
    const token = await this.getAccessToken();
    // 微信 cgi-bin/draft/add 要求 articles 数组包装（不是直接 article 对象）
    const body = {
      articles: [
        {
          title,
          author: author || "",
          digest: "",
          content,
          content_source_url: sourceUrl || "",
          thumb_media_id: thumbMediaId,
          need_open_comment: 0,
          only_fans_can_comment: 0,
        },
      ],
    };
    const url = `https://api.weixin.qq.com/cgi-bin/draft/add?access_token=${token}`;
    const resp = await proxyFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await resp.json();
    if (!data.media_id) {
      throw new Error(`创建草稿失败: ${JSON.stringify(data)}`);
    }
    return data.media_id;
  }
}