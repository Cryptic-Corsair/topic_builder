#!/usr/bin/env python3
"""Scan pure-dotted answer rows across all WPH11 source QPs: x-extent + per-page counts."""
import glob, collections, re
import fitz

DOTS_RE = re.compile(r"\.{6,}")

for qp in sorted(glob.glob("pipeline/sources/IAL/physics/U1/*/qp.pdf")):
    sess = qp.split("/")[-2]
    if sess.startswith("2018"):
        continue  # old-spec WPH01 sessions
    doc = fitz.open(qp)
    widths = collections.Counter()
    for pno in range(len(doc)):
        words = doc[pno].get_text("words")
        lines = collections.defaultdict(list)
        for w in words:
            lines[(w[5], w[6])].append(w)
        for key, ws in lines.items():
            text = "".join(w[4] for w in ws)
            if DOTS_RE.search(text):
                rest = DOTS_RE.sub("", text).strip(" |").strip()
                if rest and re.search(r"[A-Za-z0-9]", rest):
                    continue  # label row
                x0 = min(w[0] for w in ws)
                x1 = max(w[2] for w in ws)
                widths[(round(x0), round(x1))] += 1
    total = sum(widths.values())
    shapes = collections.Counter()
    for (x0, x1), n in widths.items():
        shapes[f"x0={x0},w={x1-x0}"] += n
    top = ", ".join(f"{k}:{v}" for k, v in shapes.most_common(4))
    print(f"{sess}: {total} dotted rows | {top}")
    odd = [(k, v) for k, v in shapes.items() if not (k.startswith('x0=42') or k.startswith('x0=43') or k.startswith('x0=52'))]
    if odd:
        print(f"   non-standard: {odd}")
