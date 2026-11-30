#!/usr/bin/env python3
"""Phase 5 — measurement pass 3: full text structure of key pages."""
import fitz

REAL = "upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf"
doc = fitz.open(REAL)

def spans_of(page):
    out = []
    for b in page.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                out.append(s)
    return out

for pno, note in [(7, "Q12 written + totals"), (9, "*14 QWC page"), (13, "p14 example calc + figure")]:
    print(f"\n===== page {pno+1} ({note}) =====")
    spans = sorted(spans_of(doc[pno]), key=lambda s: (round(s['origin'][1], 1), s['origin'][0]))
    for s in spans:
        t = s['text'].rstrip()
        if not t: continue
        print(f"  y={round(s['origin'][1],1):>6} x={round(s['origin'][0],1):>6} sz={round(s['size'],2):>5} font={s['font'][:26]:<26} '{t[:80]}'")

# images placement
print("\n===== images in the real MS =====")
for pno in range(len(doc)):
    for img in doc[pno].get_images(full=True):
        rects = doc[pno].get_image_rects(img[0])
        for r in rects:
            print(f"  p{pno+1} img bbox=({round(r.x0,1)},{round(r.y0,1)})-({round(r.x1,1)},{round(r.y1,1)}) w={round(r.width,1)} h={round(r.height,1)}")
