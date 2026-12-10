"""measure_rows.py — measure the REAL booklet's answer-space geometry:
row pitch, rows per mark, answer-space extents, page fill, and whether
answer spaces ever cross page breaks.

Reads the staged June-2022 WPH11 QP (P70968A-class source) with fitz.
"""
import re
import sys
import fitz

PDF = "/home/z/my-project/pipeline/sources/IAL/physics/U1/2022-jun/wph11-01-que-2022-jun.pdf"

def rows_of(page):
    """cluster text spans into visual rows: (y0, y1, x0, x1, text)"""
    out = []
    d = page.get_text("dict")
    for b in d["blocks"]:
        if b.get("type") != 0:
            continue
        for l in b["lines"]:
            txt = "".join(s["text"] for s in l["spans"]).strip()
            if not txt:
                continue
            x0 = min(s["bbox"][0] for s in l["spans"])
            x1 = max(s["bbox"][2] for s in l["spans"])
            y0 = min(s["bbox"][1] for s in l["spans"])
            y1 = max(s["bbox"][3] for s in l["spans"])
            out.append((round(y0, 1), round(y1, 1), round(x0, 1), round(x1, 1), txt))
    out.sort()
    return out

def main():
    doc = fitz.open(PDF)
    print(f"pages: {doc.page_count}")
    dot_rows = []   # (page, y)
    for pno in range(doc.page_count):
        page = doc[pno]
        for (y0, y1, x0, x1, txt) in rows_of(page):
            # a dotted answer row: mostly dots/spaces
            compact = re.sub(r"[\s.·]", "", txt)
            if len(compact) <= 3 and txt.count(".") >= 20:
                dot_rows.append((pno, y0))
    # pitch: consecutive dot rows on the same page
    pitches = []
    for i in range(1, len(dot_rows)):
        p0, y0 = dot_rows[i - 1]
        p1, y1 = dot_rows[i]
        if p0 == p1 and 10 < (y1 - y0) < 40:
            pitches.append(round(y1 - y0, 1))
    from collections import Counter
    print("dot-row pitch histogram (top 8):", Counter(pitches).most_common(8))

    # rows per page + fill: last dot row y vs page height
    print("\nper-page dot rows (page: count, first..last y):")
    for pno in range(doc.page_count):
        ys = [y for (p, y) in dot_rows if p == pno]
        if ys:
            print(f"  p{pno+1}: {len(ys)} rows, y {min(ys):.0f}..{max(ys):.0f}")

    # Q16 region: pages 18-19 (0-based 17-18) — text map
    for pno in (17, 18):
        page = doc[pno]
        print(f"\n== page {pno+1} text rows ==")
        for (y0, y1, x0, x1, txt) in rows_of(page):
            if y0 < 60 or y0 > 800:
                continue
            kind = "DOTS" if (txt.count(".") >= 20 and len(re.sub(r'[\s.]', '', txt)) <= 3) else "text"
            print(f"  y={y0:6.1f} x={x0:6.1f} {kind:4s} {txt[:70]!r}")

if __name__ == "__main__":
    main()
