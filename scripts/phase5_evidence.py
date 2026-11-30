#!/usr/bin/env python3
"""Phase 5 — evidence montage: our MS vs the real January 2020 MS, side by side.
Crop regions are anchored to measured span positions (not guesses)."""
import fitz
from PIL import Image, ImageDraw, ImageFont

ROOT = "/home/z/my-project"
OURS = fitz.open(f"{ROOT}/download/Sample-WPH11-Mark-Scheme.pdf")
REAL = fitz.open(f"{ROOT}/upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf")

def crop(doc, pno, x0, y0, x1, y1, zoom=2.0):
    pix = doc[pno].get_pixmap(dpi=int(72 * zoom), clip=fitz.Rect(x0, y0, x1, y1))
    return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)

ROWS = [
    ("1. MCQ table: grey header + first row (ours p5  |  real p6)", 1.9,
     (OURS, 4, (30, 50, 560, 158)), (REAL, 5, (30, 50, 560, 158))),
    ("2. written table: header, bullets, per-point (1), part total (ours p9  |  real p8)", 1.9,
     (OURS, 8, (30, 50, 560, 337)), (REAL, 7, (30, 50, 560, 150))),
    ("3. 'Example of calculation': underlined header + body (ours p6  |  real p8)", 2.2,
     (OURS, 5, (30, 318, 470, 412)), (REAL, 7, (30, 302, 470, 412))),
    ("4. totals row: header-grey band, bold centred value (ours p8  |  real p8)", 2.2,
     (OURS, 7, (30, 233, 560, 267)), (REAL, 7, (30, 478, 560, 509))),
    ("5. QWC: 7-row IC grid + structure table (ours p7  |  real p10)", 2.1,
     (OURS, 6, (85, 145, 480, 332)), (REAL, 9, (85, 145, 480, 332))),
    ("6. math italics: variables italic, units roman (ours p6  |  real p9)", 2.4,
     (OURS, 5, (85, 55, 505, 135)), (REAL, 8, (85, 190, 505, 262))),
]

pad = 26
label_h = 40
font = ImageFont.truetype("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", 22)
font2 = ImageFont.truetype("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", 19)

imgs = []
for label, z, (d1, p1, r1), (d2, p2, r2) in ROWS:
    ai = crop(d1, p1, *r1, zoom=z)
    bi = crop(d2, p2, *r2, zoom=z)
    imgs.append((label, ai, bi))   # natural sizes, top-aligned

W = max(max(ai.width + bi.width for _, ai, bi in imgs) + pad * 3, 1500)
total_h = pad + sum(label_h + max(ai.height, bi.height) + pad for _, ai, bi in imgs)
canvas = Image.new("RGB", (W, total_h), "white")
draw = ImageDraw.Draw(canvas)
y = pad
for label, ai, bi in imgs:
    draw.text((pad, y), label, fill=(20, 20, 20), font=font)
    draw.text((pad, y + 24), "OURS  (left)          REAL 2020  (right)", fill=(120, 120, 120), font=font2)
    y += label_h
    canvas.paste(ai, (pad, y))
    canvas.paste(bi, (pad * 2 + ai.width, y))
    y += max(ai.height, bi.height) + pad

canvas.save(f"{ROOT}/download/Phase5-Evidence.png", optimize=True)
print("saved Phase5-Evidence.png", canvas.size)
