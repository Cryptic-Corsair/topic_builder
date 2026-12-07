"""
Quanta engine v2 — core span/row reconstruction.

Design notes
------------
Pearson QP/MS PDFs extract with systematic artifacts:
  * superscripts/subscripts live in separate spans with raised/lowered
    baselines -> classify by BASELINE GEOMETRY (font flags are unreliable).
  * Barcode39 watermark spans at page bottoms (*P78391RA0728*).
  * Wingdings/PUA glyph junk.
  * CambriaMath spans in 2025 MS files have a corrupted ToUnicode layer
    (zero-width duplicates; distinct letters map to one codepoint).
    Recovery: OCR the span region and sequence-align.
  * Mathematical Alphanumeric Symbols (U+1D400..) for math italics.
  * The 2019-series WPH12 QPs mix a second TimesNewRoman subset whose
    glyph codes are the real text shifted by -29 (space=\x03, digits
    0x13-0x1C, '='=0x20-as-glyph) plus unit glyphs reached through the
    font's internal cmap (\xed=en-dash, \u020d/\x9f=ohm, \u021d=mu,
    \u021c=lambda, \u028c=pi, \xb6=apostrophe). Because both subsets
    resolve to the same font name, real spaces from the normal subset
    merge into garbled spans: a 0x20 is the '=' glyph only when its
    advance width is wide (~6.8pt at 12pt), a real space is narrow.
    Detection is marker-based (\x03, digit codes, the unit glyphs) and
    was verified to never fire on any other session in the registry.
  * The 2019-series WPH11 QPs print the margin furniture as rotated TEXT
    ('DO NOT WRITE IN THIS AREA' sidebar, line direction (0, ±1),
    ~141pt-tall span bboxes); every other session renders the same margin
    graphically. A tall rotated span anchors a group_rows overlap cascade
    that swallows whole questions (stems, option letters, marks lines),
    so the phrase is dropped at span level — it never occurs as
    horizontal content text in any banked source (verified across all 76
    QP/MS PDFs), and genuinely rotated content (graph axis labels) never
    matches it.

Produces per page an ordered list of Row objects with sup/sub markers
embedded as ^{...} / _{...}.
"""
import difflib
import os
import re
import subprocess
import tempfile
import unicodedata
from dataclasses import dataclass, field
from typing import List

import fitz

MATH_ALNUM = re.compile("[\U0001D400-\U0001D7FF]")
ZW_CHARS = "\u200b\u200c\u200d\ufeff\u2060"
THIN_SPACES = "\u2009\u200a\u202f\u00a0\u2007\u2008"
JUNK_FONT_RE = re.compile(r"barcode", re.I)
WATERMARK_RE = re.compile(r"^\*?P\d{3,}[A-Z]?\d{0,6}\*?$", re.I)
ROTATED_MARGIN_RE = re.compile(r"DO\s*NOT\s*WRITE\s*IN\s*THIS\s*AREA", re.I)


@dataclass
class Sp:
    page: int
    x0: float
    y0: float
    x1: float
    y1: float
    text: str          # cleaned + normalised text
    raw_text: str      # cleaned, pre-normalisation (corruption detection)
    size: float
    ox: float
    oy: float
    font: str
    flags: int
    kind: str = "norm"  # norm | sup | sub
    col: str = ""       # label | answer | guidance | marks (set by ms.py)
    corrupted: bool = False  # zero-width duplicate glyphs found

    def rect(self):
        return fitz.Rect(self.x0, self.y0, self.x1, self.y1)


@dataclass
class Row:
    page: int
    y0: float
    y1: float
    x0: float
    x1: float
    spans: List[Sp] = field(default_factory=list)
    text: str = ""

    @property
    def size(self) -> float:
        if not self.spans:
            return 10.0
        return max(self.spans, key=lambda s: (s.x1 - s.x0) * s.size).size

    @property
    def baseline(self) -> float:
        if not self.spans:
            return 0.0
        dom = max(self.spans, key=lambda s: (s.x1 - s.x0) * s.size)
        return dom.oy


# ---------------------------------------------------------------- char utils

ETHIOPIC_BRACKETS = {"\u1220": "(", "\u1221": ")"}  # Pearson big-paren glyphs


def clean_chars(s: str, keep_zw: bool = False) -> str:
    out = []
    for ch in s:
        o = ord(ch)
        if 0xE000 <= o <= 0xF8FF:
            continue
        if 0x1200 <= o <= 0x137F:      # Ethiopic: math bracket glyphs
            out.append(ETHIOPIC_BRACKETS.get(ch, ""))
            continue
        if ch in ZW_CHARS and not keep_zw:
            continue
        if ch in THIN_SPACES:
            out.append(" ")
            continue
        if o < 32 and ch != "\t":
            continue  # control glyphs from symbol fonts (radicals etc.)
        out.append(ch)
    return "".join(out)


def norm_math_char(ch: str) -> str:
    if MATH_ALNUM.match(ch):
        n = unicodedata.normalize("NFKC", ch)
        return n if len(n) >= 1 else ch
    if ch == "\u210e":
        return "h"   # PLANCK CONSTANT symbol -> h
    if ch == "\u210f":
        return "ħ"
    return ch


def norm_text(s: str) -> str:
    s = "".join(norm_math_char(c) for c in clean_chars(s))
    s = re.sub(r"\s+", " ", s)
    return s


def drop_zero_width(s: str) -> str:
    return "".join(c for c in s if c not in ZW_CHARS)


def has_zero_width(s: str) -> bool:
    return any(c in ZW_CHARS for c in s)


# ---------------------------------------------------------------- 2019 shifted-font decode
# See the design note at the top of this file. A Times* span carrying any of
# these marker codes is printed in the shifted subset and must be decoded.
SHIFT_HIGH = {0xED: "\u2013", 0x20D: "\u03a9", 0x9F: "\u03a9", 0x21D: "\u03bc",
              0x21C: "\u03bb", 0x28C: "\u03c0", 0xB6: "'"}


# ---------------------------------------------------------------- 2019 italic-math glyph map
# The italic TimesNewRoman subset of the 2019 WPH12 QPs maps italic theta to
# U+0219 (s-with-comma), italic epsilon to U+0130 (I-with-dot) in the June
# paper and U+03BF (omicron) in the October paper; U+08E0 / U+0BD8 arrive as
# invisible single-glyph junk. Scoped to runs consisting ONLY of these codes
# so real italic text can never be touched (corpus-wide scan: 27 such spans,
# all in the two 2019 QPs; VLM-verified against the printed glyphs).
ITALIC_MATH_MAP = {0x219: "\u03b8", 0x130: "\u03b5", 0x3BF: "\u03b5"}
JUNK_GLYPHS = {0x8E0, 0xBD8}


def _is_shifted_code(ch: str) -> bool:
    o = ord(ch)
    return o == 0x03 or 0x13 <= o <= 0x1C or o in SHIFT_HIGH


def _decode_shifted(ch: str, width: float | None) -> str:
    o = ord(ch)
    if o in SHIFT_HIGH:
        return SHIFT_HIGH[o]
    if o == 0x20:
        # '=' glyph of the shifted subset is wide; a merged-in real space
        # from the normal subset is narrow (space ~3-4.3pt, '=' ~6.8pt).
        return "=" if width is not None and width > 5.5 else " "
    if 0x01 <= o <= 0x5D and 0x20 <= o + 29 <= 0x7E:
        return chr(o + 29)
    return ch


def decode_shifted_span(pairs) -> str:
    """pairs: iterable of (char, width|None) from a garbled span."""
    return "".join(_decode_shifted(ch, w) for ch, w in pairs)


# ---------------------------------------------------------------- span extraction

def page_spans(page, pno: int) -> List[Sp]:
    """Extract spans. Zero-width duplicate glyphs (the CambriaMath ToUnicode
    corruption) are dropped here and the span flagged as corrupted."""
    d = page.get_text("rawdict")
    out: List[Sp] = []
    for b in d.get("blocks", []):
        if b.get("type", 0) != 0:
            continue
        for ln in b.get("lines", []):
            # rotated margin furniture (2019-series WPH11 sidebar) — dropped
            # before any bbox work; see design notes above
            dir_ = ln.get("dir", (1.0, 0.0))
            rotated = abs(dir_[0] - 1.0) > 0.01 or abs(dir_[1]) > 0.01
            for s in ln.get("spans", []):
                if rotated:
                    txt_raw = s.get("text")
                    if txt_raw is None:
                        chars_ = s.get("chars", [])
                        txt_raw = "".join(c["c"] for c in chars_)
                    if ROTATED_MARGIN_RE.search(txt_raw or ""):
                        continue
                chars = s.get("chars", [])
                font = s.get("font", "")
                if JUNK_FONT_RE.search(font):
                    continue
                corrupted = False
                if chars:
                    keep_chars = []
                    for c in chars:
                        w = c["bbox"][2] - c["bbox"][0]
                        if w <= 0.01:
                            corrupted = True
                            continue  # zero-width duplicate glyph
                        keep_chars.append((c["c"], w))
                else:
                    keep_chars = [(c, None) for c in (s.get("text", "") or "")]
                # 2019-series italic-math glyph mis-maps + invisible junk
                # (see ITALIC_MATH_MAP note above)
                _core = [c for c, _ in keep_chars if c.strip()]
                if _core and all(ord(c) in JUNK_GLYPHS for c in _core):
                    keep_chars = []
                    raw = ""
                else:
                    if font == "TimesNewRomanPS-ItalicMT" and \
                            all(ord(c) in ITALIC_MATH_MAP for c in _core):
                        keep_chars = [(ITALIC_MATH_MAP.get(ord(c), c), w)
                                      for c, w in keep_chars]
                    elif font == "SymbolMT" and _core == ["u"]:
                        # 2019-series SymbolMT maps the multiplication glyph
                        # to 'u' (VLM-verified: every bare-u SymbolMT span in
                        # the 2019 QPs prints a ×; no other session has any)
                        keep_chars = [("\u00d7" if c == "u" else c, w)
                                      for c, w in keep_chars]
                    # 2019-series shifted Times subset (see design note)
                    if (font.startswith("TimesNewRomanPS")
                            and any(_is_shifted_code(c) for c, _ in keep_chars)):
                        raw = decode_shifted_span(keep_chars)
                    else:
                        raw = "".join(c for c, _ in keep_chars)
                if not raw:
                    continue
                cleaned = clean_chars(raw)
                if not cleaned.strip():
                    continue
                bbox = s["bbox"]
                origin = s.get("origin", (bbox[0], bbox[3]))
                out.append(Sp(
                    page=pno,
                    x0=float(bbox[0]), y0=float(bbox[1]),
                    x1=float(bbox[2]), y1=float(bbox[3]),
                    text=norm_text(cleaned),
                    raw_text=clean_chars(raw, keep_zw=True),
                    size=float(s.get("size", 10.0)),
                    ox=float(origin[0]), oy=float(origin[1]),
                    font=font, flags=int(s.get("flags", 0)),
                    corrupted=corrupted,
                ))
    return out


# ---------------------------------------------------------------- OCR recovery

def _is_symbol(ch: str) -> bool:
    return not (ch.isascii() and (ch.isalnum() or ch == " "))


def _prefer(base_ch: str, ocr_ch: str) -> str:
    if ocr_ch == base_ch:
        return base_ch
    if not ocr_ch:
        return base_ch
    if not base_ch:
        return ocr_ch
    if _is_symbol(base_ch):
        return base_ch           # symbols: text layer is correct
    if base_ch.isascii() and base_ch.isalpha() and ocr_ch.isascii() and ocr_ch.isalpha():
        # the corrupted cmap hits lowercase math italics; capitals extract fine
        if base_ch.isupper():
            return base_ch
        return ocr_ch
    if base_ch.isdigit() and ocr_ch.isdigit():
        return base_ch           # digits: text layer usually right
    return base_ch


def merge_ocr(base: str, ocr: str) -> str:
    if not ocr:
        return base
    sm = difflib.SequenceMatcher(a=base, b=ocr, autojunk=False)
    out: List[str] = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            out.append(base[i1:i2])
        elif tag == "replace":
            bseg, oseg = base[i1:i2], ocr[j1:j2]
            for k in range(max(len(bseg), len(oseg))):
                bch = bseg[k] if k < len(bseg) else ""
                och = oseg[k] if k < len(oseg) else ""
                if bch:
                    out.append(_prefer(bch, och))
        elif tag == "delete":
            seg = base[i1:i2]
            if len(seg) == 1 and out and out[-1] and out[-1][-1] == seg:
                continue         # doubled artifact -> collapse
            out.append(seg)
        # insert (ocr-only) -> drop
    return "".join(out)


def ocr_span_text(page, sp: Sp, zoom: float = 8.0) -> str:
    try:
        r = fitz.Rect(sp.x0 - 2, sp.y0 - 2, sp.x1 + 2, sp.y1 + 2)
        if r.width < 2 or r.height < 2:
            return ""
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=r)
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as f:
            path = f.name
        pix.save(path)
        res = subprocess.run(["tesseract", path, "-", "--psm", "7"],
                             capture_output=True, text=True, timeout=20)
        os.unlink(path)
        return norm_text(res.stdout or "")
    except Exception:
        return ""


_OCR_CACHE = {}


def recover_corrupted_span(page, sp: Sp) -> str:
    base = norm_text(drop_zero_width(sp.raw_text))
    key = (sp.page, round(sp.x0, 1), round(sp.y0, 1), round(sp.x1, 1), sp.raw_text)
    if key in _OCR_CACHE:
        ocr = _OCR_CACHE[key]
    else:
        ocr = ocr_span_text(page, sp)
        _OCR_CACHE[key] = ocr
    if not ocr:
        return base
    merged = merge_ocr(base, ocr)
    if abs(len(merged) - len(base)) > max(3, 0.6 * len(base)):
        return base
    return merged


# ---------------------------------------------------------------- row grouping

def group_rows(spans: List[Sp]) -> List[Row]:
    """Group spans into visual rows. Spans arrive in baseline order; a span
    joins a row when baselines match (<=3pt) or vertical extents overlap
    enough (sup/sub fragments). Search walks backwards with an early break
    once rows are well above the span."""
    rows: List[Row] = []
    for sp in sorted(spans, key=lambda s: (s.oy, s.x0)):
        placed = False
        for r in reversed(rows):
            if r.page != sp.page:
                continue
            if r.y1 < sp.y0 - 25:
                break  # rows above this span's reach (rows sorted by creation ~oy)
            if abs(sp.oy - r.baseline) <= 3.0:
                _join(r, sp)
                placed = True
                break
            ov = min(r.y1, sp.y1) - max(r.y0, sp.y0)
            min_h = min(r.y1 - r.y0, sp.y1 - sp.y0)
            if min_h > 0 and ov / min_h >= 0.45:
                _join(r, sp)
                placed = True
                break
        if not placed:
            rows.append(Row(page=sp.page, y0=sp.y0, y1=sp.y1, x0=sp.x0, x1=sp.x1, spans=[sp]))
    rows.sort(key=lambda r: (r.page, r.y0))
    return rows


def _join(r: Row, sp: Sp):
    r.spans.append(sp)
    r.y0, r.y1 = min(r.y0, sp.y0), max(r.y1, sp.y1)
    r.x0, r.x1 = min(r.x0, sp.x0), max(r.x1, sp.x1)
    r.spans.sort(key=lambda s: s.x0)


def _dominant_baseline(spans: List[Sp]):
    """Reference baseline for sup/sub classification.

    Pearson papers mix two runs on one visual line: normal text and a
    Cambria-Math run typeset ~2pt lower (e.g. '𝑚_people = 2000 kg'). The
    widest span is then the *shifted* math run, so 'widest span wins' makes
    true subscripts measure dy≈0 and go unmarked. Use the majority baseline
    of full-size spans instead (mode of oy weighted by run width); fall back
    to the widest span when full-size spans are ambiguous."""
    full = [s for s in spans if s.size > 0]
    if not full:
        return 10.0, 0.0
    dom = max(spans, key=lambda s: (s.x1 - s.x0) * s.size)
    dom_size = dom.size
    big = [s for s in full if s.size / dom_size >= 0.87] or full
    # bucket oy to 0.25pt; weight each bucket by total run width
    buckets = {}
    for s in big:
        b = round(s.oy * 4) / 4
        e = buckets.setdefault(b, [0.0, s.size])
        e[0] += (s.x1 - s.x0) * s.size
        e[1] = max(e[1], s.size)
    best_oy = max(buckets.items(), key=lambda kv: kv[1][0])[0]
    return dom_size, best_oy


def classify_supsub_spans(spans: List[Sp]):
    """Mark spans sup/sub by baseline geometry vs the row's dominant baseline.
    Subscripts hang only ~1-2pt below the base baseline (Pearson typography),
    superscripts sit ~4-6pt above."""
    if not spans:
        return
    dom_size, dom_oy = _dominant_baseline(spans)
    for sp in spans:
        ratio = sp.size / dom_size if dom_size else 1.0
        dy = sp.oy - dom_oy
        if ratio < 0.87:
            if dy < -0.10 * dom_size:
                sp.kind = "sup"
            elif dy > 0.05 * dom_size:
                sp.kind = "sub"


def classify_supsub(row: Row):
    if not row.spans:
        return
    classify_supsub_spans(row.spans)


def _merge_stacked_pairs(spans: List[Sp]) -> List[Sp]:
    """Inline stacked fractions: two short spans at the same x, one above the
    other (e.g. the '1' over '2' of a ½ set full-size without a fraction bar)
    are linearised as 'num/den'."""
    spans = sorted(spans, key=lambda s: (s.x0, s.oy))
    out: List[Sp] = []
    i = 0
    while i < len(spans):
        s = spans[i]
        if i + 1 < len(spans):
            t = spans[i + 1]
            if abs(s.x0 - t.x0) < 3 and s.oy < t.oy - 4 \
                    and s.kind in ("norm", "sup") and t.kind in ("norm", "sub") \
                    and 0 < len(s.text.strip()) <= 3 and 0 < len(t.text.strip()) <= 3 \
                    and s.text.strip() != "." and t.text.strip() != ".":
                merged = Sp(page=s.page, x0=s.x0, y0=min(s.y0, t.y0),
                            x1=max(s.x1, t.x1), y1=max(s.y1, t.y1),
                            text=s.text.strip() + "/" + t.text.strip(),
                            raw_text=s.text.strip() + t.text.strip(),
                            size=s.size, ox=s.ox, oy=(s.oy + t.oy) / 2,
                            font=s.font, flags=s.flags)
                out.append(merged)
                i += 2
                continue
        out.append(s)
        i += 1
    return out


def spans_text(spans: List[Sp], page=None, do_ocr: bool = True,
               table_gap: float = 0.0, dom_size: float = 11.0) -> str:
    """Assemble a span group's text with ^{}/_{} markers."""
    if not spans:
        return ""
    parts: List[str] = []
    prev_x1 = None
    prev_sp: Sp = None
    last_text_idx = None   # index in parts of the last plain text part
    spans = _merge_stacked_pairs(spans)
    for sp in spans:
        t = _span_display_text(page, sp, do_ocr)
        if not t:
            continue
        if prev_x1 is not None:
            gap = sp.x0 - prev_x1
            if gap < -1.0 and prev_sp is not None and last_text_idx is not None \
                    and sp.kind == "norm" and prev_sp.kind == "norm" \
                    and prev_sp.x0 - 0.5 <= sp.x0 and sp.x1 <= prev_sp.x1 + 2.0 \
                    and re.fullmatch(r"[.,·]", t.strip()) \
                    and parts[last_text_idx] and parts[last_text_idx][-1].isdigit():
                # Decimal-point glyph typeset INSIDE the previous digit run
                # (Pearson maths runs: '9 81' + '.' -> '9.81'). Splice it into
                # the previous text at the proportional character slot; a slot
                # holding the placeholder space is replaced. Punctuation-only
                # insertions — digit/symbol glyphs that merely overlap a run
                # (sup fragments, stray table cells) must never be re-ordered.
                txt = parts[last_text_idx]
                cw = (prev_sp.x1 - prev_sp.x0) / max(len(txt), 1)
                idx = int(((sp.x0 + sp.x1) / 2 - prev_sp.x0) / cw)
                idx = min(max(idx, 0), len(txt))
                if 0 < idx < len(txt) and txt[idx] == " ":
                    parts[last_text_idx] = txt[:idx] + t.strip() + txt[idx + 1:]
                else:
                    parts[last_text_idx] = txt[:idx] + t.strip() + txt[idx:]
                prev_x1 = max(prev_x1, sp.x1)
                continue
            if table_gap and gap >= table_gap:
                parts.append(" | ")
            elif gap > 0.30 * dom_size:
                if parts and not parts[-1].endswith(" ") and not t.startswith(" ") \
                        and not parts[-1].endswith("|"):
                    parts.append(" ")
        if sp.kind == "sup":
            parts.append("^{" + t.strip() + "}")
        elif sp.kind == "sub":
            parts.append("_{" + t.strip() + "}")
        else:
            parts.append(t)
        prev_x1 = sp.x1
        prev_sp = sp
        if sp.kind == "norm":
            last_text_idx = len(parts) - 1
    txt = "".join(parts)
    txt = re.sub(r"[ ]{2,}", " ", txt)
    txt = txt.replace(" |  ", " | ").replace("  | ", " | ")
    return txt.strip()


def row_text(row: Row, page=None, do_ocr: bool = True, table_gap: float = 0.0) -> str:
    """Assemble row text with ^{}/_{} markers.

    table_gap: if > 0, x-gaps larger than this many points between adjacent
    spans are joined with ' | ' (table-cell separator)."""
    return spans_text(row.spans, page=page, do_ocr=do_ocr, table_gap=table_gap,
                      dom_size=row.size)


def fraction_rules(page, max_w: float = 160.0) -> List[fitz.Rect]:
    """Short horizontal rules = fraction bars (cell borders are wider)."""
    out = []
    for dr in page.get_drawings():
        r = dr["rect"]
        if 6 <= r.width <= max_w and r.height <= 2.6:
            out.append(fitz.Rect(r))
    return out


def fraction_groups(row: Row, rules: List[fitz.Rect]):
    """Decompose a row around a stacked-fraction rule.
    Returns [(group_name, spans)] where names are pre / num / den / suf,
    or [('all', spans)] when no fraction rule applies."""
    if not row.spans or not rules:
        return [("all", row.spans)]
    cands = [ru for ru in rules
             if row.y0 + 2 < ru.y0 < row.y1 - 2
             and ru.x0 > row.x0 - 8 and ru.x1 < row.x1 + 8]
    if not cands:
        return [("all", row.spans)]
    rule = cands[0]
    num = [s for s in row.spans
           if s.y1 <= rule.y0 + 1.5 and s.x1 > rule.x0 - 2 and s.x0 < rule.x1 + 2]
    den = [s for s in row.spans
           if s.y0 >= rule.y0 - 1.5 and s.x1 > rule.x0 - 2 and s.x0 < rule.x1 + 2]
    if not num or not den:
        return [("all", row.spans)]
    rest = [s for s in row.spans if s not in num and s not in den]
    pre = [s for s in rest if s.x1 <= rule.x0 + 2]
    suf = [s for s in rest if s.x0 >= rule.x1 - 2]
    groups = [(g, sp) for g, sp in (("pre", pre), ("num", num), ("den", den),
                                    ("suf", suf)) if sp]
    return groups


def row_text_with_fractions(row: Row, page, rules: List[fitz.Rect],
                            table_gap: float = 0.0) -> str:
    """Row text with stacked-fraction support: a short rule inside the row
    separates numerator (above) from denominator (below); spans left of the
    rule are the prefix, right of it the suffix."""
    groups = fraction_groups(row, rules)
    if len(groups) == 1 and groups[0][0] == "all":
        return row_text(row, page=page, table_gap=table_gap)
    for s in row.spans:
        s.kind = "norm"
    dom = row.size
    texts = {}
    for name, spans in groups:
        classify_supsub_spans(spans)
        texts[name] = spans_text(spans, page=page, table_gap=table_gap, dom_size=dom)
    frac = (texts.get("num", "") + " / " + texts.get("den", "")).strip()
    out = " ".join(x for x in [texts.get("pre", ""), frac, texts.get("suf", "")] if x)
    return re.sub(r"[ ]{2,}", " ", out).strip()


def _span_display_text(page, sp: Sp, do_ocr: bool) -> str:
    t = sp.text
    if do_ocr and "CambriaMath" in sp.font and page is not None:
        rt = drop_zero_width(sp.raw_text)
        doubled = any(rt[i] == rt[i + 1] and (rt[i].isalnum() or MATH_ALNUM.match(rt[i]))
                      for i in range(len(rt) - 1))
        if sp.corrupted or (doubled and len(rt) > 1):
            t = recover_corrupted_span(page, sp)
    return t


def build_rows(page, pno: int, do_ocr: bool = True, table_gap: float = 0.0,
               x_range=None, y_range=None) -> List[Row]:
    """Rows for one page, optionally restricted to a content box (x_range,
    y_range = (min, max) in page coordinates) to exclude margin furniture."""
    spans = page_spans(page, pno)
    if x_range:
        spans = [s for s in spans if x_range[0] <= s.x0 <= x_range[1] and s.x1 <= x_range[1] + 40]
    if y_range:
        spans = [s for s in spans if y_range[0] <= (s.y0 + s.y1) / 2 <= y_range[1]]
    rows = group_rows(spans)
    for r in rows:
        classify_supsub(r)
        r.text = row_text(r, page=page if do_ocr else None, table_gap=table_gap)
    rows = [r for r in rows if not WATERMARK_RE.match(r.text.replace(" ", ""))]
    return rows


# post-tidy applied by consumers
def tidy_markers(txt: str, ocr_recovery: bool = False) -> str:
    """Normalise marker artefacts: stacked-fraction digits render as an
    adjacent sup+sub pair; a sup immediately followed by a sub is never real
    typography, so it is linearised as num/den.

    ocr_recovery=True additionally re-marks linearised exponents ('v2',
    's-2', 'm2') - needed only for OCR-recovered example lines, where span
    classification is impossible. On real prose the same regex corrupts
    names (ICESat-2 -> ICESat^{-2}), so it stays off by default: question
    text is never altered (repo rule D4)."""
    txt = re.sub(r"\^\{1\}\s*_\{2\}", "\u00bd", txt)
    txt = re.sub(r"\^\{1/2\}", "\u00bd", txt)
    if ocr_recovery:
        txt = re.sub(r"(?<![A-Za-z])([svtupkxE])(-\d|\d)(?![a-zA-Z0-9])",
                     r"\1^{\2}", txt)
    txt = re.sub(r"\^\{([^}]{1,14})\}\s*_\{([^}]{1,14})\}", r"\1/\2", txt)
    txt = re.sub(r"\s+\}", "}", txt)
    txt = re.sub(r"\{\s+", "{", txt)
    return txt


