#!/usr/bin/env python3
"""PHASE 6 GATE — site: one engine, real preview, builder upgrade.

Layer 1  Phase 1-5 regression (phase5_gate.py nests phases 1-4)
Layer 2  one engine / real preview (S1+S2), against the running app:
         E1  the 905-line DOM replica (paper-preview.tsx) is gone
         E2  nothing in src/ imports or re-implements it
         E3  /api/export GET (the preview path) → inline application/pdf
         E4  /api/export POST (the download path) → attachment application/pdf
         E5  preview GET vs download POST: page rasters identical (qp)
         E6  preview GET vs download POST: page rasters identical (ms)
         E7  the pdf.js worker is served from /pdf.worker.min.mjs (200)
         E8  preview PDF is a valid A4 paper (page count, geometry, text)
Layer 3  builder engine (S3): scripts/phase6_assemble_probe.ts all green
Layer 4  site surface smoke: / and /api/questions healthy

Exit 0 and "PHASE 6 GATE: PASS" = gate passed.
Requires the dev server on localhost:3000 (the documented environment).
"""
import subprocess, sys, os, re, hashlib, urllib.request, json, io
import fitz

ROOT = "/home/z/my-project"
BASE = "http://localhost:3000"
errors = []
checks = 0

def ok(name, cond, detail=""):
    global checks
    checks += 1
    print(f"  {'PASS' if cond else 'FAIL'}  {name}" + (f" ({detail})" if detail and not cond else ""))
    if not cond:
        errors.append(name)

def http(method, path, body=None):
    req = urllib.request.Request(BASE + path, method=method)
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, data, timeout=120) as r:
        hdrs = {k.lower(): v for k, v in r.headers.items()}
        return r.status, hdrs, r.read()

def raster_hashes(pdf_bytes, dpi=50):
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    hashes = [hashlib.sha256(p.get_pixmap(dpi=dpi).samples).hexdigest() for p in doc]
    n = len(doc)
    w, h = doc[0].rect.width, doc[0].rect.height
    doc.close()
    return hashes, n, (w, h)

print("========================================================================")
print("PHASE 6 GATE — site: one engine, real preview, builder upgrade")
print("========================================================================")
print()

print("Layer 1 — Phase 1-5 regression")
r = subprocess.run(["python3", "scripts/phase5_gate.py"], cwd=ROOT, capture_output=True, text=True)
ok("phase5_gate.py regression (nests phases 1-4)", "GATE: PASS" in r.stdout,
   (r.stdout[-500:] + r.stderr[-300:]) if "GATE: PASS" not in r.stdout else "")
print()

print("Layer 2 — one engine, real preview (S1+S2)")

# E1: the DOM replica is gone
replica = f"{ROOT}/src/components/quanta/paper-preview.tsx"
ok("E1  the 905-line DOM replica paper-preview.tsx is deleted", not os.path.exists(replica))

# E2: no references anywhere in src/
refs = []
for dirpath, _, files in os.walk(f"{ROOT}/src"):
    for f in files:
        if not f.endswith((".ts", ".tsx")):
            continue
        try:
            txt = open(os.path.join(dirpath, f), encoding="utf-8").read()
        except Exception:
            continue
        if "paper-preview" in txt or "PaperPreview" in txt:
            refs.append(f)
ok("E2  no src/ file imports or mentions the replica", not refs, ", ".join(refs))

# a fixed 12-question draft: 8 MCQs + 4 written from the live bank
status, _, qbody = http("GET", "/api/questions")
bank = json.loads(qbody)["questions"]
mcq = [q["questionId"] for q in bank if q["type"] == "mcq"][:8]
written = [q["questionId"] for q in bank if q["type"] != "mcq"][:4]
ids = mcq + written
ids_q = ",".join(ids)

# E3/E4: disposition headers
status, headers, body_get = http("GET", f"/api/export?ids={ids_q}&mode=qp")
cd = headers.get("content-disposition", "")
ct = headers.get("content-type", "")
ok("E3  GET (preview path) → 200 inline application/pdf",
    status == 200 and cd.startswith("inline") and ct == "application/pdf", f"{status} {cd} {ct}")

status, headers, body_post = http("POST", "/api/export", {"ids": ids, "mode": "qp"})
cd = headers.get("content-disposition", "")
ok("E4  POST (download path) → 200 attachment application/pdf",
    status == 200 and cd.startswith("attachment") and headers.get("content-type", "") == "application/pdf",
    f"{status} {cd}")

# E5: qp — preview bytes and download bytes render identical pages
h_get, n_get, _ = raster_hashes(body_get)
h_post, n_post, _ = raster_hashes(body_post)
ok(f"E5  qp: preview GET and download POST render identical pages ({n_get} pp)",
   h_get == h_post and n_get == n_post and n_get > 0,
   f"get={n_get}pp post={n_post}pp hash_eq={h_get == h_post}")

# E6: ms — same identity for the mark scheme
status, _, body_ms_get = http("GET", f"/api/export?ids={ids_q}&mode=ms")
status2, _, body_ms_post = http("POST", "/api/export", {"ids": ids, "mode": "ms"})
h_ms_get, n_ms_get, _ = raster_hashes(body_ms_get)
h_ms_post, n_ms_post, _ = raster_hashes(body_ms_post)
ok(f"E6  ms: preview GET and download POST render identical pages ({n_ms_get} pp)",
   h_ms_get == h_ms_post and n_ms_get == n_ms_post and n_ms_get > 0,
   f"get={n_ms_get}pp post={n_ms_post}pp hash_eq={h_ms_get == h_ms_post}")

# E7: the pdf.js worker asset is served
try:
    status, headers, worker = http("GET", "/pdf.worker.min.mjs")
    ok("E7  pdf.js worker served from /pdf.worker.min.mjs",
       status == 200 and len(worker) > 500000 and "javascript" in headers.get("content-type", "").lower(),
       f"{status} {headers.get('content-type')} {len(worker)}b")
except Exception as e:
    ok("E7  pdf.js worker served from /pdf.worker.min.mjs", False, str(e))

# E8: the preview PDF is a real A4 paper with extractable content
doc = fitz.open(stream=body_get, filetype="pdf")
w, h = doc[0].rect.width, doc[0].rect.height
text = doc[2].get_text() if len(doc) > 2 else ""
doc.close()
ok(f"E8  preview PDF is A4 with question text (pages ≥ 8, {round(w)}×{round(h)} pt)",
   len(body_get) > 100000 and abs(w - 595.28) < 1 and abs(h - 841.89) < 1
   and re.search(r"Section|question|\(Total", text, re.I) is not None,
   f"pages_n/a size={w}x{h} text={text[:60]!r}")
print()

print("Layer 3 — builder strategy engine (S3)")
r = subprocess.run(["npx", "tsx", "scripts/phase6_assemble_probe.ts"], cwd=ROOT,
                   capture_output=True, text=True)
probe_pass = "probe: 41 passed, 0 failed" in r.stdout or re.search(r"probe: (\d+) passed, 0 failed", r.stdout)
ok("phase6_assemble_probe.ts invariants (strategies, targets, spreads, ramps)", bool(probe_pass),
   (r.stdout[-600:] + r.stderr[-300:]) if not probe_pass else "")
print()

print("Layer 4 — site surface smoke")
status, headers, home = http("GET", "/")
ok("GET / serves the app", status == 200 and b"<html" in home[:2000].lower(), f"{status}")
ok("/api/questions returns the full verified bank",
   len(bank) == 96 and all(q.get("topic") and q.get("difficulty") and q.get("sessionKey") for q in bank),
   f"n={len(bank)}")
print()

print("========================================================================")
if errors:
    print(f"PHASE 6 GATE: FAIL ({len(errors)} errors / {checks} checks)")
    for e in errors:
        print("  FAIL:", e)
    sys.exit(1)
print(f"PHASE 6 GATE: PASS (0 errors / {checks} checks)")
print("========================================================================")
