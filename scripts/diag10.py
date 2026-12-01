"""Diag10: MCQ option pages, containment case, remaining vector items."""
import json, re, sys
sys.path.insert(0, "/home/z/my-project")
sys.path.insert(0, "/home/z/my-project/pipeline")
import fitz
from engine.spans import build_rows
from engine.verify import _item_is_furniture

def page_dump(key, pno, figrects=True):
    qp = f"pipeline/sources/IAL/physics/U1/{key}/qp.pdf"
    doc = fitz.open(qp)
    page = doc[pno - 1]
    print("=" * 95)
    print(f"PAGE {key} p{pno}:")
    if figrects:
        bank = json.load(open(f"pipeline/bank/wph11-{key}/bank.json"))
        for rec in bank:
            def add(tag, f):
                if f.get("page") == pno:
                    print(f"  FIG Q{rec['number']} {tag} rect={f['rect']}")
            for f in rec["stem"]["figures"]:
                add("stem", f)
            if rec.get("optionsFigure"):
                add("opts", rec["optionsFigure"])
            for p in rec["parts"]:
                for f in p["figures"]:
                    add(f"part{p['label']}", f)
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
            print(f"    y={r.y0:6.1f} x={r.x0:5.1f}-{r.x1:5.1f} | {t[:95]}")
    doc.close()

page_dump("2020-jan", 3)
page_dump("2020-oct", 3)
page_dump("2022-jun", 8)

# 2021-jan Q15 figure rects
bank = json.load(open("pipeline/bank/wph11-2021-jan/bank.json"))
rec = next(r for r in bank if r["number"] == 15)
print("=" * 95)
print("2021-jan Q15 figures:", [(f["page"], f["rect"]) for f in rec["stem"]["figures"]])
rec18 = next(r for r in bank if r["number"] == 18)
print("2022-jan Q18 figures:", [(f["page"], f["rect"]) for f in rec18["stem"]["figures"]] if rec18 else None)
