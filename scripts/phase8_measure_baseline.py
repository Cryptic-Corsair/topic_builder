#!/usr/bin/env python3
"""Precise baseline-level comparison: our QP vs real QP for MCQ rhythm."""
import pymupdf

def rows(page, xmax=380, ymin=40, ymax=800):
    d = page.get_text("dict")
    out = []
    for b in d["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                bb = s["bbox"]
                if s["text"].strip() and bb[0] < xmax and ymin < bb[1] < ymax:
                    out.append((round(s["origin"][1], 1), round(bb[0], 1), round(bb[2], 1),
                                 round(s["size"], 1), s["text"][:44]))
    out.sort()
    return out

print("########## OUR page 2 (Q1) — baselines ##########")
doc = pymupdf.open("/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf")
for y, x0, x1, sz, t in rows(doc[1]):
    print(f"  base={y:6.1f} x={x0:6.1f}→{x1:6.1f} {sz:4.1f} | {t!r}")
print("  images:")
for img in doc[1].get_image_info():
    b = img["bbox"]
    print(f"    img {b[0]:6.1f},{b[1]:6.1f} → {b[2]:6.1f},{b[3]:6.1f}")

print()
print("########## OUR page 4 (Q4 spring) — baselines ##########")
for y, x0, x1, sz, t in rows(doc[3]):
    print(f"  base={y:6.1f} x={x0:6.1f}→{x1:6.1f} {sz:4.1f} | {t!r}")
print("  images:")
for img in doc[3].get_image_info():
    b = img["bbox"]
    print(f"    img {b[0]:6.1f},{b[1]:6.1f} → {b[2]:6.1f},{b[3]:6.1f}")

print()
print("########## REAL 2025-jun page 2 (Q1 cube, Q2 see-saw) — baselines ##########")
r = pymupdf.open("/home/z/my-project/pipeline/sources/qp-2025-jun.pdf")
for y, x0, x1, sz, t in rows(r[1]):
    print(f"  base={y:6.1f} x={x0:6.1f}→{x1:6.1f} {sz:4.1f} | {t!r}")

print()
print("########## first non-space char x in option rows ##########")
def first_char_x(page, letter_x=86.5):
    d = page.get_text("rawdict")
    res = []
    for b in d["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                txt = "".join(ch["c"] for ch in s.get("chars", []))
                if txt.strip() and abs(s["bbox"][0] - letter_x) < 2:
                    # this is the letter span; find next span on same line
                    pass
                for ch in s.get("chars", []):
                    if ch["c"].strip() and s["bbox"][0] > letter_x + 5 and s["bbox"][0] < letter_x + 30:
                        res.append((round(s["origin"][1], 1), round(ch["bbox"][0], 1), ch["c"]))
                        break
    seen = {}
    for y, x, c in res:
        seen.setdefault(y, (x, c))
    return seen

print("  OURS p3:", first_char_x(doc[2]))
print("  REAL 2025-jun p2:", first_char_x(r[1]))
