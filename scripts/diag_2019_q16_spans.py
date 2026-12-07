#!/usr/bin/env python3
"""Dump every span in the Q16 region of wph12-2019-jun QP page 14 (0-based 13)
with the +29 decode applied, plus a rendered crop for visual comparison."""
import fitz

doc = fitz.open("/home/z/my-project/pipeline/sources/IAL/physics/U2/2019-jun/qp.pdf")
page = doc[13]
print("page rect:", page.rect)

rows = []
for blk in page.get_text("rawdict")["blocks"]:
    if blk["type"] != 0:
        continue
    for line in blk["lines"]:
        for span in line["spans"]:
            t = "".join(ch["c"] for ch in span.get("chars", []))
            if not t.strip():
                continue
            x0, y0, x1, y1 = span["bbox"]
            dec = "".join(
                chr(ord(c) + 29) if 0x01 <= ord(c) <= 0x7A and ord(c) + 29 <= 0x7E else c
                for c in t)
            rows.append((round(y0, 1), round(x0, 1), span["font"], round(span["size"], 1),
                         repr(t)[:70], repr(dec)[:70]))

rows.sort()
for r in rows:
    print(f"y={r[0]:7.1f} x={r[1]:6.1f} {r[2][:24]:24s} sz={r[3]:4.1f}  {r[4]!s:72s} -> {r[5]}")
