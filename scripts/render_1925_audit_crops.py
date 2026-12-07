"""Render source crops for every verbatim-audit miss, for visual verification.

Locates each missed bank line in the source PDF using the ENGINE's decoded
spans (pipeline/engine/spans.py — handles the 2019 shifted-font / italic-math
glyph classes), crops that region at high zoom, and writes one PNG per miss
plus an index file. Visual judgment happens on the rendered crops.
"""
import json, re, sys
sys.path.insert(0, "/home/z/my-project")
from pipeline.engine.spans import page_spans  # engine span extraction (decoded)
import fitz

SESSIONS = sys.argv[1:] or [
    "wph12-2019-jun", "wph12-2019-oct",
    "wph12-2025-jan", "wph12-2025-jun", "wph12-2025-oct",
]
SRC = "/home/z/my-project/pipeline/sources/IAL/physics/U2"
OUT = "/tmp/render/audit_crops"


def norm(s: str) -> str:
    s = s.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-")
    s = s.replace("\u00d7", "x").replace("\u2026", "...")
    s = re.sub(r"\^\{([^}]*)\}", r"\1", s)
    s = re.sub(r"_\{([^}]*)\}", r"\1", s)
    s = re.sub(r"\s+", "", s).lower()
    return s


import os
os.makedirs(OUT, exist_ok=True)
index = []
n_missing = 0
for s in SESSIONS:
    bank = json.load(open(f"pipeline/bank/{s}/bank.json"))
    qp_path = f"{SRC}/{s.replace('wph12-', '')}/qp.pdf"
    doc = fitz.open(qp_path)
    spans_by_page = [page_spans(p, i + 1) for i, p in enumerate(doc)]

    def find_line(line):
        """return (page_no, bbox) of the best span run matching the line"""
        n = norm(line)
        for pno, spans in enumerate(spans_by_page, start=1):
            # build normalized concatenation with span index mapping
            joined = ""
            locs = []
            for i, sp in enumerate(spans):
                t = norm(sp.text)
                joined += t
                locs.append((len(joined), pno, sp))
            frag = n[:40]
            j = joined.find(frag)
            if j < 0 and len(n) > 25:
                j = joined.find(n[:25])
            if j >= 0:
                # find spans overlapping the match range
                start, end = j, j + len(frag)
                hit = [sp for pos, _, sp in locs if pos > start and pos - len(norm(sp.text)) < end]
                if hit:
                    x0 = min(sp.x0 for sp in hit)
                    y0 = min(sp.y0 for sp in hit)
                    x1 = max(sp.x1 for sp in hit)
                    y1 = max(sp.y1 for sp in hit)
                    return (pno, fitz.Rect(x0 - 6, y0 - 4, x1 + 200, y1 + 4))
        return None

    items = []
    for q in bank:
        items += [(f"Q{q['number']} stem", l) for l in q["stem"]["lines"]]
        for p in q["parts"]:
            items += [(f"Q{q['number']} part {p.get('label','?')}", l) for l in p.get("lines", [])]
            for sp_ in p.get("subparts", []):
                items += [(f"Q{q['number']} {p.get('label','?')}{sp_.get('label','?')}", l) for l in sp_.get("lines", [])]
        for opt in (q.get("options") or []):
            items.append((f"Q{q['number']} opt {opt.get('letter','?')}", opt.get("text", "")))

    for where, line in items:
        n = norm(line)
        if len(n) < 12:
            continue
        qp_txt = " ".join("".join(sp.text for sp in spans) for spans in spans_by_page)
        if norm(qp_txt).find(n) >= 0 or norm(qp_txt).find(n[:60]) >= 0:
            continue  # fine at engine level
        hit = find_line(line)
        tag = f"{s}_{where.replace(' ', '_').replace('.','p')}"
        if hit:
            pno, rect = hit
            page = doc[pno - 1]
            pix = page.get_pixmap(matrix=fitz.Matrix(2.6, 2.6), clip=rect)
            path = f"{OUT}/{tag}.png"
            pix.save(path)
            index.append(f"{s} | {where} | src p{pno} | {line[:80]} | {path}")
        else:
            n_missing += 1
            index.append(f"{s} | {where} | LOCATE-FAILED | {line[:80]} | -")
    doc.close()

with open(f"{OUT}/index.txt", "w") as f:
    f.write("\n".join(index) + "\n")
print(f"{len(index)} miss(es); {n_missing} could not be located")
print("crops in", OUT)
