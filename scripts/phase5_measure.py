#!/usr/bin/env python3
"""Phase 5 — measure the real January 2020 WPH11/01 MS (vector level).

Everything Phase 5 needs to replicate: table frame, column x's, header row
geometry + fill, body row structure, mark column, per-point (n) placement,
example-calculation style, totals rows, QWC/IC block, figure placement.
"""
import fitz, json, collections

REAL = "upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf"
doc = fitz.open(REAL)

def spans_of(page):
    out = []
    for b in page.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                out.append(s)
    return out

# ---------------------------------------------------------------- 1. table rects
# Tables on pages 6..17: gather all drawings (fills + strokes)
def drawings(page):
    return page.get_drawings()

def summarise_rects(pno):
    page = doc[pno]
    ds = drawings(page)
    fills = collections.Counter()
    strokes = collections.Counter()
    xs = collections.Counter()
    for d in ds:
        r = d["rect"]
        if d["fill"]:
            fills[(round(d["fill"][0], 3), round(d["fill"][1], 3), round(d["fill"][2], 3),
                   round(r.x0, 1), round(r.y0, 1), round(r.x1, 1), round(r.y1, 1), r.width.__round__(), r.height.__round__())] += 1
        if d["color"]:
            strokes[(round(d["color"][0], 3), round(d["width"], 2), round(r.x0, 1), round(r.y0, 1), round(r.x1, 1), round(r.y1, 1))] += 1
    return fills, strokes

for pno in [5, 7, 9, 10, 13]:  # 0-based: pages 6, 8, 10, 11, 14
    fills, strokes = summarise_rects(pno)
    print(f"===== page {pno+1} =====")
    print(" FILL rects (color, x0,y0,x1,y1, w,h): count")
    for k, v in sorted(fills.items(), key=lambda kv: -kv[1])[:8]:
        print("  ", k, v)
    print(" STROKE lines (color, lw, x0,y0,x1,y1): count")
    for k, v in sorted(strokes.items(), key=lambda kv: -kv[1])[:10]:
        print("  ", k, v)

# ---------------------------------------------------------------- 2. header text geometry
print("\n===== header spans (page 6) =====")
for s in spans_of(doc[5])[:20]:
    print(f"  '{s['text']}' font={s['font']} size={round(s['size'],2)} origin=({round(s['origin'][0],1)},{round(s['origin'][1],1)}) bbox={[round(v,1) for v in s['bbox']]}")

# ---------------------------------------------------------------- 3. mark column digits
print("\n===== '(n)' tokens and their x (pages 6,8) =====")
for pno in [5, 7]:
    for s in spans_of(doc[pno]):
        t = s["text"].strip()
        if t in ("(1)", "(2)", "(3)", "(4)", "1", "2", "3", "4", "(4)") or (t.startswith("(") and t.endswith(")") and t[1:-1].isdigit()):
            print(f"  p{pno+1} '{t}' font={s['font']} size={round(s['size'],2)} bbox_x0={round(s['bbox'][0],1)} cx={round((s['bbox'][0]+s['bbox'][2])/2,1)} y0={round(s['bbox'][1],1)}")
