"""Settle: (1) stem first-glyph x after the tab; (2) column right edges from
wrap constraints; (3) MCQ checkbox geometry; across all real sources."""
import fitz, re
from collections import Counter

SOURCES = {
    "jan-2023": "upload/wph11-01-que-20230111.pdf",
    "jun-2022": "pipeline/sources/IAL/physics/U1/2022-jun/qp.pdf",
    "jan-2024": "pipeline/sources/IAL/physics/U1/2024-jan/qp.pdf",
    "jun-2025": "pipeline/sources/IAL/physics/U1/2025-jun/qp.pdf",
    "jun-2021": "pipeline/sources/IAL/physics/U1/2021-jun/qp.pdf",
}

def stems_first_glyph(doc):
    """For each stem line, x of the first alphabetic glyph (rawdict char level)."""
    out = []
    for pno in range(len(doc)):
        d = doc[pno].get_text("rawdict")
        for b in d["blocks"]:
            for l in b.get("lines", []):
                chars = [c for s in l["spans"] for c in s["chars"]]
                txt = "".join(c["c"] for c in chars)
                m = re.match(r"^(\d{1,2})[\t\s]+", txt)
                if m and chars and chars[0]["origin"][0] < 45 and len(txt) > 10:
                    idx = m.end()
                    rest = chars[idx:]
                    for c in rest:
                        if c["c"].strip():
                            out.append((round(c["origin"][0], 1), m.group(1), txt[:34]))
                            break
    return out

def wrap_bounds(doc):
    """Column right edge constraints from pitch-14 wrapped runs."""
    lower, upper = [], []
    for pno in range(len(doc)):
        d = doc[pno].get_text("dict")
        rows = []
        for b in d["blocks"]:
            for l in b.get("lines", []):
                spans = [s for s in l["spans"] if s["text"].strip()]
                if not spans: continue
                origins = Counter(round(s["origin"][1], 1) for s in spans)
                base = origins.most_common(1)[0][0]
                x0 = min(s["bbox"][0] for s in spans)
                x1 = max(s["bbox"][2] for s in spans)
                txt = "".join(s["text"] for s in spans)
                rows.append((base, x0, x1, txt))
        rows.sort()
        # group consecutive pitch-14 lines with same x0 class
        i = 0
        while i < len(rows):
            j = i
            while j + 1 < len(rows) and 13.0 <= rows[j+1][0] - rows[j][0] <= 15.0 and abs(rows[j+1][1] - rows[i][1]) < 2.5:
                j += 1
            run = rows[i:j+1]
            if len(run) >= 2 and 42 <= run[0][1] <= 62:
                for k in range(len(run) - 1):
                    x1, txt = run[k][2], run[k][3].rstrip()
                    nxt = run[k+1][3].lstrip()
                    wm = re.match(r"[\S]+", nxt)
                    lower.append((round(x1,1), txt[-24:]))
                    if wm:
                        first_word = wm.group(0)
                        upper.append((x1, first_word, txt[-18:]))
            i = j + 1
    return lower, upper

for label, path in SOURCES.items():
    doc = fitz.open(path)
    sg = stems_first_glyph(doc)
    cnt = Counter(x for x, n, _ in sg)
    print(f"\n=== {label} stem first-glyph x: {dict(sorted(cnt.items()))}")
    for x, n, t in sg[:3]:
        print(f"    {n:>2}digit -> {x:6.1f}  {t!r}")
    lo, up = wrap_bounds(doc)
    lo.sort(reverse=True)
    print(f"  non-final line x1 (column edge >= these): top: {[x for x,_ in lo[:6]]}")
    doc.close()
