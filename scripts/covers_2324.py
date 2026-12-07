#!/usr/bin/env python3
"""Contact sheet of the 12 newly banked WPH12 2023-2024 covers (QP+MS),
for visual inspection before ingestion. 6 rows x 2 cols (qp|ms per session).
"""
import fitz
from pathlib import Path

SRC = Path("/home/z/my-project/pipeline/sources/IAL/physics/U2")
SESSIONS = ["2023-jan", "2023-jun", "2023-oct",
            "2024-jan", "2024-jun", "2024-oct"]
OUT = Path("/home/z/my-project/download/wph12-2324-covers.png")

COL_W, ROW_H, PAD = 300, 424, 8
doc = fitz.open()  # empty holder; render pixmaps directly instead

import PIL.Image as I

tiles = []
for s in SESSIONS:
    for kind in ("qp", "ms"):
        with fitz.open(SRC / s / f"{kind}.pdf") as d:
            pix = d[0].get_pixmap(matrix=fitz.Matrix(0.42, 0.42))
            img = I.frombytes("RGB", (pix.width, pix.height), pix.samples)
            tiles.append((s, kind, img))

w = COL_W * 2 + PAD * 3
h = ROW_H * len(SESSIONS) + PAD * (len(SESSIONS) + 1)
sheet = I.new("RGB", (w, h), "#888")
for idx, (s, kind, img) in enumerate(tiles):
    r, c = divmod(idx, 2)
    sheet.paste(img, (PAD + c * (COL_W + PAD), PAD + r * (ROW_H + PAD)))
sheet.save(OUT)
print("saved", OUT, sheet.size)
