"""
flow.py — the paragraph-flow fidelity pass (D12).

The bank stores question text as the SOURCE paper's visual lines; the
renderers (paragraphs.ts / pdf.ts) JOIN those lines back into paragraphs
and re-wrap them at our column.  That reflow model is correct for prose but
wrong for the source's DELIBERATELY-SHORT lines — Edexcel prints several
classes of line that must each keep their own visual line and must never be
absorbed into flowing prose:

  * data lines        'mass of cylinder = 0.15 kg'  (left, normal leading,
                       one per line — the property/data block convention)
  * display equations 'D = k v ^{2}'               (centred, own paragraph,
                       with paragraph air on both sides; fractions print as
                       consecutive centred rows)
  * tables            'Young modulus of nylon | 2.70 GPa' — borderless
                       two-column property rows (cell gap in the source row)

and two line classes that are NOT question text at all and must be dropped
from the text flow (absorbed into the figure crop they belong to):

  * caption/label rows 'Diagram 1', 'ground', 'Before collision', axis
                       ticks '24', '1.6' — printed inside or beside the
                       figure region in the real paper
  * page furniture     'Section B begins on the next page.'

This module derives all of it from the SOURCE geometry (rows carry
x0/x1/y0/y1), rewrites the record's containers (drops, tables, keepLines,
centeredLines, paraBreaks with the widened rhythm window) and re-crops any
figure whose rect was extended to absorb a leaked label.  verify.py checks
the stored data against the same derivation, so the flow metadata can never
drift from the printed page.

Rhythm window: the real booklet's paragraph rhythm is 24pt baseline-to-
baseline (measured bimodal 14/24 across the sources), but real breaks drift
to 19.5-31.5pt across sessions (28.2/28.4/30.1/30.3/30.9/31.2 all verified
real breaks); the historic 20-28 window silently fused those sentences
together.  The widened window is the single derivation shared by the
extractor, the corrections re-sync and the verify gate.
"""
import re
from typing import List, Optional, Tuple

import fitz

from engine.spans import build_rows, tidy_markers
from engine.qp import merge_qp_fractions, _DUAL_SEG_RE

# ---------------------------------------------------------------- constants

PARA_GAP_MIN, PARA_GAP_MAX = 19.5, 31.5   # widened paragraph rhythm window

SHORT_PX = 70          # a line ending >= SHORT_PX before the column edge
                      # is deliberately short (data line / equation)
CENTER_TOL = 32        # |row centre - page centre| <= tol -> centred row
NEAR_PX = 55           # leak rows may sit this far from a figure rect
CELL_GAP = 12          # span-group gap that splits a table row into cells
                      # (the value column sits ~14pt after the left cell ends,
                      # 2021-jun Q17: left cells end 280.7, values at 294.5)
MAX_ABSORB_CHARS = 46  # leaked labels/captions/ticks are short

CAPTION_RE = re.compile(
    r"^(diagram|photograph|figure|graph|table|chart)\s+\d+$", re.I)
# D18: Greek admitted in the leading symbol class, and {0,60} so a BARE
# symbol ('λ = 1.8 × 10⁻¹¹ m', 'F = 12 N') matches too — with {1,60} the
# class could never bridge symbol directly to ' = ', so printed given-data
# rows fell through to nearlabel absorption. 'λ = …' is question content,
# never figure furniture (wph12-2025-jun Q15(b)(ii): absorbing it made the
# crop swallow the prose above it and the prose double-rendered). Same
# defect family as the D16 strip_dots fix.
DATA_RE = re.compile(r"^[a-zA-Z0-9\u03b1-\u03c9\u0391-\u03a9][^=]{0,60} = .{1,40}$")
FURNITURE_RE = re.compile(
    r"^section [ab] begins on the next page\.?$", re.I)
MATHISH_RE = re.compile(r"[=\u00d7\u00f7/\u2212^_]| sqrt |sin|cos|tan|[\u03b1-\u03c9\u0391-\u03a9]", re.I)

PAGE_CENTRE = (42.5 + 552.8) / 2   # answer-band centre (DOT_X0..DOT_X1)


def _norm(t: str) -> str:
    t = t.replace("\u00b4", "\u00d7")
    return re.sub(r"\s+", " ", t).strip().lower()


# ---------------------------------------------------------------- row helpers

def _spans_text_spans(row):
    """Text spans only: excludes the marks cell (x>=495) and pure-dot
    furniture, so x1/centre describe the ROW'S TEXT, not the answer dots."""
    out = []
    for sp in row.spans:
        if sp.x0 >= 495.0:
            continue
        if re.fullmatch(r"[\.\s]*", sp.text or ""):
            continue
        out.append(sp)
    return out


def text_x1(row) -> float:
    xs = [sp.x1 for sp in _spans_text_spans(row)]
    return max(xs) if xs else row.x1


def text_x0(row) -> float:
    xs = [sp.x0 for sp in _spans_text_spans(row)]
    return min(xs) if xs else row.x0


def row_is_centred(row) -> bool:
    spans = _spans_text_spans(row)
    if not spans:
        return False
    ctr = (min(s.x0 for s in spans) + max(s.x1 for s in spans)) / 2
    return abs(ctr - PAGE_CENTRE) <= CENTER_TOL


def _aligned_columns(rows) -> bool:
    """True when every row's 2nd cell starts at the same x (±6pt) — the
    signature of a typeset two-column property table (as opposed to prose
    rows that happen to carry a wide word gap)."""
    seconds = []
    for r in rows:
        gs = cell_groups(r)
        if len(gs) < 2:
            return False
        seconds.append(gs[1][1])
    if not seconds:
        return False
    ref = seconds[0]
    return all(abs(x - ref) <= 6.0 for x in seconds)


def _is_prose_row(row) -> bool:
    """A prose row: >=3 alphabetic words of >=3 letters — excludes axis
    ticks ('0.0 | 0.2 | ...'), short labels and dotted furniture."""
    t = row.text.strip()
    if len(t) < 25:
        return False
    words = re.findall(r"[A-Za-z]{3,}", t)
    return len(words) >= 3


def cell_groups(row):
    """Merge the row's text spans into cell groups split by >= CELL_GAP
    horizontal gaps — the borderless two-column property rows ('Young
    modulus of nylon | 2.70 GPa') print as two cell groups in one row."""
    spans = sorted(_spans_text_spans(row), key=lambda s: s.x0)
    groups = []
    for sp in spans:
        if groups and sp.x0 - groups[-1][-1].x1 >= CELL_GAP:
            groups.append([sp])
        else:
            groups.append([sp]) if not groups else groups[-1].append(sp)
    from engine.spans import tidy_markers
    out = []
    for g in groups:
        # ^{}/_{} markers from the spans' kind, like spans_text (the value
        # '3.00 × 10^{−4} m^{2}' keeps its superscripts)
        parts = []
        for s in g:
            t = s.text or ""
            if not t.strip():
                continue
            if getattr(s, "kind", "norm") == "sup":
                parts.append("^{" + t.strip() + "}")
            elif getattr(s, "kind", "norm") == "sub":
                parts.append("_{" + t.strip() + "}")
            else:
                parts.append(t)
        text = tidy_markers("".join(parts)).strip()
        if text:
            out.append((text, g[0].x0, g[-1].x1))
    return out


def has_cells(row) -> bool:
    gs = cell_groups(row)
    return len(gs) >= 2 and all(g[1] < 500 for g in gs)


# ---------------------------------------------------------------- matching

class RowMatcher:
    """Match a record container's stored lines to source rows, in reading
    order across the question's containers (same matcher contract as
    verify._derive_record_breaks)."""

    def __init__(self, rows_by_page, pages):
        self.cand = []
        for pno in pages:
            for r in rows_by_page.get(pno, []):
                if r.text.strip():
                    self.cand.append((pno, r))
        self.cursor = 0
        self.used = set()

    def find(self, line: str):
        ln = _norm(line)
        if not ln:
            return None
        for k in range(self.cursor, len(self.cand)):
            if k in self.used:
                continue
            if ln in _norm(tidy_markers(self.cand[k][1].text)):
                self.used.add(k)
                self.cursor = k + 1
                return self.cand[k]
        for k, (pno, r) in enumerate(self.cand):
            if k in self.used:
                continue
            if ln in _norm(tidy_markers(r.text)):
                self.used.add(k)
                return (pno, r)
        pref = ln[:32]
        if len(pref) >= 16:
            for k in range(self.cursor, len(self.cand)):
                if k in self.used:
                    continue
                if pref in _norm(tidy_markers(self.cand[k][1].text)):
                    self.used.add(k)
                    self.cursor = k + 1
                    return self.cand[k]
        skel = re.sub(r"\s+", "", ln)
        if len(skel) >= 12:
            for k in range(self.cursor, len(self.cand)):
                if k in self.used:
                    continue
                if skel in re.sub(r"\s+", "", _norm(tidy_markers(self.cand[k][1].text))):
                    self.used.add(k)
                    self.cursor = k + 1
                    return self.cand[k]
        return None


def build_rows_by_page(doc):
    rows_by_page = {}
    for pno in range(len(doc)):
        rows = build_rows(doc[pno], pno, do_ocr=False,
                          x_range=(30, 560), y_range=(42, 800),
                          table_gap=25.0)
        rows_by_page[pno] = merge_qp_fractions(rows, doc[pno])
    return rows_by_page


# ------------------------------------------------------------- break rhythm

def is_para_gap(a: Tuple[int, object], b: Tuple[int, object],
                fig_rects: List[Tuple[int, fitz.Rect]]) -> bool:
    """24pt paragraph rhythm (widened window). a/b are (pno, row) tuples."""
    if a[0] != b[0]:
        return False
    ra, rb = a[1], b[1]
    gap = rb.y0 - ra.y0
    if not (PARA_GAP_MIN <= gap <= PARA_GAP_MAX):
        return False
    band = fitz.Rect(min(ra.x0, rb.x0), ra.y1, max(ra.x1, rb.x1), rb.y0)
    if not band.is_empty and band.height > 0:
        for p, fr in fig_rects:
            if p != a[0]:
                continue
            inter = fr & band
            if not inter.is_empty and inter.get_area() > 2:
                return False   # a figure already separates these rows
    return True


def derive_breaks(rows, fig_rects) -> List[int]:
    """Expected paraBreaks of one container (rows 1:1 with lines)."""
    out = []
    for i in range(1, len(rows)):
        if rows[i - 1] is None or rows[i] is None:
            continue
        if is_para_gap(rows[i - 1], rows[i], fig_rects):
            out.append(i)
    return out


# ------------------------------------------------------- leak classification

def _rect_row_overlap(rect: fitz.Rect, row) -> float:
    rr = fitz.Rect(row.x0, row.y0, row.x1, row.y1)
    inter = rect & rr
    return inter.get_area() / max(rr.get_area(), 1e-6)



def derive_container_flow(lines, mrows, fig_rects, colright):
    """The SINGLE derivation of a container's flow metadata (D12): the
    widened rhythm window's paraBreaks, PLUS the display-equation group air
    (a centred own-line equation gets paragraph air on both sides, its
    continuation rows get keepLines), PLUS keepLines for data lines.
    mrows are (pno,row) 1:1 with lines (None when unmatched).  Used by the
    build pass AND by verify's para_breaks gate so the two can never
    disagree (the 2022-oct Q12(b)(ii) lesson)."""
    n = len(lines)
    breaks = set(derive_breaks(mrows, fig_rects))
    keep_lines, centered = [], []
    i = 0
    while i < n:
        m = mrows[i] if i < len(mrows) else None
        if i > 0 and m is not None and row_is_centred(m[1]):
            txt = lines[i].strip()
            short = colright - text_x1(m[1])
            if len(txt) <= 46 and short >= 60 \
                    and (MATHISH_RE.search(txt) or len(txt) <= 3):
                # display equation group (single row or fraction pieces)
                j = i
                while (j + 1 < n and mrows[j + 1] is not None
                        and row_is_centred(mrows[j + 1][1])
                        and len(lines[j + 1].strip()) <= 46
                        and colright - text_x1(mrows[j + 1][1]) >= 60):
                    j += 1
                breaks.add(i)          # air before the equation
                centered.extend(range(i, j + 1))
                keep_lines.extend(range(i + 1, j + 1))
                if j + 1 < n:
                    breaks.add(j + 1)   # air after the equation
                i = j + 1
                continue
        i += 1
    for i in range(1, n):
        m = mrows[i] if i < len(mrows) else None
        if m is None:
            continue
        if DATA_RE.match(lines[i].strip()) \
                and colright - text_x1(m[1]) >= SHORT_PX:
            if i not in breaks:
                keep_lines.append(i)
            if i + 1 < n and not DATA_RE.match(lines[i + 1].strip()) \
                    and (i + 1) not in breaks:
                keep_lines.append(i + 1)
    return (sorted(b for b in breaks if 0 < b < n),
            sorted(set(k for k in keep_lines if 0 < k < n)),
            sorted(set(centered)))


def classify_leak(line, pno, row, fig_rects, text_col_x):
    """Return (drop_reason, extend_fig_idx or None) for a line that is NOT
    question prose but figure furniture / page furniture, or None if the
    line is ordinary content.

    Geometry uses the row's TEXT bbox (spans only — the full row bbox
    includes trailing dotted-answer furniture and would drag crops across
    the whole page, 2020-oct Q13 'Y').

    drop rules (all require the row to be SHORT — furniture is short):
      furniture — 'Section B begins on the next page.'
      inside  — the row lies inside a figure rect: the crop already prints
                it; keeping the line double-renders it.
      credit  — a '(Source: ...)' row under a photo: attach to the figure
                entry as data (the renderers print it under the image) —
                no crop extension.
      caption — a 'Diagram 2' / 'Photograph 1' style caption within
                NEAR_PX of a figure: extend the rect to print it in the
                crop and drop the line.
      nearlabel — a short label ('ground', 'Before collision', axis tick
                '24') hovering within NEAR_PX of a figure region: absorb.
    A line that starts AT the container's text column (±3pt) is CONTENT
    ('Statement 1' headers, any ordinary text) and is never furniture.
    """
    t = line.strip()
    if not t or len(t) > MAX_ABSORB_CHARS:
        return None
    if " | " in t:
        return None   # pipe rows ('Figure 1 | Figure 2') split per cell
    # an answer-label row ('F =', 'Strain =', 'θ = …unit') is the question's
    # own answer-space content — the renderers print it as a dotted answer
    # line carrying that label (isLabelLine twin). It is never figure
    # furniture, however short it is or how close it sits to a figure
    # (2025-jan Q17(a) 'Strain =' was being absorbed by the graph above).
    if _DUAL_SEG_RE.match(t):
        return None
    if FURNITURE_RE.match(t):
        return ("furniture", None)
    spans = _spans_text_spans(row)
    if not spans:
        return None
    rx0 = min(s.x0 for s in spans)
    rx1 = max(s.x1 for s in spans)
    rr = fitz.Rect(rx0, row.y0, rx1, row.y1)
    # content lines begin at the container's text column x — 'Statement 1'
    # headers (2019-jan Q14) and every ordinary prose line live there and
    # must never be absorbed into a figure
    if text_col_x is not None and abs(rx0 - text_col_x) <= 3.0:
        return None
    best = None
    for idx, (p, fr) in enumerate(fig_rects):
        if p != pno:
            continue
        # inside the crop (2pt tolerance) — double-rendered
        grown = fitz.Rect(fr.x0 - 2, fr.y0 - 2, fr.x1 + 2, fr.y1 + 2)
        if grown.contains(rr) or _rect_row_overlap(grown, row) > 0.55:
            return ("inside", idx)
        # hovering near a figure edge
        near = fitz.Rect(fr.x0 - NEAR_PX, fr.y0 - NEAR_PX,
                        fr.x1 + NEAR_PX, fr.y1 + NEAR_PX)
        if near.intersects(rr):
            if best is None or fr.get_area() < fig_rects[best][1].get_area():
                best = idx
    if best is None:
        return None
    from engine.figures import is_credit_text
    if is_credit_text(t) and len(t) < 60:
        return ("credit", best)
    if CAPTION_RE.match(t):
        return ("caption", best)
    # short label / axis tick: no sentence structure, no '=' data pair
    # (a data line is question content, never furniture)
    if not re.search(r"[.?!]$", t) and not DATA_RE.match(t) and len(t) <= 30:
        return ("nearlabel", best)
    return None


# ------------------------------------------------------------- the main pass

def _question_fig_rects(rec):
    """(pno, rect, fig_entry_dict, owner_container) for every figure of the
    record — rect extension needs the entry to re-crop."""
    out = []
    stem = rec.get("stem") or {}
    for f in stem.get("figures", []):
        out.append((f.get("page", 0) - 1, fitz.Rect(f["rect"]), f, stem))
    for p in rec.get("parts", []):
        for f in p.get("figures", []):
            out.append((f.get("page", 0) - 1, fitz.Rect(f["rect"]), f, p))
        for sp in p.get("subparts", []):
            for f in sp.get("figures", []):
                out.append((f.get("page", 0) - 1, fitz.Rect(f["rect"]), f, sp))
    return out


def _containers(rec):
    out = [("stem", rec["stem"] or {})]
    for p in rec.get("parts", []):
        out.append((f"part {p.get('label')}", p))
        for sp in p.get("subparts", []):
            out.append((f"subpart {p.get('label')}/{sp.get('label')}", sp))
    return out


def _shift_index(i, dropped):
    """index after dropping `dropped` line indices (sorted)."""
    return i - sum(1 for d in dropped if d < i)


def _container_text_col_x(mrows):
    """The container's text column x — the modal x0 of its matched rows
    (content begins there; furniture hovers elsewhere)."""
    xs = []
    for m in mrows:
        if m is not None:
            xs.append(round(text_x0(m[1])))
    if not xs:
        return None
    from collections import Counter
    return Counter(xs).most_common(1)[0][0]


def apply_flow_fidelity(key, records, doc, out_dir, crop_figure):
    """Rewrite every record's flow metadata (drops / frame re-anchors /
    tables / keepLines / centeredLines / paraBreaks) from the source
    geometry.
    Returns the action log (reviewed at build time and in the QA notes)."""
    rows_by_page = build_rows_by_page(doc)
    log = []
    for rec in records:
        # The leak-drop + rect-extension actions are scoped to STRUCTURED
        # (written) questions only — the teacher's commission.  MCQ option
        # zones (fraction rows like '50^{2} 35^{2}', 2023-jan Q5) hover
        # near figure rects and would be mis-absorbed; their stems keep the
        # paragraph/keep/centered derivations, which are zone-independent.
        is_mcq = rec.get("type") == "mcq"
        figs = _question_fig_rects(rec)
        fig_rects = [(p, r) for p, r, f, c in figs]
        span = rec.get("provenance", {}).get("qpPages") or []
        pages = (sorted(set(range(span[0] - 1, span[-1]))) if span
                 else sorted({p for p, _ in fig_rects}))
        matcher = RowMatcher(rows_by_page, pages)

        # ---- pass 1: match all lines, compute drops + tables -----
        all_matched = []
        for label, cont in _containers(rec):
            mrows = [matcher.find(l) for l in (cont.get("lines") or [])]
            all_matched.append((label, cont, mrows))

        for label, cont, mrows in all_matched:
            lines = cont.get("lines") or []
            if not lines:
                continue
            n = len(lines)
            dropped = []
            actions = []   # (reason, fig_entry, row_rect, line_text)

            # ---- 1. leak drops -------------------------------------------
            text_col_x = _container_text_col_x(mrows)
            for i, m in enumerate(mrows):
                if m is None or is_mcq:
                    continue
                pno, row = m
                # pipe rows: a 'Figure 1 | Figure 2' caption pair spans TWO
                # side-by-side figures — absorb each CELL into the figure it
                # belongs to, never the whole row into one (2018-oct Q13
                # clipped the neighbour's drawings otherwise)
                if " | " in lines[i]:
                    cells = cell_groups(row)
                    if len(cells) >= 2 and all(len(c[0]) <= 24 for c in cells):
                        assigned = []
                        for txt, cx0, cx1 in cells:
                            bestc = None
                            for idx, (p, fr) in enumerate(fig_rects):
                                if p != pno:
                                    continue
                                if (fr.x0 - NEAR_PX <= cx1 and cx0 <= fr.x1 + NEAR_PX
                                        and fr.y0 - NEAR_PX <= row.y1
                                        and row.y0 <= fr.y1 + NEAR_PX):
                                    if bestc is None or fr.get_area() < \
                                            fig_rects[bestc][1].get_area():
                                        bestc = idx
                            if bestc is not None:
                                assigned.append((bestc, fitz.Rect(
                                    cx0, row.y0, cx1, row.y1), txt))
                        if len(assigned) == len(cells):
                            dropped.append(i)
                            for fix, rrect, txt in assigned:
                                actions.append(("caption", figs[fix][2],
                                                rrect, txt))
                            log.append(f"{key} Q{rec['number']} {label} "
                                        f"i={i} DROP[cells] "
                                        f"{lines[i][:44]!r}")
                            continue
                leak = classify_leak(lines[i], pno, row, fig_rects,
                                     text_col_x)
                if leak:
                    reason, fig_ix = leak
                    dropped.append(i)
                    if fig_ix is not None:
                        _, _, f_entry, _owner = figs[fig_ix]
                        actions.append((reason, f_entry,
                                        fitz.Rect(row.x0, row.y0,
                                                  row.x1, row.y1),
                                        lines[i].strip()))
                    log.append(f"{key} Q{rec['number']} {label} i={i} "
                               f"DROP[{reason}] {lines[i][:44]!r}")

            # ---- 2. text-frame figures: RE-ANCHOR after their header ----
            # A figure whose rect covers >=2 long prose rows that are NOT
            # stored lines is a TEXT FRAME (the real booklet boxes quoted
            # statements — 2019-jan Q14: 'Statement 1' + boxed text). The
            # parse absorbed the boxed rows into the crop but anchored the
            # crop BEFORE the 'Statement N' header; the real paper prints
            # header FIRST, box after. Re-anchor the figure after the header
            # line so the crop lands in the printed order. (Handled at the
            # question level below, after every container is matched.)

            # ---- 3. tables ------------------------------------------------
            table_rows = []
            i = 0
            while i < n:
                if is_mcq or i in dropped or mrows[i] is None \
                        or not has_cells(mrows[i][1]):
                    i += 1
                    continue
                j = i
                run = []
                while j < n and j not in dropped and mrows[j] is not None \
                        and has_cells(mrows[j][1]):
                    run.append(j)
                    j += 1
                # a real borderless table keeps its column boundary aligned
                # across rows (the value column starts at one x, ±6pt)
                if len(run) >= 2 and _aligned_columns([mrows[k][1] for k in run]):
                    table_rows.append(run)
                    i = j
                else:
                    i = j if j > i else i + 1

            tables = []
            for run in table_rows:
                rows_cells = []
                pitch = 18.0
                for k, ix in enumerate(run):
                    groups = cell_groups(mrows[ix][1])
                    cells = [{"text": t, "x": round(x0, 1)}
                             for t, x0, x1 in groups]
                    rows_cells.append(cells)
                    if k:
                        pitch = round(mrows[ix][1].y0
                                      - mrows[run[k - 1]][1].y0, 2)
                for ix in run:
                    if ix not in dropped:
                        dropped.append(ix)
                first = run[0]
                after = max(1, first - sum(1 for d in dropped if d < first))
                tables.append({"afterLine": after,
                               "rows": rows_cells,
                               "rowPitch": pitch})
                log.append(f"{key} Q{rec['number']} {label} TABLE "
                           f"rows={len(run)} afterLine={after}")

            # ---- 4. apply drops / tables ---------------------------------
            if dropped or tables:
                keep = [i for i in range(n) if i not in set(dropped)]
                cont["lines"] = [lines[i] for i in keep]
                cont["paraBreaks"] = [
                    _shift_index(b, dropped)
                    for b in (cont.get("paraBreaks") or [])
                    if 0 < _shift_index(b, dropped) < len(keep)]
                for f in (cont.get("figures") or []):
                    al = f.get("afterLine")
                    if al is not None:
                        f["afterLine"] = _shift_index(al, dropped)
                if tables:
                    cont["tables"] = tables
            # ---- 5. absorbed labels: credit / rect extension + re-crop ----
            for reason, f_entry, row_rect, line_text in actions:
                if reason == "credit":
                    # the renderer prints credits under the image as data —
                    # the exact mechanism the engine already uses for photos
                    f_entry["credit"] = line_text
                    continue
                old = fitz.Rect(f_entry["rect"])
                new = fitz.Rect(min(old.x0, row_rect.x0) - 3,
                                min(old.y0, row_rect.y0) - 3,
                                max(old.x1, row_rect.x1) + 3,
                                max(old.y1, row_rect.y1) + 3)
                new = new & fitz.Rect(34, 42, 555, 792)
                f_entry["rect"] = [round(v, 1) for v in new]
                crop_figure(doc, [(f_entry["page"] - 1, new)], f_entry["path"])
                f_entry["sha256"] = _sha(f_entry["path"])
                log.append(f"{key} Q{rec['number']} {label} "
                           f"EXTEND fig {f_entry['path'].split('/')[-1]} "
                           f"rect {old} -> {new}")

        # (The text-frame RE-ANCHOR experiment was removed: both observed
        # candidates — 2019-jan Q14 'Statement' panels, 2020-oct Q18 strobe
        # photo — already carried correct anchors; the heuristic offered no
        # proven benefit and could damage well-anchored figures.)

        # ---- 6. fresh derivation on the FINAL lines (matcher + rects) ----
        fig_rects_final = [(f.get("page", 0) - 1, fitz.Rect(f["rect"]))
                           for f in _flat_fig_entries(rec)]
        matcher2 = RowMatcher(rows_by_page, pages)
        colright = 0.0
        fresh = []
        for label, cont in _containers(rec):
            mrows = [matcher2.find(l) for l in (cont.get("lines") or [])]
            fresh.append((cont, mrows))
            for m in mrows:
                if m is not None and text_x1(m[1]) > colright:
                    colright = text_x1(m[1])
        for cont, mrows in fresh:
            lines = cont.get("lines") or []
            if not lines:
                cont.pop("keepLines", None)
                cont.pop("centeredLines", None)
                continue
            brks, keep_lines, centered = derive_container_flow(
                lines, mrows, fig_rects_final, colright)
            for ci in centered:
                log.append(f"{key} Q{rec['number']} "
                           f"EQUATION line {ci}: {lines[ci][:34]!r}")
            cont["paraBreaks"] = brks
            cont["keepLines"] = keep_lines or None
            cont["centeredLines"] = centered or None
            if cont["keepLines"] is None:
                cont.pop("keepLines", None)
            if cont["centeredLines"] is None:
                cont.pop("centeredLines", None)
            if not cont.get("tables"):
                cont.pop("tables", None)
    return log


def _flat_fig_entries(rec):
    out = []
    stem = rec.get("stem") or {}
    out += stem.get("figures") or []
    for p in rec.get("parts", []):
        out += p.get("figures") or []
        for sp in p.get("subparts", []):
            out += sp.get("figures") or []
    return out


def _sha(path):
    import hashlib
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()
