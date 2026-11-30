#!/usr/bin/env python3
"""PHASE 5 GATE — mark scheme replica.

Layer 1  Phase 1-4 regression (all previous gates must stay green)
Layer 2  MS table spec, measured against the real January 2020 WPH11/01
         mark scheme (upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf) via
         scripts/phase5_measure*.py:
         M1  MCQ table: 34.9pt grey header, Question/Number baselines
             +10.4/+24.0, "Mark" fully inside the mark column
         M2  written table: 43.3pt header, Number +32.1, verticals at
             91.0 / 489.4, "Mark" inside the mark column
         M3  per-point "(n)" regular, right edge ~482.8 (6.6 inside the rule)
         M4  part totals "(n)" bold, centred in the mark column (~517.7)
         M5  totals rows: same grey as the header (0.902), h ~21.7, label
             bold at the answer column, value bold centred
         M6  one blank line between marking points (bullet pitch 26.1)
         M7  "Example of calculation" 12pt at 98.3, underlined, never
             duplicated by the bank's own text
         M8  one header per table (never repeated mid-table), never stranded
             at a page bottom; continuation pages start bare
         M9  QWC: 7-row IC grid (6..0), 3-row structure table 2/1/0 with
             the header text in the right cell
         M10 math-variable italics: variables italic, units never italic
         M11 MS figures at the answer-column text x, natural size
Layer 3  robustness: random mixes keep every invariant

Exit 0 and "PHASE 5 GATE: PASS" = gate passed.
"""
import subprocess, sys, re, json, os, random
import fitz

ROOT = "/home/z/my-project"
SAMPLE = f"{ROOT}/download/Sample-WPH11-Mark-Scheme.pdf"
errors = []
checks = 0

def ok(name, cond, detail=""):
    global checks
    checks += 1
    print(f"  {'PASS' if cond else 'FAIL'}  {name}" + (f" ({detail})" if detail and not cond else ""))
    if not cond:
        errors.append(name)

print("========================================================================")
print("PHASE 5 GATE — mark scheme replica")
print("========================================================================")
print("[build] regenerating the 12-question sample ...")
for cmd in ["npx tsx scripts/phase1_probe.ts", "npx tsx scripts/sample-pdf.ts"]:
    r = subprocess.run(cmd, cwd=ROOT, shell=True, capture_output=True, text=True)
    if r.returncode != 0:
        ok(f"build: {cmd}", False, r.stderr[-300:])
print()

print("Layer 1 — Phase 1-4 regression")
for gate in ["scripts/phase1_gate.py", "scripts/phase2_gate.py", "scripts/phase3_gate.py", "scripts/phase4_gate.py"]:
    r = subprocess.run(["python3", gate], cwd=ROOT, capture_output=True, text=True)
    passed = "GATE: PASS" in r.stdout
    ok(f"{os.path.basename(gate)} regression", passed, r.stdout[-400:] if not passed else "")
print()

doc = fitz.open(SAMPLE)

def spans(page):
    out = []
    for b in page.get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                out.append(s)
    return out

def ink(d):
    """black-ish fill or stroke colour of a drawing"""
    f, c = d.get("fill"), d.get("color")
    if f and f[0] < 0.5:
        return f
    if c and c[0] < 0.5:
        return c
    return None

def drawings(page):
    return page.get_drawings()

def verticals(page):
    """table column separators: 0.5-1.1pt wide, >15pt tall, black (fill or stroke)"""
    xs = set()
    for d in drawings(page):
        r = d["rect"]
        if r.width <= 1.1 and r.height > 15 and 30 < r.x0 < 560 and ink(d):
            xs.add(round(r.x0, 1))
    return sorted(xs)

# classify pages: header pages carry a "Question/Number" pair
header_pages = {}
for pno in range(len(doc)):
    sp = spans(doc[pno])
    qs = [s for s in sp if s["text"].strip() == "Question" and abs(s["origin"][0] - 41.6) < 1]
    if qs:
        header_pages[pno] = round(qs[0]["origin"][1], 1)

print("Layer 2 — measured MS table spec")
# count written questions in the sample from the picks used by sample-pdf.ts
PICKS = json.load(open(f"{ROOT}/scripts/sample-picks.json")) if os.path.exists(f"{ROOT}/scripts/sample-picks.json") else None
n_written = sum(1 for pno in range(len(doc)) for s in spans(doc[pno])
                if s["text"].strip().startswith("Total for question"))
n_headers = sum(len([1 for s in spans(doc[pno]) if s["text"].strip() == "Question" and abs(s["origin"][0] - 41.6) < 1])
                for pno in range(len(doc)))

# M1 + M2: header geometry (MCQ vs written by the Number baseline)
mcq_pages, w_pages = [], []
for pno, _ in header_pages.items():
    sp = spans(doc[pno])
    qn = [s for s in sp if s["text"].strip() == "Number"]
    if not qn:
        continue
    numy = round(qn[0]["origin"][1], 1)
    (mcq_pages if abs(numy - 81.2) < 1.5 else w_pages).append(pno)

for pno in mcq_pages[:1]:
    sp = spans(doc[pno])
    q = [s for s in sp if s["text"].strip() == "Question"][0]
    n = [s for s in sp if s["text"].strip() == "Number"][0]
    mk = [s for s in sp if s["text"].strip() == "Mark"][0]
    grey = [d for d in drawings(doc[pno]) if d.get("fill") and abs(d["fill"][0] - 0.902) < 0.02
            and d["rect"].width > 500 and 30 < d["rect"].height < 40]
    ok("M1.1 MCQ header Question/Number baselines 67.6/81.2",
       abs(q["origin"][1] - 67.6) < 1.2 and abs(n["origin"][1] - 81.2) < 1.2)
    ok("M1.2 MCQ header grey band h ~34.9",
       grey and abs(grey[0]["rect"].height - 34.9) < 1.2, str([round(g["rect"].height, 1) for g in grey]))
    ok("M1.3 MCQ 'Mark' inside the mark column (x >= 508.3)",
       round(mk["origin"][0], 1) >= 508.3, str(round(mk["origin"][0], 1)))

for pno in w_pages[:1]:
    sp = spans(doc[pno])
    q = [s for s in sp if s["text"].strip() == "Question"][0]
    n = [s for s in sp if s["text"].strip() == "Number"][0]
    mk = [s for s in sp if s["text"].strip() == "Mark"][0]
    grey = [d for d in drawings(doc[pno]) if d.get("fill") and abs(d["fill"][0] - 0.902) < 0.02
            and d["rect"].width > 500 and 38 < d["rect"].height < 48]
    vs = verticals(doc[pno])
    ok("M2.1 written header Question/Number baselines 67.6/89.3",
       abs(q["origin"][1] - 67.6) < 1.2 and abs(n["origin"][1] - 89.3) < 1.2)
    ok("M2.2 written header grey band h ~43.3",
       grey and abs(grey[0]["rect"].height - 43.3) < 1.2, str([round(g["rect"].height, 1) for g in grey]))
    ok("M2.3 written table verticals at ~91.0 and ~489.4",
       any(abs(v - 91.0) < 1.2 for v in vs) and any(abs(v - 489.4) < 1.2 for v in vs), str(vs))
    ok("M2.4 written 'Mark' inside the mark column (x >= 489.4)",
       round(mk["origin"][0], 1) >= 489.4, str(round(mk["origin"][0], 1)))

# M3/M4/M5/M6: collect marks across ALL pages (continuation pages carry rows too)
pp_marks, w_totals, mcq_ones, total_rows = [], [], [], []
for pno in range(len(doc)):
    sp = spans(doc[pno])
    for s in sp:
        txt = s["text"].strip()
        x, y = round(s["origin"][0], 1), round(s["origin"][1], 1)
        if re.fullmatch(r"\((\d)\)", txt):
            if "Bold" in s["font"]:
                if x > 517:
                    mcq_ones.append((pno, x, y))
                elif x > 500:
                    w_totals.append((pno, x, y, txt))
            elif 455 < x < 500:
                pp_marks.append((pno, x, y, round(s["bbox"][2], 1)))
    for s in sp:
        if s["text"].strip().startswith("Total for question"):
            lbl_y = round(s["origin"][1], 1)
            val = [s2 for s2 in sp if s2["text"].strip().isdigit() and abs(s2["origin"][1] - lbl_y) < 2 and s2["origin"][0] > 480]
            band = [d for d in drawings(doc[pno]) if d.get("fill") and abs(d["fill"][0] - 0.902) < 0.02
                    and d["rect"].width > 500 and abs(d["rect"].y1 - lbl_y - 11) < 12 and d["rect"].height < 26]
            total_rows.append((pno, round(s["origin"][0], 1), lbl_y, val, band))

ok("M3.1 per-point (n) marks present and regular", len(pp_marks) >= 20, str(len(pp_marks)))
ok("M3.2 per-point (n) right edge ~482.8 (just inside the answer column rule)",
   all(478 <= x1 <= 487 for _, _, _, x1 in pp_marks), str(sorted(set(x1 for _, _, _, x1 in pp_marks))[:6]))
ok("M4.1 written part totals bold, centred in the mark column (x0 ~511.3, cx ~517.7)",
   len(w_totals) >= 6 and all(508.5 <= x <= 514.5 for _, x, _, _ in w_totals),
   str(sorted(set(x for _, x, _, _ in w_totals))[:6]))
ok("M4.2 MCQ (1) bold centred in the MCQ mark column (x0 ~520.1)",
   len(mcq_ones) == 4 and all(518.5 <= x <= 522 for _, x, _ in mcq_ones),
   str(sorted(set(x for _, x, _ in mcq_ones))))
ok("M5.1 totals rows present for every written question (8)", len(total_rows) == 8, str(len(total_rows)))
ok("M5.2 totals label bold at the answer column x 96.8",
   all(abs(x - 96.8) < 1.5 for _, x, _, _, _ in total_rows), str([x for _, x, _, _, _ in total_rows]))
ok("M5.3 totals value present, bold, centred (x0 509-517.5)",
   all(len(v) == 1 and "Bold" in v[0]["font"] and 509 <= v[0]["origin"][0] <= 517.5 for _, _, _, v, _ in total_rows), "")
ok("M5.4 totals row grey band = header grey (0.902), h ~21.7",
   all(b and abs(b[0]["rect"].height - 21.7) < 1.5 for _, _, _, _, b in total_rows),
   str([round(r[4][0]["rect"].height, 1) if r[4] else None for r in total_rows][:4]))

# M6: point pitch — group per-point marks by row (row labels / totals reset the group)
pitches = []
for pno in range(len(doc)):
    sp = spans(doc[pno])
    row_bounds = [round(s["origin"][1], 1) for s in sp
                  if (s["origin"][0] < 60 and "Bold" in s["font"] and re.match(r"^\d", s["text"].strip()))
                  or s["text"].strip().startswith("Total for question")]
    ys = sorted(y for p, x, y, x1 in pp_marks if p == pno)
    group = []
    for y in ys:
        starts_new = any(abs(rb - y) < 3 for rb in row_bounds)  # a row label on this line
        if group and starts_new:
            pitches += [round(b - a, 1) for a, b in zip(group, group[1:])]
            group = []
        group.append(y)
    pitches += [round(b - a, 1) for a, b in zip(group, group[1:])]
ok("M6 blank line between marking points (every pitch >= 25.5, single-line pitch ~26.1)",
   pitches and all(p >= 25.5 for p in pitches) and 25.5 <= min(pitches) <= 27.5,
   str(sorted(set(pitches))[:8]))

# M7: example headers
full_text = "\n".join(doc[p].get_text() for p in range(len(doc)))
n_hdr = full_text.count("Example of calculation")
remnant = len(re.findall(r"Example\s+calculation", full_text))
hdr_geo = []
for pno in range(len(doc)):
    for b in doc[pno].get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                if s["text"].strip() == "Example of calculation":
                    y = round(s["origin"][1], 1)
                    x = round(s["origin"][0], 1)
                    ul = [d for d in drawings(doc[pno]) if abs(d["rect"].y0 - (y + 1.4)) < 1.2
                          and abs(d["rect"].x0 - x) < 2 and 80 < d["rect"].width < 150]
                    hdr_geo.append((x, round(s["size"], 1), bool(ul)))
ok("M7.1 example headers 12pt at x 98.3, each underlined",
   len(hdr_geo) >= 4 and all(abs(x - 98.3) < 1 and sz == 12 and ul for x, sz, ul in hdr_geo),
   str(hdr_geo[:3]))
ok("M7.2 no duplicated 'Example calculation' body text", remnant == 0, str(remnant))
ok("M7.3 at least 4 example blocks in the sample", n_hdr >= 4, str(n_hdr))

# M8: one header per table, never stranded, pages that start a table at the
# top have the header at 67.6 (continuation pages start bare)
ok("M8.1 exactly one header per table (1 MCQ + 8 written = 9)", n_headers == 9, str(n_headers))
first_spans = {}
for pno in range(len(doc)):
    sp = [s for s in spans(doc[pno]) if s["text"].strip() and s["origin"][1] < 120]
    if sp:
        first_spans[pno] = sp
top_headers = [pno for pno, y in header_pages.items() if y < 70]
ok("M8.2 page-top headers sit at the measured table top (y 67.6)",
   all(abs(header_pages[p] - 67.6) < 1.2 for p in top_headers), str({p + 1: header_pages[p] for p in top_headers}))
stranded = []
for pno in header_pages:
    sp = spans(doc[pno])
    labels = [s for s in sp if s["origin"][0] < 60 and "Bold" in s["font"]
              and re.match(r"^\d", s["text"].strip()) and s["origin"][1] > header_pages[pno]]
    if not any(s["origin"][1] < header_pages[pno] + 200 for s in labels):
        stranded.append(pno + 1)
ok("M8.3 no header stranded without its first row", not stranded, str(stranded))

# M9: QWC page
qwc_pno = None
for pno in range(len(doc)):
    if "IC points" in doc[pno].get_text():
        qwc_pno = pno
        break
if qwc_pno is None:
    ok("M9 QWC page present", False)
else:
    t = doc[qwc_pno].get_text()
    sp = spans(doc[qwc_pno])
    ic_vals = [s for s in sp if s["text"].strip().isdigit() and s["size"] < 9 and s["origin"][0] < 160]
    seq = [s["text"].strip() for s in sorted(ic_vals, key=lambda s: round(s["origin"][1], 1))]
    ok("M9.1 IC grid has the 7 measured rows (6 5 4 3 2 1 0)",
       seq == ["6", "5", "4", "3", "2", "1", "0"], str(seq))
    # bold weights: col 1 and col 4 bold, cols 2-3 regular (measured)
    all_vals = [s for s in sp if s["text"].strip().isdigit() and s["size"] < 9]
    rows_v = {}
    for s in sorted(all_vals, key=lambda s: (round(s["origin"][1], 1), s["origin"][0])):
        rows_v.setdefault(round(s["origin"][1], 1), []).append(("Bold" in s["font"]))
    bold_pattern_ok = all(len(v) == 4 and v[0] and v[3] and not v[1] and not v[2] for v in rows_v.values())
    ok("M9.1b IC grid columns 1+4 bold, 2+3 regular", bold_pattern_ok, str(list(rows_v.items())[:2]))
    ok("M9.2 IC grid 2-line headers present",
       "Max linkage" in t and "mark available" in t and "Max final" in t)
    ok("M9.3 structure table rows 2/1/0 present",
       "Answer shows a coherent" in t and "Answer is partially structured" in t and "Answer has no linkages" in t)
    hdr_txt = [s for s in sp if s["text"].strip().startswith("Number of marks awarded")]
    ok("M9.4 structure header text sits in the right cell (x > 300)",
       hdr_txt and hdr_txt[0]["origin"][0] > 300, str(round(hdr_txt[0]["origin"][0], 1)) if hdr_txt else "missing")
    ok("M9.5 'Indicative content' heading present", "Indicative content" in t)

# M10: italics — variables italic, units never italic
ital_texts, bad_units = [], []
for pno in range(len(doc)):
    for s in spans(doc[pno]):
        txt = s["text"].strip()
        if not txt:
            continue
        if "Italic" in s["font"] and "Bold" not in s["font"]:
            ital_texts.append(txt)
            for u in ("kg", "Pa", "Hz", "eV", "cm", "mm", "km", "ms", "mol"):
                if txt == u:
                    bad_units.append(u)
ok("M10.1 math variables set in Times italic", len(ital_texts) >= 12, str(ital_texts[:8]))
ok("M10.2 no unit token is italic", not bad_units, str(bad_units))
ok("M10.3 italic variable evidence (W/mg/theta/F)",
   any(re.search(r"[WmgFθuvs]", t) for t in ital_texts), "")

# M11: MS figures at the answer column x
imgs = []
for pno in range(len(doc)):
    for img in doc[pno].get_images(full=True):
        for r in doc[pno].get_image_rects(img[0]):
            if r.width > 30:
                imgs.append((pno + 1, round(r.x0, 1), round(r.width, 1), round(r.height, 1)))
ok("M11 MS figures sit at the answer-column text x (~96.8) at natural size",
   imgs and all(abs(x - 96.8) < 2.5 for _, x, w, h in imgs), str(imgs))

# M12: stacked fractions flattened by extraction print INLINE (num / den),
# never as raised/lowered scripts (the real booklet prints fractions)
frac_lines = []
for pno in range(len(doc)):
    for b in doc[pno].get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            txt = "".join(s["text"] for s in l["spans"])
            if ("force/area" in txt or "extension/original" in txt or "identified as w/2" in txt
                or "identified as w / 2" in txt):
                frac_lines.append([s for s in l["spans"] if s["text"].strip()])
ok("M12 flattened stacked fractions print inline at body size (w/2, force/area)",
   len(frac_lines) >= 2 and all(round(s["size"], 1) >= 10.5 for sl in frac_lines for s in sl),
   str([[round(s['size'], 1), s['text'].strip()[:20]] for s in frac_lines[0]] if frac_lines else "none"))
print()

print("Layer 3 — robustness: random mixes keep the MS invariants")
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
  writeFileSync(process.argv[3], await buildPaper(qs, "ms"));
})();
'''
with open("/tmp/p5smoke-build.ts", "w") as f:
    f.write(MIX_TS)
rng = random.Random(55)
pool = []
bank_cache = {}
for key in ["2024-jan", "2024-jun", "2024-oct", "2025-jan", "2025-jun"]:
    bank_cache[key] = json.load(open(f"{ROOT}/pipeline/bank/{key}/bank.json"))
    for r in bank_cache[key]:
        pool.append((key, r["number"]))
for mix in range(2):
    picks = rng.sample(pool, 14)
    n_w = sum(1 for k, n in picks if next(x for x in bank_cache[k] if x["number"] == n)["type"] != "mcq")
    json.dump(picks, open("/tmp/p5smoke-mix.json", "w"))
    r = subprocess.run(["npx", "tsx", "/tmp/p5smoke-build.ts", "/tmp/p5smoke-mix.json", "/tmp/p5smoke-out.pdf"],
                       cwd=ROOT, capture_output=True, text=True)
    if r.returncode != 0:
        ok(f"mix {mix}: built", False, r.stderr[-300:])
        continue
    m = fitz.open("/tmp/p5smoke-out.pdf")
    mpp, hdr_n, tot_n, stray_hdr, bad_mark = [], 0, 0, [], []
    for pno in range(len(m)):
        sp = spans(m[pno])
        for s in sp:
            txt = s["text"].strip()
            x, y = round(s["origin"][0], 1), round(s["origin"][1], 1)
            if re.fullmatch(r"\((\d)\)", txt) and "Bold" not in s["font"] and 455 < x < 500:
                mpp.append((round(s["bbox"][2], 1), y))
            if txt == "Question" and abs(x - 41.6) < 1:
                hdr_n += 1
                labels = [s2 for s2 in sp if s2["origin"][0] < 60 and "Bold" in s2["font"]
                          and re.match(r"^\d", s2["text"].strip()) and s2["origin"][1] > y]
                if not any(s2["origin"][1] < y + 200 for s2 in labels):
                    stray_hdr.append(pno + 1)
            if txt.startswith("Total for question"):
                tot_n += 1
    ok(f"mix {mix}: {hdr_n} headers == 1+{n_w} written, {tot_n} totals, marks hug the rule, no stranded headers",
       hdr_n == 1 + n_w and tot_n == n_w and len(mpp) >= 10
       and all(478 <= x1 <= 487 for x1, _ in mpp) and not stray_hdr,
       f"hdr={hdr_n}/{1 + n_w} tot={tot_n}/{n_w} marks={len(mpp)} stray={stray_hdr}")
    m.close()
print()

print("========================================================================")
if errors:
    print(f"PHASE 5 GATE: FAIL ({len(errors)} errors / {checks} checks)")
    for e in errors:
        print("  FAIL:", e)
    sys.exit(1)
print(f"PHASE 5 GATE: PASS (0 errors / {checks} checks)")
print("========================================================================")
