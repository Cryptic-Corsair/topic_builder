"""Phase 4 pre-implementation audit — quantify the three defect classes
bank-wide against the CURRENT bank.json files (no code changes yet).

  1. band pairs: two referenced figures in one container, same page,
     vertical overlap >= 60% of the shorter crop, horizontal gap <= 60pt
     -> candidates for composite-band merge (popcorn Q16 class)
  2. stray marks lines: stored lines that are a bare "(n)" token
  3. unanchored figures: position == "before" with no afterLine
     (render lumped after all text — Q11 apparatus class)
"""
import json
import os
import re
import sys

BANK = "/home/z/my-project/pipeline/bank"

def containers(rec):
    yield "stem", rec["stem"]
    for i, p in enumerate(rec["parts"]):
        yield f"part{i}", p
        for j, sp in enumerate(p.get("subparts", [])):
            yield f"part{i}sub{j}", sp

def figs_of(c):
    return c.get("figures") or []

def overlap(a, b):
    return min(a[3], b[3]) - max(a[1], b[1])

def gap_h(a, b):
    return max(a[0], b[0]) - min(a[2], b[2])

band_pairs = []
stray_marks = []
unanchored = []

for sess in sorted(os.listdir(BANK)):
    bj = os.path.join(BANK, sess, "bank.json")
    if not os.path.isfile(bj):
        continue
    for rec in json.load(open(bj)):
        qid = rec["questionId"]
        for name, c in containers(rec):
            fs = figs_of(c)
            # 1. band pairs
            for i in range(len(fs)):
                for j in range(i + 1, len(fs)):
                    a, b = fs[i]["rect"], fs[j]["rect"]
                    if fs[i].get("page") != fs[j].get("page"):
                        continue
                    ov = overlap(a, b)
                    shorter = min(a[3] - a[1], b[3] - b[1])
                    if ov < 0.6 * shorter:
                        continue
                    g = gap_h(a, b)
                    if g > 60:
                        continue
                    band_pairs.append((qid, name,
                                       os.path.basename(fs[i]["path"]),
                                       os.path.basename(fs[j]["path"]),
                                       round(g, 1)))
            # 2. stray marks lines
            for ln in c.get("lines", []):
                if re.fullmatch(r"\*?\(\d+\)", ln.strip()):
                    stray_marks.append((qid, name, ln.strip()))
            # 3. unanchored 'before' figures
            for f in fs:
                if f.get("position") == "before" and f.get("afterLine") is None:
                    unanchored.append((qid, name, os.path.basename(f["path"])))

print("=== 1. BAND PAIR CANDIDATES (v-overlap>=60%, gap<=60pt) ===")
for x in band_pairs:
    print("  %s %s: %s + %s (gap %spt)" % x)
print("  total:", len(band_pairs))

print("\n=== 2. STRAY MARKS LINES ===")
for x in stray_marks:
    print("  %s %s: %s" % x)
print("  total:", len(stray_marks))

print("\n=== 3. UNANCHORED 'before' FIGURES ===")
for x in unanchored:
    print("  %s %s: %s" % x)
print("  total:", len(unanchored))
