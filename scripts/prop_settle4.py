"""Final rule set from real booklets: optA gap, instruction block, shared-stem
context x, marks->rows mapping, sub-part text x."""
import fitz, re
from collections import Counter, defaultdict

SOURCES = {
    "jan-2023": "upload/wph11-01-que-20230111.pdf",
    "jun-2022": "pipeline/sources/IAL/physics/U1/2022-jun/qp.pdf",
    "jan-2024": "pipeline/sources/IAL/physics/U1/2024-jan/qp.pdf",
    "jun-2025": "pipeline/sources/IAL/physics/U1/2025-jun/qp.pdf",
    "jun-2021": "pipeline/sources/IAL/physics/U1/2021-jun/qp.pdf",
}

def rows_of(doc, pno):
    out = []
    d = doc[pno].get_text("dict")
    for b in d["blocks"]:
        for l in b.get("lines", []):
            spans = [s for s in l["spans"] if s["text"].strip()]
            if not spans: continue
            origins = Counter(round(s["origin"][1], 1) for s in spans)
            base = origins.most_common(1)[0][0]
            spans.sort(key=lambda s: s["bbox"][0])
            x0 = min(s["bbox"][0] for s in spans)
            x1 = max(s["bbox"][2] for s in spans)
            txt = "".join(s["text"] for s in spans)
            fonts = {s["font"].split("+")[-1] for s in spans}
            out.append((pno, round(base,1), round(x0,1), round(x1,1), fonts, txt))
    out.sort(key=lambda r: (r[0], r[1]))
    return out

for label, path in SOURCES.items():
    doc = fitz.open(path)
    L = []
    for p in range(len(doc)):
        L += rows_of(doc, p)
    by_page = defaultdict(list)
    for r in L: by_page[r[0]].append(r)

    # A) stem-last -> optA for figure-less MCQs: find option groups (4 lines at pitch 24, x0=86.5)
    optA_gaps = []
    for p, rows in by_page.items():
        for i, r in enumerate(rows):
            if re.match(r"^[A-D][\t\s]", r[5]) and abs(r[2] - 86.5) < 1.5:
                # walk back to find the stem block: nearest line above with x0 42.5 bold digits
                for j in range(i-1, max(-1, i-8), -1):
                    q = rows[j]
                    if re.match(r"^\d{1,2}[\t\s]", q[5]) and q[2] < 45:
                        gap = round(r[1] - q[1], 1)
                        optA_gaps.append(gap)
                        break
                    # stop if another option or dots intervene
                    if re.match(r"^[A-D][\t\s]", q[5]) or set(q[5].replace(" ","")) <= {".", "\u2009"}:
                        break
    print(f"\n=== {label}")
    print(f"  A) stem-first-line->optA gaps: {sorted(Counter(optA_gaps).items())}")

    # B) instruction line
    for p, rows in by_page.items():
        for r in rows:
            if r[5].startswith("For questions 1"):
                print(f"  B) instruction: p{p+1} x0={r[2]} x1={r[3]} bold={'Bold' in str(r[4])}")

    # C) shared-stem context x0: lines after a "Questions X and Y refer" header
    for p, rows in by_page.items():
        for i, r in enumerate(rows):
            if re.match(r"^Questions? \d+ and \d+ refer", r[5]):
                after = [q for q in rows[i+1:i+4] if q[1] > r[1]]
                for q in after[:2]:
                    print(f"  C) shared ctx after header: p{p+1} x0={q[2]} {q[5][:44]!r}")

    # D) marks -> rows: count dot rows between a "(N)" bracket and the following qtotal
    dots = [r for r in L if set(r[5].replace(" ", "")) <= {".", "\u2009"} and len(r[5]) > 20]
    brk = [r for r in L if re.match(r"^\(\d+\)$", r[5].strip())]
    qt = [r for r in L if re.match(r"^\(Total for Question", r[5])]
    pairs = []
    for b in brk:
        below_dots = [d for d in dots if d[0] == b[0] and b[1] + 5 < d[1] < b[1] + 60]
        if below_dots:
            # count consecutive rows from the first
            n = 1
            y = below_dots[0][1]
            for d in dots:
                if d[0] == b[0] and d[1] > y + 20 and d[1] < y + 36:
                    n += 1; y = d[1]
            marks = int(b[5].strip("()"))
            pairs.append((marks, n))
    print(f"  D) marks->rows (same-page after bracket): {sorted(Counter(pairs).items())}")

    # E) sub-part text x: "(i)"/"(ii)" label lines -> second span x
    sub_tx = []
    for p, rows in by_page.items():
        for r in rows:
            if re.match(r"^\((i{1,3}v?)\)[\t\s]", r[5]) and r[2] > 70:
                d = doc[p].get_text("dict")
                pass
    # rawdict for sub-part second glyph
    subx = []
    for p in range(len(doc)):
        d = doc[p].get_text("rawdict")
        for b in d["blocks"]:
            for l in b.get("lines", []):
                chars = [c for s in l["spans"] for c in s["chars"]]
                txt = "".join(c["c"] for c in chars)
                m = re.match(r"^\((i{1,3}v?)\)[\t\s]+", txt)
                if m and chars and chars[0]["origin"][0] > 70:
                    rest = chars[m.end():]
                    for c in rest:
                        if c["c"].strip():
                            subx.append((round(c["origin"][0],1), m.group(1)))
                            break
    print(f"  E) subpart text x: {dict(sorted(Counter(x for x,_ in subx).items()))}")
    doc.close()
