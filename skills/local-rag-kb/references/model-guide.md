# 双模型配置指南（model-guide.md）

> 本文件指导配置 AnythingLLM 的两种 LLM 模式：本地模型（Ollama）与云端 API。默认推荐**本地 embedding + 可选本地/云端 LLM**，兼顾隐私与灵活性。

## 1. 本地模型（全离线，隐私优先）

### 1.1 必须：Embedding（向量化）模型

| 模型 | 体积 | 语言 | 说明 |
|---|---|---|---|
| `nomic-embed-text` | ~274MB | 中英 | **默认推荐**，AnythingLLM 官方文档的标准本地选择 |
| `bge-m3` | ~1.2GB | 中文强 | 中文为主的文档更推荐，需手动 `ollama pull bge-m3` |

### 1.2 可选：本地 LLM（回答生成）

| 模型 | 体积 | 说明 |
|---|---|---|
| `qwen2.5:3b` | ~1.9GB | **默认推荐**：中文质量/体积平衡点 |
| `llama3.2:3b` | ~2.0GB | 英文为主的替代 |
| `gemma2:2b` | ~1.6GB | 低内存机器（8GB）可用 |
| `qwen2.5:1.5b` | ~986MB | 更轻，追求极致轻量 |
| `qwen2.5:0.5b` | ~398MB | 最轻，质量有限，仅当硬件极紧张时 |

> 检索问答场景对 LLM 要求不高，2GB 以内的小模型完全够用，**无需 8GB 级大模型**。

## 2. 云端 API 模式（体积归零，需联网）

在 AnythingLLM「设置 → LLM Provider」中：

- **OpenAI**：填 `sk-...` API Key，选模型（gpt-4o-mini 等）
- **Anthropic**：填 `sk-ant-...` API Key，选模型（claude-sonnet 等）
- **其他兼容端点**：Gemini / Azure / OpenRouter / 任意 OpenAI 兼容服务（填 base URL + Key）

> Embedding 建议仍用本地 Ollama（`nomic-embed-text`），这样**向量化不出本机**，只有问答阶段按需走云端。

## 3. 双模式并存与切换

- 两个 Provider 可同时配置，模型下拉框里混排。
- **按工作区切换**：每个 workspace 可独立指定 LLM。例如：
  - 「公司内部规范」工作区 → 本地 `qwen2.5:3b`（敏感，不出网）
  - 「行业公开资料」工作区 → 云端 GPT/Claude（追求质量）

## 4. 隐私提示（务必告知用户）

- 本地模式：文档与问答全程不出本机。
- 云端模式：用户提问 + 检索到的文档片段会发送给对应 API 服务商。**由用户自行权衡选择**，不要默认替用户开云端。

## 5. 常见问题

| 问题 | 处理 |
|---|---|
| 模型列表为空 | Ollama 未运行或未拉模型：`ollama pull nomic-embed-text`；确认 Ollama 服务在 `localhost:11434` |
| 中文检索效果差 | 换 `bge-m3` embedding 并重建索引（更换 embedding 后需重新嵌入文档） |
| 换了 embedding 模型后检索异常 | 向量维度变了，旧索引失效 —— 需要重新嵌入全部文档（AnytingLLM 里重新 Embed） |
| API Key 无效 | 检查 key 是否复制完整、服务商账号是否启用计费 |
