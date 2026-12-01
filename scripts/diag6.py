"""Diag6: MCQ grid cases, remaining vector items, 2023-jan '6' row check."""
import json, re, sys
sys.path.insert(0, "/home/z/my-project")
sys.path.insert(0, "/home/z/my-project/pipeline")
import fitz
from engine.spans import build_rows
from engine.verify import _item_is_furniture

def page_dump(key, pno):
    qp = f"pipeline/sources/IAL/physics/U1/{key}/qp.pdf"
    doc = fitz.open(qp)
    page = doc[pno - 1]
    print("=" * 95)
    print(f"PAGE {key} p{pno}:")
    for d in page.get_drawings():
        r = fitz.Rect(d["rect"])
        if r.is_empty or r.width < 4 or r.height < 4:
            continue
        if _item_is_furniture({"rect": r}):
            continue
        print(f"  DRAW {round(r.x0,1)},{round(r.y0,1)}->{round(r.x1,1)},{round(r.y1,1)}")
    rows = build_rows(page, pno - 1, do_ocr=False, x_range=(30, 560),
                      y_range=(42, 800), table_gap=25.0)
    for r in rows:
        t = r.text.strip()
        if t:
            print(f"    y={r.y0:6.1f} x={r.x0:5.1f}-{r.x1:5.1f} | {t[:100]}")
    doc.close()

def mcq_records(key, pages):
    bank = json.load(open(f"pipeline/bank/wph11-{key}/bank.json"))
    for rec in bank:
        span = rec["provenance"]["qpPages"]
        if not (min(pages) <= span[0] <= max(pages) or set(range(span[0], span[-1]+1)) & set(pages)):
            continue
        print(f"  REC Q{rec['number']} type={rec['type']} span={span} "
              f"opts={[o['text'][:40] for o in rec['options']]}")
        if rec.get("optionsFigure"):
            print(f"     optionsFigure page={rec['optionsFigure']['page']} rect={rec['optionsFigure']['rect']}")

page_dump("2021-jan", 4)
mcq_records("2021-jan", [4])
page_dump("2023-jun", 2)
mcq_records("2023-jun", [2])
page_dump("2023-jun", 5)
mcq_records("2023-jun", [5])

# 2023-jan: check MS rows for a bogus '6' label + Q14/Q15 structure
bank = json.load(open("pipeline/bank/wph11-2023-jan/bank.json"))
for rec in bank:
    if rec["number"] in (6, 14, 15):
        print(f"2023-jan Q{rec['number']} ms rows: {[(r['label'], r['marks']) for r in rec['ms']['rows']]}")

# 2022-jun Q13(a) MS row spans
ms = "pipeline/sources/IAL/physics/U1/2022-jun/ms.pdf"
doc = fitz.open(ms)
print("=" * 95)
print("2022-jun ms p11 spans y 100-260:")
for s in __import__('engine.spans', fromlist=['page_spans']).page_spans(doc[10], 10):
    if 100 <= s.y0 <= 260:
        print(f"   y={s.y0:6.1f}-{s.y1:6.1f} x={s.x0:6.1f}->{s.x1:6.1f} :: {s.text[:60]!r}")
doc.close()

# 2021-jan remaining vector pages 8, 14
page_dump("2021-jan", 8)
page_dump("2021-jan", 14)
