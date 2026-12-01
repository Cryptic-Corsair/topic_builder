#!/usr/bin/env python3
"""Measure every real MCQ with an options-figure: question-line baseline →
crop top, crop bottom → total baseline; and text-option MCQs: stem→A, D→total."""
import pymupdf, json, glob, re

# load bank records to know crop rects and sessions
recs = []
for f in glob.glob("/home/z/my-project/pipeline/bank/*/bank.json"):
    sess = f.split("/")[-2]
    bank = json.load(open(f))
    qs = bank if isinstance(bank, list) else bank.get("questions", bank.get("records", []))
    for q in qs:
        recs.append((sess, q))

print("=== optsFigure MCQs: real geometry (q-line baseline → crop top; crop bottom → total) ===")
for sess, q in recs:
    of = q.get("optionsFigure")
    if not of or q.get("type") != "mcq":
        continue
    rect = of.get("rect")
    pno = of.get("page", 1) - 1 if of.get("page") else None
    if not rect or pno is None:
        continue
    try:
        doc = pymupdf.open(f"/home/z/my-project/pipeline/sources/qp-{sess}.pdf")
    except Exception:
        continue
    if pno >= len(doc):
        continue
    page = doc[pno]
    dd = page.get_text("dict")
    # find the question line: the line ending with '?' nearest above the crop
    qlines = []
    for b in dd["blocks"]:
        for l in b.get("lines", []):
            txt = "".join(s["text"] for s in l["spans"]).strip()
            if txt.endswith("?") and l["bbox"][3] < rect[1] + 5 and l["bbox"][0] < 70:
                qlines.append((l["bbox"][3], txt[:40]))
    # find the total line below the crop
    totals = []
    for b in dd["blocks"]:
        for l in b.get("lines", []):
            txt = "".join(s["text"] for s in l["spans"]).strip()
            if txt.startswith("(Total for Question") and l["bbox"][1] > rect[3] - 5:
                totals.append(l["bbox"][1])
    if qlines and totals:
        qbot = max(y for y, _ in qlines)  # bottom of last question line
        # baseline ≈ bottom + 2.6 (descender) — use origin instead
        qbase = None
        for b in dd["blocks"]:
            for l in b.get("lines", []):
                for s in l["spans"]:
                    if abs(l["bbox"][3] - qbot) < 3 and s["text"].strip():
                        qbase = s["origin"][1]
                        break
                if qbase: break
            if qbase: break
        if qbase:
            top_gap = rect[1] - qbase
            tail = totals[0] + 2.5 - rect[3]  # total baseline ≈ text top + 2.5? rough
            print(f"  {sess} Q{q['number']}: qbase→cropTop={top_gap:6.1f}  cropBottom→totalBase≈{tail:6.1f}  (crop h={rect[3]-rect[1]:.0f})")

print()
print("=== text-option MCQs: stem/q-line baseline → A baseline; D baseline → total baseline ===")
for sess, q in recs:
    if q.get("type") != "mcq" or not q.get("options") or len(q.get("options", [])) != 4:
        continue
    doc = pymupdf.open(f"/home/z/my-project/pipeline/sources/qp-{sess}.pdf")
    # find the page: the options text of option A
    optA = (q["options"][0].get("text") or "").strip()[:30]
    optD = (q["options"][3].get("text") or "").strip()[:30]
    found = False
    for pno in range(len(doc)):
        t = doc[pno].get_text()
        if optA[:20] in t and f"(Total for Question {q['number']} " in t:
            dd = doc[pno].get_text("dict")
            rows = []
            for b in dd["blocks"]:
                for l in b.get("lines", []):
                    for s in l["spans"]:
                        if s["text"].strip():
                            rows.append((round(s["origin"][1], 1), round(s["bbox"][0], 1), s["text"].strip()[:40]))
            rows.sort()
            # option letters A-D at x 84-88 bold
            letters = [r for r in rows if 84 < r[1] < 88 and r[2] in "ABCD"]
            if len(letters) >= 4:
                aBase = letters[0][0]; dBase = letters[-1][0]
                # question line: the '?' line above A
                ql = [r for r in rows if r[2].endswith("?") and r[0] < aBase - 5 and r[0] > aBase - 60]
                total = [r for r in rows if r[2].startswith("(Total for Question")]
                if ql and total:
                    print(f"  {sess} Q{q['number']:>2}: qbase→A={aBase - ql[-1][0]:5.1f}  D→total={total[0][0] - dBase:5.1f}")
                    found = True
        if found:
            break
