"""Inspect Section B pages of QP and the mark scheme table structure."""
import fitz, sys, re

qp = fitz.open("/home/z/my-project/pipeline/sources/qp-2025-jan.pdf")
ms = fitz.open("/home/z/my-project/pipeline/sources/ms-2025-jan.pdf")

for pno in [8, 9]:
    print(f"\n===== QP PAGE {pno+1} =====")
    for b in qp[pno].get_text("blocks"):
        x0, y0, x1, y1, text, bno, btype = b
        text = text.replace("\n", " | ")
        print(f"[{x0:6.1f},{y0:6.1f},{x1:6.1f},{y1:6.1f}]: {text[:105]}")

# vector drawings clusters on page 9 (figures?)
print("\n===== QP PAGE 9 DRAWINGS SUMMARY =====")
page = qp[8]
draws = page.get_drawings()
print("n drawings:", len(draws))
for d in draws[:15]:
    print(" type", d["type"], "rect", d["rect"], "items", len(d["items"]))
print("images:", page.get_image_info())

# words view of a Section B page to see margin marks as separate words
print("\n===== QP PAGE 10 RIGHT-SIDE WORDS (x>330) =====")
for w in qp[9].get_text("words"):
    x0, y0, x1, y1, word = w[0], w[1], w[2], w[3], w[4]
    if x0 > 330:
        print(f"[{x0:6.1f},{y0:6.1f}] {word}")

print("\n===== MS PAGE 2 BLOCKS =====")
for b in ms[1].get_text("blocks"):
    x0, y0, x1, y1, text, bno, btype = b
    text = text.replace("\n", " | ")
    print(f"[{x0:6.1f},{y0:6.1f},{x1:6.1f},{y1:6.1f}]: {text[:130]}")
