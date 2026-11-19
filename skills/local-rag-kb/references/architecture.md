# 架构与选型原理（architecture.md）

> 本文件解释 `local-rag-kb` 为什么选择「AnythingLLM + Developer API + MCP adapter」这套架构，以及它如何解决「网页 UI 与 Agent MCP 共用一份向量库」的问题。

## 1. 核心架构

```
     你的文档（PDF / Word / Markdown / TXT …）
                    │
                    ▼
        ┌─────────────────────────────┐
        │      AnythingLLM 实例        │
        │  (Docker 容器或桌面版)        │
        │                             │
        │  ┌───────────┐   ┌──────┐   │
        │  │ 网页 UI    │   │ 向量库│   │
        │  │ :3001     │   │ LanceDB│  │
        │  └─────┬─────┘   └───┬──┘   │
        │        │             │      │
        │  ┌─────┴─────────────┴───┐  │
        │  │  Developer API (:3001) │  │
        │  │  /api/v1  REST 接口     │  │
        │  └───────────┬───────────┘  │
        └──────────────┼─────────────┘
                       │
        ┌──────────────┴─────────────┐
        │ 社区 MCP adapter            │
        │ (anythingllm-mcp, MIT)      │
        └──────────────┬─────────────┘
                       │ (MCP stdio)
        ┌──────────────┴─────────────┐
        │ Claude Code / Cursor /     │
        │ WorkBuddy 等 Agent          │
        └────────────────────────────┘
```

**要点**：网页上传的文档被嵌入到 AnythingLLM 自己的向量库（LanceDB）；Agent 侧通过 MCP adapter 走 **Developer API** 查询的正是**同一个向量库**。所以文档只嵌入一次、索引只有一份，网页与 Agent 检索结果天然一致。

## 2. 为什么不用「两个独立工具」方案

早期方案是「AnythingLLM（人用）+ mcp-local-rag（Agent 用）」双工具并行。问题：

- 两个工具各自建向量库 → **双索引、双同步**
- 文档变更后需分别触发重建 → 容易不一致
- 维护成本翻倍，对非技术用户不友好

**结论**：只要「网页 + Agent」两端都指向**同一个 AnythingLLM 实例**，就能彻底避免双索引。

## 3. 备选方案对比

| 方案 | 共用向量库 | 网页体验 | MCP 官方性 | 硬件门槛 | 适合 |
|---|---|---|---|---|---|
| **AnythingLLM + Developer API + 社区 adapter（本 Skill）** | ✅ | ⭐⭐⭐⭐⭐ | 社区 adapter（MIT） | 低（8GB） | **通用分享，推荐** |
| RAGFlow（官方 Web UI + MCP 一体） | ✅ | ⭐⭐⭐⭐ | ✅ 官方 | 高（16GB / 4核 / 50GB） | 机器配置高、要官方一体 |
| Open WebUI | ⚠️ 只做 MCP 客户端，Agent 侧要另配 | ⭐⭐⭐⭐ | ❌ | 中 | 想要更通用聊天界面 |
| AnythingLLM + mcp-local-rag 双工具 | ❌ 双索引 | ⭐⭐⭐⭐⭐ | ✅（mcp-local-rag） | 低 | 愿意接受双索引的开发者 |

## 4. 关键组件说明

- **AnythingLLM**：开源（MIT，6.6万★），自托管知识库聊天。内置 LanceDB 向量库（零外部数据库依赖），支持 PDF/Word/Markdown/TXT/CSV/代码库/URL 抓取。Docker 或桌面版均可。
- **Developer API**：AnythingLLM 自带的 REST API（`/api/v1`），通过网页设置里生成的 API Key 鉴权，可操作 workspace、文档、嵌入、聊天。
- **社区 MCP adapter（anythingllm-mcp）**：把 Developer API 包装成 MCP 协议工具的桥接层（MIT）。社区实现，非官方 —— 使用时保留升级替代余地（官方若推出 MCP server 可无缝替换）。

## 5. 模型运行方式（双模式）

- **本地模式**：Ollama 提供 embedding（`nomic-embed-text`）+ LLM（如 `qwen2.5:3b`）。全离线、隐私零泄露。
- **云端模式**：embedding 仍可本地（推荐），LLM 走 OpenAI/Anthropic API Key。
- 两者可并存：不同工作区（workspace）可分别指定不同 LLM，实现「敏感文档用本地、公开资料用 API」。

## 6. 隐私边界

- 文档上传、嵌入、检索全部在本机 AnythingLLM 内完成。
- 只有「云端 LLM 模式」时，用户提问与检索到的片段会发给对应 API 服务商（由用户自行选择接受）。
- 数据不出本机是默认状态；API Key 模式是用户显式开启的例外。
