"""Diag4: raw spans hunting for missing labels; bank stems/lines."""
import json, re, sys
sys.path.insert(0, "/home/z/my-project")
sys.path.insert(0, "/home/z/my-project/pipeline")
import fitz
from engine.spans import build_rows, page_spans

def spans_band(key, pno, y_lo, y_hi, x_lo=25, x_hi=580, src="ms"):
    path = f"pipeline/sources/IAL/physics/U1/{key.split('wph11-')[1]}/{src}.pdf"
    doc = fitz.open(path)
    print("=" * 90)
    print(f"SPANS {key} {src} p{pno} y {y_lo}-{y_hi}:")
    for s in page_spans(doc[pno-1], pno-1):
        if y_lo <= s.y0 <= y_hi and x_lo <= s.x0 <= x_hi:
            print(f"   y={s.y0:6.1f}-{s.y1:6.1f} x={s.x0:6.1f}->{s.x1:6.1f} :: {s.text[:70]!r}")
    doc.close()

def bank_rec(key, qn):
    bank = json.load(open(f"pipeline/bank/{key}/bank.json"))
    rec = next(r for r in bank if r["number"] == qn)
    print("=" * 90)
    print(f"BANK {key} Q{qn} stem lines: {rec['stem']['lines']}")
    print(f"  stem figs: {[(f['page'], f['rect']) for f in rec['stem']['figures']]}")
    for p in rec["parts"]:
        print(f"  part {p['label']} marks={p['marks']} lines={p['lines']}")
        for s in p["subparts"]:
            print(f"    sub {s['label']} marks={s['marks']} lines={s['lines'][:6]}")
    print(f"  qpPages={rec['provenance']['qpPages']}")

# 1. where is 18(c) label? spans on p13 label column + p12 bottom
spans_band("wph11-2022-jan", 13, 30, 220, x_lo=25, x_hi=125)
spans_band("wph11-2022-jan", 12, 590, 680, x_lo=25, x_hi=125)

# 2. 2020-jan Q14 MS page — find the page with Q14 rows
ms_path = "pipeline/sources/IAL/physics/U1/2020-jan/ms.pdf"
doc = fitz.open(ms_path)
for pno in range(len(doc)):
    rows = build_rows(doc[pno], pno, do_ocr=False, x_range=(25, 600),
                      y_range=(40, 810), table_gap=30.0)
    hits = [r for r in rows if re.search(r"(?i)total for question\s*14|^\*?\s*14[\s(]", r.text.strip())]
    if hits:
        print("=" * 90)
        print(f"MS 2020-jan p{pno+1} (Q14 zone):")
        for r in rows:
            t = r.text.strip()
            if t:
                print(f"   y={r.y0:6.1f} x={r.x0:5.1f} | {t[:125]}")
doc.close()

# 3. 2022-jun Q13 MS page 11 raw
spans_band("wph11-2022-jun", 11, 40, 200, x_lo=25, x_hi=580)

# 4. 2021-oct Q15 QP + bank record
bank_rec("wph11-2021-oct", 15)
qp_path = "pipeline/sources/IAL/physics/U1/2021-oct/qp.pdf"
doc = fitz.open(qp_path)
bank = json.load(open("pipeline/bank/wph11-2021-oct/bank.json"))
span = next(r for r in bank if r["number"] == 15)["provenance"]["qpPages"]
print("=" * 90)
print(f"QP 2021-oct Q15 span={span}")
for pno in range(span[0]-1, span[-1]):
    rows = build_rows(doc[pno], pno, do_ocr=False, x_range=(30, 560),
                      y_range=(42, 800), table_gap=25.0)
    for r in rows:
        t = r.text.strip()
        if t:
            print(f"   p{pno+1} y={r.y0:6.1f} x={r.x0:5.1f} | {t[:110]}")
doc.close()

# 5. stored lines pollution check
bank_rec("wph11-2022-jun", 19)
bank_rec("wph11-2022-oct", 17)
bank_rec("wph11-2020-oct", 15)
