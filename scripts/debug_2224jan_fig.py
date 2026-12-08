#!/usr/bin/env python3
"""Reproduce wph12-2022-jan Q14's figure extraction on p14 with old vs new
absorb_axis_labels to pinpoint the regression caused by the sibling-region
avoid rule."""
import subprocess
import re
import sys
sys.path.insert(0, "/home/z/my-project")
import fitz
from pipeline.engine import figures as FG
from pipeline.engine import qp as QP
from pipeline.engine import spans as SP

QP_PATH = "/home/z/my-project/pipeline/sources/IAL/physics/U2/2022-jan/qp.pdf"

OLD_SRC = subprocess.run(
    ["git", "show", "HEAD:pipeline/engine/figures.py"],
    capture_output=True, text=True).stdout


def old_absorb_source():
    m = re.search(r"^def absorb_axis_labels\(.*?(?=^def |\Z)", OLD_SRC, re.M | re.S)
    return m.group(0)


def run(page_rects_regions, avoid):
    """absorb_axis_labels on each region with given avoid semantics."""
    ns = dict(FG.__dict__)
    if avoid == "old":
        exec(old_absorb_source(), ns)
        fn = ns["absorb_axis_labels"]
        out = []
        for r in page_rects_regions:
            out.append(fn(QP_PATH and fitz.open(QP_PATH)[13], fitz.Rect(r)))
        return out
    fn = FG.absorb_axis_labels
    doc = fitz.open(QP_PATH)
    page = doc[13]
    return [fn(page, fitz.Rect(r),
               avoid=[o for o in page_rects_regions if o is not r])
            for r in page_rects_regions]


def main():
    doc = fitz.open(QP_PATH)
    page = doc[13]
    # the cluster regions that feed the merge (reproduce: clusters within the
    # question band — use a generous band around the two known crops)
    clusters = FG.clusters_from_drawings(page, 130.0, 480.0)
    rects = [c.rect for c in clusters]
    print("clusters:")
    for r in rects:
        print(f"  ({r.x0:.1f}, {r.y0:.1f}, {r.x1:.1f}, {r.y1:.1f})")
    merged = list(FG.merge_regions(rects))
    print("merged:")
    for r in merged:
        print(f"  ({r.x0:.1f}, {r.y0:.1f}, {r.x1:.1f}, {r.y1:.1f})")
    doc2 = fitz.open(QP_PATH)
    page2 = doc2[13]
    print("new (avoid siblings):")
    for r in merged:
        others = [o for o in merged if o is not r]
        r2 = FG.absorb_axis_labels(page2, r, avoid=others)
        print(f"  ({r2.x0:.1f}, {r2.y0:.1f}, {r2.x1:.1f}, {r2.y1:.1f})")
    ns = dict(FG.__dict__)
    exec(old_absorb_source(), ns)
    old_fn = ns["absorb_axis_labels"]
    print("old (no avoid):")
    for r in merged:
        r2 = old_fn(page2, fitz.Rect(r))
        print(f"  ({r2.x0:.1f}, {r2.y0:.1f}, {r2.x1:.1f}, {r2.y1:.1f})")


if __name__ == "__main__":
    main()
