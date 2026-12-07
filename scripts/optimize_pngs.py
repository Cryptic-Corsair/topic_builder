#!/usr/bin/env python3
"""Maintenance CLI: losslessly optimize PNGs in place.

Thin wrapper over pipeline.engine.pngopt (the same optimizer the bank build
applies at extraction time). Useful to sweep trees that predate the pipeline
integration or files added outside the engine.

Usage: python3 scripts/optimize_pngs.py [dirs...]   (default: public/figures + pipeline/bank)
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "pipeline"))
from engine.pngopt import optimize  # noqa: E402


def _one(path: str):
    before = os.path.getsize(path)
    try:
        optimize(path)
    except Exception:
        pass
    return before, os.path.getsize(path)


def main():
    roots = sys.argv[1:] or ["public/figures", "pipeline/bank"]
    files = []
    for root in roots:
        for dirpath, _, names in os.walk(root):
            for n in names:
                if n.lower().endswith(".png"):
                    files.append(os.path.join(dirpath, n))
    print(f"{len(files)} png files")
    before = after = 0
    with ProcessPoolExecutor(max_workers=8) as ex:
        for b, a in ex.map(_one, files):
            before += b
            after += a
    mb = 1e6
    print(f"before {before/mb:.1f} MB  after {after/mb:.1f} MB  saved {(before-after)/mb:.1f} MB ({100*(before-after)/max(before,1):.1f}%)")


if __name__ == "__main__":
    main()
