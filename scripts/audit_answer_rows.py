#!/usr/bin/env python3
"""D15 audit: measured answerRows vs marks across all WPH11 written leaf parts."""
import json, glob, collections, re, os

dist = collections.defaultdict(collections.Counter)
zero_parts, outl = [], []
n_parts = 0
for f in sorted(glob.glob("pipeline/bank/wph11-*/bank.json")):
    sess = os.path.basename(os.path.dirname(f))
    for it in json.load(open(f)):
        if it.get("type") != "written":
            continue
        def scan(p, qid, path):
            global n_parts
            if p.get("subparts"):
                for s in p["subparts"]:
                    scan(s, qid, path + f"({p['label']})")
                return
            n_parts += 1
            m, r = p.get("marks"), p.get("answerRows")
            labels = sum(1 for ln in p.get("lines", [])
                         if re.match(r"^[A-Za-z(].*= ?\s*$", ln.strip()) or
                        re.match(r"^[A-Za-z(].*= ?[A-Za-z0-9°/%. ]{0,6}$", ln.strip()))
            dist[m][r] += 1
            tag = f"{sess} {qid} {path} ({m}) -> {r} rows + {labels} label(s)"
            if r == 0:
                zero_parts.append(tag)
            if m and r and abs(r - 2 * m) > 2:
                outl.append(tag)
        for i, p in enumerate(it.get("parts", [])):
            scan(p, f"Q{it['number']}", f"p{i}")

print(f"leaf parts: {n_parts}")
for m in sorted(dist, key=lambda x: (x is None, x)):
    print(f"  ({m}): rows->count {dict(sorted(dist[m].items()))}")
print(f"\nZERO-row parts ({len(zero_parts)}):")
for t in zero_parts:
    print("  ", t)
print(f"\n|rows - 2*marks| > 2 outliers ({len(outl)}):")
for t in outl:
    print("  ", t)
