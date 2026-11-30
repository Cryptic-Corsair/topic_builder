#!/usr/bin/env python3
"""Phase 5 — measurement pass 5: global invariants (marks, totals, bullets), full p10/p14/p9."""
import fitz, re, collections, statistics

REAL = "upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf"
doc = fitz.open(REAL)

def spans_of(page):
    out = []
    for b in page.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                out.append(s)
    return out

# ---- global: per-point (n) marks in the answer column (regular, before c2)
#           row totals (bold) and 'Total for question' rows
pp_x, tot_x, tot_lab_x, tot_val_x = [], [], [], []
bullets, texts, labels, answer_x = [], [], [], []
leadings = []
for pno in range(5, 18):
    spans = spans_of(doc[pno])
    for i, s in enumerate(spans):
        t = s["text"].strip()
        x, y = round(s["origin"][0], 1), round(s["origin"][1], 1)
        f = s["font"]
        if re.fullmatch(r"\(\d\)", t):
            if "Bold" in f:
                # bold (n) — row total (in the mark column, x > 495) or MCQ (1)
                if x > 495: tot_x.append((pno + 1, x, t))
            else:
                pp_x.append((pno + 1, x, t))
        if t.startswith("Total for question"):
            tot_lab_x.append((pno + 1, x, t))
            # find the value span on same y
            for s2 in spans:
                if abs(s2["origin"][1] - s["origin"][1]) < 2 and s2 is not s and s2["text"].strip().isdigit():
                    tot_val_x.append((pno + 1, round(s2["origin"][0], 1), round((s2["bbox"][0] + s2["bbox"][2]) / 2, 1), s2["text"].strip()))
        if t == "\u2022" or f == "SymbolMT" and t == "\u2022":
            bullets.append((pno + 1, x))
        if t.startswith("Laminar") or t.startswith("Point at which"):
            texts.append((pno + 1, x))
        if re.match(r"^\d+\([a-z]\)", t) and "Bold" in f:
            labels.append((pno + 1, x))
    # leading between consecutive text lines in answer col
    ys = sorted(set(round(s["origin"][1], 1) for s in spans if 96 < s["origin"][0] < 480 and s["text"].strip()))
    for a, b in zip(ys, ys[1:]):
        leadings.append(round(b - a, 1))

print("per-point (n) regular marks x0 (page, x):", pp_x)
print("\nrow totals bold (n) x0 (page, x, txt):", tot_x)
print("\n'Total for question' label x:", tot_lab_x)
print("\ntotal row value (page, x0, cx, val):", tot_val_x)
print("\nlabel x:", sorted(set(x for _, x in labels)))
print("bullet x:", sorted(set(x for _, x in bullets)))
print("point text x:", sorted(set(x for _, x in texts)))
print("\nleading histogram:", collections.Counter(leadings).most_common(8))

# MCQ distractor pitch + blank line (p6)
print("\n===== p6 MCQ rows — line y's in answer col =====")
ys = sorted(set(round(s["origin"][1], 1) for s in spans_of(doc[5]) if s["origin"][0] > 95 and s["text"].strip()))
print(ys)

# ---- full p10 lower half (QWC structure + IC list)
print("\n===== page 10 spans y>250 =====")
for s in sorted(spans_of(doc[9]), key=lambda s: (round(s["origin"][1], 1), s["origin"][0])):
    if s["origin"][1] > 250 and s["text"].strip():
        print(f"  y={round(s['origin'][1],1):>6} x={round(s['origin'][0],1):>6} sz={round(s['size'],2):>5} font={s['font'][:24]:<24} '{s['text'].rstrip()[:75]}'")
