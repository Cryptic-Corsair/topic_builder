#!/usr/bin/env python3
"""
Audit: find every raster image inside each question's content region in the
source QP PDFs and check whether the bank's figure rects cover it.
Also detect paragraph gaps (baseline pitch) per question for the typography fix.
"""
import sys, json, re
sys.path.insert(0, '/home/z/my-project/pipeline')
import fitz
from engine.spans import build_rows
from engine.qp import is_dotted_row, strip_dots, is_artifact_row, TOTAL_RE

SRC = "/home/z/my-project/pipeline/sources"
BANK = "/home/z/my-project/pipeline/bank"
SESSIONS = ["2024-jan", "2024-jun", "2024-oct", "2025-jan", "2025-jun"]

report = {}
for key in SESSIONS:
    doc = fitz.open(f"{SRC}/qp-{key}.pdf")
    bank = json.load(open(f"{BANK}/{key}/bank.json"))
    by_num = {q["number"]: q for q in bank}
    sess = []

    # collect rows across the whole paper once
    all_rows = []
    for pno in range(len(doc)):
        rows = build_rows(doc[pno], pno, do_ocr=False, x_range=(30, 560),
                          y_range=(42, 800), table_gap=25.0)
        for r in rows:
            if is_dotted_row(r):
                rest = strip_dots(r.text)
                if not rest:
                    continue
                r.text = rest
            all_rows.append(r)
    content_rows = [r for r in all_rows
                    if not is_artifact_row(r) or TOTAL_RE.search(r.text)]
    anchors = [(i, int(m.group(1)), int(m.group(2)))
               for i, r in enumerate(content_rows)
               if (m := TOTAL_RE.search(r.text))]

    # front-matter cutoff mirroring parse_qp: start at Question 1's first row
    q1_idx = next((i for i, r in enumerate(content_rows[:anchors[0][0]])
                   if re.match(r"^1[\t ]+\S", r.text)), None)
    if q1_idx is None:
        q1_idx = next((i for i, r in enumerate(content_rows[:anchors[0][0]])
                       if r.text.strip().startswith("SECTION A")), 0)
    content_rows = content_rows[q1_idx:]
    anchors = [(i, int(m.group(1)), int(m.group(2)))
               for i, r in enumerate(content_rows)
               if (m := TOTAL_RE.search(r.text))]

    prev_end = 0
    for ai, qnum, marks in anchors:
        seg = [r for r in content_rows[prev_end:ai] if not is_artifact_row(r)]
        prev_end = ai + 1
        if not seg:
            continue
        pages = sorted(set(r.page for r in seg))
        qbank = by_num.get(qnum)
        if not qbank:
            continue
        # bank figure rects
        figs = list(qbank["stem"]["figures"])
        for p in qbank.get("parts", []):
            figs += p.get("figures", [])
            for sp in p.get("subparts", []):
                figs += sp.get("figures", [])
        fig_rects = [(f["page"], f["rect"]) for f in figs if f.get("rect")]

        issues = []
        for pno in pages:
            page = doc[pno]
            seg_p = [r for r in seg if r.page == pno]
            if not seg_p:
                continue
            y0 = min(r.y0 for r in seg_p) - 2
            y1 = max(r.y1 for r in seg_p) + 2
            for im in page.get_image_info():
                bb = fitz.Rect(im["bbox"])
                # skip margin furniture (the DO NOT WRITE strips)
                if bb.x1 < 44 or bb.x0 > 555:
                    continue
                if bb.width < 8 or bb.height < 8:
                    continue
                if bb.get_area() > 0.55 * page.rect.width * page.rect.height:
                    continue
                if bb.y1 < y0 or bb.y0 > y1:
                    continue
                # is this image covered by a bank figure?
                covered = False
                for fp, fr in fig_rects:
                    if fp - 1 != pno:
                        continue
                    r = fitz.Rect(fr)
                    inter = r & bb
                    if not inter.is_empty and inter.get_area() > 0.8 * bb.get_area():
                        covered = True
                        break
                if not covered:
                    issues.append({
                        "page": pno + 1, "rect": [round(v, 1) for v in bb],
                        "w": round(bb.width, 1), "h": round(bb.height, 1),
                    })
        # paragraph gap analysis (baseline pitch)
        pitches = []
        rows_sorted = sorted(seg, key=lambda r: (r.page, r.y0))
        for a, b in zip(rows_sorted, rows_sorted[1:]):
            if a.page == b.page:
                pitches.append(round(b.y0 - a.y0, 1))
        para_breaks = sum(1 for p in pitches if 20 <= p <= 30)
        if issues:
            sess.append({"q": qnum, "missing_rasters": issues})
    report[key] = sess

print(json.dumps(report, indent=1))
n = sum(len(v) for v in report.values())
print(f"\nTOTAL questions with missing raster images: {n}")
