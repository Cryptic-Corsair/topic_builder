#!/usr/bin/env python3
"""Field-level bank diff (git HEAD vs working tree) for one session — shows
every payload line added/removed per leaf, plus answerRows/figure-rect/
paraBreaks/keepLines changes. Audit tool for scoped rebuilds (D18)."""
import json
import subprocess
import sys

SESS = sys.argv[1] if len(sys.argv) > 1 else "wph12-2025-jan"

old = json.loads(subprocess.run(
    ["git", "show", f"HEAD:pipeline/bank/{SESS}/bank.json"],
    capture_output=True, text=True).stdout)
new = json.load(open(f"pipeline/bank/{SESS}/bank.json"))


def leaves(bank):
    out = {}

    def walk(q, p):
        lab = p.get("label") or "-"
        out[f"Q{q['number']}:{lab}"] = {
            "lines": [str(x) for x in (p.get("lines") or [])],
            "answerRows": p.get("answerRows"),
            "rects": [f.get("rect") for f in p.get("figures") or []],
            "paraBreaks": p.get("paraBreaks"),
            "keepLines": p.get("keepLines"),
        }
        for s in p.get("subparts") or []:
            walk(q, s)

    for q in bank:
        for p in q.get("parts") or []:
            walk(q, p)
    return out


o, n = leaves(old), leaves(new)
for k in n:
    if k not in o:
        print(f"{k}: NEW leaf")
        continue
    a, b = o[k], n[k]
    so, sn = set(a["lines"]), set(b["lines"])
    added = [x for x in b["lines"] if x not in so]
    removed = [x for x in a["lines"] if x not in sn]
    changed = {f: (a[f], b[f]) for f in
               ("answerRows", "rects", "paraBreaks", "keepLines")
               if a[f] != b[f]}
    if added or removed or changed:
        print(f"{k}:")
        for x in added:
            print("   +", x[:100])
        for x in removed:
            print("   -", x[:100])
        for f, (va, vb) in changed.items():
            print(f"   {f}: {va} -> {vb}")
