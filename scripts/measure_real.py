"""Measure exact vector geometry of the real WPH11 paper + mark scheme."""
import fitz, json, sys

QP = "upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"
MS = "upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf"

def dump_drawings(doc, pno, label, max_items=400):
    page = doc[pno]
    print(f"\n===== {label} page {pno+1} =====  rect={page.rect}")
    draws = page.get_drawings()
    print(f"drawings: {len(draws)}")
    for i, d in enumerate(draws[:max_items]):
        r = d["rect"]
        w = r.x1 - r.x0, 
        kinds = "".join(it[0] for it in d["items"])  # l=line, re=rect, c=curve, qu=quad
        fill = d.get("fill"); stroke = d.get("color")
        dash = d.get("dashes")
        wdt = d.get("width")
        fmt = lambda c: None if c is None else tuple(round(v,2) for v in c)
        print(f"[{i:3d}] kind={kinds:14s} rect=({r.x0:6.1f},{r.y0:6.1f},{r.x1:6.1f},{r.y1:6.1f}) w={r.width:6.1f} h={r.height:6.1f} stroke={fmt(stroke)} fill={fmt(fill)} lw={wdt} dash={dash}")

def dump_text(doc, pno, label, filt=None):
    page = doc[pno]
    print(f"\n----- {label} page {pno+1} text spans -----")
    d = page.get_text("dict")
    for b in d["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                t = s["text"].strip()
                if not t: continue
                if filt and filt not in t and filt not in s["font"]: continue
                dir_ = l.get("dir", (1,0))
                print(f"  {s['font'][:28]:28s} {s['size']:5.1f} dir={dir_} bbox=({s['bbox'][0]:6.1f},{s['bbox'][1]:6.1f},{s['bbox'][2]:6.1f},{s['bbox'][3]:6.1f}) {t[:60]!r}")

doc = fitz.open(QP)
dump_drawings(doc, 0, "QP-cover", 120)
dump_text(doc, 0, "QP", )
dump_drawings(doc, 1, "QP-MCQ", 200)
dump_drawings(doc, 8, "QP-SectionB", 200)
dump_text(doc, 8, "QP", filt="Turn")
dump_drawings(doc, 26, "QP-formulae", 60)
doc.close()

doc = fitz.open(MS)
print("\n\n########## MARK SCHEME ##########")
for i in range(min(3, len(doc))):
    for f in doc[i].get_fonts():
        print(f"MS page {i+1}: {f[3]} {f[2]}")
dump_drawings(doc, 5, "MS-table", 160)
dump_text(doc, 5, "MS")
doc.close()
