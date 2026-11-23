---
name: kb-topics
description: 每日热榜选题建议 — 抓全网热榜，与 kbase 素材库匹配，产出选题清单供用户挑选
---

# Topics Skill

抓取全网热榜，对照 `sources/` 素材库做匹配分析，产出每日选题建议到 `output/topics/<profile>/`（按执行身份分目录）。供用户挑选后决定写什么、发哪些平台。**只建议，不创作**——选中某条选题后由用户接 `/kb-extract` 或 `/kb-orchestrate`。

## 执行前提（重要）

- **所有脚本必须在 kbase 项目根目录执行**（读 `sources/`、`tags.yml`，写 `output/topics/`）。执行前先 `cd <kbase-项目根>`。
- `$KB_TOPICS_DIR` = 本 skill 所在目录（WorkBuddy 安装后为 `~/.workbuddy/skills/kb-topics`）；`$KB_EXTRACT_DIR` = kb-extract skill 所在目录（`~/.workbuddy/skills/kb-extract`，脚本依赖其 `node_modules`）。

## 执行流程

### Step 1: 抓热榜

```bash
node "$KB_TOPICS_DIR/scripts/fetch-hotlist.mjs" > /tmp/hotlist-$(date +%F).json
```

输出 JSON：`{fetched_at, platforms: [{name, source, items: [{rank, title, hot}]}]}`。
若有平台失败属正常（三源降级），stderr 有记录；≥5 个平台有数据即可继续，否则报错终止。

### Step 2: 读库存

```bash
node "$KB_EXTRACT_DIR/scripts/scan-sources.mjs" --mode titles
```

同时读 `tags.yml` 了解标签体系。

### Step 3: 匹配分析（AI）

对热榜条目做筛选分析，产出 **Top 5 选题建议**，标准：

- **热度**：排名靠前、多平台同时出现的话题优先（交叉热度）
- **库存匹配**：与 `sources/` 已有素材能关联（可引用已有素材作深度支撑），或与既有 topic 方向契合
- **可写性**：适合做成长文/教程/观点，纯突发事故类慎选
- **时效**：标注话题的生命周期预估（1-2 天热点 / 一周内 / 长青）

每条建议输出：
1. 选题标题（可直接用作文章标题方向）+ **原文链接**（从抓取结果的 url 字段原样复制，Markdown 链接格式；抓取结果没有 url 的条目不编造链接）
2. 热度来源（哪些平台、排名）
3. 与库存的关联（引用具体 sources/ 文件，无关联则说明需先补素材）
4. 切入角度（1-2 个）
5. 建议平台（深度技术 → 微信/掘金；生活消费 → 小红书/头条；按内容类型判断）
6. 建议动作（直接 orchestrate / 先 extract 补素材 / 跳过）

**热榜快照表格也要带链接**：每行加「链接」列，同上原样复制 url（微信里纯文本/Markdown 链接均可点击，用户可能直接点开看详情）。

### Step 4: 写产物

路径 = `output/topics/<profile>/<YYYY>_<MM>_<DD>_<HH>_<mm>_<ss>.md`（目录按 profile 分：`james` / `default`；profile 以调用 prompt 里的「执行身份」为准 —— 定时/托管运行会明确给出，没有就视为 `default`；文件名为当前时刻时间戳，Asia/Shanghai，同一天重跑不冲突）。frontmatter：

```yaml
---
title: 每日选题建议 YYYY-MM-DD
tags: [content-marketing]
topic: business
type: note
status: extracted
created: YYYY-MM-DD
status_updated: <ISO 时间>
date: YYYY-MM-DD
executed_by: <调用 prompt 给的 executor，无则 session>   # scheduler | manual | session | openclaw
profile: <调用 prompt 给的 profile，无则 default>        # james=半山栈 / default=知阅行
account: <对应 profile 的 wechat.author>       # 半山栈 或 知阅行
---
```

正文结构：
1. **热榜快照**（表格：平台 / Top 条目 / 链接 / 来源源；链接原样复制抓取结果的 url，没有就不写，不编造）
2. **Top 5 选题建议**（Step 3 的六要素）
3. **其余值得关注**（一句话级别的次级条目）

`account` 获取：读项目 `.config/<profile>.config.json` 的 `wechat.author`（profile 用调用 prompt 给的值，无则 default；james=半山栈，default=知阅行）。`executed_by` 用调用 prompt 给的 executor，无则 `session`。

### Step 5: 汇报（最终回复要短）

最终回复 = 会被 `--announce` 推到微信的内容，控制在小段文字：

```
📋 今日选题（YYYY-MM-DD）已生成
1. <选题A>（微博/知乎双榜，关联素材 005-xxx）
2. <选题B> ...
完整分析: output/topics/<profile>/<时间戳>.md
回复「做 N」即可开工
```

## 边界

- 不自动接 orchestrate——选题确认永远是人工动作
- 不重复产出：每次运行写新的时间戳文件，旧快照保留（历史可回溯）；同一天多次运行即多个文件，取最新一份为准
- 政务/医疗/财经等敏感领域话题：在建议中标注「需类型化合规检查」（任务 2 P2 接入规则）
