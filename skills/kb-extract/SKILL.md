---
name: kb-extract
description: "收集素材到 sources/ 目录，完整保留结构化内容，推断基础元数据"
argument-hint: "[URL 或文件路径]（支持多个，用空格或换行分隔）"
---

# Extract Skill

收集外部文章或个人笔记到 `sources/` 目录。**完整提取，保留结构化内容。**

## 执行前提（重要）

- 本 skill 的脚本位于 **skill 自身目录**下：`$KB_EXTRACT_DIR/scripts/`。`$KB_EXTRACT_DIR` 即本 SKILL.md 所在目录（WorkBuddy 安装后为 `~/.workbuddy/skills/kb-extract`，Claude Code 为 `~/.claude/skills/kb-extract`）。执行命令前先 export 或直接替换为绝对路径。
- **所有脚本必须在 kbase 项目根目录执行**（脚本用 `process.cwd()` 定位仓库根，读写 `sources/`、`output/`、`tags.yml`）。执行前先 `cd <kbase-项目根>`。
- 调用格式统一为：`node "$KB_EXTRACT_DIR/scripts/<脚本>.mjs" <参数>`（老写法 `node skills/kb-extract/scripts/...` 是 kbase 仓库内的相对路径，已废弃）。
- 脚本依赖已随 skill 自带（`$KB_EXTRACT_DIR/package.json`）。若 skill 目录下无 `node_modules`，先执行：`cd "$KB_EXTRACT_DIR" && npm install --no-fund --no-audit`。

## 原则

- **无损采集**：保留原文所有重要内容，只去除广告和冗余
- **基础元数据**：推断 title、author、topic、tags 等（编辑性元数据如 summary、highlights 由 kb-polish 处理）
- **分步提取**：先提取结构，再推断元数据

## 输入

支持三种输入：URL（自动抓取）、粘贴文本、文件路径。多个 URL 用空格或换行分隔。

**单个输入**：直接执行 Step 1-6。

**多个 URL**：使用子代理隔离模式（见下方「批量模式」章节）。

## 批量模式

处理多个 URL 时，每个 URL 由独立 Agent 子代理处理，避免上下文累积导致 token 浪费。

### 主代理流程

1. **预加载去重数据**（只执行一次）：
   ```bash
   node "$KB_EXTRACT_DIR/scripts/scan-sources.mjs --mode titles
   ```

2. **读取 tags.yml**（只执行一次）。

3. **为每个 URL 启动独立子代理**，使用 Agent 工具，prompt 中包含：
   - 下方「子代理单 URL 处理流程」的完整指令
   - 预加载的去重标题列表（JSON）
   - tags.yml 的 topics 内容
   - 该 URL 的具体地址

4. **收集结果**，输出批量汇总报告（见「输出」章节）。

子代理之间互不依赖，可并行启动。

### 子代理单 URL 处理流程

每个子代理收到 prompt 后，对单个 URL 执行完整提取流程：

1. 用 fetch.mjs 抓取页面内容：`node "$KB_EXTRACT_DIR/scripts/fetch.mjs <url>`
2. 用预加载的标题列表做去重判断（不重复调用 scan-sources）
3. 提取结构化内容（保留标题层级/表格/代码块/列表/图片，去除广告/导航/侧栏）
4. 推断元数据（title/author/topic/tags/language/word_count/images）
5. 生成文件名：`node "$KB_EXTRACT_DIR/scripts/scan-sources.mjs --mode next-seq --topic <topic>`
6. 写入文件：`node "$KB_EXTRACT_DIR/scripts/scaffold.mjs` + 追加内容

子代理最终返回 JSON 结构：
```json
{"file": "sources/tools/009-xxx.md", "title": "文章标题", "topic": "tools", "status": "created"}
```
跳过时返回：
```json
{"url": "https://...", "status": "skipped", "reason": "与 sources/tools/003-xxx.md 主题重叠"}
```

## Step 1: 获取内容

### URL 模式 — 使用专用抓取脚本！

脚本使用 Playwright 渲染页面 + Readability 提取正文 + turndown 转换为干净 Markdown。

```bash
node "$KB_EXTRACT_DIR/scripts/fetch.mjs <url>
```

脚本自动处理：JS 渲染、懒加载滚动、"展开全文"按钮点击、图片过滤。输出为干净 Markdown（stdout），日志输出到 stderr。

降级链：fetch.mjs 失败 → 提示用户手动粘贴。

### 文件模式

读取用户提供的文件（`.md` / `.txt`）。

### 文本模式（raw 文章 — 无 frontmatter）

用户直接在聊天里粘贴一篇原始文章（无 frontmatter、无 markdown 结构）。这是 `/kb-orchestrate` 最常见的入口场景。

**处理流程：**

1. **AI 推断元数据**（Step 4 在此分支的延伸）：
   - 读用户原文
   - 推断 title（第一段非空行；若有 H1 标题则取之）
   - 推断 topic（参考 `tags.yml` 的 topics 结构，看内容本质不是表面关键词）
     - 若 topic 在 `tags.yml` 中不存在 → 询问用户是否新增 topic，或归到相近的现有 topic
   - 推断 tags（从 `tags.yml` 匹配，无法匹配时标注"建议新增标签"）
   - 推断 language（zh/en）
   - 推断 word_count（去掉空白后的字符数）
   - （可选）生成 cover image prompt — 5 段式英文 prompt，描述场景/灯光/构图/配色/风格

2. **保存到临时 body 文件**：
   ```bash
   # 把用户原文存为临时文件，供 prepare-raw-source.mjs 读
   cat > /tmp/raw-article.txt <<'EOF'
   <用户原文>
   EOF
   ```

3. **调 `prepare-raw-source.mjs` 生成 sources/ 文件**：
   ```bash
   node "$KB_EXTRACT_DIR/scripts/prepare-raw-source.mjs \
     --title "推断的标题" \
     --topic "推断的 topic" \
     --tags "tag1,tag2" \
     --body-file /tmp/raw-article.txt \
     [--slug <slug>] [--source-url <url>] [--language <zh|en>]
   ```

   脚本做的事：
   - 调 `scan-sources.mjs --mode next-seq` 拿下一个 NNN
   - 自动派生 slug（中文取前 12 字，英文取 kebab-case）
   - 写 `sources/<topic>/<NNN>-<slug>.md`，frontmatter 完整、status=extracted
   - 返回 JSON（含 sourcePath）

4. **降级链**：raw 文本模式不调 fetch.mjs、不去重（用户输入是 unique 的）、不做图片过滤（原文没有图片）。



## Step 2: 去重

获取内容后，用脚本扫描已有标题：

```bash
node "$KB_EXTRACT_DIR/scripts/scan-sources.mjs --mode titles [--topic <topic>]
```

优先扫描同一 topic 目录。将新内容标题与已有标题对比：
- 讨论同一件事、覆盖相同关键要点 → **跳过**（输出跳过原因和已有文件路径）
- 主题相近但信息不同 → **继续创建**

## Step 3: 提取结构化内容

**保留：** 标题层级、表格（markdown 格式）、代码块（含语言标记）、外部链接、列表层级、FAQ/问答、图片（`![alt](url)` 语法）。

**图片处理规则（fetch.mjs 自动完成）：**
- **只抓链接，不下载图片**：正文保留 `![alt](url)` 引用，图片留在源站 CDN（如微信 mmbiz.qpic.cn）
- **懒加载提升**：`data-src` / `data-lazy-src` / `data-original` 自动提升为 `src`（微信等站点正文图全靠这个）；1px data:URI 占位图直接移除，不会在正文留垃圾行
- **可达性校验**：保留的图片链接默认做 HEAD 探测（回退 GET），访问失败的自动从正文剔除（`--no-img-check` 跳过）
- **无用图过滤**：评分制，≥2 条负面信号（URL 含 avatar/logo/ad、class 含 icon、尺寸过小）才丢弃
- 头像、二维码、广告图等在提取时去除（正文图链保留，广告区图片不带入）

**去除：** 广告、导航栏、页脚、侧边栏、重复推荐、无关评论区。

## Step 4: 推断元数据

运行 `node "$KB_EXTRACT_DIR/scripts/scan-sources.mjs --mode titles` 确认可用标签。用 AI 分析内容推断：

**基础字段：** title、author（未知填 "unknown"）、published_date（ISO 或留空）、language（zh/en）、word_count

**topic 分类：** 按核心领域和目标读者判断，参考 `tags.yml` 的 topics 结构（frontend/backend/ai-ml/devops/product/tools/business）。看内容本质，不是表面关键词。

**tags 选择：** 从 `tags.yml` 匹配。无法匹配时标注"建议新增标签：<name>"。

**images 列表：** 每项包含 url、alt、context（最近标题或前后段落摘要）。

**流水线字段：** type（URL→article，其他→note）、status=extracted、created、status_updated、source_url。

## Step 5: 生成文件名

```bash
node "$KB_EXTRACT_DIR/scripts/scan-sources.mjs --mode next-seq --topic <topic>
```

文件名：`sources/<topic>/<NNN>-<kebab-case-slug>.md`

## Step 6: 写入文件

**URL/文件模式 — 用 scaffold.mjs：**

```bash
node "$KB_EXTRACT_DIR/scripts/scaffold.mjs --type <article|note> --title "<title>" --output <path> [--source-url <url>]
```

然后将提取的完整内容追加到文件中，补全 frontmatter 字段（tags、topic、author 等）。

**文本模式 — 用 prepare-raw-source.mjs：**

见上方「Step 1 → 文本模式」的处理流程。脚本一步完成 scaffold + 写 body + 补 frontmatter。

## 输出

**单个 URL：** 报告文件路径和 topic。

**批量模式：**
```
✅ 批量提取完成

已创建：
1. sources/ai-ml/001-xxx.md — 文章标题 A
2. sources/frontend/002-yyy.md — 文章标题 B

跳过（重复）：
3. https://example.com/zzz — 与 sources/tools/003-zzz.md 主题重叠

共处理 3 个 URL，创建 2 个文件，跳过 1 个
```
