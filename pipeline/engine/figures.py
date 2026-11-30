"""
Quanta engine v2 — figure detection, absorption and cropping.

Improvements over v1:
  * clusters are ordered by reading position (page, y) — no more reversed figures
  * figures are ANCHORED into the content flow (owner stem/part + before/after)
  * "Not to scale" captions are absorbed into the figure they belong to
  * MCQ option-table crops include the column-header band above the letters
  * crop containment is validated (no clipped drawings / raster images)
"""
import re
from dataclasses import dataclass
from typing import List, Tuple

import fitz

from .spans import Row

NOT_TO_SCALE_RE = re.compile(r"^(not to scale|n\.?b\.? not to scale)\.?$',?", re.I)


@dataclass
class Fig:
    page: int
    rect: Tuple[float, float, float, float]
    path: str = ""
    owner: str = "stem"      # stem | part:<label> | sub:<label>
    position: str = "after"  # before | after


def clusters_from_drawings(page, y0: float, y1: float, x_range=(34, 555)):
    """Union clusters of vector drawings + raster images within a y-span."""
    rects = []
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
        rects.append(fitz.Rect(r))
    for im in page.get_image_info():
        bb = fitz.Rect(im["bbox"])
        if bb.x1 < x_range[0] + 10 or bb.x0 > x_range[1]:
            continue
        if bb.width < 4 or bb.height < 4:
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
        if r.y0 > 742 and r.x0 > 430:
            continue  # "Turn over" box
        if r.width * r.height > 0.42 * 520 * 750:
            continue
        result.append(r)
    result.sort(key=lambda r: (r.y0, r.x0))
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
            bb |= _row_rect(r)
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


def absorb_boundary_drawings(page, rect: fitz.Rect) -> fitz.Rect:
    """Expand a crop to fully contain drawings/rasters that straddle its
    boundary (cluster edges, axis lines, label frames). Page furniture and
    margin strips are excluded."""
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
        return ov_y >= 2 and ov_x >= 2

    for d in page.get_drawings():
        r = fitz.Rect(d["rect"])
        if consider(r):
            bb |= r
    for im in page.get_image_info():
        r = fitz.Rect(im["bbox"])
        if r.width < 6 or r.height < 6:
            continue
        if consider(r):
            bb |= r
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
                if ex.intersects(r):
                    out[i] = fitz.Rect(o) | fitz.Rect(r)
                    merged = True
                    changed = True
                    break
            if not merged:
                out.append(fitz.Rect(r))
        rects = out
    return sorted(rects, key=lambda r: (r.y0, r.x0))


def crop_figure(doc, page_rects, path: str, zoom: float = 2.6):
    """Crop one or more (page, rect) regions; vertically stack if >1."""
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
