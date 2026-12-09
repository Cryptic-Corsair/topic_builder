#!/usr/bin/env python3
"""probe_line_geometry.py — dump source rows around specific stored lines so
we can see the real paper's actual leading/indent for suspicious line pairs."""
import json
import re
import sys
from pathlib import Path

import fitz

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
from engine.spans import build_rows, tidy_markers  # noqa: E402
from engine.qp import merge_qp_fractions  # noqa: E402

REPO = Path("/home/z/my-project")
BANK = REPO / "pipeline/bank"
SRC = REPO / "pipeline/sources/IAL/physics"


def _norm(t):
    t = t.replace("´", "×")
    return re.sub(r"\s+", " ", t).strip().lower()


def show(sess_key, qnum, needle):
    recs = json.loads((BANK / sess_key / "bank.json").read_text())
    rec = next(r for r in recs if r["number"] == qnum)
    unit = recs[0]["unit"]
    src = SRC / f"U{unit}" / sess_key.split("-", 1)[1] / "qp.pdf"
    doc = fitz.open(src)
    print(f"===== {sess_key} Q{qnum} ({src.name}) — needle {needle!r}")
    rows_by_page = {}
    for pno in range(len(doc)):
        rows = build_rows(doc[pno], pno, do_ocr=False,
                          x_range=(30, 560), y_range=(42, 800), table_gap=25.0)
        rows_by_page[pno] = merge_qp_fractions(rows, doc[pno])
    # find the row containing needle
    for pno, rows in rows_by_page.items():
        texts = [tidy_markers(r.text) for r in rows]
        for k, t in enumerate(texts):
            if _norm(needle)[:28] in _norm(t):
                lo = max(0, k - 6)
                hi = min(len(rows), k + 9)
                print(f"-- page {pno+1} rows {lo}..{hi}")
                for j in range(lo, hi):
                    r = rows[j]
                    print(f"   y0={r.y0:7.2f} x0={r.x0:6.1f} x1={r.x1:6.1f} "
                          f"txt={tidy_markers(r.text)[:70]!r}")
                return


CASES = [
    ("wph01-2018-oct", 8, "caught after the first bounce"),
    ("wph11-2019-jan", 17, "strain"),
    ("wph11-2021-oct", 18, "height of ramp"),
    ("wph01-2018-jun", 5, "rigid support as shown"),
    ("wph11-2024-jun", 15, "Before collision"),
    ("wph12-2021-oct", 6, "length of string between vibrator"),
    ("wph11-2023-jan", 17, "mass of cylinder"),
]
for s, q, n in CASES:
    try:
        show(s, q, n)
    except StopIteration:
        print(f"!! Q{q} not found in {s}")
