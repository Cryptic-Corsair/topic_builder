#!/usr/bin/env python3
"""Phase 5 — measurement pass 2: row boundaries, verticals, text metrics."""
import fitz, collections

REAL = "upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf"
doc = fitz.open(REAL)

def spans_of(page):
    out = []
    for b in page.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                out.append(s)
    return out

# 1. every fill/stroke item on page 6 and 8, full detail
for pno in [5, 7]:
    print(f"===== page {pno+1}: ALL drawings =====")
    for d in doc[pno].get_drawings():
        r = d["rect"]
        typ = "FILL" if d["fill"] else "STROKE"
        col = d["fill"] or d["color"]
        if r.width < 1 and r.height < 1: continue
        # only report table-relevant (y in 55..510, x 30..550)
        if not (50 < r.y0 < 520 and 30 < r.x0 < 555): continue
        print(f"  {typ} col=({round(col[0],3) if col else None},{round(col[1],3) if col else None},{round(col[2],3) if col else None}) "
              f"rect=({round(r.x0,1)},{round(r.y0,1)})-({round(r.x1,1)},{round(r.y1,1)}) w={round(r.width,1)} h={round(r.height,1)} lw={d['width']}")

# 2. text metrics for a written-question page (page 8: Q12)
print("\n===== page 8 spans (sorted by y) =====")
spans = sorted(spans_of(doc[7]), key=lambda s: (round(s['origin'][1], 1), s['origin'][0]))
for s in spans:
    t = s['text'].rstrip()
    if not t: continue
    print(f"  y={round(s['origin'][1],1):>6} x={round(s['origin'][0],1):>6} sz={round(s['size'],2):>5} font={s['font']:<28} '{t[:70]}'")
