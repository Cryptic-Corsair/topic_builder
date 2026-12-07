"""Extract the complete typographic rule set from REAL Pearson booklets and OUR export.
Outputs a rules table for direct comparison.
"""
import fitz, re
from collections import Counter

REAL = "upload/wph11-01-que-20230111.pdf"
JUN22 = "pipeline/sources/IAL/physics/U1/2022-jun/qp.pdf"
OURS = "upload/WPH11-Topical-Paper (3).pdf"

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
            x0 = min(s["bbox"][0] for s in spans)
            x1 = max(s["bbox"][2] for s in spans)
            txt = "".join(s["text"] for s in spans)
            bold = any("Bold" in s["font"] for s in spans)
            sz = max(s["size"] for s in spans)
            out.append((pno, base, round(x0,1), round(x1,1), sz, bold, txt))
    out.sort(key=lambda r: (r[0], r[1]))
    return out

def rules(doc, label):
    L = []
    for p in range(len(doc)):
        L += lines_of(doc, p)

    stems = [r for r in L if re.match(r"^\d{1,2}[\s\t]", r[6]) and r[1] > 60]
    mcq_marks = [r for r in L if re.match(r"^\(Total for Question \d+ = \d+ mark", r[6])]
    print(f"\n########## {label} ##########")

    # 1) stem text x after the number (via second span if any)
    print("\n-- stems: page, stem baseline, x0, x1")
    for r in stems[:24]:
        print(f"   p{r[0]+1:<3} y={r[1]:6.1f} x=[{r[2]:6.1f}..{r[3]:6.1f}] bold={r[5]} {r[6][:58]!r}")

    # 2) MCQ option letter/text x + stem->A gap
    print("\n-- MCQ options (letter x, text x) and stem->optA / mark->stem gaps")
    opts = [r for r in L if re.match(r"^[A-D][\s\t]\s*\S", r[6]) and 80 <= r[2] <= 90]
    for r in opts[:20]:
        print(f"   p{r[0]+1:<3} y={r[1]:6.1f} x0={r[2]:6.1f} {r[6][:52]!r}")

    # mark -> next stem on same page
    by_page = {}
    for r in L:
        by_page.setdefault(r[0], []).append(r)
    gaps_ms = []
    for r in mcq_marks:
        page = by_page[r[0]]
        nxt = [q for q in page if q[1] > r[1] + 5 and re.match(r"^\d{1,2}[\s\t]", q[6])]
        if nxt:
            gaps_ms.append(round(nxt[0][1] - r[1], 1))
    print(f"   mark->next-stem gaps (same page): {gaps_ms}")

    # stem->first option gap
    gaps_sa = []
    for s in stems:
        page = by_page[s[0]]
        nxt = [q for q in page if q[1] > s[1] + 5 and re.match(r"^[A-D][\s\t]", q[6]) and 80 <= q[2] <= 90]
        if nxt and nxt[0][1] - s[1] < 40:
            gaps_sa.append(round(nxt[0][1] - s[1], 1))
    print(f"   stem->optionA gaps: {sorted(set(gaps_sa))}")

    # 3) dot rows: pitch, extent
    dots = [r for r in L if set(r[6].replace(" ", "")) <= {".", "\u2009", "\xa0"} and len(r[6]) > 20]
    if dots:
        pitches = [round(dots[i+1][1]-dots[i][1],1) for i in range(len(dots)-1)
                   if dots[i+1][0]==dots[i][0] and 10 < dots[i+1][1]-dots[i][1] < 40]
        print(f"\n-- dot rows: n={len(dots)} x=[{min(d[2] for d in dots)}..{max(d[3] for d in dots)}] "
              f"pitch median={sorted(pitches)[len(pitches)//2] if pitches else None} sizes={set(d[4] for d in dots)}")

    # 4) last dot -> result / mark ; result -> mark ; question gaps
    print("\n-- spacing: lastdot->mark, result->mark, mark->nextSTEM (Section B)")
    res = [r for r in L if re.search(r"=\s*\.{6,}", r[6])]
    gaps_dm, gaps_rm, gaps_q = [], [], []
    for r in mcq_marks:
        page = by_page[r[0]]
        above = [q for q in page if q[1] < r[1] - 5]
        if not above: continue
        prev = above[-1]
        d = round(r[1] - prev[1], 1)
        if re.search(r"=\s*\.{6,}", prev[6]): gaps_rm.append(d)
        elif set(prev[6].replace(" ", "")) <= {".", "\u2009", "\xa0"}: gaps_dm.append(d)
    for r in mcq_marks:
        page = by_page[r[0]]
        nxt = [q for q in page if q[1] > r[1] + 5 and re.match(r"^\d{1,2}[\s\t]", q[6]) and q[2] < 50]
        if nxt: gaps_q.append(round(nxt[0][1] - r[1], 1))
    print(f"   last-dot->mark: {gaps_dm}")
    print(f"   result->mark: {gaps_rm}")
    print(f"   mark->next-stem (SecB): {gaps_q}")

    # 5) part labels + sub parts x
    print("\n-- part/sub-part label lines")
    parts = [r for r in L if re.match(r"^\([a-c]\)", r[6].strip()) or re.match(r"^\(i+v?|i{1,3}\)", r[6].strip())]
    for r in parts[:24]:
        print(f"   p{r[0]+1:<3} y={r[1]:6.1f} x0={r[2]:6.1f} {r[6][:56]!r}")

    # 6) context column right edge: non-final lines of wrapped paragraphs
    print("\n-- context column: longest line x1s (x0~60.9 group)")
    ctx = [r for r in L if 60 <= r[2] <= 62 and r[3] > 200 and not r[6].startswith("(")]
    for r in sorted(ctx, key=lambda r: -r[3])[:10]:
        print(f"   p{r[0]+1:<3} y={r[1]:6.1f} x1={r[3]:6.1f} {r[6][-46:]!r}")

    # 7) mark bracket x
    mb = [r for r in L if re.match(r"^\(\d+\)$", r[6].strip())]
    if mb:
        print(f"\n-- mark brackets: x0s={sorted(set(m[2] for m in mb))[:6]} x1s={sorted(set(m[3] for m in mb))[:6]}")

rules(fitz.open(REAL), "REAL Jan-2023 WPH11")
rules(fitz.open(JUN22), "REAL Jun-2022 WPH11 (source of our boat Q)")
rules(fitz.open(OURS), "OURS topical export")
