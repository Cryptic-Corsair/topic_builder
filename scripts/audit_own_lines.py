#!/usr/bin/env python3
"""audit_own_lines.py — measure which bank lines are DELIBERATELY-SHORT
"own lines" in the source paper (data lines like
'mass of cylinder = 0.15 kg') that our paragraph model would JOIN into
flowing prose.

Method: for every session, re-extract the QP rows and map each stored
container line back to its source row (same matching as verify.py's
para-breaks gate). For each line i that is NOT followed by a paraBreak
(and not a figure anchor), compute
    shortness = columnRight(container) - x1_text(row_i)
A prose wrap fills to the column right edge; a deliberately short line
ends far short. This script MEASURES the distributions (paragraph-final
lines vs mid-paragraph lines) so the keep-line rule can be calibrated
on real data, then reports the merge candidates.
"""
import json
import re
import sys
from pathlib import Path

import fitz

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
from engine.spans import build_rows, tidy_markers  # noqa: E402
from engine.qp import merge_qp_fractions  # noqa: E402

REPO = Path("/home/z/my-project")
BANK = REPO / "pipeline/bank"
SRC = REPO / "pipeline/sources/IAL/physics"

MARKS_TAIL_RE = re.compile(r"[ \t]*\|[ \t]*\((\d+)\)\s*$")


def _norm(t: str) -> str:
    t = t.replace("´", "×")
    return re.sub(r"\s+", " ", t).strip().lower()


def text_x1(row) -> float:
    """right edge of the row's TEXT — excludes the marks cell and any
    dotted answer-row furniture (dots live at the far left/right)"""
    xs = []
    for sp in row.spans:
        if sp.x0 >= 495.0:  # marks cell band (RIGHT=510.2)
            continue
        if re.fullmatch(r"[\.\s]*", sp.text or ""):
            continue  # pure dots / whitespace
        xs.append(sp.x1)
    return max(xs) if xs else row.x1


def load_rows(doc):
    rows_by_page = {}
    for pno in range(len(doc)):
        rows = build_rows(doc[pno], pno, do_ocr=False,
                          x_range=(30, 560), y_range=(42, 800),
                          table_gap=25.0)
        rows_by_page[pno] = merge_qp_fractions(rows, doc[pno])
    return rows_by_page


def _fig_rects(rec):
    out = []
    for figs in (rec.get("stem", {}).get("figures", []),
                 *(p.get("figures", []) for p in rec.get("parts", [])),
                 *(sp.get("figures", []) for p in rec.get("parts", [])
                   for sp in p.get("subparts", []))):
        for f in figs:
            out.append((f.get("page", 0) - 1, fitz.Rect(f["rect"])))
    return out


def containers(rec):
    out = [("stem", rec.get("stem") or {})]
    for p in rec.get("parts", []):
        out.append((f"part {p.get('label')}", p))
        for sp in p.get("subparts", []):
            out.append((f"subpart {p.get('label')}/{sp.get('label')}", sp))
    return out


def main():
    stats = {"para_final_short": [], "mid_short": []}
    merge_hits = []
    for sess in sorted(BANK.iterdir()):
        if not sess.is_dir() or sess.name.startswith("."):
            continue
        recs = json.loads((sess / "bank.json").read_text())
        unit = recs[0]["unit"]
        src = SRC / f"U{unit}" / sess.name.split("-", 1)[1] / "qp.pdf"
        if not src.exists():
            print(f"!! missing source {src}")
            continue
        doc = fitz.open(src)
        rows_by_page = load_rows(doc)
        for rec in recs:
            fig_rects = _fig_rects(rec)
            span = rec.get("provenance", {}).get("qpPages") or []
            pages = (sorted(set(range(span[0] - 1, span[-1]))) if span
                     else sorted({p for p, _ in fig_rects}))
            cand = []
            for pno in pages:
                for r in rows_by_page.get(pno, []):
                    if r.text.strip():
                        cand.append((pno, r))
            cursor = 0
            used = set()

            def find_row(line):
                nonlocal cursor
                ln = _norm(line)
                for k in range(cursor, len(cand)):
                    if k in used:
                        continue
                    if ln and ln in _norm(tidy_markers(cand[k][1].text)):
                        used.add(k)
                        cursor = k + 1
                        return cand[k]
                for k, (pno, r) in enumerate(cand):
                    if k in used:
                        continue
                    if ln and ln in _norm(tidy_markers(r.text)):
                        used.add(k)
                        return (pno, r)
                pref = ln[:32]
                if len(pref) >= 16:
                    for k in range(cursor, len(cand)):
                        if k in used:
                            continue
                        if pref in _norm(tidy_markers(cand[k][1].text)):
                            used.add(k)
                            cursor = k + 1
                            return cand[k]
                skel = re.sub(r"\s+", "", ln)
                if len(skel) >= 12:
                    for k in range(cursor, len(cand)):
                        if k in used:
                            continue
                        if skel in re.sub(r"\s+", "", _norm(tidy_markers(cand[k][1].text))):
                            used.add(k)
                            cursor = k + 1
                            return cand[k]
                return None

            for label, cont in containers(rec):
                lines = cont.get("lines") or []
                if len(lines) < 2:
                    continue
                rows = [find_row(l) for l in lines]
                pbreaks = set(cont.get("paraBreaks") or [])
                # column right edge: max text-x1 over the container's own
                # lines (prose wraps reach it)
                colright = max((text_x1(r[1]) for r in rows if r), default=0)
                if colright <= 0:
                    continue
                for i in range(len(lines) - 1):
                    if rows[i] is None or rows[i + 1] is None:
                        continue
                    x1 = text_x1(rows[i][1])
                    short = colright - x1
                    nxt_is_break = (i + 1) in pbreaks
                    nxt = lines[i + 1].strip()
                    cat = "para_final" if nxt_is_break else "mid"
                    rec_ = {
                        "sess": sess.name, "q": rec["number"], "cont": label,
                        "i": i, "short": round(short, 1),
                        "line": lines[i][:60],
                        "next": nxt[:40],
                    }
                    if cat == "para_final":
                        stats["para_final_short"].append(rec_)
                    else:
                        stats["mid_short"].append(rec_)

    mid = stats["mid_short"]
    pf = stats["para_final_short"]
    print(f"mid-paragraph lines: {len(mid)}; paragraph-final lines: {len(pf)}")
    hist = {}
    for r in mid:
        b = int(r["short"] // 20) * 20
        hist[b] = hist.get(b, 0) + 1
    print("shortness histogram (mid-paragraph, bucketed by 20pt):")
    for b in sorted(hist):
        print(f"  {b:4d}-{b+19:4d}: {'#' * min(60, hist[b])} {hist[b]}")
    print("\nmis-merged candidates (mid-paragraph, short >= 80):")
    for r in mid:
        if r["short"] >= 80:
            print(f"  {r['sess']} Q{r['q']} {r['cont']} i={r['i']} short={r['short']}")
            print(f"    line: {r['line']!r}")
            print(f"    next: {r['next']!r}")


if __name__ == "__main__":
    main()
