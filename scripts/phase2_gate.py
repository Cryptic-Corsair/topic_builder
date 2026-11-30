#!/usr/bin/env python3
"""PHASE 2 GATE — question-block flow engine (L1, L2, C4, C6).

Layer 1  Phase 1 regression (25 checks — correctness sprint must still pass)
Layer 2  flow audit (11 checks — the measured conventions of the June 2021
         WPH11/01 reference: closure/marks/number never orphaned, figures
         never separated from stems, labels travel with final rows, spacing
         chain, Section B fill benchmarked against the real booklet)
Layer 3  robustness smoke (random question mixes through the engine)

Exit 0 and "PHASE 2 GATE: PASS" = gate passed.
"""
import subprocess, sys, re, os
import fitz

ROOT = "/home/z/my-project"
errors = []

print("=" * 72)
print("PHASE 2 GATE — question-block flow engine (L1, L2, C4, C6)")
print("=" * 72)
print("[build] regenerating golden probe + 12-question sample ...")
for cmd in ["npx tsx scripts/phase1_probe.ts", "npx tsx scripts/sample-pdf.ts"]:
    r = subprocess.run(cmd, cwd=ROOT, shell=True, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout[-1500:], r.stderr[-1500:])
        sys.exit(f"build failed: {cmd}")

print("\nLayer 1 — Phase 1 regression")
r = subprocess.run(["python3", "scripts/phase1_gate.py"], cwd=ROOT, capture_output=True, text=True)
out = r.stdout
for line in out.splitlines():
    if line.strip().startswith("PASS") or line.strip().startswith("FAIL"):
        print("  " + line.strip())
if r.returncode != 0:
    errors.append("Phase 1 regression failed")

print("\nLayer 2 — flow audit (June 2021 reference conventions)")
r = subprocess.run(["python3", "scripts/phase2_flow.py"], cwd=ROOT, capture_output=True, text=True)
out = r.stdout
started = False
for line in out.splitlines():
    if line.startswith("  PASS") or line.startswith("  FAIL"):
        print("  " + line.strip())
        started = True
    elif started and line.strip().startswith("- "):
        print("    " + line.strip())
if r.returncode != 0:
    errors.append("Flow audit failed")

print("\nLayer 3 — robustness smoke (random mixes)")
SMOKE_TS = r'''
import { readFileSync, writeFileSync } from "fs";
import { buildPaper } from "/home/z/my-project/src/lib/pdf";
const mixes: any = JSON.parse(readFileSync(process.argv[2], "utf-8"));
function bank(key: string, n: number): any {
  return JSON.parse(readFileSync(`/home/z/my-project/pipeline/bank/${key}/bank.json`, "utf-8")).find((x: any) => x.number === n);
}
function norm(key: string, r: any): any {
  const F = (f: any) => ({ ...f, path: `/figures/${key}/${f.path.split("/").pop()}` });
  return { ...r,
    stem: { ...r.stem, figures: (r.stem?.figures ?? []).map(F) },
    parts: r.parts.map((p: any) => ({ ...p, figures: (p.figures ?? []).map(F), subparts: (p.subparts ?? []).map((sp: any) => ({ ...sp, figures: (sp.figures ?? []).map(F) })) })),
    optionsFigure: r.optionsFigure ? F(r.optionsFigure) : null,
  };
}
(async () => {
  for (let m = 0; m < mixes.length; m++) {
    const qs = mixes[m].map(([k, n]: any) => norm(k, bank(k, n)));
    writeFileSync(`/tmp/p2smoke-${m}.pdf`, await buildPaper(qs, "qp"));
  }
})();
'''
os.makedirs("/tmp", exist_ok=True)
with open("/tmp/p2smoke-build.ts", "w") as f:
    f.write(SMOKE_TS)

import json, random
SESSIONS = ["2024-oct", "2024-jan", "2025-jun", "2024-jun", "2025-jan"]
BANKS = {s: json.load(open(f"{ROOT}/pipeline/bank/{s}/bank.json")) for s in SESSIONS}
random.seed(20261130)
mixes = []
for _ in range(4):
    picks: list = []
    for s in random.sample(SESSIONS, 3):
        pool = [r for r in BANKS[s] if r["totalMarks"] <= 12]
        for r in random.sample(pool, min(4, len(pool))):
            picks.append([s, r["number"]])
    if not any(next(r for r in BANKS[p[0]] if r["number"] == p[1])["type"] == "mcq" for p in picks):
        s0 = SESSIONS[0]
        mcq = next(r for r in BANKS[s0] if r["type"] == "mcq")
        picks.append([s0, mcq["number"]])
    mixes.append(picks[:10])
json.dump(mixes, open("/tmp/p2smoke-mixes.json", "w"))

r = subprocess.run(["npx", "tsx", "/tmp/p2smoke-build.ts", "/tmp/p2smoke-mixes.json"], cwd=ROOT, capture_output=True, text=True)
if r.returncode != 0:
    print(r.stdout[-1200:], r.stderr[-1200:])
    errors.append("smoke build failed")
else:
    FURN = {"DO NOT WRITE IN THIS AREA", "Turn over"}
    def page_lines(page):
        rows = []
        for blk in page.get_text("dict")["blocks"]:
            if blk.get("type") != 0: continue
            for line in blk["lines"]:
                txt = "".join(sp["text"] for sp in line["spans"])
                y = line["spans"][0]["origin"][1] if line["spans"] else 0
                x0 = line["bbox"][0]
                rows.append((round(y, 1), round(x0, 1), txt))
        rows.sort()
        return [q for q in rows if 36 < q[0] < 795 and 35 < q[1] < 561 and q[2].strip() and q[2].strip() not in FURN]
    def page_images(page):
        return [(b["bbox"][1], b["bbox"][3]) for b in page.get_text("dict")["blocks"]
                if b.get("type") == 1 and b["bbox"][0] > 35 and b["bbox"][2] < 560.3]
    total = 0
    for m in range(len(mixes)):
        doc = fitz.open(f"/tmp/p2smoke-{m}.pdf")
        g = [0, 0, 0, 0]
        for pno in range(1, len(doc) + 1):
            page = doc[pno - 1]
            lines = page_lines(page); imgs = page_images(page)
            vis = sorted([(y, t.strip()) for y, x, t in lines] + [(y0, "[fig]") for y0, y1 in imgs])
            if not vis: continue
            if re.match(r"\(Total for Question|^TOTAL FOR", vis[0][1]): g[0] += 1
            if re.fullmatch(r"\(\d+\)", vis[-1][1]): g[1] += 1
            if lines and re.fullmatch(r"\*?\d{1,2}", lines[-1][2].strip()) and not (imgs and not any(y > max(y1 for _, y1 in imgs) for y, _, _ in lines)): g[2] += 1
            if pno < len(doc):
                nl = page_lines(doc[pno])
                nf = nl[0][2].strip() if nl else ""
                fb = max([y1 for _, y1 in imgs], default=0)
                tb = [t for y, x, t in lines if y > fb]
                if imgs and not tb and fb > 640 and nf and not (set(nf) <= {"."} or re.match(r"^\(\d+\)$", nf)):
                    g[3] += 1
        ok = sum(g) == 0
        print(f"  {'PASS' if ok else 'FAIL'}  mix {m}: {len(doc)} pages, {len(mixes[m])} questions (closure-top={g[0]} marks-orphan={g[1]} number-orphan={g[2]} fig-strand={g[3]})")
        total += sum(g)
    if total:
        errors.append(f"smoke violations: {total}")

print("\n[evidence] rebuilding side-by-side montage ...")
r = subprocess.run(["python3", "scripts/phase2_evidence.py"], cwd=ROOT, capture_output=True, text=True)
if r.returncode != 0 or not os.path.exists(f"{ROOT}/download/Phase2-Evidence.png"):
    errors.append("evidence montage failed")

print()
print("=" * 72)
if errors:
    print(f"PHASE 2 GATE: FAIL ({len(errors)} error(s))")
    for e in errors:
        print("  -", e)
    print("=" * 72)
    sys.exit(1)
print("PHASE 2 GATE: PASS (0 errors / 25 + 11 + 4 checks)")
print("=" * 72)
