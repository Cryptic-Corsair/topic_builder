"""
Quanta engine v2 — mark scheme parser.

Handles the three Pearson MS layouts found in WPH11 2024-2025 files:
  A) portrait, borderless:  label x~68 | answer x~124 | '(1)' x~478 | totals x~519
  B) portrait, bordered:    label x~69 | answer x~124 | '(1)' x~475 | totals x~513
  C) landscape 3-col:       label x~62 | answer x~124 | '(1)' x~433
                            | guidance x~550 | totals x~763
  (2025-jun mixes A (pages 1-7) and C (pages 8+); headers repeat on every
   table page so the layout is detected per page.)

Key mechanics:
  * marks-column tokens ('(1)', row totals) are EXCLUDED from row grouping —
    in bordered styles they are vertically centered in their cell and would
    otherwise bridge two answer lines into one row.
  * a marking point = the chunk of answer rows ENDING at the row that carries
    its '(N)' token (wrapped marking points put the token on the last row).
  * stacked fractions: a short rule inside a row splits num / den.
  * CambriaMath spans with a corrupted ToUnicode layer are OCR-recovered.
"""
import os
import re
from dataclasses import dataclass, field
from typing import List, Optional

import fitz

from .pngopt import optimize
from .spans import (page_spans, group_rows, classify_supsub_spans, spans_text,
                    row_text_with_fractions, fraction_rules, fraction_groups,
                    tidy_markers, Row, Sp, norm_text)

# Label-column right edge. Calibrated across ALL WPH11 sources 2020-2025:
# every QCELL label span sits at x0 <= 92.6, every answer-content span at
# x0 >= 95.4 (the 2020-2021 mark schemes put the answer column at x~96-110,
# under the previous 112 cutoff — their MCQ tables then swallowed the answer
# text into the label cell). 95.0 sits inside that measured 2.8pt gap.
LABEL_END = 95.0
MARKING_TOK_RE = re.compile(r"^\((\d+)\)$")
BARE_NUM_RE = re.compile(r"^\d{1,2}$")
QCELL_RE = re.compile(r"^(\d{1,2})\s*(\([a-h]\))?(\([ivx]{1,4}\))?(\([ivx]{1,4}\))?\s*$")
# compact official style printed by several WPH12 mark schemes (2020-2022
# series): '11a', '12ai', '11bii' — same cell, no parentheses
COMPACT_CELL_RE = re.compile(r"^\d{1,2}[a-h][ivx]{0,4}\s*$")
TOTAL_ROW_RE = re.compile(r"total for question\s*(\d+)", re.I)
TOTAL_INLINE_RE = re.compile(r"\(Total for Question\s+(\d+)\s*=\s*(\d+)\s*marks?\)", re.I)
CORRECT_ANSWER_RE = re.compile(
    r"(?:only\s+correct\s*answer\s*is\s*([A-D])"
    r"|([A-D])\s+is\s+the\s+correct\s*answer"
    r"|the\s+correct\s*answer\s+is\s*([A-D])"
    r"|([A-D])\s+is\s+the\s+only\s+correct\s*answer"
    # negative stems ('select the row that is NOT correct'): Pearson prints
    # the answer as 'The only incorrect answer is X' — X IS the answer
    # (2018-jan Q3)
    r"|the\s+only\s+incorrect\s*answer\s*is\s*([A-D]))", re.I)

HEADER_TEXTS = {"Question", "Number", "Answer", "Mark", "Acceptable Answer",
                "Additional Guidance", "Question Number"}

# Header rows on repeating table pages ("Question Number | Answer | Mark",
# "Acceptable Answer | Additional Guidance | Mark", sometimes split as
# "Questio" + "n Number") group into multi-word rows that escape the exact
# HEADER_TEXTS drop and leak into the open question's marking points (the
# leaked "Answer | Mark" / "Acceptable Answer" tail found in Q10 rows).
# A row made ONLY of header words is never marking content — drop it.
_HEADER_WORDS = {"question", "number", "answer", "answers", "mark", "marks",
                 "acceptable", "additional", "guidance", "questio", "n"}


def _is_header_junk(row_text: str) -> bool:
    toks = [t for t in re.split(r"[\s|\u2022\u00b7]+", row_text.strip().lower()) if t]
    return bool(toks) and all(t in _HEADER_WORDS for t in toks)


# marking bullets typeset inside the label band (2020-era files put the answer
# cell's leading bullet at x~93, left of LABEL_END): a real label cell is only
# ever digits/parens/roman, so bullet glyphs are stripped before matching
BULLET_RE = re.compile(r"[\u2022\u25aa\u25e6\u2023\u00b7]\s*")


@dataclass
class MarkingPoint:
    text: str = ""
    marks: Optional[int] = None
    guidance: List[str] = field(default_factory=list)
    example: bool = False
    image: Optional[str] = None  # pixel crop for OCR-recovered stacked math


@dataclass
class MsRow:
    label: str
    marking_points: List[MarkingPoint] = field(default_factory=list)
    row_marks: Optional[int] = None
    pages: List[int] = field(default_factory=list)


@dataclass
class Layout:
    mark_x: float = 490.0
    guidance_x: Optional[float] = None
    width: float = 595.0


def detect_layout(page, pno: int) -> Optional[Layout]:
    d = page.get_text("dict")
    hdr = {}
    for b in d["blocks"]:
        if b.get("type", 0) != 0:
            continue
        for ln in b.get("lines", []):
            for s in ln["spans"]:
                t = s["text"].strip()
                if t in HEADER_TEXTS:
                    hdr.setdefault(t, float(s["bbox"][0]))
    if "Mark" not in hdr:
        return None
    lay = Layout(mark_x=hdr["Mark"], width=page.rect.width)
    if "Additional Guidance" in hdr:
        lay.guidance_x = hdr["Additional Guidance"]
    return lay


def _has_answer_table_header(page) -> bool:
    """True if the page carries the answer-table header spans ('Question
    Number | Answer'), even without a 'Mark' column — the 2024-jan MCQ
    answer table (Q1-7) prints a 2-column header and no marks tokens."""
    texts = {s.text.strip() for s in page_spans(page, 0)}
    return {"Question", "Number", "Answer"} <= texts


def _is_marks_token(s: Sp, lay: Layout) -> bool:
    t = s.text.strip()
    if MARKING_TOK_RE.match(t) and s.x0 > 380:
        return True
    if BARE_NUM_RE.match(t) and s.x0 > lay.mark_x - 15:
        return True
    return False


def _assign_tokens(tokens: List[Sp], rows: List[Row], lay: Optional[Layout] = None):
    """Assign each marks token to the answer row with the largest y-overlap.
    Tokens in a vertical gap (between rows) go to the nearest row ABOVE —
    the bottom-aligned convention puts them under the point they score.
    The overlap may be strongly negative when the gap is tall (a drawn
    diagram filling the answer cell, e.g. 2022-jun Q13(a)): the token still
    belongs to the nearest row, so the scan keeps the max even below zero.

    Parenthesised tokens printed in the row-total band are ROW totals, not
    point marks — both the 2020-era WPH12 sheets ('(2)'/'(3)' well right of
    every point mark) and the WPH11 sheets ('(5)' row total at x≈523 vs
    point marks at x≈493) put totals in a separate column. The band is
    found per page by clustering: the marks header's own x drifts (500.4 on
    one 2020-jan page, 529.9 on another), but the point-mark column and the
    total column always split at a gap ≥ 18pt; the right cluster is totals.
    Without this split the row total would surface as a bogus marking point
    and starve row_marks."""
    paren_xs = sorted(t.x0 for t in tokens
                      if MARKING_TOK_RE.match(t.text.strip()))
    threshold = None
    if len(paren_xs) >= 2:
        gaps = [(paren_xs[i + 1] - paren_xs[i], i)
                for i in range(len(paren_xs) - 1)]
        g, gi = max(gaps)
        if g >= 18:
            threshold = (paren_xs[gi] + paren_xs[gi + 1]) / 2
    for tok in tokens:
        best, best_ov = None, None
        for r in rows:
            ov = min(r.y1, tok.y1) - max(r.y0, tok.y0)
            if best_ov is None or ov > best_ov:
                best_ov = ov
                best = r
        if best is not None and best_ov <= 0:
            # no overlap: nearest row above
            above = [r for r in rows if r.y1 <= tok.y0 + 1]
            if above:
                best = max(above, key=lambda r: r.y1)
            else:
                below = [r for r in rows if r.y0 >= tok.y1 - 1]
                if below:
                    best = min(below, key=lambda r: r.y0)
                else:
                    best = None
        if best is not None:
            if MARKING_TOK_RE.match(tok.text.strip()) \
                    and not (threshold is not None and tok.x0 > threshold):
                best.mt_tokens = best.mt_tokens + [tok]
            else:
                best.row_totals = best.row_totals + [tok]


def _answer_rules(rules: List[fitz.Rect]) -> List[fitz.Rect]:
    """Fraction rules are only the short bars inside the answer column;
    label-cell and marks-cell borders are wider or in other columns."""
    return [ru for ru in rules if ru.x0 >= 122 and ru.x1 <= 465]


def _merge_row_fractions(rows: List[Row], rules: List[fitz.Rect]) -> List[Row]:
    """Merge numerator rows, fraction bars and denominator rows into single
    rows so fraction_groups can structure them.

    Discriminator vs underlines: a fraction bar sits BELOW the numerator
    row's bbox (rule.y0 >= num.y1 - 1.5); an underline cuts through the
    row's descent band (rule.y0 < num.y1 - 1.5)."""
    if not rules:
        return rows
    out = list(rows)
    for rule in sorted(rules, key=lambda r: r.y0):
        rs = sorted(out, key=lambda r: r.y0)
        num = None
        for r in rs:
            if r.y1 <= rule.y0 + 3 and r.y1 >= rule.y0 - 14 \
                    and not (r.x1 < rule.x0 - 15 or r.x0 > rule.x1 + 15) \
                    and (r.x1 - r.x0) < 260:
                num = r  # keep the closest above
        if num is None:
            continue
        if rule.y0 < num.y1 - 0.2:
            continue  # underline inside the row's descent band, not a fraction
        den = None
        for r in rs:
            if r is num:
                continue
            if r.y0 >= rule.y0 - 6 and r.y0 <= rule.y0 + 14 \
                    and not (r.x1 < rule.x0 - 15 or r.x0 > rule.x1 + 15):
                den = r  # closest below
                break
        if den is None or den is num:
            continue
        # a fraction pair is two single text lines; never merge tall rows
        if (num.y1 - num.y0) > 20 or (den.y1 - den.y0) > 20:
            continue
        if max(num.y1, den.y1) - min(num.y0, den.y0) > 34:
            continue
        merged = Row(page=num.page,
                     y0=min(num.y0, den.y0), y1=max(num.y1, den.y1),
                     x0=min(num.x0, den.x0), x1=max(num.x1, den.x1),
                     spans=num.spans + den.spans)
        out = [r for r in out if r is not num and r is not den] + [merged]
    out.sort(key=lambda r: (r.page, r.y0))
    return out


def _fold_standalone_fraction_rows(rows: List[Row]) -> List[Row]:
    """A row consisting of a single short span stacked directly below a short
    span at the same x in the previous row is the denominator of an inline
    fraction (the ½ pattern): fold it into the previous row as 'num/den'."""
    out: List[Row] = []
    i = 0
    while i < len(rows):
        r = rows[i]
        folded = False
        if i + 1 < len(rows):
            nxt = rows[i + 1]
            if len(nxt.spans) == 1:
                t = nxt.spans[0]
                if t.kind == "norm" and 0 < len(t.text.strip()) <= 3:
                    for s in r.spans:
                        if s.kind == "norm" and abs(s.x0 - t.x0) < 3 \
                                and s.oy < t.oy - 4 and 0 < len(s.text.strip()) <= 3 \
                                and s.text.strip() != "." and t.text.strip() != ".":
                            s.text = s.text.strip() + "/" + t.text.strip()
                            folded = True
                            break
        out.append(r)
        i += 2 if folded else 1
    return out


MP_JUNK_RE = re.compile(r"(\^\{|_\{)[^}]{3,}\}(\^\{|_\{)")
MP_FUSED_NUM_RE = re.compile(r"\d\.\d+\.\d")  # '0.300.060' from stacked decimals


def _tokens_value(tokens: List[Sp]) -> Optional[int]:
    """Total value of the tokens in a row's marks cell. Bare numbers are the
    classic totals; the 2020-era WPH12 style prints row totals as '(N)' in
    the same column, so parentheses are stripped per token before joining.
    Wide totals typeset as separate spans ('1' + '5' = 15, the 2021-jan
    Q16 total) concatenate in x order."""
    if not tokens:
        return None
    toks = sorted(tokens, key=lambda s: s.x0)
    digits = "".join(t.text.strip().strip("()") for t in toks)
    try:
        return int(digits)
    except ValueError:
        return None


def _row_label_text(row: Row) -> str:
    """Concatenated text of the row's label-cell spans (x < LABEL_END).
    Digits/paren groups only are label material — answer text that happens
    to start left of LABEL_END (2020-jan Q14 descriptor prose at x=93.8)
    must not swallow the label cell."""
    parts = [s.text.strip() for s in row.spans
             if s.x0 < LABEL_END and s.text.strip()]
    return "".join(parts)


LABEL_TOK_RE = re.compile(r"^\*?\d{1,2}(?:\([a-h]\))*(?:\([ivx]{1,4}\))*\)?\*?$")
COMPACT_TOK_RE = re.compile(r"^\*?\d{1,2}[a-h][ivx]{0,4}\*?$")


def norm_ms_label(label: str) -> str:
    """Canonical MS label form '11(a)(i)'. Official styles seen in the wild:
    '11(a)' (WPH11), '11a'/'12ai' (WPH12 2020-2022 compact), '13 (a)' (WPH12
    2021-jan, space inside the cell). Normalising at parse time keeps
    bank.json, the linkage gate and the MS renderer identical for all."""
    label = re.sub(r"\s+", "", label.strip())
    if "(" in label:
        # mis-printed cell '17b(ii)' (missing paren after the letter,
        # WPH12 2025-jun Q17) -> canonical '17(b)(ii)'
        m = re.fullmatch(r"(\d{1,2})([a-h])\(([ivx]{1,4})\)", label)
        if m:
            return f"{m.group(1)}({m.group(2)})({m.group(3)})"
        return label
    m = re.fullmatch(r"(\d{1,2})([a-h]?)([ivx]*)", label)
    if not m:
        return label
    qn, letter, roman = m.groups()
    out = qn
    if letter:
        out += f"({letter})"
    if roman:
        out += f"({roman})"
    return out


def _cell_label(label_clean: str):
    """Canonical label for a mark-scheme label cell, or None if the cell is
    not a question label. Beyond the standard/compact/spaced styles this
    salvages Edexcel's own mis-printed cells ('12(b(i)' — a missing closing
    paren on 2022-jun Q12(b)(i), '17b(ii)' — a missing opening paren on
    2025-jun Q17(b)(ii)) back to canonical form.

    Whitespace tolerance: the 2019-era sheets print spaced label cells like
    '15(b) (i)' (a real space between the letter and roman groups), which
    the anchored QCELL_RE cannot see — norm_ms_label already strips inner
    whitespace, so retry the match on the stripped form before giving up."""
    if QCELL_RE.match(label_clean) or COMPACT_CELL_RE.match(label_clean):
        return norm_ms_label(label_clean)
    stripped = re.sub(r"\s+", "", label_clean)
    if stripped != label_clean:
        if QCELL_RE.match(stripped) or COMPACT_CELL_RE.match(stripped):
            return norm_ms_label(stripped)
    m = re.match(r"^(\d{1,2})\(([a-h])\((\(?[ivx]{1,4})?\)*$", label_clean)
    if m:
        qn, letter, roman = m.groups()
        out = f"{qn}({letter})"
        if roman:
            out += f"({roman.lstrip('(')})"
        return out
    m = re.fullmatch(r"(\d{1,2})([a-h])\(([ivx]{1,4})\)", label_clean)
    if m:
        return f"{m.group(1)}({m.group(2)})({m.group(3)})"
    return None
# the wrap signature: a complete label prefix ending in an UNCLOSED roman
# group ('13(b)(iii'), whose continuation line's label cell is ')' — plain
# digit cells ('6' / '5' of an IC-mark table) never satisfy this
WRAP_LAB_RE = re.compile(r"^\*?\d{1,2}(?:\([a-h]\))*(?:\([ivx]{1,4}\))*\([ivx]{1,4}$")


def _merge_wrapped_labels(rows: List[Row]) -> List[Row]:
    """A label cell that wraps across two lines ('13(b)(iii' / ')') produces
    two rows whose label fragments only match QCELL_RE when concatenated —
    merge them into one table row (2021-oct Q13/Q17).

    The 2019-era sheets wrap complete labels instead: line 1 prints the
    full letter group ('15(b)') and line 2 the roman group alone ('(ii)')
    as a label-only row. Same merge applies — the fragment is a bare roman
    group, the prefix row is a complete canonical label, and the label-only
    row carries no answer-column content (2019-oct Q15(b)(ii))."""
    if len(rows) < 2:
        return rows
    out: List[Row] = []
    i = 0
    while i < len(rows):
        r = rows[i]
        merged = False
        if i + 1 < len(rows):
            nxt = rows[i + 1]
            lab = _row_label_text(r)
            lab2 = _row_label_text(nxt)
            frag = lab2.strip()
            bare_roman = re.fullmatch(r"\([ivx]{1,4}\)", frag)
            fragment_only = bare_roman and all(
                s.x0 < LABEL_END for s in nxt.spans)
            close = (nxt.y0 - r.y0) < 30
            if lab and frag and r.page == nxt.page \
                    and WRAP_LAB_RE.match(lab) \
                    and frag.startswith(")") \
                    and QCELL_RE.match((lab + frag).strip()):
                out.append(Row(page=r.page,
                               y0=min(r.y0, nxt.y0), y1=max(r.y1, nxt.y1),
                               x0=min(r.x0, nxt.x0), x1=max(r.x1, nxt.x1),
                               spans=r.spans + nxt.spans))
                i += 2
                merged = True
            elif lab and bare_roman and fragment_only and close \
                    and r.page == nxt.page \
                    and QCELL_RE.match(lab.strip()) \
                    and QCELL_RE.match((lab + frag).strip()):
                out.append(Row(page=r.page,
                               y0=min(r.y0, nxt.y0), y1=max(r.y1, nxt.y1),
                               x0=min(r.x0, nxt.x0), x1=max(r.x1, nxt.x1),
                               spans=r.spans + nxt.spans))
                i += 2
                merged = True
        if not merged:
            out.append(r)
            i += 1
    return out


def parse_ms(path: str, figures_dir: str = None):
    doc = fitz.open(path)

    start = 0
    for pno in range(len(doc)):
        if detect_layout(doc[pno], pno) or _has_answer_table_header(doc[pno]):
            start = pno
            break

    questions = {}
    open_row: Optional[MsRow] = None
    state = {"chunk": [], "guid": []}
    lay = None

    def flush_chunk(marks_override=None, append_mode=False):
        """Emit the accumulated rows as one marking point."""
        chunk = state["chunk"]
        guid = state["guid"]
        state["chunk"], state["guid"] = [], []
        if open_row is None or (not chunk and not append_mode):
            return
        marks = marks_override
        if marks is None:
            for r in chunk:
                for tok in r.mt_tokens:
                    marks = int(MARKING_TOK_RE.match(tok.text.strip()).group(1))
        text = " ".join(r.text for r in chunk if r.text).strip()
        is_example = any(re.match(r"example (of )?calculation", r.text, re.I)
                         for r in chunk)
        # leading fully-parenthetical row = guidance of the PREVIOUS point
        if open_row.marking_points and len(chunk) >= 2 \
                and re.match(r"^\(.*\)$", chunk[0].text.strip()) \
                and not chunk[0].mt_tokens:
            open_row.marking_points[-1].guidance.append(chunk[0].text.strip())
            text = " ".join(r.text for r in chunk[1:] if r.text).strip()
        image = None
        if is_example and chunk and (MP_JUNK_RE.search(text) or MP_FUSED_NUM_RE.search(text)) and figures_dir \
                and page is not None and all(r.page == chunk[0].page for r in chunk):
            # OCR-recovered stacked fractions: keep a pixel crop for perfect
            # fidelity, the linearised text stays as a searchable fallback
            bb = fitz.Rect()
            for r in chunk:
                bb |= fitz.Rect(r.x0 - 4, r.y0 - 2, r.x1 + 4, r.y1 + 2)
            if bb.width > 20 and bb.height > 8:
                try:
                    os.makedirs(figures_dir, exist_ok=True)
                    fname = f"{open_row.label.replace('(', '').replace(')', '')}_mp{len(open_row.marking_points)}.png"
                    fpath = os.path.join(figures_dir, f"MS_{fname}")
                    pix = page.get_pixmap(matrix=fitz.Matrix(2.6, 2.6), clip=bb)
                    pix.save(fpath)
                    optimize(fpath)
                    image = fpath
                except Exception:
                    image = None
        if append_mode and open_row.marking_points and not marks:
            if not chunk:
                return          # nothing pending — never append an empty point
            # group-end leftover: continuation of the last point — unless the
            # leftover starts its own bullet ('•'), which is a NEW marking
            # point by Edexcel layout, never a continuation
            if not BULLET_RE.match(chunk[0].text.strip()):
                last = open_row.marking_points[-1]
                last.text = (last.text + " " + text).strip()
                last.guidance.extend(guid)
                if is_example:
                    last.example = True
                if image:
                    last.image = image
                return
        open_row.marking_points.append(MarkingPoint(
            text=tidy_markers(text, ocr_recovery=bool(image)), marks=marks,
            guidance=list(guid), example=is_example, image=image))

    def close_row():
        nonlocal open_row
        if open_row is not None:
            flush_chunk(append_mode=True)
            qn = int(re.match(r"(\d+)", open_row.label).group(1))
            questions.setdefault(qn, {"rows": [], "total": None, "correct": None})
            questions[qn]["rows"].append(open_row)
            for r in reversed(getattr(open_row, "_rows", [])):
                val = _tokens_value(r.row_totals)
                if val is not None:
                    open_row.row_marks = val
                    break
            if open_row.row_marks is None:
                # No printed row-total token for this row. Two shapes:
                # (a) 2020-jan layout: the row-total '(N)' rode the last
                #     marking point's marks — for those rows the leaked
                #     total was the ONLY mark value seen, so max == sum;
                # (b) 2025-oct landscape: rows print ONLY per-point '(1)'
                #     tokens (no total column) — the row total is the SUM
                #     of the point marks (17(b): five (1)s = 5).
                # sum() is correct for both (validated: full-corpus rebuild
                # stays byte-identical to the accepted golden banks).
                mps = [mp.marks for mp in open_row.marking_points
                       if mp.marks is not None]
                if mps:
                    open_row.row_marks = sum(mps)
        open_row = None

    def start_row(label, first_row):
        nonlocal open_row
        close_row()
        open_row = MsRow(label=label, pages=[first_row.page + 1])
        open_row._rows = [first_row]

    for pno in range(start, len(doc)):
        page = doc[pno]
        page_lay = detect_layout(page, pno)
        if page_lay is not None:
            lay = page_lay
        if lay is None:
            # first content page is a header-only answer table (no Mark
            # column): a default layout is safe — such pages carry no marks
            # tokens, and the label column sits far left of mark_x
            lay = Layout(width=page.rect.width)
        xmax = page.rect.width - 30
        ymax = page.rect.height - 35
        # band top 30: the '18(c)' class of label sits at y≈33 (2022-jan p13)
        spans = [s for s in page_spans(page, pno)
                 if 25 <= s.x0 <= xmax and 30 <= (s.y0 + s.y1) / 2 <= ymax]
        tokens = [s for s in spans if _is_marks_token(s, lay)]
        content = [s for s in spans if s not in tokens]
        rows = group_rows(content)
        rows = _merge_wrapped_labels(rows)
        rows = _fold_standalone_fraction_rows(rows)
        rules = _answer_rules(fraction_rules(page, max_w=160.0))
        rows = _merge_row_fractions(rows, rules)
        for r in rows:
            classify_supsub_spans(r.spans)
            r.text = row_text_with_fractions(r, page, rules, table_gap=30.0)
            r.mt_tokens = []
            r.row_totals = []
            r.rules = rules
        rows = [r for r in rows if r.text.strip()
                and r.text.strip() not in HEADER_TEXTS
                and not _is_header_junk(r.text)]
        _assign_tokens(tokens, rows, lay)

        # ---- legacy band attribution (2014-2019 bordered MCQ tables) ----
        # In the bordered layout the number cell is vertically CENTRED in
        # its ruled band and the band's FIRST line carries the answer
        # statement ('The only correct answer is X'). Plain label logic
        # starts the question at the mid-band note line and hands the
        # answer line to the PREVIOUS question — silently wrong MCQ
        # answers (2018-jun Q8/Q9) and a lost answer (Q10). Where the
        # page carries full-width band rules, map each band to its bare
        # question number and re-anchor the question at the band's first
        # row; the mid-band label row then flows as a continuation.
        band_ys = _band_rules(page)
        band_anchor: dict = {}    # band index -> (qn, label_row_idx)
        skip_label_rows: set = set()
        band_of_row: list = []
        if len(band_ys) >= 2:
            limits = [min(band_ys[0] - 1.0, 0.0)] + band_ys + [1e9]
            band_of_row = []
            for r in rows:
                yc = (r.y0 + r.y1) / 2
                idx = next((i for i in range(len(limits) - 1)
                            if limits[i] <= yc < limits[i + 1]), -1)
                band_of_row.append(idx)
            first_in_band: dict = {}
            for ri, r in enumerate(rows):
                b = band_of_row[ri]
                if b < 0:
                    continue
                first_in_band.setdefault(b, ri)
                lab = BULLET_RE.sub(
                    "", _row_label_text(r)).strip("*").strip()
                c = _cell_label(lab) if lab else None
                if c and re.fullmatch(r"\d{1,2}", str(c)):
                    band_anchor.setdefault(b, (int(c), ri))
            for b, (qn, ri_label) in list(band_anchor.items()):
                if first_in_band.get(b) != ri_label:
                    # centred-number signature: the label row is NOT the
                    # band's first content row — re-anchor at the first row
                    # and demote the label row to a continuation
                    band_anchor[b] = (qn, first_in_band[b])
                    skip_label_rows.add(ri_label)
                else:
                    del band_anchor[b]   # top-aligned label: normal path
        cur_band = -1

        for ri, r in enumerate(rows):
            full = r.text.strip()
            m = TOTAL_INLINE_RE.search(full)
            if m:
                close_row()
                qn = int(m.group(1))
                questions.setdefault(qn, {"rows": [], "total": None, "correct": None})
                questions[qn]["total"] = int(m.group(2))
                continue
            # legacy band re-anchor: the band's first row starts its question
            # even though the number cell sits lower in the band
            b = band_of_row[ri] if band_ys else -1
            if b != cur_band:
                cur_band = b
                if b in band_anchor:
                    qn, _ = band_anchor[b]
                    close_row()
                    start_row(str(qn), r)
                    ans = _col_answer_text(r, page, lay)
                    if ans:
                        r.text = ans
                        state["chunk"] = [r]
                        state["guid"] = []
                        if _top_aligned(r):
                            flush_chunk()
                    continue
            label_spans = [s for s in r.spans if s.x0 < LABEL_END]
            label_txt = norm_text("".join(s.text.strip() for s in label_spans)).strip()
            label_clean = BULLET_RE.sub("", label_txt).strip("*").strip()
            recovered = False
            cell = _cell_label(label_clean) if label_clean else None
            if label_clean and cell is None:
                # retry with label-material spans only: an answer span left of
                # LABEL_END (2020-jan Q14: descriptor prose at x=93.8) must not
                # swallow the label cell ('*14')
                cand = "".join(s.text.strip() for s in label_spans
                               if LABEL_TOK_RE.match(s.text.strip())
                               or COMPACT_TOK_RE.match(s.text.strip()))
                cand = BULLET_RE.sub("", cand).strip("*").strip()
                cell = _cell_label(cand) if cand else None
                if cand and cell is not None:
                    label_txt = cand
                    label_clean = cand
                    recovered = True
            if ri in skip_label_rows:
                # the band was already anchored at its first row; this
                # centred number row flows as a continuation of it
                cell = None
                recovered = False
            tm = TOTAL_ROW_RE.search(full)
            if tm and cell is None:
                # a '(N)' token fully above the bare question total is the last
                # marking row's total, printed on the total line (bottom-
                # aligned convention) — hand it to the row being closed; a
                # token ON the line (centre below the line's top edge) is the
                # question total itself and stays
                if open_row is not None and getattr(r, "row_totals", []):
                    parens = [t for t in r.row_totals
                              if MARKING_TOK_RE.match(t.text.strip())
                              and (t.y0 + t.y1) / 2 < r.y0 + 2.0]
                    if parens:
                        prev_rows = getattr(open_row, "_rows", [])
                        if prev_rows:
                            prev_rows[-1].row_totals = \
                                prev_rows[-1].row_totals + parens
                        r.row_totals = [t for t in r.row_totals
                                        if t not in parens]
                prev_qn = None
                if open_row is not None:
                    m2 = re.match(r"(\d+)", open_row.label)
                    if m2:
                        prev_qn = int(m2.group(1))
                close_row()
                qn = int(tm.group(1))
                # Edexcel misprint class (2024-jan p14): the total line under
                # question 18's rows is printed 'Total for question 17' while
                # 17 already closed with its own correct total. The rows
                # immediately above own the line: reassign when the printed
                # number names an already-totalled question and the open one
                # has no total yet.
                if (prev_qn is not None and prev_qn != qn
                        and questions.get(prev_qn, {}).get("total") is None
                        and questions.get(qn, {}).get("total") is not None):
                    qn = prev_qn
                questions.setdefault(qn, {"rows": [], "total": None, "correct": None})
                # prefer the bare-number total; a stray '(N)' row total may
                # share this row's marks cell and must not concatenate onto it
                bare = [t for t in getattr(r, "row_totals", [])
                        if BARE_NUM_RE.match(t.text.strip())]
                val = _tokens_value(bare) or _tokens_value(r.row_totals)
                if val is not None:
                    questions[qn]["total"] = val
                continue
            if cell is not None:
                # A row-total token can ride the NEXT label's line, printed
                # fully above it (2020-jan WPH12 bottom-aligned '(3)' on the
                # '11c' line) — hand it to the row being closed. Top-aligned
                # totals (2022-jan WPH11 '3' ON the '11(b)(ii)' line, y-centre
                # at the label's own centre) belong to the NEW row and must
                # stay: only steal tokens whose centre sits above the label's
                # top edge.
                if open_row is not None and getattr(r, "row_totals", []):
                    stray = [t for t in r.row_totals
                             if (t.y0 + t.y1) / 2 < r.y0 + 2.0]
                    if stray:
                        prev_rows = getattr(open_row, "_rows", [])
                        if prev_rows:
                            prev_rows[-1].row_totals = \
                                prev_rows[-1].row_totals + stray
                        r.row_totals = [t for t in r.row_totals
                                        if t not in stray]
                qwc_row = "*" in label_txt
                ans_x = None
                if recovered:
                    # the answer column of a recovered label row starts left
                    # of LABEL_END, but its exact edge varies per series
                    # (2020-jan prose at x=93.8, 2021-oct answers at x=91.96)
                    # — derive it from this row's own non-label spans instead
                    # of hardcoding, or the answer text is cut off entirely
                    non_label = [s.x0 for s in r.spans
                                 if s.x0 > 60
                                 and not LABEL_TOK_RE.match(s.text.strip())
                                 and not COMPACT_TOK_RE.match(s.text.strip())]
                    ans_x = (min(non_label) - 0.5) if non_label else 92.0
                ans = _col_answer_text(r, page, lay, ans_x=ans_x)
                start_row(cell, r)
                open_row.qwc = qwc_row
                if recovered:
                    open_row.ans_x = ans_x
                if ans:
                    r.text = ans
                    state["chunk"] = [r]
                    state["guid"] = _col_guidance(r, page, lay) and [_col_guidance(r, page, lay)] or []
                    if _top_aligned(r):
                        flush_chunk()
                continue
            # continuation row for the open group
            if open_row is None:
                continue
            open_row._rows.append(r)
            open_row.pages.append(pno + 1)
            ans = _col_answer_text(r, page, lay, ans_x=getattr(open_row, "ans_x", None))
            if not ans:
                gd = _col_guidance(r, page, lay)
                if gd and open_row.marking_points:
                    open_row.marking_points[-1].guidance.append(gd)
                continue
            r.text = ans
            gd = _col_guidance(r, page, lay)
            if r.mt_tokens:
                if _top_aligned(r):
                    # token on this row's line: the point ends here (inclusive)
                    state["chunk"].append(r)
                    if gd:
                        state["guid"].append(gd)
                    flush_chunk()
                else:
                    # vertically-centred token: point ended above this row
                    flush_chunk()
                    state["chunk"] = [r]
                    state["guid"] = [gd] if gd else []
            else:
                # a bullet always begins a NEW marking point — close the
                # pending one first (2020-jan 13(b) MP3 has no own marks
                # token; without this it merges into the previous point)
                if BULLET_RE.match(ans.strip()) and state["chunk"]:
                    flush_chunk()
                state["chunk"].append(r)
                if gd:
                    state["guid"].append(gd)
    close_row()

    for qn, q in questions.items():
        if qn <= 10:
            for row in q["rows"]:
                txt = " ".join(mp.text for mp in row.marking_points)
                m = CORRECT_ANSWER_RE.search(txt)
                if m:
                    q["correct"] = next(g for g in m.groups() if g)
                    break
            if q["total"] is None:
                q["total"] = 1
        if q["total"] is None and q["rows"]:
            q["total"] = sum(r.row_marks or 0 for r in q["rows"]) or None
    return questions


def _top_aligned(r: Row) -> bool:
    """Token sits on this row's own line (not vertically centred between rows).
    Row spacing is ~12.6pt, so 8pt is safely 'on this row'."""
    for tok in r.mt_tokens:
        if abs(r.y0 - tok.y0) <= 8:
            return True
    return False


def _band_rules(page) -> List[float]:
    """y positions of full-width horizontal table rules (the bordered answer
    table's row-band borders). Legacy 2014-2019 mark schemes draw one rule
    per question band; layouts without a bordered table return []. A rule is
    a horizontal segment/rect spanning most of the table width."""
    out = []
    min_len = min(280.0, page.rect.width * 0.45)
    for d in page.get_drawings():
        for item in d["items"]:
            if item[0] == "l":
                p1, p2 = item[1], item[2]
                if abs(p1.y - p2.y) < 0.5 and abs(p2.x - p1.x) >= min_len:
                    out.append((p1.y + p2.y) / 2)
            elif item[0] == "re":
                r = item[1]
                if r.width >= min_len and r.height <= 2.0:
                    out.append((r.y0 + r.y1) / 2)
    out.sort()
    dedup: List[float] = []
    for y in out:
        if not dedup or y - dedup[-1] > 2.0:
            dedup.append(y)
    return dedup


def _col_answer_text(r: Row, page, lay: Layout, ans_x: float = None) -> str:
    """Answer-column text with fraction-group awareness: numerator/denominator
    groups are never classified as sup/sub and are joined with ' / '.
    ans_x: a widened left edge for recovered label rows whose answer column
    starts left of LABEL_END (2020-jan Q14: prose at x=93.8)."""
    cut = ans_x if ans_x is not None else LABEL_END
    groups = fraction_groups(r, getattr(r, "rules", []))
    parts = []
    for name, spans in groups:
        col = [s for s in spans
               if s.x0 >= cut
               and (lay.guidance_x is None or s.x0 < lay.guidance_x)]
        if not col:
            continue
        for s in col:
            s.kind = "norm"
        classify_supsub_spans(col)
        t = spans_text(col, page=page, do_ocr=True, table_gap=30.0)
        if not t:
            continue
        if name == "num":
            parts.append("NUMSTART" + t)
        elif name == "den":
            parts.append("DENSTART" + t)
        else:
            parts.append(t)
    if not parts:
        return ""
    # join fraction parts
    out = ""
    for i, p in enumerate(parts):
        if p.startswith("NUMSTART"):
            num = p[8:]
            den = ""
            if i + 1 < len(parts) and parts[i + 1].startswith("DENSTART"):
                den = parts[i + 1][8:]
                parts[i + 1] = ""
            out += " " + num + " / " + den
        elif p.startswith("DENSTART"):
            if p:
                out += " " + p[8:]
        else:
            out += " " + p
    return re.sub(r"\s+", " ", out).strip()


def _col_guidance(r: Row, page, lay: Layout) -> str:
    if lay.guidance_x is None:
        return ""
    spans = [s for s in r.spans if s.x0 >= lay.guidance_x]
    if not spans:
        return ""
    for s in spans:
        s.kind = "norm"
    classify_supsub_spans(spans)
    return spans_text(spans, page=page, do_ocr=True, table_gap=30.0)


def ms_to_dict(questions):
    out = {}
    for qn, q in questions.items():
        rows = []
        for r in q["rows"]:
            rows.append({
                "label": r.label,
                "marks": r.row_marks,
                "markingPoints": [
                    {"text": mp.text, "marks": mp.marks,
                     "guidance": mp.guidance, "example": mp.example,
                     "image": mp.image}
                    for mp in r.marking_points
                ],
                "pages": sorted(set(r.pages)),
            })
        out[str(qn)] = {
            "rows": rows,
            "total": q["total"],
            "correctOption": q["correct"],
        }
    return out
