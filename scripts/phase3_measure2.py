#!/usr/bin/env python3
"""Phase 3 measurement part 2: strips, bars, crop marks, dots from the real booklet."""
import fitz

REF = "/home/z/my-project/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"
doc = fitz.open(REF)

def dump(page, pno, region=None, kinds=("f","s")):
    """list drawings: fill/stroke colour, rect, width"""
    rows = []
    for d in page.get_drawings():
        r = d["rect"]
        if region and not fitz.Rect(region).intersects(r):
            continue
        rows.append(d)
    return rows

# ---- PAGE 2 (even): strip right, bars left ----
page = doc[1]
print("===== PAGE 2 edge drawings =====")
left, right = [], []
for d in page.get_drawings():
    r = d["rect"]
    if r.x1 <= 36: left.append(d)
    elif r.x0 >= 560: right.append(d)
def show(ds, tag):
    fills, strokes, others = {}, {}, []
    for d in ds:
        f = d.get("fill"); s = d.get("color"); w = d.get("width") or 0
        r = d["rect"]
        key = None
        if f: key = ("fill", tuple(round(c,2) for c in f), round(r.width,1), round(r.height,1))
        elif s and w: key = ("stroke", tuple(round(c,2) for c in s), w)
        if isinstance(key, tuple) and key[0]=="fill":
            fills[key] = fills.get(key,0)+1
        elif isinstance(key, tuple) and key[0]=="stroke":
            strokes[key] = strokes.get(key,0)+1
    print(f"  {tag}: {len(ds)} drawings")
    for k,v in sorted(fills.items(), key=lambda x:-x[1])[:12]: print(f"    FILL {k} x{v}")
    for k,v in sorted(strokes.items(), key=lambda x:-x[1])[:12]: print(f"    STROKE {k} x{v}")
show(left, "LEFT (x<=36)")
show(right, "RIGHT (x>=560)")

# bars: solid black fills anywhere
print("--- black fills full page ---")
for d in page.get_drawings():
    f = d.get("fill")
    if f and all(c < 0.3 for c in f):
        r = d["rect"]
        if r.width > 2 and r.height > 1 and r.width < 100:
            print(f"    BLACKFILL x{r.x0:.1f}-{r.x1:.1f} y{r.y0:.1f}-{r.y1:.1f} (w={r.width:.1f} h={r.height:.1f})")

# crop marks: short strokes near corners
print("--- corner strokes (len<25) ---")
W,H = page.rect.width, page.rect.height
for d in page.get_drawings():
    s = d.get("color"); r = d["rect"]
    if not s: continue
    if r.width < 25 and r.height < 25:
        near = (r.x0 < 40 or r.x1 > W-40) and (r.y0 < 40 or r.y1 > H-40)
        if near:
            print(f"    {tuple(round(c,2) for c in s)} w={d.get('width')} rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) items={len(d['items'])}")

# strip text spans
print("--- strip text ---")
for b in page.get_text("dict")["blocks"]:
    for l in b.get("lines", []):
        for s in l.get("spans", []):
            t = s["text"].strip()
            if "DO NOT" in t:
                print(f"    '{t}' bbox={[round(v,1) for v in s['bbox']]} size={round(s['size'],2)} font={s['font']} dir={l['dir']} color={s['color']}")

# ---- dots on a Section B page ----
print("===== PAGE 13 answer dots =====")
page13 = doc[12]
found = 0
for b in page13.get_text("dict")["blocks"]:
    for l in b.get("lines", []):
        for s in l.get("spans", []):
            t = s["text"]
            if t and set(t.strip()) == {"."} and len(t.strip()) > 10:
                x0,y0,x1,y1 = [round(v,1) for v in s["bbox"]]
                print(f"    dots n={len(t.strip())} x{x0}-{x1} y{y0}-{y1} size={round(s['size'],2)} font={s['font']} color={s['color']}")
                found += 1
                if found >= 4: break
        if found >= 4: break
    if found >= 4: break
doc.close()
