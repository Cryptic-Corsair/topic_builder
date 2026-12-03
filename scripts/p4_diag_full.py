"""Decisive trace: every row with owner walk state + parts structure."""
import sys, os, json
sys.path.insert(0, "pipeline")
from engine import qp as QP

CASES = [("wph11-2023-jan", 13, "Q13_f10"), ("wph11-2022-jun", 14, "Q14_f18")]
REG = json.load(open("src/lib/paper-registry.json"))

_orig = QP._anchor_figures

def patched(q, seg):
    for key, qnum, figbase in CASES:
        if q.number != qnum:
            continue
        fig = next((f for f in q.stem_figures if figbase in f["path"]), None)
        if fig:
            fp, fy = fig["page"] - 1, fig["rect"][1]
            print(f"\n=== {key} Q{qnum} {figbase} y0={fy:.0f} p{fp+1} ===")
        cur = "stem"
        part_ix, sub_ix = -1, -1
        for r in seg:
            t = r.text.strip().lstrip("*")
            switched = ""
            if r.x0 < 105:
                pm = QP.PART_RE.match(t)
                sm = QP.SUB_RE.match(t) if not pm else None
                if pm:
                    part_ix += 1
                    sub_ix = -1
                    cur = f"part#{part_ix}"
                    switched = f"PART-> {cur}"
                    rest = t[pm.end():]
                    sm2 = QP.SUB_RE.match(rest)
                    if sm2:
                        print(f"    !! embedded sub label in part row: {rest[:40]!r}")
                elif sm and part_ix >= 0:
                    sub_ix += 1
                    cur = f"part#{part_ix}sub#{sub_ix}"
                    switched = f"SUB-> {cur}"
            tag = ">>FIG" if fig and (r.page, r.y0) > (fp, fy) and (r.page, r.y0) <= (fp + 1, fy + 400) else ""
            print(f"  p{r.page+1} y{r.y0:6.1f} x0{r.x0:6.1f} {cur:16s} {switched:22s} {t[:60]!r} {tag}")
        print("  parts structure:")
        for i, p in enumerate(q.parts):
            print(f"    part#{i} label={p.label!r} lines={len(p.lines)} subs={len(p.subparts)}")
            for j, sp in enumerate(p.subparts):
                print(f"      sub#{j} label={sp.label!r} lines={[l[:35] for l in sp.lines]}")
    return _orig(q, seg)

QP._anchor_figures = patched

for key, qnum, figbase in CASES:
    s = REG["sessions"][key]
    os.makedirs(f"/tmp/diag3-{key}", exist_ok=True)
    QP.parse_qp(f"pipeline/sources/{s['srcQp']}", f"/tmp/diag3-{key}", key)
