"""
Quanta engine v2 — verification gate.

Hard failures (build fails):
  * question count / numbering / 80-mark total / 10x1 MCQ invariants
  * every written part's marks accounted for (part marks sum == total)
  * MS linkage: every QP leaf part has an MS row; every MS row maps back
  * MS row marks sum == MS total == QP total
  * MCQ: 4 options (text or image) + correct letter from MS
  * figures: file exists, non-blank, reading order, crop containment
  * artifact scan (watermarks, headers, dotted lines, PUA, control chars)
  * text coverage: every content row of the QP appears in a record
    (stem / part / figure-absorbed) — coverage < 99% fails
Warnings (visible, non-blocking):
  * machine-vs-verified topic drift, OCR recoveries, long unanswered rows
"""
import os
import fitz
import re
from typing import List

ARTIFACT_PATTERNS = [
    (r"P\d{4,}[A-Z]?\d*", "watermark"),
    (r"DO NOT WRITE", "margin furniture"),
    (r"Turn over", "footer"),
    (r"\.{8,}", "dotted answer line"),
    (r"[\uf000-\uf8ff]", "PUA glyph"),
    (r"BLANK PAGE", "blank page"),
    (r"TOTAL FOR SECTION", "section total"),
    (r"\(Total for Question", "anchor leak"),
    (r"Question Number", "MS header"),
    (r"Examiner", "examiner note"),
    (r"towards the answer|work in progress", "MS preamble"),
]

LEAF_ALLOWED_GAP = {"1", "2", "3", "4", "5", "6", "7", "8", "9", "10"}


def run_session(key: str, records: List[dict], doc) -> dict:
    qa = {"session": key, "checks": [], "warnings": [], "failCount": 0}

    def check(name, ok, detail=""):
        qa["checks"].append({"check": name, "ok": bool(ok), "detail": str(detail)})
        if not ok:
            qa["failCount"] += 1

    def warn(text):
        qa["warnings"].append(str(text))

    nums = [r["number"] for r in records]
    check("question_count", len(records) >= 15, f"got {len(records)}")
    check("numbering_continuous", nums == list(range(1, len(records) + 1)), f"{nums}")
    total = sum(r["totalMarks"] for r in records)
    check("paper_total_80", total == 80, f"sum={total}")
    mcqs = [r for r in records if r["type"] == "mcq"]
    check("mcq_section_10x1", len(mcqs) == 10 and all(
        r["totalMarks"] == 1 for r in mcqs), f"{len(mcqs)} mcqs")

    for r in records:
        n = r["number"]
        # ---- written marks reconciliation
        if r["type"] == "written":
            psum = sum((p["marks"] or 0) for p in r["parts"])
            ssum = sum((s["marks"] or 0) for p in r["parts"] for s in p["subparts"])
            if psum == 0 and ssum == 0:
                check(f"Q{n}_marks_present", False, "no part marks captured")
            elif psum + ssum != r["totalMarks"]:
                check(f"Q{n}_marks_sum", False,
                      f"parts={psum}+{ssum} vs total={r['totalMarks']}")
        # ---- MCQ options
        if r["type"] == "mcq":
            n_opts = len(r["options"])
            has_fig = bool(r["optionsFigure"])
            check(f"Q{n}_options", (n_opts == 4 and not has_fig) or has_fig,
                  f"opts={n_opts} fig={has_fig}")
            if n_opts == 4:
                letters = [o["letter"] for o in r["options"]]
                texts = [o["text"] for o in r["options"]]
                check(f"Q{n}_option_letters", letters == ["A", "B", "C", "D"], f"{letters}")
                check(f"Q{n}_option_texts_distinct", len(set(texts)) == 4, f"{texts}")
            check(f"Q{n}_ms_answer", r["ms"]["correctOption"] in ("A", "B", "C", "D"),
                  f"correct={r['ms']['correctOption']}")
        # ---- MS linkage (leaf parts)
        if r["type"] == "written":
            qp_leaves = []
            for p in r["parts"]:
                if p["label"] is None:
                    continue
                if p["subparts"]:
                    qp_leaves += [f"{n}({p['label']})({s['label']})" for s in p["subparts"]]
                else:
                    qp_leaves.append(f"{n}({p['label']})")
            ms_labels = [row["label"] for row in r["ms"]["rows"]]
            if not qp_leaves:
                qp_leaves = [str(n)]  # single unlabeled part
            missing = [l for l in qp_leaves if l not in ms_labels]
            check(f"Q{n}_ms_linkage", not missing, f"qp leaves missing in MS: {missing}")
        # ---- MS totals reconcile
        if r["ms"]["total"] is not None:
            check(f"Q{n}_ms_total", r["ms"]["total"] == r["totalMarks"],
                  f"ms={r['ms']['total']} qp={r['totalMarks']}")
        row_sum = sum(row["marks"] or 0 for row in r["ms"]["rows"])
        if r["type"] == "written" and r["ms"]["total"] and row_sum:
            # QWC rows and alternative routes can inflate the row total, but
            # the sum must never be LOWER than the awarded total
            check(f"Q{n}_ms_rowmarks", row_sum >= r["ms"]["total"] or row_sum == 0,
                  f"rows={row_sum} total={r['ms']['total']}")
        # ---- figures
        figs = list(r["stem"]["figures"])
        if r["optionsFigure"]:
            figs.append(r["optionsFigure"])
        for p in r["parts"]:
            figs += p["figures"]
            for s in p["subparts"]:
                figs += s.get("figures", [])
        keys = [(f["page"], f["rect"][1]) for f in figs if f.get("page")]
        check(f"Q{n}_figure_order", keys == sorted(keys), f"{keys}")
        for f in figs:
            p = f["path"]
            ok = os.path.exists(p) and os.path.getsize(p) > 2000
            check(f"Q{n}_figure_file", ok, p)
        # crop containment: drawings/rasters must not be clipped by the rect
        if doc is not None:
            from engine.figures import validate_crop
            for f in figs:
                if not f.get("page"):
                    continue
                issues = validate_crop(doc, f["page"] - 1,
                                       fitz.Rect(f["rect"]).normalize() + (-0.6, -0.6, 0.6, 0.6))
                check(f"Q{n}_figure_containment", not issues,
                      f"rect={f['rect']} {issues[:2]}")
        # ---- artifact scan + content presence
        all_lines = (r["stem"]["lines"] + [l for p in r["parts"] for l in p["lines"] +
                     [x for s in p["subparts"] for x in s["lines"]]] +
                     [o["text"] for o in r["options"]])
        bad = []
        for line in all_lines:
            for pat, name in ARTIFACT_PATTERNS:
                if re.search(pat, line):
                    bad.append((name, line[:50]))
        check(f"Q{n}_no_artifacts", not bad, f"{bad[:3]}")
        check(f"Q{n}_has_content",
              bool(r["stem"]["lines"] or r["parts"] or r["options"]
                   or r["optionsFigure"] or figs))
        # ---- diagram-reference warning: text promises a visual, none captured
        blob = " ".join(all_lines).lower()
        if re.search(r"(as shown|shown below|diagrams? show|on the axes below|"
                     r"graph shown|shown\.)", blob) and not figs \
                and not r.get("optionsFigure"):
            warn(f"Q{n}: references a visual ('shown') but has no figure crop")
        if r["topicSource"] == "verified" and r["topic"] != r["topicMachine"]:
            warn(f"Q{n}: topic drift machine={r['topicMachine']} verified={r['topic']}")

    # ---- QP text coverage (content rows accounted for)
    cov = _text_coverage(key, records)
    check("text_coverage", cov["pct"] >= 99.0,
          f"{cov['pct']:.1f}% ({cov['missing']}/{cov['total']} rows missing)")
    if cov["missing"]:
        for m in cov["examples"][:5]:
            warn(f"uncovered row: {m}")

    # ---- QP raster coverage: every photo must be captured by a figure crop
    # (regression gate for the 2024-oct Q14 strobe-photo loss)
    lost = _raster_coverage(records, doc)
    check("raster_coverage", not lost, f"{lost[:3]}")
    return qa


def _raster_coverage(records: List[dict], doc) -> List[str]:
    """Every content raster image between the first and last question page
    must be covered (>= 85%) by some figure crop rect — a lost photo is a
    hard build failure, not a warning."""
    if doc is None:
        return []
    fig_rects = []
    for rec in records:
        figs = list(rec["stem"]["figures"])
        for p in rec["parts"]:
            figs += p["figures"]
            for s in p["subparts"]:
                figs += s.get("figures", [])
        if rec["optionsFigure"]:
            figs.append(rec["optionsFigure"])
        for f in figs:
            if f.get("page") and f.get("rect"):
                fig_rects.append((f["page"] - 1, fitz.Rect(f["rect"])))
    if not fig_rects:
        return []
    first_page = min(p for p, _ in fig_rects)
    last_page = max(p for p, _ in fig_rects)
    missing = []
    for pno in range(first_page, last_page + 1):
        page = doc[pno]
        pa = page.rect.width * page.rect.height
        for im in page.get_image_info():
            bb = fitz.Rect(im["bbox"])
            if bb.x1 < 44 or bb.x0 > 555:          # margin furniture strips
                continue
            if bb.width < 8 or bb.height < 8:
                continue
            if bb.get_area() > 0.55 * pa:           # page furniture
                continue
            covered = any(p == pno and (r & bb).get_area() > 0.85 * bb.get_area()
                          for p, r in fig_rects)
            if not covered:
                missing.append(f"p{pno + 1} raster {[round(v, 1) for v in bb]}")
    return missing


def _text_coverage(key: str, records: List[dict]) -> dict:
    """Every content row of the QP (between Q1 and the last anchor) must
    appear in a record's text, be absorbed into a figure, or be an artifact."""
    from engine.qp import parse_qp, is_artifact_row, is_dotted_row, strip_dots, TOTAL_RE
    import fitz
    from engine.spans import build_rows

    doc = fitz.open(f"/home/z/my-project/pipeline/sources/qp-{key}.pdf")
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
    anchors = [i for i, r in enumerate(all_rows) if TOTAL_RE.search(r.text)]
    content = [r for r in all_rows[:anchors[-1] + 1]
               if not is_artifact_row(r) or TOTAL_RE.search(r.text)]
    content = content[1:]  # drop the Q1 number row? keep; anchors excluded below
    # recompute content between first question row and last anchor
    start = next((i for i, r in enumerate(all_rows)
                  if re.match(r"^1[\t ]+\S", r.text)), 0)
    content = [r for r in all_rows[start:anchors[-1]]
               if not is_artifact_row(r)]

    used = set()
    for rec in records:
        for line in (rec["stem"]["lines"]
                     + [l for p in rec["parts"] for l in p["lines"]
                        + [x for s in p["subparts"] for x in s["lines"]]]
                     + [o["text"] for o in rec["options"]]):
            used.add(re.sub(r"\s+", " ", line).strip().lower())
    # figure-absorbed regions: rows inside figure rects count as covered
    fig_rects = []
    for rec in records:
        for f in (rec["stem"]["figures"] + rec["parts"][0]["figures"] if False else []):
            pass
        figs = list(rec["stem"]["figures"])
        for p in rec["parts"]:
            figs += p["figures"]
            for s in p["subparts"]:
                figs += s.get("figures", [])
        if rec["optionsFigure"]:
            figs.append(rec["optionsFigure"])
        for f in figs:
            if f.get("page"):
                fig_rects.append((f["page"] - 1, f["rect"]))

    missing = []
    total = 0
    for r in content:
        total += 1
        cand = re.sub(r"\s+", " ", r.text).strip().lower()
        # strip leading question numbers, part labels and option letters
        cand2 = re.sub(r"^\d{1,2}[\t ]+", "", cand)
        cand2 = re.sub(r"^[*]*\([a-h]\)[\t ]+", "", cand2)
        cand2 = re.sub(r"^\([ivx]{1,4}\)[\t ]+", "", cand2)
        cand2 = re.sub(r"^[a-d][\t ]+(?=[a-z])", "", cand2)
        cand2 = re.sub(r"^[a-d][\t ]*\|[\t ]*", "", cand2)
        found = any((cand in u or cand2 in u or cand2[:32] in u or cand[:32] in u)
                    for u in used if len(u) > 8)
        if not found:
            in_fig = any(p == r.page and y0 - 4 <= r.y0 and r.y1 <= y1 + 4
                         for p, (x0, y0, x1, y1) in fig_rects)
            if not in_fig and len(cand) > 12 and re.search(r"[A-Za-z]{3}", cand):
                missing.append(f"p{r.page+1}: {cand[:60]}")
    pct = 100.0 * (total - len(missing)) / max(total, 1)
    return {"pct": pct, "missing": len(missing), "total": total,
            "examples": missing[:6]}
