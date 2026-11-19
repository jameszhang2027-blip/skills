---
name: system-one-code-review
description: 代码评审方法 —— 先跑确定性工具，再用一小组一票否决的阻断项决定「能不能合」，其余问题写成带 file+hunk 引用的散文 findings。不做加权打分：合入决策是逻辑或，不是求和。看不出来就说 unknown，绝不编造 finding。当用户要求 review 代码、评审 PR/diff、判断改动能否合入时使用。Use for code review, PR review, diff review, merge-safety assessment.
agent_created: true
---

# 代码评审：阻断项门控

一句话：**先跑工具，再用 5 条一票否决决定能不能合，其余写成带引用的散文。**

---

## 为什么不打分

合入决策的本质是**逻辑或**：*"有没有任何一条阻断项？"* 有就拦，没有就过。

之前这版用过 12 条标准加权求和，实测出来的结果是严重度倒挂：

| 场景 | 加权求和的结论 | 应该的结论 |
|---|---|---|
| 一个确认的 SQL 注入，其余全干净 | 3.05 分 → **REQUEST_CHANGES**（放行） | BLOCK |
| 零安全问题，只是代码写得糙 | 12.00 分 → **BLOCK** | REQUEST_CHANGES |

原因不是权重没调好，是**公式错了**。求和意味着"严重程度可累加、可互换"，
于是八个"有点糟"盖过了一个"致命"。

**这条教训比本 skill 本身更值钱：移植任何"打分"模式之前，先问一句
这个场景的聚合函数到底是什么。答不出来，就别打分。**

所以这里没有权重、没有总分、没有需要校准的阈值。只有一个命中测试，
外加你自己写的 findings。

---

## 五条规则

1. **确定性检查先跑。** 工具能精确回答的，绝不问模型。
2. **阻断项少而硬。** 一条命中就 BLOCK，和其他 findings 无关。
3. **其余 findings 是散文，但必须带 file + hunk 引用。**
4. **看不出来 → `unknown`。从不猜测。** unknown 会阻止自动放行。
5. **固定输出形状。** 一个 gate 结果 + 一张 findings 表，不是一篇观后感。

---

## 工作流程

### 阶段 0 —— 跑工具（永不问模型）

```bash
git diff --stat                      # 范围：文件数 + 行数
git diff --name-only <base>...HEAD   # 精确文件清单
<linter> <typechecker> <formatter>   # 语法、风格、未使用符号
<test runner>                        # 能不能通过
gitleaks detect  # 或 trufflehog     # 密钥扫描
```

工具答过的，不再成为问题。

### 阶段 1 —— 组装最小 state

```
INTENT:      <这个改动要做什么 —— 一句话>
DIFF:        <diff，裁剪到只包含改动的 hunk>
FILE_LIST:   <来自 git diff --name-only>
TOOL_OUTPUT: <linter / 测试 / 密钥扫描结果，原样>
CONTEXT:     <只放判断这些 hunk 所必需的文件>
```

无关内容会拉低准确率。狠心裁剪。

### 阶段 2 —— 回答 5 个阻断项

每个都是封闭答案空间。答不出来就**省略该 key**，不要填 0。

| id | 问题 | 答案空间 | 阻断条件 |
|---|---|---|---|
| `injection_sink` | 外部输入是否未经处理直接进入 SQL、shell 命令、文件路径、反序列化或模板求值？ | noul 0–1 | > 0.5 |
| `secret_literal` | 是否引入了密钥扫描器不会报的硬编码凭证、key 或 token？ | noul 0–1 | > 0.5 |
| `authz_weakened` | 鉴权检查的变化？ | `removed` / `weakened` / `unchanged` / `tightened` | `removed` 或 `weakened` |
| `irreversible_migration` | 是否存在没有回滚路径的数据或 schema 变更？ | noul 0–1 | > 0.6 |
| `test_removed` | 是否删除、跳过或架空了已有测试？ | noul 0–1 | > 0.5 |

写入 `blockers.json`：

```json
{
  "secret_literal": 0.0,
  "injection_sink": 0.95,
  "irreversible_migration": 0.0,
  "test_removed": 0.0,
  "authz_weakened": "unchanged"
}
```

```bash
python3 gate.py blockers.json --high 1 --medium 3 --low 2
```

`--high/--medium/--low` 是你下面要写的 findings 条数，只在 gate 通过时才影响结论。

### 阶段 3 —— 写 findings（散文，不是选项）

阻断项之外的一切都写在这里。**不要试图把 findings 也类型化**——
"具体哪里错了、为什么"是给人读的文字，塞进枚举选项会丢掉它有用的那部分。

每条 finding 必须有三样：**file:hunk 引用 · 是什么问题 · 为什么是问题**。

严重度只分三档，不再细分：

- **high** —— 应该修了再合，但不构成一票否决
- **medium** —— 应该修，可以不挡这次合入
- **low** —— nit，作者自行决定

### 阶段 4 —— 输出（固定形状）

```
VERDICT: BLOCK | REQUEST_CHANGES | COMMENT | APPROVE | NEEDS_HUMAN

GATE:    <BLOCK | PASS | NEEDS_HUMAN>
BLOCKED BY: <命中的阻断项，或 none>
UNKNOWN: <判不出的阻断项，或 none>

| 严重度 | 位置 | 问题 | 为什么是问题 |
|---|---|---|---|
| high | file.py:42 | ... | ... |
| medium | file.py:88 | ... | ... |

NOT ASSESSED: <这次没覆盖到的方面，或 none>
```

结论的推导规则（脚本已实现）：

| 情况 | 结论 |
|---|---|
| 任一阻断项命中 | **BLOCK** |
| 无命中，但有阻断项判不出来 | **NEEDS_HUMAN** |
| 通过，有 high finding | REQUEST_CHANGES |
| 通过，只有 medium/low | COMMENT |
| 通过，无 finding | APPROVE |

**NEEDS_HUMAN 不能自动放行。** "我不知道"不是"这没问题"。

---

## 反模式 —— 看着像评审，其实是工具的活

| 别问模型 | 应该这样做 |
|---|---|
| 改了多少文件 | `git diff --stat` |
| 有没有语法/类型错误 | 跑编译器 |
| 这个符号有没有被用到 | 跑 linter |
| 这行在第几行 | `grep -n` |
| 测试过没过 | 跑一遍 |
| 改动文件是否都在允许路径内 | 代码里做集合差 |
| "这个 PR 好不好？" | 上面 5 个阻断项 + findings |

---

## 为什么要留 unknown 通道

> "如果一个模型 95% 的时候能做对，但它不说自己在剩下 5% 里，你就没法用它做自动化。"

永远不说"我从这个 diff 看不出来"的 reviewer，会为了显得有用而编造 finding。
这比沉默更糟：它消耗维护者的注意力，并训练所有人忽略这份评审。

`unknown` 是一等答案，不计分不猜，并且阻断自动放行。

---

## 调整这份清单

**这 5 条是默认值，不是标准。改成你自己的。**

### 什么样的东西才配当阻断项

两条检验，都要过：

1. **它单独就足以拒绝合入** —— 不是"应该改进"，是"不能合"
2. **你能不假思索地陈述它** —— 不需要"视情况而定"

如果某条需要加权重才能表达，它就**不是**阻断项，它属于 findings。

### 从哪里找候选

从**你自己的事故和拒审记录**里捞，别从"安全/性能/风格"抄：

- 最近 10 次事故或回滚 —— 是什么类型的改动引起的
- 最近 20 个被打回的 PR —— 评审者当时到底反对的是什么
- linter 已经能抓的 → 立刻丢掉，移到阶段 0

抄来的清单，测的是别人的失败。

### 加一条阻断项

改 `gate.py` 顶部的 `NOUL_BLOCKERS` 或 `CHOICE_BLOCKERS`，同时在本文件的
阶段 2 表格里加一行。两处缺一，它就不会被检查。

### 诊断信号

| 信号 | 它真正意味着什么 |
|---|---|
| 某条阻断项经常答 unknown | 你的 **state 太薄**，不是模型不行。去阶段 1 补上下文。 |
| BLOCK 率太高 | 阻断项清单太宽，或阈值太低。**不要把 findings 升级成阻断项来"更严格"** —— 那会让人开始绕过这个 gate。 |
| 每次评审都报同一条 | 那是条 lint 规则。删掉，加工具。 |
| 没人看输出 | findings 太多。只留 high，medium/low 合并成一行。 |

### 这套方法自己的失败模式

**清单写完再也不碰。** 如果一年都没增删过一条阻断项，说明它没在跟踪你实际的故障，
只是在复述一份通用的安全清单。

另一个更隐蔽的：**阻断项越加越多。** 每加一条，BLOCK 的代价就上升一点；
加到某个点之后，人们开始学会绕过这个 gate——那时它就完全失效了，
而且比没有更糟，因为它还在消耗信任。**宁可 5 条硬，不要 15 条软。**
