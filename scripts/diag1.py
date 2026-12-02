"""Diagnose marks_sum / ms_linkage failures: dump QP rows + bank record parts."""
import json, re, sys
sys.path.insert(0, "/home/z/my-project")
sys.path.insert(0, "/home/z/my-project/pipeline")
import fitz
from engine.qp import TOTAL_RE, is_dotted_row, strip_dots, is_artifact_row
from engine.spans import build_rows, tidy_markers

CASES = [
    ("wph11-2020-jan", 13), ("wph11-2020-jan", 14),
    ("wph11-2020-oct", 15),
    ("wph11-2022-jun", 19),
    ("wph11-2022-oct", 17),
]

for key, qn in CASES:
    qp = f"pipeline/sources/IAL/physics/U1/{key.split('wph11-')[1]}/qp.pdf"
    bank = json.load(open(f"pipeline/bank/{key}/bank.json"))
    rec = next(r for r in bank if r["number"] == qn)
    span = rec["provenance"]["qpPages"]
    doc = fitz.open(qp)
    print("=" * 100)
    print(f"{key}  Q{qn}  type={rec['type']} total={rec['totalMarks']} span={span}")
    print(f"parts: {[(p['label'], p['marks'], len(p['lines'])) for p in rec['parts']]}")
    print(f"subparts: {[(p['label'], [s['label'] for s in p['subparts']]) for p in rec['parts']]}")
    print(f"ms rows: {[(r['label'], r['marks']) for r in rec['ms']['rows']]}  ms total={rec['ms']['total']}")
    print("-- QP rows in span (page, y0, x0, marks? text) --")
    for pno in range(span[0] - 1, span[-1]):
        rows = build_rows(doc[pno], pno, do_ocr=False, x_range=(30, 560),
                          y_range=(42, 800), table_gap=25.0)
        for r in rows:
            t = r.text.strip()
            if not t:
                continue
            mk = " <MARKS>" if re.match(r"^\((\d+)\)$", t) else ""
            if is_dotted_row(r):
                t = "[dots] " + strip_dots(t)
            art = " <ARTIFACT>" if is_artifact_row(r) else ""
            print(f"  p{pno+1} y={r.y0:6.1f} x={r.x0:5.1f} | {t[:110]}{mk}{art}")
    doc.close()
