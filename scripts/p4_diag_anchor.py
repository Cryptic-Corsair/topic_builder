"""Diagnose residual _anchor_figures match failures by instrumenting the walk."""
import sys
sys.path.insert(0, "pipeline")
import json
import re
import fitz
from engine import qp as QP
from engine.qp import _norm_line, _owner_lines

TARGETS = [
    ("wph11-2022-jun", 14, "Q14_f18"),
    ("wph11-2023-jan", 13, "Q13_f10"),
    ("wph11-2023-jun", 12, "Q12_f13"),
    ("wph11-2023-jun", 17, "Q17_f18"),
    ("wph11-2023-oct", 13, "Q13_f12"),
    ("wph11-2023-oct", 17, "Q17_f22"),
    ("wph11-2024-jan", 15, "Q15_f17"),
    ("wph11-2025-jan", 19, "Q19_f20"),
]

_orig = QP._anchor_figures

def patched(q, seg):
    if not q.stem_figures:
        return _orig(q, seg)
    owner_of_row = {}
    for r in seg:
        owner_of_row[id(r)] = None
    cur = "stem"
    part_ix, sub_ix = -1, -1
    for r in seg:
        t = r.text.strip().lstrip("*")
        if r.x0 < 105:
            pm = QP.PART_RE.match(t)
            sm = QP.SUB_RE.match(t) if not pm else None
            if pm:
                part_ix += 1
                sub_ix = -1
                cur = f"part#{part_ix}"
            elif sm and part_ix >= 0:
                sub_ix += 1
                cur = f"part#{part_ix}sub#{sub_ix}"
        owner_of_row[id(r)] = cur

    q.figures = list(q.stem_figures)
    for f in q.figures:
        fp, fy = f["page"] - 1, f["rect"][1]
        after_row = None
        for r in seg:
            if (r.page, r.y0) > (fp, fy):
                after_row = r
                break
        if after_row is not None:
            owner = owner_of_row.get(id(after_row), "stem")
            f["owner"] = owner
            f["position"] = "before"
            lines = _owner_lines(q, owner)
            if lines is not None:
                tgt = _norm_line(after_row.text)
                hit = None
                for i, ln in enumerate(lines):
                    if _norm_line(ln) == tgt:
                        hit = i
                        break
                if hit is None and any(base in f["path"] for _, _, base in TARGETS):
                    print(f"MISS {q.number} {f['path'].split('/')[-1]} owner={owner}")
                    print(f"  after_row (page {after_row.page+1}, y {after_row.y0:.0f}, x0 {after_row.x0:.0f}):")
                    print(f"    norm tgt: {tgt[:80]!r}")
                    print(f"  owner lines ({len(lines)}):")
                    for i, ln in enumerate(lines):
                        mark = " <-- EQUAL" if _norm_line(ln) == tgt else ""
                        pref = _norm_line(ln)[:80]
                        # near-match?
                        near = " (prefix)" if pref[:40] == tgt[:40] else ""
                        print(f"    [{i}] {pref!r}{mark}{near}")
        else:
            last = seg[-1] if seg else None
            f["owner"] = (owner_of_row.get(id(last), "stem")
                          if last is not None else "stem")
            f["position"] = "after"
    return None

QP._anchor_figures = patched

REG = json.load(open("src/lib/paper-registry.json"))
for key, qnum, figbase in TARGETS:
    s = REG["sessions"][key]
    qp_path = f"pipeline/sources/{s['srcQp']}"
    import os
    os.makedirs(f"/tmp/diag-figs-{key}", exist_ok=True)
    print(f"\n######## {key} Q{qnum} {figbase} ########")
    QP.parse_qp(qp_path, f"/tmp/diag-figs-{key}", key)
