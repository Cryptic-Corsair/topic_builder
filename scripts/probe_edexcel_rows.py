#!/usr/bin/env python3
"""Measure real Edexcel WPH11 answer-space allocation: dotted rows per part vs marks.

Dotted rows in real booklets are TEXT lines of dots (full-width x0<70). Marks
print right-aligned "(N)" (word x0>460) either standalone above the answer space
(2023 format) or inline at the end of the part's last text line (2021 format).
Walks pages in order, carrying pending state across page breaks.
"""
import sys, re, collections
import fitz

DOTS = re.compile(r"^\.{8,}[ .]*$")
LABEL = re.compile(r"^[A-Za-z(].*= ?\.{3,}")
MARKW = re.compile(r"^\((\d+)\)$")
TOTAL = re.compile(r"\(Total for Question")

def page_lines(page):
    words = page.get_text("words")
    marks = [(w[1], int(MARKW.match(w[4]).group(1))) for w in words
             if MARKW.match(w[4]) and w[0] > 460]
    groups = collections.defaultdict(list)
    for w in words:
        groups[(w[5], w[6])].append(w)
    out = []
    for key, ws in groups.items():
        ws.sort(key=lambda w: w[0])
        out.append({
            "y": min(w[1] for w in ws),
            "x0": min(w[0] for w in ws),
            "text": "".join(w[4] for w in ws),
        })
    out.sort(key=lambda r: r["y"])
    return marks, out

def main():
    path = sys.argv[1]
    doc = fitz.open(path)
    stats = collections.defaultdict(list)
    order = []          # ordered records for spot-checking
    pending = None
    for pno in range(2, doc.page_count):
        marks, lines = page_lines(doc[pno])
        events = [(y, 0, n) for y, n in marks] + [(ln["y"], 1, ln) for ln in lines]
        events.sort(key=lambda e: (e[0], e[1]))
        for y, kind, payload in events:
            if kind == 0:                       # "(N)" marks annotation
                if pending:
                    stats[pending["marks"]].append(pending)
                pending = {"marks": payload, "rows": 0, "labels": 0,
                           "page": pno + 1, "y": round(y, 1)}
                continue
            t, x0 = payload["text"], payload["x0"]
            if TOTAL.search(t):
                if pending:
                    stats[pending["marks"]].append(pending)
                    pending = None
                continue
            if DOTS.match(t) and x0 < 70 and pending:
                pending["rows"] += 1
            elif LABEL.match(t) and x0 > 90 and pending:
                pending["labels"] += 1
    if pending:
        stats[pending["marks"]].append(pending)
    print(f"== {path.split('/')[-1]} ==")
    for m in sorted(stats):
        rs = [f"{p['rows']}+{p['labels']}" for p in stats[m]]
        print(f"  ({m}): n={len(rs)}  rows+labels {sorted(collections.Counter(rs).items())}")
    print("  detail:")
    for m in sorted(stats):
        for p in stats[m]:
            print(f"    p{p['page']:2d} y={p['y']:6.1f} ({m}) -> {p['rows']} rows + {p['labels']} labels")

if __name__ == "__main__":
    main()
