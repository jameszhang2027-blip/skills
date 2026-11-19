#!/usr/bin/env node
/**
 * TabDub production server.
 * Zero npm dependencies — Node built-ins only.
 * Serves ./dist and ./models with the COOP/COEP headers required by
 * ffmpeg.wasm multithreading (SharedArrayBuffer).
 */
import http from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)))
const DIST = join(ROOT, 'dist')
const MODELS = join(ROOT, 'models')
const PORT = Number(process.env.PORT || 3210)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
  '.ass': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
}

const COI = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  // credentialless (not require-corp): keeps SharedArrayBuffer for ffmpeg.wasm
  // multithreading while ALLOWING cross-origin fetches to hosts that don't send
  // Cross-Origin-Resource-Policy (huggingface.co / hf-mirror.com model CDN).
  // require-corp would block those with a misleading CORS error.
  'Cross-Origin-Embedder-Policy': 'credentialless',
  // allow the page itself to be framed nowhere, keep it simple
  'X-Content-Type-Options': 'nosniff',
}

function serve(res, filePath) {
  const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream'
  const size = statSync(filePath).size
  res.writeHead(200, {
    ...COI,
    'Content-Type': type,
    'Content-Length': size,
    'Cache-Control': filePath.includes(`${MODELS}`) ? 'public, max-age=604800' : 'no-cache',
  })
  createReadStream(filePath).pipe(res)
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`)
  let pathname = decodeURIComponent(url.pathname)

  // models live outside dist
  if (pathname.startsWith('/models/')) {
    const rel = normalize(pathname.slice('/models/'.length)).replace(/^(\.\.[/\\])+/, '')
    const filePath = join(MODELS, rel)
    if (existsSync(filePath) && statSync(filePath).isFile()) return serve(res, filePath)
    res.writeHead(404, COI).end('model not found')
    return
  }

  // static dist with SPA fallback (missing file or directory → index.html)
  const rel = normalize(pathname).replace(/^([/\\]|\.\.)+/, '')
  let filePath = join(DIST, rel)
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(DIST, 'index.html')
  }
  if (existsSync(filePath) && statSync(filePath).isFile()) return serve(res, filePath)
  res.writeHead(404, COI).end('not found')
})

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('[tabdub] dist/ not found — run `pnpm build` first.')
  process.exit(1)
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[tabdub] ready → http://127.0.0.1:${PORT}`)
})
