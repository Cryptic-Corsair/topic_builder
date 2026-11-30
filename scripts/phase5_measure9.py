#!/usr/bin/env python3
"""Phase 5 — measurement pass 9: structure table + example block details."""
import fitz

def spans_of(page):
    out = []
    for b in page.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                out.append(s)
    return out

# structure table on real 2020 p10: verticals + spans y 325..475
doc = fitz.open("upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf")
print("===== 2020 p10: drawings y 320..480 =====")
for d in doc[9].get_drawings():
    r = d["rect"]
    if 315 < r.y0 < 480 and 80 < r.x0 < 480:
        kind = "F" if d["fill"] else "S"
        print(f"  {kind} ({round(r.x0,1)},{round(r.y0,1)})-({round(r.x1,1)},{round(r.y1,1)}) w={round(r.width,1)} h={round(r.height,1)}")

print("\n===== 2025-jan p16: structure table spans + verticals y 250..330 =====")
doc2 = fitz.open("pipeline/sources/ms-2025-jan.pdf")
p = doc2[15]
for s in sorted(spans_of(p), key=lambda s: (round(s["origin"][1], 1), s["origin"][0])):
    y = s["origin"][1]
    if 240 < y < 340 and s["text"].strip():
        print(f"  y={round(y,1):>6} x={round(s['origin'][0],1):>6} sz={round(s['size'],2):>5} font={s['font'][:22]:<22} '{s['text'].rstrip()[:60]}'")
print("  --- verticals ---")
for d in p.get_drawings():
    r = d["rect"]
    if r.width <= 1 and r.height > 8 and 100 < r.x0 < 500 and 240 < r.y0 < 350:
        print(f"  V x={round(r.x0,1)} y {round(r.y0,1)}->{round(r.y1,1)}")
for d in p.get_drawings():
    r = d["rect"]
    if r.height <= 0.7 and r.width > 30 and 100 < r.x0 < 500 and 240 < r.y0 < 350:
        print(f"  H ({round(r.x0,1)},{round(r.y0,1)})-({round(r.x1,1)},{round(r.y1,1)})")

# example block on p14 of 2020
print("\n===== 2020 p14 example block spans =====")
for s in sorted(spans_of(doc[13]), key=lambda s: (round(s["origin"][1], 1), s["origin"][0])):
    t = s["text"].rstrip()
    if t and 90 < s["origin"][1] < 400 and s["origin"][0] < 480:
        print(f"  y={round(s['origin'][1],1):>6} x={round(s['origin'][0],1):>6} sz={round(s['size'],2):>5} font={s['font'][:24]:<24} '{t[:64]}'")
