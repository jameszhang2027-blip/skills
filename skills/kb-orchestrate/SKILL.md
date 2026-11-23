---
name: kb-orchestrate
description: "端到端内容加工流水线：原始输入 → sources/ → output/ → 推 WeChat 草稿箱"
argument-hint: "<输入内容或URL> [--verbatim] [目标平台] [--profile <name>]"
---

# Orchestrate Skill

**用户唯一入口**。把任意输入（URL / 原始文章 / 文件路径）加工成可发布到微信公众号草稿箱的成品。

协调 **kb-extract → kb-polish**（kb-publish 已被 kb-polish 端到端取代，不再单独调度）。

## 执行前提（重要）

- **所有脚本必须在 kbase 项目根目录执行**（读写 `sources/`、`output/`、`tags.yml`、`.config/`）。执行前先 `cd <kbase-项目根>`。
- kb-extract / kb-polish 是独立安装的 skill（不在 kbase 仓库里），各自的脚本位于自身 skill 目录下：
  - `$KB_EXTRACT_DIR` = kb-extract skill 所在目录（如 `~/.workbuddy/skills/kb-extract`）
  - `$KB_POLISH_DIR` = kb-polish skill 所在目录（如 `~/.workbuddy/skills/kb-polish`）
- 下方引用这两个 skill 的路径时，以 `$KB_EXTRACT_DIR/SKILL.md`、`$KB_POLISH_DIR/SKILL.md` 为准（老写法 `skills/kb-*/...` 是 kbase 仓库内的相对路径，已废弃）。

## 输入

- 输入内容：URL / 原始文章（粘贴）/ 文件路径
- 可选：`--rewrite-intensity <verbatim|light|medium|heavy>`（默认 `light`，见 kb-polish/SKILL.md 改写强度章节）
  - `verbatim` = 原文照搬，只做标点 / 排版
  - `light` = 标点 / 排版 / 短句优化，保留原文事实（默认）
  - `medium` = 5 维度改写，保留原文事实
  - `heavy` = 大幅改写，可重写结构
- 可选：目标平台（默认 wechat；可多平台如 `wechat,juejin`）
- 可选：`--profile <name>`（默认 `default`）—— 多 profile 凭证切换：
  - 用户说"用 james 发布" → 提取 `james` 作为 `--profile` 参数
  - 用户说"用 james 的掘金" → 这是非法组合（一个 profile 自带完整凭证），提示用户给 james profile 补 juejin 凭证或创建专用 profile
  - 不提 profile → 用 `default`
  - 详见 `$KB_POLISH_DIR/SKILL.md`「多 profile 凭证」章节

## 工作流程

### Step 1: 检查当前状态（仅当输入是文件路径时）

读取输入文件的 status 字段，决定从哪一步开始：

| 状态 | 动作 |
|------|------|
| 不存在（原始输入） | 从 Step 2 开始 |
| `raw` | 从 Step 2 开始 |
| `extracted` | 从 Step 3 开始 |
| `polished` | 完成（已是终态） |
| `extracting` / `extract_failed` | 从 Step 2 重试 |
| `polishing` / `polish_failed` | 从 Step 3 重试 |

### Step 2: Extract（素材收集）

读取并执行 `$KB_EXTRACT_DIR/SKILL.md` 的指令：
- 传入用户的输入内容
- **三种输入分支**：
  - **URL**：用 `fetch.mjs` 抓取 → 走 URL 模式
  - **文件路径**：读文件 → 走文件模式
  - **raw 文本**（无 frontmatter）：走文本模式，调 `prepare-raw-source.mjs` 生成 sources/ 文件
- extract skill 自行管理状态：`extracting` → `extracted`
- 成功：继续 Step 3
- 失败：停止并报告（status 已由 extract 设为 `extract_failed`）

### Step 3: Polish（端到端：到 WeChat 草稿箱）

读取并执行 `$KB_POLISH_DIR/SKILL.md` 的指令：
- 传入 Step 2 生成的 sources/<topic>/NNN-xxx.md 路径
- **kb-polish 现在是端到端**：改写 + 配图生成 + 标点修复 + 排版 + 推 WeChat 草稿箱
- `--rewrite-intensity` 决定改写深度（默认 light；verbatim = 原文照搬）
- polish skill 自行管理状态：`polishing` → `polished`
- 成功：完成
- 失败：停止并报告（status 已由 polish 设为 `polish_failed`）

**profile 参数透传**：用户在 orchestrate 入口指定的 `--profile <name>` 必须原样透传给 polish.mjs，让 polish 用对应 profile 的凭证发布。

## 错误处理

- 每个 skill 独立管理自己的状态转换
- 编排 skill 通过读取 status 字段判断当前进度
- 失败时停止流水线，用户可从失败步骤重试
- 每次状态变更都更新 `status_updated` 时间戳
- **profile 不存在（退出码 3）**：提示用户复制 `.config/default.config.json.template` 为 `<name>.config.json` 并填入凭证，或切换到存在的 profile

## 输出

- **完成**：sources/<topic>/NNN-xxx.md（status: extracted）+ output/NNN-xxx/article.md（status: polished）+ WeChat 草稿箱 media_id
- **失败**：报告失败步骤和原因，用户可重试

## 关键文件

- 主调度入口：本文件（kb-orchestrate）
- extract：`$KB_EXTRACT_DIR/SKILL.md`
  - raw 文本辅助：`$KB_EXTRACT_DIR/scripts/prepare-raw-source.mjs`
- polish：`$KB_POLISH_DIR/SKILL.md`
  - 排版引擎：`$KB_POLISH_DIR/scripts/lib/format/base.mjs`
  - 微信发布器：`$KB_POLISH_DIR/scripts/lib/publishers/wechat.mjs`

