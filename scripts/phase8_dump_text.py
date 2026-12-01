#!/usr/bin/env python3
"""Extract text of specific pages to inspect MCQ structure: table MCQ + fraction MCQ."""
import pymupdf

def dump(path, pages, label):
    doc = pymupdf.open(path)
    print("=" * 72)
    print(label)
    for pno in pages:
        if pno >= len(doc): break
        print(f"--- page {pno+1} ---")
        print(doc[pno].get_text("text")[:2200])
    doc.close()

dump("/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf", [1, 2, 3], "GENERATED pages 2-4")
