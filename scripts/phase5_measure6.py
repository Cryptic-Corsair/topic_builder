#!/usr/bin/env python3
"""Phase 5 — measurement pass 6: vertical placement of marks, pitches, vector figures."""
import fitz, re

REAL = "upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf"
doc = fitz.open(REAL)

def spans_of(page):
    out = []
    for b in page.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                out.append(s)
    return out

# rows per page (from horizontal boundaries), then map bold (n) y to row
def row_bounds(page):
    ys = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.height <= 0.7 and r.width > 40 and 30 < r.x0 < 555 and d["fill"] and abs(d["fill"][0]) < 0.5:
            ys.append(round(r.y0, 1))
    return sorted(set(ys))

print("===== MCQ (1) bold y vs row bounds (p6, p7) =====")
for pno in [5, 6]:
    bounds = row_bounds(doc[pno])
    ones = [(round(s["origin"][1], 1), s["text"].strip()) for s in spans_of(doc[pno])
            if re.fullmatch(r"\(\d\)", s["text"].strip()) and "Bold" in s["font"] and s["origin"][0] > 495]
    print(f" p{pno+1} bounds={bounds}")
    for y, t in ones:
        # which row?
        top = max(b for b in bounds if b <= y + 0.5)
        bot = min([b for b in bounds if b > y], default=None)
        h = (bot - top) if bot else None
        print(f"   (1) at y={y} row {top}->{bot} (h={round(h,1) if h else '?'}) offset={round(y-top,1)}")

print("\n===== written totals (n) bold y vs row bounds (p8-p17) =====")
for pno in range(7, 17):
    bounds = row_bounds(doc[pno])
    if not bounds: continue
    toks = [(round(s["origin"][1], 1), s["text"].strip()) for s in spans_of(doc[pno])
            if re.fullmatch(r"\(\d\)", s["text"].strip()) and "Bold" in s["font"] and s["origin"][0] > 495]
    if not toks: continue
    print(f" p{pno+1} bounds={bounds[:12]}")
    for y, t in toks:
        top = max(b for b in bounds if b <= y + 0.5)
        bot = min([b for b in bounds if b > y], default=None)
        print(f"   {t} y={y} row {top}->{bot} offset_from_top={round(y-top,1)} from_bottom={round(bot-y,1) if bot else '?'}")

print("\n===== p9 Q13 structure (simple points) =====")
for s in sorted(spans_of(doc[8]), key=lambda s: (round(s["origin"][1], 1), s["origin"][0])):
    t = s["text"].rstrip()
    if t and s["origin"][1] < 300:
        print(f"  y={round(s['origin'][1],1):>6} x={round(s['origin'][0],1):>6} font={s['font'][:22]:<22} '{t[:60]}'")

print("\n===== non-rect drawings (figures?) in real MS =====")
for pno in range(len(doc)):
    n_curves = 0
    boxes = []
    for d in doc[pno].get_drawings():
        for item in d["items"]:
            if item[0] == "c":  # bezier curve
                n_curves += 1
        r = d["rect"]
        if 2 < r.width < 400 and 2 < r.height < 300 and r.x0 > 60 and 40 < r.y0 < 780:
            boxes.append((round(r.x0,1), round(r.y0,1), round(r.width,1), round(r.height,1), d["fill"] is not None))
    if n_curves or boxes:
        print(f" p{pno+1}: curves={n_curves} boxes={boxes[:6]}")
