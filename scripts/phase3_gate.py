#!/usr/bin/env python3
"""PHASE 3 GATE — furniture fidelity (F1 cover, F2 barcode, F3 strips/bars/marks).

Layer 1  Phase 1 + Phase 2 regression (correctness sprint and flow engine
         must still pass untouched)
Layer 2  furniture audit — every element checked against the vectors measured
         from the real June 2021 WPH11/01 booklet (scripts/phase3_measure*.py):
         F1  cover: square outer box, title block box, white "Paper reference"
             box + dark code box, triangle ticks, three-line bold wordmark,
             circle bullets, publication code box, single brand mark
         F2  genuine Code 39 footer barcode on every page with the human-
             readable code line (format {pub}0{page}28), correct narrow/wide
             modules and bar heights; taller cover instance
         F3  diamond-lattice strip band, binding bars (corner + one scanner
             bar per MCQ option row at the measured offset), doubled-hairline
             corner crop marks, Carlito(Myriad) furniture text, answer-dot
             print weight vs the real booklet
Layer 3  robustness: random mixes must carry lattice/bars/barcode on every
         interior page

Exit 0 and "PHASE 3 GATE: PASS" = gate passed.
"""
import subprocess, sys, math
import fitz

ROOT = "/home/z/my-project"
REF = f"{ROOT}/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"
SAMPLE = f"{ROOT}/download/Sample-WPH11-Topical-Paper.pdf"
PAGE_W, PAGE_H = 595.28, 841.89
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
print("PHASE 3 GATE — furniture fidelity (F1-F3)")
print("=" * 72)
print("[build] regenerating 12-question sample ...")
for cmd in ["npx tsx scripts/sample-pdf.ts"]:
    r = subprocess.run(cmd, cwd=ROOT, shell=True, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout[-1500:], r.stderr[-1500:])
        sys.exit(f"build failed: {cmd}")

print("\nLayer 1 — Phase 1 + Phase 2 regression")
for gate in ["scripts/phase1_gate.py", "scripts/phase2_gate.py"]:
    r = subprocess.run(["python3", gate], cwd=ROOT, capture_output=True, text=True)
    fails = [l.strip() for l in r.stdout.splitlines() if l.strip().startswith("FAIL")]
    ok(f"{gate.split('/')[-1]} regression", r.returncode == 0 and not fails,
       "; ".join(fails[:3]))

doc = fitz.open(SAMPLE)

def drawings(page):
    return page.get_drawings()

def black_fills(page, **kw):
    out = []
    for d in drawings(page):
        f = d.get("fill")
        r = d["rect"]
        if f and all(c < 0.3 for c in f):
            out.append(r)
    return out

def rect_of(d):
    return d["rect"]

# ---------------------------------------------------------------- F1 cover
print("\nLayer 2 — F1 cover (measured against June 2021 vectors)")
cover = doc[0]

outer = [d for d in drawings(cover)
         if d.get("color") and not d.get("fill")
         and close(rect_of(d).x0, 97.2, 1.5) and close(rect_of(d).y0, 37.1, 1.5)
         and rect_of(d).width > 400]
ok("F1.1 outer details box square (no corner curves)",
   outer and not any(i[0] == "c" for i in outer[0]["items"]),
   "curve items found" if outer and any(i[0] == "c" for i in outer[0]["items"]) else "")

title_box = [d for d in drawings(cover)
             if d.get("color") and not d.get("fill")
             and close(rect_of(d).x0, 111.8, 1.5) and close(rect_of(d).y0, 142.0, 1.5)
             and rect_of(d).width > 380]
ok("F1.2 title block box present (111.8,142 -> 520.2,296.6)",
   bool(title_box), "not found")

white_ref = [d for d in drawings(cover)
             if d.get("fill") and all(c > 0.99 for c in d["fill"])
             and close(rect_of(d).x0, 303, 1.5) and close(rect_of(d).width, 66.9, 1.5)]
ok("F1.3 white 'Paper reference' box (303->369.9)", bool(white_ref), "not found")

dark_box = [d for d in drawings(cover)
            if d.get("fill") and all(close(c, [0.34, 0.35, 0.36][i], 0.02) for i, c in enumerate(d["fill"]))
            and close(rect_of(d).x0, 369.9, 1.5) and rect_of(d).width > 140]
ok("F1.4 dark code box starts at 369.9", bool(dark_box), "not found")

squares = [d for d in drawings(cover)
           if d.get("fill") and close(rect_of(d).width, 17.1, 0.6) and close(rect_of(d).height, 17.2, 0.6)
           and close(rect_of(d).y0, 178.0, 1.0)]
triangles = [d for d in drawings(cover)
             if d.get("fill") and len(d["items"]) == 3
             and all(i[0] == "l" for i in d["items"])
             and close(rect_of(d).y0, 183.1, 1.0) and close(rect_of(d).height, 7.8, 0.8)]
ok("F1.5 triangle ticks: two 17.1pt squares + two triangles", len(squares) == 2 and len(triangles) == 2,
   f"squares={len(squares)} triangles={len(triangles)}")

spans = []
for b in cover.get_text("dict")["blocks"]:
    for l in b.get("lines", []):
        for s in l.get("spans", []):
            if s["text"].strip():
                spans.append(s)
def find_span(txt_start):
    return [s for s in spans if s["text"].strip().startswith(txt_start)]
wm1 = find_span("Quanta Examinations")
wm2 = find_span("International")
wm3 = find_span("Advanced Level")
ok("F1.6 three-line bold wordmark present", bool(wm1 and wm2 and wm3))
if wm1 and wm2 and wm3:
    ok("F1.6a wordmark baselines 107.7/120.5/133.5 (+-2)",
       close(wm1[0]["bbox"][1] + wm1[0]["size"] * 1.0153, 107.7, 2.0)
       and close(wm2[0]["bbox"][1] + wm2[0]["size"] * 1.0153, 120.5, 2.0)
       and close(wm3[0]["bbox"][1] + wm3[0]["size"] * 1.0153, 133.5, 2.0))
    ok("F1.6b wordmark set in the sans face (Carlito)",
       "Carlito" in wm1[0]["font"] and "Bold" in wm1[0]["font"], wm1[0]["font"])

pub_code = find_span("Q66393A")
press = find_span("1/1/1/1/")
quanta_left = [s for s in spans if s["text"].strip() == "QUANTA" and s["bbox"][0] < 130]
ok("F1.7 publication box: code + press marks, no brand wordmark inside",
   bool(pub_code and press and not quanta_left))

# cover barcode: bars cluster near y 756-798, x ~189-406
bar_rects = [r for r in black_fills(cover) if 750 < r.y0 < 800 and r.width < 6 and r.height > 30]
widths = sorted(set(round(r.width, 1) for r in bar_rects))
ok("F1.8 cover Code 39: 65 bars, narrow ~1.0 / wide ~3.1", len(bar_rects) == 65
   and any(close(w, 1.0, 0.25) for w in widths) and any(close(w, 3.1, 0.3) for w in widths),
   f"n={len(bar_rects)} widths={widths[:6]}")
cover_digits = [s["text"].strip() for s in spans if 795 < s["bbox"][1] < 812 and 180 < s["bbox"][0] < 420]
ok("F1.8b cover digit line reads Q66393A0128", "".join(cover_digits) == "Q66393A0128",
   "".join(cover_digits))

circles = [d for d in drawings(cover)
           if d.get("fill") and sum(1 for i in d["items"] if i[0] == "c") >= 3
           and 8.0 < rect_of(d).width < 10.5 and 8.0 < rect_of(d).height < 10.5]
ok("F1.9 9pt circle bullets on cover (13 expected)", len(circles) == 13, f"n={len(circles)}")

use_span = find_span("Use")
ok("F1.10 cover instruction text in Carlito (Myriad stand-in)",
   bool(use_span) and "Carlito" in use_span[0]["font"], use_span[0]["font"] if use_span else "missing")

tri_turnover = [d for d in drawings(cover)
                if d.get("fill") and len(d["items"]) == 3
                and close(rect_of(d).x0, 547, 1.0) and close(rect_of(d).y0, 733.2, 1.2)
                and close(rect_of(d).x1, 554, 1.0)]
ok("F1.11 cover 'Turn over' triangle at (547,733.2)", bool(tri_turnover))

logo_tile = [d for d in drawings(cover)
             if d.get("fill") and all(c < 0.3 for c in d["fill"])
             and close(rect_of(d).x0, 502.8, 1.2) and close(rect_of(d).width, 32, 1.2)]
ok("F1.12 single brand mark bottom-right (logo tile)", len(logo_tile) == 1)

# ---------------------------------------------------------------- F2 barcode
print("\nLayer 2 — F2 footer barcode (every interior page)")
def page_code(n):
    return f"Q66393A0{n}28"

interior = list(range(1, len(doc)))
bad = []
for i in interior:
    page = doc[i]
    pno = i + 1
    bars = [r for r in black_fills(page) if 800 < r.y0 < 830 and r.width < 6 and 15 < r.height < 26]
    want_n = 5 * (len(page_code(pno)) + 2)
    widths = sorted(set(round(r.width, 1) for r in bars))
    ys = [r.y0 for r in bars]
    if not (len(bars) == want_n
            and any(close(w, 1.0, 0.25) for w in widths)
            and any(close(w, 3.1, 0.3) for w in widths)
            and ys and close(min(ys), 806.5, 1.5) and close(max(r.y1 for r in bars), 826.9, 1.5)):
        bad.append((pno, len(bars), want_n))
ok("F2.1 Code 39 bars on every interior page (correct count/modules/height)", not bad, str(bad[:3]))

dig_bad = []
for i in interior:
    pno = i + 1
    page = doc[i]
    txt = []
    for b in page.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l.get("spans", []):
                if 824 < s["bbox"][1] < 840 and 180 < s["bbox"][0] < 420:
                    txt.append(s["text"].strip())
    if "".join(txt) != page_code(pno):
        dig_bad.append((pno, "".join(txt)))
ok("F2.2 digit line equals {pub}0{page}28 on every interior page", not dig_bad, str(dig_bad[:3]))

# ---------------------------------------------------------------- F3 furniture
print("\nLayer 2 — F3 strips, binding bars, crop marks, dots")

def lattice(page, even):
    band = (568.2, 588.4) if even else (6.9, 27.1)
    for d in drawings(page):
        if d.get("color") and not d.get("fill"):
            r = rect_of(d)
            if close(r.x0, band[0], 2.0) and close(r.x1, band[1], 2.0) and r.height > 500:
                return d
    return None

lat_bad = []
for i in interior:
    pno = i + 1
    d = lattice(doc[i], pno % 2 == 0)
    if d is None or len(d["items"]) < 300:
        lat_bad.append(pno)
ok("F3.1 diamond-lattice strip band on every interior page (>=300 segments)", not lat_bad, str(lat_bad))

strip_txt_bad = []
for i in interior:
    pno = i + 1
    n = 0
    for b in doc[i].get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l.get("spans", []):
                if "DO NOT WRITE" in s["text"]:
                    n += 1
    if n != 3:
        strip_txt_bad.append((pno, n))
ok("F3.2 strip label prints 3x per page", not strip_txt_bad, str(strip_txt_bad[:3]))

# binding bars: corner bars on every page + scanner bars aligned with MCQ checkboxes
# (or riding the option rows INSIDE an optionsFigure crop, when the checkboxes
# are part of the embedded image rather than drawn vectors)
corner_bad, scan_bad = [], []
for i in interior:
    pno = i + 1
    page = doc[i]
    even = pno % 2 == 0
    bars = [r for r in black_fills(page)
            if r.height <= 4.2 and 3 < r.width < 100
            and ((even and r.x0 < 1.0) or (not even and r.x0 > PAGE_W - 27.5))]
    corners = [r for r in bars if close(r.y0, 29.4, 1.0) or close(r.y0, 809.0, 1.0)]
    if len(corners) != 2:
        corner_bad.append(pno)
    # checkbox rows on this page (8.8pt light-filled squares at x 60.6)
    boxes = [d["rect"] for d in drawings(page)
             if d.get("fill") and all(close(c, [0.8616, 0.8663, 0.8712][k], 0.03) for k, c in enumerate(d["fill"]))
             and close(d["rect"].x0, 60.6, 1.5) and close(d["rect"].width, 8.8, 0.8)]
    # embedded option-figure images (option rows live inside the crop)
    img_rects = [fitz.Rect(info["bbox"]) for info in page.get_image_info()]
    scanner = [r for r in bars if not (close(r.y0, 29.4, 1.0) or close(r.y0, 809.0, 1.0))]
    for sr in scanner:
        hit_box = any(close(sr.y0, bx.y0 + 2.4, 1.5) for bx in boxes)
        hit_img = any(ir.x0 < 100 and ir.y0 - 2 < sr.y0 < ir.y1 for ir in img_rects)
        if not (hit_box or hit_img):
            scan_bad.append((pno, round(sr.y0, 1)))
    if boxes:
        for bx in boxes:
            if not any(close(sr.y0, bx.y0 + 2.4, 1.5) for sr in scanner):
                scan_bad.append((pno, round(bx.y0, 1)))
    if not boxes and not img_rects and scanner:
        scan_bad.append((pno, "stray bars without MCQ rows"))
ok("F3.3 corner binding bars y29.4/809 on the spine edge of every page", not corner_bad, str(corner_bad[:4]))
ok("F3.4 one scanner bar per MCQ option row at the measured offset (+2.4)", not scan_bad, str(scan_bad[:4]))

# crop marks: doubled vertical hairlines straddling the strip-side edge + horizontal arm
crop_bad = []
for i in interior:
    pno = i + 1
    even = pno % 2 == 0
    ex = PAGE_W if even else 0.0
    strokes = []
    for d in drawings(doc[i]):
        c = d.get("color")
        if c and not d.get("fill") and d.get("width") and close(d["width"], 0.5, 0.01):
            r = rect_of(d)
            strokes.append(r)
    vert = [r for r in strokes if r.height > 13 and r.width < 1 and abs(r.y0 - 1.2) < 1.5
            and abs((r.x0) - (ex - 0.28)) < 0.5 or
            (r.height > 13 and r.width < 1 and abs(r.y0 - 1.2) < 1.5 and abs(r.x0 - (ex + 0.22)) < 0.5)]
    vert_bottom = [r for r in strokes if r.height > 13 and r.width < 1 and abs(r.y1 - (PAGE_H - 1.2)) < 1.5]
    horiz = [r for r in strokes if r.height < 1 and r.width > 13
             and (abs(r.y0 - 0.2) < 0.6 or abs(r.y0 - (PAGE_H - 0.29)) < 0.6)]
    if len(vert) + len(vert_bottom) < 3 or len(horiz) < 2:
        crop_bad.append(pno)
ok("F3.5 doubled-hairline corner crop marks on strip-side corners", not crop_bad, str(crop_bad[:4]))

# furniture text faces
fonts_ok = True
p2 = doc[1]
for b in p2.get_text("dict")["blocks"]:
    for l in b.get("lines", []):
        for s in l.get("spans", []):
            if s["text"].strip() == "2" and s["bbox"][1] > 790:
                fonts_ok = fonts_ok and "Carlito" in s["font"]
ok("F3.6 page furniture set in Carlito (Myriad stand-in)", fonts_ok)

# answer-dot print weight: ours vs the real booklet, normalised strips
def strip_ink(page, clip):
    pix = page.get_pixmap(dpi=300, clip=clip)
    w, h, n = pix.width, pix.height, pix.n
    buf = pix.samples
    ink = 0
    for o in range(0, len(buf), n):
        if (buf[o] + buf[o+1] + buf[o+2]) / 3 < 200:
            ink += 1
    return ink / (w * h)

ref = fitz.open(REF)
real_ratio = strip_ink(ref[12], fitz.Rect(42.5, 155.6, 552.8, 169.6))   # real p13 dot row
ours_row = None
for i in interior:
    for b in doc[i].get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l.get("spans", []):
                t = s["text"]
                if t and set(t.strip()) == {"."} and len(t.strip()) > 40:
                    x0, y0, x1, y1 = s["bbox"]
                    ours_row = (i, fitz.Rect(42.5, (y0 + y1) / 2 - 7, 552.8, (y0 + y1) / 2 + 7))
                    break
            if ours_row: break
        if ours_row: break
    if ours_row: break
if ours_row:
    ours_ratio = strip_ink(doc[ours_row[0]], ours_row[1])
    ratio = ours_ratio / real_ratio if real_ratio else 0
    ok("F3.7 answer-dot ink weight matches the real booklet (ratio 0.75-1.30)",
       0.75 <= ratio <= 1.30, f"ratio={ratio:.2f} ours={ours_ratio*100:.2f}% real={real_ratio*100:.2f}%")
else:
    ok("F3.7 answer-dot ink weight matches the real booklet", False, "no dot row found")
ref.close()

# ---------------------------------------------------------------- Layer 3
print("\nLayer 3 — robustness: furniture on random mixes")
MIX_TS = r'''
import { readFileSync, writeFileSync } from "fs";
import { buildPaper } from "/home/z/my-project/src/lib/pdf";
const picks: Array<[string, number]> = JSON.parse(readFileSync(process.argv[2], "utf-8"));
function bank(key: string, n: number): any {
  return JSON.parse(readFileSync(`/home/z/my-project/pipeline/bank/${key}/bank.json`, "utf-8")).find((x: any) => x.number === n);
}
function norm(key: string, r: any): any {
  const F = (f: any) => ({ ...f, path: `/figures/${key}/${f.path.split("/").pop()}` });
  return { ...r,
    stem: { ...r.stem, figures: (r.stem?.figures ?? []).map(F) },
    parts: r.parts.map((p: any) => ({ ...p, figures: (p.figures ?? []).map(F),
      subparts: (p.subparts ?? []).map((sp: any) => ({ ...sp, figures: (sp.figures ?? []).map(F) })) })),
    optionsFigure: r.optionsFigure ? { ...r.optionsFigure, path: `/figures/${key}/${r.optionsFigure.path.split("/").pop()}` } : null,
    ms: { ...r.ms, rows: (r.ms?.rows ?? []).map((row: any) => ({ ...row,
      markingPoints: (row.markingPoints ?? []).map((mp: any) => ({ ...mp, image: mp.image ? `/figures/${key}/${mp.image.split("/").pop()}` : null })) })) },
  };
}
(async () => {
  const qs = picks.map(([k, n]) => norm(k, bank(k, n)));
  writeFileSync(process.argv[3], await buildPaper(qs, "qp"));
})();
'''
import json, tempfile, os, random
os.makedirs("/tmp", exist_ok=True)
with open("/tmp/p3smoke-build.ts", "w") as f:
    f.write(MIX_TS)
rng = random.Random(30)
for mix in range(2):
    pool = []
    for key in ["2024-jan", "2024-jun", "2024-oct", "2025-jan", "2025-jun"]:
        recs = json.load(open(f"{ROOT}/pipeline/bank/{key}/bank.json"))
        for r in recs:
            pool.append((key, r["number"]))
    picks = rng.sample(pool, 10)
    mix_json = "/tmp/p3smoke-mix.json"
    json.dump(picks, open(mix_json, "w"))
    mix_pdf = "/tmp/p3smoke-out.pdf"
    r = subprocess.run(["npx", "tsx", "/tmp/p3smoke-build.ts", mix_json, mix_pdf], cwd=ROOT, capture_output=True, text=True)
    if r.returncode != 0:
        ok(f"mix {mix}: built", False, r.stderr[-300:])
        continue
    m = fitz.open(mix_pdf)
    lat_missing, code_missing = [], []
    for i in range(1, len(m)):
        pno = i + 1
        if lattice(m[i], pno % 2 == 0) is None:
            lat_missing.append(pno)
        txt = "".join(s["text"].strip() for s in
                      [s for b in m[i].get_text("dict")["blocks"] for l in b.get("lines", []) for s in l.get("spans", [])]
                      if s["bbox"][1] > 820 and 180 < s["bbox"][0] < 420)
        if not txt.startswith("Q66393A0"):
            code_missing.append((pno, txt[:14]))
    ok(f"mix {mix}: lattice + barcode on all {len(m)-1} interior pages",
       not lat_missing and not code_missing, f"lat={lat_missing[:3]} code={code_missing[:3]}")
    m.close()

doc.close()
print("\n" + "=" * 72)
if errors:
    print(f"PHASE 3 GATE: FAIL ({len(errors)} errors / {checks} checks)")
    for e in errors:
        print("  -", e)
    sys.exit(1)
print(f"PHASE 3 GATE: PASS (0 errors / {checks} checks)")
print("=" * 72)
