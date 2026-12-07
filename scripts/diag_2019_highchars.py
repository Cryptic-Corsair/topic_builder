#!/usr/bin/env python3
"""Locate garbled spans containing the high chars (í, ȍ, ȝ, ʌ, \x9f, ¶) and
render crops of those regions so we can see the real glyphs; also dump the
0x20-space spans with char widths."""
import fitz

targets = {0xED, 0x20D, 0x21C, 0x21D, 0x28C, 0x9F, 0xB6}
doc = fitz.open("/home/z/my-project/pipeline/sources/IAL/physics/U2/2019-jun/qp.pdf")
doc2 = fitz.open("/home/z/my-project/pipeline/sources/IAL/physics/U2/2019-oct/qp.pdf")

out_dir = "/tmp/render2019"


def scan(doc, tag):
    hits = []
    for pno in range(doc.page_count):
        for blk in doc[pno].get_text("rawdict")["blocks"]:
            if blk.get("type", 0) != 0:
                continue
            for line in blk.get("lines", []):
                for span in line.get("spans", []):
                    chars = span.get("chars", [])
                    raw = "".join(c["c"] for c in chars)
                    if not raw or not any(0x00 < ord(c) < 0x20 for c in raw):
                        continue
                    codes = {ord(c) for c in raw}
                    if codes & targets:
                        hits.append((pno, span, raw, chars))
    for pno, span, raw, chars in hits:
        print(f"[{tag}] p{pno} bbox={[round(v, 1) for v in span['bbox']]} "
              f"raw={raw[:80]!r}")
        widths = [(c['c'], round(c['bbox'][2] - c['bbox'][0], 1)) for c in chars]
        odd = [(c, w) for c, w in widths if ord(c) in targets or ord(c) == 0x20]
        print(f"    target/0x20 char widths: {odd}")
        for code in sorted({ord(c) for c in raw} & targets):
            ctx = raw[max(0, next(i for i, c in enumerate(raw) if ord(c) == code) - 30):
                      next(i for i, c in enumerate(raw) if ord(c) == code) + 10]
            print(f"    0x{code:X} ctx: {ctx!r}")
    return hits


h1 = scan(doc, "jun")
h2 = scan(doc2, "oct")

# render crops for the first few hits of each
import os
os.makedirs(out_dir, exist_ok=True)
for tag, d, hits in (("jun", doc, h1), ("oct", doc2, h2)):
    for i, (pno, span, raw, chars) in enumerate(hits[:3]):
        p = d[pno]
        r = fitz.Rect(span["bbox"])
        r = fitz.Rect(r.x0 - 40, r.y0 - 10, min(r.x1 + 120, p.rect.x1), r.y1 + 10)
        pix = p.get_pixmap(clip=r, dpi=110)
        path = f"{out_dir}/{tag}-{i}-p{pno}.png"
        pix.save(path)
        print(f"saved {path}")
