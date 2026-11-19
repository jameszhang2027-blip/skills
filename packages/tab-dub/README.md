# TabDub

**Subtitle translation & AI dubbing for short videos, entirely in your browser tab.**
Zero install · Zero upload · Zero cost.

浏览器的字幕翻译配音工坊：上传中文视频 → 本地语音识别 → 翻译成英文（借助任意 AI）→ 逐句校对 → AI 配音 → 烧录成片。**视频全程不离开你的电脑。**

> ⚠️ 定位：**10 分钟以内短视频**。超过 10 分钟会提示（浏览器内存上限），超过 20 分钟强烈建议先粗剪。

## 特性

- 🔒 **隐私**：识别、合成、导出全部在浏览器本地完成，视频不上传
- 💰 **免费**：无 API key、无账号、无额度——唯一网络请求是本机静态服务
- 🌐 **翻译外包协议**：一键复制带行号的中文字幕 + 提示词给豆包/ChatGPT 等，粘贴回译文自动对齐（错位标黄，绝不静默错位）
- ⏱ **时长检查器**：每句按语速预估朗读时长，🟢放得下 / 🟡可加速 / 🔴需缩句（附缩句提示词）
- 🎙 **AI 配音**：Kokoro 多音色，自动按时间槽调速（上限 1.25x 保自然听感）
- ✂️ **裁剪级联**：任意时刻裁剪，字幕/配音自动平移，跨剪切点标黄，快照可撤销
- 🎨 **字幕样式**：字体/颜色/描边/背景框/位置/双语分行，所见即所得
- 📦 **导出**：烧录成片 mp4（WebCodecs 硬件加速，10 分钟片约 2~3 分钟）/ 仅替换配音（秒级）/ SRT（英/中/双语）/ ASS / TXT

## 快速开始

```bash
pnpm install        # 安装依赖
pnpm models         # 下载本地模型（自动走 hf-mirror.com 镜像，约 250MB）
pnpm build          # 构建
pnpm start          # 启动 → http://127.0.0.1:3210
```

开发模式：`pnpm dev`（Vite 热更新，响应头已内置）。
逻辑自测：`pnpm selftest`。

> 需要 Chrome / Edge（WebCodecs 硬件加速导出；Safari 自动降级到 ffmpeg.wasm 兜底，较慢）。

## 工作流

1. **上传**视频（本地读取）
2. 自动 **Whisper 识别**（中文，句级时间戳；WebGPU 加速，模型本地加载）
3. 校对中文 → 点「**复制全部**」→ 粘给任意 AI 翻译 → 译文贴回 → **导入**（行号自动对齐）
4. 逐句校对英文，超时句一键复制缩句提示词
5. 选音色 **全部配音**（自动适配时长）→ 试听
6. 调字幕样式（预览实时所见即所得）
7. **导出成片**（字幕烧录 + 配音混音）或单独导出字幕文件

## 隐私边界

视频、音频、识别、合成全部在本机。唯一出机数据：你**主动复制**给外部 AI 翻译的字幕文本。

## 技术栈

Vite · React 18 · TypeScript · Tailwind 4 · Zustand · Dexie(IndexedDB) ·
@ffmpeg/ffmpeg(multithread) · @huggingface/transformers(Whisper) · kokoro-js · WebCodecs + mp4-muxer · mp4box

## License

MIT

## 部署（GitHub Pages / 任意静态托管）

纯静态应用：`dist/`（含 ffmpeg wasm core + ORT 运行时，约 120MB）+ 可选的 `models/` 目录，无后端、无数据库（项目数据存浏览器 IndexedDB）。

**模型来源是运行时可配置的**（应用内 侧栏 →「模型与网络设置」），四个选项：

| 来源 | 地址 | 适用 |
|---|---|---|
| 本站内置 | 同源 `/models/` | 自有主机随站点部署模型；加载最快、可离线复用 |
| HuggingFace 官方 | huggingface.co 官方模型仓库 | **Pages 部署推荐**；无需自存任何模型文件；中国大陆需 VPN |
| hf-mirror 镜像 | hf-mirror.com | 国内直连；但该镜像 CDN 的跨域缓存不稳定，应用内探测会如实反映 |
| 自定义地址 | 任意 URL | 自建对象存储 / CDN，目录结构同 `models/` |

首次选择远程来源后模型按需下载并缓存进浏览器（Kokoro TTS 中文引擎 127MB + Whisper-small 240MB），之后不再重复下载。

```bash
# 本地/自有服务器（默认根路径部署，模型同源）
npm run build && node server.js        # 把 dist/ 与 models/ 一起部署

# GitHub Pages — 代码推 Pages，模型走 HF 官方仓库（零模型托管成本）
npm run build:pages                     # 用户在应用内选择「HuggingFace 官方」即可

# GitHub Pages — 子路径（username.github.io/<repo>/）
VITE_BASE=/<repo>/ npm run build:pages
```

**注意**：GitHub Pages 无法自定义响应头，SharedArrayBuffer 不可用时 ffmpeg.wasm 自动降级单线程（导出主路径 WebCodecs 不受影响）。`server.js` 用 `COEP: credentialless` 保留 SAB 的同时允许跨域模型下载。

开源许可：本产品 MIT；使用的第三方组件与模型均为宽松许可（MIT/Apache-2.0/BSD/ISC，ffmpeg core 为 LGPL-2.1 独立加载）——完整清单见部署后的 `/third-party.html`（应用内帮助弹窗有入口）。
