# mobile-ui-design · Open WorkBuddy 上架 / 更新填写清单

> 打开 open.workbuddy.cn → 技能发布管理 → 找到已发布的 mobile-ui-design → 编辑/更新版本，对照本文逐项复制粘贴。
> zip 包：`/Users/jameszhang/WorkBuddy/skills/mobile-ui-design-openworkbuddy.zip`（约 1M，两级目录合规，已剔除本清单）
> 本次为**已发布技能的版本更新**：v1.0.0 → v1.1.0（不涉及计费模式变更）

---

## 一、基本信息

| 字段 | 填写内容 |
|---|---|
| **技能名称** | 移动端 UI 设计系统（Mobile UI Design） |
| **一句话简介**（30 字内） | 移动端 UI 设计系统：规格+流程+校验，让页面不像 AI 生成 |
| **市场展示分类** | 开发工具、设计类（选平台下拉里最接近的；避免教育/医疗类目） |
| **标签** | 移动端UI、小程序设计、设计系统、Design Tokens、UI美化、去AI味、Taro、uni-app |
| **图标** | `assets/icon.png`（512×512，81KB，≤100KB 合规，未改动） |
| **版本号** | `1.1.0`（frontmatter `version` 已同步） |
| **更新说明（必填）** | 见下方「更新说明」 |

## 二、更新说明（版本更新时填写，直接粘贴）

```
v1.1.0 升级：从「设计规格手册」升级为「规格 + 流程 + 校验」三合一

新增能力：
· 多方向探索：方向未定时至少出 2 个结构不同的首屏候选并排对比再选，支持种子字符串注入随机性；附 A/B/C 三方向骨架模板
· 评论家 9/10 门禁：整页截图交给独立上下文的评论家按 HIG/Linear/超级 App 水准打分，≥9/10 才交付；带防虚高、幻觉指控核实、3 轮止损规则
· 去 AI 味终检清单（移动端版 11 条）：装饰渐变、emoji 图标、等距卡片墙、填充文案、蓝紫配色审查、数据自洽、层级落差、状态完整等
· 组件状态矩阵：按钮/输入行/开关/chip/滑杆/列表行 的状态规格 + 页面级空态·加载·错误三态
· Token 硬编码校验脚本（Node，可接 CI）：扫描硬编码色值/圆角/阴影并给替换建议，--apply 自动替换并备份
· 多主题预览：preview.html 支持 5 套配色切换与单屏模式；新增 token-preview.html 组件状态总览
· Design Tokens 从 14 个扩到 24 个（渐变/语义浅底/中性底/pill 圆角/主色阴影）；页面模板从 6 种扩到 7 种
· 路由分工表：与 ai-designer、design-taste-frontend、story-teller 的分工与串联方式
```

## 三、详细介绍全文（直接粘贴）

```
移动端 UI 设计系统（框架无关）——不止定义「长什么样」，还负责把页面做到「不像 AI 生成」。

沉淀一套经过验证的「轻量 iOS 风」规格：24 个 Design Tokens（5 套可换肤配色）、
组件规格与状态矩阵、页面骨架、7 种页面模板，以及 React / Vue / Taro / uni-app /
原生小程序 各技术栈的变量落点与实现映射。从零创建 UI 或按规范统一美化已有 UI 均适用。

【它能做什么】
· 从零创建：App/小程序/H5 页面设计稿或页面骨架，先落 Tokens 再逐屏组装
· 美化统一：把散落的硬编码色值/圆角/阴影/字号收敛为统一 Token，补齐组件状态
· 去 AI 味：多方向探索（至少 2 个结构不同的候选对比）+ 独立评论家 9/10 门禁 +
  去 AI 味终检清单，治「一眼 AI」「没质感」「布局撞衫」
· 自动校验：scripts/check_tokens.mjs 扫描硬编码并给出 var() 替换建议，--apply 可自动收敛
· 多主题预览：5 套配色一键切换，组件状态与空/加载/错误三态一页对照

【设计规格】
· 设计基准 390×844；低饱和单主色 + 白/浅灰底，16px 圆角卡片，唯一轻阴影，干净留白
· 换肤只改 primary 系 5 个值（primary / soft / deep / grad / shadow-primary）
· 线性 SVG 图标规范（24×24、stroke 2、currentColor）
· 数据真实：图表/仪表用真 SVG 渲染，带坐标轴/单位/阈值线，数据自洽

【适合谁】
· 做 App / 小程序 / 移动端 H5 的开发者与产品经理
· 想按一套规范统一美化已有项目界面的前端
· 被吐槽「界面太 AI 味 / 没质感」的团队

【环境要求（限制说明）】
· 纯文本规格 + 可选 Node 脚本（校验脚本无第三方依赖，Node 18+ 即可）
· 视觉验证走 headless 浏览器截图；小程序走 Taro build:h5 预览或 miniprogram-ci，
  不需要安装微信开发者工具
· 风格为「轻量 iOS 风」，不覆盖深色模式/极致个性风格（那类需求转 ai-designer /
  design-taste-frontend）
```

## 四、使用说明 / 示例 Prompt（如有此字段）

```
安装后直接对我说：
· "帮我做一个智能家居 App 的首页 UI，用这套设计系统"
· "把我的记账小程序页面按轻量 iOS 风统一美化"
· "我项目里色值散落各处，帮我收敛成 Design Tokens 统一管理"
· "这个移动端页面太 AI 味了，按这套系统重做并评审"
· "帮我出几版不同方向的首页设计稿，选一版最像专业 App 的"

我会先读规格手册，按「读规格 → 选方向 → 落 Tokens → 实现 → 离 AI 味审查 → 验证 →
评论家门禁」推进；交付时附页面清单、所用配色方案、Token 落点与（如跑了评论家）历轮分数。
```

## 五、付费设置

| 字段 | 说明 |
|---|---|
| 免费 / 付费 | 本次为**版本更新**，不改计费模式（沿用线上已发布状态，计费过审即锁死不可改；如需改价/改模式请先在后台确认规则） |

## 六、提交前检查（已替你核对）

- [x] zip 两级目录合规（根 SKILL.md + 二级 `references/` `scripts/` `assets/`，无三级嵌套）
- [x] `OPENWORKBUDDY-LISTING.md` 不打进包
- [x] SKILL.md frontmatter 5 必填字段齐全：name / display_name / display_name_en / description_zh / description_en（另有 version 1.1.0 / author / visibility: public）
- [x] examples_zh 与 examples_en **各 3 个且数量一致**（平台硬校验：每侧最多 3 个、两侧必须等量）
- [x] `description_zh` 含「试试这样问我」示例话术（市场卡片展示触发句式）
- [x] 图标 512×512、81KB ≤100KB
- [x] 目录内无 `.bak` / 临时文件 / node_modules
- [x] 包内路径引用全部存在（见 zip 结构清单）
- [x] 校验脚本实测：`node scripts/check_tokens.mjs assets` 退出码 0
- [x] 预览页实测：headless Chrome 截图正常（全屏 / 换肤 / 单屏 / 状态总览 / 图标）
