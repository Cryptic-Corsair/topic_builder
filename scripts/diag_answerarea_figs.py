#!/usr/bin/env python3
"""Diagnostic: find figures anchored to a part with position=before,
afterLine=0 (i.e. rendered immediately before the part's first text row),
and check whether the figure actually sits BELOW the previous part's
marks '(N)' row in the source PDF — the answer-area misattribution class."""
import json, re, fitz
from pathlib import Path

BANK = Path("pipeline/bank")
SRC = Path("pipeline/sources/IAL/physics/U1")
PART_RE = re.compile(r"^\(?([a-h])\)?[\t .]")
MARKS_RE = re.compile(r"^\((\d{1,2})\)\s*$")

report = []
for sdir in sorted(BANK.iterdir()):
    if not sdir.is_dir() or sdir.name.startswith("_"):
        continue
    bank_file = sdir / "bank.json"
    if not bank_file.exists():
        continue
    data = json.loads(bank_file.read_text())
    questions = data if isinstance(data, list) else data.get("questions", [])
    qp_path = SRC / sdir.name.replace("wph11-", "") / "qp.pdf"
    doc = fitz.open(qp_path) if qp_path.exists() else None
    for q in questions:
        qnum = q.get("number")
        parts = q.get("parts", [])
        for pi, p in enumerate(parts):
            for f in p.get("figures", []):
                if f.get("position") != "before":
                    continue
                al = f.get("afterLine", 0)
                if al != 0:
                    continue
                # candidate: figure rendered immediately before part text.
                # does the PREVIOUS part have a marks row below its text and
                # above the figure on the same/earlier page?
                prev = parts[pi - 1] if pi > 0 else None
                entry = {
                    "session": sdir.name, "q": qnum, "part": p.get("label"),
                    "fig": Path(f["path"]).name, "rect": f["rect"],
                    "page": f.get("page"), "prevPart": prev.get("label") if prev else None,
                    "prevMarks": prev.get("marks") if prev else None,
                }
                # locate marks row + part label rows on the figure's page
                if doc:
                    page = doc[f.get("page", 1) - 1]
                    fig_y0 = f["rect"][1]
                    rows = []
                    d = page.get_text("dict")
                    for block in d["blocks"]:
                        if block["type"] != 0: continue
                        for line in block["lines"]:
                            t = "".join(s["text"] for s in line["spans"]).strip()
                            if t:
                                rows.append((round(line["bbox"][1], 1), round(line["bbox"][0], 1), t))
                    rows.sort()
                    # marks rows above the figure (same page)
                    marks_above = [r for r in rows if r[2] in (f"({prev.get('marks')})" if prev else ()) or MARKS_RE.match(r[2])]
                    entry["marksRowsAboveFig"] = [
                        {"y": r[0], "x": r[1], "t": r[2][:12]} for r in marks_above if r[0] < fig_y0
                    ][-3:]
                    # is there a '(prev.marks)' row above fig?
                    if prev and prev.get("marks"):
                        tgt = f"({prev['marks']})"
                        entry["prevMarksAbove"] = any(
                            r[0] < fig_y0 and r[2].replace(" ", "") == tgt for r in rows)
                report.append(entry)

for e in report:
    print(json.dumps(e))
print(f"\nTOTAL candidates: {len(report)}")
