#!/usr/bin/env python3
"""Phase 8 evidence: before (git HEAD sample) vs after (current sample) vs real
reference crops for the four typography defect classes."""
import pymupdf
from PIL import Image, ImageDraw, ImageFont

OLD = "/tmp/render/p8/old_sample.pdf"
NEW = "/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf"
REAL_J = "/home/z/my-project/pipeline/sources/qp-2024-jan.pdf"
REAL_U = "/home/z/my-project/pipeline/sources/qp-2024-jun.pdf"
R21 = "/home/z/my-project/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"

Z = 150 / 72  # 150 dpi

def crop(path, page, rect, tag):
    d = pymupdf.open(path)
    pix = d[page].get_pixmap(matrix=pymupdf.Matrix(Z, Z), clip=pymupdf.Rect(*rect))
    fn = f"/tmp/render/p8/ev_{tag}.png"
    pix.save(fn)
    return Image.open(fn)

# ---- row specs: (label, old, new, real) ----
rows = [
    ("1  Dotted answer lines — full width like the real (42.5→550)",
     crop(OLD, 4, (35, 405, 565, 505), "r1old"),
     crop(NEW, 4, (35, 405, 565, 505), "r1new"),
     crop(R21, 8, (35, 372, 565, 472), "r1real")),
    ("2  MCQ structure — question text tab 60.9, options at 104.5, pitch to real rhythm",
     crop(OLD, 2, (35, 440, 565, 660), "r2old"),
     crop(NEW, 2, (35, 440, 565, 660), "r2new"),
     crop(R21, 1, (35, 150, 565, 370), "r2real")),
    ("3  Shared-stem MCQ — centred bold header, context column, numbered question line",
     crop(OLD, 3, (35, 55, 565, 190), "r3old"),
     crop(NEW, 3, (35, 55, 565, 190), "r3new"),
     crop(REAL_U, 3, (35, 50, 565, 180), "r3real")),
    ("4  Written parts — label 60.2, text 79.4, marks +14, answer rows to 550",
     crop(OLD, 4, (35, 365, 565, 515), "r4old"),
     crop(NEW, 4, (35, 365, 565, 515), "r4new"),
     crop(REAL_J, 25, (35, 315, 565, 465), "r4real")),
]

COLW = 530
GAP = 14
PAD = 10
LABELH = 34
HDR = 26
font = ImageFont.truetype("/usr/share/fonts/truetype/english/Carlito-Bold.ttf", 19)
hfont = ImageFont.truetype("/usr/share/fonts/truetype/english/Carlito-Bold.ttf", 17)

cells = []
for label, old, new, real in rows:
    imgs = []
    for im in (old, new, real):
        w, h = im.size
        scale = COLW / w
        imgs.append(im.resize((COLW, int(h * scale)), Image.LANCZOS))
    cells.append((label, imgs))

rowh = [max(im.size[1] for im in imgs) for _, imgs in cells]
W = PAD * 2 + COLW * 3 + GAP * 2
H = HDR + sum(LABELH + rh + GAP for rh in rowh) + 8
sheet = Image.new("RGB", (W, H), "white")
draw = ImageDraw.Draw(sheet)

headers = ["BEFORE (accepted build)", "AFTER (phase 8)", "REAL WPH11/01"]
x0 = PAD
for i, htext in enumerate(headers):
    x = PAD + i * (COLW + GAP)
    if i == 1:
        draw.rectangle([x - 4, 0, x + COLW + 4, HDR], fill=(224, 240, 248))
    draw.text((x + 4, 3), htext, font=hfont, fill=(20, 40, 60) if i == 1 else (90, 90, 90))

y = HDR + 6
for (label, imgs), rh in zip(cells, rowh):
    draw.text((PAD + 2, y + 2), label, font=font, fill=(15, 15, 15))
    y += LABELH
    for i, im in enumerate(imgs):
        x = PAD + i * (COLW + GAP)
        if i == 1:
            draw.rectangle([x - 2, y - 2, x + COLW + 2, y + rh + 2], outline=(80, 140, 180), width=2)
        sheet.paste(im, (x, y))
    y += rh + GAP

draw.text((PAD, H - 8), "Quanta WPH11 — Phase 8 typography evidence — before / after / real", font=hfont, fill=(120, 120, 120))
sheet.save("/home/z/my-project/download/Phase8-Evidence.png")
print("wrote Phase8-Evidence.png", sheet.size)
