---
name: wx-studio
display_name: "微信小程序工坊（从零到上线）"
display_name_en: "WeChat Mini Program Studio"
description: |
  一站式构建 + 发布微信小程序（零编程基础可用）。覆盖三层客户：① L1 家庭/个人（个人主体 + 纯本机 + 体验版，全程 ¥0 免费）；② L2 小企业（微信云开发 或 轻量云服务器）；③ L3 企业（高配/自建）。三大模块：账号注册与凭据（AppID/AppSecret/上传密钥/角色权限）、UI 设计系统（轻量 iOS 风 design tokens）、工程构建（Taro+React+TS 脚手架 + H5 预览 + miniprogram-ci 上传）。全程不需要安装微信开发者工具。
description_zh: "从零到上线构建微信小程序的一站式 skill：账号注册与凭据、UI 设计系统、工程构建三合一。三层客户（个人/小企业/企业）均覆盖，默认 L1 纯本机免费方案，无需微信开发者工具"
description_en: "One-stop skill to build and ship WeChat mini programs (no coding required). Three modules: account/credentials, UI design system, and engineering scaffold. Covers personal/small-business/enterprise tiers; defaults to a free L1 local-only setup; no WeChat DevTools needed"
examples_zh:
- "帮我做一个给孩子玩的翻牌配对微信小游戏"
- "给女朋友做一个纪念日倒数小程序，只给我们俩用，数据存本地"
- "做个门店预约小程序，进度要能存到云端"
examples_en:
- "Build a card-matching mini game for my kid"
- "Make an anniversary countdown mini program just for the two of us, local-only"
- "Build a store appointment mini program with cloud sync"
visibility: "public"
icon: "assets/icon.png"
version: "1.0.0"
author: "jameszhang"
agent_created: true
---

# 微信小程序工坊（wx-studio）

帮一个**零编程基础的人**从零做出能扫码的微信小程序。三个模块合为一体：**账号运营**（注册/凭据/角色）→ **UI 设计**（设计系统）→ **工程构建**（脚手架/预览/上传）。设计取向：**免费优先、能不上云就不上云**，默认产物 = 一个传上去就能扫的体验版。

## 铁律（先读）

1. **永不安装微信开发者工具**。验证走 `build:h5` 本地浏览器预览；发布走 `miniprogram-ci` + 上传密钥。详见 `references/build-and-release.md`。
2. **全 Node.js 工具链**，不混 Python；包管理只用 pnpm（禁 npm install）。
3. **免费优先**：默认 L1 纯本机（¥0 永久）；任何要花钱的依赖在方案阶段就明确告知用户。
4. **分步推进**：需求 → UI → 技术方案 → 实现，每步验收后再进下一步。
5. **运行时验收**：构建通过 ≠ 可用；必须 H5 真跑起来 + 关键功能可点 + 真机可扫。
6. **凭据安全**：AppSecret 绝不进前端/仓库；上传密钥只存本地 `private.*.key`（已 gitignore）。

## 三层客户（快速选型）

| 层级 | 谁 | 推荐主体 | 数据方案 | 成本 | 入口 |
|------|----|---------|---------|------|------|
| L1 家庭/个人 | 给孩子做游戏、情侣/亲友小工具 | 个人主体 | 纯本机 + 导出导入 | ¥0 | 本文档「阶段 3」 |
| L2 小企业 | 门店预约、多端同步 | 企业/个体户 | 微信云开发 或 轻量服务器 | ~¥19.9/月 或 ~¥100+/年 | `references/free-services.md` |
| L3 企业 | 商用、支付、高并发 | 企业主体 | 高配云/自建 | 按需 | `references/free-services.md` |

完整对比含「个人 vs 企业主体、AppID/AppSecret/上传密钥/IP 白名单、角色权限（管理员/开发者/体验成员）」见 `references/account-registration.md`。

## 工作流

### 阶段 0：需求 + 主体选型（不可跳过）

1. 澄清：给谁用？核心功能一句话？要不要联网同步/付费？个人还是企业主体？
2. 定数据方案（L1/L2/L3，见 `references/data-and-sync.md` 与 `free-services.md`）。**默认 L1 起步**。
3. 输出简明方案（功能列表 + 页面结构 + 数据方案 + 成本）给用户确认。交互/布局先画低保真示意图再让用户选。
4. 主体选型是**不可逆**决策，先在 `references/account-registration.md` §1 想清楚（个人不能升级企业）。

### 阶段 1：UI 设计

- 加载 `references/ui-design-guide.md`，按「轻量 iOS 风」设计系统产出页面骨架/组件/tokens。
- 配色按产品类型选主色（用户有品牌色优先用）。
- 产出（HTML 设计稿 或 Taro 页面代码）经用户确认后再进工程。

### 阶段 2：工程构建

1. **写页面代码前必读 `references/app-redlines.md`**（真机红线：hover-class、zustand 选择器、存储适配、双端 SDK…）。
2. **做功能设计前过 `references/design-principles.md`**（完成态钩子、防捷径信息通道、难度个性化…）。
3. 解压脚手架 `unzip assets/scaffold.zip -d 新项目目录/app`，替换占位符：`MINI_PROGRAM_NAME`、`PROJECT_NAME`、`DATE_TODAY`、`DESC`、`KEY_FILE`；`project.config.json` 的 `appid` 先留占位。示例页依赖 `stores/demo.ts`（计数器 demo），开发自己页面时连同示例页一起替换/删除。
4. `pnpm install` → `pnpm preview:h5` → 浏览器开 `http://127.0.0.1:8088/#/pages/index/index`（**必须带 `#/` hash 路由**）确认示例页可点。
5. 每轮改动验证链：`tsc --noEmit` → `vitest run` → `pnpm build:h5` → 浏览器/截图验收。

### 阶段 3：账号注册 + 发布（首次需用户配合）

0. **先弹可视化引导网页**：启动 `node scripts/serve-guide.cjs`（127.0.0.1:8090），用预览面板打开——用户直接看「注册 / AppID / 上传密钥 / 体验成员」图文教程 + 教学视频占位（`guide/index.html`），比纯文档友好；标题用热点词「普通人如何免费开发自己的微信小程序？」。
1. 首次发布，按 `references/build-and-release.md` §0 + `account-registration.md` 引导用户：注册主体 → 拿 AppID → 下载上传密钥 → 关 IP 白名单 → 加体验成员。**引导方式三级**（`account-registration.md` §注册引导）：A 纯文档 / B 浏览器自动化 / C 最大化自动——先探测用户是否具备浏览器控制能力再选级；人脸识别、本人扫码、短信验证码等实名关卡只能用户本人做，其余 AI 尽量代劳。代填进 `project.config.json` 与密钥路径。
2. 日常发布：bump `src/version.ts` 的 APP_VERSION → `pnpm build:weapp` → `NODE_OPTIONS="--max-old-space-size=1536" node scripts/upload.mjs <版本> "<变更摘要>"` → 用户后台「版本管理 → 选为体验版」。
3. 真机问题排查走「运维中心 → 实时日志」（error-report 已内置），配合 app.tsx 诊断弹窗。
4. 体验版二维码 7 天过期 → 让成员用「微信下拉 → 最近使用的小程序」直接进（见 `account-registration.md` §5）。

## 参考文件（按需加载）

| 文件 | 何时读 |
|------|--------|
| `references/account-registration.md` | 选主体、注册、拿凭据、管成员、发布时 |
| `references/ui-design-guide.md` | 做 UI 设计 / 美化页面时 |
| `references/app-redlines.md` | 写任何页面/组件代码之前 |
| `references/design-principles.md` | 做功能设计、评审交互方案时 |
| `references/free-services.md` | 选数据方案、需要联网/存储/后端时 |
| `references/build-and-release.md` | 首次搭环境、每次发版、真机排查时 |
| `references/data-and-sync.md` | 设计数据层、加云同步、做内容管线时 |
| `assets/scaffold.zip` | 阶段 2 解压为项目起点（平台限两级目录，脚手架内嵌为 zip，用时解压） |
| `guide/` + `scripts/serve-guide.cjs` | 阶段 3 弹出可视化注册引导网页（图文教程 + 视频占位 + 微信人工支持二维码） |

## 已知坑速查（详见 references）

- 后台跑构建**禁挂管道**（stdio 阻塞假死），输出落文件；内存紧时 `NODE_OPTIONS="--max-old-space-size=1024"`（上传 1536）防 SIGKILL。
- terser `ascii_only` 必须 false，否则中文产物体积翻倍、主包超 2048KB。
- `:active` 真机无效——按压反馈用 hover-class；Taro Text 不支持 hoverClass。
- 上传密钥 ≠ AppSecret；AppSecret 只放服务端。
- 家庭宽带不能备案，别拿旧电脑当公网服务器（见 free-services.md 方案 B）。