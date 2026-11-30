"""Surgical measurements: answer-line dash pattern, checkbox geometry, option pitch, MS table."""
import fitz

QP = "upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"
MS = "upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf"

doc = fitz.open(QP)

# 1) page 9: ALL horizontal lines w/ dash info (answer lines)
print("=== page 9 all line items ===")
for d in doc[8].get_drawings():
    for it in d["items"]:
        if it[0] == "l":
            p1, p2 = it[1], it[2]
            if abs(p1.y - p2.y) < 0.5 and abs(p2.x - p1.x) > 100:
                print(f"  line y={p1.y:7.2f} x={p1.x:6.1f}..{p2.x:6.1f} w={abs(p2.x-p1.x):6.1f} stroke={d.get('color')} lw={d.get('width')} dash={d.get('dashes')}")

# 2) page 2: checkbox rects (small filled/stroked shapes in x 60-90)
print("\n=== page 2 small shapes x<100 (checkbox hunt) ===")
for i, d in enumerate(doc[1].get_drawings()):
    r = d["rect"]
    if r.x0 > 55 and r.x1 < 100 and r.width < 20 and r.height < 20:
        print(f"  [{i}] {d['type']} rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) stroke={d.get('color')} fill={d.get('fill')} lw={d.get('width')}")

# 3) page 2: text baselines for SECTION A + options
print("\n=== page 2 text lines (y, x, font, size, text) ===")
d = doc[1].get_text("dict")
seen = 0
for b in d["blocks"]:
    for l in b.get("lines", []):
        spans = [s for s in l["spans"] if s["text"].strip()]
        if not spans: continue
        s = spans[0]
        if seen < 40:
            print(f"  y={l['bbox'][1]:6.1f}..{l['bbox'][3]:6.1f} x0={l['bbox'][0]:6.1f} {s['font'][:24]:24s} {s['size']:4.1f} {s['text'][:52]!r}")
            seen += 1

# 4) page 2: left-edge tick marks (all small rects anywhere)
print("\n=== page 2 black-filled rects h<6 (ticks/bars) ===")
for i, d in enumerate(doc[1].get_drawings()):
    r = d["rect"]
    if d.get("fill") and d["fill"] == (0.14, 0.12, 0.13) and r.height < 6:
        print(f"  [{i}] rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) w={r.width:.1f} h={r.height:.1f}")

# 5) corner crop marks page 2: lines near page corners
print("\n=== page 2 corner lines (len<40) ===")
for i, d in enumerate(doc[1].get_drawings()):
    for it in d["items"]:
        if it[0] == "l":
            p1, p2 = it[1], it[2]
            L = ((p2.x-p1.x)**2 + (p2.y-p1.y)**2) ** 0.5
            if 4 < L < 40 and (p1.x < 45 or p1.x > 550 or p1.y < 45 or p1.y > 800):
                print(f"  [{i}] ({p1.x:.1f},{p1.y:.1f})->({p2.x:.1f},{p2.y:.1f}) stroke={d.get('color')} lw={d.get('width')}")

# 6) formulae page 27: column x positions of names and formulas
print("\n=== page 27 first text lines ===")
d = doc[26].get_text("dict")
n = 0
for b in d["blocks"]:
    for l in b.get("lines", []):
        spans = [s for s in l["spans"] if s["text"].strip()]
        if not spans: continue
        if n < 26:
            s = spans[0]
            print(f"  y={l['bbox'][1]:6.1f} x0={l['bbox'][0]:6.1f} {s['font'][:22]:22s} {s['size']:4.1f} {' | '.join(sp['text'][:28] for sp in spans[:3])!r}")
            n += 1
doc.close()

# 7) MS table page 6 geometry + fonts
doc = fitz.open(MS)
print("\n=== MS page 6 table borders (v/h lines) ===")
for d in doc[5].get_drawings():
    for it in d["items"]:
        if it[0] == "l":
            p1, p2 = it[1], it[2]
            if abs(p1.x - p2.x) < 0.5 and abs(p2.y-p1.y) > 20:
                print(f"  v x={p1.x:6.1f} y={min(p1.y,p2.y):6.1f}..{max(p1.y,p2.y):6.1f} stroke={d.get('color')} lw={d.get('width')}")
            elif abs(p1.y - p2.y) < 0.5 and abs(p2.x-p1.x) > 100:
                print(f"  h y={p1.y:6.1f} x={min(p1.x,p2.x):6.1f}..{max(p1.x,p2.x):6.1f} stroke={d.get('color')} lw={d.get('width')}")

print("\n=== MS page 6 first text lines ===")
d = doc[5].get_text("dict")
n = 0
for b in d["blocks"]:
    for l in b.get("lines", []):
        spans = [s for s in l["spans"] if s["text"].strip()]
        if not spans: continue
        if n < 22:
            s = spans[0]
            print(f"  y={l['bbox'][1]:6.1f} x0={l['bbox'][0]:6.1f} {s['font'][:26]:26s} {s['size']:4.1f} {s['text'][:56]!r}")
            n += 1
doc.close()
