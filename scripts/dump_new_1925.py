#!/usr/bin/env python3
"""Dump every question of the new WPH12 sessions (2019-jun/oct, 2025-jan/jun/oct)
in compact review form: number, type, marks, machine topic, stem + part text.
Used for hand-verification of topics/subtopics/difficulty/kinds."""
import json
import sys

SESSIONS = sys.argv[1:] or ["wph12-2019-jun", "wph12-2019-oct",
                            "wph12-2025-jan", "wph12-2025-jun", "wph12-2025-oct"]

for key in SESSIONS:
    print(f"########## {key} ##########")
    b = json.load(open(f"pipeline/bank/{key}/bank.json"))
    for q in b:
        n = q["number"]
        t = q["topic"]
        print(f"\n--- Q{n} [{q['type']}] {q['totalMarks']}m machine={t}")
        stem = q.get("stem", {}).get("lines", [])
        for l in stem[:6]:
            print(f"  S: {l[:100]}")
        if q.get("options"):
            for o in q["options"][:4]:
                print(f"     {o['letter']}: {o['text'][:80]}")
        for p in q.get("parts", []):
            lab = p["label"] or "-"
            print(f"  ({lab}) {p['marks']}m: {(p['lines'][0] if p['lines'] else '')[:95]}")
            for l in p["lines"][1:3]:
                print(f"      {l[:95]}")
            for s in p.get("subparts", []):
                print(f"    ({lab})({s['label']}) {s['marks']}m: {(s['lines'][0] if s['lines'] else '')[:90]}")
                for l in s["lines"][1:2]:
                    print(f"        {l[:90]}")
