#!/usr/bin/env python3
"""Detailed position measurement of specific real-paper questions:
1. 2024-jun Q5 (spring/stiffness): stem paragraph xs, question line, figure, options
2. The 'see-saw / which row of the table' MCQ: how the options table is drawn
3. Option checkbox vs baseline geometry
"""
import pymupdf, re

def dump_lines(page, label, y0=0, y1=900):
    d = page.get_text("dict")
    rows = []
    for b in d["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                bb = s["bbox"]
                if bb[1] >= y0 and bb[3] <= y1 and s["text"].strip():
                    rows.append((round(bb[1], 1), round(bb[0], 1), round(bb[2], 1),
                                 round(s["origin"][1], 1), round(s["size"], 1), s["font"][:18], s["text"][:60]))
    rows.sort()
    print(f"--- {label} ---")
    for y, x0, x1, oy, sz, f, t in rows:
        print(f"  y={y:6.1f} x={x0:6.1f}→{x1:6.1f} base={oy:6.1f} {sz:4.1f} {f:18s} | {t!r}")

doc = pymupdf.open("/home/z/my-project/pipeline/sources/qp-2024-jun.pdf")
print("#### REAL 2024-jun page 4 (Q5 spring) ####")
dump_lines(doc[3], "real 2024-jun p4")

# find the see-saw question in all sources
print()
for name in ["qp-2024-jan", "qp-2024-jun", "qp-2024-oct", "qp-2025-jan", "qp-2025-jun"]:
    d2 = pymupdf.open(f"/home/z/my-project/pipeline/sources/{name}.pdf")
    for pno in range(len(d2)):
        t = d2[pno].get_text()
        if "row of the table" in t and ("resultant" in t.lower() or "see" in t.lower()):
            print(f"#### {name} page {pno+1} — see-saw/table MCQ ####")
            dump_lines(d2[pno], f"{name} p{pno+1}")
            # also drawings (table lines)
            drs = [dr for dr in d2[pno].get_drawings() if dr["rect"].width > 20]
            print(f"  -- {len(drs)} wide drawings --")
            for dr in drs[:20]:
                r = dr["rect"]
                print(f"  draw {r.x0:6.1f},{r.y0:6.1f} → {r.x1:6.1f},{r.y1:6.1f} w={r.width:5.1f} h={r.height:5.1f} fill={dr.get('fill') is not None}")
            break
    else:
        continue
    break
