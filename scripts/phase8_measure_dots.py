#!/usr/bin/env python3
"""Phase 8 pre-measurement: dotted answer-line extents + MCQ geometry
in the generated sample vs the real WPH11 sources."""
import pymupdf, statistics

def line_extents(doc, pages):
    """Collect dotted line x-extents: rows of many '.' glyphs or dotted strokes."""
    rows = {}
    for pno in pages:
        page = doc[pno]
        d = page.get_text("rawdict")
        # collect spans of periods
        dotrows = {}
        for block in d["blocks"]:
            for line in block.get("lines", []):
                for span in line["spans"]:
                    txt = "".join(ch["c"] for ch in span.get("chars", []))
                    if txt and txt.count(".") > 0.8 * len(txt) and len(txt) >= 20:
                        x0, y0, x1, y1 = span["bbox"]
                        key = round(y0, 0)
                        dotrows.setdefault(key, []).append((x0, x1, len(txt)))
        for y, spans in dotrows.items():
            x0 = min(s[0] for s in spans); x1 = max(s[1] for s in spans)
            rows.setdefault(pno, []).append((y, x0, x1, sum(s[2] for s in spans)))
    return rows

print("=" * 70)
print("GENERATED Sample-WPH11-Topical-Paper.pdf — dotted rows")
gen = pymupdf.open("/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf")
rows = line_extents(gen, range(1, min(12, len(gen))))
for pno in sorted(rows):
    for y, x0, x1, n in rows[pno]:
        print(f"  p{pno+1:2d} y={y:6.1f}  x {x0:6.1f} → {x1:6.1f}  (w={x1-x0:5.1f}, {n} dots)")
if not rows:
    print("  (no dotted rows found)")

print()
print("=" * 70)
print("REAL qp-2024-jan.pdf — dotted rows (reference)")
real = pymupdf.open("/home/z/my-project/pipeline/sources/qp-2024-jan.pdf")
pages = range(0, min(10, len(real)))
rows = line_extents(real, pages)
allw = []
for pno in sorted(rows):
    for y, x0, x1, n in rows[pno]:
        print(f"  p{pno+1:2d} y={y:6.1f}  x {x0:6.1f} → {x1:6.1f}  (w={x1-x0:5.1f}, {n} dots)")
        allw.append(x1)
if rows:
    print(f"  dot-row right-edge stats: min={min(allw):.1f} max={max(allw):.1f} median={statistics.median(allw):.1f}")
else:
    print("  (no dotted rows found via rawdict — checking drawings)")

# Also check vector drawings for dotted lines in the real paper
if not rows:
    for pno in [1, 2, 3]:
        page = real[pno]
        for dr in page.get_drawings():
            if dr.get("dashes") and dr["dashes"] not in ("[] 0", None, ""):
                r = dr["rect"]
                print(f"  p{pno+1} dashed stroke {r.x0:.1f},{r.y0:.1f} → {r.x1:.1f},{r.y1:.1f} dash={dr['dashes']}")
