#!/usr/bin/env python3
"""Find TimesNewRoman spans in 2019 QPs that have NO control chars and NO
lowercase letters — potential garbled-without-space spans vs normal caps.
Also try to identify the garbled font subset by xref."""
import fitz

for path in ("/home/z/my-project/pipeline/sources/IAL/physics/U2/2019-jun/qp.pdf",
             "/home/z/my-project/pipeline/sources/IAL/physics/U2/2019-oct/qp.pdf"):
    doc = fitz.open(path)
    print(f"== {path.split('/')[-3]} ==")
    suspect = []
    for pno in range(doc.page_count):
        for blk in doc[pno].get_text("rawdict")["blocks"]:
            if blk["type"] != 0:
                continue
            for line in blk["lines"]:
                for span in line["spans"]:
                    t = "".join(ch["c"] for ch in span.get("chars", []))
                    if not t.strip() or not span["font"].startswith("Times"):
                        continue
                    if any(0x00 < ord(c) < 0x20 for c in t):
                        continue  # garbled-with-ctrl, already detected
                    if any(c.islower() for c in t):
                        continue  # has lowercase -> normal
                    if len(t.strip()) >= 3 and not t.strip().isdigit():
                        dec = "".join(
                            chr(ord(c) + 29) if 0x21 <= ord(c) <= 0x7A and ord(c) + 29 <= 0x7E else c
                            for c in t)
                        suspect.append((pno, span["font"], t, dec))
    print(f"  suspect spans (no ctrl, no lower, len>=3): {len(suspect)}")
    for pno, f, t, dec in suspect[:40]:
        print(f"    p{pno:2d} [{f}] {t!r:50s} dec-> {dec!r}")
    print()

    # font subsets per doc
    fonts = {}
    for pno in range(doc.page_count):
        for xref, ext, ftype, basefont, name, enc, _ in doc[pno].get_fonts(full=True):
            fonts.setdefault(basefont, set()).add((xref, name, enc))
    for bf, xs in sorted(fonts.items()):
        if "TimesNewRomanPSMT" in bf:
            print(f"  {bf}: {sorted(xs)}")
    print()
