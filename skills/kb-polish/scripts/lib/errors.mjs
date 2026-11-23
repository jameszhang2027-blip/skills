/**
 * lib/errors.mjs — 平台 publisher 共享的错误类型
 *
 * 设计目标：
 *   - 顶层 CLI（polish.mjs 的 step7 catch）能通过 instanceof 识别特定错误
 *   - 错误携带"修复所需的所有上下文"（currentIp、fixUrl、expectedTimeSec），
 *     让 CLI 能直接渲染友好提示，不用在调用栈里反复查
 *   - 错误对象同时提供 toHuman() 和 toJSON()，兼顾人类阅读和 Claude 解析
 */

/**
 * IP 白名单错误（典型场景：微信 errcode=40164）
 *
 * 抛出方：wechat.mjs getAccessToken()
 * 处理方：polish.mjs step7 catch → 渲染指引 + readline 询问重试
 */
export class IpWhitelistError extends Error {
  /**
   * @param {object} opts
   * @param {string} opts.platform          平台名（"wechat"）
   * @param {string} opts.currentIp         当前出口 IP（已通过 detectPublicIp 拿到）
   * @param {string} opts.appId             公众号 app_id（用于去后台定位）
   * @param {string} opts.fixUrl            后台配置 URL（mp.weixin.qq.com/...）
   * @param {number} [opts.expectedTimeSec=15]  白名单修改后多久生效（秒）
   * @param {string} [opts.hint]            额外提示（如"每月 50 次限额"）
   */
  constructor({ platform, currentIp, appId, fixUrl, expectedTimeSec = 15, hint = "" }) {
    super(`[${platform}] 当前出口 IP (${currentIp}) 不在 IP 白名单中`);
    this.name = "IpWhitelistError";
    this.platform = platform;
    this.currentIp = currentIp;
    this.appId = appId;
    this.fixUrl = fixUrl;
    this.expectedTimeSec = expectedTimeSec;
    this.hint = hint;
  }

  /** 人类可读的多行错误提示（直接 console.error 输出） */
  toHuman() {
    const lines = [
      ``,
      `  ✗ 推送失败：当前出口 IP (${this.currentIp}) 不在公众号 IP 白名单中`,
      ``,
      `  修复方法（${this.expectedTimeSec} 秒内生效）：`,
      `    1. 登录 ${this.fixUrl}`,
      `    2. 设置与开发 → 基本配置 → 公众号开发信息 → IP 白名单`,
      `    3. 添加 IP：${this.currentIp}`,
      `    4. 保存后等待 ${this.expectedTimeSec} 秒`,
    ];
    if (this.hint) {
      lines.push(``, `  ⚠ ${this.hint}`);
    }
    return lines.join("\n");
  }

  /** 机器可读的 JSON 摘要（stderr 末尾输出，让 Claude / 日志工具解析） */
  toJSON() {
    return {
      error_type: "ip_whitelist",
      platform: this.platform,
      current_ip: this.currentIp,
      app_id: this.appId ? this.appId.slice(0, 8) + "..." : null,
      fix_url: this.fixUrl,
      expected_time_sec: this.expectedTimeSec,
      hint: this.hint || null,
    };
  }
}

/**
 * 获取当前出口公网 IP
 *
 * 多 provider fallback（任一可用即返回）：
 *   1. https://api.ipify.org
 *   2. https://ifconfig.me/ip
 *   3. https://icanhazip.com
 *
 * @returns {Promise<string|null>} IP 字符串；全部失败返回 null
 */
export async function detectPublicIp() {
  const providers = [
    "https://api.ipify.org",
    "https://ifconfig.me/ip",
    "https://icanhazip.com",
  ];
  for (const url of providers) {
    try {
      const resp = await fetch(url, {
        signal: AbortSignal.timeout(5_000),
        headers: { Accept: "text/plain" },
      });
      if (!resp.ok) continue;
      const ip = (await resp.text()).trim();
      // 简单 IPv4 校验
      if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip)) {
        return ip;
      }
    } catch {
      // 单个 provider 失败不影响下一个
    }
  }
  return null;
}
