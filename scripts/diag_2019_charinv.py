#!/usr/bin/env python3
"""Complete char inventory of garbled spans (those containing C0 control chars)
across the 2019 WPH12 QPs + MS, with the +29 decode; flag any char that does
not map cleanly. Also lists the context of non-ASCII chars in garbled spans."""
import fitz
from collections import Counter

files = [
    "/home/z/my-project/pipeline/sources/IAL/physics/U2/2019-jun/qp.pdf",
    "/home/z/my-project/pipeline/sources/IAL/physics/U2/2019-oct/qp.pdf",
    "/home/z/my-project/pipeline/sources/IAL/physics/U2/2019-jun/ms.pdf",
    "/home/z/my-project/pipeline/sources/IAL/physics/U2/2019-oct/ms.pdf",
]

inv = Counter()
nonascii_ctx = []
for path in files:
    doc = fitz.open(path)
    for pno in range(doc.page_count):
        for blk in doc[pno].get_text("rawdict")["blocks"]:
            if blk.get("type", 0) != 0:
                continue
            for line in blk.get("lines", []):
                for span in line.get("spans", []):
                    chars = [c["c"] for c in span.get("chars", [])]
                    raw = "".join(chars)
                    if not raw or not any(0x00 < ord(c) < 0x20 for c in raw):
                        continue
                    for c in raw:
                        inv[ord(c)] += 1
                    for i, c in enumerate(raw):
                        if ord(c) > 0x7E:
                            nonascii_ctx.append((path.split("/")[-2],
                                                 raw[max(0, i-25):i+25]))

print("char inventory of garbled spans (code, count, +29 decode):")
for code, n in sorted(inv.items()):
    dec = chr(code + 29) if code + 29 <= 0x7E else "(n/a)"
    printable = "OK" if 0x20 <= code + 29 <= 0x7E else ("CTRL" if code < 0x20 else "HIGH")
    print(f"  0x{code:02X} {chr(code)!r:6s} n={n:5d}  dec={dec!r:6s}  {printable}")

print(f"\nnon-ASCII (>{0x7E:#x}) chars inside garbled spans: {len(nonascii_ctx)}")
seen = set()
for sess, ctx in nonascii_ctx[:20]:
    if ctx in seen:
        continue
    seen.add(ctx)
    print(f"  [{sess}] ...{ctx!r}...")
