---
name: kb-cleanup
description: "修复不合规文件，补全 frontmatter、修正标签、重命名文件"
argument-hint: "[文件路径或目录]"
---

# Cleanup Skill

修复 `sources/` 和 `output/` 中不合规的文件。

## 执行前提（重要）

- **必须在 kbase 项目根目录执行**（读写 `sources/`、`output/`、`tags.yml`）。执行前先 `cd <kbase-项目根>`。
- 本 skill 无自带脚本；Step 2 用的 `node scripts/validate.mjs` 是 **kbase 仓库根**的 `scripts/validate.mjs`（kbase 项目内路径，非 skill 目录）。若 kbase 根没有该文件，说明目标 kbase 版本不含校验器，改为按下方规则人工检查修复。

## 输入

- 文件路径 — 修复指定文件
- 目录路径 — 扫描并修复目录下所有不合规文件
- 无参数 — 扫描整个 `sources/` 和 `output/` 目录

## 工作流程

### Step 1: 创建标记文件

在仓库根目录创建 `.cleanup-in-progress` 临时标记文件，防止 PostToolUse hook 循环触发。

### Step 2: 扫描文件

运行 `node scripts/validate.mjs --structure-only` 检查所有文件，收集不合规文件列表。

### Step 3: 逐个修复

对每个不合规文件：

**缺少 frontmatter：**
1. 读取文件内容
2. 推断 title（从第一个标题或文件名）
3. 推断 topic（从目录路径）
4. 推断 type（从目录：sources/ → article/note，output/ → output）
5. 设置 status 为 `raw`
6. 从 tags.yml 选取相关标签
7. 补全 frontmatter

**标签不在 tags.yml 中：**
1. 读取文件内容
2. 从 tags.yml 中选取最相关的标签
3. 替换无效标签

**文件名不规范：**
1. 扫描目录确定下一个可用序号
2. 从标题生成 slug
3. 重命名文件
4. 如果是源文件，扫描 `output/` 更新所有 `sources` 引用

**主题分类错误（文件需要移动到其他目录）：**
1. 确定正确的目标目录：`sources/<new-topic>/`
2. 移动文件到目标目录
3. 更新文件 frontmatter 中的 `topic` 字段
4. **扫描 `output/` 目录**，更新所有 `sources` 字段中引用该文件的路径
5. 扫描其他 `sources/` 文件，更新任何交叉引用

### Step 4: 删除标记文件

修复完成后，删除 `.cleanup-in-progress` 标记文件。

## 错误处理

- 如果修复失败 → 跳过该文件，继续处理下一个
- 如果标记文件存在超过 5 分钟 → 忽略（防止崩溃后残留）

## 输出

- 修复后的文件列表
- 每个文件的修复内容摘要
