"""Diag3: bank MS rows, full MS pages, raw spans of total rows."""
import json, re, sys
sys.path.insert(0, "/home/z/my-project")
sys.path.insert(0, "/home/z/my-project/pipeline")
import fitz
from engine.spans import build_rows, page_spans

def bank_ms(key, qn):
    bank = json.load(open(f"pipeline/bank/{key}/bank.json"))
    rec = next(r for r in bank if r["number"] == qn)
    print("=" * 90)
    print(f"BANK {key} Q{qn}: parts={[(p['label'], p['marks'], [(s['label'], s['marks']) for s in p['subparts']]) for p in rec['parts']]}")
    print(f"  ms.total={rec['ms']['total']}")
    for row in rec["ms"]["rows"]:
        mps = "; ".join(
            (mp["text"][:70] + (f" [m={mp['marks']}]" if mp["marks"] is not None else ""))
            for mp in row["markingPoints"])
        print(f"  row {row['label']} marks={row['marks']} pages={row['pages']}")
        for mp in row["markingPoints"]:
            print(f"     mp marks={mp['marks']} :: {mp['text'][:150]}")

def ms_page(key, pno):
    ms = f"pipeline/sources/IAL/physics/U1/{key.split('wph11-')[1]}/ms.pdf"
    doc = fitz.open(ms)
    print("=" * 90)
    print(f"MS PAGE {key} p{pno}:")
    rows = build_rows(doc[pno-1], pno-1, do_ocr=False, x_range=(25, 600),
                      y_range=(40, 810), table_gap=30.0)
    for r in rows:
        t = r.text.strip()
        if t:
            print(f"   y={r.y0:6.1f} x={r.x0:5.1f} | {t[:130]}")
    doc.close()

def ms_spans_row(key, pno, y_lo, y_hi):
    """Raw spans in a y-band of an MS page."""
    ms = f"pipeline/sources/IAL/physics/U1/{key.split('wph11-')[1]}/ms.pdf"
    doc = fitz.open(ms)
    print("=" * 90)
    print(f"MS SPANS {key} p{pno} y {y_lo}-{y_hi}:")
    for s in page_spans(doc[pno-1], pno-1):
        if y_lo <= s.y0 <= y_hi:
            print(f"   y={s.y0:6.1f} x={s.x0:6.1f}->{s.x1:6.1f} size={s.size:.1f} :: {s.text[:60]!r}")
    doc.close()

bank_ms("wph11-2022-jan", 18)
ms_page("wph11-2022-jan", 13)
bank_ms("wph11-2021-oct", 15)
bank_ms("wph11-2021-oct", 17)
bank_ms("wph11-2020-jan", 14)
bank_ms("wph11-2021-jan", 16)
ms_spans_row("wph11-2021-jan", 12, 700, 715)
bank_ms("wph11-2022-jun", 13)
