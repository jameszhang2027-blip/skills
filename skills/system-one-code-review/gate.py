#!/usr/bin/env python3
"""
Blocker gate for the system-one-code-review skill.

Why this file exists, and why there is no weighted score:
the merge decision is a logical OR -- "is there ANY blocker?" -- not a sum.
An earlier version of this skill summed 12 weighted criteria, which produced
a severity inversion: one confirmed SQL injection scored 3.05 (not blocking)
while a sloppy-but-harmless change scored 12.00 (blocking). Eight "kind of
bad" things were outweighing one "fatal" thing, because sum is the wrong
aggregation function for this decision.

So: no weights, no total, no thresholds to calibrate. Just a hit test.

Usage:
    python3 gate.py blockers.json [--high N] [--medium N] [--low N]

blockers.json is a flat JSON object:
    {"secret_literal": 0.01, "authz_weakened": "unchanged", "injection_sink": 0.95}

Any blocker you answered "unknown" is simply omitted. Omitted blockers are
reported, and they force NEEDS_HUMAN -- "I don't know" is not "this is fine".

The --high/--medium/--low flags are the counts of prose findings you wrote by
hand. They only matter when the gate passes.
"""

import argparse
import json
import sys

# --------------------------------------------------------------------------
# The blocker list. Small on purpose.
#
# A blocker must satisfy two tests:
#   1. it alone justifies refusing the merge (not "should be improved")
#   2. you can state it without hedging
# If you find yourself adding a weight instead of a yes/no, it is not a
# blocker -- it belongs in the prose findings.
# --------------------------------------------------------------------------
NOUL_BLOCKERS = {
    # id: (threshold, description)
    "secret_literal": (0.5, "hardcoded credential the scanner would not flag"),
    "injection_sink": (0.5, "external input reaches SQL/shell/path/deserialize/template"),
    "irreversible_migration": (0.6, "data or schema change with no rollback path"),
    "test_removed": (0.5, "existing test deleted, skipped, or neutered"),
}

CHOICE_BLOCKERS = {
    # id: (levels, levels that block, description)
    "authz_weakened": (
        ["removed", "weakened", "unchanged", "tightened"],
        {"removed", "weakened"},
        "authorization check removed or weakened",
    ),
}


def load(path):
    with open(path) as fh:
        return json.load(fh)


def evaluate(answers):
    hits, misses, unknown = [], [], []

    for name, (threshold, why) in NOUL_BLOCKERS.items():
        if name not in answers:
            unknown.append((name, "noul", "?"))
            continue
        value = float(answers[name])
        if not 0.0 <= value <= 1.0:
            raise ValueError(f"{name}: must be 0.0-1.0, got {answers[name]}")
        row = (name, str(value), f"> {threshold}", why)
        (hits if value > threshold else misses).append(row)

    for name, (levels, blocking, why) in CHOICE_BLOCKERS.items():
        if name not in answers:
            unknown.append((name, "choice", "?"))
            continue
        value = answers[name]
        if value not in levels:
            raise ValueError(f"{name}: {value!r} not in {levels}")
        row = (name, value, "/".join(blocking), why)
        (hits if value in blocking else misses).append(row)

    stray = [k for k in answers
             if k not in NOUL_BLOCKERS and k not in CHOICE_BLOCKERS]
    return hits, misses, unknown, stray


def main():
    ap = argparse.ArgumentParser(add_help=True)
    ap.add_argument("answers", help="path to blockers.json")
    ap.add_argument("--high", type=int, default=0, help="count of high findings")
    ap.add_argument("--medium", type=int, default=0, help="count of medium findings")
    ap.add_argument("--low", type=int, default=0, help="count of low findings")
    args = ap.parse_args()

    answers = load(args.answers)
    hits, misses, unknown, stray = evaluate(answers)

    if stray:
        print(f"WARNING: ignored unknown keys: {', '.join(stray)}\n")

    if hits:
        gate = "BLOCK"
    elif unknown:
        gate = "NEEDS_HUMAN"
    else:
        gate = "PASS"

    print(f"GATE: {gate}")
    print()
    print(f"{'blocker':<24}{'answer':<14}{'rule':<18}{'hit':<5}what")
    print("-" * 78)
    for name, answer, rule, why in hits:
        print(f"{name:<24}{answer:<14}{rule:<18}{'YES':<5}{why}")
    for name, answer, rule, why in misses:
        print(f"{name:<24}{answer:<14}{rule:<18}{'-':<5}{why}")
    for name, kind, answer in unknown:
        print(f"{name:<24}{answer:<14}{'-':<18}{'?':<5}not determinable from the diff")
    print()

    if gate == "BLOCK":
        verdict = "BLOCK"
        reason = "blocker hit -- merge decision does not depend on the other findings"
    elif gate == "NEEDS_HUMAN":
        verdict = "NEEDS_HUMAN"
        reason = f"could not rule out: {', '.join(n for n, _, _ in unknown)}"
    elif args.high:
        verdict = "REQUEST_CHANGES"
        reason = f"{args.high} high-severity finding(s), no blocker"
    elif args.medium or args.low:
        verdict = "COMMENT"
        reason = "only non-blocking findings"
    else:
        verdict = "APPROVE"
        reason = "no blocker, no findings"

    print(f"VERDICT: {verdict}")
    print(f"WHY:     {reason}")
    print(f"UNKNOWN: {', '.join(n for n, _, _ in unknown) if unknown else 'none'}")

    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, KeyError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
