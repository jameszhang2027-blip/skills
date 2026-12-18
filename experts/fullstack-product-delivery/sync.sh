#!/usr/bin/env bash
# fullstack-product-delivery 专家团 双向同步脚本
#
# 用法（在任意目录执行均可）：
#   ./sync.sh to-repo        # WorkBuddy 运行副本 → repo（优化试顺后回写版本库）
#   ./sync.sh to-workbuddy   # repo → WorkBuddy 运行副本（含 skills 组装 + 校验 + 注册）
#   ./sync.sh pack [outdir]  # 组装自包含分享 zip（agents + workbuddy 适配层 + 5 个 skill）
#   ./sync.sh diff           # 对比两边差异（dry-run，不写任何文件）
#
# 真源是 repo；WorkBuddy 目录只是试验田。改完记得 to-repo + git commit。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$SCRIPT_DIR"
WB_DIR="${EXPERT_WB_DIR:-$HOME/.workbuddy/plugins/marketplaces/my-experts/plugins/fullstack-product-delivery}"
WB_META="$WB_DIR/.codebuddy-plugin"
REPO_META="$REPO_DIR/workbuddy"
NAME="fullstack-product-delivery"
SKILLS="mobile-ui-design ai-designer refine-to-95 system-one-code-review wx-studio"
APP_SKILLS="/Users/jameszhang/WorkBuddy/skills/skills"   # repo 内 skill 源头
EM="/Applications/WorkBuddy.app/Contents/Resources/app.asar.unpacked/resources/plugins/workbuddy-builtin/skills/expert-manager"

need_dir() { [ -d "$1" ] || { echo "❌ 目录不存在: $1"; exit 1; }; }

copy_core() {  # $1=src $2=dst
  mkdir -p "$2/agents" "$2/avatars"
  cp "$1/agents/"*.md "$2/agents/"
  if [ -f "$1/workbuddy/plugin.json" ]; then
    mkdir -p "$2/.codebuddy-plugin"
    cp "$1/workbuddy/plugin.json" "$2/.codebuddy-plugin/"
    cp "$1/workbuddy/settings.json" "$2/"
    cp "$1/workbuddy/avatars/"*.jpg "$2/avatars/"
  elif [ -f "$1/.codebuddy-plugin/plugin.json" ]; then
    mkdir -p "$2/workbuddy/avatars"
    cp "$1/.codebuddy-plugin/plugin.json" "$2/workbuddy/"
    cp "$1/settings.json" "$2/workbuddy/"
    cp "$1/avatars/"*.jpg "$2/workbuddy/avatars/"
  else
    echo "❌ 源目录结构不认识（既无 workbuddy/ 也无 .codebuddy-plugin/）"; exit 1
  fi
}

install_skills() {  # 把 repo 里的 5 个 skill 现拷进 WB 目录（自组装）
  for s in $SKILLS; do
    rm -rf "$WB_DIR/skills/$s"
    cp -R "$APP_SKILLS/$s" "$WB_DIR/skills/"
  done
}

case "${1:-}" in
  to-repo)
    need_dir "$WB_DIR"
    copy_core "$WB_DIR" "$REPO_DIR"
    echo "✅ WorkBuddy → repo 同步完成（agents / plugin.json / settings.json / avatars）"
    echo "   记得: git add experts/$NAME && git commit"
    ;;
  to-workbuddy)
    need_dir "$REPO_DIR"
    mkdir -p "$WB_DIR/skills"
    copy_core "$REPO_DIR" "$WB_DIR"
    install_skills
    echo "🔧 校验..."
    python3 "$EM/scripts/validate_expert.py" "$WB_DIR"
    echo "🔧 注册..."
    python3 "$EM/scripts/register_expert.py" "$WB_DIR"
    echo "✅ repo → WorkBuddy 安装完成，专家中心可见"
    ;;
  pack)
    OUT="${2:-$SCRIPT_DIR/../../..}"   # 默认 repo 根
    need_dir "$REPO_DIR"
    TMP="$(mktemp -d)/$NAME"
    mkdir -p "$TMP/skills"
    copy_core "$REPO_DIR" "$TMP"
    for s in $SKILLS; do cp -R "$APP_SKILLS/$s" "$TMP/skills/"; done
    (cd "$(dirname "$TMP")" && zip -qr "$OUT/$NAME.zip" "$NAME")
    rm -rf "$(dirname "$TMP")"
    echo "✅ 自包含包: $OUT/$NAME.zip"
    ;;
  diff)
    echo "── agents ──"
    diff -rq "$REPO_DIR/agents" "$WB_DIR/agents" || true
    echo "── plugin.json ──"
    diff -q "$REPO_META/plugin.json" "$WB_META/plugin.json" || true
    echo "── settings.json ──"
    diff -q "$REPO_META/settings.json" "$WB_DIR/settings.json" || true
    echo "── avatars ──"
    diff -rq "$REPO_META/avatars" "$WB_DIR/avatars" || true
    ;;
  *)
    grep '^#   \./sync.sh' "$0" | sed 's/^#   //'
    exit 1
    ;;
esac
