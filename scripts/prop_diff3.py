"""Deep pitch audit: answer-dot rows, paragraph rules, question spacing.
REAL WPH11 Jan-2023 vs OUR topical export.
"""
import fitz

REAL = "upload/wph11-01-que-20230111.pdf"
OURS = "upload/WPH11-Topical-Paper (3).pdf"

def lines_of(doc, pno, y_min=0, y_max=1000):
    out = []
    d = doc[pno].get_text("dict")
    for b in d["blocks"]:
        for l in b.get("lines", []):
            spans = [s for s in l["spans"] if s["text"].strip()]
            if not spans:
                continue
            # line baseline = the dominant (mode) origin among spans, use max count
            from collections import Counter
            origins = Counter(round(s["origin"][1], 1) for s in spans)
            base = origins.most_common(1)[0][0]
            x0 = min(s["bbox"][0] for s in spans)
            x1 = max(s["bbox"][2] for s in spans)
            txt = "".join(s["text"] for s in spans)
            sz = max(s["size"] for s in spans)
            fnt = spans[0]["font"]
            if y_min <= base <= y_max:
                out.append((base, round(x0,1), round(x1,1), round(sz,1), fnt[:24], txt))
    out.sort()
    return out

def dump(label, doc, pno, y_min, y_max, note="", squeeze_dots=True):
    print(f"\n===== {label} p{pno+1} [{y_min}..{y_max}] {note} =====")
    prev = None
    for (y, x0, x1, sz, fnt, txt) in lines_of(doc, pno, y_min, y_max):
        t = txt.strip()
        is_dots = set(t.replace(" ", "")) <= {".", "\u2009"} and len(t) > 4
        if is_dots and squeeze_dots:
            pitch = f" d={y-prev:5.1f}" if prev is not None else "        "
            print(f" y={y:6.1f}{pitch} x=[{x0:6.1f}..{x1:6.1f}] {sz:4.1f} {fnt:24s} <DOTROW n={len(t.replace(' ',''))}>")
        else:
            pitch = f" d={y-prev:5.1f}" if prev is not None else "        "
            print(f" y={y:6.1f}{pitch} x=[{x0:6.1f}..{x1:6.1f}] {sz:4.1f} {fnt:24s} {t[:66]!r}")
        prev = y

real = fitz.open(REAL)
ours = fitz.open(OURS)

# REAL Q11 full question: stem -> dots -> result line -> mark line -> next stem
dump("REAL", real, 8, 100, 680, "Q11 stone off cliff (3 marks)")
# REAL Q12(a) and (b): part labels, dots after parts
dump("REAL", real, 9, 80, 420, "Q12 falling ball (4+2 marks)")
# REAL Q13 a(i), a(ii): sub-part labels with (2)/(1)
dump("REAL", real, 11, 80, 330, "Q13 builder (2+1 marks)")

# OUR stone question p13 and our boat question p10
dump("OURS", ours, 12, 40, 420, "our stone (3 marks)")
dump("OURS", ours, 9, 60, 500, "our boat question")
