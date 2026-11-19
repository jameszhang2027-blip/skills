# MCP 接入指南（adapter-guide.md）

> 让 AI 编程助手（Claude Code / Cursor / WorkBuddy 等）通过 MCP 检索 AnythingLLM 的同一份向量库。核心：AnythingLLM Developer API + 社区 MCP adapter。

## 1. 前置条件

- AnythingLLM 已运行（`http://localhost:3001`，本 Skill 的 `install.sh`/`install.ps1` 已完成）
- 已创建管理员账号

## 2. 生成 API Key

1. 打开 `http://localhost:3001`
2. 进入 **设置（Settings）→ Developer API**
3. 点击生成 API Key，**复制保存**（只显示一次）

## 3. 安装社区 MCP adapter

社区实现 `anythingllm-mcp`（MIT）。任选一种：

### 方式 A：npm 版（推荐，一条命令）

```bash
npm install -g anythingllm-mcp
```

MCP 配置（Claude Code 示例）：

```json
{
  "mcpServers": {
    "anythingllm": {
      "command": "anythingllm-mcp",
      "env": {
        "ANYTHING_LLM_API_KEY": "你的-API-Key",
        "ANYTHING_LLM_BASE": "http://localhost:3001/api/v1"
      }
    }
  }
}
```

### 方式 B：python 版（uv 运行）

```bash
git clone https://github.com/andreperez/anythingllm-mcp.git
cd anythingllm-mcp
uv sync
```

配置：

```json
{
  "mcpServers": {
    "anythingllm": {
      "command": "uv",
      "args": ["run", "--directory", "/绝对路径/anythingllm-mcp", "anythingllm-mcp"],
      "env": {
        "ANYTHINGLLM_BASE_URL": "http://localhost:3001",
        "ANYTHINGLLM_API_KEY": "你的-API-Key"
      }
    }
  }
}
```

## 4. 各客户端注册位置

| 客户端 | 配置文件 | 顶层键 |
|---|---|---|
| Claude Code | `~/.claude.json` | `mcpServers`（或用 `claude mcp add`） |
| Cursor | `~/.cursor/mcp.json` | `mcpServers` |
| VS Code | `.vscode/mcp.json` | `servers` |
| WorkBuddy | `~/.workbuddy/mcp.json` | `mcpServers`（连接器管理 → 信任） |

## 5. 验证

1. 重启客户端，确认 `anythingllm` 的 MCP 工具已加载（如 `chat`、`list_workspaces`、`upload_document` 等，约 15~38 个工具）
2. 在 Agent 对话中测试：
   - 「列出我的知识库工作区」
   - 「从工作区 X 里搜索/提问：……」（走 `chat` 工具，mode 用 query）
3. 确认回答引用的内容与网页里上传的文档一致（同一向量库）

## 6. 常见问题

| 问题 | 处理 |
|---|---|
| 工具未出现 | 重启客户端；确认 API Key 正确；确认 AnythingLLM 在运行且端口可达 |
| 401 / 鉴权失败 | API Key 复制不完整；在 Developer API 重新生成 |
| 查不到网页上传的文档 | 文档需在网页完成「嵌入（Embed）」，仅上传未嵌入不会被检索 |
| adapter 是社区项目，想更稳 | 关注 AnythingLLM 官方 MCP server 发布后可无缝替换（同一 API Key 机制） |

## 7. 工具能力速查（npm 版）

主要工具：`chat`（对工作区提问/聊天，mode=query 走 RAG）、`list_workspaces`、`get_workspace`、`create_workspace`、`upload_document`、`update_embeddings`、`list_workspace_documents`、`list_threads`、`get_system_env`、`openai_chat_completion` 等。
