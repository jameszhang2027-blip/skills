/**
 * Taro CLI require 补链钩子（v2）
 *
 * 背景：pnpm workspace 下 node_modules 顶层存在断链（部分包只在 .pnpm 虚拟 store 里），
 * Taro CLI 运行时 require 这些包会 MODULE_NOT_FOUND。本钩子在解析失败时回落到
 * .pnpm store 中查找真实入口文件。
 *
 * v2 修复：回落时不再直接返回包目录（Node readFileSync 目录会 EISDIR），
 * 而是构造假 parent 模块走一次原生解析，返回真实入口文件（package.json
 * main/exports 或 index.js），并支持包子路径（如 @scope/pkg/dist/xxx）。
 *
 * 用法：node --require ./scripts/taro-require-patch.cjs node_modules/@tarojs/cli/bin/taro build --type h5
 * （通常不直接用，见 scripts/build-taro.cjs）
 */
const Module = require('module');
const path = require('path');
const fs = require('fs');

const APP = path.resolve(__dirname, '..');
const BASE = path.join(APP, 'node_modules/.pnpm');

// 一次性建索引：pkgName -> 包根目录
const index = new Map();
try {
  for (const dir of fs.readdirSync(BASE)) {
    let pkg;
    if (dir.startsWith('@')) {
      // 目录名形如 @scope+pkg@ver_peer... -> @scope/pkg
      const second = dir.indexOf('+');
      pkg = '@' + dir.slice(1, second) + '/' + dir.slice(second + 1);
    } else {
      pkg = dir.split('@')[0];
    }
    const key = pkg.startsWith('@')
      ? '@' + pkg.slice(1).split('/')[0] + '/' + pkg.split('/')[1]
      : pkg;
    const p = path.join(BASE, dir, 'node_modules', pkg);
    if (fs.existsSync(p) && !index.has(key)) index.set(key, p);
  }
} catch (e) { /* .pnpm 不存在时静默跳过 */ }

const orig = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  try {
    return orig.call(this, request, ...args);
  } catch (e) {
    if (e.code === 'MODULE_NOT_FOUND' && typeof request === 'string' && !request.startsWith('.')) {
      const key = request.startsWith('@')
        ? request.split('/').slice(0, 2).join('/')
        : request.split('/')[0];
      const pkgRoot = index.get(key);
      if (pkgRoot) {
        // 子路径：@scope/pkg/sub -> pkgRoot/sub；裸包名 -> pkgRoot
        const rest = request.slice(key.length);
        const target = path.join(pkgRoot, rest);
        if (fs.existsSync(target)) {
          if (fs.statSync(target).isDirectory()) {
            // 目录：走一次原生解析拿到真实入口文件
            try {
              return orig.call(this, target, {
                id: pkgRoot,
                filename: path.join(pkgRoot, 'package.json'),
                paths: Module._nodeModulePaths(path.dirname(pkgRoot)),
              });
            } catch (e2) {
              const idxJs = path.join(target, 'index.js');
              if (fs.existsSync(idxJs)) return idxJs;
            }
          }
          return target;
        }
      }
    }
    throw e;
  }
};
