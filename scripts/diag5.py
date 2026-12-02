"""Diag5: measurements for MS label column, top band, vector items."""
import json, re, sys
sys.path.insert(0, "/home/z/my-project")
sys.path.insert(0, "/home/z/my-project/pipeline")
import fitz
from engine.spans import page_spans, build_rows
from engine.verify import _item_is_furniture

SESS = ["2020-jan", "2020-oct", "2021-jan", "2021-jun", "2021-oct", "2022-jan",
        "2022-jun", "2022-oct", "2023-jan", "2023-jun", "2023-oct",
        "2024-jan", "2024-jun", "2024-oct", "2025-jan", "2025-jun"]

print("### 1. MS spans x0 in [85, 130): where does the answer column start per file?")
for s in SESS:
    doc = fitz.open(f"pipeline/sources/IAL/physics/U1/{s}/ms.pdf")
    xs = {}
    labels_max = 0.0
    for pno in range(len(doc)):
        for sp in page_spans(doc[pno], pno):
            t = sp.text.strip()
            if not t:
                continue
            if re.fullmatch(r"\*?\d{1,2}(\([a-h]\))?(\([ivx]{1,4}\)){0,2}\)?", t):
                labels_max = max(labels_max, sp.x0)
            if 85 <= sp.x0 < 130:
                xs.setdefault(round(sp.x0, 1), set()).add(t[:20])
    top = sorted(xs.items())[:14]
    print(f"  {s}: maxLabelX0={labels_max:.1f}")
    for x, ts in top:
        print(f"     x={x}: {list(ts)[:3]}")
    doc.close()

print("### 2. MS spans above y=45 (potential furniture)")
for s in SESS:
    doc = fitz.open(f"pipeline/sources/IAL/physics/U1/{s}/ms.pdf")
    seen = []
    for pno in range(len(doc)):
        for sp in page_spans(doc[pno], pno):
            if (sp.y0 + sp.y1) / 2 < 45 and sp.text.strip():
                seen.append((pno + 1, round(sp.y0, 1), sp.text.strip()[:40]))
    uniq = sorted(set(seen))[:8]
    print(f"  {s}: {len(seen)} spans; sample: {uniq}")
    doc.close()

print("### 3. Vector items flagged + context")
def vec_ctx(key, pages):
    qp = f"pipeline/sources/IAL/physics/U1/{key}/qp.pdf"
    doc = fitz.open(qp)
    bank = json.load(open(f"pipeline/bank/wph11-{key}/bank.json"))
    fig_rects = []
    for rec in bank:
        def add(f):
            if f.get("page"):
                fig_rects.append((f["page"] - 1, fitz.Rect(f["rect"])))
        for f in rec["stem"]["figures"]:
            add(f)
        if rec.get("optionsFigure"):
            add(rec["optionsFigure"])
        for p in rec["parts"]:
            for f in p["figures"]:
                add(f)
            for sp2 in p["subparts"]:
                for f in sp2.get("figures", []):
                    add(f)
    for pno in pages:
        page = doc[pno - 1]
        rows = build_rows(page, pno - 1, do_ocr=False, x_range=(30, 560),
                          y_range=(42, 800), table_gap=25.0)
        print(f"  --- {key} p{pno} drawings ---")
        for d in page.get_drawings():
            r = fitz.Rect(d["rect"])
            if r.is_empty or r.width < 4 or r.height < 4:
                continue
            if _item_is_furniture({"rect": r}):
                continue
            cov = 0.0
            for p, fr in fig_rects:
                if p == pno - 1:
                    cov = max(cov, (fr & r).get_area())
            frac = cov / r.get_area() if r.get_area() else 1.0
            if frac < 0.9:
                print(f"    DRAW {round(r.x0,1)},{round(r.y0,1)}->{round(r.x1,1)},{round(r.y1,1)} "
                      f"cov={round(frac*100)}%")
        print(f"    rows near:")
        for r in rows:
            print(f"      y={r.y0:6.1f} x={r.x0:5.1f} | {r.text.strip()[:95]}")
    doc.close()

vec_ctx("2020-jan", [3])
vec_ctx("2021-jun", [10])
vec_ctx("2022-jan", [22])
vec_ctx("2022-jun", [8])
