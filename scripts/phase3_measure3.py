#!/usr/bin/env python3
"""Phase 3 measurement part 3: bars vs rows on p13, strip band geometry, texture zoom."""
import fitz

REF = "/home/z/my-project/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"
doc = fitz.open(REF)

# ---- PAGE 13 (even): bars LEFT, dots LEFT-ish ----
page = doc[12]
bars = []
for d in page.get_drawings():
    f = d.get("fill")
    if f and all(c < 0.3 for c in f):
        r = d["rect"]
        if r.height <= 4 and r.width > 10 and r.width < 100:
            bars.append(round(r.y0, 1))
print("p13 bar y positions:", sorted(set(bars)))
dots = []
for b in page.get_text("dict")["blocks"]:
    for l in b.get("lines", []):
        for s in l.get("spans", []):
            t = s["text"]
            if t and set(t.strip()) == {"."} and len(t.strip()) > 10:
                dots.append(round(s["bbox"][1], 1))
print("p13 dot row y tops:", sorted(set(dots))[:10])

# ---- strip band exact rects ----
for pno, side in [(1, "right"), (10, "left")]:
    page = doc[pno]
    print(f"===== PAGE {pno+1} strip ({side}) =====")
    for d in page.get_drawings():
        r = d["rect"]
        if side == "right" and r.x0 >= 560:
            f, s = d.get("fill"), d.get("color")
            items = d["items"]
            kinds = [i[0] for i in items][:6]
            print(f"  {'FILL' if f else 'STROKE'} rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) w={d.get('width')} items={len(items)} kinds={kinds} col={tuple(round(c,2) for c in (f or s))}")
        if side == "left" and r.x1 <= 36:
            f, s = d.get("fill"), d.get("color")
            items = d["items"]
            kinds = [i[0] for i in items][:6]
            if f and r.height > 100:
                print(f"  BAND FILL rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) col={tuple(round(c,2) for c in f)}")
            elif not f and s:
                print(f"  STROKE rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) w={d.get('width')} items={len(items)} kinds={kinds} col={tuple(round(c,2) for c in s)}")

# strip text with bbox on page 11 (odd, strip left)
page = doc[10]
print("===== PAGE 11 strip text spans =====")
for b in page.get_text("dict")["blocks"]:
    for l in b.get("lines", []):
        for s in l.get("spans", []):
            t = s["text"].strip()
            x0 = s["bbox"][0]
            if x0 < 40 and t:
                print(f"  '{t[:45]}' bbox={[round(v,1) for v in s['bbox']]} size={round(s['size'],2)} font={s['font']} dir={l['dir']}")

# ---- barcode zoom: bars region and digits region ----
page = doc[1]
print("===== PAGE 2 barcode drawing parts =====")
for d in page.get_drawings():
    r = d["rect"]
    if r.y0 > 780 and r.x0 > 100 and r.x1 < 500:
        f, s = d.get("fill"), d.get("color")
        print(f"  {'FILL' if f else 'STROKE'} rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) items={len(d['items'])} w={d.get('width')}")
# text spans near barcode
for b in page.get_text("dict")["blocks"]:
    for l in b.get("lines", []):
        for s in l.get("spans", []):
            if s["bbox"][1] > 790 and 100 < s["bbox"][0] < 500:
                print(f"  TXT '{s['text'][:50]}' bbox={[round(v,1) for v in s['bbox']]} size={round(s['size'],1)} font={s['font']}")
doc.close()
