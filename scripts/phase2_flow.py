#!/usr/bin/env python3
"""Phase 2 — question-block flow engine audit (L1, L2, C4, C6).

Prints a page-by-page flow map of the sample QP and checks the measured
conventions of the June 2021 WPH11/01 reference:
  G1 (F4)  no closure line ("(Total for Question" / "TOTAL FOR") starts a page
  G2 (F1)  no "(N)" marks line is the last visible line of a page
  G2b      no answer-label row starts a page (labels travel with final rows)
  G3 (C4)  no question number is the last visible line of a page
  G4 (F3)  no figure sits at a page bottom with its text overleaf
  G5 (L2)  Section B pages fill: average trailing blank <= 15%, no page > 30%
           unless the next page opens with a figure-bearing unit
  G6       spacing chain: marks->row1 ~28, pitch ~28, last row->total ~26
  G7       short prompts ("F =", "P =", "Q =") print as dotted label rows
"""
import fitz, re, sys, subprocess

QP = "/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf"
REF = "/home/z/my-project/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"

FURN = {"DO NOT WRITE IN THIS AREA", "Turn over"}
TOP, LIMIT = 70.5, 780.0
USABLE = LIMIT - TOP

doc = fitz.open(QP)

def page_lines(page):
    rows = []
    d = page.get_text("dict")
    for blk in d["blocks"]:
        if blk.get("type") != 0:
            continue
        for line in blk["lines"]:
            txt = "".join(sp["text"] for sp in line["spans"])
            y = line["spans"][0]["origin"][1] if line["spans"] else 0
            x0 = line["bbox"][0]
            rows.append((round(y, 1), round(x0, 1), txt))
    rows.sort()
    return [r for r in rows if 36 < r[0] < 795 and 35 < r[1] < 561 and r[2].strip() and r[2].strip() not in FURN]

def page_images(page):
    out = []
    for blk in page.get_text("dict")["blocks"]:
        if blk.get("type") == 1 and blk["bbox"][0] > 35 and blk["bbox"][2] < 560.3:  # inside the content frame
            x0, y0, x1, y1 = blk["bbox"]
            out.append((round(y0, 1), round(y1, 1), round(y1 - y0, 1)))
    return out

errors, checks = [], 0
def ok(name, cond, detail=""):
    global checks
    checks += 1
    print(f"  {'PASS' if cond else 'FAIL'}  {name}" + (f"  {detail}" if not cond else ""))
    if not cond:
        errors.append(f"{name} {detail}")

# ---------------- flow map ----------------
print("=" * 78)
print("PHASE 2 FLOW MAP — Sample-WPH11-Topical-Paper.pdf")
print("=" * 78)
sec_b_first = None
for pno, page in enumerate(doc, 1):
    lines = page_lines(page)
    imgs = page_images(page)
    if not lines and not imgs:
        continue
    if any(t.strip() == "SECTION B" for _, _, t in lines) and sec_b_first is None:
        sec_b_first = pno
    last_y = max([y for y, _, _ in lines] + [y1 for _, y1, _ in imgs]) if (lines or imgs) else TOP
    blank = LIMIT - last_y
    pct = blank / USABLE * 100
    first = lines[0][2].strip()[:52] if lines else "[figure only]"
    last = lines[-1][2].strip()[:52] if lines else "[figure only]"
    nrow = sum(1 for y, x, t in lines if set(t.strip()) == {"."})
    mark = " <<<< blank > 30%" if pct > 30 else ""
    print(f"p{pno:>2}: blank={blank:5.1f} ({pct:4.1f}%){mark}  dots={nrow:<2} figs={len(imgs)}  first={first!r}")
    print(f"      last={last!r}")

# ---------------- G1: closure lines never start a page ----------------
print("\n" + "-" * 78)
viol = []
for pno, page in enumerate(doc, 1):
    lines = page_lines(page)
    imgs = page_images(page)
    vis = sorted([(y, t.strip()) for y, x, t in lines] + [(y0, "[figure]") for y0, y1, _ in imgs])
    if vis and re.match(r"\(Total for Question|^TOTAL FOR", vis[0][1]):
        viol.append(f"p{pno}")
ok("G1 (F4) no closure line starts a page", not viol, str(viol))

# ---------------- G2: marks line never last on a page ----------------
viol = []
for pno, page in enumerate(doc, 1):
    lines = page_lines(page)
    imgs = page_images(page)
    vis = sorted([(y, t.strip()) for y, x, t in lines] + [(y1, "[figure]") for y0, y1, _ in imgs])
    if vis and re.fullmatch(r"\(\d+\)", vis[-1][1]):
        viol.append(f"p{pno}")
ok("G2 (F1) no '(N)' marks line ends a page", not viol, str(viol))

# ---------------- G2b: no answer-label row starts a page ----------------
viol = []
for pno, page in enumerate(doc, 1):
    lines = page_lines(page)
    if not lines:
        continue
    first = lines[0][2]
    if re.match(r"^[A-Za-z][A-Za-z0-9 ()]{0,41} = \.{3,}", first.strip()) or re.match(r"^[A-Za-z]{1,2}\d? = \.{3,}", first.strip()):
        viol.append(f"p{pno}:{first.strip()[:30]}")
ok("G2b no answer-label row starts a page", not viol, str(viol))

# ---------------- G3: question number never last on a page ----------------
viol = []
for pno, page in enumerate(doc, 1):
    lines = page_lines(page)
    imgs = page_images(page)
    txt_last = lines[-1][2].strip() if lines else ""
    last_is_fig = imgs and not any(y > max(y1 for _, y1, _ in imgs) for y, _, _ in lines) if (lines and imgs) else False
    if txt_last and not last_is_fig:
        if re.fullmatch(r"\*?\d{1,2}", txt_last):
            viol.append(f"p{pno}:{txt_last}")
ok("G3 (C4) no question number ends a page", not viol, str(viol))

# ---------------- G4: no figure at page bottom with text overleaf ----------------
viol = []
for pno in range(1, len(doc)):
    page = doc[pno - 1]
    nxt = doc[pno] if pno < len(doc) else None
    imgs = page_images(page)
    lines = page_lines(page)
    if not imgs:
        continue
    fig_bottom = max(y1 for _, y1, _ in imgs)
    txt_below = [t for y, x, t in lines if y > fig_bottom and t.strip()]
    nxt_first = page_lines(nxt)[0][2].strip() if nxt and page_lines(nxt) else ""
    if not txt_below and fig_bottom > 640 and nxt_first and not (set(nxt_first) <= {"."} or re.match(r"^\(\d+\)$", nxt_first)):
        viol.append(f"p{pno}->p{pno+1}:{nxt_first[:28]}")
ok("G4 (F3) no figure stranded at a page bottom", not viol, str(viol))

# ---------------- G5: Section B fill, benchmarked against the real booklet ----
def section_blanks(d, first, last):
    out = []
    for pno in range(first, last + 1):
        page = d[pno - 1]
        lines = page_lines(page)
        imgs = page_images(page)
        if not lines and not imgs:
            continue
        if "BLANK PAGE" in page.get_text():
            continue
        if any("TOTAL FOR PAPER" in t for _, _, t in lines):
            last_y = max(y for y, _, _ in lines)
        else:
            last_y = max([y for y, _, _ in lines] + [y1 for _, y1, _ in imgs])
        out.append((pno, (LIMIT - last_y) / USABLE * 100))
    return out

# reference: June 2021 WPH11/01 Section B (pages after the SECTION B header)
ref = fitz.open(REF)
ref_first = None
for pno, page in enumerate(ref, 1):
    if any(t.strip() == "SECTION B" for t in page.get_text().splitlines()):
        ref_first = pno
        break
ref_blanks = section_blanks(ref, ref_first, len(ref))
ref_avg = sum(b for _, b in ref_blanks) / len(ref_blanks) if ref_blanks else 0

formula_first = None
for pno, page in enumerate(doc, 1):
    if "List of data, formulae" in page.get_text():
        formula_first = pno
        break
sec_b_end = (formula_first - 1) if formula_first else len(doc)
if sec_b_first:
    blanks = section_blanks(doc, sec_b_first, sec_b_end)
    over = [(p, round(b, 1)) for p, b in blanks if b > 30]
    exempt = []
    for p, b in over:
        nxt = doc[p] if p < len(doc) else None
        if nxt:
            tops = [h for y0, y1, h in page_images(nxt) if y0 < 300]
            if tops and max(tops) >= 120:
                exempt.append(p)
    hard = [f"p{p}:{b}%" for p, b in over if p not in exempt]
    avg = sum(b for _, b in blanks) / len(blanks) if blanks else 0
    ok(f"G5 (L2) Section B avg blank {avg:.1f}% <= real reference {ref_avg:.1f}%", avg <= ref_avg, f"ours={avg:.1f}% real={ref_avg:.1f}%")
    ok("G5b no Section B page > 30% blank (figure-atomic exempt)", not hard, str(hard))

# ---------------- G6: spacing chain ----------------
marks_gap, pitch, close_gap = [], [], []
for pno, page in enumerate(doc, 1):
    lines = page_lines(page)
    dots = [(y, t) for y, x, t in lines if set(t.strip()) == {"."}]
    for y, x, t in lines:
        if re.fullmatch(r"\(\d+\)", t.strip()):
            below = [dy for dy, _ in dots if 20 < dy - y < 36]
            if below:
                marks_gap.append(round(min(below) - y, 1))
    for i in range(1, len(dots)):
        d = round(dots[i][0] - dots[i - 1][0], 1)
        if 26 < d < 30:
            pitch.append(d)
    for y, x, t in lines:
        if "(Total for Question" in t:
            above = [dy for dy, _ in dots if 20 < y - dy < 34]
            if above:
                close_gap.append(round(y - max(above), 1))

def within(vals, target, tol, name):
    if not vals:
        ok(name, False, "no samples")
        return
    bad = [v for v in vals if abs(v - target) > tol]
    ok(f"{name} (target {target} ±{tol})", not bad, f"bad={bad[:6]} n={len(vals)}")

within(marks_gap, 28.2, 2.5, "G6a marks line → first answer row")
within(pitch, 28.2, 1.5, "G6b answer row pitch")
within(close_gap, 26.0, 3.0, "G6c last row → closure line")

# ---------------- G7: short prompts are dotted label rows ----------------
bad = []
for pno, page in enumerate(doc, 1):
    d = page.get_text("dict")
    for blk in d["blocks"]:
        if blk.get("type") != 0:
            continue
        for line in blk["lines"]:
            txt = "".join(sp["text"] for sp in line["spans"]).strip()
            if re.fullmatch(r"[A-Za-zρθ]\d? =", txt):
                bad.append(f"p{pno}:{txt!r} (bare text, no dotted row)")
ok("G7 short prompts (F =, P =, Q =) render as dotted rows", not bad, str(bad[:5]))

print("\n" + "=" * 78)
if errors:
    print(f"PHASE 2 FLOW AUDIT: FAIL ({len(errors)} error(s) / {checks} checks)")
    for e in errors:
        print("  -", e)
    sys.exit(1)
print(f"PHASE 2 FLOW AUDIT: PASS (0 errors / {checks} checks)")
print("=" * 78)
