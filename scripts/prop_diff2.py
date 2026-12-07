"""Precise baseline-level comparison: real WPH11/01 (Jan 2023) vs our export.
Compares: leading, margins, option positions, dot-row pitch, answer-area heights.
"""
import fitz

REAL = "upload/wph11-01-que-20230111.pdf"
OURS = "upload/WPH11-Topical-Paper (3).pdf"

def lines_of(doc, pno, y_min=0, y_max=1000):
    """Return per-line: (baseline_y, x0, x1, size, font, text) using span origins."""
    out = []
    d = doc[pno].get_text("dict")
    for b in d["blocks"]:
        for l in b.get("lines", []):
            spans = [s for s in l["spans"] if s["text"].strip()]
            if not spans:
                continue
            base = min(s["origin"][1] for s in spans)
            x0 = min(s["bbox"][0] for s in spans)
            x1 = max(s["bbox"][2] for s in spans)
            txt = "".join(s["text"] for s in spans)
            sz = max(s["size"] for s in spans)
            fnt = spans[0]["font"]
            if y_min <= base <= y_max:
                out.append((round(base,1), round(x0,1), round(x1,1), round(sz,1), fnt[:26], txt))
    out.sort()
    return out

def dump(label, doc, pno, y_min, y_max, note=""):
    print(f"\n===== {label} p{pno+1} [{y_min}..{y_max}] {note} =====")
    prev = None
    for (y, x0, x1, sz, fnt, txt) in lines_of(doc, pno, y_min, y_max):
        pitch = f" d={y-prev:5.1f}" if prev is not None else "        "
        prev = y
        print(f" y={y:6.1f}{pitch} x=[{x0:6.1f}..{x1:6.1f}] {sz:4.1f} {fnt:26s} {txt[:74]!r}")

real = fitz.open(REAL)
ours = fitz.open(OURS)

# --- Section A MCQ block: real Q2 (= our Q1) and our Q1
dump("REAL", real, 1, 250, 400, "Q2 gravitational field strength")
dump("OURS", ours, 1, 130, 300, "Q1 gravitational field strength")

# --- Section A intro block
dump("REAL", real, 1, 50, 130, "SECTION A header")
dump("OURS", ours, 1, 50, 130, "SECTION A header")

# --- Section B question with answer dots: real Q11 (stone off cliff, 3 marks)
dump("REAL", real, 8, 90, 250, "Q11 stone off cliff")
# our stone question: p13 y~40..
dump("OURS", ours, 12, 40, 260, "our stone question")
