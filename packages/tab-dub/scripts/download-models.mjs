#!/usr/bin/env node
/**
 * Download local models (plan §8 risk#1: huggingface.co unreachable in CN).
 * Uses hf-mirror.com with fallback to huggingface.co.
 * Layout served by server.js at /models/whisper-base/... and /models/kokoro/...
 */
import { mkdirSync, existsSync, writeFileSync, createWriteStream, unlinkSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'

const ROOT = new URL('..', import.meta.url).pathname
const MIRRORS = ['https://hf-mirror.com', 'https://huggingface.co']

const WHISPER_FILES = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer_config.json',
  'tokenizer.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
]

const KOKORO_FILES = [
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/model_quantized.onnx',
]

async function fetchWithMirror(rel) {
  let lastErr
  for (const host of MIRRORS) {
    const url = `${host}/${rel}`
    try {
      const res = await fetch(url, { redirect: 'follow' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res
    } catch (e) {
      lastErr = e
      console.warn(`  mirror failed: ${host} (${e.message})`)
    }
  }
  throw lastErr
}

async function downloadFile(rel, dest) {
  if (existsSync(dest)) {
    console.log(`  skip (exists): ${rel}`)
    return
  }
  mkdirSync(dirname(dest), { recursive: true })
  console.log(`  downloading: ${rel}`)
  const res = await fetchWithMirror(rel)
  if (res.body) {
    const tmp = dest + '.tmp'
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp))
    // sanity: JSON files must parse
    if (dest.endsWith('.json')) {
      try {
        JSON.parse(await fsPromises.readFile(tmp, 'utf8'))
      } catch {
        unlinkSync(tmp)
        throw new Error(`invalid JSON from mirror: ${rel}`)
      }
    }
    renameSync(tmp, dest)
    const size = statSync(dest).size
    console.log(`  done (${Math.round((size / 1024 / 1024) * 10) / 10} MB)`)
  } else {
    const text = await res.text()
    writeFileSync(dest, text)
  }
}

import { renameSync, statSync } from 'node:fs'
import * as fsPromises from 'node:fs/promises'

const which = process.argv[2] || 'all'
const tasks = []
if (which === 'all' || which === 'whisper') {
  for (const f of WHISPER_FILES) {
    tasks.push(() => downloadFile(`Xenova/whisper-base/resolve/main/${f}`, join(ROOT, 'models', 'whisper-base', f)))
  }
}
if (which === 'all' || which === 'whisper-small') {
  for (const f of WHISPER_FILES) {
    tasks.push(() => downloadFile(`Xenova/whisper-small/resolve/main/${f}`, join(ROOT, 'models', 'whisper-small', f)))
  }
}
if (which === 'all' || which === 'kokoro') {
  for (const f of KOKORO_FILES) {
    tasks.push(() => downloadFile(`onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/${f}`, join(ROOT, 'models', 'kokoro', f)))
  }
}

console.log(`[tabdub] downloading ${tasks.length} model files…`)
for (const t of tasks) {
  try {
    await t()
  } catch (e) {
    console.error(`  FAILED: ${e.message}`)
  }
}
console.log('[tabdub] done.')
