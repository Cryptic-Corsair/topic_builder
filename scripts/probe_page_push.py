#!/usr/bin/env python3
"""probe_page_push.py — reproduce the user's pagination complaint: a part
(usually the FIRST part) pushed to the next page despite adequate remaining
space, in questions with a big diagram.

Method: run the pdf.ts plan/paginate via the export API per question and read
the PDF's page map: for each written question with figures, check whether the
part-(a) label starts a page while the page before it ends with large unused
space (the question's stem/diagram ended high on the page).
"""
import re
import subprocess
import sys
import json

import fitz

BASE = "http://localhost:3000/api/export"


def export_pdf(ids: list[str]) -> bytes:
    r = subprocess.run(
        ["curl", "-s", f"{BASE}?ids={','.join(ids)}&mode=qp&fresh=1"],
        capture_output=True)
    return r.stdout


def analyze(qid: str):
    pdf = export_pdf([qid])
    doc = fitz.open(stream=pdf, filetype="pdf")
    # map: for each page, the first text line and the last text line's y
    pages = []
    for pno in range(len(doc)):
        d = doc[pno].get_text("dict")
        lines = [l for b in d["blocks"] for l in b.get("lines", [])]
        texts = [(l["bbox"][1], "".join(s["text"] for s in l["spans"]))
                 for l in lines]
        texts = [t for t in texts if t[1].strip()]
        texts.sort()
        pages.append(texts)
    # find part (a) labels that START a page (first line) with the previous
    # page ending high (big whitespace)
    findings = []
    for pno in range(1, len(pages)):
        first = pages[pno][0] if pages[pno] else None
        if not first:
            continue
        m = re.match(r"^\(a\)", first[1].strip())
        if not m:
            continue
        prev_last = pages[pno - 1][-1] if pages[pno - 1] else None
        if not prev_last:
            continue
        # whitespace = page bottom (841.89 - 60 margin) - last line's y1
        # get y1 of the last line
        prev_y1 = prev_last[0]
        gap = 794.1 - prev_y1   # frame bottom is y1=794.1
        findings.append((qid, pno + 1, round(gap, 1), prev_last[1][:60]))
    return findings


def main():
    qids = sys.argv[1:]
    if not qids:
        # all written questions of a few sessions with figures
        d = json.load(open("pipeline/bank/wph11-2023-jan/bank.json"))
        qids = [q["questionId"] for q in d if q["type"] == "written"]
    for qid in qids:
        try:
            for f in analyze(qid):
                print(f"{f[0]}: part (a) opens page {f[1]} "
                      f"with {f[2]}pt unused on the previous page "
                      f"(ends: {f[3]!r})")
        except Exception as e:
            print(f"{qid}: ERROR {e}")


if __name__ == "__main__":
    main()
