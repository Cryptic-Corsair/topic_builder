#!/usr/bin/env python3
"""Verify C1-C7 defects in the regenerated PDFs with vector-level evidence."""
import fitz, re, sys

QP = "/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf"
MS = "/home/z/my-project/download/Sample-WPH11-Mark-Scheme.pdf"

def spans(path):
    doc = fitz.open(path)
    out = []
    for pno, page in enumerate(doc, 1):
        d = page.get_text("dict")
        for blk in d["blocks"]:
            if blk.get("type") != 0:
                continue
            for line in blk["lines"]:
                for sp in line["spans"]:
                    out.append({
                        "page": pno, "text": sp["text"], "size": round(sp["size"], 2),
                        "origin": sp["origin"], "bbox": sp["bbox"], "font": sp["font"],
                    })
    return out

qp = spans(QP)
ms = spans(MS)

print("=" * 70)
print("C1: superscript/subscript geometry in QP (small spans vs neighbours)")
print("=" * 70)
# group by (page, rounded y)
rows = {}
for s in qp:
    key = (s["page"], round(s["origin"][1] / 4) * 4)
    rows.setdefault(key, []).append(s)
shown = 0
for key in sorted(rows):
    line = sorted(rows[key], key=lambda s: s["origin"][0])
    small = [s for s in line if s["size"] < 9.3 and s["text"].strip()]
    if not small:
        continue
    for s in small:
        idx = line.index(s)
        base = next((b for b in line[:idx][::-1] if b["size"] >= 9.3), None)
        if not base:
            continue
        dy = s["origin"][1] - base["origin"][1]   # + = lower on page (fitz top-based)
        tag = "RAISED" if dy < -0.5 else ("LOWERED" if dy > 0.5 else "SAME")
        txt = (base["text"][-14:] + "|" + s["text"][:14]).replace("\n", " ")
        print(f"  p{s['page']:2d} dy={dy:+6.2f} {tag:8s} ...{txt!r}")
        shown += 1
    if shown > 40:
        break

print()
print("=" * 70)
print("C1/C7: raw markup leaked into extracted text")
print("=" * 70)
for name, arr in [("QP", qp), ("MS", ms)]:
    full = "\n".join(s["text"] for s in arr)
    for pat in [r"\^\{", r"_\{", r"\^\w", "_\w", " SUPER ", "①"]:
        hits = re.findall(".{0,25}" + pat + r".{0,25}", full)
        if hits:
            print(f"  {name}: pattern {pat!r} -> {hits[:6]}")

print()
print("=" * 70)
print("C2: mark scheme row labels and totals vs paper (paper has Q1-9)")
print("=" * 70)
for s in ms:
    t = s["text"].strip()
    if re.match(r"^Total for question", t):
        print(f"  TOTAL p{s['page']}: {t!r}")
lab_re = re.compile(r"^(\d{1,2})(\([a-z]\)(\([iv]+\))?)?$")
bold_labels = [s for s in ms if lab_re.match(s["text"].strip()) and "Bold" in s["font"]]
print(f"  bold row labels found: {sorted(set(s['text'].strip() for s in bold_labels))}")

print()
print("=" * 70)
print("C5: 'Efficiency =' occurrences in QP")
print("=" * 70)
eff = [s for s in qp if "Efficiency" in s["text"] or re.search(r"=\s*$", s["text"])]
for s in eff:
    print(f"  p{s['page']:2d} {s['text']!r}")
print(f"  count of 'Efficiency ='-ish lines: {len(eff)}")

print()
print("=" * 70)
print("C6: first text span on each QP content page (orphan check)")
print("=" * 70)
for pno in sorted(set(s["page"] for s in qp)):
    first = min((s for s in qp if s["page"] == pno), key=lambda s: s["origin"][1])
    t = first["text"].strip()
    flag = "  <<< ORPHAN TOTAL" if t.startswith("(Total for Question") else ""
    print(f"  p{pno:2d} y={first['origin'][1]:6.1f} {t[:60]!r}{flag}")

print()
print("=" * 70)
print("C3: cross-reference text in QP")
print("=" * 70)
full_qp = "\n".join(s["text"] for s in qp)
for m in re.finditer(r"Question[s]? \d+[^.]{0,60}", full_qp):
    print(f"  {m.group(0)!r}")

print()
print("=" * 70)
print("C4: 'Magnitude of resultant force' rendering in QP")
print("=" * 70)
for s in qp:
    if "resultant force" in s["text"].lower():
        # find dots row following same page
        print(f"  p{s['page']:2d} {s['text']!r}")
dots_after = [s for s in qp if set(s["text"].strip()) == {"."} ]
print(f"  dotted rows present: {len(dots_after)}")
