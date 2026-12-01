#!/usr/bin/env python3
"""Measure June 2021 (the original reference) MCQ conventions precisely."""
import pymupdf

doc = pymupdf.open("/home/z/my-project/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf")
# find MCQ pages: pages with letter spans at x 84-88 bold
for pno in range(1, 6):
    page = doc[pno]
    dd = page.get_text("rawdict")
    letters = []
    for b in dd["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                if 84 < s["bbox"][0] < 88 and "Bold" in s["font"]:
                    txt = "".join(ch["c"] for ch in s.get("chars", [])).strip()
                    if txt in "ABCD":
                        letters.append((round(s["origin"][1], 1), round(s["bbox"][2], 1)))
    if len(letters) >= 4:
        print(f"--- June2021 page {pno+1}: {len(letters)} option letters ---")
        letters.sort()
        prev = None
        for y, xend in letters:
            d = f" pitch={y-prev}" if prev else ""
            print(f"  letter base={y:6.1f} xEnd={xend:6.1f}{d}")
            prev = y
        # text first glyphs: spans starting 88-130
        texts = {}
        for b in dd["blocks"]:
            for l in b.get("lines", []):
                for s in l["spans"]:
                    if 88 < s["bbox"][0] < 130:
                        for ch in s.get("chars", []):
                            if ch["c"].strip():
                                texts.setdefault(round(s["origin"][1], 1), round(ch["bbox"][0], 1))
                                break
        ys = [y for y, _ in letters]
        for y, x in sorted(texts.items()):
            if any(abs(y - ly) < 1 for ly in ys):
                print(f"    text first glyph at base={y:6.1f} x={x:6.1f}")
        # checkbox rects
        for dr in page.get_drawings():
            r = dr["rect"]
            if 4 < r.width < 12 and 4 < r.height < 12 and 50 < r.x0 < 80:
                print(f"    box {r.x0:6.1f},{r.y0:6.1f} w={r.width:4.1f} h={r.height:4.1f}")
