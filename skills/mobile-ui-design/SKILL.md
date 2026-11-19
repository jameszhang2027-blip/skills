---
name: mobile-ui-design
display_name: "Mobile UI Design（移动端 UI 设计系统）"
display_name_en: "Mobile UI Design System"
description: |
  移动端 UI 设计系统技能（框架无关）。用于创建或优化小程序/移动端 H5/App 的界面：
  提供「轻量 iOS 风」设计规格（design tokens、组件规格、页面骨架、常见页面模板）。
  支持 React/Vue/Taro/uni-app/原生小程序/纯 HTML 等任意目标栈。
  两种触发场景：① 从零创建 App/小程序 UI 设计稿或页面骨架；
  ② 已有页面/UI 需要按此设计系统美化统一。
  触发词：UI 设计稿、小程序界面、移动端页面、UI 美化、设计系统、界面风格统一。
description_zh: "移动端 UI 设计系统：Design Tokens、组件规格、页面骨架、页面模板、各栈实现映射（React/Vue/Taro/uni-app/原生小程序）。从零创建 UI 或美化统一已有 UI"
description_en: "A framework-agnostic mobile UI design system: design tokens, component specs, page skeletons and templates, with implementation mapping for React/Vue/Taro/uni-app/native mini-programs. Two workflows: create UI from scratch, or beautify/unify existing UI"
examples_zh:
- "帮我做一个智能家居 App 的首页 UI，用这套设计系统"
- "把我的记账小程序页面按轻量 iOS 风统一美化"
- "我项目里色值散落各处，帮我收敛成 Design Tokens 统一管理"
examples_en:
- "Create a smart-home app home screen UI with this design system"
- "Beautify and unify my expense-tracking mini program pages"
- "Refactor my scattered hardcoded colors into unified design tokens"
visibility: "public"
version: "1.0.0"
author: "jameszhang"
agent_created: true
---

# Mobile UI Design（移动端 UI 设计系统）

## Overview

本技能沉淀了一套经过验证的「轻量 iOS 风」移动端 UI 设计规格，**框架无关**——只定义"长什么样"，不绑定实现技术：

- **设计基准**：390×844，iPhone 尺寸；多屏时横向拼接在白底画布（作品集式展示）
- **风格**：低饱和主色 + 白/浅灰底，16px 圆角卡片，轻阴影，干净留白，扁平轻质感
- **核心机制**：所有视觉参数收敛为一套 Design Tokens（色彩/圆角/阴影/字号/间距），换肤只改 primary 系三个值
- **图标**：线性 SVG 图标规格（24×24、stroke 2、currentColor），跨框架统一

## 资源说明

- `references/design-guide.md` — **唯一规格来源**，包含：
  - §2 Design Tokens（色彩变量表 + 5 套配色方案 + 字号层级 + 间距体系）
  - §3 页面骨架、§4 组件规格速查、§5 图标规范、§6 常见页面模板要点
  - §7 实现映射（各技术栈的变量落点与组件实现方式）
  - §8 小程序 rpx 换算与降级、§9 质量自查清单
- `assets/preview.html` / `assets/preview.png` — 按本规格渲染的 4 屏示例（首页/列表/详情/我的，智能家居蓝主题），可直观对照各组件规格的实际效果；HTML 版可用于修改后再渲染
- `assets/icon.html` / `assets/icon.png` — 技能图标源文件与成品

执行任何 UI 任务前，**先读 design-guide.md**（可整读，约 4k 字；或按需 grep 章节标题）。

## 工作流决策

- **场景 A：从零创建**（"帮我做一个 XX App/小程序的 UI"）→ 工作流 A
- **场景 B：优化已有 UI**（"把这个页面/小程序按这套风格美化"）→ 工作流 B

## 工作流 A：创建 UI/页面骨架

1. **读规格**：读 `references/design-guide.md`（重点 §2 §3 §4 §6）
2. **确认技术栈**：问清或探测项目栈（React/Vue/Taro/uni-app/原生小程序/纯 HTML 设计稿），确定 §7 对应的变量落点与实现方式。未指明且只要"设计稿"时，用设计稿模式（单 HTML + 原生 CSS + 内联 SVG）
3. **选配色**：按产品类型从 §2 色彩方案表选主色（用户有品牌色则优先用户的）
4. **先落 Tokens**：在全局样式层建立 §2 全部变量，后续所有样式只引用变量
5. **逐屏实现**：按 §3 页面骨架 + §6 页面模板要点，用 §4 组件规格组装每个页面；一级页带 TabBar，二级页底部放主按钮
6. **图标**：按 §5 规格实现；复杂插画/吉祥物禁止矢量硬画，用 AI 生图后作图片资源插入
7. **小程序项目**：尺寸按 §8 换算 rpx；不支持的 CSS 特性优雅降级
8. **自查**：跑 §9 质量自查清单，逐项核对
9. **验证与交付**：
   - 设计稿模式 → present_files 打开 HTML 预览
   - Taro 项目 → `build:h5` 本地静态服务浏览器预览（不安装微信开发者工具）
   - Web 项目 → 本地静态服务预览
   - 交付时附：页面清单、所用配色方案、Token 落点文件路径

## 工作流 B：优化/统一已有 UI

1. **读规格**：读 design-guide.md §1 §2 §7 §9
2. **盘点现状**：读取目标项目的样式文件，对照 §9 自查清单列问题清单（硬编码色值散落、圆角/字号/阴影/间距不统一、图标混杂、组件库主题未定制等）
3. **建立/对齐 Tokens**：按 §7 的栈对应落点注入 §2 变量；项目已有组件库（Vant/TDesign/NutUI 等）时优先覆盖其主题 CSS 变量，不重造组件
4. **逐项修复**：把硬编码值替换为变量引用；统一圆角/阴影/字号层级/图标风格/间距到 §2 §4 规格
5. **保持功能不动**：只改样式层，不改业务逻辑、数据绑定、类名绑定的 JS 行为
6. **验证**：跑项目构建（Taro `build:weapp` / `build:h5`、Vite、Webpack 等）确认编译通过；能预览则预览
7. **交付**：展示优化后效果 + 修改要点摘要（改了哪些文件、收敛了哪些 token）

## 硬性约束（任何场景都适用）

1. Tokens 集中定义一次、全局引用，禁止组件内散落硬编码色值/圆角/阴影
2. 一屏只允许 1 个主色 + 白/灰底 + 少量语义色，禁止多彩混搭、厚重投影、高饱和撞色
3. 复杂插画/照片不用 SVG 硬画
4. 已有组件库优先主题覆盖，不重造轮子
5. 微信小程序真机验证/上传不安装微信开发者工具，走 Taro build:h5 预览或 miniprogram-ci
