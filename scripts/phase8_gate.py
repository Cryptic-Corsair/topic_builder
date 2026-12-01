#!/usr/bin/env python3
"""Phase 8 gate — typography and alignment fidelity (T1-T7).

Locks the measured real-booklet conventions into the regression suite:
  T1  answer dot rows span the full measured width (42.5 -> ~550)
  T2  question text column: number at 42.5 (bold), text tab 60.9, wraps 60.9,
      line ends <= 552 (the real wraps at 550.1, not at the marks stop 510.2)
  T3  MCQ options: letter 86.5, first text glyph 104.5, box top baseline-9.1,
      24pt pitch, question-line -> option A = 33, option D -> total = 24
  T4  shared-stem MCQs: centred bold header, context paragraphs on the full
      column, ONE numbered question line carrying the paper's number
  T5  written parts: label 60.2, text 79.4, marks "(n)" end at 510.2 on the
      baseline +14, first answer row +28.1
  T6  totals: "(Total for ...)" ends 510.2, MCQ rule +3.3 under it
  T7  no Tc leak: text drawn after dot rows keeps its computed width

Exit code 0 and "PHASE 8 GATE: PASS" = gate passed.
"""
import subprocess, sys, re
import pymupdf

ROOT = "/home/z/my-project"
QP = f"{ROOT}/download/Sample-WPH11-Topical-Paper.pdf"

errors: list[str] = []
checks = 0

def ok(name, cond, detail=""):
    global checks
    checks += 1
    if cond:
        print(f"  PASS  {name}")
    else:
        print(f"  FAIL  {name}  {detail}")
        errors.append(f"{name} {detail}")

def close(a, b, tol):
    return abs(a - b) <= tol

print("=" * 72)
print("PHASE 8 GATE — typography and alignment fidelity")
print("=" * 72)
print("[build] regenerating the 12-question sample ...")
r = subprocess.run("npx tsx scripts/sample-pdf.ts", cwd=ROOT, shell=True,
                   capture_output=True, text=True)
if r.returncode != 0:
    print(r.stdout[-1500:], r.stderr[-1500:])
    sys.exit("build failed")

doc = pymupdf.open(QP)

def spans(page):
    out = []
    d = doc[page].get_text("dict")
    for blk in d["blocks"]:
        for line in blk.get("lines", []):
            for s in line["spans"]:
                out.append(s)
    return out

def rawchars(page):
    out = []
    d = doc[page].get_text("rawdict")
    for blk in d["blocks"]:
        for line in blk.get("lines", []):
            for s in line["spans"]:
                for ch in s.get("chars", []):
                    out.append((ch["c"], ch["bbox"], s))
    return out

# ---------------------------------------------------------------- T1 dots
print("\nT1 — answer dot rows span the full measured width")
dot_rows, bare_rows = [], []
for pno in range(1, len(doc)):
    for s in spans(pno):
        t = s["text"].strip()
        if t and set(t) == {"."} and len(t) > 40 and s["size"] < 8:
            dot_rows.append((pno, s))
            if s["bbox"][0] < 50:            # bare answer rows; label rows start after the label
                bare_rows.append((pno, s))
ok("T1.1 dot rows exist", len(dot_rows) >= 30, f"n={len(dot_rows)}")
full = [p for p, s in bare_rows if close(s["bbox"][0], 42.5, 1.0) and s["bbox"][2] >= 547]
ok("T1.2 every bare dot row spans 42.5 → ≥547 (real 550.1)", len(full) == len(bare_rows),
   f"{len(full)}/{len(bare_rows)}")
widths = sorted({round(s["bbox"][2] - s["bbox"][0]) for _, s in bare_rows})
ok("T1.3 dot advance uniform (single row width)", len(widths) <= 2, f"widths={widths[:4]}")

# ---------------------------------------------------------------- T2 question text
print("\nT2 — question text column (tab 60.9, wrap 550.1, bold numbers)")
def line_texts(page):
    out = []
    d = doc[page].get_text("dict")
    for blk in d["blocks"]:
        for line in blk.get("lines", []):
            out.append((line, "".join(s["text"] for s in line["spans"])))
    return out

qglyphs, qnums = [], []
for pno in range(1, len(doc)):
    for s in spans(pno):
        # bold question-number span at the left margin
        if (re.fullmatch(r"\*?\d{1,2}", s["text"].strip()) and s["bbox"][0] < 45
                and s["size"] > 10 and "Bold" in s["font"]):
            qnums.append((pno, s["font"], s["size"]))
            ny = s["origin"][1]
            # first text glyph on the same baseline to the right of the number
            cands = [(bb[0], bb) for c, bb, s2 in rawchars(pno)
                     if c.strip() and bb[0] > 50 and abs(s2["origin"][1] - ny) < 2]
            if cands:
                cands.sort()
                qglyphs.append((pno, cands[0][0]))
ok("T2.1 ≥10 numbered question lines found", len(qglyphs) >= 10, f"n={len(qglyphs)}")
ok("T2.2 question text tab stop 60.9 (all numbers, ±1.5)",
   all(close(x, 60.9, 1.5) for _, x in qglyphs),
   str([x for _, x in qglyphs[:6]]))
ok("T2.3 question numbers bold", all("Bold" in f for _, f, _ in qnums),
   str([f for _, f, _ in qnums[:4]]))
# wrapped lines + line ends
wrap_ok, ends_ok = True, True
n_wrap = 0
for pno in range(1, len(doc)):
    d = doc[pno].get_text("dict")
    for blk in d["blocks"]:
        for line in blk.get("lines", []):
            x0 = line["bbox"][0]
            if 59 < x0 < 63 and len(line["spans"]) >= 1 and line["bbox"][2] > 300:
                n_wrap += 1
                if not close(x0, 60.9, 1.5):
                    wrap_ok = False
            txt = "".join(s["text"] for s in line["spans"]).strip()
            if txt and x0 > 40 and x0 < 120 and len(txt) > 60 and line["bbox"][2] > 553.5:
                ends_ok = False
ok("T2.4 body wraps at the 60.9 hanging indent", n_wrap >= 8 and wrap_ok, f"n={n_wrap}")
ok("T2.5 no question text runs past 553.5 (wrap edge 550.1)", ends_ok)

# ---------------------------------------------------------------- T3 MCQ options
print("\nT3 — MCQ option geometry")
# Q3 (centre of gravity) is the text-option MCQ: letters at 86.5
letters = [(s["bbox"], s["origin"][1]) for s in spans(2)
           if re.fullmatch(r"[ABCD]", s["text"].strip()) and 84 < s["bbox"][0] < 88]
ok("T3.1 four option letters at x 86.5", len(letters) == 4, f"n={len(letters)}")
pitches = [round(letters[i + 1][1] - letters[i][1], 1) for i in range(len(letters) - 1)]
ok("T3.2 option pitch 24pt", all(close(p, 24, 0.6) for p in pitches), f"pitches={pitches}")
# first text glyph of each option at 104.5 (first char per option-letter baseline)
let_bases = [origin for _, origin in letters]
opt_glyphs = []
for lb in let_bases:
    cands = [bb[0] for c, bb, s in rawchars(2)
             if c.strip() and bb[0] > 95 and abs(s["origin"][1] - lb) < 2]
    if cands:
        opt_glyphs.append(min(cands))
ok("T3.3 option first text glyph at 104.5 (±1.5)",
   len(opt_glyphs) == 4 and all(close(x, 104.5, 1.5) for x in opt_glyphs),
   str([round(x, 1) for x in opt_glyphs]))
# checkbox: top = baseline - 9.1
boxes = [dr["rect"] for dr in doc[2].get_drawings()
         if 55 < dr["rect"].x0 < 66 and 8 < dr["rect"].width < 10]
ok("T3.4 four option boxes at x 60.6", len(boxes) == 4, f"n={len(boxes)}")
box_ok = all(close(r.y0 - (l[1] - 9.1), 0, 1.2) for r, (_, _) in [] ) # placeholder replaced below
pairs_ok = True
for r in boxes:
    near = [lb for bb, lb in letters if abs((lb - 9.1) - r.y0) < 1.5]
    if not near:
        pairs_ok = False
ok("T3.5 box top at option baseline − 9.1 (real geometry)", pairs_ok)
# stem -> option A, D -> total
q3num = [s for s in spans(2) if s["text"].strip() == "3" and s["bbox"][0] < 45 and "Bold" in s["font"]]
a_base = letters[0][1] if letters else 0
stem_base = q3num[0]["origin"][1] if q3num else 0
ok("T3.6 question line → option A baseline = 33 (±3)",
   close(a_base - stem_base, 33, 3), f"Δ={a_base - stem_base:.1f}")
tot3 = [s for s in spans(2) if s["text"].strip().startswith("(Total for Question 3")]
d_base = letters[-1][1] if letters else 0
ok("T3.7 option D → total line = 24 (±3)",
   tot3 and close(tot3[0]["origin"][1] - d_base, 24, 3),
   f"Δ={tot3[0]['origin'][1] - d_base if tot3 else 0:.1f}")

# ---------------------------------------------------------------- T4 shared stem
print("\nT4 — shared-stem MCQ structure (the scrubbed 'Questions N and M' case)")
def line_texts(page):
    out = []
    d = doc[page].get_text("dict")
    for blk in d["blocks"]:
        for line in blk.get("lines", []):
            out.append((line, "".join(s["text"] for s in line["spans"])))
    return out

intro = [l for l in line_texts(3) if "information below" in l[1]]
intro_bold = bool(intro) and all("Bold" in s["font"] for s in intro[0][0]["spans"] if s["text"].strip())
ok("T4.1 centred bold header present", len(intro) == 1 and intro_bold, f"n={len(intro)} bold={intro_bold}")
if intro:
    bb = intro[0][0]["bbox"]
    cx = (bb[0] + bb[2]) / 2
    ok("T4.2 header centred on the text column (297.65 ±2)", close(cx, 297.65, 2), f"cx={cx:.1f}")
else:
    ok("T4.2 header centred on the text column (297.65 ±2)", False, "no header line")
# the question line carries the paper number; no phantom number
p4_txt = doc[3].get_text()
ok("T4.3 numbered question line present (‘4 Which …’)",
   bool(re.search(r"\n4\s+Which of the following", p4_txt)))
ok("T4.4 no phantom source number (‘5 Which’ gone)",
   not re.search(r"\n5\s+Which", p4_txt) and "Total for Question 4" in p4_txt)
# context paragraphs on the full column
ctx = [s for s in spans(3) if s["text"].strip().startswith("A student stretches")]
ok("T4.5 context paragraph on the full column (x 42.5)", ctx and close(ctx[0]["bbox"][0], 42.5, 1.5),
   f"x={ctx[0]['bbox'][0] if ctx else 0:.1f}")

# ---------------------------------------------------------------- T5 written parts
print("\nT5 — written part geometry (label 60.2, text 79.4, marks +14)")
p5 = spans(4)
la = [s for s in p5 if s["text"].strip().startswith("(a)")]
lb = [s for s in p5 if s["text"].strip().startswith("(b)")]
m2 = [s for s in p5 if s["text"].strip() == "(2)"]
m1 = [s for s in p5 if s["text"].strip() == "(1)"]
ok("T5.1 part labels at x 60.2 (±1)", la and lb and
   close(la[0]["bbox"][0], 60.2, 1) and close(lb[0]["bbox"][0], 60.2, 1),
   f"a={la[0]['bbox'][0] if la else 0:.1f} b={lb[0]['bbox'][0] if lb else 0:.1f}")
first_glyph = None
for c, bb, s in rawchars(4):
    if c.strip() and c not in "(ab)" and la and abs(s["origin"][1] - la[0]["origin"][1]) < 2:
        first_glyph = bb[0]
        break
ok("T5.2 part text first glyph at 79.4 (±1.5)", first_glyph and close(first_glyph, 79.4, 1.5),
   f"x={first_glyph}")
ok("T5.3 marks '(n)' end at 510.2 (±1.5)", m2 and close(m2[0]["bbox"][2], 510.2, 1.5),
   f"end={m2[0]['bbox'][2] if m2 else 0:.1f}")
ok("T5.4 marks baseline = part text + 14 (±1.5)", la and m2 and
   close(m2[0]["origin"][1] - la[0]["origin"][1], 14, 1.5),
   f"Δ={m2[0]['origin'][1] - la[0]['origin'][1] if la and m2 else 0:.1f}")
# first answer row 28.1 below marks baseline (dot origin = marks + 28.1)
first_dots = [s for s in p5 if set(s["text"].strip()) == {"."} and len(s["text"].strip()) > 40]
ok("T5.5 first answer row = marks + 28.1 (±2.5)", m2 and first_dots and
   close(first_dots[0]["origin"][1] - m2[0]["origin"][1], 28.1, 2.5),
   f"Δ={first_dots[0]['origin'][1] - m2[0]['origin'][1] if first_dots and m2 else 0:.1f}")
# label row dots share the label baseline (real: Δ=0.0 on 36/36 rows)
lab_row = None
for pno in range(1, len(doc)):
    ss = spans(pno)
    for s in ss:
        if s["text"].strip().endswith("=") and s["size"] > 10 and s["bbox"][0] > 150:
            dots = [d for d in ss if set(d["text"].strip()) == {"."}
                    and len(d["text"].strip()) > 10 and abs(d["origin"][1] - s["origin"][1]) < 4]
            if dots:
                lab_row = (s, dots[0])
                break
    if lab_row:
        break
ok("T5.6 label-row dots share the label baseline (Δ ≤ 1)", lab_row and
   abs(lab_row[1]["origin"][1] - lab_row[0]["origin"][1]) <= 1,
   f"Δ={lab_row[1]['origin'][1] - lab_row[0]['origin'][1] if lab_row else 0:.1f}")

# ---------------------------------------------------------------- T6 totals
print("\nT6 — total lines and rules")
tot = [s for pno in range(1, len(doc)) for s in spans(pno)
       if s["text"].strip().startswith("(Total for Question")]
ok("T6.1 '(Total for Question …)' ends at 510.2 (±1)", tot and
   all(close(s["bbox"][2], 510.2, 1.0) for s in tot),
   f"ends={sorted({round(s['bbox'][2], 1) for s in tot})}")
# MCQ rule 3.3 under the total, spanning 42.5→552.8
rules = [dr["rect"] for pno in range(1, 5) for dr in doc[pno].get_drawings()
         if dr["rect"].width > 500 and dr["rect"].height < 1.5]
ok("T6.2 MCQ total rule spans 42.5→552.8", rules and
   all(close(r.x0, 42.5, 1) and close(r.x1, 552.8, 1.5) for r in rules),
   f"{len(rules)} rules")

# ---------------------------------------------------------------- T7 no Tc leak
print("\nT7 — no character-spacing leak after dot rows")
# p5 (Q5) has 7 dot rows followed by the '(b)' label text: if Tc leaked, the
# label's x would drift right of the (a) label's x
ok("T7.1 text after dot rows keeps its x (labels (a)/(b) aligned)",
   la and lb and abs(la[0]["bbox"][0] - lb[0]["bbox"][0]) < 0.8,
   f"Δx={abs(la[0]['bbox'][0] - lb[0]['bbox'][0]) if la and lb else 9:.1f}")
# direct Tc-leak detector: a full line drawn AFTER dot rows must end where its
# natural Liberation-Serif metric width predicts (any leaked character spacing
# widens every glyph after the dotted rows)
from fontTools.ttLib import TTFont
_lib = TTFont("/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf")
_cmap = _lib.getBestCmap(); _hmtx = _lib["hmtx"]; _upem = _lib["head"].unitsPerEm
def _width(text, size=12):
    return sum(_hmtx[_cmap.get(ord(ch), 0)][0] for ch in text) / _upem * size
leak_ok, leak_txt, leak_detail = False, "", ""
for pno in range(1, len(doc)):
    for line, txt in line_texts(pno):
        t = txt.strip()
        if t.startswith("(b) Give the meaning"):
            leak_txt = t
            after = t[len("(b) "):]                     # text after the 79.4 tab
            expected_end = 79.4 + _width(after)
            leak_ok = abs(line["bbox"][2] - expected_end) < 2.0
            leak_detail = f"end={line['bbox'][2]:.1f} expected={expected_end:.1f}"
            break
    if leak_txt:
        break
ok("T7.2 text after dot rows renders at natural width (no Tc leak)",
   bool(leak_txt) and leak_ok, f"{leak_detail} {leak_txt[:30]!r}")

doc.close()

print()
print("=" * 72)
if errors:
    print(f"PHASE 8 GATE: FAIL ({len(errors)} error(s) / {checks} checks)")
    for e in errors:
        print(f"  - {e}")
    sys.exit(1)
print(f"PHASE 8 GATE: PASS (0 errors / {checks} checks)")
print("=" * 72)
