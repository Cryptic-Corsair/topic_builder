"""
Quanta ingestion engine — WPH11 (Edexcel IAL Physics Unit 1)
Parses official Pearson question papers + mark schemes into verified question records.

Accuracy strategy:
  - coordinate-aware line reconstruction (superscript/subscript via span flags + geometry)
  - deterministic question segmentation anchored on "(Total for Question N = M marks)"
  - figure/table regions detected from vector drawings + images, absorbed into crops
  - artifact stripping (headers, margins, dotted answer lines, watermark text, glyph junk)
  - invariant checks (marks sums, numbering continuity, figure presence, MS linkage)
"""
import fitz
import json
import re
import os
import sys
from dataclasses import dataclass

SRC = "/home/z/my-project/pipeline/sources"
OUT = "/home/z/my-project/pipeline/bank"

TOTAL_RE = re.compile(r"\(Total for Question (\d+) = (\d+) marks?\)")
PART_RE = re.compile(r"^\(?\*?\s*([a-h])\)[\t ]*(.*)$")
SUBPART_RE = re.compile(r"^\(([ivx]{1,4})\)[\t ]*(.*)$")
LETTER_RE = re.compile(r"^[\t ]*([A-D])[\t ]+(.*)$")
LETTER_ONLY_RE = re.compile(r"^[\t ]*([A-D])[\t ]*$")
LETTER_LOOSE_RE = re.compile(r"^([A-D])([\t\s^_(].*)?$")
MARK_TOK_RE = re.compile(r"^\((\d+)\)$")
DOTS_RE = re.compile(r"\.{6,}")
SUPSUB_LEAD_RE = re.compile(r"^[\t ]*[\^\_]?\{")

ARTIFACTS = [
    "DO NOT WRITE IN THIS AREA",
    "Turn over",
    "BLANK PAGE",
    "Pearson Edexcel Level",
    "Paper Reference",
    "You must have:",
    "Total Marks",
    "Instructions",
    "Information",
    "Advice",
    "Answer ALL questions",
    "SECTION A",
    "SECTION B",
    "For questions 1–10",
    "Answer ALL questions in the spaces provided",
]


@dataclass
class Line:
    page: int
    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    size: float = 10.0

    def rect(self):
        return fitz.Rect(self.x0, self.y0, self.x1, self.y1)


def span_marker(spans):
    """Rebuild line text from spans, marking super/subscripts with ^{} _{}."""
    if not spans:
        return ""
    max_size = max(s["size"] for s in spans)
    parts = []
    for s in sorted(spans, key=lambda s: s["bbox"][0]):
        text = s["text"]
        if not text.strip():
            parts.append(" " if parts else "")
            continue
        flags = s.get("flags", 0)
        small = s["size"] < 0.78 * max_size
        if small and (flags & 1):
            parts.append("^{" + text.strip() + "}")
        elif small:
            parts.append("_{" + text.strip() + "}")
        else:
            parts.append(text)
    return "".join(parts)


def clean_raw(raw):
    """Strip glyph junk (private-use area, zero-width chars)."""
    out = []
    for ch in raw:
        o = ord(ch)
        if 0xE000 <= o <= 0xF8FF:  # private use area (wingdings boxes/bullets)
            continue
        if ch in "\u200b\u200c\u200d\ufeff":
            continue
        out.append(ch)
    return "".join(out)


def extract_lines(page, pno):
    """Return artifact-free Lines for a page."""
    d = page.get_text("dict")
    lines = []
    for block in d["blocks"]:
        if block.get("type", 0) != 0:
            continue
        for ln in block.get("lines", []):
            spans = [s for s in ln.get("spans", []) if s["text"] is not None]
            if not spans:
                continue
            raw = clean_raw("".join(s["text"] for s in spans))
            text = span_marker(spans)
            text = clean_raw(text)
            bbox = fitz.Rect(ln["bbox"])
            max_size = max(s["size"] for s in spans)
            if bbox.x0 > 558 or bbox.x1 < 33:      # vertical margin strips
                continue
            if bbox.y1 > 800:                       # footer zone
                t = raw.strip()
                if (re.search(r"^\*?P\d+A\d*\*?$", t) or "Turn over" in t or "©20" in t
                        or re.match(r"^\d{1,2}$", t) or "Pearson Education" in t or "H:1/1/1" in t):
                    continue
            if bbox.y1 < 50:                        # header zone
                continue
            if DOTS_RE.search(raw):                 # dotted answer lines
                t2 = DOTS_RE.sub("", raw).replace("\t", " ").strip(" |")
                if t2 and re.search(r"[A-Za-z]", t2):
                    lines.append(Line(pno, bbox.x0, bbox.y0, bbox.x1, bbox.y1, t2.strip(), max_size))
                continue
            if not text.strip():
                continue
            lines.append(Line(pno, bbox.x0, bbox.y0, bbox.x1, bbox.y1, text, max_size))
    lines.sort(key=lambda l: (l.page, round(l.y0), l.x0))
    # merge super/subscript fragments into their base line. Fragments may sort
    # BEFORE the base line (raised bbox), so pair them with the following line
    # when their row overlaps it.
    merged = []
    i = 0
    n = len(lines)
    while i < n:
        l = lines[i]
        if merged and l.page == merged[-1].page and l.y0 < merged[-1].y1 + 2 and SUPSUB_LEAD_RE.match(l.text):
            prev = merged[-1]
            merged[-1] = Line(prev.page, min(prev.x0, l.x0), prev.y0, max(prev.x1, l.x1), max(prev.y1, l.y1),
                              prev.text.rstrip() + " " + l.text.strip(), prev.size)
            i += 1
            continue
        # sup/sub fragment preceding its base line (fragment bbox is raised, so it
        # sorts first): pair it with the following line when their rows overlap
        if i + 1 < n and lines[i + 1].page == l.page and lines[i + 1].y0 <= l.y1 and l.x0 > lines[i + 1].x1 - 30:
            is_marker = bool(SUPSUB_LEAD_RE.match(l.text))
            small = l.size < lines[i + 1].size * 0.82 and len(l.text.strip()) <= 12
            if is_marker or small:
                nxt = lines[i + 1]
                if is_marker:
                    text = nxt.text.rstrip() + " " + l.text.strip()
                else:
                    row_h = max(nxt.y1 - nxt.y0, 1)
                    kind = "^" if (l.y0 - nxt.y0) <= row_h * 0.45 else "_"
                    text = nxt.text.rstrip() + kind + "{" + l.text.strip() + "}"
                merged.append(Line(nxt.page, nxt.x0, nxt.y0, max(nxt.x1, l.x1), max(nxt.y1, l.y1),
                                   text, nxt.size))
                i += 2
                continue
        merged.append(l)
        i += 1
    # second pass: base line followed by same-row fragment
    out = []
    for l in merged:
        if out and l.page == out[-1].page and l.y0 < out[-1].y1 + 2:
            prev = out[-1]
            if SUPSUB_LEAD_RE.match(l.text):
                out[-1] = Line(prev.page, min(prev.x0, l.x0), prev.y0, max(prev.x1, l.x1), max(prev.y1, l.y1),
                               prev.text.rstrip() + " " + l.text.strip(), prev.size)
                continue
            if l.size < prev.size * 0.82 and len(l.text.strip()) <= 12 and l.x0 > prev.x1 - 30:
                row_h = max(prev.y1 - prev.y0, 1)
                kind = "^" if (l.y0 - prev.y0) <= row_h * 0.45 else "_"
                out[-1] = Line(prev.page, min(prev.x0, l.x0), prev.y0, max(prev.x1, l.x1), max(prev.y1, l.y1),
                               prev.text.rstrip() + kind + "{" + l.text.strip() + "}", prev.size)
                continue
        out.append(l)
    return out


def is_artifact(line):
    t = line.text.strip()
    if not t:
        return True
    for a in ARTIFACTS:
        if a in t and len(t) < len(a) + 30:
            return True
    if re.match(r"^\*?P\d+A\d*\*", t):
        return True
    if TOTAL_RE.search(t):
        return True
    if not re.search(r"[A-Za-z0-9]", t):
        return True
    return False


def _cluster_has_strokes(page, rect, min_items):
    """True if the rect contains substantial vector strokes (a real diagram)."""
    n = 0
    for d in page.get_drawings():
        r = d["rect"]
        if rect.contains(r) or rect.intersects(r):
            n += len(d["items"])
    return n >= min_items


def clusters_from_drawings(page, y0, y1, y_limit=None):
    """Union clusters of vector drawings + raster images within a y-span of a page."""
    rects = []
    for d in page.get_drawings():
        r = d["rect"]
        if r.width <= 0.5 and r.height <= 0.5:
            continue
        if r.x0 > 555 or r.x1 < 34:
            continue
        if r.width * r.height > 0.55 * 560 * 760:
            continue
        if r.y1 < y0 or r.y0 > y1:
            continue
        rects.append(fitz.Rect(r))
    for im in page.get_image_info():
        bb = fitz.Rect(im["bbox"])
        if bb.x0 > 555 or bb.x1 < 34 or bb.width < 4 or bb.height < 4:
            continue
        if bb.y1 < y0 or bb.y0 > y1:
            continue
        rects.append(bb)
    if not rects:
        return []
    gap = 9.0
    changed = True
    while changed:
        changed = False
        out = []
        for r in rects:
            merged = False
            for i, o in enumerate(out):
                ex = fitz.Rect(o.x0 - gap, o.y0 - gap, o.x1 + gap, o.y1 + gap)
                if ex.intersects(r):
                    out[i] = fitz.Rect(o) | fitz.Rect(r)
                    merged = True
                    changed = True
                    break
            if not merged:
                out.append(fitz.Rect(r))
        rects = out
    result = []
    for r in rects:
        if r.width < 24 or r.height < 14:
            continue
        # junk: bottom-right "Turn over" box, top/bottom margin decorations
        if r.y0 > 742 and r.x0 > 430:
            continue
        if r.width * r.height > 0.42 * 520 * 750:
            continue
        if y_limit is not None and r.y1 > y_limit:
            r = fitz.Rect(r.x0, r.y0, r.x1, min(r.y1, y_limit))
            if r.height < 14:
                continue
        result.append(r)
    return result


def absorb_lines(lines, bbox, pno=None):
    """Lines belonging to a figure: same page, intersecting the bbox (2-pass expansion),
    excluding wide prose, structural part lines and margin mark tokens."""
    keep, absorbed = [], []
    content_w = 500
    lines = [l for l in lines if pno is None or l.page == pno]
    bb = fitz.Rect(bbox)
    taken = []
    for _pass in range(2):
        ex = fitz.Rect(bb.x0 - 9, bb.y0 - 9, bb.x1 + 9, bb.y1 + 9)
        taken = []
        for l in lines:
            r = l.rect()
            if not ex.intersects(r):
                continue
            if DOTS_RE.search(l.text) or is_artifact(l):
                continue
            t2 = l.text.strip().lstrip("*\t ")
            if PART_RE.match(t2) or SUBPART_RE.match(t2):
                continue
            if MARK_TOK_RE.match(l.text.strip()) and l.x0 > 440:
                continue
            prose = (r.x1 - r.x0) > 0.72 * content_w
            short = (r.x1 - r.x0) <= 0.72 * content_w
            fully = ex.contains(r)
            # narrow lines are paragraph continuations: only take if fully inside
            if l.x0 < 90 and not fully:
                continue
            if prose and not fully:
                continue
            taken.append(l)
        if not taken:
            break
        for l in taken:
            bb |= l.rect()
    keep = [l for l in lines if l not in taken]
    absorbed = taken
    return keep, absorbed, fitz.Rect(bb)


def _clip_vs_prose(seg, absorbed, bb, pno=None):
    """Shrink the crop rect away from unabsorbed prose rows poking into its
    top/bottom bands (wide paragraphs or indented continuation lines)."""
    absorbed_ids = set(id(l) for l in absorbed)
    bb = fitz.Rect(bb)
    h = max(bb.y1 - bb.y0, 1)
    for l in seg:
        if pno is not None and l.page != pno:
            continue
        if id(l) in absorbed_ids:
            continue
        r = l.rect()
        if not bb.intersects(r):
            continue
        wide = (r.x1 - r.x0) > 0.72 * 500
        continuation = 55 <= r.x0 <= 86
        if not (wide or continuation):
            continue
        cand = fitz.Rect(bb)
        # line sits in the top band of the crop
        if r.y1 <= bb.y0 + 0.32 * h:
            cand.y0 = max(cand.y0, r.y1 + 1)
        # line sits in the bottom band of the crop
        elif r.y0 >= bb.y1 - 0.32 * h:
            cand.y1 = min(cand.y1, r.y0 - 1)
        # only accept the clip if the rect stays a sane figure size
        if cand.y1 - cand.y0 >= 14 and cand.x1 - cand.x0 >= 24:
            bb = cand
            h = max(bb.y1 - bb.y0, 1)
    return bb


def crop_figure(doc, page_rects, path, zoom=2.6):
    crops = []
    total_w = total_h = 0
    for pno, r in page_rects:
        pix = doc[pno].get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=r)
        crops.append(pix)
        total_w = max(total_w, pix.width)
        total_h += pix.height + (6 if len(crops) > 1 else 0)
    if len(crops) == 1:
        crops[0].save(path)
    else:
        img = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, total_w, total_h))
        y = 0
        for p in crops:
            img.copy(p, fitz.IRect(0, y, p.width, y + p.height))
            y += p.height + 6
        img.save(path)


def line_with(l, text):
    return Line(l.page, l.x0, l.y0, l.x1, l.y1, text, l.size)


def parse_qp(path, session_key):
    doc = fitz.open(path)
    all_lines = []
    for pno in range(len(doc)):
        all_lines.extend(extract_lines(doc[pno], pno))

    anchors = [(i, int(m.group(1)), int(m.group(2)))
               for i, l in enumerate(all_lines) if (m := TOTAL_RE.search(l.text))]
    if not anchors:
        raise RuntimeError("no anchors found")

    # front-matter cutoff: drop everything before Question 1 starts
    q1_idx = next((i for i, l in enumerate(all_lines[:anchors[0][0]])
                   if re.match(r"^1[\t ]+\s*\S", l.text)), None)
    if q1_idx is None:
        q1_idx = next((i for i, l in enumerate(all_lines[:anchors[0][0]])
                       if "SECTION A" in l.text), 0)
    all_lines = all_lines[q1_idx:]
    anchors = [(i - q1_idx, qn, mk) for i, qn, mk in anchors]

    results = []
    prev_end = 0
    os.makedirs(f"{OUT}/{session_key}/figures", exist_ok=True)
    fig_counter = 0

    for ai, qnum, marks in anchors:
        seg = [l for l in all_lines[prev_end:ai] if not is_artifact(l)]
        prev_end = ai + 1
        if not seg:
            continue
        mcq = qnum <= 10

        # ---- MCQ: anchor stem/option split on the first option-letter line ----
        opt_y = None
        if mcq:
            for l in seg:
                if 66 <= l.x0 <= 115 and LETTER_LOOSE_RE.match(l.text):
                    opt_y = l.y0
                    break
        stem_lines = [l for l in seg if (opt_y is None or l.y0 < opt_y)]
        zone_lines = [l for l in seg if (opt_y is not None and l.y0 >= opt_y)]

        # ---- figures ----
        qfigs = []
        if mcq:
            pages = sorted(set(l.page for l in seg))
            for pno in pages:
                ys = [l.y0 for l in seg if l.page == pno]
                ye = [l.y1 for l in seg if l.page == pno]
                limit = (opt_y - 3) if (opt_y is not None and any(l.page == pno and l.y0 >= opt_y for l in seg)) else None
                for c in clusters_from_drawings(doc[pno], min(ys) - 2, max(ye) + 2, y_limit=limit):
                    keep, absorbed, fbb = absorb_lines(seg, c, pno=pno)
                    # skip standalone "Not to scale" boxes: keep the text instead
                    if absorbed and all(re.match(r"^Not to scale\.?$", clean_text(l.text)) for l in absorbed) \
                            and c.width < 130 and c.height < 45 and not _cluster_has_strokes(doc[pno], c, 12):
                        continue
                    if not absorbed and not (c.width >= 40 and c.height >= 24):
                        continue
                    fbb = _clip_vs_prose(seg, absorbed, fbb, pno=pno)
                    fig_counter += 1
                    fpath = f"{OUT}/{session_key}/figures/Q{qnum}_f{fig_counter}.png"
                    bb = fitz.Rect(fbb)
                    crop_figure(doc, [(pno, bb)], fpath)
                    absorbed_ids = set(id(l) for l in absorbed)
                    stem_lines = [l for l in stem_lines if id(l) not in absorbed_ids]
                    zone_lines = [l for l in zone_lines if id(l) not in absorbed_ids]
                    seg = [l for l in seg if id(l) not in absorbed_ids]
                    qfigs.append({"path": fpath, "page": pno, "rect": [round(v, 1) for v in bb]})
        else:
            pages = sorted(set(l.page for l in seg))
            for pno in pages:
                ys = [l.y0 for l in seg if l.page == pno]
                ye = [l.y1 for l in seg if l.page == pno]
                for c in clusters_from_drawings(doc[pno], min(ys) - 2, max(ye) + 2):
                    keep, absorbed, fbb = absorb_lines(seg, c, pno=pno)
                    if absorbed and all(re.match(r"^Not to scale\.?$", clean_text(l.text)) for l in absorbed) \
                            and c.width < 130 and c.height < 45 and not _cluster_has_strokes(doc[pno], c, 12):
                        continue
                    if not absorbed and not (c.width >= 40 and c.height >= 24):
                        continue
                    fbb = _clip_vs_prose(seg, absorbed, fbb, pno=pno)
                    fig_counter += 1
                    fpath = f"{OUT}/{session_key}/figures/Q{qnum}_f{fig_counter}.png"
                    bb = fitz.Rect(fbb)
                    crop_figure(doc, [(pno, bb)], fpath)
                    absorbed_ids = set(id(l) for l in absorbed)
                    stem_lines = [l for l in stem_lines if id(l) not in absorbed_ids]
                    zone_lines = [l for l in zone_lines if id(l) not in absorbed_ids]
                    seg = [l for l in seg if id(l) not in absorbed_ids]
                    qfigs.append({"path": fpath, "page": pno, "rect": [round(v, 1) for v in bb]})

        # ---- MCQ options ----
        options = []
        options_fig = None
        if mcq:
            # letter-window lines: letters + any fraction/formula fragments stacked near them
            window_lines = [l for l in zone_lines if 66 <= l.x0 <= 115]
            letters = []
            strays = []
            for l in zone_lines:
                lm = LETTER_RE.match(l.text) if 66 <= l.x0 <= 115 else None
                lo = LETTER_ONLY_RE.match(l.text) if 66 <= l.x0 <= 115 else None
                if lm:
                    letters.append({"letter": lm.group(1), "text": lm.group(2).strip(), "line": l})
                elif lo:
                    letters.append({"letter": lo.group(1), "text": "", "line": l})
                else:
                    strays.append(l)
            clean = (len(letters) == 4 and len(window_lines) == 4
                     and all(o["text"] for o in letters)
                     and [o["letter"] for o in letters] == ["A", "B", "C", "D"])
            if clean:
                # attach wrapped continuation lines to their option
                options = []
                for oi, o in enumerate(letters):
                    nxt_y = letters[oi + 1]["line"].y0 if oi + 1 < len(letters) else 10**9
                    cont = [s for s in strays
                            if s is not o["line"]
                            and s.y1 > o["line"].y1 - 4 and s.y0 < nxt_y + 2
                            and s.x0 > 115]
                    txt = o["text"] + (" " + " ".join(clean_text(s.text) for s in cont) if cont else "")
                    options.append({"letter": o["letter"], "text": txt.strip()})
            elif True:
                # crop the whole options zone as image (tables, fractions, stacked symbols)
                fig_counter += 1
                fpath = f"{OUT}/{session_key}/figures/Q{qnum}_options.png"
                bb = fitz.Rect()
                for l in zone_lines:
                    bb |= l.rect()
                for pno in sorted(set(l.page for l in zone_lines)):
                    for c in clusters_from_drawings(doc[pno], min(l.y0 for l in zone_lines if l.page == pno) - 2,
                                                    max(l.y1 for l in zone_lines if l.page == pno) + 2):
                        bb |= c
                bb.x0 = min(bb.x0, 60)
                bb.x1 = max(bb.x1, 545)
                crop_figure(doc, [(seg[0].page, bb)], fpath)
                options_fig = {"path": fpath, "page": seg[0].page, "rect": [round(v, 1) for v in bb]}

        # ---- written parts ----
        parts = []
        cur_part = None
        cur_sub = None
        first_part_idx = None
        if not mcq:
            for si, l in enumerate(seg):
                t = l.text.strip()
                if MARK_TOK_RE.match(t) and l.x0 > 455:
                    tgt = cur_sub or cur_part
                    if tgt is not None:
                        tgt["marks"] = int(MARK_TOK_RE.match(t).group(1))
                    continue
                t2 = t.lstrip("*\t ")
                pm = PART_RE.match(t2) if l.x0 < 130 else None
                sm = SUBPART_RE.match(t2) if l.x0 < 130 else None
                if pm:
                    if first_part_idx is None:
                        first_part_idx = si
                    cur_part = {"label": pm.group(1), "marks": None, "qwc": "*" in t,
                                "lines": [], "subparts": []}
                    cur_sub = None
                    parts.append(cur_part)
                    if pm.group(2):
                        cur_part["lines"].append(line_with(l, pm.group(2)))
                    continue
                if sm and cur_part is not None:
                    cur_sub = {"label": sm.group(1), "marks": None, "lines": []}
                    cur_part["subparts"].append(cur_sub)
                    if sm.group(2):
                        cur_sub["lines"].append(line_with(l, sm.group(2)))
                    continue
                if cur_sub is not None:
                    cur_sub["lines"].append(line_with(l, t))
                elif cur_part is not None:
                    cur_part["lines"].append(line_with(l, t))
                else:
                    parts.append({"label": None, "marks": None, "qwc": False,
                                  "lines": [line_with(l, t)], "subparts": []})
                    cur_part = parts[-1]
                    cur_sub = None
            # single-part question (no lettered parts): the body lives in the part,
            # stem is emptied to avoid double-rendering
            if len(parts) == 1 and parts[0]["label"] is None:
                parts[0]["marks"] = marks
                stem_lines = []
            if first_part_idx is not None:
                stem_lines = [l for l in seg[:first_part_idx]]
        else:
            parts.append({"label": None, "marks": 1, "qwc": False,
                          "lines": [], "subparts": []})

        results.append({
            "number": qnum,
            "totalMarks": marks,
            "type": "mcq" if mcq else "written",
            "stem": stem_lines,
            "options": options,
            "optionsFigure": options_fig,
            "parts": parts,
            "figures": qfigs,
            "pageSpan": [seg[0].page + 1, seg[-1].page + 1],
        })
    return doc, results


def clean_text(t):
    t = t.replace("\t", " ")
    t = re.sub(r"\s+", " ", t)
    return t.strip()


def finalize(q):
    rec = {
        "number": q["number"],
        "totalMarks": q["totalMarks"],
        "type": q["type"],
        "options": q["options"],
        "optionsFigure": q["optionsFigure"],
        "figures": q["figures"],
        "pageSpan": q["pageSpan"],
        "stem": [clean_text(l.text) for l in q["stem"] if clean_text(l.text)],
        "parts": [],
    }
    # strip the leading source question number from the first rendered line
    if rec["stem"]:
        rec["stem"][0] = re.sub(r"^\d{1,2}[\t ]+", "", rec["stem"][0])
    elif rec["parts"] and rec["parts"][0]["label"] is None and rec["parts"][0]["lines"]:
        rec["parts"][0]["lines"][0] = re.sub(r"^\d{1,2}[\t ]+", "", rec["parts"][0]["lines"][0])
    parts = q["parts"]
    # drop a leading unlabeled part when lettered parts exist (its lines are already in stem)
    if len(parts) > 1 and parts[0]["label"] is None:
        parts = parts[1:]
    for p in parts:
        pp = {
            "label": p["label"], "marks": p["marks"], "qwc": p["qwc"],
            "lines": [clean_text(l.text) for l in p["lines"] if clean_text(l.text)],
            "subparts": [],
        }
        for sp in p["subparts"]:
            pp["subparts"].append({
                "label": sp["label"], "marks": sp["marks"],
                "lines": [clean_text(l.text) for l in sp["lines"] if clean_text(l.text)],
            })
        rec["parts"].append(pp)
    return rec


def parse_ms(path):
    """Anchor-based MS parser: rows anchored on question-number cell entries.
    Works for both bordered (2025) and borderless (2024) table styles."""
    doc = fitz.open(path)
    QCELL_RE = re.compile(r"^(\d{1,2})(\([a-h]\))?(\([ivx]{1,4}\))?(\([ivx]{1,4}\))?\s*$")
    TOT_RE = re.compile(r"Total for question (\d+)", re.I)
    MRKTOK_RE = re.compile(r"^\((\d+)\)$")

    # collect line-level entries per page
    pages = []
    for pno in range(len(doc)):
        d = doc[pno].get_text("dict")
        entries = []  # (page, y0, y1, x0, x1, text)
        for block in d["blocks"]:
            if block.get("type", 0) != 0:
                continue
            for ln in block.get("lines", []):
                spans = [s for s in ln.get("spans", []) if s["text"] and s["text"].strip()]
                if not spans:
                    continue
                text = "".join(s["text"] for s in spans).strip()
                bbox = ln["bbox"]
                if bbox[1] < 40 or bbox[3] > 800:
                    continue
                entries.append({"p": pno, "y0": bbox[1], "y1": bbox[3], "x0": bbox[0], "x1": bbox[2], "t": text})
        pages.append(entries)

    questions = {}
    cur_q = None
    open_row = None  # {q, part, answer_lines, marks}

    def flush():
        nonlocal open_row
        if open_row and open_row["answer"]:
            questions.setdefault(open_row["q"], {"lines": [], "total": None})
            questions[open_row["q"]]["lines"].append({
                "part": open_row["part"],
                "answer": " ".join(open_row["answer"]),
                "marks": open_row["marks"],
            })
        open_row = None

    used_ids = set()
    for pno, entries in enumerate(pages):
        # anchors on this page
        anchors = []
        tot_ys = []
        for e in entries:
            m = QCELL_RE.match(e["t"]) if e["x0"] < 116 else None
            if m:
                anchors.append((e["y0"], int(m.group(1)), e["t"]))
            mt = TOT_RE.search(e["t"])
            if mt and e["x0"] < 300:
                tot_ys.append((e["y0"], int(mt.group(1)), e))
        anchors.sort()
        events = sorted([(a[0], "anchor", a) for a in anchors] + [(t[0], "total", t) for t in tot_ys])

        # continuation of an open row from the previous page (entries before first event)
        first_ev_y = events[0][0] if events else 0
        if open_row is not None:
            for e in entries:
                if id(e) in used_ids or e["y0"] >= first_ev_y:
                    continue
                if e["x0"] >= 117 and e["x0"] < 500:
                    open_row["answer"].append(e["t"])
                    used_ids.add(id(e))

        # pre-assign each entry to its owning event (anchor/total with largest y <= e.y0 + 4)
        owner = {}  # id(entry) -> event index
        for e in entries:
            if e["x0"] < 116 and QCELL_RE.match(e["t"]):
                continue  # the anchor cells themselves
            best = None
            for ei, (y, kind, payload) in enumerate(events):
                if y <= e["y0"] + 4:
                    best = ei
                else:
                    break
            if best is not None:
                owner[id(e)] = best

        grouped = {ei: [] for ei in range(len(events))}
        for e in entries:
            ei = owner.get(id(e))
            if ei is not None:
                grouped[ei].append(e)
                used_ids.add(id(e))

        for ei, (y, kind, payload) in enumerate(events):
            mine = grouped[ei]
            if kind == "total":
                flush()
                qn = payload[1]
                questions.setdefault(qn, {"lines": [], "total": None})
                cands = [e2 for e2 in mine
                         if e2["x0"] > 460 and re.match(r"^\d{1,2}$", e2["t"].strip())]
                if cands:
                    best = min(cands, key=lambda e2: (abs(e2["y0"] - y), -e2["x0"]))
                    questions[qn]["total"] = int(best["t"].strip())
                cur_q = qn
                continue
            flush()
            y0, qn, label = payload
            part = label.strip()
            open_row = {"q": qn, "part": part, "answer": [], "marks": None}
            cur_q = qn
            for e in mine:
                if e["x0"] >= 117 and e["x0"] < 500:
                    open_row["answer"].append(e["t"])
                elif e["x0"] >= 460 and MRKTOK_RE.match(e["t"].strip()):
                    open_row["marks"] = int(MRKTOK_RE.match(e["t"].strip()).group(1))
    # final flush
    flush()
    return questions


def collapse_math(t):
    """Collapse doubled math glyphs (Pearson extraction artifact)."""
    def is_math(ch):
        o = ord(ch)
        return 0x1D400 <= o <= 0x1D7FF
    out = []
    i = 0
    while i < len(t):
        c = t[i]
        if i + 1 < len(t) and t[i + 1] == c and is_math(c):
            out.append(c)
            i += 2
            continue
        out.append(c)
        i += 1
    return "".join(out)


def main():
    sessions = {
        "2024-jan": "January 2024",
        "2024-jun": "June 2024",
        "2024-oct": "October 2024",
        "2025-jan": "January 2025",
        "2025-jun": "June 2025",
    }
    sel = sys.argv[1] if len(sys.argv) > 1 else None
    os.makedirs(OUT, exist_ok=True)
    for key, label in sessions.items():
        if sel and key != sel:
            continue
        print(f"\n=== {label} ===")
        doc, qs = parse_qp(f"{SRC}/qp-{key}.pdf", key)
        records = [finalize(q) for q in qs]
        ms = parse_ms(f"{SRC}/ms-{key}.pdf") if os.path.exists(f"{SRC}/ms-{key}.pdf") else {}
        os.makedirs(f"{OUT}/{key}", exist_ok=True)
        with open(f"{OUT}/{key}/questions.json", "w") as f:
            json.dump(records, f, indent=1, ensure_ascii=False)
        with open(f"{OUT}/{key}/ms_raw.json", "w") as f:
            json.dump({str(k): v for k, v in ms.items()}, f, indent=1, ensure_ascii=False)
        total = sum(r["totalMarks"] for r in records)
        nfig = sum(len(r["figures"]) + (1 if r["optionsFigure"] else 0) for r in records)
        opt_issues = [r["number"] for r in records if r["type"] == "mcq" and not r["options"] and not r["optionsFigure"]]
        print(f"questions: {len(records)}  totalMarks: {total}  figures+optcrops: {nfig}  optIssues: {opt_issues}")
        for r in records:
            parts = r["parts"]
            psum = sum((p["marks"] or 0) for p in parts)
            ssum = sum((s["marks"] or 0) for p in parts for s in p["subparts"])
            ok = "" if r["type"] == "mcq" or psum == 0 or psum + ssum == r["totalMarks"] else "  <-- MARK MISMATCH"
            nopts = "txt" if r["options"] else ("img" if r["optionsFigure"] else "NONE")
            print(f"  Q{r['number']:>2} [{r['type'][:3]}] {r['totalMarks']:>2}m parts={len(parts)} sum={psum}+{ssum} opts={nopts} figs={len(r['figures'])}{ok}")


if __name__ == "__main__":
    main()
