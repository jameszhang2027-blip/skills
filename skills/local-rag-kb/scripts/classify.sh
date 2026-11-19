#!/usr/bin/env bash
# =============================================================================
# classify.sh — 本地 AI 自动分类脚本
# -----------------------------------------------------------------------------
# 做什么：把「收件箱」目录里的新文件，用本地 AI 模型（Ollama）判断类别，
#         自动移动到对应的分类目录；配合 AnythingLLM 的目录导入实现
#         「丢文件 → AI 分类 → 自动入库」全自动流程。
#
# 依赖：Ollama 已安装并运行（install.sh 已处理），已拉取一个 LLM 模型
#       （默认 qwen2.5:3b，可按需修改下面的 MODEL 变量）。
#
# 用法：
#   1) 修改 CATEGORIES 为你实际使用的类别（与 AnythingLLM 工作区对应）
#   2) 运行一次： bash classify.sh  /path/to/你的文件.pdf
#   3) 常驻监听（推荐）：
#        macOS:  fswatch -0 ~/kb/inbox | xargs -0 -n1 bash classify.sh
#        Linux:  inotifywait -m ~/kb/inbox | while read ...; bash classify.sh
#   也可以手动执行：把文件丢进 ~/kb/inbox 后运行 bash classify.sh ~/kb/inbox/* 处理一批
#
# 说明：分类判断基于 文件名 + 内容前 800 字；模型调用失败时回退到关键词规则。
# =============================================================================
set -euo pipefail

# ---------- 可配置项 ----------
KB_ROOT="${KB_ROOT:-$HOME/kb}"            # 知识库根目录
INBOX="$KB_ROOT/inbox"                     # 收件箱（往这里丢文件）
MODEL="${MODEL:-qwen2.5:3b}"               # 本地分类模型
OLLAMA_URL="${OLLAMA_URL:-http://localhost:11434}"
CATEGORIES="${CATEGORIES:-PRD 架构 规范 纪要 其他}"   # 空格分隔的类别名（建议与工作区同名）

GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
info(){ echo -e "${GREEN}[INFO]${NC} $*"; }
warn(){ echo -e "${YELLOW}[WARN]${NC} $*"; }
fail(){ echo -e "${RED}[FAIL]${NC} $*"; }

# ---------- 确保目录 ----------
mkdir -p "$INBOX"
for cat in $CATEGORIES; do mkdir -p "$KB_ROOT/$cat"; done

# ---------- 关键词兜底规则（模型不可用时） ----------
classify_by_keyword() {
  local f="$1"; local lower
  lower=$(basename "$f" | tr '[:upper:]' '[:lower:]')
  case "$lower" in
    *prd*|*需求*|*product*)      echo "PRD" ;;
    *架构*|*arch*|*设计*)         echo "架构" ;;
    *规范*|*spec*|*标准*)         echo "规范" ;;
    *纪要*|*meeting*|*会议*)      echo "纪要" ;;
    *) echo "其他" ;;
  esac
}

# ---------- AI 分类（主逻辑） ----------
ai_classify() {
  local f="$1"
  local name; name=$(basename "$f")
  # 取内容前 800 字作为分类依据（文本文件直接读；其他格式仅用文件名）
  local snippet=""
  if file "$f" | grep -qiE 'text|markdown|json|yaml'; then
    snippet=$(head -c 800 "$f" 2>/dev/null || true)
  fi

  local prompt="你是一个文档分类助手。请判断下面这份文档属于哪个类别。可选类别：${CATEGORIES}。只输出一个类别名，不要解释。\n文件名：${name}\n内容片段：${snippet}"

  local result
  result=$(curl -fsS "$OLLAMA_URL/api/chat" -d "$(jq -n \
    --arg model "$MODEL" \
    --arg prompt "$prompt" \
    '{model:$model, messages:[{role:"user",content:$prompt}], stream:false}' \
  )" 2>/dev/null | jq -r '.message.content // empty' 2>/dev/null || true)

  # 清洗输出：去掉标点/换行，规范化到类别列表
  local cleaned; cleaned=$(echo "$result" | tr -d ' \n\r\t' | tr -d '，。；：、,.')
  for cat in $CATEGORIES; do
    if echo "$cleaned" | grep -q "$cat"; then echo "$cat"; return; fi
  done
  # 模型没给出合法类别 → 回退关键词
  classify_by_keyword "$f"
}

# ---------- 处理单个文件 ----------
process_file() {
  local f="$1"
  [ -f "$f" ] || return 0
  local cat
  cat=$(ai_classify "$f")
  local dest="$KB_ROOT/$cat"
  mkdir -p "$dest"
  mv "$f" "$dest/" 2>/dev/null || { fail "移动失败: $f"; return 1; }
  info "已归档: $(basename "$f") → $cat/"
}

# ---------- 入口 ----------
if [ $# -eq 0 ]; then
  # 无参数：处理收件箱里所有文件
  shopt -s nullglob
  for f in "$INBOX"/*; do process_file "$f"; done
  echo
  info "收件箱处理完毕。分类目录："
  for cat in $CATEGORIES; do
    n=$(ls "$KB_ROOT/$cat" 2>/dev/null | wc -l | tr -d ' ')
    echo "  $cat/  ($n 个文件)"
  done
else
  for f in "$@"; do process_file "$f"; done
fi
