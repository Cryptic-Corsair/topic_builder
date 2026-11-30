#!/usr/bin/env python3
"""Phase 4 gate evidence — figures that belong.

Rows:
  1  scaled-drawing grid: the raster crop as it printed  |  ours vector lattice  |  real booklet
  2  Q11 diagram: without the dedup rule the duplicate "Not to scale" crop floats  |  ours
  3  photo credit line: real source page  |  ours — 10pt serif, right-aligned at 490.4
  4  source-faithful placement: real 2024-oct p8  |  our grid question page
"""
import os
import fitz
from PIL import Image, ImageDraw, ImageFont

OUT = "/home/z/my-project/download/Phase4-Evidence.png"
NEW = "/home/z/my-project/download/Phase4-Figure-Sample.pdf"
BEFORE = "/tmp/p4-before.pdf"
SRC = "/home/z/my-project/pipeline/sources/qp-2024-oct.pdf"
SRC_JAN = "/home/z/my-project/pipeline/sources/qp-2025-jan.pdf"
RASTER = "/home/z/my-project/public/figures/2024-oct/Q11_f12.png"

new = fitz.open(NEW)
src = fitz.open(SRC)
srcj = fitz.open(SRC_JAN)
before = fitz.open(BEFORE)

def page_of(doc, needle, extra=None):
    for pno in range(len(doc)):
        t = doc[pno].get_text()
        if needle in t and (extra is None or extra in t):
            return pno
    return 0

grid_new = page_of(new, "Two forces", "scaled vector diagram")
credit_new = page_of(new, "(Source: adapted from © PJF")
before_grid = page_of(before, "Two forces")

FONT = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 15)
FONT_S = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 12)

def crop(doc, page, clip, dpi):
    pix = doc[page].get_pixmap(dpi=dpi, clip=fitz.Rect(*clip))
    return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)

def col(img, width):
    return img.resize((width, int(img.height * width / img.width)))

PAD = 14
panels = []

# 1 grid three-way: raster crop (printed at its natural 283x397pt) | ours vector | real
raster = Image.open(RASTER)
rw, rh = int(raster.width / 2.6 * 2.2), int(raster.height / 2.6 * 2.2)   # printed at ~2.2x zoom
raster_p = col(raster.resize((rw, rh)), 265)
g_new = col(crop(new, grid_new, (140, 320, 455, 745), 200), 265)
g_real = col(crop(src, 7, (145, 280, 450, 705), 200), 265)
panels.append(("1  scaled-drawing grid: the raster crop (moire-prone)  |  ours vector lattice  |  real booklet",
               [raster_p, g_new, g_real], "the grid is redrawn as vectors (border 1.5pt, every 5th line 1.0pt, cells 5.67pt) at its source x"))

# 2 floating duplicate box before/after
b_before = col(crop(before, before_grid, (60, 90, 540, 300), 200), 430)
b_new = col(crop(new, grid_new, (60, 55, 540, 290), 200), 430)
panels.append(("2  Q11 diagram: without the ink-agreement dedup the duplicate 'Not to scale' crop floats below  |  ours",
               [b_before, b_new], "the crop cut twice (standalone + inside the diagram) is dropped; the one box inside the diagram remains"))

# 3 photo credit
c_real = col(crop(srcj, 22, (35, 230, 560, 470), 160), 420)
c_new = col(crop(new, credit_new, (35, 180, 560, 480), 160), 420)
panels.append(("3  photo credit line: real source page  |  ours — 10pt serif, right-aligned at 490.4, under the photo",
               [c_real, c_new], "clipped credit pixels are trimmed from the crop; the credit prints as real text"))

# 4 placement
p_real = col(crop(src, 7, (35, 100, 560, 730), 110), 300)
p_new = col(crop(new, grid_new, (35, 55, 560, 790), 110), 300)
panels.append(("4  source-faithful placement: real 2024-oct p8  |  our grid question — figures at the source x",
               [p_real, p_new], "every crop sits at the x its ink occupies in the real source page"))

max_w = PAD * 2 + max(sum(i.width for i in imgs) + PAD * (len(imgs) - 1) for _, imgs, _ in panels)
total_h = 46 + sum(30 + max(i.height for i in imgs) + PAD + (18 if note else 0) for _, imgs, note in panels)
canvas = Image.new("RGB", (max_w, total_h + 10), (246, 246, 248))
draw = ImageDraw.Draw(canvas)
draw.text((PAD, 10), "PHASE 4 EVIDENCE - figures that belong (before | real booklet | ours)", fill=(20, 20, 20), font=FONT)
y = 46
for title, imgs, note in panels:
    draw.text((PAD, y), title, fill=(10, 60, 120), font=FONT)
    y += 30
    x = PAD
    hh = max(i.height for i in imgs)
    for k, img in enumerate(imgs):
        canvas.paste(img, (x, y))
        draw.rectangle([x - 1, y - 1, x + img.width + 1, y + img.height + 1], outline=(185, 185, 195))
        x += img.width + PAD
        if k < len(imgs) - 1:
            draw.line([x - PAD // 2, y, x - PAD // 2, y + hh], fill=(200, 60, 60), width=2)
    if note:
        draw.text((PAD, y + hh + 4), note, fill=(90, 90, 100), font=FONT_S)
        y += 18
    y += hh + PAD
canvas.save(OUT)
print("saved", OUT, canvas.size)
