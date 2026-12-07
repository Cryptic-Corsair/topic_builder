#!/usr/bin/env python3
"""Render real QP pages to PNG for visual comparison."""
import fitz

jobs = [
    ("pipeline/sources/IAL/physics/U1/2025-jun/qp.pdf", [8], "real-2025jun-p9"),
    ("pipeline/sources/IAL/physics/U1/2020-jan/qp.pdf", [10, 11, 12], "real-2020jan"),
]
for path, pages, prefix in jobs:
    doc = fitz.open(path)
    for pno in pages:
        page = doc[pno]
        pix = page.get_pixmap(dpi=110)
        out = f"/home/z/my-project/tool-results/shots-p5/{prefix}-p{pno+1}.png"
        pix.save(out)
        print("saved", out)
