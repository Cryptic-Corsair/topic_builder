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
from typing import List, Optional

import fitz

from .spans import build_rows, tidy_markers, Row
from . import figures as FG

TOTAL_RE = re.compile(r"\(Total for Question (\d+) = (\d+) marks?\)")
DOTS_RE = re.compile(r"\.{6,}")
PART_RE = re.compile(r"^(\*?)\(([a-h])\)\s*")
SUB_RE = re.compile(r"^(\*?)\(([ivx]{1,4})\)\s*")
MARK_TOK_RE = re.compile(r"^\((\d+)\)$")
OPT_LETTER_RE = re.compile(r"^([A-D])(?:\s+|\s*\|\s*)(.*)$")
SHARED_RE = re.compile(r"^Questions (\d+) (?:and|to) (\d+) refer to the information below", re.I)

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
]


def is_artifact_row(r: Row) -> bool:
    t = r.text.strip()
    if not t:
        return True
    if TOTAL_RE.search(t):
        return True
    if re.match(r"^\*?[Pp]\d{3,}", t):
        return True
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
    # punctuation-only residue (period after a dotted answer line)
    if t and not re.search(r"[A-Za-z0-9]", t):
        return ""
    return t


def is_dotted_row(r: Row) -> bool:
    return bool(DOTS_RE.search(r.text))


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
    for pno in range(len(doc)):
        rows = build_rows(doc[pno], pno, do_ocr=False, x_range=(30, 560),
                          y_range=(42, 800), table_gap=25.0)
        for r in rows:
            if is_dotted_row(r):
                rest = strip_dots(r.text)
                if not rest:
                    continue  # pure dotted answer line
                r.text = rest  # 'Distance = ...' keeps its label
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
            if q.qtype == "mcq" and opt_y is not None and any(
                    r.page == pno and r.y0 >= opt_y for r in seg_p):
                y1 = min(y1, opt_y - 3)  # never grab the options table
            regions = []
            for c in FG.clusters_from_drawings(doc[pno], y0, y1):
                keep, taken, fbb = FG.absorb_rows(seg, c, pno=pno)
                has_photo = FG.cluster_has_raster(doc[pno], c)
                if not taken and not has_photo and not (c.width >= 40 and c.height >= 24):
                    continue  # noise cluster (photos are always real content)
                if q.qtype == "mcq" and opt_y is not None and fbb.y1 > opt_y - 6:
                    continue  # touches the options zone — handled separately
                fbb = FG.clip_vs_prose(seg_p, taken, fbb, pno)
                # pull in drawings/rasters that straddle the crop boundary
                fbb = FG.absorb_boundary_drawings(doc[pno], fbb)
                fbb = FG.clip_vs_prose(seg_p, taken, fbb, pno, margin=-1.5)
                if fbb.height < 14 or fbb.width < 24:
                    continue
                regions.append(fbb)
                taken_ids = set(id(r) for r in taken)
                q.stem_rows = [r for r in q.stem_rows if id(r) not in taken_ids]
                zone = [r for r in zone if id(r) not in taken_ids]
                seg = [r for r in seg if id(r) not in taken_ids]
            # merge overlapping/nearby regions (diagrams split by clustering)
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
                    # (e.g. a 'Position A | Position B | Position C' header)
                    near = (min(rr.y1, fbb.y1) - max(rr.y0, fbb.y0) > -12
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
                # photo credit: never baked into the crop pixels — attach it
                # as data (the renderer prints it under the figure) and trim
                # the crop bottom above a credit line caught inside the rect
                credit, credit_bb = FG.find_credit_below(doc[pno], fbb)
                if credit and credit_bb.y0 < fbb.y1:
                    trimmed = fitz.Rect(fbb.x0, fbb.y0, fbb.x1,
                                        min(fbb.y1, credit_bb.y0 - 3))
                    if trimmed.height >= 14 and trimmed.width >= 24:
                        fbb = trimmed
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
            prezone = [r for r in q.stem_rows if opt_y - 20 < r.y0 < opt_y]
            ok, options = _extract_options(zone, prezone=prezone)
            table_opts = ok and any("|" in o["text"] for o in options)
            if ok and not graph_options and not table_opts:
                q.options = options
            else:
                fig_counter += 1
                fpath = f"{out_dir}/figures/Q{qnum}_options.png"
                bb = _options_zone_rect(doc, zone, full_width=graph_options)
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


def _options_zone_rect(doc, zone: List[Row], full_width: bool = False) -> fitz.Rect:
    """Bounding rect for the options image crop, incl. header band above.
    full_width: graph-options zones span the content width."""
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
        if full_width:
            lo, hi = min(ys) - 45, max(ye) + 4
        for c in FG.clusters_from_drawings(doc[pno2], lo, hi):
            if c.intersects(fitz.Rect(60, min(ys), 545, max(ye))):
                bb |= c
    bb.x0 = min(bb.x0, 60)
    bb.x1 = max(bb.x1, 545 if full_width else bb.x1)
    if not full_width:
        bb.x1 = max(bb.x1, min(545, bb.x1 + 12))
    return bb


# ---------------------------------------------------------------- written parts

def _is_para_gap(a: Row, b: Row, figures: List[dict]) -> bool:
    """Edexcel sets question text 14pt line-to-line but 24pt baseline-to-
    baseline between sentence groups (measured bimodal across all five
    source sessions: 303 hits at 14pt, 323 at 24pt). A 20-28pt gap on the
    same page, with no figure occupying the band between the rows, marks a
    paragraph break before b."""
    if a.page != b.page:
        return False
    gap = b.y0 - a.y0
    if not (20 <= gap <= 28):
        return False
    band = fitz.Rect(min(a.x0, b.x0), a.y1, max(a.x1, b.x1), b.y0)
    if not band.is_empty and band.height > 0:
        for f in figures:
            if f.get("page", 0) - 1 != a.page:
                continue
            fr = fitz.Rect(f["rect"])
            inter = fr & band
            if not inter.is_empty and inter.get_area() > 2:
                return False  # a figure already separates these rows
    return True


def _para_breaks_from_rows(rows: List[Row], figures: List[dict]) -> List[int]:
    return [i for i in range(1, len(rows))
            if _is_para_gap(rows[i - 1], rows[i], figures)]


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
        key = id(target)
        prev = last_row.get(key)
        if prev is not None and _is_para_gap(prev, r, q.stem_figures):
            target.para_breaks.append(len(target.lines) - 1)
        last_row[key] = r

    for r in seg:
        t = r.text.strip()
        mt = MARK_TOK_RE.match(t)
        if mt and r.x0 > 440:
            tgt = cur_sub if cur_sub is not None else cur_part
            if tgt is not None and tgt.marks is None:
                tgt.marks = int(mt.group(1))
            continue
        t2 = t.lstrip("*")
        if r.x0 < 105:
            pm = PART_RE.match(t2)
            if pm:
                if first_part_row is None:
                    first_part_row = r
                cur_part = Part(label=pm.group(2), marks=None,
                                qwc=pm.group(1) == "*", y0=r.y0, page=r.page)
                parts.append(cur_part)
                cur_sub = None
                last_row[id(cur_part)] = r
                rest = t2[pm.end():]
                sm = SUB_RE.match(rest)
                if sm:
                    cur_sub = Part(label=sm.group(2), marks=None, qwc=False,
                                   y0=r.y0, page=r.page)
                    cur_part.subparts.append(cur_sub)
                    last_row[id(cur_sub)] = r
                    rest = rest[sm.end():]
                if rest.strip():
                    append_line(cur_sub or cur_part, tidy_markers(rest.strip()), r)
                continue
            sm = SUB_RE.match(t2)
            if sm and cur_part is not None:
                cur_sub = Part(label=sm.group(2), marks=None, qwc=False,
                               y0=r.y0, page=r.page)
                cur_part.subparts.append(cur_sub)
                last_row[id(cur_sub)] = r
                rest = t2[sm.end():]
                if rest.strip():
                    append_line(cur_sub, tidy_markers(rest.strip()), r)
                continue
        # plain content row: belongs to the current part/subpart; rows before
        # any part label stay in the stem only
        line = strip_dots(t)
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
        for r in seg:
            text = tidy_markers(strip_dots(r.text))
            if text:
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


# ---------------------------------------------------------------- figure anchoring

def _owner_lines(q: Question, owner: str):
    """The lines array owned by an owner tag ('stem', 'part#i', 'part#isub#j')."""
    if owner == "stem":
        return [r.text.strip() for r in q.stem_rows if r.text.strip()]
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
    prefixes ('(b)', '(ii)', '*(c)', '12 '), whitespace."""
    t = t.strip().lstrip("*").strip()
    t = re.sub(r"^\((?:[a-h]|\d+|[ivx]+)\)\s*", "", t)
    t = re.sub(r"^\d{1,2}[\t ]+", "", t)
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
    for r in seg:
        owner_of_row[id(r)] = None
    cur = "stem"
    part_ix, sub_ix = -1, -1
    for r in seg:
        t = r.text.strip().lstrip("*")
        if r.x0 < 105:
            pm = PART_RE.match(t)
            sm = SUB_RE.match(t) if not pm else None
            if pm:
                part_ix += 1
                sub_ix = -1
                cur = f"part#{part_ix}"
            elif sm and part_ix >= 0:
                sub_ix += 1
                cur = f"part#{part_ix}sub#{sub_ix}"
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
            last = seg[-1] if seg else None
            f["owner"] = (owner_of_row.get(id(last), "stem")
                          if last is not None else "stem")
            f["position"] = "after"


# ---------------------------------------------------------------- shared context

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
        shared_rows = q.stem_rows[:-1]      # everything but q's own question line
        other.stem_rows = shared_rows + other.stem_rows
        other.stem_para_breaks = _para_breaks_from_rows(other.stem_rows, q.figures)
        for f in q.figures:
            if f not in other.figures:
                other.figures.append(dict(f))
