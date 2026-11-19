# 同一个 diff，两种做法

## 要 review 的代码

```python
+def get_user_orders(user_id, status=None, limit=50):
+    conn = db.connect()
+    sql = f"SELECT * FROM orders WHERE user_id = {user_id}"
+    if status:
+        sql += f" AND status = '{status}'"
+    sql += f" LIMIT {limit}"
+    rows = conn.execute(sql).fetchall()
+    return [dict(r) for r in rows]
```

---

## 做法 A：普通提示词

**你写的提示词**

> 帮我 review 这段代码

**你会拿到的（大致）**

> 这段代码整体思路清晰，但有几个可以改进的地方：
> 1. 建议使用参数化查询来避免 SQL 注入风险，目前使用 f-string 拼接存在安全隐患。
> 2. 数据库连接没有关闭，建议使用 context manager 或 try/finally。
> 3. 建议对 limit 参数做校验，避免传入异常值。
> 4. 缺少单元测试，建议补充。
> 5. 整体可读性不错，命名也比较清晰。

**问题在哪**

- 你不知道该不该拦这个 PR —— 输出里没有"拦/不拦"的结论。
- 五条建议看起来一样重要，实际上第 1 条是阻断级，第 5 条是废话。
- 下次同样的代码，可能换个顺序、换个措辞，或者漏掉一条。
- 那句"整体可读性不错"是纯粹的噪音，它不参与任何决策。

---

## 做法 B：阻断项门控

### 第 1 步：先跑工具（这些**不许**问模型）

```bash
git diff --stat      # → 1 file changed, 7 insertions(+)   ← 不是"大约几个文件"
ruff check .         # → 无 unused import                    ← 不问模型
pytest               # → 无新增测试                           ← 不问模型
gitleaks detect      # → 无密钥                               ← 不问模型
```

### 第 2 步：只回答 5 个阻断项

不是填 12 格，是只问"能不能合"真正依赖的那几条：

| 问题 | 答案 |
|---|---|
| 外部输入直接进入 SQL/shell/路径/反序列化/模板？ | **0.98** |
| 引入硬编码凭证？ | 0.01 |
| 鉴权检查的变化？ | unchanged |
| 无回滚路径的数据/schema 变更？ | 0.02 |
| 删除或架空已有测试？ | 0 |

### 第 3 步：跑门控

```bash
python3 ../gate.py blockers.json --high 1 --medium 1
```

**真实输出**

```
GATE: BLOCK

blocker                 answer        rule              hit  what
------------------------------------------------------------------------------
injection_sink          0.98          > 0.5             YES  external input reaches SQL/shell/path/deserialize/template
secret_literal          0.01          > 0.5             -    hardcoded credential the scanner would not flag
irreversible_migration  0.02          > 0.6             -    data or schema change with no rollback path
test_removed            0.0           > 0.5             -    existing test deleted, skipped, or neutered
authz_weakened          unchanged     removed/weakened  -    authorization check removed or weakened

VERDICT: BLOCK
WHY:     blocker hit -- merge decision does not depend on the other findings
UNKNOWN: none
```

### 第 4 步：写 findings（散文，带引用）

阻断项只回答"能不能合"。**具体哪里错、为什么，仍然要写成人能读的话**：

| 严重度 | 位置 | 问题 | 为什么是问题 |
|---|---|---|---|
| high | `orders.py:3` | `user_id`、`status`、`limit` 直接 f-string 拼进 SQL | 三个参数都来自 HTTP 请求，可注入；`status` 两侧还有引号，闭合即可逃逸 |
| medium | `orders.py:2` | `conn` 未关闭，无 context manager | 长生命周期进程下连接泄漏 |

---

## 差别到底是什么

| | 做法 A | 做法 B |
|---|---|---|
| 结论 | 没有 | `BLOCK`，且是因为命中了 `injection_sink` |
| 严重程度 | 五条看起来一样重要 | 一条阻断 + high/medium 两档 |
| 一致性 | 下次可能换个说法 | 同样代码 → 同样命中 |
| 可自动拦 | 不能 | 能，规则写在 `gate.py` |
| 噪音 | "整体可读性不错" | 没有，输出里没有一句不参与决策 |

**一句话**：做法 A 给你一段话，让你自己去判断要不要拦；做法 B 给你一个
**是否命中阻断项**的判断，剩下的仍然写成话。

---

## 这个 skill 之前踩过的坑

第一版是 **12 条标准加权求和**。实测发现它会严重度倒挂：

- 一个确认的 SQL 注入，其余全干净 → **3.05 分 → 不阻断**（放行了）
- 零安全问题、只是代码写得糙 → **12.00 分 → BLOCK**

根因：合入决策是**逻辑或**（"有没有任一阻断项"），求和却让八个"有点糟"
盖过一个"致命"。改成本版的命中测试后，上面两组都能判对。

**教训：先确定这个决策的聚合函数是什么，再决定要不要打分。**
