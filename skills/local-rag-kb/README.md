# local-rag-kb

**一键在你自己的电脑上搭一个私有知识库**：网页里上传文档、跨文档提问、答案带引用来源，数据全程不出本机。本地模型免费离线，也可接云端 API 获得更强回答。

## 能做什么

- **网页问答**：AnythingLLM（`http://localhost:3001`），上传 PDF / Word / Markdown / TXT / CSV / PPT / EPUB / 网址，跨文档提问，答案附原文引用。
- **隐私优先**：默认全本地（Ollama），文档、向量、问答都不出本机。
- **双模型**：本地模型（免费、离线）与云端 API（OpenAI / Anthropic）可并存，按工作区切换。
- **智能体也能用**：通过 MCP 让 Claude Code / Cursor / WorkBuddy 检索同一份向量库。
- **自动分类入库**：文件丢进收件箱，本地 AI 自动分类归档（可选）。
- **检索调优**：内置切分 / embedding 选型 / 重排 / 评估的完整指南，答案不准时能有据可循地调。

## 快速开始（约 5 分钟）

```bash
# macOS / Linux
bash scripts/install.sh

# Windows（PowerShell）
powershell -ExecutionPolicy Bypass -File scripts/install.ps1
```

脚本会自动：装 Ollama → 拉向量模型 → 用 Docker 起 AnythingLLM。然后浏览器打开 `http://localhost:3001`，按 4 步走：

1. 创建管理员账号。
2. 配回答模型：选 Ollama，地址 `http://localhost:11434`，模型 `qwen2.5:3b`（首次需 `ollama pull qwen2.5:3b`）；或选云端 OpenAI / Anthropic 填 API Key。
3. 配向量模型：Ollama → `nomic-embed-text`。
4. 新建工作区 → 拖入文档 → 点「嵌入 Embed」→ 开始提问。

> 前提：需要 Docker + 至少 8GB 内存。脚本会自动下载向量模型（`nomic-embed-text`，约 274MB）；回答模型（`qwen2.5:3b`，约 1.9GB）在首次配置时再拉。

## 让答案更准（按顺序，30 秒见效）

1. **切 Query 模式**：只按文档回答，找不到就明说，不瞎编。
2. **补系统提示词**：工作区设置里加「仅依据文档回答，末尾附引用来源」。
3. **结果差就开重排**：工作区 Gear → Vector Database Settings → Search Preference → "Accuracy Optimized"。
4. **中文为主换 bge-m3**：embedding 换成 `bge-m3` 并重新嵌入文档。

完整参数与评估清单见 [`references/quality-guide.md`](references/quality-guide.md)。

## 进阶（可选）

- **让编程助手也能检索**：AnythingLLM Developer API + 社区 MCP adapter，见 [`references/adapter-guide.md`](references/adapter-guide.md)。
- **文件自动分类归档**：收件箱 → 本地 AI 分类 → 归档，见 [`references/auto-classify.md`](references/auto-classify.md) 与 `scripts/classify.sh`。

## 目录结构

```
local-rag-kb/
├── SKILL.md                        # Agent 说明书（触发词 / 工作流 / 决策）
├── README.md                       # 本文件：人类快速上手
├── scripts/
│   ├── install.sh / install.ps1    # 一键部署（macOS/Linux / Windows）
│   └── classify.sh                 # 本地 AI 自动分类入库
└── references/
    ├── architecture.md             # 选型原理与备选方案对比
    ├── model-guide.md              # 本地 / 云端双模型配置
    ├── quality-guide.md            # 检索质量调优 + 评估清单（重点）
    ├── adapter-guide.md            # MCP 接入指南
    ├── user-guide.md               # 面向非技术用户的完整手册
    └── auto-classify.md            # 自动分类工作流
```

## 边界与注意

- **扫描版 PDF** 需先 OCR 成文字版再入库（`user-guide.md` 有现成做法）。
- **换 embedding 必须重建索引**：向量维度变了，旧索引失效。
- 云端 API 模式下，提问和检索片段会发给对应厂商；敏感文档请留本地模式。
- 数据存在 Docker 卷 `anythingllm-storage`，换机用 Docker 备份即可。