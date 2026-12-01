#!/usr/bin/env python3
"""Merge Phase 7 readiness cover + body into the final report PDF."""
from pypdf import PdfReader, PdfWriter

A4_W, A4_H = 595.28, 841.89

def normalize_page_to_a4(page):
    box = page.mediabox
    w, h = float(box.width), float(box.height)
    if abs(w - A4_W) > 0.3 or abs(h - A4_H) > 0.3:
        page.scale_to(A4_W, A4_H)
    return page

writer = PdfWriter()
cover_page = PdfReader("/tmp/phase7_cover.pdf").pages[0]
writer.add_page(normalize_page_to_a4(cover_page))
for page in PdfReader("/tmp/phase7_readiness_body.pdf").pages:
    writer.add_page(normalize_page_to_a4(page))
writer.add_metadata({
    "/Title": "Quanta Phase 7 Readiness Report",
    "/Author": "Z.ai",
    "/Creator": "Z.ai",
    "/Subject": "Robustness and readiness proof for the WPH11 topical paper engine",
})
out = "/home/z/my-project/download/Phase7-Readiness-Report.pdf"
with open(out, "wb") as f:
    writer.write(f)
print("merged:", out, "pages:", 1 + len(PdfReader("/tmp/phase7_readiness_body.pdf").pages))
