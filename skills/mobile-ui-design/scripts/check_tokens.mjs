#!/usr/bin/env node
/**
 * mobile-ui-design · Token 硬编码校验 / 自动收敛
 *
 * 用法：
 *   node scripts/check_tokens.mjs <src目录> [--ext=.css,.scss,.wxss,.less,.vue,.tsx,.jsx,.ts,.js]
 *   node scripts/check_tokens.mjs <src目录> --apply        # 自动替换（先写 .bak 备份）
 *   node scripts/check_tokens.mjs <src目录> --report       # 只输出 json 报告
 *
 * 规则来源：references/design-guide.md §2 Design Tokens（默认蓝配色）。
 * 退出码：0 = 无硬编码；1 = 发现硬编码（--apply 后仍有剩余时同样为 1）。
 */
import fs from 'node:fs'
import path from 'node:path'

const DEFAULT_EXTS = ['.css', '.scss', '.wxss', '.less', '.vue', '.tsx', '.jsx', '.ts', '.js', '.html', '.htm']
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'unpackage', '.hbuilderx', 'coverage', 'miniprogram_npm'])

// 颜色（大写键）-> token
const COLOR_TOKENS = {
  '#4D7CFE': '--primary',
  '#2F5FE0': '--primary-deep',
  '#EAF1FF': '--primary-soft',
  '#5B8AFF': '--primary-grad-1',
  '#F4F6FB': '--bg',
  '#FFFFFF': '--card',
  '#1C2333': '--text-main',
  '#8A93A6': '--text-sub',
  '#B4BCCB': '--text-light',
  '#34C77B': '--success',
  '#FF9F43': '--warning',
  '#FF6B6B': '--danger',
  '#E9FAF1': '--success-soft',
  '#FFF4E5': '--warning-soft',
  '#FFECEC': '--danger-soft',
  '#F1F3F8': '--surface-mute',
  '#F2F4F9': '--line',
  '#E9EDF5': '--track',
  '#E3E7EF': '--switch-off',
}

// 圆角（数值字面量）-> token
const RADIUS_TOKENS = { '16px': '--radius', '12px': '--radius-sm', '999px': '--radius-pill', '9999px': '--radius-pill' }

// 阴影（归一化后）-> token
const SHADOW_TOKENS = {
  '0 6px 20px rgba(46,70,130,0.06)': '--shadow',
  '0 10px 26px rgba(77,124,254,0.28)': '--shadow-primary',
}

const DECL_RE = /([\w-]+)\s*:\s*([^;{}]+?)(?=\s*(?:;|\}|!important|$))/mg

const norm = (s) => s.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ',').trim().toLowerCase()
const hexKey = (h) => {
  let k = h.toUpperCase()
  if (k.length === 4) k = '#' + k[1] + k[1] + k[2] + k[2] + k[3] + k[3]
  return k
}
// #fff 是纯白，作为文字色/描边等不能等同于 --card，#fff 只替换"背景类"属性里的值
const WHITE_EXEMPT_VALUE = (prop) => prop === 'color' || prop === 'fill' || prop === 'stroke' || prop === 'border-color' || prop === 'border'
const isWhite = (v) => /^#(fff|ffffff)$/i.test(v.trim())
const isRadiusProp = (p) => /^border-(top-|bottom-)?(?:left-|right-)?radius$/.test(p)
const isShadowProp = (p) => p === 'box-shadow'

/** 去注释与字符串（保持行号：等长空格替换） */
function strip(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length))
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/("|')(?:\\.|(?!\1)[^\\\n])*\1/g, (m) => m[0] + ' '.repeat(Math.max(0, m.length - 2)) + m[m.length - 1])
}

function scan(src, file) {
  const clean = strip(src)
  const rawLines = src.split('\n')
  const lines = clean.split('\n')
  const findings = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!/[:#]/.test(line)) continue
    DECL_RE.lastIndex = 0
    let m
    while ((m = DECL_RE.exec(line)) !== null) {
      const prop = m[1].toLowerCase()
      const val = m[2].trim()
      if (prop.startsWith('--')) continue // token 自身定义
      const hits = []
      if (isRadiusProp(prop) && RADIUS_TOKENS[norm(val)]) hits.push({ kind: 'radius', token: RADIUS_TOKENS[norm(val)] })
      if (isShadowProp(prop) && SHADOW_TOKENS[norm(val)]) hits.push({ kind: 'shadow', token: SHADOW_TOKENS[norm(val)] })
      for (const h of val.match(/#[0-9a-fA-F]{3,6}\b/g) || []) {
        const t = COLOR_TOKENS[hexKey(h)]
        if (!t) continue
        if (t === '--card' && WHITE_EXEMPT_VALUE(prop)) continue // #fff 作前景色不算硬编码
        hits.push({ kind: 'color', token: t })
      }
      for (const h of hits) {
        findings.push({ file, line: i + 1, prop, value: val.slice(0, 80), kind: h.kind, token: h.token, raw: rawLines[i].trim().slice(0, 120) })
      }
    }
  }
  return findings
}

/** 把一行里属于某个 finding 的字面量换成 var() */
function fixDeclLine(line, prop, kind, token) {
  const varRef = `var(${token})`
  const re = new RegExp(`(^|[{;\\s])(${prop}\\s*:\\s*)([^;{}]+)`, 'g')
  return line.replace(re, (mm, pre, head, v) => {
    const vT = v.trim()
    if (kind === 'radius') return RADIUS_TOKENS[norm(vT)] === token ? `${pre}${head}${varRef}` : mm
    if (kind === 'shadow') return SHADOW_TOKENS[norm(vT)] === token ? `${pre}${head}${varRef}` : mm
    // color：整值就是该 hex 则整值替换，否则只替换裸 hex 片段
    if (/^#[0-9a-fA-F]{3,6}$/.test(vT)) return COLOR_TOKENS[hexKey(vT)] === token ? `${pre}${head}${varRef}` : mm
    return pre + head + v.replace(/#[0-9a-fA-F]{3,6}\b/g, (h) => (COLOR_TOKENS[hexKey(h)] === token ? varRef : h))
  })
}

function walk(dir, exts, acc = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name)
    const st = fs.lstatSync(p)
    if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) walk(p, exts, acc) } else if (exts.includes(path.extname(name))) acc.push(p)
  }
  return acc
}

function main() {
  const args = process.argv.slice(2)
  const dir = args.find((a) => !a.startsWith('--'))
  const apply = args.includes('--apply')
  const report = args.includes('--report')
  const extArg = args.find((a) => a.startsWith('--ext='))
  const exts = extArg ? extArg.slice(6).split(',').map((e) => (e.startsWith('.') ? e : '.' + e)) : DEFAULT_EXTS
  if (!dir) { console.error('用法: node scripts/check_tokens.mjs <src目录> [--apply] [--report] [--ext=.css,.scss]'); process.exit(2) }
  if (!fs.existsSync(dir)) { console.error(`路径不存在: ${dir}`); process.exit(2) }
  const files = walk(dir, exts)
  const readAll = () => files.flatMap((f) => { try { return scan(fs.readFileSync(f, 'utf8'), f) } catch { return [] } })
  let all = readAll()
  if (report) { console.log(JSON.stringify({ scanned: files.length, count: all.length, findings: all }, null, 2)); process.exit(all.length ? 1 : 0) }
  if (!all.length) { console.log(`✓ ${files.length} 个文件无硬编码色值/圆角/阴影（默认蓝 token 对照）`); process.exit(0) }
  console.log(`✗ 发现 ${all.length} 处硬编码，涉及 ${new Set(all.map((f) => f.file)).size} 个文件\n`)
  const byToken = {}
  for (const f of all) byToken[f.token] = (byToken[f.token] || 0) + 1
  console.log('按 token 分布：')
  for (const [k, v] of Object.entries(byToken).sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(4)}  ${k}`)
  console.log('\n明细（file:line  prop: value → 建议）：')
  for (const f of all.slice(0, 60)) console.log(`  ${path.relative(dir, f.file)}:${f.line}  ${f.prop}: ${f.value}  →  var(${f.token})`)
  if (all.length > 60) console.log(`  … 其余 ${all.length - 60} 处省略，用 --report 看全量 json`)
  if (!apply) { console.log('\n提示：加 --apply 自动替换为 var() 并生成 .bak 备份'); process.exit(1) }

  // ---- apply ----
  const byFile = {}
  for (const f of all) (byFile[f.file] ||= []).push(f)
  let changed = 0
  for (const [file, fs_] of Object.entries(byFile)) {
    const src = fs.readFileSync(file, 'utf8')
    const lines = src.split('\n')
    for (const f of fs_.sort((a, b) => b.line - a.line)) lines[f.line - 1] = fixDeclLine(lines[f.line - 1], f.prop, f.kind, f.token)
    const out = lines.join('\n')
    if (out !== src) { fs.writeFileSync(file + '.bak', src); fs.writeFileSync(file, out); changed++ }
  }
  console.log(`\n已替换 ${changed} 个文件（原文件备份为 *.bak）`)
  const remain = readAll()
  if (remain.length) {
    console.log(`仍有 ${remain.length} 处未自动替换（复杂值/多值），请手动处理：`)
    for (const f of remain.slice(0, 30)) console.log(`  ${path.relative(dir, f.file)}:${f.line}  ${f.prop}: ${f.value}`)
    process.exit(1)
  }
  console.log('✓ 复查通过，无剩余硬编码')
  process.exit(0)
}

main()
