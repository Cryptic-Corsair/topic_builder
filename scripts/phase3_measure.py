#!/usr/bin/env python3
"""Phase 3 measurement: furniture vectors from the real June 2021 WPH11/01 booklet.
Measures binding bars, strip band + texture, crop marks, footer barcode geometry,
page numbers, Turn over, and answer-dot ink. Pure measurement - prints facts only.
"""
import fitz, sys

REF = "/home/z/my-project/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"
doc = fitz.open(REF)

def rects(page, maxr=200):
    out = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.width < 0.5 and r.height < 0.5:
            continue
        fill = d.get("fill")
        out.append((round(r.x0,1), round(r.y0,1), round(r.x1,1), round(r.y1,1),
                    round(r.width,1), round(r.height,1),
                    tuple(round(c,2) for c in fill) if fill else None,
                    tuple(round(c,2) for c in d.get("color")) if d.get("color") else None,
                    round(d.get("width") or 0, 2)))
    return out

def black_bars(page):
    rs = [r for r in rects(page) if r[6] and all(c < 0.25 for c in r[6]) and r[4] > 3 and r[5] > 1.5]
    return rs

for pno in [1, 2, 10, 11]:   # 0-based: cover, p2 (even), p11 (odd)
    page = doc[pno]
    print(f"===== PAGE {pno+1} ({'even' if (pno+1)%2==0 else 'odd'}) =====")
    print("--- black-filled wide/short rects (bars / barcode) ---")
    for r in black_bars(page):
        x0,y0,x1,y1,w,h = r[0],r[1],r[2],r[3],r[4],r[5]
        if h < 12 and w < 30:   # binding bars
            print(f"  BAR x {x0}-{x1} y {y0}-{y1} (w={w} h={h})")
    # barcode: cluster thin tall black rects near bottom centre
    thin = [r for r in rects(page) if r[6] and all(c < 0.25 for c in r[6]) and r[5] > 10 and r[4] < 6]
    bot = [r for r in thin if r[1] > 780]
    if bot:
        xs = sorted(r[0] for r in bot)
        ys = sorted(set((r[1], r[3]) for r in bot))
        print(f"  BARCODE: {len(bot)} bars, x {min(xs):.1f}..{max(r[2] for r in bot):.1f}, y {ys[0]}  widths={sorted(set(round(r[4],1) for r in bot))}")
    # texts
    print("--- footer/strip text ---")
    for b in page.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l.get("spans", []):
                t = s["text"].strip()
                if not t: continue
                y0 = s["bbox"][1]
                if y0 > 770 or "DO NOT" in t or "Turn over" in t or s["bbox"][0] > 560 or s["bbox"][0] < 30:
                    x0,y0b,x1,y1 = [round(v,1) for v in s["bbox"]]
                    print(f"  TXT '{t[:40]}' x{x0}-{x1} y{y0b}-{y1} size={round(s['size'],1)} font={s['font']} dir={l['dir']}")
doc.close()
