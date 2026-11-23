---
name: kb-polish
description: "端到端内容加工：改写 → 配图 → 标点 → 排版 → 推 WeChat 草稿箱。Node 自研，不依赖外部 skill。"
argument-hint: "<源文件> [--skip-images] [--skip-publish] [--theme <theme>] [--platforms <p1,p2>] [--profile <name>]"
---

# Polish Skill

将 sources 下的素材加工成可在多平台发布的成品。kb-polish 自身完成 8 步流程（详见下方），
**不依赖任何外部 skill 仓库**。

## 执行前提（重要）

- 本 skill 的脚本与素材（`scripts/`、`themes/`、`style-examples.md`、`anti-ai-rules.md`、`platform-rules.md`）都位于 **skill 自身目录**下，用 `$KB_POLISH_DIR` 指代（即本 SKILL.md 所在目录；WorkBuddy 安装后为 `~/.workbuddy/skills/kb-polish`，Claude Code 为 `~/.claude/skills/kb-polish`）。
- **脚本必须在 kbase 项目根目录执行**（读写 `sources/`、`output/`、`.config/`）。执行前先 `cd <kbase-项目根>`。
- 调用格式统一为：`node "$KB_POLISH_DIR/scripts/<脚本>.mjs" <参数>`（老写法 `node "$KB_POLISH_DIR/scripts/...` 是 kbase 仓库内的相对路径，已废弃）。
- 脚本依赖已随 skill 自带（`$KB_POLISH_DIR/package.json`）。若 skill 目录下无 `node_modules`，先执行：`cd "$KB_POLISH_DIR" && npm install --no-fund --no-audit`。

支持的发布平台：
- **wechat**：自动推草稿箱（完整 OpenAPI）
- **xiaohongshu**：生成排版成品，用户手动复制（无开放 API）
- 更多平台由 `scripts/lib/publishers/<name>.mjs` 扩展

## 输入

- `output/<NNN>-<slug>/article.md` 或 `sources/<topic>/NNN-<slug>.md` 的文件路径
  - **`output/<slug>/article.md`**：已结构化（含 frontmatter + IMAGE 占位符），原样跑 Step 4-7
  - **`sources/`**（`/kb-orchestrate` 入口）：自动 bridge 到 `output/`（verbatim 复制 + 自动加 IMAGE 占位符 + status=polishing），再跑 Step 4-7
- 可选参数：
  - `--theme <name>`：排版主题（默认 `github`）
  - `--platforms <p1,p2>`：目标平台（默认 `wechat`），逗号分隔
  - `--skip-images`：跳过图片生成（用现有图片或纯文字版）
  - `--skip-publish`：只到排版完成，不推草稿箱
  - `--output-dir <dir>`：输出目录（默认 `output/`）

## 凭证配置（首次运行）

kb-polish 凭证统一存 `~/.config/kb-polish/credentials.json`：

```json
{
  "image_api": { "provider": "minimax", "api_key": "sk-cp-...", "base_url": "https://api.minimaxi.com", "model": "image-01" },
  "wechat": { "app_id": "wx...", "app_secret": "...", "author": "your-name" }
}
```

首次运行会自动迁移：
- 微信公众号：从 `.config/mp.config.json`（kbase 仓库）或 `~/.config/mp.config.json`
- 图片 API：从 `xiaohu-wechat-format/cover/config.json` 或环境变量

手动迁移：`node "$KB_POLISH_DIR/scripts/migrate-credentials.mjs`

## 工作流程（8 步）

```
Step 0  状态前置       → source status: polishing；.polish-in-progress 标记
Step 1  改写           → content_type 决定深度；anti-ai-rules.md 5 维度
Step 2  配图提示词     → 风格锚点 + 封面 (21:9) + N 张正文 (16:9)；HTML 注释占位
Step 3  输出文件       → 写 output/<NNN>-<slug>/article.md
Step 4  图片生成       → 调图片生成 API；占位符替换为 ![alt](...)
Step 5  标点质检       → 半角 → 全角（中文上下文）
Step 6  排版           → 对每个 target_platform 调 format/base.mjs + theme
                       → 生成 article.html + preview.html 到 output/<NNN>-<slug>/
Step 7  推草稿箱       → 对每个 target_platform 调 publishers/<p>.mjs
                       → 成功 → published_drafts 添记录（status 仍 polished）
Step 8  状态收尾       → 删除 .polish-in-progress；output status: polished
```

**Step 0-3 由 Claude 手动完成**（需要 AI 改写能力 + 用户决策）。
**Step 4-7 由 polish.mjs 自动完成**。

## 使用方法

### 入口 1：`/kb-orchestrate` 端到端（推荐）

用户从 `/kb-orchestrate` 调用时，传入的是 `sources/<topic>/NNN-<slug>.md`。本 skill 内部自动完成 Step 0-3（bridge 阶段）：

1. 检测 input 是 `sources/` 路径 → 触发 `bridgeSourceToOutput()`
2. verbatim 复制正文到 `output/<NNN>-<slug>/article.md`
3. 自动加 IMAGE 占位符（封面 1 + 正文 `floor(段落/2)` 张，最多 4 张）
4. 写 `frontmatter`（status=polishing，type=output，sources 字段关联源文件）
5. 切换到 `output/` 路径继续 Step 4-7

对调用方透明 —— 不需要再额外写 Step 0-3 的 deterministic 部分（Step 1 AI 改写在 `--verbatim` 模式下被跳过，由 orchestrate 控制）。

### 入口 2：直接调用本 skill 处理已结构化 output

如果 input 是 `output/<NNN>-<slug>/article.md`（已带 frontmatter + IMAGE 占位符），原样跑 Step 4-7（不触发 bridge）。

### 改写强度（rewrite_intensity）

frontmatter 加 `rewrite_intensity` 字段控制 Step 1 改写深度（由 Claude / `/kb-orchestrate` 读取）：

| 值 | 行为 | 适用场景 |
|---|---|---|
| `verbatim` | 原文照搬，只做标点修复 + 排版 | 用户自写内容，claude 不应擅自改写 |
| `light`（默认） | 标点 / 排版 / 短句优化，保留原文事实 | 转载文章、外部素材 |
| `medium` | 5 维度改写（句式 / 口语化 / 观点 / 瑕疵 / 引流），保留原文事实 | 营销 / 公众号内容 |
| `heavy` | 大幅改写，可重写结构、增删段落 | 草稿改稿、内容二次创作 |

**优先级**：用户显式指定 > frontmatter > 默认 `light`

**配套**：
- `kb-orchestrate` 的 `--verbatim` 等价于 `rewrite_intensity: verbatim`
- `kb-orchestrate` 的 `--rewrite-intensity <level>` 直接设值

### Step 0: 状态前置

```bash
# 1. 标记源文件为 polishing（手动编辑 frontmatter）
#    status: extracting/extracted → polishing
# 2. 创建标记文件
touch output/.polish-in-progress
```

### Step 1: 内容改写

读取 `$KB_POLISH_DIR/style-examples.md`、`anti-ai-rules.md`、`platform-rules.md`，按 `content_type` 决定改写深度，按 5 维度（句式节奏/口语化/个人观点/不完美/自然引流）改写正文。

### Step 2: 配图提示词

风格锚点 + 1 张封面 (21:9) + N 张正文 (16:9)。提示词用 HTML 注释嵌入正文：

```html
<!-- IMAGE: A flat illustration showing three horizontal icons connected by orange arrows | soft top lighting | horizontal centered layout | warm orange + dark gray + clean white background | flat illustration, clean lines | friendly -->
```

**⚠️ Prompt 必须全英文（避免图片生成 API 走"降级渲染"路径）：**

实测：图片生成 API 对**含中文的 prompt 走"降级渲染"路径**，整图变成水彩晕染+边缘虚化，跟 prompt 内容无关。

**强制规则**：
1. **frontmatter.images[].prompt 字段必须是全英文**，不要写中文
2. **HTML 注释里的 IMAGE 占位符也用英文**
3. `image-gen.mjs` 会自动清洗（剥离中文字符），但清洗后信息严重丢失，所以**应该从源头写英文**

**模板**（5 段，竖线分隔）：
```
[英文场景描述] | [灯光] | [构图] | [配色+高亮色] | [英文风格关键词] | [情绪]
```

**好例子**（→ 清晰锐利）：
- `A flat illustration showing three horizontal icons connected by orange arrows: a robot icon with chat bubble, a code document icon, a video player icon | soft top lighting | horizontal centered layout | warm orange + dark gray + clean white background | flat illustration, clean lines | friendly`
- `A 3D rendered illustration of a developer sitting in front of two screens side by side, HTML code on the left and a rendered video on the right, with a glowing equal sign between them | soft studio lighting | centered composition | warm orange (#ff7a00) highlights + dark gray + clean white | 3D rendered, soft shadows, glossy | surprising and friendly`

**坏例子**（→ 模糊不清）：
- ❌ `一个带对话气泡的机器人图标...` （中文触发降级渲染）
- ❌ `用户输入"XXX"的对话气泡` （要画出来的中文文字）

### Step 3: 输出文件生成

写 `output/<NNN>-<slug>/article.md`，frontmatter 包含全部字段（参考 `templates/output.md`）。

### Step 4-7: 运行 polish.mjs

**入口 1（推荐）：从 sources/ 跑端到端**

```bash
node "$KB_POLISH_DIR/scripts/polish.mjs \
  --input sources/parenting/NNN-<slug>.md \
  --theme github \
  --platforms wechat
```

polish.mjs 自动完成：
1. **bridge** sources/ → output/（自动加 IMAGE 占位符 + status=polishing）
2. 解析 markdown 中 `<!-- IMAGE: ... -->` 占位符，调图片生成 API 生成图片
3. 标点质检 + 自动修复（半角 → 全角）
4. 排版生成 article.html + preview.html
5. 推 WeChat 草稿箱（可选）

**入口 2：从 output/ 跑（已结构化）**

```bash
node "$KB_POLISH_DIR/scripts/polish.mjs \
  --input output/<NNN>-<slug>/article.md \
  --theme github \
  --platforms wechat
```

跳过 bridge 步骤，直接跑 Step 4-7。

### Step 8: 状态收尾

```bash
# 1. 删除标记
rm output/.polish-in-progress
# 2. 更新源文件 status 为 extracted（保持可重新 polish）
# 3. 确认 output/NNN-*/article.md status 为 polished
```

## 输出

完成后产出：

```
output/NNN-<slug>/
├── article.md             (主稿, frontmatter 含 published_drafts 记录)
├── article.html           (微信粘贴用)
├── preview.html           (浏览器预览 + "复制到微信" 按钮)
├── cover.jpg              (封面图，21:9)
├── fig1-*.jpg             (正文配图)
├── wechat/                (微信公众号平台产物, 暂空)
└── juejin/
    └── article.md         (掘金导出 md, 带掘金 frontmatter)
```

## 多平台支持

| 平台 | publisher | 推送方式 |
|---|---|---|
| wechat | `publishers/wechat.mjs` | 自动推草稿箱（OpenAPI: cgi-bin token/material/media/draft） |
| juejin | `publishers/juejin.mjs` | 导出 md 到 `output/<NNN>-<slug>/juejin/`，手动复制到掘金编辑器 |
| xiaohongshu | `publishers/xiaohongshu.mjs` | 仅生成排版，手动复制 |
| toutiao | 占位（待实现） | — |

新增平台：在 `scripts/lib/publishers/<name>.mjs` 实现 `BasePublisher` 子类，4 个方法即可：
- `getAccessToken()`
- `uploadThumbnail(localPath)`
- `uploadContentImage(localPath)`
- `createDraft({title, content, thumbMediaId, author, sourceUrl})`

## 多 profile 凭证

每个 profile 是一份完整的发布配置（含 wechat 凭证、juejin 凭证、proxy、image_api）。存放在项目级 `kbase/.config/<name>.config.json`，**全部 git ignored**（仓库 .gitignore 已忽略整个 .config/，仅留 `default.config.json.template` 作为参考模板）。

**用法**：
```bash
# 默认（用 .config/default.config.json）
node "$KB_POLISH_DIR/scripts/polish.mjs --input xxx --platforms wechat,juejin

# 指定 profile（用 .config/james.config.json）
node "$KB_POLISH_DIR/scripts/polish.mjs --input xxx --platforms wechat,juejin --profile james
```

**生成 default profile**（从老 mp.config.json 一次性迁移）：
```bash
npm run migrate:credentials
```

**添加新 profile**（手动）：
```bash
cp .config/default.config.json.template .config/james.config.json
# 编辑 .config/james.config.json 填入真实凭证
```

**AI 协调**：用户说"用 james 发布"时，提取 `james` 作为 `--profile` 参数值；不说则用 `default`。

**profile 跟 proxy**：每个 profile 自带 `proxy` 段，不同人可走不同隧道/直连。`enabled=false` 表示直连（掘金 API 国内可直连时可省去 SSH 隧道）。

新增平台：在 `scripts/lib/publishers/<name>.mjs` 实现 `BasePublisher` 子类，4 个方法即可：
- `getAccessToken()`
- `uploadThumbnail(localPath)`
- `uploadContentImage(localPath)`
- `createDraft({title, content, thumbMediaId, author, sourceUrl})`

## 错误处理

| 失败步骤 | 处理 | 退出码 |
|---|---|---|
| 凭证缺失 | polish.mjs 报错并提示去设置 credentials.json | 1 |
| 图片生成 API 调用 1008/402 | 单图失败重试 2 次，最终占位符保留 | 0（带警告） |
| 微信 secret 错 | 报错并提示检查 credentials.json | 1 |
| **IP 白名单（40164）** | **结构化错误：当前 IP + 配置指引 + 退出码 2，详见下文** | **2** |
| 排版失败 | status=polish_failed | 1 |

### 退出码语义

kb-polish 的所有脚本使用一致的退出码（供 Claude / 自动化工具 / IDE 插件决策）：

| 退出码 | 含义 | 上层应如何处理 |
|---|---|---|
| 0 | 全部成功 | — |
| 1 | 通用失败 | 修复后重跑 |
| **2** | **IP 白名单未配置（40164）** | **让用户去公众号后台配白名单，然后重跑** |
| 3 | 平台规则违规 | 修复文章后重跑（可设 `KB_POLISH_FORCE=1` 强制） |
| 4 | 凭证缺失/无效 | 让用户配 credentials.json |

### 错误消费的多种方式

kb-polish **不只为 Claude 设计**，错误信息同时面向三类消费者：

#### 1. Claude（本 skill 的主要场景）

Claude 调 `polish.mjs` 撞到 40164 时，stderr 末尾会有结构化 JSON 摘要：

```json
{"error_type":"ip_whitelist","platform":"wechat","current_ip":"203.0.113.45","app_id":"wx12345...","fix_url":"https://mp.weixin.qq.com","expected_time_sec":15,"hint":"..."}
```

Claude 应：
1. 识别 `error_type === "ip_whitelist"`
2. 用 `AskUserQuestion` 引导用户去后台加白名单（选项：`已配置好` / `我先去配置` / `取消`）
3. 用户说"配置好后"，**等待 15 秒**（白名单实时生效，留缓存余地），然后**重跑** `polish.mjs`
4. 如果重试仍失败，再次引导，**最多 3 轮**（防微信白名单风控）

#### 2. 其他自动化工具（脚本 / CI / IDE 插件）

- **看退出码 2** 决定是否触发重试逻辑
- **parse stderr 末尾的 JSON** 拿到 `current_ip`（直接展示给用户，不用自己再调 IP 检测）
- 自己的 UI 引导："已配好" 按钮 + 15s 等待 + 重试

#### 3. 手动跑（用户直接命令）

推荐用 `retry-cli.mjs` 包装 `polish.mjs`，在 TTY 环境提供自动 readline 询问 + 重试：

```bash
node "$KB_POLISH_DIR/scripts/retry-cli.mjs -- \
  node "$KB_POLISH_DIR/scripts/polish.mjs --input output/xxx/article.md --platforms wechat
```

- **TTY 环境**（直接跑）：自动 readline 询问 + sleep 15s + 重试，最多 3 次
- **非 TTY 环境**（管道 / 重定向 / Claude 调）：完全透传，行为等同于直接调 `polish.mjs`

### IP 白名单配置指引（完整版）

用户被引导到公众号后台后：

1. 登录 https://mp.weixin.qq.com
2. 设置与开发 → 基本配置 → 公众号开发信息
3. IP 白名单 → 添加：`{current_ip}`（polish.mjs 错误信息已展示）
4. 保存（**实时生效，约 15 秒**）
5. 回到 skill / 重跑命令

**限制**：同一 appid 每月最多修改 50 次 IP 白名单；1 分钟内最多 1 次（防风控）。

## 关键文件位置

- 主调度：`scripts/polish.mjs`
- 工具库：`scripts/lib/*.mjs`
- 主题：`themes/*.mjs`
- 发布器：`scripts/lib/publishers/*.mjs`
- 凭证：`~/.config/kb-polish/credentials.json`
- 凭证迁移：`scripts/migrate-credentials.mjs`

## 设计原则

1. **独立**：不依赖任何外部 skill 仓库（xiaohu-wechat-format 等不读）
2. **可移植**：纯 Node.js / ESM，无 Python 依赖
3. **可扩展**：每平台通过 `publishers/<name>.mjs` 插件化
4. **幂等**：覆盖式写 output，每次跑结果一致
5. **保护态**：源文件 status 保留 `extracted`，output status 永远 `polished`
