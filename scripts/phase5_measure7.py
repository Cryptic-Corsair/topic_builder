#!/usr/bin/env python3
"""Phase 5 — measurement pass 7: figure in real MS, bank data shape, 2025 source MS layout."""
import fitz, json

# 1. the p9 vector graph bbox
doc = fitz.open("upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf")
print("===== p9 vector graph =====")
for d in doc[8].get_drawings():
    has_curve = any(item[0] == "c" for item in d["items"])
    if has_curve:
        r = d["rect"]
        print(f"  curve path bbox=({round(r.x0,1)},{round(r.y0,1)})-({round(r.x1,1)},{round(r.y1,1)}) w={round(r.width,1)} h={round(r.height,1)} fill={d['fill']}")
# strokes that are lines forming the graph (x between 100 and 480, y 130..180)
print("  --- line strokes in the graph region y 125..185 ---")
for d in doc[8].get_drawings():
    r = d["rect"]
    if 125 < r.y0 < 185 and 90 < r.x0 < 480 and d["fill"] is None:
        print(f"  stroke ({round(r.x0,1)},{round(r.y0,1)})-({round(r.x1,1)},{round(r.y1,1)}) lw={round(d['width'],2)} n_items={len(d['items'])}")

# 2. bank data shape
print("\n===== bank record shape (2024-jan, first record with ms rows) =====")
bank = json.load(open("pipeline/bank/2024-jan/bank.json"))
qs = bank if isinstance(bank, list) else bank.get("questions", bank)
print("type:", type(bank), "count:", len(qs))
for q in qs[:40]:
    ms = q.get("ms", {})
    rows = ms.get("rows", [])
    if rows and any(r.get("markingPoints") for r in rows):
        print("questionId:", q.get("questionId"), "type:", q.get("type"), "number:", q.get("number"), "total:", q.get("totalMarks"))
        for r in rows[:3]:
            print("  row label:", r.get("label"), "marks:", r.get("marks"))
            for p in (r.get("markingPoints") or [])[:2]:
                print("    pt:", json.dumps(p)[:220])
        break

# find an MCQ and a QWC question too
for q in qs:
    if q.get("type") == "mcq":
        print("\nMCQ record:", q.get("questionId"))
        for r in (q.get("ms", {}).get("rows") or [])[:1]:
            for p in (r.get("markingPoints") or [])[:3]:
                print("  pt:", json.dumps(p)[:200])
        break
for q in qs:
    blob = " ".join(" ".join(p.get("text","") for p in (r.get("markingPoints") or [])) for r in (q.get("ms",{}).get("rows") or []))
    if "assesses" in blob.lower() and "coherent" in blob.lower():
        print("\nQWC record:", q.get("questionId"), "type:", q.get("type"))
        for r in (q.get("ms", {}).get("rows") or [])[:2]:
            print("  row label:", r.get("label"), "marks:", r.get("marks"))
            for p in (r.get("markingPoints") or [])[:2]:
                print("    pt:", json.dumps(p)[:260])
        break
