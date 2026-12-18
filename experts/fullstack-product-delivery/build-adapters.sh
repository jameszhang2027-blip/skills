#!/usr/bin/env bash
# 从 agents/ 核心生成 Claude Code / Reasonix 适配层（不要手改生成产物，改核心后重跑本脚本）
#
#   ./build-adapters.sh    # 重新生成 claude/ 与 reasonix/
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

python3 - "$SCRIPT_DIR" << 'PYEOF'
import re, sys, pathlib

root = pathlib.Path(sys.argv[1])
agents_dir = root / "agents"
claude_dir = root / "claude" / "agents"
reasonix_dir = root / "reasonix" / "prompts"
claude_dir.mkdir(parents=True, exist_ok=True)
reasonix_dir.mkdir(parents=True, exist_ok=True)

# WorkBuddy 特有机制 → 通用/Claude Code 表述
REPLACEMENTS = [
    ("Agent 工具的 `name` 参数传入成员的 **Agent ID**（MD 文件名，不含 .md），`subagent_type` 也传入相同值",
     "Task 工具的 `subagent_type` 传入成员的 **Agent ID**（即适配目录下的文件名，不含 .md）"),
    ("（TeamCreate）", "（Claude Code 下用 Task 工具派发子代理实现）"),
    ("TeamCreate", "Task 子代理团队"),
    ("spawn 主理人自己", "派发主理人自己（主理人逻辑由你亲自执行）"),
    ("spawn", "派发"),
    ("必须通过 SendMessage 将结果回传给主理人", "必须将结果作为最终报告返回给主理人（由主理人收集）"),
    ("**必须通过 SendMessage 回传主理人**", "**必须将结果作为最终报告返回给主理人（由主理人收集）**"),
    ("通过 SendMessage 回传主理人", "将结果作为最终报告返回给主理人（由主理人收集）"),
    ("SendMessage 回传", "结果返回"),
    ("SendMessage", "结果回传"),
]

def adapt(body: str) -> str:
    for old, new in REPLACEMENTS:
        body = body.replace(old, new)
    return body

for md in sorted(agents_dir.glob("*.md")):
    text = md.read_text(encoding="utf-8")
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", text, re.S)
    if not m:
        print(f"❌ 无 frontmatter: {md.name}"); continue
    fm_raw, body = m.group(1), m.group(2).lstrip("\n")

    # 提取 name / description 两个通用字段
    name = re.search(r"^name:\s*(.+)$", fm_raw, re.M).group(1).strip().strip('"')
    desc = re.search(r'^description:\s*"?(.+?)"?\s*$', fm_raw, re.M).group(1).strip()
    adapted = adapt(body)

    # Claude Code subagent：frontmatter 仅 name/description/tools 类通用字段
    (claude_dir / md.name).write_text(
        f"---\nname: {name}\ndescription: \"{desc}\"\n---\n\n{adapted}", encoding="utf-8")

    # Reasonix：纯 system prompt，无 frontmatter
    (reasonix_dir / md.name).write_text(adapted, encoding="utf-8")
    print(f"✅ {md.name} → claude/agents/ + reasonix/prompts/")

print(f"\n完成。生成产物共 {len(list(claude_dir.glob('*.md')))} 个 Claude subagent + "
      f"{len(list(reasonix_dir.glob('*.md')))} 个 Reasonix prompt。")
PYEOF
