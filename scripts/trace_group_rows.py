#!/usr/bin/env python3
"""Trace group_rows join decisions on the 2019-jan QP page 2 to find which
span grows a row so far down the page that later option rows cascade into it
(the mega-row '1 Which...quantity?A/BC time work done temp')."""
import fitz

from pipeline.engine.spans import page_spans, Row, _join

doc = fitz.open('pipeline/sources/IAL/physics/U1/2019-jan/qp.pdf')
spans = page_spans(doc[1], 1)

rows = []
for sp in sorted(spans, key=lambda s: (s.oy, s.x0)):
    placed = False
    for r in reversed(rows):
        if r.page != sp.page:
            continue
        if r.y1 < sp.y0 - 25:
            reason = f"BREAK reach (r.y1={r.y1:.1f} < {sp.y0 - 25:.1f})"
            break
        if abs(sp.oy - r.baseline) <= 3.0:
            reason = f"JOIN baseline (|{sp.oy:.1f}-{r.baseline:.1f}|<=3)"
            break
        ov = min(r.y1, sp.y1) - max(r.y0, sp.y0)
        min_h = min(r.y1 - r.y0, sp.y1 - sp.y0)
        if min_h > 0 and ov / min_h >= 0.45:
            reason = (f"JOIN overlap ov={ov:.1f} min_h={min_h:.1f} "
                      f"ratio={ov / min_h:.2f} (r.y0={r.y0:.1f} r.y1={r.y1:.1f})")
            break
        reason = f"skip (baseline {abs(sp.oy - r.baseline):.1f} ov={ov:.1f})"
    else:
        reason = None
    if reason is None:
        rows.append(Row(page=sp.page, y0=sp.y0, y1=sp.y1, x0=sp.x0, x1=sp.x1,
                        spans=[sp]))
        print(f"NEW   y0={sp.y0:7.2f} oy={sp.oy:7.2f} | {sp.text[:38]!r}")
    elif reason.startswith("JOIN"):
        print(f"JOIN  y0={sp.y0:7.2f} oy={sp.oy:7.2f} → row(y0={r.y0:.1f} "
              f"y1={r.y1:.1f} n={len(r.spans)}) | {sp.text[:38]!r}   {reason}")
        _join(r, sp)
    elif reason.startswith("BREAK"):
        rows.append(Row(page=sp.page, y0=sp.y0, y1=sp.y1, x0=sp.x0, x1=sp.x1,
                        spans=[sp]))
        print(f"NEWbr y0={sp.y0:7.2f} oy={sp.oy:7.2f} | {sp.text[:38]!r}   {reason} "
              f"row(y0={r.y0:.1f} y1={r.y1:.1f} | {r.spans[0].text[:28]!r})")
    else:
        # kept walking — find which row finally took it, or new row
        target = None
        for rr in reversed(rows):
            if rr.page != sp.page:
                continue
            if rr.y1 < sp.y0 - 25:
                break
        # fall through: simulate real loop fully
        placed2 = False
        for rr in reversed(rows):
            if rr.page != sp.page:
                continue
            if rr.y1 < sp.y0 - 25:
                break
            if abs(sp.oy - rr.baseline) <= 3.0:
                print(f"JOIN  y0={sp.y0:7.2f} oy={sp.oy:7.2f} → row(y0={rr.y0:.1f} "
                      f"y1={rr.y1:.1f} n={len(rr.spans)}) | {sp.text[:38]!r}")
                _join(rr, sp)
                placed2 = True
                break
            ov = min(rr.y1, sp.y1) - max(rr.y0, sp.y0)
            min_h = min(rr.y1 - rr.y0, sp.y1 - sp.y0)
            if min_h > 0 and ov / min_h >= 0.45:
                print(f"JOIN* y0={sp.y0:7.2f} oy={sp.oy:7.2f} → row(y0={rr.y0:.1f} "
                      f"y1={rr.y1:.1f} n={len(rr.spans)}) | {sp.text[:38]!r}   "
                      f"ov={ov:.1f} min_h={min_h:.1f}")
                _join(rr, sp)
                placed2 = True
                break
        if not placed2:
            rows.append(Row(page=sp.page, y0=sp.y0, y1=sp.y1, x0=sp.x0, x1=sp.x1,
                            spans=[sp]))
            print(f"NEW2  y0={sp.y0:7.2f} oy={sp.oy:7.2f} | {sp.text[:38]!r}")

print("\n--- resulting rows y 100-330 ---")
rows.sort(key=lambda r: (r.page, r.y0))
for r in rows:
    if 100 <= r.y0 <= 330:
        print(f"row y0={r.y0:7.2f} y1={r.y1:7.2f} n={len(r.spans)} | "
              f"{r.text[:80]!r}")
