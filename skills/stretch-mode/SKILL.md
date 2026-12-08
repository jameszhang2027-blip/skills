---
name: stretch-mode
description: 一组"让人感觉有点不真实"的极限工程提示词（使其速度提升 100 倍、无破坏删除一半代码库、把每个修复过的 bug 变成属性测试、形式化证明所有隐含不变量）。This skill should be used when the user asks to run a stretch/moonshot prompt, do an extreme optimization / massive code reduction / property-test backfill / invariant audit on a codebase, or says keywords like "stretch goal", "不真实提示词", "100倍提速", "删一半代码", "不变量审计", "极限重构", "moonshot", "极限模式".
---

# Stretch Mode（极限模式）

## Overview

Four engineering prompts that sound impossible but force extreme quality — stretch goals in their purest form. 四条"让人感觉有点不真实"的工程提示词：每一条都把模糊的愿望（"变得更好"）转成一个可度量、够激进的硬目标。When the user invokes this skill, pick the prompt that matches their intent, then execute it with the concrete workflow below — not by treating the target number as decoration.（目标数字是逼出极致的手段，不是装饰。）

Source: a viral tweet by lauren (@poteto), Nov 2026: "你的提示应该让人感觉有点不真实".

## Prompt Selection（提示词选择）

| User intent 用户意图 | Prompt 提示词 |
|---|---|
| "太慢了"、"性能优化"、"提速" | 1. Make it 100x faster（使其速度提升 100 倍） |
| "代码太乱"、"瘦身"、"简化"、"删除冗余" | 2. Delete half the codebase（删除一半代码库，且不破坏任何功能） |
| "补测试"、"回归保护"、"bug 又复现了" | 3. Every fixed bug becomes a property test（把每个修复过的 bug 变成属性测试） |
| "这段逻辑不敢动"、"行为没保障" | 4. Prove the implicit invariants（找出所有隐含不变量，证明它们或找出反例） |

## Prompt 1: Make it 100x Faster（使其速度提升 100 倍）

The number is a forcing function, not a quota. Execution:

1. **Establish a baseline first.** Benchmark the real hot path with a reproducible harness (timing, profiling). Never optimize without numbers.
2. **Profile to find the actual bottleneck.** Use profilers (cProfile, py-spy, perf, flamegraph) — intuition is usually wrong.
3. **Attack algorithmic complexity before micro-optimizations.** An O(n²) → O(n log n) or O(n) change beats any constant-factor tweak. Question the data structures, I/O patterns (N+1 queries, chatty RPCs), and whether work can be batched, cached, or done lazily.
4. **Change the shape of the problem if needed:** precompute, cache with invalidation, move work to write time, parallelize, eliminate redundant computation entirely.
5. **Re-benchmark after every change** and keep a table of results. If 100x is unreachable, report the achieved speedup with evidence and explain the remaining physical limits.
6. **Verify correctness:** behavior must be identical (or differences explicitly listed and approved).

## Prompt 2: Delete Half the Codebase（删除一半代码库，且不破坏任何功能）

Deletion is the highest-leverage refactor. Execution:

1. **Inventory first.** Scan the codebase and classify every file/module: actively used, dead code, duplicated logic, over-abstraction, commented-out remnants, speculative generality.
2. **Prove deadness before deleting.** Trace references (entry points, dynamic dispatch, reflection, string-based routing, external callers, config-driven paths). Grep alone is not proof — check for reflection and dynamic imports.
3. **Delete in safe batches.** Remove one category at a time (e.g., all unused exports, then duplicate helpers, then dead feature flags). Run the full test suite (and build) after each batch.
4. **Merge duplicates.** When two implementations do the same thing, keep the better one and port missing callers.
5. **Prefer simplification over deletion when needed:** collapse indirection layers, inline single-use abstractions, replace frameworks with plain code where the framework earns its keep nowhere.
6. **Measure:** report LOC before/after, test-suite status, and what was deleted per batch. If half is unrealistic, delete what is provably dead and report honestly.

## Prompt 3: Turn Every Fixed Bug Into a Property Test（把每个修复过的 bug 变成属性测试）

Bugs are specifications of failure modes. Execution:

1. **Collect the bug list.** From git history (fix commits, "bug"/"fix" keywords), issue tracker, or the user's memory.
2. **For each bug, write two tests:**
   - A **regression test** pinning the exact failing scenario (the minimal reproduction).
   - A **property test** generalizing the failure: state the invariant the bug violated and generate many inputs with a property-testing library (Hypothesis for Python, fast-check for JS/TS, jqwik for Java, proptest for Rust).
3. **Property-first thinking.** Don't test one example; state what is *always true*: e.g. "encoding then decoding yields the original", "serialization round-trips", "sort output is ordered and is a permutation of input", "no input causes a 500".
4. **Triage which bugs deserve properties:** state handling, boundary conditions, order-dependence, concurrency, and parser/serializer bugs are property-test gold; pure UI cosmetic bugs may only need a regression test.
5. **Wire into CI** so the new tests actually run.
6. **Verify strength:** mutate the code temporarily (flip a condition) and confirm at least one new test fails — otherwise the test is decorative.

## Prompt 4: Find All Implicit Invariants, Prove Them or Find Counterexamples（找出所有隐含不变量，形式化地证明它们或找出反例）

Execution:

1. **Harvest invariants from everywhere:** docstrings and comments ("must be called after init"), type constraints, naming (get/put, add/remove), data relationships (foreign keys, counts, ordering), state machines, concurrency assumptions, protocol contracts.
2. **Write each invariant as a precise statement** in the form "for all valid states/inputs, X holds". Vague statements cannot be proven.
3. **Classify each:** (a) already guaranteed by types/constructors — document it; (b) enforceable cheaply — add an assertion/validate at the boundary; (c) provable — sketch a proof or verify with property tests; (d) false — you found a counterexample: construct the minimal failing input.
4. **Counterexamples become fixes or tests.** Either repair the code so the invariant truly holds, or (if the invariant was wrong) correct the documentation and add a test locking in the real behavior.
5. **Deliver an invariant ledger:** a table of invariant → where enforced/proof/counterexample → action taken. This document outlives the session.

## General Rules（通用规则）

- **Never fake the number.** If the moonshot target is not reached, report the real result with evidence. The value is in the forcing function, not in claiming success.
- **Safety rails stay on.** Tests must pass, behavior must be preserved or the change explicitly approved.
- **Small verifiable steps.** Each batch/change is independently checkable and revertible.
- **End with evidence:** benchmarks, before/after metrics, failing tests found, invariants proven or broken.
