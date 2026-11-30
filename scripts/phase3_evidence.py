#!/usr/bin/env python3
"""Phase 3 gate evidence — furniture fidelity side-by-side vs the real booklet.

Rows (real June 2021 WPH11/01  |  new sample), all pairs at matching zoom:
  1  cover, full page                       — overall furniture
  2  cover wordmark + paper ref + ticks     — F1 rebuild detail (200 dpi)
  3  cover footer (pub box + barcode)       — F2 real Code 39 (300 dpi)
  4  p2 strip band texture                  — F3 lattice (600 dpi)
  5  p2 top-right corner crop mark          — F3 doubled hairlines (600 dpi)
  6  p2 binding bars beside MCQ options     — F3 scanner bars (300 dpi)
  7  p3 footer: page no. + Turn over + code — F2/F3 (300 dpi)
  8  cover instruction bullets              — F1 circle bullets/italics (300 dpi)
"""
import os
from PIL import Image, ImageDraw, ImageFont

OUT = "/home/z/my-project/download/Phase3-Evidence.png"
TMP = "/tmp/p3ev"
os.makedirs(TMP, exist_ok=True)

REF = "/home/z/my-project/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"
NEW = "/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf"

import fitz
ref_doc = fitz.open(REF)
new_doc = fitz.open(NEW)

def crop(doc, page, clip, dpi):
    pix = doc[page].get_pixmap(dpi=dpi, clip=fitz.Rect(*clip))
    return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)

# (title, ref page+clip, new page+clip, dpi, note)
DPI = 300
ROWS = [
    ("F1 cover — full page",
     (0, (0, 0, 595.28, 841.89)), (0, (0, 0, 595.28, 841.89)), 110, ""),
    ("F1 wordmark + paper reference + triangle ticks",
     (0, (97, 55, 545, 200)), (0, (97, 55, 545, 200)), 200, ""),
    ("F2 cover footer — publication code + Code 39 barcode",
     (0, (20, 745, 580, 815)), (0, (20, 745, 580, 815)), 200, ""),
    ("F3 strip band: diamond lattice under the label",
     (1, (560, 130, 595.28, 300)), (1, (560, 130, 595.28, 300)), 350, "real = pattern fill, ours = drawn diagonals"),
    ("F3 corner crop mark (doubled hairlines)",
     (1, (566, 0, 595.28, 26)), (1, (566, 0, 595.28, 26)), 600, ""),
    ("F3 binding bars beside MCQ option rows",
     (1, (0, 185, 120, 560)), (1, (0, 185, 120, 560)), 150, "one bar per option row, y0 = box top + 2.4"),
    ("F2/F3 p3 footer: page no. + Code 39 + Turn over",
     (2, (0, 790, 595.28, 841.89)), (2, (0, 790, 595.28, 841.89)), 150, ""),
    ("F1 instruction bullets: 9pt dots + bold/italic runs",
     (0, (88, 360, 545, 500)), (0, (88, 360, 545, 500)), 200, ""),
]

# page 2 of ours is the first question page — same as the real booklet's page 2
FONT = None
for f in ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
          "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]:
    if os.path.exists(f):
        FONT = ImageFont.truetype(f, 15)
        break
FONT_S = ImageFont.truetype(FONT.path, 12) if FONT else None

LABEL_W = 300
PAD = 14
header_h = 40

imgs = []
max_w = 0
total_h = header_h
for title, (rp, rclip), (np_, nclip), dpi, note in ROWS:
    a = crop(ref_doc, rp, rclip, dpi)
    b = crop(new_doc, np_, nclip, dpi)
    h = max(a.height, b.height)
    # scale both to width 460 each
    tw = 460
    a2 = a.resize((tw, int(a.height * tw / a.width)))
    b2 = b.resize((tw, int(b.height * tw / b.width)))
    h2 = max(a2.height, b2.height)
    imgs.append((title, a2, b2, h2, note))
    max_w = max(max_w, LABEL_W + tw * 2 + PAD * 3)
    total_h += h2 + PAD + (34 if not note else 50)

canvas = Image.new("RGB", (max_w, total_h + 40), (246, 246, 248))
draw = ImageDraw.Draw(canvas)
draw.text((PAD, 10), "PHASE 3 EVIDENCE - furniture fidelity vs the real June 2021 WPH11/01 booklet (real left, ours right)", fill=(20, 20, 20), font=FONT)
y = header_h
for title, a2, b2, h2, note in imgs:
    draw.text((PAD, y), title, fill=(10, 60, 120), font=FONT)
    y += 30
    canvas.paste(a2, (LABEL_W, y))
    canvas.paste(b2, (LABEL_W + a2.width + PAD, y))
    draw.rectangle([LABEL_W - 2, y - 2, LABEL_W + a2.width + 1, y + h2 + 1], outline=(180, 180, 190))
    draw.rectangle([LABEL_W + a2.width + PAD - 2, y - 2, LABEL_W + a2.width + PAD + b2.width + 1, y + h2 + 1], outline=(180, 180, 190))
    draw.line([LABEL_W + a2.width + PAD // 2, y, LABEL_W + a2.width + PAD // 2, y + h2], fill=(200, 60, 60), width=2)
    if note:
        draw.text((LABEL_W, y + h2 + 4), note, fill=(90, 90, 100), font=FONT_S)
        y += 16
    y += h2 + PAD
canvas.save(OUT)
print("saved", OUT, canvas.size)
