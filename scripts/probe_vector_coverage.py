"""Probe: cluster vector drawings on every question page of every session and
report clusters NOT covered by figure rects. This calibrates the furniture
exclusion rules for the new drawing-coverage QA gate using REAL data from all
five sessions (no guesswork)."""
import glob
import json
import fitz

BANK = "/home/z/my-project/pipeline/bank"
SRC = "/home/z/my-project/pipeline/sources"

def fig_rects_for(rec):
    out = []
    figs = list(rec["stem"]["figures"])
    if rec["optionsFigure"]:
        figs.append(rec["optionsFigure"])
    for p in rec["parts"]:
        figs += p["figures"]
        for s in p["subparts"]:
            figs += s.get("figures", [])
    for f in figs:
        if f.get("page") and f.get("rect"):
            out.append((f["page"] - 1, fitz.Rect(f["rect"])))
    return out

FURN = []
def is_furniture(page_rect, r):
    W, H = page_rect.width, page_rect.height
    # side strips (DO NOT WRITE lattice)
    if r.x1 < 30 or r.x0 > 565:
        return True
    # the content frame itself: the exact measured rect 35,36.4→560.3,794.1
    if abs(r.x0 - 35) <= 2 and abs(r.y0 - 36.4) <= 2 and abs(r.x1 - 560.3) <= 2 and abs(r.y1 - 794.1) <= 2:
        return True
    # binding bars / footer / header bands
    if r.y1 < 34 or r.y0 > 800:
        return True
    # content frame lines (thin, hugging the frame)
    if r.x0 <= 37 and r.width > 300 and r.height < 3:
        return True
    if r.x1 >= 558 and r.width > 300 and r.height < 3:
        return True
    if r.y0 <= 38 and r.height < 3 and r.width > 400:
        return True
    if r.y1 >= 792 and r.height < 3 and r.width > 400:
        return True
    # tiny marks (crop marks, checkboxes ~<= 14x14 near left column)
    if r.width <= 15 and r.height <= 15:
        return True
    return False

report = {}
for f in sorted(glob.glob(f"{BANK}/*/bank.json")):
    key = f.split("/")[-2]
    recs = json.load(open(f))
    doc = fitz.open(f"{SRC}/qp-{key}.pdf")
    frects = []
    for rec in recs:
        frects += fig_rects_for(rec)
    pages = sorted({p for p, _ in frects})
    uncovered = []
    for pno in pages:
        page = doc[pno]
        try:
            clusters = page.cluster_drawings()
        except Exception as e:
            uncovered.append(f"p{pno+1}: cluster_drawings failed: {e}")
            continue
        for r in clusters:
            r = fitz.Rect(r)
            if r.is_empty or r.width < 6 or r.height < 6:
                continue
            if is_furniture(page.rect, r):
                continue
            covered = any(p == pno and (fr & r).get_area() > 0.75 * r.get_area()
                          for p, fr in frects)
            if not covered:
                uncovered.append(f"p{pno+1}: {round(r.x0,1)},{round(r.y0,1)}→{round(r.x1,1)},{round(r.y1,1)} ({round(r.width,1)}x{round(r.height,1)})")
    report[key] = uncovered
    print(f"{key}: {len(uncovered)} uncovered vector clusters over {len(pages)} question pages")
    for u in uncovered[:12]:
        print("   ", u)

json.dump(report, open("/tmp/vector_probe.json", "w"), indent=1)
print("\nwrote /tmp/vector_probe.json")
