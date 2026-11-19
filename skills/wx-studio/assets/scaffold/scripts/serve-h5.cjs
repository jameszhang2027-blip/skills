#!/usr/bin/env node
/**
 * 零依赖 H5 静态服务器（Node 标准库实现，替代 python -m http.server）
 *
 * 特性：
 *  - 服务 dist-h5（或 --dir 指定目录）
 *  - SPA 路由回退：非静态资源路径回退到 index.html（Taro H5 hash 路由其实不需要，但更稳）
 *  - 正确的 Content-Type / UTF-8 / 缓存头
 *
 * 用法：node scripts/serve-h5.cjs [--dir dist-h5] [--port 8088]
 * 或：npm run serve:h5
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const APP = path.resolve(__dirname, '..');
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : def;
};

const root = path.resolve(APP, arg('dir', 'dist-h5'));
const port = Number(arg('port', 8088));
const host = '127.0.0.1';

if (!fs.existsSync(path.join(root, 'index.html'))) {
  console.error(`[serve-h5] ${root} 下没有 index.html，请先运行 npm run build:h5`);
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  try {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let filePath = path.normalize(path.join(root, urlPath));
    // 防目录穿越
    if (!filePath.startsWith(root)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
    // SPA 回退：文件不存在时返回 index.html
    if (!fs.existsSync(filePath)) {
      filePath = path.join(root, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    const isHashedAsset = /[\w-]{8}\.\w+$/.test(path.basename(filePath));
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  } catch (e) {
    res.writeHead(500).end('Internal Error');
  }
});

server.listen(port, host, () => {
  console.log(`\n  super-word H5 预览已启动 🎉\n`);
  console.log(`  ➜  Local:   http://${host}:${port}/`);
  console.log(`  ➜  Dir:     ${root}`);
  console.log(`\n  Ctrl+C 停止\n`);
});
