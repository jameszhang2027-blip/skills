#!/usr/bin/env node
/**
 * 注册引导网页本地服务器（零依赖，Node 标准库）
 * 用途：AI 在「注册 / 上传凭据」环节自动本脚本，弹出一个本地网页给用户看
 *       「如何注册小程序、拿 AppID、下载上传密钥、加体验成员」的图文教程，
 *       把纯文档引导升级成可视化引导（无需部署服务器，仅本机访问）。
 * 用法：node scripts/serve-guide.cjs [--port 8090]
 */
const http = require('http')
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..', 'assets', 'guide')
const i = process.argv.indexOf('--port')
const PORT = i > -1 ? Number(process.argv[i + 1]) : 8090
const HOST = '127.0.0.1'

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error('[serve-guide] 找不到 assets/guide/index.html')
  process.exit(1)
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
}

const server = http.createServer((req, res) => {
  try {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    let fp = path.normalize(path.join(ROOT, urlPath))
    if (!fp.startsWith(ROOT)) {
      res.writeHead(403).end('Forbidden')
      return
    }
    if (fs.existsSync(fp) && fs.statSync(fp).isDirectory()) {
      fp = path.join(fp, 'index.html')
    }
    if (!fs.existsSync(fp)) fp = path.join(ROOT, 'index.html')
    const ext = path.extname(fp).toLowerCase()
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    })
    fs.createReadStream(fp).pipe(res)
  } catch (e) {
    res.writeHead(500).end('Internal Error')
  }
})

server.listen(PORT, HOST, () => {
  console.log('\n  注册引导页已启动')
  console.log('  ➜  http://' + HOST + ':' + PORT + '/')
  console.log('  （在浏览器 / 内置预览打开该地址，引导用户完成注册与凭据配置）\n')
})