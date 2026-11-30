#!/usr/bin/env python3
"""Phase 5 — measurement pass 4: column geometry of every table page + QWC grid + example blocks."""
import fitz, collections

REAL = "upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf"
doc = fitz.open(REAL)

def vlines(page):
    """vertical 0.5pt rects spanning > 15pt height => column separators"""
    out = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.width <= 1 and r.height > 15 and 30 < r.x0 < 555 and d["fill"]:
            out.append((round(r.x0, 1), round(r.y0, 1), round(r.y1, 1)))
    return sorted(set(out))

def hlines(page):
    out = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.height <= 0.7 and r.width > 40 and 30 < r.x0 < 555 and d["fill"]:
            out.append((round(r.x0, 1), round(r.x1, 1), round(r.y0, 1)))
    return sorted(set(out), key=lambda t: t[2])

print("===== column verticals per page =====")
for pno in range(5, 18):
    vs = vlines(doc[pno])
    xs = sorted(set(x for x, y0, y1 in vs))
    print(f"  p{pno+1}: cols at {xs}")
    # row boundary y's
    hs = hlines(doc[pno])
    if hs:
        ys = sorted(set(y for x0, x1, y in hs))
        print(f"        row-boundaries y: {ys[:20]}")

print("\n===== grey filled rows (0.902) — headers and totals =====")
for pno in range(5, 18):
    for d in doc[pno].get_drawings():
        r = d["rect"]
        if d["fill"] and abs(d["fill"][0] - 0.902) < 0.01 and r.width > 400:
            print(f"  p{pno+1} grey band ({round(r.x0,1)},{round(r.y0,1)})-({round(r.x1,1)},{round(r.y1,1)}) h={round(r.height,1)}")
