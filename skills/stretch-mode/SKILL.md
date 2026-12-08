---
name: stretch-mode
description: A set of four "unrealistically ambitious" engineering prompts (make it 100x faster, halve the codebase without breaking anything, turn every fixed bug into a property test, formally prove implicit invariants). This skill should be used when the user asks to run a stretch/moonshot prompt, do an extreme optimization / massive code reduction / property-test backfill / invariant audit on a codebase, or says keywords like "stretch goal", "moonshot", "100x faster", "delete half the codebase", "invariant audit", "extreme refactor".
---

# Stretch Mode

## Overview

Four engineering prompts that sound impossible but force extreme quality — stretch goals in their purest form. Each one converts a vague ambition ("make it better") into a measurable, aggressive target. When the user invokes this skill, pick the prompt that matches their intent, then execute it with the concrete workflow below — not by treating the target number as decoration.

Source: a viral tweet by lauren (@poteto), Nov 2026: "你的提示应该让人感觉有点不真实" ("Your prompts should feel a bit unreal").

## Prompt Selection

| User intent | Prompt |
|---|---|
| "Too slow", performance optimization, speedup | 1. Make it 100x faster |
| Messy code, slim down, simplify, remove redundancy | 2. Delete half the codebase |
| Backfill tests, regression protection, "the bug came back" | 3. Every fixed bug becomes a property test |
| "This logic is too risky to touch", unguaranteed behavior | 4. Prove the implicit invariants |

## Prompt 1: Make it 100x Faster

The number is a forcing function, not a quota. Execution:

1. **Establish a baseline first.** Benchmark the real hot path with a reproducible harness (timing, profiling). Never optimize without numbers.
2. **Profile to find the actual bottleneck.** Use profilers (cProfile, py-spy, perf, flamegraph) — intuition is usually wrong.
3. **Attack algorithmic complexity before micro-optimizations.** An O(n²) → O(n log n) or O(n) change beats any constant-factor tweak. Question the data structures, I/O patterns (N+1 queries, chatty RPCs), and whether work can be batched, cached, or done lazily.
4. **Change the shape of the problem if needed:** precompute, cache with invalidation, move work to write time, parallelize, eliminate redundant computation entirely.
5. **Re-benchmark after every change** and keep a table of results. If 100x is unreachable, report the achieved speedup with evidence and explain the remaining physical limits.
6. **Verify correctness:** behavior must be identical (or differences explicitly listed and approved).

## Prompt 2: Delete Half the Codebase Without Breaking Anything

Deletion is the highest-leverage refactor. Execution:

1. **Inventory first.** Scan the codebase and classify every file/module: actively used, dead code, duplicated logic, over-abstraction, commented-out remnants, speculative generality.
2. **Prove deadness before deleting.** Trace references (entry points, dynamic dispatch, reflection, string-based routing, external callers, config-driven paths). Grep alone is not proof — check for reflection and dynamic imports.
3. **Delete in safe batches.** Remove one category at a time (e.g., all unused exports, then duplicate helpers, then dead feature flags). Run the full test suite (and build) after each batch.
4. **Merge duplicates.** When two implementations do the same thing, keep the better one and port missing callers.
5. **Prefer simplification over deletion when needed:** collapse indirection layers, inline single-use abstractions, replace frameworks with plain code where the framework earns its keep nowhere.
6. **Measure:** report LOC before/after, test-suite status, and what was deleted per batch. If half is unrealistic, delete what is provably dead and report honestly.

## Prompt 3: Turn Every Fixed Bug Into a Property Test

Bugs are specifications of failure modes. Execution:

1. **Collect the bug list.** From git history (fix commits, "bug"/"fix" keywords), issue tracker, or the user's memory.
2. **For each bug, write two tests:**
   - A **regression test** pinning the exact failing scenario (the minimal reproduction).
   - A **property test** generalizing the failure: state the invariant the bug violated and generate many inputs with a property-testing library (Hypothesis for Python, fast-check for JS/TS, jqwik for Java, proptest for Rust).
3. **Property-first thinking.** Don't test one example; state what is *always true*: e.g. "encoding then decoding yields the original", "serialization round-trips", "sort output is ordered and is a permutation of input", "no input causes a 500".
4. **Triage which bugs deserve properties:** state handling, boundary conditions, order-dependence, concurrency, and parser/serializer bugs are property-test gold; pure UI cosmetic bugs may only need a regression test.
5. **Wire into CI** so the new tests actually run.
6. **Verify strength:** mutate the code temporarily (flip a condition) and confirm at least one new test fails — otherwise the test is decorative.

## Prompt 4: Find All Implicit Invariants, Prove Them or Find Counterexamples

Execution:

1. **Harvest invariants from everywhere:** docstrings and comments ("must be called after init"), type constraints, naming (get/put, add/remove), data relationships (foreign keys, counts, ordering), state machines, concurrency assumptions, protocol contracts.
2. **Write each invariant as a precise statement** in the form "for all valid states/inputs, X holds". Vague statements cannot be proven.
3. **Classify each:** (a) already guaranteed by types/constructors — document it; (b) enforceable cheaply — add an assertion/validate at the boundary; (c) provable — sketch a proof or verify with property tests; (d) false — you found a counterexample: construct the minimal failing input.
4. **Counterexamples become fixes or tests.** Either repair the code so the invariant truly holds, or (if the invariant was wrong) correct the documentation and add a test locking in the real behavior.
5. **Deliver an invariant ledger:** a table of invariant → where enforced/proof/counterexample → action taken. This document outlives the session.

## General Rules (All Prompts)

- **Never fake the number.** If the moonshot target is not reached, report the real result with evidence. The value is in the forcing function, not in claiming success.
- **Safety rails stay on.** Tests must pass, behavior must be preserved or the change explicitly approved.
- **Small verifiable steps.** Each batch/change is independently checkable and revertible.
- **End with evidence:** benchmarks, before/after metrics, failing tests found, invariants proven or broken.
