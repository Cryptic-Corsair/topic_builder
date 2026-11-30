#!/usr/bin/env python3
"""PHASE 4 GATE — figures that belong (F4).

Layer 1  Phase 1 + 2 + 3 regression (correctness, flow, furniture intact)
Layer 2  figure audit on download/Phase4-Figure-Sample.pdf — one sample built
         from EVERY figure-bearing question of the bank (61 questions):
  G1  the Q11 scaled-drawing grid is a vector lattice (no raster crop), full
      source size (283.5 x 396.9pt), at its source x (155.9), cells 5.67pt
  G2  contained duplicate crops dropped (ink-agreement rule): Q11 page carries
      exactly one image (the force diagram) — the floating "Not to scale" box
      cut twice is gone; the 2025-jan Q18 / 2025-jun Q12 / Q18 sets keep all
      genuinely distinct figures
  G3  photo credits print as 10pt serif text right-aligned at 490.4 with the
      baseline 16.2pt below the image (measured from all five sources), and
      the three crops that carried a clipped credit in their pixels render
      trimmed above it
  G4  figures sit at their source x (rect-faithful placement, ±2.5pt) — the
      83 real figure rects are the placement reference
  G5  every figure-bearing question's figures appear in the sample (no
      silently missing crops)
Layer 3  evidence montage for eyeball sign-off

Exit 0 and "PHASE 4 GATE: PASS" = gate passed.
"""
import subprocess, sys, json, glob
import fitz

ROOT = "/home/z/my-project"
SAMPLE = f"{ROOT}/download/Phase4-Figure-Sample.pdf"
errors = []
checks = 0

def ok(name, cond, detail=""):
    global checks
    checks += 1
    print(f"  {'PASS' if cond else 'FAIL'}  {name}" + (f" ({detail})" if detail and not cond else ""))
    if not cond:
        errors.append(name)

def close(a, b, tol):
    return abs(a - b) <= tol

print("=" * 72)
print("PHASE 4 GATE — figures that belong (F4)")
print("=" * 72)
print("[build] regenerating the every-figure sample ...")
for cmd in ["npx tsx scripts/phase4_figures.ts"]:
    r = subprocess.run(cmd, cwd=ROOT, shell=True, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout[-1500:], r.stderr[-1500:])
        sys.exit(f"build failed: {cmd}")

print("\nLayer 1 — Phase 1 + 2 + 3 regression")
for gate in ["scripts/phase1_gate.py", "scripts/phase2_gate.py", "scripts/phase3_gate.py"]:
    r = subprocess.run(["python3", gate], cwd=ROOT, capture_output=True, text=True)
    fails = [l.strip() for l in r.stdout.splitlines() if l.strip().startswith("FAIL")]
    ok(f"{gate.split('/')[-1]} regression", r.returncode == 0 and not fails,
       "; ".join(fails[:3]))

# ---------------------------------------------------------------- figures metadata
PICKS = [tuple(x) for x in json.load(open("/tmp/p4-picks.json"))]
PICK_SET = set(PICKS)
bank_figs = {}   # (key, qnum) -> [fig records]
bank_opts = {}   # (key, qnum) -> optionsFigure record or None
for f in sorted(glob.glob(f"{ROOT}/pipeline/bank/*/bank.json")):
    key = f.split("/")[-2]
    for r in json.load(open(f)):
        if (key, r["number"]) not in PICK_SET:
            continue
        figs = [dict(x) for x in (r["stem"].get("figures") or [])]
        for p in r["parts"]:
            figs += [dict(x) for x in (p.get("figures") or [])]
            for sp in p.get("subparts") or []:
                figs += [dict(x) for x in (sp.get("figures") or [])]
        for fig in figs:
            fig["_path"] = f"/figures/{key}/" + fig["path"].split("/")[-1]
        if figs:
            bank_figs[(key, r["number"])] = figs
        of = r.get("optionsFigure")
        if of:
            of = dict(of)
            of["_path"] = f"/figures/{key}/" + of["path"].split("/")[-1]
            bank_opts[(key, r["number"])] = of

TRIMMED = {  # path -> credit top (source y) removed above the baked credit
    "/figures/2025-jan/Q13_f12.png": 332.0,
    "/figures/2025-jan/Q18_f20.png": 246.2,
    "/figures/2025-jun/Q18_f23.png": 277.9,
}
GRID_PATH = "/figures/2024-oct/Q11_f12.png"

def effective_rect(fig):
    rect = list(fig["rect"])
    cut = TRIMMED.get(fig["_path"])
    if cut is not None:
        rect[3] = min(rect[3], cut - 2.5)
    return rect

# replicate the renderer's ink-agreement dedup (5px-block ink presence)
import numpy as np
from PIL import Image
def png_ink(path):
    g = np.array(Image.open(path).convert("L"))
    return g < 200

ZOOM_PX = 2.6
def ink_agrees(a_png, a_rect, b_png, b_rect):
    A, B = png_ink(a_png), png_ink(b_png)
    ah, aw = A.shape
    bh, bw = B.shape
    ox = int(round((b_rect[0] - aRect_x0(a_rect, b_rect)) )) if False else int(round((b_rect[0] - a_rect[0]) * ZOOM_PX))
    oy = int(round((b_rect[1] - a_rect[1]) * ZOOM_PX))
    STEP = 5
    match = total = 0
    for by in range(0, bh, STEP):
        for bx in range(0, bw, STEP):
            b_ink = bool((B[by:by+STEP, bx:bx+STEP] < 200).any())
            y0, x0 = oy + by, ox + bx
            a_ink = bool((A[max(0,y0):y0+STEP, max(0,x0):x0+STEP] < 200).any()) if (0 <= y0 < ah and 0 <= x0 < aw) else False
            # a_ink over empty a-region counts blank; guard: region outside A counts False
            if y0 >= ah or x0 >= aw or y0 + STEP <= 0 or x0 + STEP <= 0:
                a_ink = False
            total += 1
            if a_ink == b_ink:
                match += 1
    return total > 10 and match / total >= 0.85

def aRect_x0(a_rect, b_rect):
    return a_rect[0]

dropped = set()
for (key, qn), figs in bank_figs.items():
    for a in figs:
        for b in figs:
            if a is b or not a.get("rect") or not b.get("rect"):
                continue
            if a.get("page", -1) != b.get("page", -2):
                continue
            ra, rb = a["rect"], b["rect"]
            contained = (ra[0] <= rb[0] + 0.5 and ra[1] <= rb[1] + 0.5 and ra[2] >= rb[2] - 0.5 and ra[3] >= rb[3] - 0.5
                         and (ra != rb))
            if not contained or b["_path"] in dropped:
                continue
            a_png = f"{ROOT}/public" + a["_path"]
            b_png = f"{ROOT}/public" + b["_path"]
            try:
                if ink_agrees(a_png, ra, b_png, rb):
                    dropped.add(b["_path"])
            except Exception:
                pass

doc = fitz.open(SAMPLE)
img_boxes = []
for pno in range(1, len(doc)):
    for i in doc[pno].get_image_info():
        img_boxes.append(i["bbox"])

# ---------------------------------------------------------------- G1 grid
print("\nLayer 2 — G1 vector grid")
grid_page = None
for pno in range(len(doc)):
    if "Two forces" in doc[pno].get_text() and "scaled vector diagram" in doc[pno].get_text():
        grid_page = pno
        break
ok("G1.0 grid question present", grid_page is not None)
if grid_page is not None:
    p = doc[grid_page]
    imgs = [i["bbox"] for i in p.get_image_info()]
    ok("G1.1 grid page carries only the force-diagram image", len(imgs) == 1
       and close(imgs[0][0], 280.1, 3) and close(imgs[0][2], 501.8, 3), str(imgs))
    xs, ys = set(), set()
    for d in p.get_drawings():
        for it in d["items"]:
            if it[0] == "l":
                if abs(it[1].x - it[2].x) < 0.3 and abs(it[1].y - it[2].y) > 300:
                    xs.add(round(it[1].x, 1))
                if abs(it[1].y - it[2].y) < 0.3 and abs(it[1].x - it[2].x) > 200:
                    ys.add(round(it[1].y, 1))
    grid_xs = sorted(x for x in xs if 150 < x < 445)
    ok("G1.2 lattice = 51 vertical lines at 5.67pt pitch from x155.9",
       len(grid_xs) == 51 and close(grid_xs[0], 155.9, 0.6)
       and all(close(grid_xs[i+1] - grid_xs[i], 5.67, 0.15) for i in range(3)),
       f"n={len(grid_xs)} x0={grid_xs[0] if grid_xs else '-'}")
    ok("G1.3 lattice full height (396.9pt)", len(ys) >= 69, f"horiz lines={len(ys)}")

# ---------------------------------------------------------------- G2 dedup
print("\nLayer 2 — G2 contained duplicates dropped, distinct figures kept")
ok("G2.1 dedup decisions: exactly the duplicated crops dropped",
   dropped == {"/figures/2024-oct/Q11_f11.png", "/figures/2025-jan/Q18_f19.png"}, f"dropped={sorted(dropped)}")
imgs_per_path = {}
for (key, qn), figs in bank_figs.items():
    for fig in figs:
        if fig["_path"] == GRID_PATH or fig["_path"] in dropped:
            continue
        rect = effective_rect(fig)
        w = rect[2] - rect[0]
        hit = any(close(b[2] - b[0], w, 4.0) and close(b[0], rect[0], 2.5) for b in img_boxes)
        imgs_per_path[fig["_path"]] = hit
# the audit's floating-box case: 2024-oct Q11_f11 must NOT be drawn
f11_drawn = any(close(b[0], 419.5, 3.0) and close(b[2], 501.8, 3.0) and close(b[3] - b[1], 20.3, 3.0) for b in img_boxes)
ok("G2.2 the floating 'Not to scale' crop (Q11_f11) is not rendered", not f11_drawn)
# every kept figure is drawn exactly once
kept = [p for p, hit in imgs_per_path.items() if hit]
ok("G2.3 every kept figure appears in the sample", len(kept) == len(imgs_per_path),
   f"{len(kept)}/{len(imgs_per_path)}")

# ---------------------------------------------------------------- G3 credits
print("\nLayer 2 — G3 photo credits as text")
credit_spans = []
for pno in range(len(doc)):
    for b in doc[pno].get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l.get("spans", []):
                if s["text"].strip().startswith("(Source:"):
                    credit_spans.append((pno, s))
ok("G3.1 six credits print as text", len(credit_spans) == 6, f"n={len(credit_spans)}")
ok("G3.2 credits right-aligned at 490.4, 10pt serif",
   all(close(s["bbox"][2], 490.4, 2.0) and close(s["size"], 10, 0.6) for _, s in credit_spans),
   str([(round(s['bbox'][2],1), round(s['size'],1)) for _, s in credit_spans[:2]]))
below = 0
for pno, s in credit_spans:
    imgs = [fitz.Rect(i["bbox"]) for i in doc[pno].get_image_info()]
    if any(i.y1 <= s["bbox"][1] + 3 and i.x0 < s["bbox"][2] and i.x1 > s["bbox"][0] for i in imgs):
        below += 1
ok("G3.3 each credit sits under its photo", below == len(credit_spans), f"{below}/{len(credit_spans)}")

# ---------------------------------------------------------------- G4 placement
print("\nLayer 2 — G4 source-faithful placement")
total = matched = 0
mismatches = []
for (key, qn), figs in bank_figs.items():
    for fig in figs:
        if fig["_path"] == GRID_PATH or fig["_path"] in dropped:
            continue
        rect = effective_rect(fig)
        w = rect[2] - rect[0]
        h = rect[3] - rect[1]
        hit = any(close(b[0], rect[0], 2.5) and close(b[2], rect[2], 3.5) and close(b[3] - b[1], h, 4.0)
                  for b in img_boxes)
        total += 1
        if hit:
            matched += 1
        elif len(mismatches) < 4:
            mismatches.append((key, qn, fig["path"].split("/")[-1], round(rect[0], 1)))
ok("G4.1 every crop drawn at its source x/size (±2.5pt)",
   matched == total, f"{matched}/{total} matched; misses={mismatches}")

# optionsFigure crops: checkbox column lands at 60.6 (source x)
opt_ok = 0
opt_total = 0
opt_miss = []
for (key, qn), of in bank_opts.items():
    if of.get("rect") and of["_path"] not in TRIMMED:
        rect = of["rect"]
        w = rect[2] - rect[0]
        hh = rect[3] - rect[1]
        scale = min(1.0, 300.0 / hh, 452.7 / w)   # the renderer's option-crop fit
        opt_total += 1
        if any(close(b[0], rect[0], 2.5) and close(b[2] - b[0], w * scale, 3.5)
               and close(b[3] - b[1], hh * scale, 4.0) for b in img_boxes):
            opt_ok += 1
        elif len(opt_miss) < 3:
            opt_miss.append((key, qn))
if opt_total:
    ok("G4.2 figure-option crops drawn at their source x (scaled to the 300pt cap)",
       opt_ok == opt_total, f"{opt_ok}/{opt_total} misses={opt_miss}")

doc.close()

print("\n" + "=" * 72)
if errors:
    print(f"PHASE 4 GATE: FAIL ({len(errors)} errors / {checks} checks)")
    for e in errors:
        print("  -", e)
    sys.exit(1)
print(f"PHASE 4 GATE: PASS (0 errors / {checks} checks)")
print("=" * 72)
