---
name: mobile-ui-design
display_name: "Mobile UI Design（移动端 UI 设计系统）"
display_name_en: "Mobile UI Design System"
description: |
  移动端 UI 设计系统技能（框架无关）。用于创建或优化小程序/移动端 H5/App 的界面：
  提供「轻量 iOS 风」设计规格（design tokens、组件规格与状态、页面骨架、7 种页面模板）。
  支持 React/Vue/Taro/uni-app/原生小程序/纯 HTML 等任意目标栈。
  内置探索与评审机制：多方向候选对比、独立评论家 9/10 门禁、去 AI 味终检、Token 硬编码自动校验。
  两种触发场景：① 从零创建 App/小程序 UI 设计稿或页面骨架；
  ② 已有页面/UI 需要按此设计系统美化统一。
  触发词：UI 设计稿、小程序界面、移动端页面、UI 美化、设计系统、界面风格统一、页面太 AI 味、移动端界面没质感、设计稿评审。
description_zh: "移动端 UI 设计系统：24 个 Design Tokens、5 套换肤配色、组件状态矩阵、7 种页面模板、各栈实现映射（React/Vue/Taro/uni-app/原生小程序）；内置多方向探索、评论家 9/10 门禁、去 AI 味终检、Token 硬编码校验脚本。试试这样问我：「帮我做一个智能家居 App 的首页 UI」「把我的记账小程序页面按轻量 iOS 风统一美化」「我项目里色值散落各处，帮我收敛成 Design Tokens」「这个移动端页面太 AI 味了，按这套系统重做并评审」"
description_en: "A framework-agnostic mobile UI design system: design tokens, component specs with states, page skeletons and templates, implementation mapping for React/Vue/Taro/uni-app/native mini-programs, plus multi-direction exploration and design-critic review. Two workflows: create UI from scratch, or beautify/unify existing UI"
examples_zh:
- "帮我做一个智能家居 App 的首页 UI，用这套设计系统"
- "把我的记账小程序页面按轻量 iOS 风统一美化"
- "这个移动端页面太 AI 味了，按这套系统重做并评审"
examples_en:
- "Create a smart-home app home screen UI with this design system"
- "Beautify and unify my expense-tracking mini program pages"
- "This mobile page looks AI-generated — redesign it with this system and review it"
visibility: "public"
version: "1.1.0"
author: "jameszhang"
agent_created: true
---

# Mobile UI Design（移动端 UI 设计系统）

## Overview

本技能沉淀了一套经过验证的「轻量 iOS 风」移动端 UI 设计规格，**框架无关**——只定义"长什么样"，不绑定实现技术，同时内置把页面做到「不像 AI 生成、达到专业 App 品质」的流程：

- **设计基准**：390×844，iPhone 尺寸；多屏时横向拼接在白底画布（作品集式展示）
- **风格**：低饱和主色 + 白/浅灰底，16px 圆角卡片，轻阴影，干净留白，扁平轻质感
- **核心机制**：所有视觉参数收敛为一套 Design Tokens（色彩/圆角/阴影/字号/间距），换肤只改 primary 系三个值 + gradient 系三个值
- **图标**：线性 SVG 图标规格（24×24、stroke 2、currentColor），跨框架统一
- **质量机制**（源自 ai-designer 的成熟流程，已按移动端裁剪）：方向候选对比、独立评论家 9/10 门禁、去 AI 味终检、微元素成组纪律、Token 校验脚本

## 与既有技能的分工（先查再动手）

| 场景 | 用哪个 |
|---|---|
| 移动端/小程序页面：规格、Tokens、组件、页面模板、按本系统美化统一直达交付 | **mobile-ui-design（本技能）** |
| 非移动端网页/落地页，需要完整三阶段探索流程（种子字符串、图像生成注入、视频过渡、43 条踩坑） | ai-designer |
| 只要艺术指导/风格方向灵感 | design-taste-frontend |
| 四格漫画叙事 | story-teller |

本技能已内置 ai-designer 中**可迁移到移动端**的能力（多方向候选、评论家门禁、去 AI 味清单）；遇到非移动端产物或需要图像生成/视频过渡等重资产流程时，转 ai-designer。

## 资源说明

- `references/design-guide.md` — **唯一规格来源**，包含：
  - §2 Design Tokens（色彩变量 + 5 套配色 + 字号层级 + 间距体系 + 渐变/语义浅底派生）
  - §3 页面骨架、§4 组件规格与状态速查、§5 图标规范、§6 7 种页面模板要点
  - §7 实现映射（各技术栈的变量落点与组件实现方式）
  - §8 小程序 rpx 换算与降级、§9 质量自查清单
- `assets/preview.html` / `assets/preview.png` — 按本规格渲染的 4 屏示例（首页/列表/详情/我的，智能家居蓝主题）；HTML 支持 `?theme=blue|green|purple|orange|finance` 切换配色、`?screen=1` 只看单屏
- `assets/token-preview.html` / `assets/token-preview.png` — Token 与组件状态总览（5 套配色色卡、按钮/输入框/开关/chip 状态矩阵），改 token 后照此对照
- `assets/icon.html` / `assets/icon.png` — 技能图标源文件与成品
- `scripts/check_tokens.mjs` — Token 硬编码校验脚本（§9 第 1 项自动化）：扫描目标项目的样式/源码，报告硬编码色值/圆角/阴影并给出替换建议；`--apply` 可自动替换（先备份 `.bak`）

执行任何 UI 任务前，**先读 design-guide.md**（可整读，约 5k 字；或按需 grep 章节标题）。

## 工作流决策

- **场景 A：从零创建**（"帮我做一个 XX App/小程序的 UI"）→ 工作流 A
- **场景 B：优化已有 UI**（"把这个页面/小程序按这套风格美化"）→ 工作流 B
- **场景 C：被评"太 AI 味/没质感"** → 从工作流 B 第 3 步「去 AI 味审查」切入，再走 B 剩余步骤
- **轻量模式**：用户只要「快速出一版/单屏改一下」时，跳过方向候选与评论家，只走实现 + §9 自查 + 去 AI 味终检，并在交付时说明跳过了哪些步骤

```
读规格 → 盘点/探测 → 选方向(可选) → 落 Tokens → 实现页面 → 去 AI 味审查 → 验证 → 评论家门禁(可选) → 交付
```

## 工作流 A：创建 UI/页面骨架

1. **读规格**：读 `references/design-guide.md`（重点 §2 §3 §4 §6）
2. **确认技术栈**：问清或探测项目栈（React/Vue/Taro/uni-app/原生小程序/纯 HTML 设计稿），确定 §7 对应的变量落点与实现方式。未指明且只要"设计稿"时，用设计稿模式（单 HTML + 原生 CSS + 内联 SVG）
3. **探索方向（方向未定时执行，AI 味的第一道防线）**：
   - 按产品类型从 §2 色彩方案表初选 primary 配色（用户有品牌色则优先用户的）
   - 产出**至少 2 个结构不同的首屏方向候选**（如：A 数据仪表盘式首屏 / B 内容流式首屏 / C 任务清单式首屏），并排渲染成一张对比图，让用户挑一版再深入
   - 需要打破默认套路时，用**种子字符串**给骨架注入随机性：`openssl rand -hex 8` → 从字符串的色值片段/数字/回文段里读出构图、卡片数量、强调元素、装饰节奏等灵感（不把字符串本身展示在界面上）
   - 判定方向差异看「结构」不看「换色」：①首屏主角是什么 ②容器宽度与留白节奏 ③区块头公式 ④卡片语言 ⑤按钮形状 ⑥对齐系统——两项以上相同视为同一方向
4. **先落 Tokens**：在全局样式层建立 §2 全部变量，后续所有样式只引用变量
5. **逐屏实现**：按 §3 页面骨架 + §6 页面模板要点，用 §4 组件规格组装每个页面；一级页带 TabBar，二级页底部放主按钮；**每个互动组件必须同时实现 §4 的状态矩阵**（默认/选中/按压/禁用/空/加载/错误），不能只做静态稿
6. **图标**：按 §5 规格实现；复杂插画/吉祥物禁止矢量硬画，用 AI 生图后作图片资源插入
7. **小程序项目**：尺寸按 §8 换算 rpx；不支持的 CSS 特性优雅降级
8. **去 AI 味审查**：跑「去 AI 味终检清单」（见文末）+ §9 质量自查清单，逐项核对并修复
9. **验证与交付**：
   - 设计稿模式 → present_files 打开 HTML 预览
   - Taro 项目 → `build:h5` 本地静态服务浏览器预览（不安装微信开发者工具）
   - Web 项目 → 本地静态服务预览
   - 有样式代码时跑 `node scripts/check_tokens.mjs <src目录>` 确认无硬编码残留（`--apply` 可自动替换）
   - 交付时附：页面清单、所用配色方案、Token 落点文件路径；**如跑了评论家，附历轮分数变化**
10. **评论家门禁（可选，用户在意"要高级/不像 AI"或交付后需要评审时执行）**：
    - 用 headless 浏览器**整页截图**（含首屏以下全部内容，不要只裁首屏），截图前确认动效类（opacity/transform 入场）不会让内容在截图里消失
    - 交给**独立上下文的评论家子代理**，只看截图、按文末「评论家提示词」打分
    - 门禁：**≥9/10 才算完成**；先跑 2 轮看是否收敛，连续 2 轮分数无提升即停（最多 3 轮）。分数回落时先确认评法语境是否一致（排序法 vs 绝对分不可混比），再决定是否接受
    - **分数虚高防护**：每轮必须指出「当前最像 AI 生成的一处」；说不出具体问题视为评分失真，改用带 4-5 张专业 App 截图的对照排序法
    - 每条批评**先对照截图核实再改**（评论家会幻觉指控）；命中的批评要**升维成通用规则全页扫描**修掉同类问题，不只修被点的那一处
    - 实测：评论家找茬 2-3 轮可修掉大部分客观问题，最后 1-2 分靠人终审；评分预期要诚实汇报，差距大时说明根因（常见：全部由代码画成、缺真实素材、缺少状态）

## 工作流 B：优化/统一已有 UI

1. **读规格**：读 design-guide.md §1 §2 §7 §9
2. **盘点现状**：读取目标项目的样式文件，对照 §9 自查清单列问题清单（硬编码色值散落、圆角/字号/阴影/间距不统一、图标混杂、组件库主题未定制、**缺少状态实现**等）；可先跑 `node scripts/check_tokens.mjs <src目录> --report` 拿到硬编码清单
3. **去 AI 味审查**：对照文末「去 AI 味终检清单」+ §4 组件状态矩阵，列出「AI 味/半成品感」问题（装饰性渐变发光、emoji 当图标、清一色等距卡片、只有默认态没有按压/禁用/空态、填充文案、蓝紫配色无理由等）
4. **建立/对齐 Tokens**：按 §7 的栈对应落点注入 §2 变量；项目已有组件库（Vant/TDesign/NutUI 等）时优先覆盖其主题 CSS 变量，不重造组件
5. **逐项修复**：把硬编码值替换为变量引用（`--apply` 可批量）；统一圆角/阴影/字号层级/图标风格/间距到 §2 §4 规格；补齐状态矩阵；按需用真实素材替换代码画图
6. **保持功能不动**：只改样式层，不改业务逻辑、数据绑定、类名绑定的 JS 行为；大段改样式用「唯一起点锚 + 唯一终点锚」整段重建，不用非贪婪正则配多重闭合标签，改完 grep 验证无残留
7. **验证**：跑项目构建（Taro `build:weapp` / `build:h5`、Vite、Webpack 等）确认编译通过；能预览则预览；重跑 `check_tokens.mjs` 确认硬编码已收敛
8. **交付**：展示优化后效果 + 修改要点摘要（改了哪些文件、收敛了哪些 token、补了哪些状态）

## 硬性约束（任何场景都适用）

1. Tokens 集中定义一次、全局引用，禁止组件内散落硬编码色值/圆角/阴影（用 `scripts/check_tokens.mjs` 验证）
2. 一屏只允许 1 个主色 + 白/灰底 + 少量语义色，禁止多彩混搭、厚重投影、高饱和撞色
3. 复杂插画/照片不用 SVG 硬画；**不要用 AI 生成的"UI 图/图表图"冒充产品界面**——图表/仪表/数据面板用真 SVG/HTML 渲染，带坐标轴、单位、阈值线，数据要自洽
4. 已有组件库优先主题覆盖，不重造轮子
5. 微信小程序真机验证/上传不安装微信开发者工具，走 Taro build:h5 预览或 miniprogram-ci
6. 互动组件必须实现 §4 状态矩阵，不能只交静态默认态
7. 微元素成组纪律（去 AI 味的核心）：页面上所有小于正文字号的独立元素（编号、眉标、badge、时间戳、图注），与所属内容的间距 < 与任何无关内容的间距，且 ≤ 自身高度；典型违规是小编号悬浮在标题上方空档——修法优先级：并入所属行同行 baseline 对齐 > 缩间距成组 > 加大到可自立 > 删除

## 去 AI 味终检清单（移动端版，交付前逐项检查）

- [ ] 无装饰性渐变/发光/玻璃拟态滥用；渐变只服务于信息（数据卡、选中态、进度）
- [ ] 无 emoji 当功能图标（emoji 只可用于头像占位等图片缺位场景）
- [ ] 无清一色等距卡片墙；卡片有主次（主卡/子卡/行组分工），不是每项都一个同款卡片
- [ ] 无「解释一切」的填充文案：每段文字都有信息量，屏幕上放得越少传达越多
- [ ] 无孤立悬浮的微元素（见硬性约束 7）
- [ ] 蓝紫配色默认审查（无品牌理由则换 §2 配色表里的其他方案）
- [ ] 图表/数据是真实渲染且有意义：有轴、有单位、有阈值/基线，数据自洽（同一数字全页一致、状态徽章与数据不矛盾）
- [ ] 首屏是产品本身的界面，不是营销式大图+口号
- [ ] 有层级落差：主标题/主数据字号与正文字号拉开（≥22 对 14），不是所有元素同一权重
- [ ] 状态完整：每个互动组件有按压/禁用/选中，页面有空态/加载态/错误态
- [ ] 截图自查：整页（含滚动到首屏以下）都渲染正常，无死空白、无断行孤字、无文字被裁

## 评论家提示词（移动端版，原样复用）

```
You are a mobile app design critic. Evaluate the attached screenshot(s) only — you
have no access to the code or its history. Context: this is a mobile app / mini
program screen set with a "light iOS" design system.
1. Infer the product and the aesthetic this design is aiming for.
2. Imagine how a top design studio (think Apple HIG, Linear mobile, top Chinese
   super-app quality) would execute that aesthetic at 390×844.
3. Outline the biggest gaps: overall structure/composition, visual hierarchy,
   spacing rhythm, AND fine details.
4. Penalize anything overdone, generic, or obviously AI-generated: decorative
   gradients/glow, emoji icons, uniform card grids, filler text, missing component
   states, inconsistent radii/shadows/type scale, fabricated-looking data.
5. Give a score out of 10 for closeness to studio quality, and name the single
   element that looks most AI-generated.
Be bold and opinionated. Tight, specific feedback — no vague prose.
```

（评分客观化：有条件时给评论家 4-5 张专业 App 截图 + 当前截图一起做**对照排序**，排序位置即分数，几乎不漂移；跨轮比较必须固定评法。没有参考图时用上面的绝对分法，并在记录里注明语境。）
