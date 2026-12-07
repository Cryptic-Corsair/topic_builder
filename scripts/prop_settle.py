"""Settle disputed constants across ALL real WPH11 sources.
1) stem first-line text x (after number)
2) MCQ option first text glyph x
3) text column right edges via wrap constraints (stems + context)
4) checkbox geometry
5) dot-row ink comparison
"""
import fitz, re, glob
from collections import Counter

SOURCES = {
    "jan-2023": "upload/wph11-01-que-20230111.pdf",
    "jun-2022": "pipeline/sources/IAL/physics/U1/2022-jun/qp.pdf",
    "jan-2024": "pipeline/sources/IAL/physics/U1/2024-jan/qp.pdf",
    "jun-2025": "pipeline/sources/IAL/physics/U1/2025-jun/qp.pdf",
    "jun-2021": "pipeline/sources/IAL/physics/U1/2021-jun/qp.pdf",
}

def lines_of(doc, pno):
    out = []
    d = doc[pno].get_text("dict")
    for b in d["blocks"]:
        for l in b.get("lines", []):
            spans = [s for s in l["spans"] if s["text"].strip()]
            if not spans:
                continue
            origins = Counter(round(s["origin"][1], 1) for s in spans)
            base = origins.most_common(1)[0][0]
            # spans sorted by x
            spans.sort(key=lambda s: s["bbox"][0])
            out.append((pno, base, spans))
    out.sort(key=lambda r: (r[0], r[1]))
    return out

def second_glyph_x(spans):
    """x of the span after the leading number/letter span."""
    if len(spans) >= 2:
        return round(spans[1]["bbox"][0], 1)
    return None

for label, path in SOURCES.items():
    doc = fitz.open(path)
    stem_tx, opt_tx, opt_letter = [], [], []
    for p in range(len(doc)):
        for (pno, base, spans) in lines_of(doc, p):
            t0 = spans[0]["text"]
            # stems: line begins with digits + tab
            if re.match(r"^\d{1,2}[\t\s]", t0) and spans[0]["bbox"][0] < 45:
                x = second_glyph_x(spans)
                if x is not None and len(t0) > 4:
                    stem_tx.append((x, t0[:20]))
            # MCQ options: letter at 86.5
            if re.match(r"^[A-D][\t\s]", t0) and 85 <= spans[0]["bbox"][0] <= 88:
                x = second_glyph_x(spans)
                if x is not None:
                    opt_tx.append(x)
                    opt_letter.append(round(spans[0]["bbox"][0], 1))
    sc = Counter(x for x, _ in stem_tx)
    oc = Counter(opt_tx)
    print(f"\n=== {label}")
    print(f"  stem text x (2nd span): {dict(sorted(sc.items()))}")
    print(f"  option text x: {dict(sorted(oc.items()))}  letter x: {set(opt_letter)}")
    doc.close()
