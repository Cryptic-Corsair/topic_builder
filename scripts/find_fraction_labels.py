#!/usr/bin/env python3
"""One-off: any 2024/25 leaf whose LAST line is a bare subscript fraction
piece (e.g. 'v_{E}')?  Those are stacked-fraction answer labels, the 2023-jun
Q11 pattern — how did the D15 engine model them there?"""
import json
import re

PAT = re.compile(r"^[A-Za-z]_\{[A-Za-z0-9]\}$")
for sess in ["wph11-2024-jan", "wph11-2024-jun", "wph11-2024-oct",
             "wph11-2025-jan", "wph11-2025-jun",
             "wph11-2019-jan", "wph11-2020-jan"]:
    bank = json.load(open(f"pipeline/bank/{sess}/bank.json"))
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
                for i, ln in enumerate(lines):
                    if PAT.match(ln):
                        print(sess, "Q" + str(q.get("number")), leaf.get("label"),
                              f"line {i}/{len(lines)} ->", lines[max(0, i - 2):i + 2])
