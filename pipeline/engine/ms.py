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
QCELL_RE = re.compile(r"^(\d{1,2})(\([a-h]\))?(\([ivx]{1,4}\))?(\([ivx]{1,4}\))?\s*$")
TOTAL_ROW_RE = re.compile(r"total for question\s*(\d+)", re.I)
TOTAL_INLINE_RE = re.compile(r"\(Total for Question\s+(\d+)\s*=\s*(\d+)\s*marks?\)", re.I)
CORRECT_ANSWER_RE = re.compile(
    r"(?:only correct answer is\s*([A-D])|([A-D])\s+is the correct answer"
    r"|the correct answer is\s*([A-D])|([A-D])\s+is the only correct answer)", re.I)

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


def _is_marks_token(s: Sp, lay: Layout) -> bool:
    t = s.text.strip()
    if MARKING_TOK_RE.match(t) and s.x0 > 380:
        return True
    if BARE_NUM_RE.match(t) and s.x0 > lay.mark_x - 15:
        return True
    return False


def _assign_tokens(tokens: List[Sp], rows: List[Row]):
    """Assign each marks token to the answer row with the largest y-overlap.
    Tokens in a vertical gap (between rows) go to the nearest row ABOVE —
    the bottom-aligned convention puts them under the point they score.
    The overlap may be strongly negative when the gap is tall (a drawn
    diagram filling the answer cell, e.g. 2022-jun Q13(a)): the token still
    belongs to the nearest row, so the scan keeps the max even below zero."""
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
            if MARKING_TOK_RE.match(tok.text.strip()):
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
    """Total value of the bare-number tokens in a row's marks cell.
    Wide totals typeset as separate spans ('1' + '5' = 15, the 2021-jan
    Q16 total) concatenate in x order."""
    if not tokens:
        return None
    toks = sorted(tokens, key=lambda s: s.x0)
    digits = "".join(t.text.strip() for t in toks)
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
# the wrap signature: a complete label prefix ending in an UNCLOSED roman
# group ('13(b)(iii'), whose continuation line's label cell is ')' — plain
# digit cells ('6' / '5' of an IC-mark table) never satisfy this
WRAP_LAB_RE = re.compile(r"^\*?\d{1,2}(?:\([a-h]\))*(?:\([ivx]{1,4}\))*\([ivx]{1,4}$")


def _merge_wrapped_labels(rows: List[Row]) -> List[Row]:
    """A label cell that wraps across two lines ('13(b)(iii' / ')') produces
    two rows whose label fragments only match QCELL_RE when concatenated —
    merge them into one table row (2021-oct Q13/Q17)."""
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
            if lab and lab2 and r.page == nxt.page \
                    and WRAP_LAB_RE.match(lab) \
                    and lab2.strip().startswith(")") \
                    and QCELL_RE.match((lab + lab2).strip()):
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
        if detect_layout(doc[pno], pno):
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
                    image = fpath
                except Exception:
                    image = None
        if append_mode and open_row.marking_points and not marks:
            # group-end leftover: continuation of the last point
            last = open_row.marking_points[-1]
            last.text = (last.text + " " + text).strip()
            last.guidance.extend(guid)
            if is_example:
                last.example = True
            if image:
                last.image = image
            return
        open_row.marking_points.append(MarkingPoint(
            text=tidy_markers(text), marks=marks,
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
                # layout variant (2020-jan): the row-total '(N)' token rides
                # the last marking point's text instead of the marks column —
                # recover the row total as the max marking-point mark (the
                # leaked token is the row total; validated 34/34 rows against
                # the question part marks)
                mps = [mp.marks for mp in open_row.marking_points
                       if mp.marks is not None]
                if mps:
                    open_row.row_marks = max(mps)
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
            continue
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
        _assign_tokens(tokens, rows)

        for r in rows:
            full = r.text.strip()
            m = TOTAL_INLINE_RE.search(full)
            if m:
                close_row()
                qn = int(m.group(1))
                questions.setdefault(qn, {"rows": [], "total": None, "correct": None})
                questions[qn]["total"] = int(m.group(2))
                continue
            label_spans = [s for s in r.spans if s.x0 < LABEL_END]
            label_txt = norm_text("".join(s.text.strip() for s in label_spans)).strip()
            label_clean = BULLET_RE.sub("", label_txt).strip("*").strip()
            recovered = False
            if label_clean and not QCELL_RE.match(label_clean):
                # retry with label-material spans only: an answer span left of
                # LABEL_END (2020-jan Q14: descriptor prose at x=93.8) must not
                # swallow the label cell ('*14')
                cand = "".join(s.text.strip() for s in label_spans
                               if LABEL_TOK_RE.match(s.text.strip()))
                cand = BULLET_RE.sub("", cand).strip("*").strip()
                if cand and QCELL_RE.match(cand):
                    label_txt = cand
                    label_clean = cand
                    recovered = True
            tm = TOTAL_ROW_RE.search(full)
            if tm and not QCELL_RE.match(label_clean):
                close_row()
                qn = int(tm.group(1))
                questions.setdefault(qn, {"rows": [], "total": None, "correct": None})
                val = _tokens_value(r.row_totals)
                if val is not None:
                    questions[qn]["total"] = val
                continue
            if label_clean and QCELL_RE.match(label_clean):
                qwc_row = "*" in label_txt
                ans_x = 92.0 if recovered else None
                ans = _col_answer_text(r, page, lay, ans_x=ans_x)
                start_row(label_clean, r)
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
                    q["correct"] = m.group(1) or m.group(2) or m.group(3) or m.group(4)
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
