"""Inspect part marks, MS table structure, and figure drawings."""
import fitz, re

qp = fitz.open("/home/z/my-project/pipeline/sources/qp-2025-jan.pdf")
ms = fitz.open("/home/z/my-project/pipeline/sources/ms-2025-jan.pdf")

# Q12 on page 11, Q15 on page 17 — where are per-part marks?
for pno in [10, 16]:
    print(f"\n===== QP PAGE {pno+1} — all words x>320 =====")
    for w in qp[pno].get_text("words"):
        x0, y0, x1, y1, word = w[:5]
        if x0 > 320:
            print(f"[{x0:6.1f},{y0:6.1f},{x1:6.1f}] {word}")

# MS page 3 = first content page
for pno in [2]:
    print(f"\n===== MS PAGE {pno+1} =====")
    for b in ms[pno].get_text("blocks"):
        x0, y0, x1, y1, text, bno, btype = b
        text = text.replace("\n", " | ")
        print(f"[{x0:6.1f},{y0:6.1f},{x1:6.1f},{y1:6.1f}]: {text[:140]}")

# figures: drawings on page 2 (Q1 graph) and page 14
for pno in [1, 13]:
    print(f"\n===== QP PAGE {pno+1} drawings =====")
    for d in qp[pno].get_drawings():
        r = d["rect"]
        if r.width > 20 and r.height > 15:
            print(f"  {d['type']} rect=({r.x0:.0f},{r.y0:.0f},{r.x1:.0f},{r.y1:.0f}) items={len(d['items'])}")
    imgs = qp[pno].get_image_info()
    for im in imgs:
        bb = im["bbox"]
        print(f"  IMG bbox=({bb[0]:.0f},{bb[1]:.0f},{bb[2]:.0f},{bb[3]:.0f}) {im['width']}x{im['height']}")
