# Skills 目录说明

本目录下的**每个子目录**都是一个独立的 Skill（`_template/` 为新建模板，不是 Skill）。

## 命名规范

- 目录名使用小写字母与连字符，例如 `my-skill`、`pdf-writer`。

## Skill 必需文件

每个 Skill 目录下至少包含一个 `SKILL.md`，格式见 `_template/SKILL.md`。

## Skill 清单

| Skill | 用途 |
|-------|------|
| refine-to-95 | 95分自改工作流：建立带权重评分标准 → 内部初稿 → 严格自评 → 针对性重做（上限3轮），达标后交付成品+评分表+最大局限 |
| stretch-mode | 极限工程提示词集：100x 提速 / 无破坏删一半代码 / bug 变属性测试 / 隐含不变量证明 |
| mobile-ui-design | 移动端 UI 设计系统（框架无关） |
| math-model-coach | 初中数学拔高几何题辅导教练（引导闯关页 + 变式出题，含完整题库示例 examples/） |
| wx-studio | 一站式构建 + 发布微信小程序 |
| design-file-to-png | 设计文件（PSD/CDR/PDF/AI）批量转 PNG + AI 分类 |
| local-rag-kb | 一键搭建本地私有知识库（RAG） |
| system-one-code-review | 代码评审方法 |
| overseas-product-analyst | 出海产品竞品分析与文案策略 |
| overseas-startup-trends-digest | 海外创业热点日报 |
| agent-mail-auto-forward | 智能体邮箱自动转发 / 定时汇总 |
| bs4-doc-scraper | 文档站抓取为 Markdown 语料 |
| story-teller | 四格漫画讲故事：主题/故事 → 分镜脚本 → 角色定稿 → 逐格生成 → 手机长图/四宫格交付（含金句尾帧、代码贴字、水印清理脚本） |
| [kb-extract](kb-extract/) | kb 系列：收集素材到 kbase sources/，完整提取 + 元数据推断 |
| [kb-polish](kb-polish/) | kb 系列：端到端内容加工（改写→配图→标点→排版→推微信草稿箱） |
| [kb-orchestrate](kb-orchestrate/) | kb 系列：端到端流水线入口（extract → polish） |
| [kb-topics](kb-topics/) | kb 系列：每日热榜选题建议（只建议，不创作） |
| [kb-cleanup](kb-cleanup/) | kb 系列：修复 kbase sources/ output/ 中不合规文件 |

### kb 系列（源自 kbase 仓库）

上面 5 个 `kb-*` skill 是一套内容创作流水线，2026-11 从 [kbase 仓库](https://github.com/jameszhang2027-blip/kbase)迁移而来（kbase 仓库内保留原件）。特点：

- **运行时上下文是 kbase 项目**：所有命令在 kbase 根执行（读写 `sources/`、`output/`、`tags.yml`、`.config/`），每个 SKILL.md 顶部有「执行前提」说明。
- **自带依赖**：kb-extract / kb-polish 各有 `package.json`（脚本搬离 kbase 后 bare import 就近解析），首次使用在 skill 目录 `npm install`（node_modules 已 gitignore）。
- kb-publish 已废弃（被 kb-polish 端到端取代），未迁移。