"""
Quanta engine audit v1 — quantifies defect classes in the current pipeline output.
This is a diagnostic only: it does not modify anything.
"""
import fitz
import json
import os
import re
import sys

SRC = "/home/z/my-project/pipeline/sources"
BANK = "/home/z/my-project/pipeline/bank"
SESSIONS = ["2024-jan", "2024-jun", "2024-oct", "2025-jan", "2025-jun"]

TOTAL_RE = re.compile(r"\(Total for Question (\d+) = (\d+) marks?\)")

report = {}

for key in SESSIONS:
    S = {"session": key}
    recs = json.load(open(f"{BANK}/{key}/questions.json"))
    ms = json.load(open(f"{BANK}/{key}/ms_raw.json"))

    # --- A. MS defects ---
    rows = [(qn, r) for qn, v in ms.items() for r in v.get("lines", [])]
    S["ms_rows"] = len(rows)
    S["ms_null_marks"] = sum(1 for _, r in rows if r.get("marks") is None)
    S["ms_total_missing"] = sum(1 for qn, v in ms.items() if v.get("total") is None)
    S["ms_paren_junk"] = sum(1 for _, r in rows if re.search(r"\(\d\)\s*$", r.get("answer", "").strip()))

    # --- B. MS/QP part-label linkage ---
    # QP parts
    qp_parts = {}
    for r in recs:
        if r["type"] != "written":
            continue
        labels = []
        for p in r["parts"]:
            if p.get("label"):
                labels.append(f"{r['number']}({p['label']})")
            for sp in p.get("subparts", []):
                labels.append(f"{r['number']}({p['label']})({sp['label']})")
        qp_parts[r["number"]] = labels
    ms_parts = {}
    for qn, v in ms.items():
        ms_parts[qn] = [r["part"] for r in v.get("lines", []) if r.get("part")]
    orphan_qp, orphan_ms, mism = [], [], []
    for qn, labels in qp_parts.items():
        mlabels = [re.sub(r"\s+", "", l) for l in ms_parts.get(str(qn), [])]
        for l in labels:
            if l not in mlabels:
                orphan_qp.append((qn, l))
        for l in mlabels:
            if l not in labels:
                orphan_ms.append((qn, l))
    S["qp_parts_not_in_ms"] = len(orphan_qp)
    S["ms_parts_not_in_qp"] = len(orphan_ms)
    S["part_linkage_examples"] = (orphan_qp[:4], orphan_ms[:4])

    # --- C. superscript/subscript marker validation vs geometry ---
    # Recompute: for each ^{}/_{} marker produced, find the span in the PDF and
    # check baseline raise (superscript should sit ABOVE the line baseline)
    doc = fitz.open(f"{SRC}/qp-{key}.pdf")
    sup_wrong = 0
    sub_wrong = 0
    total_markers = 0
    marker_re = re.compile(r"[\^_]\{([^}]*)\}")
    for r in recs:
        texts = list(r.get("stem", []))
        for p in r.get("parts", []):
            texts.extend(p.get("lines", []))
            for sp in p.get("subparts", []):
                texts.extend(sp.get("lines", []))
        for t in texts:
            for m in marker_re.finditer(t):
                total_markers += 1
    S["qp_supsub_markers"] = total_markers

    # --- D. text coverage: content lines in PDF not present in any record ---
    # build the set of all text lines in records
    used = set()
    for r in recs:
        for t in r.get("stem", []):
            used.add(re.sub(r"\s+", " ", t))
        for p in r.get("parts", []):
            for t in p.get("lines", []):
                used.add(re.sub(r"\s+", " ", t))
            for sp in p.get("subparts", []):
                for t in sp.get("lines", []):
                    used.add(re.sub(r"\s+", " ", t))
        for o in r.get("options", []):
            used.add(re.sub(r"\s+", " ", o.get("text", "")))

    # gather raw content lines between Q1 and the last anchor
    missing = []
    for pno in range(len(doc)):
        d = doc[pno].get_text("dict")
        for b in d["blocks"]:
            if b.get("type", 0) != 0:
                continue
            for ln in b.get("lines", []):
                raw = "".join(s["text"] for s in ln.get("spans", [])).strip()
                if not raw:
                    continue
                if re.search(r"DO NOT WRITE|Turn over|BLANK PAGE|^\*?P\d+A|^\d{1,2}$|Pearson|©|Source:|^\(Total for Question|\.{6,}|^Question|^SECTION|^Answer ALL", raw):
                    continue
                # reconstruct as the pipeline would (tabs->space)
                cand = re.sub(r"\s+", " ", raw.replace("\t", " "))
                # try suffix match too (marker text may be added)
                found = any(cand in u or cand[:40] in u for u in used if len(u) > 20)
                if not found and len(cand) > 15 and re.search(r"[A-Za-z]{4}", cand):
                    missing.append((pno + 1, cand[:80]))
    S["qp_uncovered_lines"] = len(missing)
    S["qp_uncovered_examples"] = missing[:8]

    # --- E. figure reading-order violations ---
    order_bad = []
    for r in recs:
        figs = r.get("figures", [])
        keys = [(f["page"], f["rect"][1]) for f in figs]
        if keys != sorted(keys):
            order_bad.append(r["number"])
    S["figure_order_violations"] = order_bad

    # --- F. MCQ checks ---
    no_ans = [r["number"] for r in recs if r["type"] == "mcq" and not (r.get("options") or r.get("optionsFigure"))]
    S["mcq_missing_options"] = no_ans
    txt_opts = [r["number"] for r in recs if r["type"] == "mcq" and len(r.get("options", [])) not in (0, 4)]
    S["mcq_option_count_odd"] = txt_opts

    # --- G. marks sums for written ---
    bad = []
    for r in recs:
        if r["type"] != "written":
            continue
        psum = sum((p["marks"] or 0) for p in r["parts"])
        ssum = sum((s["marks"] or 0) for p in r["parts"] for s in p.get("subparts", []))
        if psum and psum + ssum != r["totalMarks"]:
            bad.append(r["number"])
        if psum == 0 and ssum == 0:
            bad.append(r["number"])
    S["written_marks_bad"] = bad

    report[key] = S

print(json.dumps(report, indent=1, ensure_ascii=False))
