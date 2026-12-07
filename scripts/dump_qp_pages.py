#!/usr/bin/env python3
"""Dump line geometry for a given source QP page range."""
import fitz, sys

def dump(path, pages, find=None):
    doc = fitz.open(path)
    for pno in pages:
        if pno >= len(doc): continue
        page = doc[pno]
        print(f"\n===== {path.split('/')[-2]} PAGE {pno+1} =====")
        d = page.get_text("dict")
        prev_y = None
        for block in d["blocks"]:
            if block["type"] != 0:
                print(f"  [IMAGE] bbox=({block['bbox'][0]:.0f},{block['bbox'][1]:.0f},{block['bbox'][2]:.0f},{block['bbox'][3]:.0f})")
                continue
            for line in block["lines"]:
                spans = line["spans"]
                if not spans: continue
                txt = "".join(s["text"] for s in spans).strip()
                if not txt: continue
                y = round(line["bbox"][1], 1)
                x = round(line["bbox"][0], 1)
                gap = f" g={round(y - prev_y, 1)}" if prev_y is not None else ""
                prev_y = y
                mark = ""
                if find and find.lower() in txt.lower(): mark = "  <<<"
                print(f"  y={y:6.1f} x={x:6.1f}{gap} | {txt[:90]}{mark}")

if __name__ == "__main__":
    which = sys.argv[1]
    if which == "2025-jun":
        # find Q11 "resultant force of 4800" pages
        dump("pipeline/sources/IAL/physics/U1/2025-jun/qp.pdf", range(8, 11))
    elif which == "2020-jan":
        dump("pipeline/sources/IAL/physics/U1/2020-jan/qp.pdf", range(10, 14))
