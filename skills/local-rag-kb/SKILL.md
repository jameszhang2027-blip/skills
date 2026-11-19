---
name: local-rag-kb
description: |
  一键搭建本地私有知识库（AnythingLLM 网页聊天 + 向量检索），支持本地模型（Ollama）与云端 API（OpenAI/Anthropic）双模式，并可让 AI 编程助手（Claude Code / Cursor / WorkBuddy）通过 MCP 检索同一份向量库；附带检索质量调优（切分/阈值/Query 模式）与评估清单。
  触发词：本地知识库、私有知识库、local rag、local rag mcp、搭知识库、文档问答、第二大脑、跨文档搜索、文档入库、MCP 接入知识库。
  适用场景：想在浏览器里上传自己的文档（PDF/Word/Markdown）并跨文档提问、让 AI 编程助手检索私有文档、或要本地模型 + API Key 双模式跑知识库。
agent_created: true
---

# Local RAG Knowledge Base (local-rag-kb)

## Overview

在本地一键部署一个**私有知识库**：网页界面（AnythingLLM，浏览器访问 `http://localhost:3001`）支持上传文档、跨文档提问、答案带引用来源；同时通过 AnythingLLM 的 Developer API + 社区 MCP adapter，让 Claude Code / Cursor / WorkBuddy 等 Agent 在对话中直接检索**同一份向量库**（无需双索引、无需同步）。支持**本地模型（Ollama）**与**云端 API Key** 两种 LLM 模式，可混用。

## 触发场景（When to use）

当用户表达以下意图时使用本 Skill：

- 「帮我搭一个本地知识库 / 私人文档问答 / 第二大脑」
- 「在浏览器里上传文档并提问，跨文档检索」
- 「让 Claude Code / Cursor 能搜我自己的文档库」（MCP 接入）
- 「不想把文档传上云端，要本地跑；或要本地 + API Key 两种模型」

## 核心决策（先想清楚再动手）

| 维度 | 默认选择 | 理由 |
|---|---|---|
| 网页 UI | **AnythingLLM**（Docker 或桌面版） | 网页体验最好、双模型支持完善、硬件门槛低（8GB 内存即可） |
| MCP 接入 | **AnythingLLM Developer API + 社区 adapter** | 与网页共用**同一份向量库**，避免双索引双同步 |
| 本地模型 | **Ollama + 轻量模型**（`nomic-embed-text` 向量 ~274MB，LLM 用 `qwen2.5:3b` ~1.9GB） | 无需 8GB 级大模型即可满足检索问答 |
| 部署方式 | **一键脚本**（`scripts/install.sh` / `install.ps1`） | 面向非技术用户，跨 macOS / Windows / Linux |
| 检索质量 | 默认参数先跑通，再按 `references/quality-guide.md` 走「Query 模式 → 重排 → 微调阈值」 | 重排（Accuracy Optimized）官方原生支持，结果差就开；再用评估清单验证 |

> 备选：如果用户明确要求**单一后端双接口**（Web UI + MCP 官方一体），可评估 **RAGFlow**（官方自带 MCP server，但要求 16GB 内存，硬件门槛高，分享给他人时不推荐）。见 `references/architecture.md`。

## 部署流程（Workflow）

### Step 1：运行一键部署脚本

根据用户操作系统，运行对应脚本（脚本自动完成：检测环境 → 安装 Ollama → 拉向量模型 → 启动 AnythingLLM）：

```bash
# macOS / Linux
bash scripts/install.sh

# Windows（PowerShell）
powershell -ExecutionPolicy Bypass -File scripts/install.ps1
```

脚本会在**安装前/失败时**给出明确中文指引（Docker 未装、Ollama 未装、国内网络镜像等场景）。

### Step 2：引导用户在网页完成 4 步初始化

部署完成后打开 `http://localhost:3001`，引导用户完成：

1. **创建管理员账号**
2. **配置 LLM Provider**（两种模式，见 `references/model-guide.md`）：
   - 本地模型：选 **Ollama** → `http://localhost:11434` → 选已拉取的模型（如 `qwen2.5:3b`）
   - 云端模型：选 **OpenAI / Anthropic** → 填 API Key → 选模型
   - 可同时配置，不同工作区各用各的
3. **配置 Embedding**：选 Ollama → `nomic-embed-text`（本地、隐私优先）
4. **新建工作区 → 上传文档**（PDF / Word / Markdown / TXT…）→ 提问

### Step 3：接入 MCP（让 Agent 也能检索）

按 `references/adapter-guide.md` 完成：
1. AnythingLLM 网页：设置 → **Developer API** → 生成 API Key
2. 用社区 MCP adapter（`anythingllm-mcp`，MIT）注册到 Claude Code / Cursor / WorkBuddy
3. 验证：在 Agent 对话中提问，确认能检索到网页里上传的文档

> 关键：这一步**不需要**额外装 mcp-local-rag —— adapter 直连 AnythingLLM 自己的向量库，和网页共用索引。原理见 `references/architecture.md`。

### Step 4：检索质量调优 + 小评估（让答案更准）

做完基本配置后，按 `references/quality-guide.md` 引导用户走一轮：

1. 中文文档多 → embedding 换成 `bge-m3` 并**重建索引**
2. 工作区：**Query 模式优先** + 系统提示词「仅依据文档回答、末尾附引用来源」
3. 调参：Top-K 4–6、温度 0.1–0.3、相似度阈值 0.25 起步
4. 用 8–12 个已知问题跑四档打分，按症状迭代（换 embedding / 调 chunk / 调阈值）
5. 检索结果不理想时，先开重排「Accuracy Optimized」（Vector Database Settings → Search Preference）；Top-K / 阈值只做微调

### Step 5：交付说明

向用户交付时给出：
- 访问地址：`http://localhost:3001`
- 两种模型如何切换（本地 / API Key）
- 文档如何新增（网页上传，或把文件丢进工作区后点 Embed）
- MCP 接入后哪些 Agent 可用、怎么提问
- **扫描版 PDF 的处理**：提示用户先在线转换（豆包/通义/Kimi 网页版 OCR 成文字版），再入库 —— 见 `references/user-guide.md`

### Step 6（可选）：启用 AI 自动分类入库

如果用户希望「把文件丢进一个收件箱，自动分类并入库」，按 `references/auto-classify.md` 配置：
1. 按主题建好分类目录与 AnythingLLM 工作区（一次性）
2. 运行 `scripts/classify.sh`（本地 AI 判断类别 + 自动归档）
3. 配置常驻监听（fswatch / inotifywait）或手动触发
4. AnythingLLM 按目录导入，自动嵌入对应工作区

## 资源

### scripts/
- `install.sh` — macOS / Linux 一键部署脚本（检测环境、装 Ollama、拉模型、起 AnythingLLM、打印指引）
- `install.ps1` — Windows 一键部署脚本（同上，PowerShell）
- `classify.sh` — 本地 AI 自动分类脚本（收件箱 → AI 判断类别 → 归档到分类目录，配合 AnythingLLM 目录导入实现全自动入库）

### references/
- `architecture.md` — 架构与选型原理：为什么 AnythingLLM + Developer API + MCP adapter 能共用向量库；RAGFlow / Open WebUI / 双工具并行各方案的取舍
- `model-guide.md` — 双模型配置指南：本地模型推荐清单（体积/中文效果）、云端 API 配置、切换方式、隐私提示
- `quality-guide.md` — 检索质量与评估指南：切分策略、embedding 选型、Top-K/阈值/温度调优、Query 模式与系统提示词、重排（Accuracy Optimized）开关、个人版最小评估清单、云端成本管控
- `adapter-guide.md` — MCP 接入指南：生成 API Key、安装 adapter、Claude Code / Cursor / WorkBuddy 注册配置、验证步骤、常见问题
- `user-guide.md` — 面向非技术用户的完整使用指南（中文，手把手），含支持文档类型、扫描件处理提示
- `auto-classify.md` — AI 自动分类入库工作流：收件箱 → 本地 AI 分类 → 归档 → 目录自动嵌入
