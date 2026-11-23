/**
 * multipart.mjs — 手动构造 multipart/form-data body
 *
 * 背景：
 *   undici v7 + Node v24 的 ProxyAgent + 原生 FormData 在 SOCKS5 代理下
 *   会触发 "media data missing" (errcode 41005)——multipart body 丢失。
 *
 * 修法：
 *   不用 FormData，手动拼 multipart 字节。
 *   提供两种模式：
 *     - buildMultipartStream: 返回 Readable stream（适合流式场景）
 *     - buildMultipartBuffer: 返回 Buffer + 完整 headers（适合一次性 POST）
 *
 *   wechat API 不支持 chunked transfer encoding（HTTP 412），
 *   所以 wechat 走 Buffer 模式（Content-Length 头）。
 *
 * 用法（Buffer 模式，wechat 推荐）：
 *   import { buildMultipartBuffer } from "./lib/multipart.mjs";
 *   const { bodyBuf, contentType } = await buildMultipartBuffer([
 *     { name: "access_token", data: "xxx" },
 *     { name: "media", filename: "cover.jpg", contentType: "image/jpeg", data: buffer },
 *   ]);
 *   const resp = await fetch(url, {
 *     method: "POST",
 *     body: bodyBuf,
 *     headers: { "Content-Type": contentType, "Content-Length": String(bodyBuf.length) },
 *   });
 */

import { Readable } from "node:stream";

const CRLF = "\r\n";

/**
 * 构造 multipart/form-data body stream
 *
 * @param {Array<{name: string, data?: string|Buffer, filename?: string, contentType?: string}>} parts
 * @returns {{ stream: Readable, contentType: string }}
 */
export function buildMultipartStream(parts) {
  if (!Array.isArray(parts) || parts.length === 0) {
    throw new Error("parts 必须是非空数组");
  }

  const boundary = `----kb-form-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const buffers = [];

  for (const p of parts) {
    if (!p.name) {
      throw new Error("每个 part 必须有 name 字段");
    }

    // 头部
    let header = `--${boundary}${CRLF}`;
    if (p.filename) {
      header += `Content-Disposition: form-data; name="${p.name}"; filename="${p.filename}"${CRLF}`;
      header += `Content-Type: ${p.contentType || "application/octet-stream"}${CRLF}${CRLF}`;
    } else {
      header += `Content-Disposition: form-data; name="${p.name}"${CRLF}${CRLF}`;
    }
    buffers.push(Buffer.from(header, "utf-8"));

    // 数据
    if (p.data == null) {
      // skip 空字段（但仍占一行，server 端会拿到空字符串）
      buffers.push(Buffer.from("", "utf-8"));
    } else if (Buffer.isBuffer(p.data)) {
      buffers.push(p.data);
    } else {
      buffers.push(Buffer.from(String(p.data), "utf-8"));
    }

    // 段尾 CRLF
    buffers.push(Buffer.from(CRLF, "utf-8"));
  }

  // 终止 boundary
  buffers.push(Buffer.from(`--${boundary}--${CRLF}`, "utf-8"));

  return {
    stream: Readable.from(buffers),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

/**
 * 把 stream 累积成 Buffer（测试用）
 *
 * @param {Readable} stream
 * @returns {Promise<Buffer>}
 */
export async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * 构造 multipart/form-data body Buffer（一次性 POST）
 *
 * 与 buildMultipartStream 等价，但返回完整 Buffer 而非 stream。
 * 适合 wechat 这种不支持 chunked transfer encoding 的 API。
 *
 * @param {Array<{name: string, data?: string|Buffer, filename?: string, contentType?: string}>} parts
 * @returns {Promise<{ stream: Readable, contentType: string, bodyBuf: Buffer }>}
 */
export async function buildMultipartBuffer(parts) {
  const { stream, contentType } = buildMultipartStream(parts);
  const bodyBuf = await streamToBuffer(stream);
  return { stream, contentType, bodyBuf };
}
