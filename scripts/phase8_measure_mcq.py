#!/usr/bin/env python3
"""Phase 8 pre-measurement: MCQ geometry + question text layout
in real WPH11 sources vs the generated sample."""
import pymupdf, re, statistics

def spans(page):
    d = page.get_text("dict")
    out = []
    for b in d["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                out.append((s["bbox"], s["text"], s["font"], round(s["size"], 1), l["bbox"]))
    return out

def measure_mcq(path, label, pages):
    doc = pymupdf.open(path)
    print("=" * 72)
    print(f"{label} — MCQ option geometry (box/letter/text x, pitch, baseline)")
    for pno in pages:
        page = doc[pno]
        ss = spans(page)
        # option letters: standalone A B C D bold spans
        letters = [(bb, t) for bb, t, f, sz, lb in ss if re.fullmatch(r"[ABCD]", t.strip()) and sz <= 13]
        # option text: spans just right of letters
        for bb, t in letters:
            lx = bb[0]
            # find nearest span to the right on overlapping y
            cands = [(s[0][0], s[1]) for s in ss
                     if s[0][0] > lx + 2 and not (s[0][3] < bb[1] or s[0][1] > bb[3]) and s[1].strip()]
            cands.sort()
            txt = cands[0][1][:28] if cands else ""
            tx = cands[0][0] if cands else 0
            print(f"  p{pno+1} letter '{t}' x={lx:6.1f} y={bb[1]:6.1f} textx={tx:6.1f}  | {txt}")
        # rects = checkboxes
        rects = [dr["rect"] for dr in page.get_drawings() if dr["rect"].width < 12 and dr["rect"].height < 12 and dr["rect"].width > 4]
        for r in rects[:12]:
            print(f"  p{pno+1} box rect x={r.x0:6.1f} y={r.y0:6.1f} w={r.width:4.1f} h={r.height:4.1f}")
    doc.close()

# real paper section A: find pages with MCQs (letters A-D bold + small boxes)
real = "/home/z/my-project/pipeline/sources/qp-2024-jan.pdf"
measure_mcq(real, "REAL qp-2024-jan", [2, 3])
print()
measure_mcq("/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf", "GENERATED sample", [1, 2])

# ---- question number to text gap ----
print("=" * 72)
print("Question number → first text x (hanging indent convention)")
for name, path, pages in [("REAL 2024-jan", real, range(4, 12)),
                          ("GENERATED", "/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf", range(2, 12))]:
    doc = pymupdf.open(path)
    gaps = []
    for pno in pages:
        if pno >= len(doc): break
        ss = spans(doc[pno])
        # question numbers: standalone 1-2 digit spans at left margin
        for bb, t, f, sz, lb in ss:
            if re.fullmatch(r"\d{1,2}|\*\d{1,2}", t.strip()) and bb[0] < 60 and 11 <= sz <= 13:
                numx, numy = bb[0], bb[1]
                cands = [(s[0][0], s[1][:30]) for s in ss
                         if s[0][0] > numx + 1 and abs(s[0][1] - numy) < 3 and s[1].strip() and not re.fullmatch(r"[\d\*]+", s[1].strip())]
                if cands:
                    cands.sort()
                    gaps.append((pno + 1, t.strip(), round(cands[0][0], 1)))
    print(f"  {name}: " + "; ".join(f"p{p} Q{q}→{x}" for p, q, x in gaps[:14]))
    if gaps:
        xs = [g[2] for g in gaps]
        print(f"    text-x stats: min={min(xs)} max={max(xs)} median={statistics.median(xs)}")
    doc.close()
