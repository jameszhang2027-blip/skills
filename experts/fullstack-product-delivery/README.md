# fullstack-product-delivery · 全栈产品交付团

跨工具的 AI 专家团源码。六人团队：主理人程必达（交付总监）+ 何顺畅（交互）、苏悦目（UI）、傅还原（React 前端）、常在线（Node.js/Next.js 全栈、小程序）、严把关（质量评审，裁决型）。

## 目录结构

```
experts/fullstack-product-delivery/
├── agents/             # ★ 核心：6 个角色说明书（唯一手写真源，工具中立）
├── workbuddy/          # WorkBuddy 适配层（plugin.json / settings.json / avatars/）
├── claude/agents/      # Claude Code subagent（build-adapters.sh 生成，勿手改）
├── reasonix/prompts/   # Reasonix 纯 system prompt（build-adapters.sh 生成，勿手改）
├── sync.sh             # repo ↔ WorkBuddy 双向同步 + 自包含打包
└── build-adapters.sh   # 从 agents/ 重新生成 claude/ 与 reasonix/
```

**修改纪律：只手改 `agents/`（和本 README）。** 适配层一律由 `build-adapters.sh` 重新生成，避免多份漂移。

## 剧本与机制（内含于主理人/评审说明书）

- 4 套预设 Workflow：W1 新项目/新功能全流程、W2 修 bug（bug 类型分级路由 + 因果链门禁）、W3 迭代单点派工（含 Phase 0 现状核对）、W4 微信小程序
- 评审风险镜头体系：基线门控 + 安全/性能/可维护性/运行时验证四个按需镜头
- Token 纪律：按需拉人、只传必要材料、串行传结论、返工最小化

## WorkBuddy 安装

```bash
cd experts/fullstack-product-delivery
./sync.sh to-workbuddy   # 拷贝 + 从 repo skills/ 组装 5 个技能 + 校验 + 注册
```

之后专家中心 → 我的专家 → 全栈产品交付团，点「召唤」即可。

日常优化循环：在 WorkBuddy 里改运行副本试效果 → 试顺后 `./sync.sh to-repo` 回写 → `git commit`。

## Claude Code 使用

```bash
cp experts/fullstack-product-delivery/claude/agents/*.md <项目>/.claude/agents/
```

- 主理人 `fullstack-product-delivery-team-lead.md` 的 SOP/铁律作为编排主提示词；5 个团员是普通 subagent，用 Task 工具按 `subagent_type` 调度
- skill 依赖（mobile-ui-design 等）需另按 Claude Code 的 skills 机制安装到 `.claude/skills/`（本 repo `skills/` 目录即源，SKILL.md 格式通用）
- `members` 展示字段（头像/花名）是 WorkBuddy 专属，Claude 侧不需要

## Reasonix 使用

`reasonix/prompts/*.md` 为纯 system prompt（无 frontmatter），按 Reasonix 的 persona/agent 配置方式贴入即可；编排能力取决于工具本身——若不支持多代理派发，主理人的 SOP 会退化为单代理的自查清单（仍可用的降级模式）。

## 打包分享

```bash
./sync.sh pack            # 生成自包含 zip（含 5 个 skill，默认输出到 repo 根，不入 git）
```
