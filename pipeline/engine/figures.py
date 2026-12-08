"""
Quanta engine v2 — figure detection, absorption and cropping.

Improvements over v1:
  * clusters are ordered by reading position (page, y) — no more reversed figures
  * figures are ANCHORED into the content flow (owner stem/part + before/after)
  * "Not to scale" captions are absorbed into the figure they belong to
  * MCQ option-table crops include the column-header band above the letters
  * crop containment is validated (no clipped drawings / raster images)

v2.1 (photo & credit correctness):
  * clusters that contain a raster PHOTO are never discarded — photos are
    always real content (the 2024-oct Q14 strope photo, a 32pt-wide strip,
    was previously dropped by the "no absorbed text and width < 40" rule)
  * "(Source: © …)" photo-credit rows are never absorbed into crop pixels;
    they are attached to the figure entry as data (renderer prints them as
    text under the photo, like the real booklet)
"""
import re
from dataclasses import dataclass
from typing import List, Tuple

import fitz

from .pngopt import optimize
from .spans import Row

NOT_TO_SCALE_RE = re.compile(r"^(not to scale|n\.?b\.? not to scale)\.?$',?", re.I)
CREDIT_RE = re.compile(r"^\(?source\b|^adapted from\b", re.I)


@dataclass
class Fig:
    page: int
    rect: Tuple[float, float, float, float]
    path: str = ""
    owner: str = "stem"      # stem | part:<label> | sub:<label>
    position: str = "after"  # before | after


@dataclass
class Cluster:
    """A union cluster of vector drawings / raster images.

    items: how many source drawings merged into it. Thin line-diagram
    elements (force arrows = shaft + head, planks/beams drawn as single
    thick bars) survive the min-size filter THROUGH this count: a lone
    table rule or tick mark is 1 item, an arrow is >= 2."""
    rect: fitz.Rect
    items: int = 1

    # convenience passthrough so callers can treat it like a Rect
    @property
    def x0(self): return self.rect.x0
    @property
    def y0(self): return self.rect.y0
    @property
    def x1(self): return self.rect.x1
    @property
    def y1(self): return self.rect.y1
    @property
    def width(self): return self.rect.width
    @property
    def height(self): return self.rect.height
    def intersects(self, other): return self.rect.intersects(other)
    def contains(self, other): return self.rect.contains(other)


def _overlaps(a: fitz.Rect, b: fitz.Rect) -> bool:
    """Inclusive overlap: unlike Rect.intersects this treats zero-area rects
    (pure horizontal/vertical strokes from get_drawings) as participating,
    so axis-aligned line diagrams cluster with their partners."""
    return not (a.x1 < b.x0 or b.x1 < a.x0 or a.y1 < b.y0 or b.y1 < a.y0)


def _union(a: fitz.Rect, b: fitz.Rect) -> fitz.Rect:
    """Bounding box of two rects. Rect.__or__ short-circuits on EMPTY rects
    (x0==x1 or y0==y1, i.e. every pure horizontal/vertical stroke) and
    returns the other operand, which silently destroys clusters of
    axis-aligned line drawings — so union explicitly."""
    return fitz.Rect(min(a.x0, b.x0), min(a.y0, b.y0),
                     max(a.x1, b.x1), max(a.y1, b.y1))


def clusters_from_drawings(page, y0: float, y1: float, x_range=(34, 555)):
    """Union clusters of vector drawings + raster images within a y-span.
    Returns Cluster objects (rect + source-item count)."""
    rects = []   # (rect, items)
    for d in page.get_drawings():
        r = d["rect"]
        if r.width <= 0.5 and r.height <= 0.5:
            continue
        if r.x1 < x_range[0] or r.x0 > x_range[1]:
            continue
        if r.width * r.height > 0.55 * 560 * 760:
            continue
        if r.y1 < y0 or r.y0 > y1:
            continue
        rects.append((fitz.Rect(r), 1))
    for im in page.get_image_info():
        bb = fitz.Rect(im["bbox"])
        if bb.x1 < x_range[0] + 10 or bb.x0 > x_range[1]:
            continue
        if bb.width < 4 or bb.height < 4:
            continue
        if bb.y1 < y0 or bb.y0 > y1:
            continue
        rects.append((bb, 1))
    if not rects:
        return []
    # raster bbs seen before clustering: clusters covering one are exempt
    # from the minimum-size filter (narrow strobe-photo strips are real)
    raster_bbs = [fitz.Rect(im["bbox"]) for im in page.get_image_info()
                  if 34 < im["bbox"][0] and im["bbox"][2] < 555
                  and im["bbox"][2] - im["bbox"][0] >= 8
                  and im["bbox"][3] - im["bbox"][1] >= 8]
    gap = 9.0
    changed = True
    while changed:
        changed = False
        out = []
        for r, n in rects:
            merged = False
            for i, (o, on) in enumerate(out):
                ex = fitz.Rect(o.x0 - gap, o.y0 - gap, o.x1 + gap, o.y1 + gap)
                if _overlaps(ex, r):
                    out[i] = (_union(o, r), on + n)
                    merged = True
                    changed = True
                    break
            if not merged:
                out.append((fitz.Rect(r), n))
        rects = out

    def covers_raster(r: fitz.Rect) -> bool:
        for bb in raster_bbs:
            inter = bb & r
            if not inter.is_empty and inter.get_area() > 0.5 * bb.get_area():
                return True
        return False

    result = []
    for r, n in rects:
        # tall-narrow vector diagrams are real content too: free-body force
        # diagrams draw as a thin vertical arrow stack (2025-jan Q9: 8.5pt
        # wide, 128pt tall) — the min-width rule below dropped the whole
        # diagram and kept only its 'Not to scale' box. Rasters got this
        # exemption in v2.1 (the strobe photo); tall-narrow strokes get it
        # now. Text absorption widens the cluster once it survives.
        tall_narrow = r.height >= 40 and r.width >= 4
        # arrow class: shaft + head (>= 2 items) spanning >= 20pt in some
        # dimension — velocity-arrow MCQ options, FBD arrows (2020-jan Q3,
        # 2022-jun Q11). A lone rule/tick is 1 item and stays excluded.
        arrow_like = n >= 2 and max(r.width, r.height) >= 20
        # plank/beam class: a single THICK bar (thicker than any table rule,
        # longer than a tick) — 2021-jan p8 plank, 2021-jun p12 track.
        thick_bar = 2.6 < r.height <= 14 and r.width >= 60
        if (r.width < 24 or r.height < 14) and not covers_raster(r) \
                and not tall_narrow and not arrow_like and not thick_bar:
            continue
        if r.y0 > 742 and r.x0 > 430:
            continue  # "Turn over" box
        # printed data-graph lattices (2023-oct Q14: the thermistor
        # resistance/temperature grid, 446x390pt of ~90 uniform grey stroke
        # cells) exceed the mega-cluster cap while being 100% real content.
        # Furniture accidents merge few long rects; a lattice has dozens of
        # items in ONE cluster — item count is the discriminator.
        grid_like = n >= 25
        if r.width * r.height > 0.42 * 520 * 750 and not grid_like:
            continue
        result.append(Cluster(rect=r, items=n))
    result.sort(key=lambda c: (c.rect.y0, c.rect.x0))
    return result


def cluster_has_strokes(page, rect, min_items: int = 12) -> bool:
    n = 0
    for d in page.get_drawings():
        r = d["rect"]
        if rect.contains(r) or (rect.intersects(r) and r.width < rect.width * 1.3):
            n += len(d["items"])
    return n >= min_items


def _row_rect(r) -> fitz.Rect:
    return fitz.Rect(r.x0, r.y0, r.x1, r.y1)


def cluster_has_raster(page, rect, min_side: float = 8.0) -> bool:
    """True when the cluster covers a real raster image (a photo).

    Photos are always genuine content: the 2024-oct Q14 strobe photo is a
    32pt-wide strip that the old 'no absorbed text and w < 40' rule threw
    away. Any cluster that mostly covers a raster >= min_side is kept."""
    r = fitz.Rect(rect)
    for im in page.get_image_info():
        bb = fitz.Rect(im["bbox"])
        if bb.x1 < 34 or bb.x0 > 555:
            continue
        if bb.width < min_side or bb.height < min_side:
            continue
        if bb.get_area() > 0.55 * page.rect.width * page.rect.height:
            continue  # page furniture
        inter = bb & r
        if not inter.is_empty and inter.get_area() > 0.5 * bb.get_area():
            return True
    return False


def is_credit_text(t: str) -> bool:
    """Photo credit line: '(Source: © …)' / '(Source: adapted from …)'."""
    t = t.strip()
    return "©" in t or bool(CREDIT_RE.match(t))


def find_credit_below(page, rect, max_rise: float = 45.0, look_into: float = 40.0):
    """The photo-credit text line at the bottom of / just below a figure rect.

    Returns (text, line_rect) of the nearest credit whose top sits within
    [rect.y1 - look_into, rect.y1 + max_rise] and horizontally overlaps the
    rect.  `look_into` matters because raster photos often carry a white
    bottom margin that the credit is typeset ON (2025-jun Q18: image ends
    y 287.0, credit top y 277.9) — those credits are trimmed out of the crop."""
    d = page.get_text("dict")
    best = None
    for b in d.get("blocks", []):
        if b.get("type", 0) != 0:
            continue
        for ln in b.get("lines", []):
            lb = fitz.Rect(ln["bbox"])
            txt = "".join(s["text"] for s in ln["spans"]).strip()
            if not txt or not is_credit_text(txt):
                continue
            if lb.y0 < rect.y1 - look_into or lb.y0 > rect.y1 + max_rise:
                continue
            if min(lb.x1, rect.x1) - max(lb.x0, rect.x0) <= 2:
                continue
            if best is None or lb.y0 < best[1].y0:
                best = (txt, lb)
    if best is None:
        return None, None
    return best


def absorb_rows(rows: List[Row], bbox: fitz.Rect, pno: int):
    """Rows absorbed into a figure: same page, intersecting the bbox
    (2-pass expansion), excluding prose-heavy rows and structural labels."""
    rows_p = [r for r in rows if r.page == pno]
    bb = fitz.Rect(bbox)
    taken = []
    for _ in range(2):
        ex = fitz.Rect(bb.x0 - 9, bb.y0 - 9, bb.x1 + 9, bb.y1 + 9)
        taken = []
        for r in rows_p:
            if r in taken:
                continue
            rr = _row_rect(r)
            if not ex.intersects(rr):
                continue
            t = r.text.strip()
            if re.match(r"^(\(\?[a-h]\)?|\([ivx]+\)|\*?\(?[a-h]\)?)\s", t):
                continue  # structural labels
            if re.match(r"^\(\d+\)$", t):
                continue  # mark tokens
            if is_credit_text(t):
                continue  # photo credits print as text, never crop pixels
            content_w = 500
            wide = (rr.x1 - rr.x0) > 0.72 * content_w and len(r.text.strip()) > 40
            fully = ex.contains(rr)
            if r.x0 < 90 and not fully:
                continue  # paragraph continuation lines
            if wide and not fully:
                continue
            taken.append(r)
        if not taken:
            break
        for r in taken:
            bb = _union(bb, _row_rect(r))
    return [r for r in rows_p if r not in taken], taken, fitz.Rect(bb)


def clip_vs_prose(rows_p: List[Row], taken: List[Row], bb: fitz.Rect, pno: int,
                   margin: float = 1.0) -> fitz.Rect:
    """Shrink the crop away from unabsorbed prose rows poking into its bands.
    margin < 0 tolerates a slight overlap with prose descenders."""
    taken_ids = set(id(r) for r in taken)
    bb = fitz.Rect(bb)
    h = max(bb.y1 - bb.y0, 1)
    for r in rows_p:
        if id(r) in taken_ids:
            continue
        rr = _row_rect(r)
        if not bb.intersects(rr):
            continue
        wide = (rr.x1 - rr.x0) > 0.72 * 500 and len(r.text.strip()) > 40
        continuation = 55 <= rr.x0 <= 86 and len(r.text.strip()) > 30
        if not (wide or continuation):
            continue
        cand = fitz.Rect(bb)
        if rr.y1 <= bb.y0 + 0.32 * h:
            cand.y0 = max(cand.y0, rr.y1 - margin)
        elif rr.y0 >= bb.y1 - 0.32 * h:
            cand.y1 = min(cand.y1, rr.y0 + margin)
        if cand.y1 - cand.y0 >= 14 and cand.x1 - cand.x0 >= 24:
            bb = cand
            h = max(bb.y1 - bb.y0, 1)
    return bb



def deoverlap_finalized(finalized, page):
    """Trim a later crop that overlaps an earlier one when the overlapping
    strip carries no text beyond what the earlier crop already covers.

    Two figures can share an annotation band ('rotating cylinder' sits
    between the headstock photo and the guitar photo, 2018-oct Q17): the
    later crop's axis-label absorb then re-claims the annotation and its
    rect straddles the earlier figure's boundary drawings — the containment
    gate rightly flags the 1.9pt arrow sliver and the rendered paper would
    print the annotation twice. The axis-label absorb itself must stay
    untouched: its re-grabs are load-bearing for region merging elsewhere
    (wph12-2022-jan Q14 merges three sparse diagram regions exactly this
    way). Trimming the LATER crop instead, only when every text line in the
    stripped band is already inside the earlier crop, loses nothing and
    leaves the corpus without overlapping crops. Minimum-area edge wins;
    trims that would slice unique prose or shrink a crop below readable
    size are refused.

    Pairs where one rect sits ~fully inside the other (>= 95% of the
    smaller's area) are SKIPPED here — they are merge_bands' containment
    business, and trimming the containing rect first would split a pair
    that must re-union into one crop (wph12-2025-oct Q16 'Not to scale'
    box)."""
    if len(finalized) < 2:
        return finalized
    rects = [fitz.Rect(f[0]) for f in finalized]
    lines = []
    d = page.get_text("dict")
    for b in d.get("blocks", []):
        if b.get("type", 0) != 0:
            continue
        for ln in b.get("lines", []):
            lb = fitz.Rect(ln["bbox"])
            if "".join(s["text"] for s in ln["spans"]).strip():
                lines.append(lb)
    out = list(rects)
    for j in range(len(out)):
        for i in range(j):
            a, b = out[i], out[j]
            if not a.intersects(b):
                continue
            inter = a & b
            if not inter.is_empty and inter.get_area() >= 0.95 * min(
                    a.get_area(), b.get_area()):
                continue  # containment pair: merge_bands unions these
            cands = []
            if b.x0 < a.x1 and (b.x1 - (a.x1 + 0.5)) >= 24:
                strip = fitz.Rect(b.x0, b.y0, a.x1 + 0.5, b.y1)
                if not any(strip.intersects(lb) and not a.contains(lb)
                           for lb in lines):
                    cands.append((strip.get_area(), "x0", a.x1 + 0.5))
            if b.x1 > a.x0 and ((a.x0 - 0.5) - b.x0) >= 24:
                strip = fitz.Rect(a.x0 - 0.5, b.y0, b.x1, b.y1)
                if not any(strip.intersects(lb) and not a.contains(lb)
                           for lb in lines):
                    cands.append((strip.get_area(), "x1", a.x0 - 0.5))
            if b.y0 < a.y1 and (b.y1 - (a.y1 + 0.5)) >= 14:
                strip = fitz.Rect(b.x0, b.y0, b.x1, a.y1 + 0.5)
                if not any(strip.intersects(lb) and not a.contains(lb)
                           for lb in lines):
                    cands.append((strip.get_area(), "y0", a.y1 + 0.5))
            if b.y1 > a.y0 and ((a.y0 - 0.5) - b.y0) >= 14:
                strip = fitz.Rect(b.x0, a.y0 - 0.5, b.x1, b.y1)
                if not any(strip.intersects(lb) and not a.contains(lb)
                           for lb in lines):
                    cands.append((strip.get_area(), "y1", a.y0 - 0.5))
            if not cands:
                continue
            _, axis, val = min(cands)
            if axis == "x0":
                out[j] = fitz.Rect(val, b.y0, b.x1, b.y1)
            elif axis == "x1":
                out[j] = fitz.Rect(b.x0, b.y0, val, b.y1)
            elif axis == "y0":
                out[j] = fitz.Rect(b.x0, val, b.x1, b.y1)
            else:
                out[j] = fitz.Rect(b.x0, b.y0, b.x1, val)
    return [(out[k], finalized[k][1]) for k in range(len(finalized))]

def absorb_boundary_drawings(page, rect: fitz.Rect) -> fitz.Rect:
    """Expand a crop to fully contain drawings/rasters that straddle its
    boundary (cluster edges, axis lines, label frames). Page furniture and
    margin strips are excluded.

    Touching counts too (overlap down to -2pt): diagram elements abut the
    crop edge exactly — the river bar under the 2022-jan Q18 jump diagram
    (1.9pt straddle) and the cord-end box under the 2021-jan Q15 bungee
    figure (0pt) were both sliced off before this tolerance."""
    bb = fitz.Rect(rect)
    page_area = page.rect.width * page.rect.height

    def consider(r: fitz.Rect) -> bool:
        if r.width <= 1 and r.height <= 1:
            return False
        if r.x1 < 34 or r.x0 > 555:
            return False
        if r.get_area() > 0.55 * page_area:
            return False
        ov_y = min(r.y1, bb.y1) - max(r.y0, bb.y0)
        ov_x = min(r.x1, bb.x1) - max(r.x0, bb.x0)
        if ov_y >= 2:
            return ov_x >= 2          # genuine straddle: absorb as before
        if ov_y >= -2 and ov_x >= 2:
            # touching: only pull in real diagram ink, never full-width
            # divider rules that happen to abut the crop edge
            return not (r.height <= 2.6 and r.width >= 200)
        return False

    for d in page.get_drawings():
        r = fitz.Rect(d["rect"])
        if consider(r):
            bb = _union(bb, r)
    for im in page.get_image_info():
        r = fitz.Rect(im["bbox"])
        if r.width < 6 or r.height < 6:
            continue
        if consider(r):
            bb = _union(bb, r)
    return bb


def merge_regions(regions, gap: float = 10.0):
    """Merge overlapping/nearby crop regions (diagrams split by clustering)."""
    rects = [fitz.Rect(r) for r in regions]
    changed = True
    while changed:
        changed = False
        out = []
        for r in rects:
            merged = False
            for i, o in enumerate(out):
                ex = fitz.Rect(o.x0 - gap, o.y0 - gap, o.x1 + gap, o.y1 + gap)
                if _overlaps(ex, r):
                    out[i] = _union(o, r)
                    merged = True
                    changed = True
                    break
            if not merged:
                out.append(fitz.Rect(r))
        rects = out
    return sorted(rects, key=lambda r: (r.y0, r.x0))


def merge_bands(items, v_overlap: float = 0.6, max_gap: float = 60.0,
                contain: float = 0.9):
    """Composite-band and containment merge of FINALIZED figure regions.

    Real papers typeset side-by-side composites (two photographs + leader
    labels + a 'Scale' box) as ONE band; per-cluster extraction cuts them
    as separate crops which renderers then stack vertically — the 'split
    and much bigger' defect (2020-jan Q16 popcorn). Two rules:

      * containment — a rect >= `contain` of its area inside another is the
        same ink cropped twice: keep only the containing rect (2022-oct
        Q13, 2024-oct Q11 nested duplicates);
      * side-by-side band — vertical overlap >= v_overlap of the shorter
        rect and a horizontal gap in [0, max_gap]: union into one band crop
        whose pixels are exactly the source region, so every member keeps
        its true size and position.

    items: list of (rect, credit). Returns list of (rect, credit), sorted
    by reading order."""
    from typing import Optional

    def area(r):
        return max(0.0, r.width) * max(0.0, r.height)

    def inter_area(a, b):
        return area(a & b) if not (a & b).is_empty else 0.0

    def v_ov(a, b):
        return min(a.y1, b.y1) - max(a.y0, b.y0)

    def h_gap(a, b):
        # positive = horizontally separated (side-by-side)
        return max(a.x0, b.x0) - min(a.x1, b.x1)

    out: List[Tuple[fitz.Rect, Optional[str]]] = \
        [(fitz.Rect(r), c) for r, c in items]
    changed = True
    while changed:
        changed = False
        n = len(out)
        for i in range(n):
            for j in range(i + 1, n):
                a, ca = out[i]
                b, cb = out[j]
                inter = inter_area(a, b)
                keep = None
                if inter >= contain * min(area(a), area(b)) and inter > 0:
                    # containment: keep the containing rect
                    keep = (a if area(a) >= area(b) else b, ca or cb)
                else:
                    ov = v_ov(a, b)
                    shorter_h = min(a.height, b.height)
                    gap = h_gap(a, b)
                    if shorter_h > 0 and ov >= v_overlap * shorter_h \
                            and 0 <= gap <= max_gap:
                        keep = (_union(a, b), ca or cb)
                if keep is not None:
                    out[i] = keep
                    del out[j]
                    changed = True
                    break
            if changed:
                break
    return sorted(out, key=lambda rc: (rc[0].y0, rc[0].x0))


CHECKBOX_FONTS = re.compile(r"wingdings", re.I)


def _checkbox_glyphs(doc, pno: int, r: fitz.Rect):
    """Wingdings checkbox glyphs inside rect. Pearson prints U+F0A2 (empty
    box) as MCQ answer markers; PyMuPDF's fallback font renders these as
    .notdef crossed boxes, which look 'pre-checked' in exported papers.
    Collect their bboxes so crops can redraw clean empty squares."""
    out = []
    try:
        d = doc[pno].get_text("rawdict")
    except Exception:
        return out
    for b in d.get("blocks", []):
        if b.get("type", 0) != 0:
            continue
        for ln in b.get("lines", []):
            for s in ln.get("spans", []):
                if not CHECKBOX_FONTS.search(s.get("font", "")):
                    continue
                for c in s.get("chars", []):
                    ch = c.get("c") or ""
                    o = ord(ch[0]) if ch else 0
                    if 0xF0A0 <= o <= 0xF0FF:
                        g = fitz.Rect(c["bbox"])
                        if r.intersects(g):
                            out.append((g & r, o))
    return out


def _overlay_checkboxes(img: "Image.Image", glyphs, r: fitz.Rect, zoom: float):
    """Redraw empty-box outlines over Wingdings checkbox glyph positions."""
    if not glyphs:
        return img
    from PIL import ImageDraw
    dr = ImageDraw.Draw(img)
    for g, _code in glyphs:
        x0 = (g.x0 - r.x0) * zoom
        y0 = (g.y0 - r.y0) * zoom
        x1 = (g.x1 - r.x0) * zoom
        y1 = (g.y1 - r.y0) * zoom
        pad = 0.15 * zoom
        box = (x0 + pad, y0 + pad, x1 - pad, y1 - pad)
        # white-out the .notdef artifact, then draw a clean empty square
        dr.rectangle((x0, y0, x1, y1), fill=(255, 255, 255))
        dr.rectangle(box, outline=(60, 60, 60), width=max(1, round(0.7 * zoom)))
    return img


def absorb_axis_labels(page, rect: fitz.Rect, max_side: float = 48.0) -> fitz.Rect:
    """Pull axis labels into a graph crop.

    clusters_from_drawings unions vector strokes only; axis labels ('Δx / mm',
    'Velocity / m s–1') are text and sit ~5-45pt outside the plot rect, so
    crops come out with the label sliced off. Labels in these papers are
    short lines placed just outside the left/right edge, vertically
    overlapping the plot band (upright text, not rotated). Also extend over
    numeric tick labels straddling an edge by a couple of points."""
    out = fitz.Rect(rect)
    d = page.get_text("dict")
    for b in d.get("blocks", []):
        if b.get("type", 0) != 0:
            continue
        for ln in b.get("lines", []):
            lb = fitz.Rect(ln["bbox"])
            txt = "".join(s["text"] for s in ln["spans"]).strip()
            if not txt or len(txt) > 40:
                continue
            up = txt.upper()
            if "WRITE" in up or "AREA" in up or "PAGE" in up or "TURN" in up:
                continue  # margin furniture
            rotated = abs(ln.get("dir", (1, 0))[0]) < 0.5
            # x-axis title fully just below the plot (2023-oct Q14
            # 'Temperature / °C', 7pt under the absorbed tick row): no
            # vertical overlap, so the left/right rules below cannot see
            # it. Axis titles are 'quantity / unit' text — the letter+solidus
            # requirement keeps part-marks tokens '(1)' and other short
            # lines below a figure out of the crop.
            if not rotated and rect.y1 - 2 <= lb.y0 < rect.y1 + 24 \
                    and rect.x0 + 10 < (lb.x0 + lb.x1) / 2 < rect.x1 - 10 \
                    and re.search(r"[A-Za-z]{2}", txt) and "/" in txt \
                    and not is_credit_text(txt):
                out.y1 = max(out.y1, lb.y1 + 4)
                continue
            vo = min(lb.y1, rect.y1) - max(lb.y0, rect.y0)
            if vo <= 0:
                continue
            # short line fully just outside the left / right edge
            if rect.x0 - max_side < lb.x1 <= rect.x0 + 2 and lb.x0 > 55:
                out.x0 = min(out.x0, lb.x0 - 4)
            elif rect.x1 - 2 <= lb.x0 < rect.x1 + max_side and lb.x1 < 556:
                out.x1 = max(out.x1, lb.x1 + 4)
            elif lb.x0 < rect.x0 < lb.x1 and vo > 0.4 * lb.height:
                out.x0 = min(out.x0, lb.x0 - 4)      # straddles left edge
            elif lb.x0 < rect.x1 < lb.x1 and vo > 0.4 * lb.height:
                out.x1 = max(out.x1, lb.x1 + 4)      # straddles right edge
            if rotated:
                # rotated labels hug the axis: same rule, tighter window
                if rect.x0 - 20 < lb.x1 <= rect.x0 + 2 and lb.x0 > 55:
                    out.x0 = min(out.x0, lb.x0 - 4)
                elif rect.x1 - 2 <= lb.x0 < rect.x1 + 20 and lb.x1 < 556:
                    out.x1 = max(out.x1, lb.x1 + 4)
    # tick labels / numbers straddling an edge by a couple of points
    for w in page.get_text("words"):
        wr = fitz.Rect(w[:4])
        vo = min(wr.y1, rect.y1) - max(wr.y0, rect.y0)
        if vo <= 0 or not re.match(r"^[\d.\u2212−%]+$", w[4]):
            continue
        if wr.x0 < rect.x0 - 1.5 and wr.x1 > rect.x0 - 6:
            out.x0 = min(out.x0, wr.x0 - 2)
        if wr.x1 > rect.x1 + 1.5 and wr.x0 < rect.x1 + 6:
            out.x1 = max(out.x1, wr.x1 + 2)
    return out


def crop_figure(doc, page_rects, path: str, zoom: float = 2.6):
    """Crop one or more (page, rect) regions; vertically stack if >1.
    Wingdings checkbox glyphs inside the region are redrawn as clean empty
    squares (PyMuPDF renders them as crossed .notdef boxes)."""
    from PIL import Image as PILImage
    crops = []
    overlays = []  # per-crop glyph lists aligned with crops
    total_w = total_h = 0
    for pno, r in page_rects:
        glyphs = _checkbox_glyphs(doc, pno, r)
        pix = doc[pno].get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=r)
        crops.append(pix)
        overlays.append((glyphs, r))
        total_w = max(total_w, pix.width)
        total_h += pix.height + (6 if len(crops) > 1 else 0)
    if len(crops) == 1 and not any(g for g, _ in overlays):
        crops[0].save(path)
        optimize(path)
        return
    if len(crops) == 1:
        img = PILImage.frombytes("RGB", (crops[0].width, crops[0].height),
                                 crops[0].samples)
        _overlay_checkboxes(img, overlays[0][0], overlays[0][1], zoom)
        img.save(path)
        optimize(path)
        return
    img = PILImage.new("RGB", (total_w, total_h), (255, 255, 255))
    y = 0
    for p, (glyphs, r) in zip(crops, overlays):
        part = PILImage.frombytes("RGB", (p.width, p.height), p.samples)
        _overlay_checkboxes(part, glyphs, r, zoom)
        img.paste(part, (0, y))
        y += p.height + 6
    img.save(path)
    optimize(path)


def validate_crop(doc, pno: int, rect: fitz.Rect, x_range=(34, 555)) -> List[str]:
    """A crop is invalid if drawings/rasters poke across its boundary.
    Page furniture (full-page border frames) is excluded."""
    issues = []
    page = doc[pno]
    page_area = page.rect.width * page.rect.height

    def is_furniture(r: fitz.Rect) -> bool:
        return r.get_area() > 0.55 * page_area

    for d in page.get_drawings():
        r = d["rect"]
        if r.width <= 1 and r.height <= 1:
            continue
        if r.x1 < x_range[0] or r.x0 > x_range[1]:
            continue
        if is_furniture(fitz.Rect(r)):
            continue
        if rect.intersects(r) and not (rect.x0 - 1 <= r.x0 and r.x1 <= rect.x1 + 1
                                       and rect.y0 - 1 <= r.y0 and r.y1 <= rect.y1 + 1):
            mid_y = (r.y0 + r.y1) / 2
            if rect.y0 - 2 <= mid_y <= rect.y1 + 2:
                # ignore hairline grazes at the crop edge (< 2pt deep)
                overlap_y = min(r.y1, rect.y1) - max(r.y0, rect.y0)
                overlap_x = min(r.x1, rect.x1) - max(r.x0, rect.x0)
                if overlap_y < 2 or overlap_x < 2:
                    continue
                issues.append(f"drawing clipped: {r}")
    for im in page.get_image_info():
        bb = fitz.Rect(im["bbox"])
        if bb.width < 6 or bb.height < 6:
            continue
        if is_furniture(bb):
            continue
        if rect.intersects(bb) and not rect.contains(bb):
            mid_y = (bb.y0 + bb.y1) / 2
            if rect.y0 - 2 <= mid_y <= rect.y1 + 2:
                overlap_y = min(bb.y1, rect.y1) - max(bb.y0, rect.y0)
                overlap_x = min(bb.x1, rect.x1) - max(bb.x0, rect.x0)
                if overlap_y < 2 or overlap_x < 2:
                    continue
                # tolerate clipped raster bands that are effectively blank
                # (image padding sitting under text is not a visual loss)
                outside = fitz.Rect(bb)
                outside.y1 = min(outside.y1, rect.y0 - 1) if bb.y0 < rect.y0 else outside.y1
                outside.y0 = max(outside.y0, rect.y1 + 1) if bb.y1 > rect.y1 else outside.y0
                if outside.is_empty or outside.height <= 0:
                    continue
                outside = outside & fitz.Rect(34, 36, 560, page.rect.height - 40)
                if outside.is_empty or outside.height < 1 or outside.width < 1:
                    continue
                # a band occupied by (unabsorbed) text lines is text territory:
                # excluding it from the figure is correct, not clipping
                text_occupied = False
                d = page.get_text("dict")
                for b in d.get("blocks", []):
                    if b.get("type", 0) != 0:
                        continue
                    for ln in b.get("lines", []):
                        lb = fitz.Rect(ln["bbox"])
                        if lb.intersects(outside) and \
                                (min(lb.y1, outside.y1) - max(lb.y0, outside.y0)) > 2:
                            text_occupied = True
                            break
                    if text_occupied:
                        break
                if text_occupied:
                    continue
                try:
                    pix = page.get_pixmap(matrix=fitz.Matrix(1.5, 1.5), clip=outside)
                    data = pix.samples
                    n = pix.width * pix.height
                    if n and data:
                        nonwhite = sum(
                            1 for i in range(0, len(data), pix.n)
                            if data[i] < 240) / n
                        if nonwhite < 0.05:
                            continue  # blank padding
                except Exception:
                    pass
                issues.append(f"raster clipped: {bb}")
    return issues
