"""
Quanta engine v2 — question paper parser.

Anchors on "(Total for Question N = M marks)". Produces question records with
  * stem / parts / subparts (combined '(b) (i)' labels handled)
  * geometry-based superscripts (from spans core)
  * MCQ options as TEXT when cleanly extractable (incl. table rows joined
    with ' | '), otherwise as a validated image crop incl. header band
  * figures ordered by reading position and anchored to their owner
    (stem or part, before/after)
  * shared-context MCQ groups ("Questions 5 and 6 refer to ...")
"""
import os
import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

import fitz

from .spans import (build_rows, tidy_markers, Row, fraction_rules,
                    row_text_with_fractions, spans_text)
from . import figures as FG

TOTAL_RE = re.compile(r"\(Total for Question (\d+) = (\d+) marks?\)")
DOTS_RE = re.compile(r"\.{6,}")
PART_RE = re.compile(r"^(\*?)\(([a-h])\)\s*")
SUB_RE = re.compile(r"^(\*?)\(([ivx]{1,4})\)\s*")

# "Sketch on the axes below", "Complete the free-body diagram", "Plot a
# graph" — the part whose answer space is a FIGURE the student draws on.
# The real booklet prints that figure after the (N) marks line INSTEAD of
# dotted answer rows (2020-jan Q13b, 2021-jan Q18a, 2025-jun Q20b ...).
# IMPERATIVE only: the instruction starts its sentence. Declarative
# descriptions ("The student used his measurements to plot the graph of
# v against d2 shown below.") are CONTENT figures — never answer areas.
SKETCH_RE = re.compile(
    r"(?:^|(?<=[.!?])\s+)sketch\b[^.!?]{0,90}\b(axes|diagram|graph|grid)\b"
    r"|(?:^|(?<=[.!?])\s+)complete\b[^.!?]{0,90}\b(axes|diagram|graph|grid)\b"
    r"|(?:^|(?<=[.!?])\s+)(?:plot|draw)\b[^.!?]{0,90}\b(axes|diagram|graph|grid)\b",
    re.I)
MARK_TOK_RE = re.compile(r"^\((\d+)\)$")
OPT_LETTER_RE = re.compile(r"^([A-D])(?:\s+|\s*\|\s*)(.*)$")
SHARED_RE = re.compile(
    r"^Questions (\d+) (?:and|to) (\d+) refer to the (?:following\s+)?information\.?\s*$",
    re.I)
# marks cell with dot/pipe residue ('. | (5)' — dotted answer line + marks
# token grouped into one row) and the tail form ('…? | (1)' — marks token
# sharing the question's baseline, column-joined by the row builder)
MARKS_ROW_RE = re.compile(r"^[\s.·|]*\((\d+)\)[\s.·|]*$")
MARKS_TAIL_RE = re.compile(r"[ \t]*\|[ \t]*\((\d+)\)\s*$")

ARTIFACT_PREFIXES = [
    "DO NOT WRITE", "Turn over", "BLANK PAGE", "Pearson Edexcel",
    "Paper Reference", "You must have:", "Total Marks", "Instructions",
    "Information", "Advice", "Answer ALL questions", "SECTION A", "SECTION B",
    "For questions 1–10", "Answer ALL questions in the spaces provided",
    "Please check the examination details", "Candidate surname",
    "Candidate Number", "International Advanced", "UNIT 1:", "Scientific",
    "Other names", "Time:", "WPH11/", "Morning", "Afternoon",
    "Reading", "Writing", "Sources:", "EVERY EFFORT", "acknowledged",
    "Copyright", "Question paper", "centres", "authorised",
    "Section A begins on the next page", "Section B begins on the next page",
]


def is_artifact_row(r: Row) -> bool:
    t = r.text.strip()
    if not t:
        return True
    if TOTAL_RE.search(t):
        return True
    if re.match(r"^\*?[Pp]\d{3,}", t):
        return True
    # an answer-label row ('Reading on voltmeter =', 'Thickness of layer of
    # carbon =') is the question's own answer-space content, never page
    # furniture: the 'Reading' prefix would otherwise eat it (wph12-2023-oct
    # Q13(ii) lost its label row exactly this way). Same guard as flow.py's
    # classify_leak (_DUAL_SEG_RE twin).
    if _DUAL_SEG_RE.match(t):
        return False
    # bare page numbers only count in the footer/header bands
    if re.match(r"^\d{1,2}$", t) and (r.y0 > 700 or r.y0 < 52):
        return True
    for a in ARTIFACT_PREFIXES:
        if t.startswith(a):
            return True
    if "©" in t and len(t) < 60 and not re.search(r"[a-z]{4,}\s[a-z]{4,}", t.replace("©", "")):
        return True
    if re.match(r"^TOTAL FOR SECTION", t, re.I):
        return True
    return False


def strip_dots(t: str) -> str:
    t = DOTS_RE.sub("", t)
    t = t.strip(" |").strip()
    # punctuation-only residue (period after a dotted answer line). The
    # alnum test MUST include Greek: physics label rows like 'θ = ......'
    # (2024-jan Q18(ii)) carry no ASCII letter — dropping them silently
    # deleted the answer-label line from the part.
    if t and not re.search(r"[A-Za-z0-9\u0370-\u03ff\u1f00-\u1fff]", t):
        return ""
    return t


# an answer row can hold TWO answer fields side by side
# ('Magnitude of v = ..... Direction of v = .....'): the renderers print one
# label per answer row, so the row must split into two stored lines.
# Detection: the dot-stripped text separates into 2-3 segments (2+ space
# gaps — where the dotted fields were) and EVERY segment is a pure label.
_DUAL_SEG_RE = re.compile(
    r"^[A-Za-z0-9 ()\u03b1-\u03c9\u0391-\u03a9_^{}]{1,42}?\s*=\s*([A-Za-z\u00b0/%]{1,6}(?: [A-Za-z\u00b0/%]{1,4})?)?\s*$")


def split_dual_labels(text: str):
    segs = [s for s in re.split(r"\s{2,}", text.strip()) if s]
    if not 2 <= len(segs) <= 3:
        return None
    if not all(_DUAL_SEG_RE.match(s) for s in segs):
        return None
    return segs


def tidy_label_spaces(text: str) -> str:
    """Collapse the double space a stripped dotted field leaves inside a
    single label line ('Viscosity =  Pa s' -> 'Viscosity = Pa s')."""
    if _DUAL_SEG_RE.match(text.strip()):
        return re.sub(r"\s{2,}", " ", text).strip()
    return text


def is_dotted_row(r: Row) -> bool:
    return bool(DOTS_RE.search(r.text))


def merge_qp_fractions(rows, page):
    """Cross-row stacked fractions in QUESTION PAPER text.

    1. Bar-backed fractions: a short digit-only numerator row above a
       fraction-bar drawing, denominator row below, merge into one row
       rendered 'num / den' (2020-oct Q15 viscosity equation).
    2. Barless inline pairs ('l' over '2' mid-sentence, 2020-jan Q13): a
       short inline span sitting directly above a digit tail of the next
       row folds into 'l/2'.

    Constraints keep graph ticks and data tables out: bar-backed merges
    need an isolated bar and a non-numeric denominator; pair folds need an
    inline numerator (never a lone cell) and a 1-2 digit tail."""
    rules = [ru for ru in fraction_rules(page, max_w=160.0)
             if ru.x0 >= 60 and ru.x1 <= 556]
    if rules:
        rules = [ru for ru in rules
                 if not any(o is not ru and abs(ru.y0 - o.y0) < 45
                            and abs(ru.x0 - o.x0) < 25 for o in rules)]
    out = list(rows)
    for rule in sorted(rules, key=lambda r: r.y0):
        rs = sorted(out, key=lambda r: (r.page, r.y0))
        num = None
        for r in rs:
            if r.y1 <= rule.y0 + 3 and r.y1 >= rule.y0 - 14 \
                    and not (r.x1 < rule.x0 - 15 or r.x0 > rule.x1 + 15) \
                    and re.fullmatch(r"\d{1,2}", r.text.strip()):
                num = r  # keep the closest above
        if num is None:
            continue
        if rule.y0 < num.y1 - 0.2:
            continue  # underline inside the row's descent band, not a bar
        den = None
        for r in rs:
            if r is num:
                continue
            # tall math spans (π, ρ, sup fragments) lift the row's y0 up to
            # ~17pt above the bar; the row must still carry ink BELOW it
            if r.y0 >= rule.y0 - 20 and r.y0 <= rule.y0 + 14 \
                    and r.y1 > rule.y0 + 1 \
                    and not (r.x1 < rule.x0 - 15 or r.x0 > rule.x1 + 15) \
                    and r.text.strip() \
                    and not re.fullmatch(r"\d{1,2}", r.text.strip()):
                den = r  # closest below
                break
        if den is None or den is num:
            continue
        if (num.y1 - num.y0) > 20 or (den.y1 - den.y0) > 32:
            continue
        if max(num.y1, den.y1) - min(num.y0, den.y0) > 40:
            continue
        merged = Row(page=num.page,
                     y0=min(num.y0, den.y0), y1=max(num.y1, den.y1),
                     x0=min(num.x0, den.x0), x1=max(num.x1, den.x1),
                     spans=num.spans + den.spans)
        merged.text = row_text_with_fractions(merged, page, rules, table_gap=25.0)
        out = [r for r in out if r is not num and r is not den] + [merged]
    out.sort(key=lambda r: (r.page, r.y0))

    # barless inline stacked pairs: 'l' inline in row i, digit tail of row i+1
    for i in range(len(out) - 1):
        r1, r2 = out[i], out[i + 1]
        if r1.page != r2.page or not r1.spans or not r2.spans:
            continue
        if r1.text.count("|") > 1 or r2.text.count("|") > 1:
            continue
        s2 = r2.spans[-1]
        t2 = s2.text.strip()
        if not re.fullmatch(r"\d{1,2}", t2) or len(r2.spans) < 2:
            continue
        for s1 in r1.spans[:-1]:
            t1 = s1.text.strip()
            # single LETTER numerator only ('l' over '2'): digit or multi-char
            # fragments belong to stacked fractions and tables — folding those
            # corrupts them (e.g. '35² / 5²' became '35/5')
            if not re.fullmatch(r"[A-Za-z]", t1):
                continue
            if abs(s1.x0 - s2.x0) > 5 or abs(s1.x1 - s2.x1) > 8:
                continue
            if not (-2 <= s2.y0 - s1.y1 <= 8):
                continue
            s1.text = t1 + "/" + t2
            r1.text = spans_text(list(r1.spans), table_gap=25.0,
                                 dom_size=r1.size)
            r2.spans = r2.spans[:-1]
            r2.text = spans_text(list(r2.spans), table_gap=25.0,
                                 dom_size=r2.size)
            r2.x1 = max((s.x1 for s in r2.spans), default=r2.x1)
            break
    return out


@dataclass
class Part:
    label: Optional[str]
    marks: Optional[int]
    qwc: bool
    lines: List[str] = field(default_factory=list)
    subparts: List["Part"] = field(default_factory=list)
    figures: List[dict] = field(default_factory=list)
    para_breaks: List[int] = field(default_factory=list)
    y0: float = 0.0
    page: int = 0
    # y of the part's last text row (label row when the part has no prose),
    # used to bound the part's answer-space zone for answer-row counting
    y1: float = 0.0
    # D15 answer-space fidelity: PLAIN dotted answer rows measured in the
    # source QP for this leaf part (label rows excluded — they ride the
    # part's own lines). The real booklets size each answer space to the
    # expected response, NOT mechanically 2×marks (2021-jun Q11: three
    # 2-mark parts get 4, 5+label, 4+label rows; scaled-drawing parts get
    # none). The count ships as payload answerRows; the paper planners
    # size answer blocks from it and only fall back to the marks rule for
    # questions without a measurement (legacy WPH01/WPH12 rows).
    answer_rows: int = 0


@dataclass
class Question:
    number: int
    total_marks: int
    qtype: str          # mcq | written
    page_span: List[int]
    stem_rows: List[Row] = field(default_factory=list)
    stem_para_breaks: List[int] = field(default_factory=list)
    stem_figures: List[dict] = field(default_factory=list)
    options: List[dict] = field(default_factory=list)
    options_figure: Optional[dict] = None
    parts: List[Part] = field(default_factory=list)
    figures: List[dict] = field(default_factory=list)


def parse_qp(path: str, out_dir: str, session_key: str):
    doc = fitz.open(path)
    os.makedirs(f"{out_dir}/figures", exist_ok=True)

    # ---------------- collect filtered content rows per page
    all_rows = []
    dotted_rows_by_page = {}
    for pno in range(len(doc)):
        rows = build_rows(doc[pno], pno, do_ocr=False, x_range=(30, 560),
                          y_range=(42, 800), table_gap=25.0)
        rows = merge_qp_fractions(rows, doc[pno])
        for r in rows:
            if is_dotted_row(r):
                rest = strip_dots(r.text)
                if not rest:
                    # pure dotted answer line — marks where the answer area
                    # begins; sketch frames (empty axes) sit just above it
                    dotted_rows_by_page.setdefault(pno, []).append(r)
                    continue
                segs = split_dual_labels(rest)
                if segs:
                    # two answer fields side by side on one source row —
                    # each becomes its own line (and its own dotted answer
                    # row downstream), exactly like a single-field row
                    for seg in segs:
                        all_rows.append(Row(page=r.page, y0=r.y0, y1=r.y1,
                                            x0=r.x0, x1=r.x1, spans=[],
                                            text=seg))
                    continue
                r.text = tidy_label_spaces(rest)  # 'Distance = ...' keeps its label
            all_rows.append(r)

    anchors = [(i, int(m.group(1)), int(m.group(2)))
               for i, r in enumerate(all_rows)
               if (m := TOTAL_RE.search(r.text))]
    if not anchors:
        raise RuntimeError(f"{path}: no anchors found")
    content_rows = [r for r in all_rows
                    if not is_artifact_row(r) or TOTAL_RE.search(r.text)]

    # front-matter cutoff: start at the first row of Question 1
    q1_idx = next((i for i, r in enumerate(content_rows[:anchors[0][0]])
                   if re.match(r"^1[\t ]+\S", r.text)), None)
    if q1_idx is None:
        q1_idx = next((i for i, r in enumerate(content_rows[:anchors[0][0]])
                       if r.text.strip().startswith("SECTION A")), 0)
    content_rows = content_rows[q1_idx:]
    anchors = [(content_rows.index(all_rows[i]) if False else None) for i, _, _ in anchors]
    # recompute anchors against the filtered list
    anchors = [(j, int(m.group(1)), int(m.group(2)))
               for j, r in enumerate(content_rows)
               if (m := TOTAL_RE.search(r.text))]

    # ---------------- segment into questions
    questions: List[Question] = []
    prev_end = 0
    fig_counter = 0

    for ai, qnum, marks in anchors:
        seg = [r for r in content_rows[prev_end:ai] if not is_artifact_row(r)]
        prev_end = ai + 1
        if not seg:
            continue
        q = Question(number=qnum, total_marks=marks,
                     qtype="mcq" if qnum <= 10 else "written",
                     page_span=[seg[0].page + 1, seg[-1].page + 1])
        questions.append(q)

        # ---------- MCQ: determine the options zone
        opt_y = None
        graph_options = False
        zone = []
        if q.qtype == "mcq":
            bare = [r for r in seg if re.match(r"^[A-D]$", r.text.strip())]
            if {r.text.strip() for r in bare} == {"A", "B", "C", "D"}:
                # graph-option MCQ: options are images labelled A-D; the zone
                # starts after the question line (last '?' row above letters)
                first_bare_y = min(r.y0 for r in bare)
                qmark = [r for r in seg if r.y0 < first_bare_y
                         and r.text.rstrip().endswith("?")]
                zone_start = qmark[-1].y1 if qmark else min(r.y0 for r in seg)
                zone = [r for r in seg if r.y0 > zone_start]
                q.stem_rows = [r for r in seg if r.y0 <= zone_start]
                opt_y = zone_start
                graph_options = True
            else:
                # 2x2 graph grids whose letters ride side-by-side under the
                # graphs: build_rows merges them into single rows 'A | B' /
                # 'C | D' (2023-jun Q4). Only reachable when there are NO
                # bare letter rows — bare letters are always the real option
                # labels, and a stem diagram's own 'A | D' labels (2022-oct
                # Q2 energy-level transitions) must never win.
                grid = [r for r in seg if "|" in r.text
                        and any(c.strip() for c in r.text.split("|"))
                        and all(re.fullmatch(r"[A-D]", c.strip())
                                for c in r.text.split("|") if c.strip())]
                letters = {c.strip() for r in grid
                           for c in r.text.split("|") if c.strip()}
                # 2019-series graph grids can merge ALL four letter rows into
                # ONE visual row ('A | B C | D' — every letter within the 3pt
                # baseline tolerance), instead of the two-row 'A | B' /
                # 'C | D' form (2023-jun Q4). Same treatment: the zone starts
                # after the question line and the whole grid crops as the
                # options image.
                four_in_one = [r for r in seg
                               if re.fullmatch(r"A\s*\|?\s*B\s*\|?\s*C\s*\|?\s*D",
                                               r.text.strip())]
                if (grid and letters == {"A", "B", "C", "D"}) or four_in_one:
                    first_grid_y = min(r.y0 for r in (grid or four_in_one))
                    qmark = [r for r in seg if r.y0 < first_grid_y
                             and r.text.rstrip().endswith("?")]
                    zone_start = qmark[-1].y1 if qmark else min(r.y0 for r in seg)
                    zone = [r for r in seg if r.y0 > zone_start]
                    q.stem_rows = [r for r in seg if r.y0 <= zone_start]
                    opt_y = zone_start
                    graph_options = True
                else:
                    opt_y = _find_option_run(seg)
                    if opt_y is not None:
                        q.stem_rows = [r for r in seg if r.y0 < opt_y]
                        zone = [r for r in seg if r.y0 >= opt_y]
                    else:
                        q.stem_rows = list(seg)
        else:
            q.stem_rows = list(seg)

        # ---------- figures
        pages = sorted(set(r.page for r in seg))
        for pno in pages:
            seg_p = [r for r in seg if r.page == pno]
            y0 = min(r.y0 for r in seg_p) - 2
            y1 = max(r.y1 for r in seg_p) + 2
            if q.qtype == "written":
                # empty sketch frames ('sketch on the axes below') sit between
                # the last text row and the dotted answer area — include them
                # in the clustering band (2020-jan Q11, 2021-jun Q12)
                dots_below = [r.y0 for r in dotted_rows_by_page.get(pno, [])
                              if r.y0 > y1]
                if dots_below:
                    y1 = max(y1, min(dots_below) - 2)
            if q.qtype == "mcq" and opt_y is not None and any(
                    r.page == pno and r.y0 >= opt_y for r in seg_p):
                y1 = min(y1, opt_y - 3)  # never grab the options table
            regions = []
            for c in FG.clusters_from_drawings(doc[pno], y0, y1):
                keep, taken, fbb = FG.absorb_rows(seg, c.rect, pno=pno)
                has_photo = FG.cluster_has_raster(doc[pno], c.rect)
                # arrow-class clusters (shaft + head, no text) are real
                # diagram ink even without absorbed rows
                arrowish = c.items >= 2 and max(c.width, c.height) >= 20
                if not taken and not has_photo and not (c.width >= 40 and c.height >= 24) \
                        and not arrowish:
                    continue  # noise cluster (photos are always real content)
                if q.qtype == "mcq" and opt_y is not None and fbb.y1 > opt_y - 6:
                    continue  # touches the options zone — handled separately
                fbb = FG.clip_vs_prose(seg_p, taken, fbb, pno)
                # pull in drawings/rasters that straddle the crop boundary
                fbb = FG.absorb_boundary_drawings(doc[pno], fbb)
                fbb = FG.clip_vs_prose(seg_p, taken, fbb, pno, margin=-1.5)
                if (fbb.height < 14 or fbb.width < 24) and not (
                        arrowish or (fbb.height > 2.6 and fbb.width >= 60)):
                    continue
                # pipe-joined figure labels ('before | after' under velocity
                # arrows, 'Position A | Position B' headers) belong inside the
                # crop: absorb them per-cluster BEFORE regions merge, so a
                # grown region can swallow its neighbour at merge time
                for r in seg:
                    if r.page != pno or " | " not in r.text:
                        continue
                    if q.qtype == "mcq" and opt_y is not None \
                            and r.y0 >= opt_y - 6:
                        continue  # options zone — never absorb option rows
                    rr = fitz.Rect(r.x0, r.y0, r.x1, r.y1)
                    # intersects, or hovers just above/below the diagram.
                    # Alphabetic label rows hover further (up to 40pt); data
                    # tables with numeric cells stay at the tight tolerance.
                    cells = [c.strip() for c in r.text.split("|") if c.strip()]
                    alpha_row = cells and all(
                        re.fullmatch(r"[A-Za-z][A-Za-z ./'’-]{0,20}", c)
                        for c in cells)
                    tol = -40 if alpha_row else -12
                    near = (min(rr.y1, fbb.y1) - max(rr.y0, fbb.y0) > tol
                            and min(rr.x1, fbb.x1) - max(rr.x0, fbb.x0) > 20)
                    if fbb.intersects(rr) or near:
                        rr2 = fitz.Rect(max(55, rr.x0 - 4), rr.y0,
                                        min(556, rr.x1 + 4), rr.y1)
                        if rr2.get_area() < 0.30 * 520 * 700:
                            fbb |= rr2
                            taken.append(r)
                taken_ids = set(id(r) for r in taken)
                q.stem_rows = [r for r in q.stem_rows if id(r) not in taken_ids]
                zone = [r for r in zone if id(r) not in taken_ids]
                seg = [r for r in seg if id(r) not in taken_ids]
                seg_p = [r for r in seg_p if id(r) not in taken_ids]
                regions.append(fbb)
            # merge overlapping/nearby regions (diagrams split by clustering)
            finalized = []   # (rect, credit) — banded after finalize
            for fbb in FG.merge_regions(regions):
                # finalize the crop: pull in diagram annotations (rows with
                # table-pipe separators are figure labels, never prose),
                # axis labels outside the plot, and straddling tick labels.
                # Covered rows are dropped from the text flow so labels are
                # neither duplicated nor sliced off the crop.
                fbb2 = FG.absorb_axis_labels(doc[pno], fbb)
                newly = [r for r in seg if r.page == pno
                         and fbb2.intersects(fitz.Rect(r.x0, r.y0, r.x1, r.y1))
                         and not fbb.intersects(fitz.Rect(r.x0, r.y0, r.x1, r.y1))
                         and len(r.text.strip()) < 40
                         and not FG.is_credit_text(r.text)]
                fbb = fbb2
                for r in seg:
                    if r.page != pno or " | " not in r.text:
                        continue
                    if q.qtype == "mcq" and opt_y is not None \
                            and r.y0 >= opt_y - 6:
                        continue  # options zone — never absorb option rows
                    rr = fitz.Rect(r.x0, r.y0, r.x1, r.y1)
                    # intersects, or hovers just above/below the diagram
                    # (e.g. a 'Position A | Position B | Position C' header).
                    # Alphabetic label rows ('before | after' under velocity
                    # arrows) hover further — up to 40pt — data tables with
                    # numeric cells stay at the tight tolerance.
                    cells = [c.strip() for c in r.text.split("|") if c.strip()]
                    alpha_row = cells and all(
                        re.fullmatch(r"[A-Za-z][A-Za-z ./'’-]{0,20}", c)
                        for c in cells)
                    tol = -40 if alpha_row else -12
                    near = (min(rr.y1, fbb.y1) - max(rr.y0, fbb.y0) > tol
                            and min(rr.x1, fbb.x1) - max(rr.x0, fbb.x0) > 20)
                    if fbb.intersects(rr) or near:
                        rr2 = fitz.Rect(max(55, rr.x0 - 4), rr.y0,
                                        min(556, rr.x1 + 4), rr.y1)
                        if rr2.get_area() < 0.30 * 520 * 700:
                            fbb |= rr2
                            newly.append(r)
                ids = set(id(r) for r in newly)
                if ids:
                    q.stem_rows = [r for r in q.stem_rows if id(r) not in ids]
                    zone = [r for r in zone if id(r) not in ids]
                    seg = [r for r in seg if id(r) not in ids]
                # the rect may have grown past drawings that now straddle its
                # boundary (e.g. a 'Not to scale' box) — absorb them
                fbb = FG.absorb_boundary_drawings(doc[pno], fbb)
                # short rows already inside the grown rect are figure labels
                # too (rotated axis-title fragments the cluster grazed) —
                # leaving them in the text flow duplicates them on the page
                inside_new = [r for r in seg if r.page == pno
                              and fbb.contains(fitz.Rect(r.x0, r.y0, r.x1, r.y1))
                              and len(r.text.strip()) < 40
                              and not FG.is_credit_text(r.text)]
                ids = set(id(r) for r in newly + inside_new)
                if ids:
                    q.stem_rows = [r for r in q.stem_rows if id(r) not in ids]
                    zone = [r for r in zone if id(r) not in ids]
                    seg = [r for r in seg if id(r) not in ids]
                # photo credit: never baked into the crop pixels — attach it
                # as data (the renderer prints it under the figure) and trim
                # the crop bottom above a credit line caught inside the rect
                credit, credit_bb = FG.find_credit_below(doc[pno], fbb)
                if credit and credit_bb.y0 < fbb.y1:
                    trimmed = fitz.Rect(fbb.x0, fbb.y0, fbb.x1,
                                        min(fbb.y1, credit_bb.y0 - 3))
                    if trimmed.height >= 14 and trimmed.width >= 24:
                        fbb = trimmed
                finalized.append((fbb, credit))
            # composite-band + containment merge: finalized rects may still
            # be side-by-side members of ONE source band (2020-jan Q16
            # popcorn photographs + labels + scale box) or nested duplicate
            # crops (2022-oct Q13). One crop per band, cropped from the exact
            # union region — members keep their true size and position, and
            # renderers can never stack or duplicate them again.
            # BEFORE the band merge, with containment pairs left to
            # merge_bands: a later crop that partially straddles an earlier
            # one via a shared annotation band gets trimmed (see
            # figures.deoverlap_finalized; 2018-oct Q17 photo pair) so the
            # band merge then unions the pair into ONE faithful crop.
            finalized = FG.deoverlap_finalized(finalized, doc[pno])
            final_bands = list(FG.merge_bands(finalized))
            for fbb, credit in final_bands:
                fig_counter += 1
                fpath = f"{out_dir}/figures/Q{qnum}_f{fig_counter}.png"
                FG.crop_figure(doc, [(pno, fbb)], fpath)
                entry = {"path": fpath, "page": pno + 1,
                         "rect": [round(v, 1) for v in fbb],
                         "position": "after"}
                if credit:
                    entry["credit"] = credit
                q.stem_figures.append(entry)

        # ---------- MCQ options
        if q.qtype == "mcq":
            # opt_y is None = an option shape we do not know (yet): keep going
            # so the QA gate fails with 'Q{n}_options' instead of a TypeError
            prezone = [r for r in q.stem_rows
                       if opt_y is not None and opt_y - 20 < r.y0 < opt_y]
            ok, options = _extract_options(zone, prezone=prezone)
            table_opts = ok and any("|" in o["text"] for o in options)
            zone_ink = []
            if ok and zone:
                zpage = doc[zone[0].page]
                zy0 = min(r.y0 for r in zone) - 6
                zy1 = max(r.y1 for r in zone) + 6
                for d in zpage.get_drawings():
                    dr = fitz.Rect(d["rect"])
                    if dr.y0 < zy0 or dr.y1 > zy1 or dr.width < 6 or dr.height < 1:
                        continue
                    # radical overbars (√) and option-grid boxes cannot
                    # survive as text — an options image keeps them faithful
                    # (2020-oct Q3 radicals, 2023-jun Q8 grid)
                    if (dr.height <= 2.6 and dr.width <= 160) \
                            or (8 <= dr.height <= 24 and dr.width >= 20):
                        zone_ink.append(dr)
            if ok and not graph_options and not table_opts and not zone_ink:
                q.options = options
            else:
                fig_counter += 1
                fpath = f"{out_dir}/figures/Q{qnum}_options.png"
                bb = _options_zone_rect(doc, zone, full_width=graph_options,
                                        opt_y=opt_y)
                if zone:
                    bb = FG.absorb_boundary_drawings(doc[zone[0].page], bb)
                    FG.crop_figure(doc, [(zone[0].page, bb)], fpath)
                    q.options_figure = {"path": fpath, "page": zone[0].page + 1,
                                        "rect": [round(v, 1) for v in bb]}
                    q.stem_rows = [r for r in q.stem_rows
                                   if not bb.intersects(fitz.Rect(r.x0, r.y0, r.x1, r.y1))]
            # MCQ stems carry the paper's sentence-group rhythm too: the
            # 'Which of the following...' line sits a paragraph gap (24pt
            # baseline) below the context sentences in the original. Without
            # this the extracted MCQ runs its sentences together on the page.
            q.stem_para_breaks = _para_breaks_from_rows(q.stem_rows, q.stem_figures)

        # ---------- written parts
        if q.qtype == "written":
            _parse_parts(q, seg)
            # 2023-jun Q11: fold the stacked-fraction answer label tail
            # ('vM =' + 'v_{E}' -> 'vM/vE =') before answer-row measurement
            # and flow derivation run.
            _merge_fraction_label_tails(q)
            # D15: measure each leaf part's plain dotted answer rows in the
            # source QP (the answer-space size the real booklet printed).
            total_row = content_rows[ai]
            _attach_answer_rows(q, dotted_rows_by_page,
                                (total_row.page, total_row.y0))

        # ---------- anchor figures to owners (reading order)
        _anchor_figures(q, seg)
        q.figures.sort(key=lambda f: (f["page"], f["rect"][1]))

    _share_context(questions)

    return doc, questions


# ---------------------------------------------------------------- MCQ options

def _find_option_run(seg: List[Row]):
    """Find the y of the first REAL option letter: a consecutive run of
    A, B, C, D letter rows with tight vertical gaps. Prose lines starting
    with 'A ...' never form such a run."""
    cands = []
    for r in seg:
        t = r.text.strip()
        m = OPT_LETTER_RE.match(t)
        bare = re.match(r"^([A-D])$", t)
        if (m or bare) and r.x0 < 130:
            letter = (m.group(1) if m else bare.group(1))
            cands.append((letter, r))
    for i in range(len(cands) - 3):
        run = cands[i:i + 4]
        letters = [c[0] for c in run]
        if letters != ["A", "B", "C", "D"]:
            continue
        gaps = [run[k + 1][1].y0 - run[k][1].y0 for k in range(3)]
        if all(0 < g < 130 for g in gaps):
            return run[0][1].y0
    return None


def _has_stacked_fraction(row) -> bool:
    """True if the row contains a stacked fraction pair: two spans at nearly
    the same x, same size, one clearly raised above the other (numerator over
    denominator), e.g. 'g' over '2' in a table cell."""
    spans = row.spans
    for i, a in enumerate(spans):
        for b in spans[i + 1:]:
            if abs(a.x0 - b.x0) < 4 and abs(a.size - b.size) < 0.6 \
                    and abs(a.oy - b.oy) > 4.5 \
                    and len(a.text.strip()) <= 4 and len(b.text.strip()) <= 4 \
                    and a.text.strip() and b.text.strip():
                return True
    return False


def _fraction_fragment(row) -> bool:
    """Short token row sitting in the options area: a stacked fraction
    numerator/denominator extracted as its own row."""
    t = row.text.strip()
    return (len(t) <= 4 and " " not in t and "|" not in t
            and re.match(r"^[0-9A-Za-zΔρπηθ.()/−-]+$", t)
            and 95 <= row.x0 <= 180)


def _extract_options(zone: List[Row], prezone: List[Row] = None):
    """Try text options; returns (ok, options). Stacked fractions or stray
    fragments force an image crop."""
    if not zone:
        return False, []
    # stacked-fraction / radical fragments -> image crop
    for r in list(zone) + list(prezone or []):
        if _fraction_fragment(r) or _has_stacked_fraction(r):
            return False, []
    letter_rows, junk = [], []
    for r in zone:
        m = OPT_LETTER_RE.match(r.text)
        if m and r.x0 < 130:
            letter_rows.append((m, r))
        else:
            junk.append(r)
    letters = [m.group(1) for m, _ in letter_rows]
    if letters != ["A", "B", "C", "D"]:
        return False, []
    options = []
    used_junk = set()
    for i, (m, r) in enumerate(letter_rows):
        txt = m.group(2).strip()
        nxt_y = letter_rows[i + 1][1].y0 if i + 1 < len(letter_rows) else 1e9
        conts = [c for c in junk if id(c) not in used_junk and c.x0 > 110
                 and c.y1 > r.y1 - 4 and c.y0 < nxt_y + 2]
        for c in conts:
            used_junk.add(id(c))
            txt += " " + c.text.strip()
        # leftover stacked fragments between letters => image crop
        between = [c for c in junk if id(c) not in used_junk
                   and r.y1 - 4 < c.y0 < nxt_y and c.x0 < 300]
        if between:
            return False, []
        if not txt or not re.search(r"[A-Za-z0-9]", txt):
            return False, []
        options.append({"letter": m.group(1), "text": tidy_markers(txt)})
    leftover = [c for c in junk if id(c) not in used_junk]
    if leftover:
        return False, []
    # real MCQ options are always distinct; duplicates = broken extraction
    if len({o["text"] for o in options}) < 4:
        return False, []
    return True, options


def _options_zone_rect(doc, zone: List[Row], full_width: bool = False,
                       opt_y: float = None) -> fitz.Rect:
    """Bounding rect for the options image crop, incl. header band above.
    full_width: graph-options zones span the content width. opt_y: the y where
    the options zone begins (the question line) — option graphics can sit
    between the question line and the A-D letters (2020-jan Q3 velocity
    arrows), so the cluster search band extends up to it for graph options."""
    if not zone:
        return fitz.Rect(60, 100, 545, 200)
    bb = fitz.Rect()
    for r in zone:
        bb |= fitz.Rect(r.x0, r.y0, r.x1, r.y1)
    first_y = min(r.y0 for r in zone)
    pno = zone[0].page
    page = doc[pno]
    d = page.get_text("dict")
    for b in d["blocks"]:
        if b.get("type", 0) != 0:
            continue
        for ln in b.get("lines", []):
            lb = fitz.Rect(ln["bbox"])
            if first_y - 45 < lb.y0 < first_y - 2 and (lb.x1 - lb.x0) < 340 \
                    and 100 < lb.x0 and lb.x1 <= 558:
                txt = "".join(s["text"] for s in ln["spans"]).strip()
                if txt and not re.match(r"^\(?[A-D]\)?\s*$", txt) and "?" not in txt \
                        and "DO NOT" not in txt:
                    bb |= lb
    for pno2 in sorted(set(r.page for r in zone)):
        ys = [r.y0 for r in zone if r.page == pno2]
        ye = [r.y1 for r in zone if r.page == pno2]
        lo, hi = min(ys) - 2, max(ye) + 2
        band_top = min(ys)
        if full_width:
            lo, hi = min(ys) - 45, max(ye) + 4
            if opt_y is not None:
                lo = min(lo, opt_y + 2)
                band_top = opt_y
        for c in FG.clusters_from_drawings(doc[pno2], lo, hi):
            if c.intersects(fitz.Rect(60, band_top, 545, max(ye))):
                bb |= c.rect
    bb.x0 = min(bb.x0, 60)
    bb.x1 = max(bb.x1, 545 if full_width else bb.x1)
    if not full_width:
        bb.x1 = max(bb.x1, min(545, bb.x1 + 12))
    return bb


# ---------------------------------------------------------------- written parts

def _is_para_gap(a: Row, b: Row, figures: List[dict]) -> bool:
    """Edexcel sets question text 14pt line-to-line but 24pt baseline-to-
    baseline between sentence groups (measured bimodal across all five
    source sessions: 303 hits at 14pt, 323 at 24pt). Real breaks drift to
    19.5-31.5pt across sessions (28.2/28.4/30.1/30.3/30.9/31.2 all verified
    real breaks — the historic 20-28 window silently fused sentences), so
    the single shared window (engine.flow, D12) marks a paragraph break
    before b. A figure occupying the band between the rows suppresses it."""
    from engine.flow import is_para_gap
    frs = [(f.get("page", 0) - 1, fitz.Rect(f["rect"])) for f in figures]
    return is_para_gap((a.page, a), (b.page, b), frs)


def _para_breaks_from_rows(rows: List[Row], figures: List[dict]) -> List[int]:
    return [i for i in range(1, len(rows))
            if _is_para_gap(rows[i - 1], rows[i], figures)]


def _take_marks_tail(text: str):
    """Split a trailing '| (N)' marks-cell tail off a row's text (the row
    builder column-joins the marks token when it shares the question's
    baseline). Returns (clean_text, marks_or_None)."""
    m = MARKS_TAIL_RE.search(text)
    if not m:
        return text, None
    return text[:m.start()].rstrip(), int(m.group(1))


def _parse_parts(q: Question, seg: List[Row]):
    parts: List[Part] = []
    cur_part: Optional[Part] = None
    cur_sub: Optional[Part] = None
    first_part_row = None
    # (page, y0) of the last row appended to the current part / subpart,
    # for paragraph-gap detection (row i and line i are 1:1)
    last_row: dict = {}

    def append_line(target: Part, text: str, r: Row):
        target.lines.append(text)
        target.y1 = r.y0   # D15: last text row of this leaf (answer-zone bound)
        key = id(target)
        prev = last_row.get(key)
        if prev is not None and _is_para_gap(prev, r, q.stem_figures):
            target.para_breaks.append(len(target.lines) - 1)
        last_row[key] = r

    def apply_marks(n: int):
        tgt = cur_sub if cur_sub is not None else cur_part
        if tgt is not None and tgt.marks is None:
            tgt.marks = n

    for r in seg:
        t = r.text.strip()
        starred = t.startswith("*")   # QWC marker ('*(b) …') — captured
        # before lstrip so PART_RE/SUB_RE can never see it (their own
        # '\*?' group is dead code otherwise)
        mt = MARK_TOK_RE.match(t)
        mrow = MARKS_ROW_RE.match(t)
        if (mt or mrow) and r.x1 > 440:
            # standalone marks cell (incl. '. | (2)' dotted-line residue)
            apply_marks(int((mt or mrow).group(1)))
            continue
        t2 = t.lstrip("*")
        if r.x0 < 105:
            # combined question-number + part label row ('15\t (a)\t Two
            # resistors…', WPH12 2021-oct style): strip the number only when
            # a part/sub label actually follows, so plain '15  A hollow…'
            # number+prose rows keep their old path
            stripped = re.sub(r"^\d{1,2}[\t ]+", "", t2)
            if stripped != t2 and (PART_RE.match(stripped)
                                   or SUB_RE.match(stripped)):
                t2 = stripped
            pm = PART_RE.match(t2)
            if pm:
                if first_part_row is None:
                    first_part_row = r
                cur_part = Part(label=pm.group(2), marks=None,
                                qwc=starred or pm.group(1) == "*",
                                y0=r.y0, page=r.page, y1=r.y0)
                parts.append(cur_part)
                cur_sub = None
                last_row[id(cur_part)] = r
                rest = t2[pm.end():]
                sm = SUB_RE.match(rest)
                if sm:
                    cur_sub = Part(label=sm.group(2), marks=None, qwc=False,
                                   y0=r.y0, page=r.page, y1=r.y0)
                    cur_part.subparts.append(cur_sub)
                    last_row[id(cur_sub)] = r
                    rest = rest[sm.end():]
                rest, tail = _take_marks_tail(rest)
                if tail is not None:
                    apply_marks(tail)
                if rest.strip():
                    append_line(cur_sub or cur_part, tidy_markers(rest.strip()), r)
                continue
            sm = SUB_RE.match(t2)
            if sm and cur_part is not None:
                cur_sub = Part(label=sm.group(2), marks=None,
                               qwc=starred or sm.group(1) == "*",
                               y0=r.y0, page=r.page, y1=r.y0)
                cur_part.subparts.append(cur_sub)
                last_row[id(cur_sub)] = r
                rest = t2[sm.end():]
                rest, tail = _take_marks_tail(rest)
                if tail is not None:
                    apply_marks(tail)
                if rest.strip():
                    append_line(cur_sub, tidy_markers(rest.strip()), r)
                continue
            # stray glyph glued ahead of a subpart label (2019-oct Q17(a)(iii),
            # 2018-jan legacy QPs): the custom-encoded QP font carries the
            # answer line's '=' at the head of the NEXT line's span, so the
            # row reads '= (iii) The equation…' and SUB_RE never fires — the
            # whole subpart block then fuses into the previous subpart. The
            # printed page has no '=' there (it belongs to the answer line
            # above, which carries its own), so the artifact is dropped and
            # the label starts the subpart.
            sm2 = re.match(r"^=\s*\(([ivx]{1,4})\)\s*(.*)$", t2)
            if sm2 and cur_part is not None:
                cur_sub = Part(label=sm2.group(1), marks=None,
                               qwc=starred,
                               y0=r.y0, page=r.page, y1=r.y0)
                cur_part.subparts.append(cur_sub)
                last_row[id(cur_sub)] = r
                rest = sm2.group(2)
                rest, tail = _take_marks_tail(rest)
                if tail is not None:
                    apply_marks(tail)
                if rest.strip():
                    append_line(cur_sub, tidy_markers(rest.strip()), r)
                continue
        # plain content row: belongs to the current part/subpart; rows before
        # any part label stay in the stem only
        line = strip_dots(t)
        line, tail = _take_marks_tail(line)
        if tail is not None:
            apply_marks(tail)
            # residue of the marks row (a stray tick glyph glued to the
            # dotted line) is junk, never question text
            if len(line) <= 3 and not re.search(r"[A-Za-z]", line):
                line = ""
        if not line:
            continue
        line = tidy_markers(line)
        if cur_sub is not None:
            append_line(cur_sub, line, r)
        elif cur_part is not None:
            append_line(cur_part, line, r)

    if not parts:
        # no labeled parts at all -> single unlabeled part holds the body
        body = Part(label=None, marks=q.total_marks, qwc=False)
        if seg:
            body.y0 = seg[0].y0
            body.page = seg[0].page
            body.y1 = seg[0].y0
        for r in seg:
            t = r.text.strip()
            mt = MARK_TOK_RE.match(t)
            mrow = MARKS_ROW_RE.match(t)
            if (mt or mrow) and r.x1 > 440:
                # standalone marks cell ('(5)', right-set) is metadata, never
                # question text — the labeled-part path already drops these
                continue
            text = tidy_markers(strip_dots(r.text))
            text, tail = _take_marks_tail(text)
            if tail is not None and body.marks is None:
                body.marks = tail
            if text and not re.fullmatch(r"[.\s|]*", text):
                append_line(body, text, r)
        q.parts = [body]
        q.stem_rows = []
        return
    if first_part_row is not None:
        q.stem_rows = [r for r in seg
                       if (r.page, r.y0) < (first_part_row.page, first_part_row.y0)
                       and r.text.strip()]
    q.stem_para_breaks = _para_breaks_from_rows(q.stem_rows, q.stem_figures)
    q.parts = parts


def _attach_answer_rows(q: Question, dotted_rows_by_page: Dict[int, List[Row]],
                        total_pos: Tuple[int, float]):
    """D15 answer-space fidelity: count each leaf part's PLAIN dotted answer
    rows in the source QP.

    The real booklets size every answer space to the expected response, not
    mechanically 2×marks — 2021-jun Q11 prints three 2-mark parts with 4,
    5+label and 4+label rows on one page, 2023-jan Q13 gives a 3-mark part
    5 rows + label, and scaled-drawing parts get a BLANK space with no rows
    at all. A marks×2 renderer cannot reproduce that, so the measurement
    rides the payload (answerRows) and the paper planners use it directly,
    falling back to the marks rule only for questions without a
    measurement (legacy WPH01/WPH12 extractions).

    Zone semantics: leaf L's answer space = the pure dotted rows strictly
    between L's own label row (page, y0) and the label row of the NEXT leaf
    in reading order — or, for the question's last leaf, the "(Total for
    Question …)" row. Everything between those bounds (L's prose, its tail
    label row 'Velocity of second carriage = …', figures) is L's own block,
    so the label rows folded into the part's lines by parse_qp need no
    special-casing here. The x-guard drops stray short dot-runs (inline
    equation blanks, table-cell residue: x0≥70 or width ≤380 — measured
    full-width answer rows sit at x0 42–65, width 465–511)."""
    leaves: List[Part] = []

    def walk(p: Part):
        leaves.append(p)
        for s in p.subparts:
            walk(s)

    for p in q.parts:
        walk(p)
    if not leaves:
        return
    ends = [(lp.page, lp.y0) for lp in leaves[1:]] + [total_pos]
    for leaf, end in zip(leaves, ends):
        start = (leaf.page, leaf.y0)
        n = 0
        for pno in range(start[0], end[0] + 1):
            for r in dotted_rows_by_page.get(pno, []):
                if r.x0 >= 70 or (r.x1 - r.x0) <= 380:
                    continue  # not a full-width answer row
                if start < (r.page, r.y0) < end:
                    n += 1
        leaf.answer_rows = n


# ---------------------------------------------------------------- figure anchoring

def _owner_lines(q: Question, owner: str):
    """The lines array owned by an owner tag ('stem', 'part#i', 'part#isub#j')."""
    if owner == "stem":
        lines = [r.text.strip() for r in q.stem_rows if r.text.strip()]
        # unlabeled-part questions (2020-jan Q11 class) carry ALL text in
        # part 0 with stem_rows empty — the stem IS that part, so anchors
        # must resolve against its lines (renderers merge them 1:1)
        if not lines and len(q.parts) == 1 and not q.parts[0].label:
            lines = [l for l in q.parts[0].lines if l.strip()]
        return lines
    m = re.match(r"part#(\d+)(?:sub#(\d+))?$", owner)
    if not m or not q.parts:
        return None
    pi = int(m.group(1))
    if pi >= len(q.parts):
        return None
    if m.group(2) is None:
        return q.parts[pi].lines
    si = int(m.group(2))
    subs = q.parts[pi].subparts
    return subs[si].lines if si < len(subs) else None


def _norm_line(t: str) -> str:
    """Normalise a row/line for anchor matching: strip question/part label
    prefixes ('(b)', '(ii)', '*(c)', '12 ', including the combined
    '(a) (i) ...' form), whitespace, linearise sup/sub markers
    ('m s^{−2}' == 'm s−2') and unify minus glyphs."""
    t = t.strip().lstrip("*").strip()
    for _ in range(3):
        t2 = re.sub(r"^\((?:[a-h]|\d+|[ivx]+)\)\s*", "", t)
        t2 = re.sub(r"^\d{1,2}[\t ]+", "", t2)
        if t2 == t:
            break
        t = t2
    t = re.sub(r"[\^_]\{([^{}]*)\}", r"\1", t)
    t = t.replace("\u2212", "-").replace("\u2013", "-")
    t = re.sub(r"\s+", " ", t)
    return t.strip()


def _anchor_figures(q: Question, seg: List[Row]):
    """Assign each stem figure an owner + position from reading order.

    When the first row after the figure belongs to a part/subpart, also
    record afterLine = the index of that row's line within the owner's lines,
    so renderers can place the figure exactly where the original paper does
    (e.g. between '... is shown.' and the next sentence) instead of lumping
    it before the whole part block."""
    if not q.stem_figures:
        return
    owner_of_row = {}
    label_rows = set()
    for r in seg:
        owner_of_row[id(r)] = None
    cur = "stem"
    part_ix, sub_ix = -1, -1
    for r in seg:
        t = r.text.strip().lstrip("*")
        if r.x0 < 105:
            # mirror the combined number+label strip used by _parse_parts so
            # owners stay aligned with the parts it builds
            stripped = re.sub(r"^\d{1,2}[\t ]+", "", t)
            if stripped != t and (PART_RE.match(stripped)
                                  or SUB_RE.match(stripped)):
                t = stripped
            pm = PART_RE.match(t)
            sm = SUB_RE.match(t) if not pm else None
            if pm:
                part_ix += 1
                sub_ix = -1
                cur = f"part#{part_ix}"
                label_rows.add(id(r))
                # _parse_parts also creates a subpart when the label is
                # EMBEDDED in the part row ('(a) (i) State what is meant
                # by equilibrium.') — mirror it or every owner after this
                # row drifts by one subpart and the anchor match fails
                rest = t[pm.end():]
                sm2 = SUB_RE.match(rest)
                if sm2:
                    sub_ix += 1
                    cur = f"part#{part_ix}sub#{sub_ix}"
            elif sm and part_ix >= 0:
                sub_ix += 1
                cur = f"part#{part_ix}sub#{sub_ix}"
                label_rows.add(id(r))
        owner_of_row[id(r)] = cur

    q.figures = list(q.stem_figures)
    for f in q.figures:
        fp, fy = f["page"] - 1, f["rect"][1]
        after_row = None
        for r in seg:
            if (r.page, r.y0) > (fp, fy):
                after_row = r
                break
        if after_row is not None:
            owner = owner_of_row.get(id(after_row), "stem")
            # answer-area rule: a figure sitting immediately above a NEW
            # part/subpart label belongs to the PREVIOUS owner when that
            # owner's text instructs sketching/completing ("sketch on the
            # axes below", "complete the free-body diagram") — the real
            # booklet prints the figure after the (N) marks line INSTEAD
            # of dotted answer rows. Without this the axes/graph drifts
            # into the next part (2020-jan Q13 f14 → (c), 2021-jan Q18
            # f16 → (b), 2025-jun Q20 f29 → (c) ...).
            if id(after_row) in label_rows:
                prev_owner = None
                for r in seg:
                    if (r.page, r.y0) > (fp, fy):
                        break
                    prev_owner = owner_of_row.get(id(r), prev_owner)
                if prev_owner and prev_owner != owner:
                    plines = _owner_lines(q, prev_owner) or []
                    joined = " ".join(_norm_line(l) for l in plines)
                    if SKETCH_RE.search(joined):
                        f["owner"] = prev_owner
                        f["position"] = "after"
                        f["answerArea"] = True
                        f.pop("afterLine", None)
                        continue
            f["owner"] = owner
            f["position"] = "before"
            lines = _owner_lines(q, owner)
            if lines is not None:
                tgt = _norm_line(after_row.text)
                for i, ln in enumerate(lines):
                    if _norm_line(ln) == tgt:
                        f["afterLine"] = i
                        break
                else:
                    # the row after the figure is not one of the owner's text
                    # lines (an MCQ option row, a marks row, …): the figure
                    # simply follows the owner's whole block — Q6-2020-oct's
                    # I-V graph sits between the one-line stem and the
                    # A-D option list, exactly the real booklet's order
                    f["position"] = "after"
        else:
            last = seg[-1] if seg else None
            f["owner"] = (owner_of_row.get(id(last), "stem")
                          if last is not None else "stem")
            f["position"] = "after"


# ---------------------------------------------------------------- shared context

def _merge_fraction_label_tails(q: Question) -> None:
    """2023-jun Q11: the printed answer label is a STACKED FRACTION — the
    engine's row assembly folds its pieces into a bare label row ('vM =',
    the '=' riding the fraction's mid-baseline) followed by a lone subscript
    fragment row ('v_{E}', the denominator). Fold the pair into ONE
    answer-label line 'vM/vE =' so the leaf's tail carries the booklet's
    labeled dotted row; isLabelLine admits '/' in the label part for exactly
    this shape, and both planners then print the sixth dotted row. Tail-only
    rule (whole-corpus scan: this one leaf), and para_breaks never point
    into the final pair, so line indices stay consistent."""
    for p in q.parts:

        def walk(part: Part):
            lines = part.lines
            if len(lines) >= 2:
                ma = re.match(r"^([A-Za-z0-9 ()\u03b1-\u03c9\u0391-\u03a9]{1,40}?)\s*=\s*$",
                              lines[-2].strip())
                mb = re.fullmatch(r"([A-Za-z])_\{([A-Za-z0-9])\}", lines[-1].strip())
                if ma and mb:
                    num = ma.group(1).strip()
                    den = mb.group(1) + mb.group(2)
                    part.lines = lines[:-2] + [f"{num}/{den} ="]
            for s in part.subparts:
                walk(s)

        walk(p)


def _share_context(questions: List[Question]):
    """'Questions 5 and 6 refer to the information below.' — clone the shared
    stem block (rows + figures) into the second question of the pair."""
    by_num = {q.number: q for q in questions}
    for q in questions:
        if not q.stem_rows:
            continue
        m = SHARED_RE.match(q.stem_rows[0].text.strip())
        if not m:
            continue
        n2 = int(m.group(2))
        other = by_num.get(n2)
        if not other or other is q:
            continue
        # the shared block ends where q's OWN question text begins — the
        # first row carrying q's question number (the question can wrap over
        # several rows, so cutting at the last row would clone q's own text)
        own_start = next(
            (i for i, r in enumerate(q.stem_rows)
             if re.match(rf"^{q.number}[\t ]+\S", r.text.strip())), None)
        shared_rows = (q.stem_rows[:own_start] if own_start is not None
                       else q.stem_rows[:-1])
        other.stem_rows = shared_rows + other.stem_rows
        other.stem_para_breaks = _para_breaks_from_rows(other.stem_rows, q.figures)
        for f in q.figures:
            if f not in other.figures:
                other.figures.append(dict(f))
