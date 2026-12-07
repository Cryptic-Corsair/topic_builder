#!/usr/bin/env python3
"""Trace MCQ option extraction on the 2019 WPH11 QPs: wrap _extract_options
and dump every row it sees (text, x0, y0) plus why it refused."""
import sys

import pipeline.engine.qp as QP

REAL_EXTRACT = QP._extract_options
REAL_RUN = QP._find_option_run


def rows_dump(rows):
    return [(round(r.x0, 1), round(r.y0, 1), r.text[:70]) for r in rows]


def wrapped(zone, prezone=None):
    ok, opts = REAL_EXTRACT(zone, prezone)
    print(f"    _extract_options -> ok={ok} opts={len(opts)}")
    for x, y, t in rows_dump(zone):
        print(f"      zone  x0={x:6.1f} y0={y:6.1f} | {t!r}")
    if prezone:
        for x, y, t in rows_dump(prezone):
            print(f"      pre   x0={x:6.1f} y0={y:6.1f} | {t!r}")
    if not ok and opts == []:
        # replay the refusal reasons
        import re
        letters = []
        for r in zone:
            m = QP.OPT_LETTER_RE.match(r.text)
            if m and r.x0 < 130:
                letters.append(m.group(1))
        print(f"      letters-in-zone(<130): {letters}")
        frs = [r.text[:50] for r in list(zone) + list(prezone or [])
               if QP._fraction_fragment(r) or QP._has_stacked_fraction(r)]
        if frs:
            print(f"      fraction fragments: {frs}")
    return ok, opts


def wrapped_run(seg):
    y = REAL_RUN(seg)
    print(f"    _find_option_run -> {y}")
    if y is None:
        import re
        cands = []
        for r in seg:
            t = r.text.strip()
            m = QP.OPT_LETTER_RE.match(t)
            bare = re.match(r"^([A-D])$", t)
            if (m or bare) and r.x0 < 130:
                cands.append((m.group(1) if m else bare.group(1),
                              round(r.x0, 1), round(r.y0, 1)))
        print(f"      letter cands x0<130: {cands}")
    return y


QP._extract_options = wrapped
QP._find_option_run = wrapped_run

session = sys.argv[1]          # e.g. 2019-jan
only = int(sys.argv[2]) if len(sys.argv) > 2 else None
src = f"pipeline/sources/IAL/physics/U1/{session}/qp.pdf"
out = f"/tmp/trace-{session}"
print(f"=== parse {src} ===")
doc = QP.parse_qp(src, out, f"wph11-{session}")
for q in doc:
    if only is not None and q.number != only:
        continue
    kind = "mcq" if q.qtype == "mcq" else "wr"
    print(f"== Q{q.number} [{kind}] marks={q.total_marks} "
          f"options={len(q.options)} opts_fig={q.options_figure is not None}")
    if q.qtype == "mcq" and only is not None:
        print(f"   stem rows: {rows_dump(q.stem_rows)[:6]}")
