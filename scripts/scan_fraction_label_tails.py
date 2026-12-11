#!/usr/bin/env python3
"""How many written leaves across the whole bank end in the pattern
[bare 'X =' line, lone 'y_{Z}' subscript fragment]?  The 2023-jun Q11
stacked-fraction answer-label signature. If the answer is exactly one leaf,
a tail-merge rule keyed to that shape is surgically safe."""
import glob
import json
import re

LAB = re.compile(r"^([A-Za-z0-9 ()\u03b1-\u03c9\u0391-\u03a9/]{1,40}?)\s*=\s*$")
SUB = re.compile(r"^[A-Za-z]_\{[A-Za-z0-9]\}$")

for path in sorted(glob.glob("pipeline/bank/*/bank.json")):
    bank = json.load(open(path))
    for q in bank:
        if q.get("type") != "written":
            continue

        def walk(p):
            yield p
            for s in p.get("subparts") or []:
                yield from walk(s)

        for part in q.get("parts") or []:
            for leaf in walk(part):
                lines = [(l.get("text") if isinstance(l, dict) else str(l)).strip()
                         for l in leaf.get("lines") or []]
                if len(lines) >= 2 and LAB.match(lines[-2]) and SUB.match(lines[-1]):
                    print(path.split("/")[-2], "Q" + str(q.get("number")),
                          "leaf", repr(leaf.get("label")),
                          "tail:", lines[-2:], "paraBreaks:", leaf.get("paraBreaks"),
                          "keepLines:", leaf.get("keepLines"),
                          "centeredLines:", leaf.get("centeredLines"))
