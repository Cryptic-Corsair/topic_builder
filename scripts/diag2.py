"""Diag2: more QP rows + MS pages + vector item inspection."""
import json, re, sys
sys.path.insert(0, "/home/z/my-project")
sys.path.insert(0, "/home/z/my-project/pipeline")
import fitz
from engine.qp import is_dotted_row, strip_dots, is_artifact_row
from engine.spans import build_rows

def qp_rows(key, qn, show_rows=None):
    qp = f"pipeline/sources/IAL/physics/U1/{key.split('wph11-')[1]}/qp.pdf"
    bank = json.load(open(f"pipeline/bank/{key}/bank.json"))
    rec = next(r for r in bank if r["number"] == qn)
    span = rec["provenance"]["qpPages"]
    doc = fitz.open(qp)
    print("=" * 100)
    print(f"QP {key} Q{qn} total={rec['totalMarks']} span={span}")
    print(f"parts: {[(p['label'], p['marks'], [(s['label'], s['marks']) for s in p['subparts']]) for p in rec['parts']]}")
    for pno in range(span[0] - 1, span[-1]):
        rows = build_rows(doc[pno], pno, do_ocr=False, x_range=(30, 560),
                          y_range=(42, 800), table_gap=25.0)
        for r in rows:
            t = r.text.strip()
            if not t or is_artifact_row(r):
                continue
            if is_dotted_row(r):
                t = "[dots]"
            mk = " <MARKS>" if re.match(r"^\((\d+)\)$", t) else ""
            pipe = " <PIPE>" if "|" in t else ""
            print(f"  p{pno+1} y={r.y0:6.1f} x={r.x0:5.1f} | {t[:105]}{mk}{pipe}")
    doc.close()

def ms_rows(key, qn):
    ms = f"pipeline/sources/IAL/physics/U1/{key.split('wph11-')[1]}/ms.pdf"
    doc = fitz.open(ms)
    print("=" * 100)
    print(f"MS {key} Q{qn}:")
    for pno in range(len(doc)):
        rows = build_rows(doc[pno], pno, do_ocr=False, x_range=(25, 600),
                          y_range=(40, 810), table_gap=30.0)
        hits = [r for r in rows if re.match(rf"^\*?{qn}[\s(]", r.text.strip())
                or f"Question {qn} " in r.text or f"question {qn} " in r.text.lower()]
        if not hits:
            continue
        print(f" -- page {pno+1} --")
        for r in rows:
            t = r.text.strip()
            if t:
                print(f"   y={r.y0:6.1f} x={r.x0:5.1f} | {t[:120]}")
    doc.close()

# 1. remaining QP parts questions
qp_rows("wph11-2022-jun", 19)
qp_rows("wph11-2022-oct", 17)

# 2. MS problems
ms_rows("wph11-2021-jan", 16)
ms_rows("wph11-2021-oct", 13)
ms_rows("wph11-2022-jan", 18)
