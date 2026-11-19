#!/usr/bin/env bash
# =============================================================================
# local-rag-kb — 一键部署本地知识库（macOS / Linux）
# -----------------------------------------------------------------------------
# 做什么：
#   1. 检测系统（macOS / Linux）和已有依赖
#   2. 安装 Ollama（本地模型运行时），无则自动安装
#   3. 拉取轻量 embedding 模型 nomic-embed-text（约 274MB）
#   4. 用 Docker 启动 AnythingLLM（网页 UI，浏览器访问 http://localhost:3001）
#   5. 打印下一步：配置模型 / 生成 API Key / 接入 MCP adapter
#
# 面向非技术用户：尽量全自动 + 中文提示；网络不畅时提示使用国内镜像。
# 用法：  bash install.sh
# =============================================================================
set -euo pipefail

# ---------- 颜色输出 ----------
GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; BLUE='\033[0;34m'; NC='\033[0m'
info()  { echo -e "${BLUE}[INFO]${NC} $*"; }
ok()    { echo -e "${GREEN}[OK]${NC}   $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $*"; }
fail()  { echo -e "${RED}[FAIL]${NC} $*"; }

echo "================================================================"
echo "  local-rag-kb  本地知识库一键部署（macOS / Linux）"
echo "================================================================"

# ---------- 1. 检测系统 ----------
OS="unknown"
case "$(uname -s)" in
  Darwin) OS="macos" ;;
  Linux)  OS="linux" ;;
  *) fail "不支持的操作系统: $(uname -s)。请使用 macOS 或 Linux。"; exit 1 ;;
esac
ok "系统识别为: ${OS}"

# ---------- 2. 检测 / 安装 Docker ----------
HAS_DOCKER=0
if command -v docker >/dev/null 2>&1; then HAS_DOCKER=1; fi
if [ "$HAS_DOCKER" -eq 0 ]; then
  warn "未检测到 Docker。AnythingLLM 需要 Docker 运行。"
  if [ "$OS" = "macos" ]; then
    echo "  → 请先安装 Docker Desktop：https://www.docker.com/products/docker-desktop/"
    echo "    安装后打开 Docker Desktop，等它提示 Running 后再重新运行本脚本。"
  else
    echo "  → 请先安装 Docker：curl -fsSL https://get.docker.com | sh"
    echo "    或使用你的发行版包管理器（如 sudo apt install docker.io）。"
  fi
  echo "  如果你不想用 Docker，可以改用 AnythingLLM 桌面版（官网下载），"
  echo "  桌面版自带推理引擎且无需 Ollama，但需要手动配置。"
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  warn "Docker 已安装但守护进程未运行。"
  echo "  → macOS: 请打开 Docker Desktop 应用并等待它显示 Running。"
  echo "  → Linux: 运行 sudo systemctl start docker"
  echo "    完成后重新运行本脚本。"
  exit 1
fi
ok "Docker 已就绪"

# ---------- 3. 检测 / 安装 Ollama ----------
HAS_OLLAMA=0
if command -v ollama >/dev/null 2>&1; then HAS_OLLAMA=1; fi
if [ "$HAS_OLLAMA" -eq 0 ]; then
  info "未检测到 Ollama，正在安装..."
  if [ "$OS" = "macos" ]; then
    echo "  → 正在从官网下载安装包（约 200MB），国内网络较慢可访问 ollama.com 手动下载。"
    curl -fsSL https://ollama.com/install.sh | sh || {
      fail "Ollama 自动安装失败。请手动安装：打开 https://ollama.com/download 下载并安装，然后重新运行本脚本。"
      exit 1
    }
  else
    curl -fsSL https://ollama.com/install.sh | sh || {
      fail "Ollama 自动安装失败。请手动安装：https://ollama.com/download"
      exit 1
    }
  fi
  ok "Ollama 安装完成"
fi
ok "Ollama 已就绪 ($(ollama --version 2>/dev/null | head -1 || echo 'unknown'))"

# ---------- 4. 启动 Ollama 服务 ----------
if ! curl -fsS http://localhost:11434/api/tags >/dev/null 2>&1; then
  info "Ollama 服务未运行，正在启动..."
  if [ "$OS" = "macos" ]; then
    # macOS 用 open 拉起 app（首次安装时）
    open -a Ollama 2>/dev/null || ollama serve >/tmp/ollama-serve.log 2>&1 &
  else
    ollama serve >/tmp/ollama-serve.log 2>&1 &
  fi
  # 等待服务就绪（最多 30 秒）
  for i in $(seq 1 30); do
    if curl -fsS http://localhost:11434/api/tags >/dev/null 2>&1; then break; fi
    sleep 1
  done
  if ! curl -fsS http://localhost:11434/api/tags >/dev/null 2>&1; then
    fail "Ollama 服务启动失败。请手动启动 Ollama 应用后重新运行。"
    exit 1
  fi
  ok "Ollama 服务已启动"
fi

# ---------- 5. 拉取 embedding 模型 ----------
info "拉取向量模型 nomic-embed-text（约 274MB，首次需要下载）..."
if ollama pull nomic-embed-text; then
  ok "向量模型就绪"
else
  warn "模型拉取失败（可能是网络问题）。"
  echo "  → 国内网络可尝试设置镜像后再重试："
  echo "    export OLLAMA_HOST=0.0.0.0"
  echo "    或参考 ollama.com 关于镜像加速的说明。"
  echo "  → 也可以稍后手动执行：ollama pull nomic-embed-text"
fi

# ---------- 6. 启动 AnythingLLM ----------
info "检查 AnythingLLM 容器..."
RUNNING=$(docker ps --filter "name=anythingllm" --format '{{.Names}}' 2>/dev/null || true)
if [ "$RUNNING" = "anythingllm" ]; then
  ok "AnythingLLM 已在运行"
else
  EXISTS=$(docker ps -a --filter "name=anythingllm" --format '{{.Names}}' 2>/dev/null || true)
  if [ "$EXISTS" = "anythingllm" ]; then
    info "发现已停止的 AnythingLLM 容器，正在启动..."
    docker start anythingllm
  else
    info "拉取 AnythingLLM 镜像并启动（首次约几百 MB）..."
    docker run -d \
      --name anythingllm \
      --restart unless-stopped \
      -p 3001:3001 \
      -v anythingllm-storage:/app/server/storage \
      -e STORAGE_DIR=/app/server/storage \
      mintplexlabs/anythingllm || {
        fail "AnythingLLM 启动失败。请检查 Docker 与网络（国内可配置 Docker 镜像加速）。"
        exit 1
      }
  fi
  ok "AnythingLLM 已启动"
fi

# ---------- 7. 完成提示 ----------
echo
echo "================================================================"
echo "  ✅ 部署完成！接下来请打开浏览器："
echo
echo "      http://localhost:3001"
echo
echo "  首次使用（共 4 步）："
echo "   1) 创建管理员账号"
echo "   2) 设置 → LLM Provider："
echo "        - 本地模型：选 Ollama → http://localhost:11434 → 选 qwen2.5:3b（或任意已拉取的模型）"
echo "        - 云端模型：选 OpenAI/Anthropic → 填入你的 API Key"
echo "   3) 设置 → Embedding：选 Ollama → nomic-embed-text"
echo "   4) 新建工作区 → 上传你的文档（PDF/Word/Markdown…）→ 开始提问"
echo
echo "  想让 AI 编程助手（Claude Code / Cursor 等）也能检索知识库："
echo "   生成 API Key（设置 → Developer API），再按 local-rag-kb 的"
echo "   references/adapter-guide.md 配置 MCP 接入。"
echo "================================================================"
