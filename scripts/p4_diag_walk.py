"""Deep trace: rows + owner decisions around the failing figures."""
import sys, os, json
sys.path.insert(0, "pipeline")
import fitz
from engine import qp as QP

CASES = [("wph11-2022-jun", 14, "Q14_f18"), ("wph11-2023-jan", 13, "Q13_f10")]
REG = json.load(open("src/lib/paper-registry.json"))

_orig = QP._anchor_figures
TRACE = []

def patched(q, seg):
    # record walk data for the target questions only
    owner_of_row = {}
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
    for key, qnum, figbase in CASES:
        if q.number != qnum:
            continue
        for f in q.stem_figures:
            if figbase not in f["path"]:
                continue
            fp, fy = f["page"] - 1, f["rect"][1]
            print(f"\n=== {key} Q{qnum} {figbase} rect y0={fy:.0f} page={fp+1} ===")
            for r in seg:
                if abs((r.page, r.y0)[1] - fy) < 130 and r.page in (fp - 1, fp, fp + 1):
                    ow = owner_of_row.get(id(r))
                    print(f"  row p{r.page+1} y{r.y0:6.1f} x0 {r.x0:5.1f} ow={ow:16s} {r.text.strip()[:70]!r}")
    return None

QP._anchor_figures = patched

for key, qnum, figbase in CASES:
    s = REG["sessions"][key]
    os.makedirs(f"/tmp/diag2-{key}", exist_ok=True)
    QP.parse_qp(f"pipeline/sources/{s['srcQp']}", f"/tmp/diag2-{key}", key)
