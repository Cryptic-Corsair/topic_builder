#!/usr/bin/env python3
"""audit_question_pages.py — per written question, compare OUR rendered
paper's WITHIN-QUESTION page layout against the REAL source paper's.

For every part/subpart of every question, the page it opens on, counted
from the question's own first page (0-based).  The real paper is extracted
from the source QP row geometry (part label rows carry page + y); ours is
extracted from the exported PDF (part labels' page).  Any part that opens a
LATER page in our paper than in the real one is an over-push (the
'adequate space' complaint); earlier = under-push.
"""
import glob
import json
import re
import subprocess
import sys

import fitz

sys.path.insert(0, "pipeline")
from engine.spans import build_rows, tidy_markers
from engine.qp import merge_qp_fractions

BASE = "http://localhost:3000/api/export"
LABEL_RE = re.compile(r"^(\(a\)|\(b\)|\(c\)|\(d\)|\(i+\)|\(ii+\)|\(iii+\)|\(iv+\))")


def real_layout(sess, rec):
    """part label -> page offset from the question's first page (source)."""
    unit = rec["unit"]
    src = f"pipeline/sources/IAL/physics/U{unit}/{sess.split('-', 1)[1]}/qp.pdf"
    doc = fitz.open(src)
    pages = rec.get("provenance", {}).get("qpPages") or []
    q_pages = list(range(pages[0] - 1, pages[-1]))
    # gather label rows per page (x0 < 105 = part/sub label column)
    rows_by_page = {}
    for pno in q_pages:
        rows = build_rows(doc[pno], pno, do_ocr=False,
                          x_range=(30, 560), y_range=(42, 800), table_gap=25.0)
        rows_by_page[pno] = merge_qp_fractions(rows, doc[pno])
    # find the question's first row (its number)
    first_page = None
    qnum = rec["number"]
    for pno in q_pages:
        for r in rows_by_page[pno]:
            if re.match(rf"^{qnum}[\t ]", tidy_markers(r.text).strip()):
                first_page = pno
                break
        if first_page is not None:
            break
    if first_page is None:
        first_page = q_pages[0]
    out = {}
    for pno in q_pages:
        for r in rows_by_page[pno]:
            t = tidy_markers(r.text).strip()
            m = LABEL_RE.match(t)
            if not m or r.x0 > 105:
                continue
            lbl = m.group(1)
            out.setdefault(lbl, pno - first_page)
    return out


def our_layout(pdf_bytes, rec):
    """part label -> page offset within the question's pages (our PDF),
    scoped to THIS question: labels collected from the question's number
    line until the NEXT question's number line (or the totals)."""
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    qnum = rec["number"]
    next_qnum = None
    # questions render in the paper's own order; find our number and the
    # number of the question that follows in the ids sequence
    labels = []
    first_page = None
    started = False
    for pno in range(len(doc)):
        d = doc[pno].get_text("dict")
        for b in d["blocks"]:
            for l in b.get("lines", []):
                txt = "".join(s["text"] for s in l["spans"]).strip()
                if not txt:
                    continue
                m2 = re.match(r"^\*?(\d{1,2})[\t ]", txt)
                if m2 and abs(int(m2.group(1)) - qnum) <= 1 and len(txt) > 4:
                    n = int(m2.group(1))
                    if n == qnum and not started:
                        started = True
                        first_page = pno
                        continue
                    if started and n != qnum and n >= 1:
                        started = False   # next question begins — stop scope
                if not started:
                    continue
                m = LABEL_RE.match(txt)
                if m and l["bbox"][0] < 120:
                    labels.append((m.group(1), pno))
    if first_page is None:
        return {}
    out = {}
    for lbl, pno in labels:
        out.setdefault(lbl, pno - first_page)
    return out


def main():
    total_mismatch = 0
    for f in sorted(glob.glob("pipeline/bank/wph1*/bank.json")):
        sess = f.split("/")[-2]
        d = json.load(open(f))
        written = [q for q in d if q["type"] == "written"]
        if not written:
            continue
        ids = [q["questionId"] for q in d]
        r = subprocess.run(
            ["curl", "-s", "-X", "POST", BASE,
             "-H", "Content-Type: application/json",
             "-d", json.dumps({"ids": ids, "mode": "qp", "fresh": 1})],
            capture_output=True)
        pdf = r.stdout
        for rec in written:
            try:
                rl = real_layout(sess, rec)
                ol = our_layout(pdf, rec)
            except Exception as e:
                print(f"{sess} Q{rec['number']}: ERR {e}")
                continue
            bad = []
            for lbl, rp in rl.items():
                op = ol.get(lbl)
                if op is None:
                    continue
                if op > rp:
                    bad.append(f"{lbl}: ours p{op} > real p{rp} (PUSHED)")
            if bad:
                total_mismatch += len(bad)
                print(f"{sess} Q{rec['number']}: " + "; ".join(bad))
    print(f"TOTAL mismatched part-placements: {total_mismatch}")


if __name__ == "__main__":
    main()
