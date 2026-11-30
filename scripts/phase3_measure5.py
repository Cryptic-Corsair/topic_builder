#!/usr/bin/env python3
"""Phase 3 measurement part 5: pixel metrics - lattice, barcode, dots, triangle."""
import fitz
from collections import Counter

REF = "/home/z/my-project/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"
doc = fitz.open(REF)

# ---- lattice: horizontal scan of strip on p2 (y=300, x 560-595) ----
p2 = doc[1]
pix = p2.get_pixmap(dpi=600, clip=fitz.Rect(560, 290, 595.28, 310))
w, h, n = pix.width, pix.height, pix.n
buf = pix.samples
def px(x, y):
    o = (y * w + x) * n
    return buf[o:o+3]
# find lattice x extent and line positions on a row
row = 8  # 290 + 8/8.33 ≈ 291
dark_cols = []
for x in range(w):
    r, g, b = px(x, row)[:3]
    if (r + g + b) / 3 < 235:
        dark_cols.append(x)
pt = lambda x: 560 + x / 8.333
if dark_cols:
    print(f"lattice row scan: x {pt(min(dark_cols)):.1f}..{pt(max(dark_cols)):.1f} ({len(dark_cols)} dark px)")
    # gaps between dark runs -> pitch
    runs = []
    s = dark_cols[0]; prev = dark_cols[0]
    for x in dark_cols[1:]:
        if x - prev > 1: runs.append((s, prev)); s = x
        prev = x
    runs.append((s, prev))
    centers = [ (a+b)/2 for a,b in runs ]
    print("  line centers (pt):", [f"{pt(c):.1f}" for c in centers[:14]])
    diffs = [f"{pt(centers[i+1])-pt(centers[i]):.2f}" for i in range(min(10,len(centers)-1))]
    print("  pitches:", diffs)
# vertical scan for y pitch
col_x = 4  # x=560.5
dark_rows = []
for y in range(h):
    r, g, b = px(col_x, y)[:3]
    if (r + g + b) / 3 < 235:
        dark_rows.append(y)
if dark_rows:
    pty = lambda y: 290 + y / 8.333
    runs = []
    s = dark_rows[0]; prev = dark_rows[0]
    for y in dark_rows[1:]:
        if y - prev > 1: runs.append((s, prev)); s = y
        prev = y
    runs.append((s, prev))
    centers = [(a+b)/2 for a, b in runs]
    print("  vscan line y (pt):", [f"{pty(c):.2f}" for c in centers[:14]])
    diffs = [f"{pty(centers[i+1])-pty(centers[i]):.2f}" for i in range(min(10, len(centers)-1))]
    print("  vpitches:", diffs)
# ink colour sample
r, g, b = px(dark_cols[2], row)[:3]
print(f"  lattice ink rgb: {r/255:.2f},{g/255:.2f},{b/255:.2f}")

# ---- barcode metrics (interior p2) ----
pix = p2.get_pixmap(dpi=300, clip=fitz.Rect(185, 795, 412, 842))
w, h, n = pix.width, pix.height, pix.n
buf = pix.samples
def dark(x, y):
    o = (y * w + x) * n
    r, g, b = buf[o:o+3]
    return (r + g + b) / 3 < 128
# bar region: find y extent of bars in a column with a bar (x centre of a wide bar ~ scan)
col_counts = []
for y in range(h):
    cnt = sum(1 for x in range(w) if dark(x, y))
    col_counts.append(cnt)
f = 300/72  # px per pt
# bars end where count drops
bar_rows = [y for y, c in enumerate(col_counts) if c > w * 0.25]
print(f"barcode: bar rows y {795+bar_rows[0]/f:.1f}..{795+bar_rows[-1]/f:.1f} (h={ (bar_rows[-1]-bar_rows[0])/f:.1f}pt)")
dig_rows = [y for y, c in enumerate(col_counts) if 0 < c < w * 0.25 and y > bar_rows[-1] + 2]
if dig_rows:
    print(f"  digits rows y {795+dig_rows[0]/f:.1f}..{795+dig_rows[-1]/f:.1f}")
# digit positions: scan the digit band, find glyph clusters
if dig_rows:
    y0d, y1d = dig_rows[0], dig_rows[-1]
    cols_dark = []
    for x in range(w):
        cnt = sum(1 for y in range(y0d, y1d+1) if dark(x, y))
        cols_dark.append(cnt > 0)
    runs = []
    s = None
    for x, d in enumerate(cols_dark):
        if d and s is None: s = x
        if not d and s is not None: runs.append((s, x)); s = None
    if s is not None: runs.append((s, w))
    print(f"  digit clusters n={len(runs)}: centers=", [f"{185+(a+b)/2/f:.1f}" for a, b in runs])
# bar widths pattern (top bar row)
yb = (bar_rows[0] + bar_rows[-1]) // 2
runs2 = []
s = None
for x in range(w):
    d = dark(x, yb)
    if d and s is None: s = x
    if not d and s is not None: runs2.append((s, x)); s = None
widths = [round((b-a)/f, 2) for a, b in runs2]
print(f"  bar widths (pt) n={len(widths)}: {widths[:26]}")
gaps = [round((runs2[i+1][0]-runs2[i][1])/f, 2) for i in range(min(len(runs2)-1, 24))]
print(f"  gaps (pt): {gaps}")

# ---- interior Turn over triangle (p3) ----
p3 = doc[2]
print("p3 bottom-right fills:")
for d in p3.get_drawings():
    r = d["rect"]
    if r.y0 > 800 and r.x0 > 500:
        if d.get("fill"):
            print(f"  FILL ({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) col={tuple(round(c,2) for c in d['fill'])} items={len(d['items'])}")

# ---- OUR dot ink vs REAL dot ink ----
def dot_ink(page, clip, tag):
    pix = page.get_pixmap(dpi=300, clip=clip)
    w, h, n = pix.width, pix.height, pix.n
    buf = pix.samples
    total = w * h
    ink = 0
    for o in range(0, len(buf), n):
        r, g, b = buf[o], buf[o+1], buf[o+2]
        if (r + g + b) / 3 < 200: ink += 1
    print(f"  {tag}: ink {ink}/{total} = {100*ink/total:.1f}%")
# real: dot row at y158.6-166.7 x42.5-552.2 (p13)
dot_ink(doc[12], fitz.Rect(42.5, 156, 553, 170), "real dot row p13")
# ours: find a dot row on a sample page (p7 = question page)
ours = fitz.open("/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf")
for pno in range(4, 10):
    pg = ours[pno]
    found = False
    for b in pg.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l.get("spans", []):
                t = s["text"]
                if t and set(t.strip()) == {"."} and len(t.strip()) > 20:
                    x0, y0, x1, y1 = s["bbox"]
                    dot_ink(pg, fitz.Rect(x0, y0-1.5, x1+1, y1+1.5), f"ours dot row p{pno+1}")
                    found = True
                    break
            if found: break
        if found: break
    if found: break
ours.close()
doc.close()
