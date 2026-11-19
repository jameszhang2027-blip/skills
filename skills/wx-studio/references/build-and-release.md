# 构建与发布全流程（无微信开发者工具方案）

⚠️ 硬性禁令：**永远不要安装/建议安装微信开发者工具**。替代路径：
- 体验/验证：`build:h5` 编译网页版 + 本地静态服务器浏览器预览（也可用任意浏览器自动化工具截图验收）。
- 真机预览/上传发布：`miniprogram-ci`（Node 库）+ 真实 appid + 上传密钥。

## 0. 前置：用户需要在微信后台人工做的事（每步给用户明确指引）

> 账号选型（个人 vs 企业）、凭据速查、角色权限的完整版见 `account-registration.md`。这里只列上传发布当天要做的关键几步。

1. **注册小程序并选主体**：mp.weixin.qq.com → 立即注册 → 小程序。个人主体免费（不能微信支付、类目受限）；企业主体需营业执照 + 认证/对公打款验证。主体选定后**不可改**，动手前先想清楚（详见 `account-registration.md` §1）。
2. **拿 AppID**：登录后「设置 → 基本设置」→ 账号信息里的 AppID(小程序ID)，形如 `wx` + 16 位。填进 `project.config.json`。
3. **下载上传密钥**：「开发管理 → 开发设置 → 小程序代码上传」→ 生成并下载密钥文件（后缀 .key，形如 `private.xxx.key`）。
   ⚠️ 密钥文件只下载一次，丢了只能重置（旧密钥即时失效）。存到项目 `app/private.<名字>.key`（已被 .gitignore 忽略）。
   ⚠️ **上传密钥 ≠ AppSecret**：miniprogram-ci 上传代码用的是这个 .key 文件，不是 AppSecret。
4. **处理 IP 白名单**：同页面「IP 白名单」——miniprogram-ci 上传时校验来源 IP；**不想折腾直接关闭白名单**（最省事），开着就把上传机器出口 IP 加进去。
5. **（L1 纯本机可跳过）AppSecret**：「开发管理 → 开发设置」里获取/重置。仅服务端接口（如 code2Session 换 openid）用到；**绝不写进前端代码、绝不提交 git**。
6. **体验成员**：「成员管理 → 体验成员」添加微信号（个人主体上限 15 人），否则扫体验码提示无权限。
7. （可选）**同声传译插件**（需要 TTS 发音时）：「设置 → 第三方设置 → 插件管理」搜索添加「同声传译 WechatSI」，版本号须与 `app.config.ts` 的 plugins 声明一致。

## 1. 日常开发循环

```bash
pnpm install                      # ⚠️ 本项目链是 pnpm，禁止 npm install（毁软链 node_modules）
pnpm build:h5                     # H5 产物到 dist-h5/
pnpm serve:h5                     # 127.0.0.1:8088 静态服务器
pnpm preview:h5                   # 构建+预览一条龙
# 浏览器地址必须带 hash 路由：http://127.0.0.1:8088/#/pages/xxx/index
# 不带 #/ 会被重定向回首页（截图验收 MD5 全同的坑）
```

## 2. 构建注意事项

- **构建走包装脚本** `node scripts/build-taro.cjs <h5|weapp>`：自动清输出目录（某些受限执行环境会拦截 Taro 的批量删除导致挂起）+ require 补链（pnpm 顶层断链回落 .pnpm store）。
- **spawnSync 挂死**：在 agent shell 宿主环境用 spawnSync 启动 taro 会被子进程 stdio 管道阻塞（几十分钟无输出假死）——包装脚本必须用异步 spawn + exit 事件转发（脚手架已内置）。
- **后台跑构建禁挂管道**：`node ... 2>&1 | tail` 后台跑会 stdio 阻塞假死。后台跑必须输出落文件（`> /tmp/x.log 2>&1`）或前台跑。
- **宿主内存压力 SIGKILL（exit 137）**：swap 紧张时构建/上传裸 node 会被系统杀。构建加 `NODE_OPTIONS="--max-old-space-size=1024"`，上传用 1536。
- **验证构建真完成**：查产物 mtime + grep 新代码特征字符串（旧产物可能残留，按新 hash 文件判断）。
- **主包体积红线 2048KB**：terser `ascii_only` 必须为 false（见 config/index.ts 注释）；内容 JSON 一律紧凑输出；再加内容前考虑独立分包（subPackages）。
- **pnpm 10+ 首次 install 报 `ERR_PNPM_IGNORED_BUILDS`**：pnpm 默认忽略依赖 postinstall，而 Taro 的原生二进制（@tarojs/binding / @swc/core / esbuild）必须跑 postinstall，否则构建时缺二进制失败。脚手架已内置 `pnpm-workspace.yaml` 的 `allowBuilds` 白名单（全 true）。依赖升级后若再报此错，用 `pnpm approve-builds` 重新生成本名单。（2026-11-17 实测修复）

## 3. 上传体验版

```bash
pnpm build:weapp
NODE_OPTIONS="--max-old-space-size=1536" node scripts/upload.mjs 0.1.0 "版本说明"
```

上传成功后**用户人工操作**：mp.weixin.qq.com → 版本管理 → 开发版本 → 勾选最新 → 「选为体验版」→ 预览/下载二维码 → 体验成员扫码。

> ⓘ **体验版二维码 7 天过期**：过期重新生成即可；**更省事的规避办法**——体验成员扫一次码打开后，小程序会进微信「下拉 → 最近使用的小程序」，以后直接从那里点进去，不再依赖二维码。体验版本身不过期（网上「14 天失效」是混淆了「试用小程序」），账号正常、成员在名单内就能一直用。

## 4. 版本管理约定

- `src/version.ts` 的 `APP_VERSION` 单一事实源，发版前 bump。
- 语义：破坏性改版 +1 大位（0.8→0.9），功能迭代 +0.1，纯修复 +0.0x。
- 每个体验版都写上传备注（变更摘要），后台可追溯。

## 5. 真机问题排查（无开发者工具）

- **实时日志**：mp.weixin.qq.com → 开发管理 → 运维中心 → 实时日志——`error-report.ts` 上报的内容都在这。真机白屏/崩溃先查这里。
- 诊断弹窗：app.tsx 的 `DIAGNOSE = true` 时任何运行时错误直接弹窗上屏（开发期开着，稳定后关）。
- 常见白屏根因：plugins 声明与后台不一致、ES6+ 语法未被转译（确认上传 setting es6:true）、顶层调用 weapp-only 全局对象。
