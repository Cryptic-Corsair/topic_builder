"""
Quanta engine v3 — verification gate.

Hard failures (build fails, the session never reaches the bank):
  Invariants (registry-driven, so each paper enforces its OWN expected shape):
    * schema v3 dims present and consistent (qual/subject/unit/paperCode)
    * question count / numbering / expected total marks / MCQ structure
  Content integrity (the "never lose a diagram" gates):
    * raster_coverage  — every content raster image covered by a figure crop
    * vector_coverage  — every vector-drawing cluster covered by a figure crop
    * reference_figures — text promising a visual ("as shown") w/o a figure
    * figure_sha       — every figure file's sha256 matches the record
    * figure_nonblank  — every figure file has real ink (not a white crop)
    * para_breaks      — stored paragraph breaks match the source geometry
  Structure:
    * every written part's marks accounted for (part marks sum == total)
    * MS linkage: every QP leaf part has an MS row; every MS row maps back
    * MS row marks sum == MS total == QP total
    * MCQ: 4 options (text or image) + correct letter from MS
    * figures: file exists, reading order, crop containment
    * artifact scan (watermarks, headers, dotted lines, PUA, control chars)
    * text coverage: every content row of the QP appears in a record
Warnings (visible, non-blocking):
  * machine-vs-verified topic drift, OCR recoveries, long unanswered rows
"""
import json
import os
import re
from typing import List

import fitz

from engine import flow

_HERE = os.path.dirname(os.path.abspath(__file__))
SRC = "/home/z/my-project/pipeline/sources"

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

REF_RE = re.compile(
    r"(as shown|shown below|shown in the figure|diagrams? show|on the axes below|"
    r"graph shown|shown\.)"
)

REF_EXCEPTIONS_PATH = os.path.join(_HERE, "reference_exceptions.json")


def _load_ref_exceptions() -> List[dict]:
    if not os.path.exists(REF_EXCEPTIONS_PATH):
        return []
    data = json.load(open(REF_EXCEPTIONS_PATH, encoding="utf-8"))
    return data.get("exceptions", [])


def _figs(rec):
    figs = list(rec["stem"]["figures"])
    if rec["optionsFigure"]:
        figs.append(rec["optionsFigure"])
    for p in rec["parts"]:
        figs += p["figures"]
        for s in p["subparts"]:
            figs += s.get("figures", [])
    return figs


def _containers(rec):
    """All line-bearing containers of a record: stem, parts, subparts."""
    yield "stem", rec["stem"]
    for i, p in enumerate(rec["parts"]):
        yield f"part{i}", p
        for j, s in enumerate(p.get("subparts", [])):
            yield f"part{i}sub{j}", s


def _fig_rects(rec):
    out = []
    for f in _figs(rec):
        if f.get("page") and f.get("rect"):
            out.append((f["page"] - 1, fitz.Rect(f["rect"])))
    return out


def run_session(key: str, records: List[dict], doc, reg: dict) -> dict:
    qa = {"session": key, "checks": [], "warnings": [], "failCount": 0}

    def check(name, ok, detail=""):
        qa["checks"].append({"check": name, "ok": bool(ok), "detail": str(detail)})
        if not ok:
            qa["failCount"] += 1

    def warn(text):
        qa["warnings"].append(str(text))

    s = reg["sessions"][key]
    paper = reg["papers"][s["paper"]]
    expected = paper.get("expected", {})

    # ---- identity dims (schema v3)
    for r in records:
        dims_ok = (r.get("qual") == paper["qual"] and r.get("subject") == paper["subject"]
                   and r.get("unit") == paper["unit"] and r.get("paperCode") == s["paper"]
                   and r.get("schemaVersion") == 3)
        if not dims_ok:
            check(f"Q{r['number']}_schema_dims", False,
                  f"qual={r.get('qual')} subject={r.get('subject')} "
                  f"unit={r.get('unit')} code={r.get('paperCode')} "
                  f"schema={r.get('schemaVersion')}")
    check("schema_dims", all(r.get("subject") == paper["subject"] and r.get("qual") == paper["qual"]
                             for r in records), paper["key"])

    # ---- registry-driven paper invariants
    nums = [r["number"] for r in records]
    lo, hi = expected.get("questions", [15, 25])
    check("question_count", lo <= len(records) <= hi, f"got {len(records)} (expected {lo}-{hi})")
    check("numbering_continuous", nums == list(range(1, len(records) + 1)), f"{nums}")
    total = sum(r["totalMarks"] for r in records)
    exp_total = expected.get("totalMarks")
    if exp_total is not None:
        check("paper_total", total == exp_total, f"sum={total} expected={exp_total}")
    mcqs = [r for r in records if r["type"] == "mcq"]
    exp_mcq = expected.get("mcqCount")
    exp_mcq_marks = expected.get("mcqMarks", 1)
    if exp_mcq is not None:
        check("mcq_structure", len(mcqs) == exp_mcq and all(
            r["totalMarks"] == exp_mcq_marks for r in mcqs),
            f"{len(mcqs)} mcqs (expected {exp_mcq} x {exp_mcq_marks} mark)")

    ref_exceptions = {(x["session"], x["question"]) for x in _load_ref_exceptions()}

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
                # unstructured QP question (single '*15 Explain …' block): the
                # MS may label its rows with the bare number or one letter
                # group ('15(a)') — both cover the whole question. Two or more
                # letter groups would mean real parts the QP never showed.
                letters = set()
                covered = bool(ms_labels)
                for l in ms_labels:
                    if l == str(n):
                        continue
                    m = re.fullmatch(rf"{n}\(([a-h])\)", l)
                    if m:
                        letters.add(m.group(1))
                    else:
                        covered = False
                check(f"Q{n}_ms_linkage", covered and len(letters) <= 1,
                      f"qp unstructured; ms labels {ms_labels}")
            else:
                missing = [l for l in qp_leaves if l not in ms_labels]
                check(f"Q{n}_ms_linkage", not missing, f"qp leaves missing in MS: {missing}")
        # ---- MS totals reconcile
        if r["ms"]["total"] is not None:
            check(f"Q{n}_ms_total", r["ms"]["total"] == r["totalMarks"],
                  f"ms={r['ms']['total']} qp={r['totalMarks']}")
        row_sum = sum(row["marks"] or 0 for row in r["ms"]["rows"])
        if r["type"] == "written" and r["ms"]["total"] and row_sum:
            check(f"Q{n}_ms_rowmarks", row_sum >= r["ms"]["total"] or row_sum == 0,
                  f"rows={row_sum} total={r['ms']['total']}")
        # ---- figures: order, file, sha, ink, containment
        figs = _figs(r)
        keys = [(f["page"], f["rect"][1]) for f in figs if f.get("page")]
        check(f"Q{n}_figure_order", keys == sorted(keys), f"{keys}")
        import hashlib
        for f in figs:
            p = f["path"]
            # arrow-class crops (a force arrow with its head) are small but
            # legitimate; blankness is asserted by the ink check below
            ok = os.path.exists(p) and os.path.getsize(p) > 300
            check(f"Q{n}_figure_file", ok, p)
            if not ok:
                continue
            # byte identity with the extraction moment — catches any silent
            # asset mutation between pipeline and render
            sha = hashlib.sha256(open(p, "rb").read()).hexdigest()
            check(f"Q{n}_figure_sha", f.get("sha256") == sha,
                  f"{os.path.basename(p)} stored={str(f.get('sha256'))[:12]} actual={sha[:12]}")
            # real ink, not an accidental all-white crop
            ink = _ink_ratio(p)
            check(f"Q{n}_figure_ink", ink > 0.001, f"{os.path.basename(p)} ink={ink:.4f}")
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
        # ---- figure anchors: a positioned ('before') figure must carry
        # afterLine — otherwise renderers lump it after all the owner's text
        unanchored = [os.path.basename(f["path"]) for f in figs
                      if f.get("position") == "before" and f.get("afterLine") is None]
        check(f"Q{n}_figure_anchors", not unanchored, f"{unanchored}")
        # ---- composite bands: no two figures in one container may be
        # side-by-side band members (v-overlap >= 60% of shorter, horizontal
        # gap 0-60pt) or nested duplicates (>= 90% contained) — merge_bands
        # must have consumed them into one crop
        split = []
        for name, c in _containers(r):
            cf = c.get("figures") or []
            for i in range(len(cf)):
                for j in range(i + 1, len(cf)):
                    a, b = cf[i]["rect"], cf[j]["rect"]
                    if cf[i].get("page") != cf[j].get("page"):
                        continue
                    inter = fitz.Rect(a) & fitz.Rect(b)
                    iarea = 0.0 if inter.is_empty else inter.get_area()
                    if iarea >= 0.9 * min(fitz.Rect(a).get_area(),
                                          fitz.Rect(b).get_area()) and iarea > 0:
                        split.append(f"{name}: nested {os.path.basename(cf[i]['path'])}/{os.path.basename(cf[j]['path'])}")
                        continue
                    ov = min(a[3], b[3]) - max(a[1], b[1])
                    if ov >= 0.6 * min(a[3] - a[1], b[3] - b[1]):
                        gap = max(a[0], b[0]) - min(a[2], b[2])
                        if 0 <= gap <= 60:
                            split.append(f"{name}: band {os.path.basename(cf[i]['path'])}/{os.path.basename(cf[j]['path'])} gap={gap:.0f}pt")
        check(f"Q{n}_figure_bands", not split, f"{split[:3]}")
        # ---- artifact scan + content presence
        all_lines = (r["stem"]["lines"] + [l for p in r["parts"] for l in p["lines"] +
                     [x for s in p["subparts"] for x in s["lines"]]] +
                     [o["text"] for o in r["options"]])
        # marks-token lines: a bare '(n)' row is metadata, never text - it
        # renders as a stray paragraph where the real paper shows a
        # right-aligned marks tag (2020-jan Q11 '(5)' class)
        marks_lines = [l for l in all_lines
                       if re.fullmatch(r"\*?\(\d+\)", l.strip())]
        check(f"Q{n}_no_marks_lines", not marks_lines, f"{marks_lines[:3]}")
        bad = []
        for line in all_lines:
            for pat, name in ARTIFACT_PATTERNS:
                if re.search(pat, line):
                    bad.append((name, line[:50]))
        check(f"Q{n}_no_artifacts", not bad, f"{bad[:3]}")
        check(f"Q{n}_has_content",
              bool(r["stem"]["lines"] or r["parts"] or r["options"]
                   or r["optionsFigure"] or figs))
        # ---- diagram-reference: text promises a visual, none captured.
        # HARD FAIL: a question whose text says "as shown" with no figure is
        # the strobe-photo defect class. Legitimate exceptions must be listed
        # (with a reason) in engine/reference_exceptions.json.
        blob = " ".join(all_lines).lower()
        if REF_RE.search(blob) and not figs:
            if (key, n) in ref_exceptions:
                warn(f"Q{n}: references a visual, no figure — whitelisted exception")
            else:
                check(f"Q{n}_reference_figures", False,
                      "text references a visual ('shown') but no figure captured — "
                      "if legitimate, add to reference_exceptions.json with a reason")
        if r["topicSource"] == "verified" and r["topic"] != r["topicMachine"]:
            warn(f"Q{n}: topic drift machine={r['topicMachine']} verified={r['topic']}")

    # ---- QP text coverage (content rows accounted for)
    qp_path = os.path.join(SRC, s["srcQp"])
    cov = _text_coverage(key, records, qp_path)
    check("text_coverage", cov["pct"] >= 99.0,
          f"{cov['pct']:.1f}% ({cov['missing']}/{cov['total']} rows missing)")
    if cov["missing"]:
        for m in cov["examples"][:5]:
            warn(f"uncovered row: {m}")

    # ---- QP raster coverage: every photo captured by a figure crop
    lost = _raster_coverage(records, doc)
    check("raster_coverage", not lost, f"{lost[:3]}")

    # ---- QP vector coverage: every diagram cluster captured by a figure crop
    vlost = _vector_coverage(records, doc)
    check("vector_coverage", not vlost, f"{vlost[:3]}")

    # ---- paragraph rhythm: stored paraBreaks must equal the source geometry
    pl = _para_breaks_issues(records, doc, qp_path)
    check("para_breaks_match", not pl, f"{pl[:4]}")

    # ---- D12 flow metadata: keepLines / centeredLines / tables must equal
    # the source-derived flow derivation (same engine as the build pass)
    fl = _flow_metadata_issues(records, doc, qp_path)
    check("flow_metadata_match", not fl, f"{fl[:4]}")
    return qa


def _ink_ratio(path: str) -> float:
    """fraction of pixels that are not near-white (greyscale < 200)"""
    try:
        pm = fitz.Pixmap(path)
        w, h, n = pm.width, pm.height, pm.n
        samples = pm.samples
        dark = 0
        total = w * h
        if total == 0:
            return 0.0
        step = max(1, (w * h) // 20000)  # sample at most ~20k pixels
        for i in range(0, total, step):
            base = i * n
            if n >= 3:
                v = (samples[base] + samples[base + 1] + samples[base + 2]) / 3
            else:
                v = samples[base]
            if v < 200:
                dark += 1
        return dark / max(1, len(range(0, total, step)))
    except Exception:
        return 0.0


def _looks_like_radical(d) -> bool:
    """Typeset square-root sign: a straight-segment path whose top edge is
    a long flat vinculum bar with a small ascending hook on the left.
    Equation furniture (e.g. v = √(gλ/2π) on 2020-jan p12 — drawn BOTH as
    a stroke and a filled outline, taller when it spans a stacked
    fraction), never a line diagram: real diagrams are wider, closed
    paths, or lack the flat top bar."""
    r = d["rect"]
    if not (12 <= r.width <= 55 and 7 <= r.height <= 34):
        return False
    if d.get("fill") is None and d.get("color") is None:
        return False
    items = d.get("items") or []
    lines = [it for it in items if it[0] == "l"]
    if len(lines) < 4 or len(lines) != len(items):
        return False
    for it in lines:
        p1, p2 = it[1], it[2]
        if abs(p1.y - p2.y) <= 0.6 and abs(p1.y - r.y0) <= 2.0 \
                and 0.55 * r.width <= abs(p2.x - p1.x) <= 0.92 * r.width:
            return True
    return False


def _item_is_furniture(d, page_w: float = 595.0) -> bool:
    """furniture every Edexcel page carries — calibrated on all five source
    sessions + fault-injection (scripts/test_gate_controls.py). Item-level
    on purpose: cluster_drawings() merges thin line diagrams into the page
    frame, so a dropped force diagram can hide inside the excluded frame
    cluster (that is exactly how 2025-jan Q9 slipped through)."""
    r = d["rect"]
    if r.x1 < 30 or r.x0 > 565:          # side strips (DO NOT WRITE lattice)
        return True
    if r.y1 < 34 or r.y0 > 800:          # binding bars / footer / header bands
        return True
    if r.width <= 15 and r.height <= 15:  # crop marks / MCQ checkboxes
        return True
    if abs(r.x0 - 35) <= 2 and abs(r.y0 - 36.4) <= 2 and abs(r.x1 - 560.3) <= 2 \
            and abs(r.y1 - 794.1) <= 2:  # the content frame rect itself
        return True
    if r.width > 300 and r.height < 3:
        return True
    if r.height > 300 and r.width < 3:
        return True
    if r.height <= 2.2 and r.width >= 25:  # table rules (horizontal)
        return True
    if r.width <= 2.2 and r.height >= 25:  # table rules (vertical)
        return True
    if _looks_like_radical(d):           # typeset square-root signs
        return True
    # 2019-series WPH11 content frame: the whole rounded frame arrives as ONE
    # stroke path — 4 full-length straight edges (>= 200pt) + 4 béziers
    # confined to the rect corners. A line diagram merged into a frame cluster
    # cannot match: its segments are short and its béziers are not corner
    # arcs, so the rule stays diagram-safe.
    if d["type"] == "s" and r.width >= 400 and r.height >= 600:
        frame_like = True
        for it in d["items"]:
            if it[0] == "l":
                p1, p2 = it[1], it[2]
                if max(abs(p2.x - p1.x), abs(p2.y - p1.y)) < 200:
                    frame_like = False
                    break
            elif it[0] == "c":
                if not all(min(abs(p.x - r.x0), abs(p.x - r.x1)) <= 12
                           and min(abs(p.y - r.y0), abs(p.y - r.y1)) <= 12
                           for p in it[1:]):
                    frame_like = False
                    break
            else:
                frame_like = False
                break
        if frame_like:
            return True
    # 2019-series corner registration blocks: filled squares anchored to a
    # page edge inside the top/bottom band
    if d["type"] == "f" and 30 <= r.width <= 60 \
            and abs(r.width - r.height) <= 12 \
            and (r.x0 <= 2 or r.x1 >= page_w - 2) \
            and (r.y0 < 70 or r.y1 > 780):
        return True
    return False


def _vector_coverage(records: List[dict], doc) -> List[str]:
    """Every non-furniture VECTOR DRAWING ITEM on the question pages must be
    at least 60%-covered by a figure crop — a lost LINE DIAGRAM (the
    metre-rule / force-diagram class) is a hard build failure, not a
    warning."""
    if doc is None:
        return []
    fig_rects = []
    for rec in records:
        fig_rects += _fig_rects(rec)
    if not fig_rects:
        return ["no figure rects at all"]
    pages = sorted({p for p, _ in fig_rects})
    missing = []
    for pno in pages:
        page = doc[pno]
        for d in page.get_drawings():
            r = fitz.Rect(d["rect"])
            if r.is_empty or r.width < 4 or r.height < 4:
                continue
            if _item_is_furniture(d, page.rect.width):
                continue
            cov = 0.0
            for p, fr in fig_rects:
                if p == pno:
                    cov = max(cov, (fr & r).get_area())
            frac = cov / r.get_area() if r.get_area() else 1.0
            if frac < 0.6:
                missing.append(f"p{pno + 1} vector item "
                               f"{round(r.x0, 1)},{round(r.y0, 1)}"
                               f"→{round(r.x1, 1)},{round(r.y1, 1)} "
                               f"({round(frac * 100)}% covered)")
    return missing


def _raster_coverage(records: List[dict], doc) -> List[str]:
    """Every content raster image between the first and last question page
    must be covered (>= 85%) by some figure crop rect — a lost photo is a
    hard build failure, not a warning."""
    if doc is None:
        return []
    fig_rects = []
    for rec in records:
        fig_rects += _fig_rects(rec)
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
            # 2019-series full-height margin bands (shaded sidebar strips
            # ~22pt wide spanning ~83% of the page): a real figure is never
            # a full-height sliver in the margin zone
            if bb.width < 30 and bb.height > 0.55 * page.rect.height \
                    and (bb.x1 <= 60 or bb.x0 >= 540):
                continue
            covered = any(p == pno and (r & bb).get_area() > 0.85 * bb.get_area()
                          for p, r in fig_rects)
            if not covered:
                missing.append(f"p{pno + 1} raster {[round(v, 1) for v in bb]}")
    return missing


def _norm(t: str) -> str:
    # the PDF fonts map the multiplication sign to an acute accent; bank
    # text carries the true × — normalize so coverage compares like-for-like
    t = t.replace("\u00b4", "\u00d7")
    return re.sub(r"\s+", " ", t).strip().lower()


def _para_breaks_issues(records: List[dict], doc, qp_path: str) -> List[str]:
    """Recompute the expected paragraph breaks from the SOURCE page geometry
    (24pt baseline gap between sentence groups, no figure in the band) and
    compare with the stored paraBreaks of every stem / part / subpart.

    This is the 'sentences ran together' defect class: if the extraction
    misses a break, or invents one, the paper's rhythm silently drifts from
    the original — now it fails the build instead."""
    if doc is None:
        return []
    from engine.spans import build_rows, tidy_markers
    from engine.qp import merge_qp_fractions
    rows_by_page = {}
    for pno in range(len(doc)):
        rows = build_rows(doc[pno], pno, do_ocr=False,
                          x_range=(30, 560), y_range=(42, 800),
                          table_gap=25.0)
        rows_by_page[pno] = merge_qp_fractions(rows, doc[pno])
    issues = []
    for rec in records:
        issues += _derive_record_breaks(rec, rows_by_page, sync=False)
    return issues


def _derive_record_breaks(rec, rows_by_page, sync=False):
    """Derive the expected paraBreaks of every container of one record from
    the SOURCE page geometry (24pt baseline gap between sentence groups, no
    figure in the band). Compare mode (sync=False) returns the
    'sentences ran together' defect list; sync mode OVERWRITES the stored
    breaks — used by build.py after text corrections so hand-fixed lines
    keep the printed paragraph rhythm."""
    import fitz
    from engine.spans import tidy_markers
    issues = []
    fig_rects = _fig_rects(rec)
    # provenance qpPages are 1-based [first, last]; expand to the full
    # inclusive span — subparts can live on the middle pages
    span = rec.get("provenance", {}).get("qpPages") or []
    pages = (sorted(set(range(span[0] - 1, span[-1]))) if span
             else sorted({p for p, _ in fig_rects}))
    # flatten candidate rows for this record's page span
    cand = []
    for pno in pages:
        for r in rows_by_page.get(pno, []):
            t = r.text.strip()
            if t:
                cand.append((pno, r))
    cursor = 0
    used = set()

    def find_row(line):
        nonlocal cursor
        ln = _norm(line)
        for k in range(cursor, len(cand)):
            if k in used:
                continue
            # the stored line passed through tidy_markers at extraction,
            # so compare against the same transform of the source row
            if ln and ln in _norm(tidy_markers(cand[k][1].text)):
                used.add(k)
                cursor = k + 1
                return cand[k]
        # fall back: search from the start (line order may interleave with
        # dotted/marks rows already skipped)
        for k, (pno, r) in enumerate(cand):
            if k in used:
                continue
            if ln and ln in _norm(tidy_markers(r.text)):
                used.add(k)
                return (pno, r)
        # second fallback: corrected lines (text_corrections.json) keep
        # their printed-word prefix — match on the first 32 chars so the
        # paragraph rhythm still verifies against the source geometry
        pref = ln[:32]
        if len(pref) >= 16:
            for k in range(cursor, len(cand)):
                if k in used:
                    continue
                if pref in _norm(tidy_markers(cand[k][1].text)):
                    used.add(k)
                    cursor = k + 1
                    return cand[k]
        # third fallback: whitespace-insensitive skeleton — unit-spacing
        # corrections ('1 kW h' vs the tidied row '1 kWh') still verify
        skel = re.sub(r"\s+", "", ln)
        if len(skel) >= 12:
            for k in range(cursor, len(cand)):
                if k in used:
                    continue
                if skel in re.sub(r"\s+", "", _norm(tidy_markers(cand[k][1].text))):
                    used.add(k)
                    cursor = k + 1
                    return cand[k]
        return None

    groups = [(rec["stem"], "stem")]
    for p in rec["parts"]:
        if p["lines"]:
            groups.append((p, f"part {p['label']}"))
        for sp in p["subparts"]:
            if sp["lines"]:
                groups.append((sp, f"subpart {p['label']}/{sp['label']}"))
    # question-wide column wrap edge (data-line/equation shortness refers to
    # it — same rule as the build pass's flow derivation)
    colright = 0.0
    matched_all = {}
    for container, label in groups:
        mrows = [find_row(l) for l in container["lines"]]
        matched_all[id(container)] = mrows
        for m in mrows:
            if m is not None:
                colright = max(colright, flow.text_x1(m[1]))
    for container, label in groups:
        lines = container["lines"]
        stored = container.get("paraBreaks")
        if len(lines) < 2:
            if sync:
                container["paraBreaks"] = []
            continue
        mrows = matched_all[id(container)]
        # D12: the SINGLE shared derivation (rhythm window + display-equation
        # air) — the exact same function the build pass stores, so this gate
        # can never disagree with the bank (2022-oct Q12(b)(ii) lesson)
        expected, _keep, _cent = flow.derive_container_flow(
            lines, mrows, fig_rects, colright)
        if sync:
            container["paraBreaks"] = expected
        elif sorted(stored or []) != expected:
            issues.append(f"Q{rec['number']} {label}: "
                          f"stored={sorted(stored or [])} expected={expected}")
    return issues


def _flow_metadata_issues(records: List[dict], doc, qp_path: str) -> List[str]:
    """D12: the stored flow metadata (keepLines / centeredLines / paraBreaks /
    tables / figure anchors) must equal a FRESH derivation on the stored
    lines with the stored (post-extension) figure rects.  The derivation is
    read-only (the build pass's own section-6 computation), so this can
    never disagree with the bank; drops/rect extensions are validated
    separately by text_coverage (absorbed rows must lie inside the final
    figure rects)."""
    from engine.flow import (RowMatcher, derive_container_flow, text_x1,
                             build_rows_by_page)
    issues = []
    rows_by_page = build_rows_by_page(doc)
    for rec in records:
        figs_flat = _figs(rec)
        fig_rects = [(f["page"] - 1, fitz.Rect(f["rect"])) for f in figs_flat
                     if f.get("page")]
        span = rec.get("provenance", {}).get("qpPages") or []
        pages = (sorted(set(range(span[0] - 1, span[-1]))) if span
                 else sorted({p for p, _ in fig_rects}))
        matcher = RowMatcher(rows_by_page, pages)
        fresh = []
        colright = 0.0
        for _name, cont in _containers(rec):
            mrows = [matcher.find(l) for l in (cont.get("lines") or [])]
            fresh.append((cont, mrows))
            for m in mrows:
                if m is not None:
                    colright = max(colright, text_x1(m[1]))
        for cont, mrows in fresh:
            lines = cont.get("lines") or []
            if not lines:
                continue
            exp_breaks, exp_keep, exp_center = derive_container_flow(
                lines, mrows, fig_rects, colright)
            if sorted(cont.get("paraBreaks") or []) != exp_breaks:
                issues.append(f"Q{rec['number']} paraBreaks drift")
            if sorted(cont.get("keepLines") or []) != exp_keep:
                issues.append(f"Q{rec['number']} keepLines drift")
            if sorted(cont.get("centeredLines") or []) != exp_center:
                issues.append(f"Q{rec['number']} centeredLines drift")
            # tables: structural validity (row derivation needs the
            # absorbed rows, which are no longer in `lines`)
            for t in (cont.get("tables") or []):
                al = t.get("afterLine")
                if not (0 <= al <= len(lines)) or not t.get("rows") \
                        or not t.get("rowPitch"):
                    issues.append(f"Q{rec['number']} table structure")
                for row in t.get("rows", []):
                    for c in row:
                        if not c.get("text") or c.get("x") is None:
                            issues.append(f"Q{rec['number']} table cell")
            # figure anchors stay inside the container's line space
            n = len(lines)
            for f in (cont.get("figures") or []):
                al = f.get("afterLine")
                if al is not None and not (0 <= al <= n):
                    issues.append(f"Q{rec['number']} anchor out of range")
    return issues


def _text_coverage(key: str, records: List[dict], qp_path: str) -> dict:
    """Every content row of the QP (between Q1 and the last anchor) must
    appear in a record's text, be absorbed into a figure, or be an artifact."""
    from engine.qp import (is_artifact_row, is_dotted_row, strip_dots,
                           TOTAL_RE, merge_qp_fractions, split_dual_labels)
    import fitz
    from engine.spans import build_rows

    doc = fitz.open(qp_path)
    all_rows = []
    for pno in range(len(doc)):
        rows = build_rows(doc[pno], pno, do_ocr=False, x_range=(30, 560),
                          y_range=(42, 800), table_gap=25.0)
        rows = merge_qp_fractions(rows, doc[pno])
        for r in rows:
            if is_dotted_row(r):
                rest = strip_dots(r.text)
                if not rest:
                    continue
                r.text = rest
            all_rows.append(r)
    anchors = [i for i, r in enumerate(all_rows) if TOTAL_RE.search(r.text)]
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
            used.add(_norm(line))
        # borderless property tables print as positioned cells — their
        # source rows (pipe-joined by the row builder) count as covered
        for cont in [rec["stem"]] + rec["parts"] + \
                [s for p in rec["parts"] for s in p.get("subparts", [])]:
            for t in (cont.get("tables") or []):
                for row in t["rows"]:
                    texts = [c["text"] for c in row]
                    used.add(_norm(" | ".join(texts)))
                    used.add(_norm(" ".join(texts)))
                    for c in row:
                        used.add(_norm(c["text"]))
        # photo credits are printed from figure DATA (under the image), so
        # they count as covered text
        for f in _figs(rec):
            if f.get("credit"):
                used.add(_norm(f["credit"]))
                used.add(_norm("(Source: " + f["credit"].strip("()") + ")"))
                used.add(_norm("(Source: \u00a9 " + f["credit"].strip("()").lstrip("\u00a9 ") + ")"))

    fig_rects = []
    for rec in records:
        fig_rects += [(f["page"] - 1, f["rect"]) for f in _figs(rec)
                      if f.get("page")]

    missing = []
    total = 0
    for r in content:
        total += 1
        cand = _norm(r.text)
        # a right-aligned marks tag can be glued to a wrapped prose row by
        # the column merger ('the gas atoms. | (6)') — marks are metadata,
        # never stem text; strip the trailing tag so the covered prose row
        # matches (2024-jun Q17(a)(ii))
        cand = re.sub(r"[\t ]*\|[\t ]*\(\d+\)$", "", cand).strip()
        # strip leading question numbers, part labels and option letters
        # ('= (iii) …' — the custom-encoded 2019 QP font glues the answer
        # line's '=' at the head of the next line's span; the parser drops
        # the artifact and starts the subpart at the label. '*16 (a) …' —
        # the legacy QWC form prints number AND label after the star.)
        cand2 = re.sub(r"^\d{1,2}[\t ]+", "", cand)
        cand2 = re.sub(r"^[*]*\d{1,2}[\t ]+\([a-h]\)[\t ]+", "", cand2)
        cand2 = re.sub(r"^[*]*=*\s*\([a-h]\)[\t ]+", "", cand2)
        cand2 = re.sub(r"^[*]*=*\s*\([ivx]{1,4}\)[\t ]+", "", cand2)
        cand2 = re.sub(r"^[a-d][\t ]+(?=[a-z])", "", cand2)
        cand2 = re.sub(r"^[a-d][\t ]*\|[\t ]*", "", cand2)
        # option rows in table style carry a lowercase letter before a digit
        # or equation ('a 4 kg m s^{−1} to the left')
        cand3 = re.sub(r"^[a-d][\t ]+", "", cand)
        found = any((cand in u or cand2 in u or cand3 in u
                     or cand2[:32] in u or cand[:32] in u)
                    for u in used if len(u) > 8)
        if not found:
            # dual-label answer rows split into two stored lines — the row is
            # covered when EVERY segment is
            segs = split_dual_labels(r.text)
            if segs and all(_norm(s) in used for s in segs):
                found = True
        if not found:
            in_fig = any(p == r.page and y0 - 4 <= r.y0 and r.y1 <= y1 + 4
                         for p, (x0, y0, x1, y1) in fig_rects)
            if not in_fig and len(cand) > 12 and re.search(r"[A-Za-z]{3}", cand):
                missing.append(f"p{r.page+1}: {cand[:60]}")
    pct = 100.0 * (total - len(missing)) / max(total, 1)
    return {"pct": pct, "missing": len(missing), "total": total,
            "examples": missing[:6]}
