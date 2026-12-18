# Skills

个人 Skills 仓库 —— 集中存放所有可复用的 WorkBuddy / Agent 技能（Skills）。

## 目录结构

```
skills/
├── README.md           仓库说明
├── .gitignore          Git 忽略规则
├── skills/             技能集合（每个子目录一个 Skill）
│   ├── README.md          目录说明与 Skill 登记表
│   ├── _template/         新建 Skill 的模板
│   │   └── SKILL.md
│   └── <skill-name>/      每个 Skill 一个目录
│       └── SKILL.md       Skill 定义（必需，含 frontmatter）
└── packages/           待转 Skill 的应用 / 代码（暂存）
    ├── README.md
    └── tab-dub/          视频字幕翻译 / 配音工具
```

> kb 系列（kb-extract / kb-polish / kb-orchestrate / kb-topics / kb-cleanup）源自
> [kbase 仓库](https://github.com/jameszhang2027-blip/kbase)，运行时依赖 kbase 项目目录，
> 详见 `skills/README.md` 的「kb 系列」说明。

## 什么是 Skill

Skill 是一个包含 `SKILL.md` 的目录，用于给 Agent 扩展专门的知识、流程或工具用法。
每个 Skill 的核心文件是 `SKILL.md`，以 YAML frontmatter 声明 `name` 和 `description`。

## 如何新增一个 Skill

1. 复制 `skills/_template` 为 `skills/<skill-name>`；
2. 编辑 `skills/<skill-name>/SKILL.md`，填写 `name`、`description` 与正文；
3. 在 `skills/README.md` 的登记表中记录该 Skill；
4. 提交并推送。

## Skill 清单

| Skill | 用途 |
|-------|------|
| [refine-to-95](skills/refine-to-95/) | 95分自改工作流（self-critique loop）：重要任务先建五条带权重标准，内部初稿 → 严格自评 → 针对性重做，达95分才交付（成品+评分表+一个最大局限） |
| [stretch-mode](skills/stretch-mode/) | 极限工程提示词集（源自 lauren 推文）：100x 提速 / 无破坏删一半代码 / bug 变属性测试 / 隐含不变量证明，每条附可执行方法论 |
| [mobile-ui-design](skills/mobile-ui-design/) | 移动端 UI 设计系统（框架无关）：design tokens、组件规格与状态矩阵、7 种页面模板、各栈实现映射；内置多方向探索、评论家 9/10 门禁、去 AI 味终检、Token 硬编码校验脚本 |
| [math-model-coach](skills/math-model-coach/) | 初中数学拔高几何题辅导教练：模型识别 + 引导闯关页生成 + 变式出题（含完整题库示例） |
| [wx-studio](skills/wx-studio/) | 一站式构建 + 发布微信小程序（零编程基础，全程免微信开发者工具） |
| [design-file-to-png](skills/design-file-to-png/) | 设计文件（PSD/CDR/PDF/AI）批量转 PNG + AI 视觉分类归档 |
| [local-rag-kb](skills/local-rag-kb/) | 一键搭建本地私有知识库（AnythingLLM + Ollama/云端 API + MCP 接入） |
| [story-teller](skills/story-teller/) | 四格漫画讲故事：主题→分镜→角色定稿→逐格生成→手机长图交付，含金句尾帧、代码贴字与水印清理脚本 |
| [system-one-code-review](skills/system-one-code-review/) | 代码评审方法（阻断项门控、不打分、散文 findings） |
| [overseas-product-analyst](skills/overseas-product-analyst/) | 出海产品竞品分析与文案策略 |
| [overseas-startup-trends-digest](skills/overseas-startup-trends-digest/) | 抓海外创业热点，产出中文《海外创业热点日报》 |
| [agent-mail-auto-forward](skills/agent-mail-auto-forward/) | 智能体邮箱（Agent Mail）自动转发 / 定时汇总 |
| [bs4-doc-scraper](skills/bs4-doc-scraper/) | 文档站抓取为 Markdown 语料（BeautifulSoup） |
| [kb-extract](skills/kb-extract/) | kb 系列：收集素材到 kbase sources/（源自 kbase 仓库） |
| [kb-polish](skills/kb-polish/) | kb 系列：端到端内容加工到微信草稿箱（源自 kbase 仓库） |
| [kb-orchestrate](skills/kb-orchestrate/) | kb 系列：端到端流水线入口（源自 kbase 仓库） |
| [kb-topics](skills/kb-topics/) | kb 系列：每日热榜选题建议（源自 kbase 仓库） |
| [kb-cleanup](skills/kb-cleanup/) | kb 系列：修复 kbase 不合规文件（源自 kbase 仓库） |

## Packages（待转 Skill 的应用）

暂存「尚未提炼成 Skill、但希望集中沉淀」的应用，见 [packages/](packages/)：

| 目录 | 说明 |
|-------|------|
| [tab-dub](packages/tab-dub/) | 视频字幕翻译 / 配音工具（whisper ASR + kokoro TTS + ffmpeg），待转 Skill |