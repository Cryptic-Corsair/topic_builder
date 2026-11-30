"""Figure containment audit: find axis-label text left/right of crop rects.

For every figure crop in the bank, scan words on the same page whose
vertical span overlaps the rect's y-range but which stick out beyond the
left or right edge (axis labels, units). Prose above/below is ignored.
Reports per-question findings; exit code 1 if any found.
"""
import json
import sys

import fitz

BANK = "/home/z/my-project/pipeline/bank"
SRC = "/home/z/my-project/pipeline/sources"


def fig_entries(rec):
    out = []
    for f in rec.get("figures", []) or []:
        out.append(("stem", f))
    for p in rec.get("parts", []) or []:
        for f in p.get("figures", []) or []:
            out.append((f"part {p.get('label')}", f))
    if rec.get("optionsFigure"):
        out.append(("options", rec["optionsFigure"]))
    return out


def main():
    findings = []
    for sess in ["2024-jan", "2024-jun", "2024-oct", "2025-jan", "2025-jun"]:
        recs = json.load(open(f"{BANK}/{sess}/bank.json"))
        doc = fitz.open(f"{SRC}/qp-{sess}.pdf")
        for rec in recs:
            for owner, f in fig_entries(rec):
                rect = fitz.Rect(*f["rect"])
                page = doc[f["page"] - 1]
                for w in page.get_text("words"):
                    wr = fitz.Rect(w[:4])
                    # vertical overlap with rect, sticking out horizontally
                    vo = min(wr.y1, rect.y1) - max(wr.y0, rect.y0)
                    if vo <= 0:
                        continue
                    left_out = wr.x1 <= rect.x0 and wr.x1 > rect.x0 - 45
                    right_out = wr.x0 >= rect.x1 and wr.x0 < rect.x1 + 45
                    if not (left_out or right_out):
                        continue
                    t = w[4]
                    # ignore obvious prose that continues across (long words)
                    if len(t) > 18:
                        continue
                    findings.append({
                        "q": rec["questionId"], "owner": owner,
                        "side": "L" if left_out else "R",
                        "text": t, "gap": round((rect.x0 - wr.x1) if left_out
                                                else (wr.x0 - rect.x1), 1),
                        "dist_y": round(w[1] - rect.y0, 1),
                    })
    for f in findings:
        print(f"{f['q']:16s} {f['owner']:10s} side={f['side']} gap={f['gap']:5.1f}pt "
              f"text={f['text']!r}")
    print(f"\n{len(findings)} potential side-label misses")
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
