// ============================================================
// 小程序上传脚本（miniprogram-ci，替代微信开发者工具）
// 用法：
//   1. 把公众平台下载的代码上传密钥存为 app/private.<name>.key（已被 .gitignore 忽略）
//   2. project.config.json 的 appid 换成真实 appid
//   3. npm run build:weapp  （先编译产物到 dist/）
//   4. node scripts/upload.mjs [版本号] [备注]
// 产物：上传到微信后台「版本管理 → 开发版本」，再到网页后台手动设为体验版
// ⚠️ 宿主内存紧张时加 NODE_OPTIONS="--max-old-space-size=1536" 防 SIGKILL
// ============================================================
import ci from 'miniprogram-ci'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectPath = path.resolve(__dirname, '..')
// KEY_FILE 占位符：替换为你的密钥文件名，如 private.myapp.key
const keyPath = path.join(projectPath, 'KEY_FILE')

if (!fs.existsSync(keyPath)) {
  console.error(`❌ 找不到上传密钥: ${keyPath}`)
  console.error('   到 mp.weixin.qq.com → 开发管理 → 开发设置 → 小程序代码上传 下载密钥，')
  console.error('   保存为 app/KEY_FILE（已被 .gitignore 忽略，不会入库）')
  process.exit(1)
}

// 防呆：dist 必须是 weapp 产物（有 app.json）。
// build:h5 的产物上传会在 ci 阶段报无意义的错误。
const distAppJson = path.join(projectPath, 'dist', 'app.json')
if (!fs.existsSync(distAppJson)) {
  console.error('❌ dist/ 不是小程序产物（缺少 app.json）。')
  console.error('   先运行: npm run build:weapp  （build:h5 的产物会被覆盖，属正常）')
  process.exit(1)
}

const version = process.argv[2] || `0.1.${Date.now()}`
// DESC 占位符：小程序名（上传备注）
const desc = process.argv[3] || 'DESC'

const project = new ci.Project({
  appid: JSON.parse(fs.readFileSync(path.join(projectPath, 'project.config.json'), 'utf8')).appid,
  type: 'miniProgram',
  projectPath,
  privateKeyPath: keyPath,
  ignores: ['node_modules/**/*', 'src/**/*', 'config/**/*', 'scripts/**/*', 'private.*']
})

try {
  const result = await ci.upload({
    project,
    version,
    desc,
    setting: {
      es6: true, // 微信后台做 ES6+ → ES5 转译，兜底低版本 JS 引擎（真机白屏修复）
      minifyJS: false, // Taro(vite) 构建时已压缩；miniprogram-ci 的二次压缩
      minifyWXSS: false, // 在 pnpm 严格结构下缺传递依赖，且收益为负
      minify: false,
      codeProtect: false
    },
    robot: 1,
    onProgressUpdate: (task) => {
      if (task._status === 'done' || task._msg) console.log(`  ${task._msg || task.status}`)
    }
  })
  console.log(`\n✅ 上传成功！版本 ${version}`)
  console.log(`   包大小: ${((result.subPackageInfo?.[0]?.size || 0) / 1024).toFixed(0)} KB`)
  console.log('   下一步：mp.weixin.qq.com → 版本管理 → 开发版本 → 选为体验版 → 生成体验二维码')
} catch (e) {
  console.error('❌ 上传失败:', e.message)
  process.exit(1)
}
