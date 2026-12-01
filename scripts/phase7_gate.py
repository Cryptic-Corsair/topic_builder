#!/usr/bin/env python3
"""PHASE 7 GATE — robustness and readiness proof (roadmap phase 7).

Ten randomized full regenerations through the production export path, each
checked against the roadmap's invariant list plus the identity/determinism
properties the site relies on:

  Layer 1  Phase 1-6 regression (phase6_gate.py nests phases 1-5) and the
           engine golden freeze (96 records digest-locked to the accepted build)
  Layer 2  per randomized run:
    V1  paper shape — QP and MS are A4, sane page counts, honest cover
        (total marks sentence + 90-min-per-80-marks Time box)
    V2  numbering bijection — "(Total for Question N …)" prints once for
        every paper number 1..n, nothing else
    V3  mark sums — per-question totals equal the builder's metadata; the
        question sum equals the printed paper total; Section A/B totals
        equal the builder's section splits; absent sections print no line
    V4  QP→MS mapping — every MS row label maps into the paper numbering;
        every written question's MS total row equals the QP total
    V5  no raw markup — extracted QP and MS text carry no ^{ / _{ tokens
    V6  no orphans — no closure line starts a page; no marks label or bare
        question number ends one; no figure stranded at a page bottom
    V7  figure containment — every expected crop is drawn at its expected
        size on a page carrying its own question's text; the scaled-drawing
        grid question prints as a vector lattice; trimmed crops carry their
        credit as text below the image
    V8  preview GET and download POST render identical pages (qp + ms)
    V9  re-export is raster-deterministic
  Layer 3  visual spot checks — contact sheet of 30 pages across the ten runs

Run matrix: scripts/phase7_driver.ts randomizes strategy / target mode /
spread / ramp / target value / pool / seed under master seed 20261201, and
adds two deliberate edge runs (written-only pool, MCQ-only pool). Every draft
is assembled by the site's own engine (assembleDraft) and exported through
/api/export — the exact bytes a user's download button produces.

Exit 0 and "PHASE 7 GATE: PASS" = gate passed.
Requires the dev server on localhost:3000 (the documented environment).
"""
import subprocess, sys, re, os, json, hashlib, math, time, unicodedata
import urllib.request
import fitz

ROOT = "/home/z/my-project"
BASE = "http://localhost:3000"
RUNS_DIR = f"{ROOT}/download/phase7-runs"
RUNS_JSON = "/tmp/phase7-runs.json"

errors = []
checks = 0

def ok(name, cond, detail=""):
    global checks
    checks += 1
    if cond:
        print(f"  PASS  {name}")
    else:
        print(f"  FAIL  {name}  {detail}")
        errors.append(f"{name} {detail}")

def http(method, path, body=None):
    req = urllib.request.Request(BASE + path, method=method)
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, data, timeout=180) as r:
        hdrs = {k.lower(): v for k, v in r.headers.items()}
        return r.status, hdrs, r.read()

def raster_hashes(pdf_bytes, dpi=50):
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    hashes = [hashlib.sha256(p.get_pixmap(dpi=dpi).samples).hexdigest() for p in doc]
    n = len(doc)
    doc.close()
    return hashes, n

FURN = {"DO NOT WRITE IN THIS AREA", "Turn over"}

def content_rows(page):
    """text lines inside the printed frame, furniture removed, reading order"""
    rows = []
    for blk in page.get_text("dict")["blocks"]:
        if blk.get("type") != 0:
            continue
        for line in blk["lines"]:
            txt = "".join(sp["text"] for sp in line["spans"])
            y = line["spans"][0]["origin"][1] if line["spans"] else 0
            x0 = line["bbox"][0]
            rows.append((round(y, 1), round(x0, 1), txt))
    rows.sort()
    return [r for r in rows if 36 < r[0] < 795 and 35 < r[1] < 561 and r[2].strip() and r[2].strip() not in FURN]

def content_images(page):
    return [i["bbox"] for i in page.get_image_info()
            if i["bbox"][0] > 35 and i["bbox"][2] < 560.3]

def norm_text(s):
    s = unicodedata.normalize("NFKC", s)
    s = s.replace("^{", "").replace("_{", "").replace("}", "")
    return re.sub(r"\s+", "", s)

def minutes_label(marks):
    m = max(10, int((marks * 90 / 80) / 5 + 0.5) * 5)
    h, rem = divmod(m, 60)
    parts = []
    if h:
        parts.append(f"{h} hour" + ("s" if h > 1 else ""))
    if rem:
        parts.append(f"{rem} minutes")
    return " ".join(parts) or f"{m} minutes"

TRIMMED_CREDITS = {
    "/figures/2025-jan/Q13_f12.png",
    "/figures/2025-jan/Q18_f20.png",
    "/figures/2025-jun/Q18_f23.png",
}

# ---------------------------------------------------------------- run checks
def check_run(run):
    rn = run["run"]
    ids = run["ids"]
    ids_q = ",".join(ids)
    exp = run["expected"]
    t0 = time.time()

    # ---- exports through the production path
    st, hdr, qp_post = http("POST", "/api/export", {"ids": ids, "mode": "qp"})
    ok(f"R{rn} QP export (download POST) → 200 application/pdf",
       st == 200 and hdr.get("content-type") == "application/pdf" and len(qp_post) > 50000,
       f"{st} {len(qp_post)}b {hdr.get('content-type')}")
    st, hdr, ms_post = http("POST", "/api/export", {"ids": ids, "mode": "ms"})
    ok(f"R{rn} MS export (download POST) → 200 application/pdf",
       st == 200 and hdr.get("content-type") == "application/pdf" and len(ms_post) > 30000,
       f"{st} {len(ms_post)}b {hdr.get('content-type')}")
    st, _, qp_get = http("GET", f"/api/export?ids={ids_q}&mode=qp")
    ok(f"R{rn} QP export (preview GET) → 200", st == 200, str(st))
    st, _, ms_get = http("GET", f"/api/export?ids={ids_q}&mode=ms")
    ok(f"R{rn} MS export (preview GET) → 200", st == 200, str(st))
    _, _, qp_post2 = http("POST", "/api/export", {"ids": ids, "mode": "qp"})

    # V8 preview vs download identity
    hq_get, n_get = raster_hashes(qp_get)
    hq_post, n_post = raster_hashes(qp_post)
    ok(f"R{rn} qp: preview GET and download POST render identical pages ({n_get} pp)",
       hq_get == hq_post and n_get == n_post and n_get > 0,
       f"get={n_get}pp post={n_post}pp eq={hq_get == hq_post}")
    hm_get, nm_get = raster_hashes(ms_get)
    hm_post, nm_post = raster_hashes(ms_post)
    ok(f"R{rn} ms: preview GET and download POST render identical pages ({nm_get} pp)",
       hm_get == hm_post and nm_get == nm_post and nm_get > 0,
       f"get={nm_get}pp post={nm_post}pp eq={hm_get == hm_post}")

    # V9 determinism
    h2, n2 = raster_hashes(qp_post2)
    ok(f"R{rn} re-export deterministic (same ids → same pages)",
       h2 == hq_post and n2 == n_post)

    # ---- persist run artifacts
    os.makedirs(RUNS_DIR, exist_ok=True)
    qp_path = f"{RUNS_DIR}/run-{rn:02d}-question-paper.pdf"
    ms_path = f"{RUNS_DIR}/run-{rn:02d}-mark-scheme.pdf"
    open(qp_path, "wb").write(qp_post)
    open(ms_path, "wb").write(ms_post)

    # ---- V1 paper shape
    qdoc = fitz.open(stream=qp_post, filetype="pdf")
    mdoc = fitz.open(stream=ms_post, filetype="pdf")
    w, h = qdoc[0].rect.width, qdoc[0].rect.height
    cover_txt = qdoc[0].get_text()
    shape_ok = (abs(w - 595.28) < 1 and abs(h - 841.89) < 1 and len(qdoc) >= 6
                and "WPH11/01" in cover_txt
                and f"The total mark for this paper is {exp['marks']}." in cover_txt
                and minutes_label(exp["marks"]) in cover_txt)
    ok(f"R{rn} QP shape: A4, {len(qdoc)} pp, cover total {exp['marks']} + Time {minutes_label(exp['marks'])}",
       shape_ok, f"{round(w)}x{round(h)} {len(qdoc)}pp cover={'WPH11/01' in cover_txt}")
    mw, mh = mdoc[0].rect.width, mdoc[0].rect.height
    ms_all = "\n".join(p.get_text() for p in mdoc)
    ok(f"R{rn} MS shape: A4, {len(mdoc)} pp, guidance present",
       abs(mw - 595.28) < 1 and abs(mh - 841.89) < 1 and len(mdoc) >= 4
       and "General Marking Guidance" in ms_all,
       f"{round(mw)}x{round(mh)} {len(mdoc)}pp")

    # ---- extraction
    qpages = {i + 1: content_rows(qdoc[i]) for i in range(len(qdoc))}
    qimgs = {i + 1: content_images(qdoc[i]) for i in range(len(qdoc))}
    qdraws = {i + 1: qdoc[i].get_drawings() for i in range(len(qdoc))}
    qtext_norm = {i + 1: norm_text(qdoc[i].get_text()) for i in range(len(qdoc))}
    ftq = "\n".join(t for _, _, t in (row for pg in qpages.values() for row in pg))
    n = exp["count"]

    # ---- V2 numbering bijection (also pins each question's closure page)
    found = re.findall(r"\(Total for Question (\d+) = (\d+) marks?\)", ftq)
    nums = sorted(int(a) for a, _ in found)
    ok(f"R{rn} numbering bijection: questions 1..{n}, each printed once",
       nums == list(range(1, n + 1)), f"got {nums}")
    closure_page = {}
    for pno in range(1, len(qdoc) + 1):
        for m in re.finditer(r"\(Total for Question (\d+) = \d+ marks?\)", "\n".join(t for _, _, t in qpages[pno])):
            closure_page[int(m.group(1))] = pno

    # ---- V3 mark sums
    totals = {int(a): int(b) for a, b in found}
    per_q_bad = {q["n"]: (totals.get(q["n"]), q["marks"]) for q in run["questions"]
                 if totals.get(q["n"]) != q["marks"]}
    secA_line = f"TOTAL FOR SECTION A = {exp['sectionA']['marks']} MARKS"
    secB_line = f"TOTAL FOR SECTION B = {exp['sectionB']['marks']} MARKS"
    paper_line = f"TOTAL FOR PAPER = {exp['marks']} MARKS"
    sums_ok = (not per_q_bad
               and sum(totals.values()) == exp["marks"]
               and paper_line in ftq
               and (secA_line in ftq) == (exp["sectionA"]["count"] > 0)
               and (secB_line in ftq) == (exp["sectionB"]["count"] > 0)
               and (exp["sectionA"]["count"] == 0 or secA_line in ftq)
               and (exp["sectionB"]["count"] == 0 or secB_line in ftq))
    ok(f"R{rn} mark sums: per-question == builder, paper {exp['marks']}, "
       f"sections A:{exp['sectionA']['marks']}/B:{exp['sectionB']['marks']}",
       sums_ok,
       f"bad={per_q_bad} sum={sum(totals.values())} paper={paper_line in ftq} "
       f"A={secA_line in ftq} B={secB_line in ftq}")

    # ---- V4 QP→MS mapping
    ms_spans = []
    for pno in range(len(mdoc)):
        for blk in mdoc[pno].get_text("dict")["blocks"]:
            if blk.get("type") != 0:
                continue
            for line in blk["lines"]:
                for sp in line["spans"]:
                    ms_spans.append((pno + 1, sp["bbox"][0], sp["origin"][1], sp["text"]))
    labels = {t.strip() for _, x, _, t in ms_spans
              if x < 60 and re.fullmatch(r"\d{1,2}(\([a-z]\))?(\([iv]+\))?", t.strip())}
    bases = set()
    for l in labels:
        m = re.match(r"^(\d+)", l)
        if m:
            bases.add(int(m.group(1)))
    written_ns = {q["n"] for q in run["questions"] if q["type"] != "mcq"}
    mcq_ns = {q["n"] for q in run["questions"] if q["type"] == "mcq"}
    ok(f"R{rn} MS labels map into paper numbering 1..{n} (no stray rows)",
       bases <= set(range(1, n + 1)), f"stray={sorted(bases - set(range(1, n + 1)))}")
    ok(f"R{rn} MS carries rows for every question ({len(mcq_ns)} MCQ + {len(written_ns)} written)",
       bases == set(range(1, n + 1)), f"missing={sorted(set(range(1, n + 1)) - bases)}")
    ms_totals = {}
    for pno, x, y, t in ms_spans:
        m = re.match(r"^Total for question (\d+)$", t.strip())
        if not m:
            continue
        for pno2, x2, y2, t2 in ms_spans:
            if pno2 == pno and t2.strip().isdigit() and x2 > 480 and abs(y2 - y) < 2:
                ms_totals[int(m.group(1))] = int(t2.strip())
    ok(f"R{rn} MS totals == QP totals for all {len(written_ns)} written questions",
       set(ms_totals) == written_ns and all(ms_totals[wn] == totals[wn] for wn in written_ns),
       f"got={ms_totals} want={sorted(written_ns)}")

    # ---- V5 no raw markup
    # forbids any caret and the _{ / ^{ markup sequences; a bare underscore is
    # legitimate content (photo-credit usernames, e.g. "(Source: © bob_sato_1973/…)")
    markup_hits = []
    for label, doc in (("qp", qdoc), ("ms", mdoc)):
        ft = "\n".join(p.get_text() for p in doc)
        if re.search(r"\^|_\{|\^\{", ft):
            markup_hits.append(label)
    ok(f"R{rn} no raw ^/_{{ markup tokens in QP or MS extracted text", not markup_hits, str(markup_hits))

    # ---- V6 orphans / stranded figures
    g0 = g1 = g2 = g3 = 0
    pages_n = len(qdoc)
    for pno in range(1, pages_n + 1):
        rows = qpages[pno]
        imgs = qimgs[pno]
        vis = sorted([(y, t.strip()) for y, x, t in rows] + [(b[1], "[fig]") for b in imgs])
        if not vis:
            continue
        if re.match(r"\(Total for Question|^TOTAL FOR", vis[0][1]):
            g0 += 1
        if re.fullmatch(r"\(\d+\)", vis[-1][1]):
            g1 += 1
        if rows and re.fullmatch(r"\*?\d{1,2}", rows[-1][2].strip()) and not (
            imgs and not any(y > max(b[3] for b in imgs) for y, _, _ in rows)
        ):
            g2 += 1
        if pno < pages_n:
            nrows = qpages[pno + 1]
            nf = nrows[0][2].strip() if nrows else ""
            fb = max([b[3] for b in imgs], default=0)
            tb = [t for y, x, t in rows if y > fb]
            if imgs and not tb and fb > 640 and nrows and not (
                set(nf) <= {"."} or re.match(r"^\(\d+\)$", nf)
            ):
                g3 += 1
    ok(f"R{rn} flow: no closure/marks/number orphans, no stranded figures",
       g0 + g1 + g2 + g3 == 0, f"closure-top={g0} marks-orphan={g1} number-orphan={g2} fig-strand={g3}")

    # ---- V7 figure containment
    # Questions print sequentially, so question N occupies the page range
    # [first page carrying its text, closure page]. Every figure of N must sit
    # inside that range — a figure before its question's first page or after
    # its closure is separated (the audit's C4 class). Stranding at a page
    # bottom is caught by the flow check above.
    fig_total = fig_drawn = fig_contained = grid_ok = 0
    fig_misses, cont_misses = [], []
    for q in run["questions"]:
        if not q["figures"]:
            continue
        anchor_pages = set()
        for a in q["anchors"]["stem"] + [p["anchor"] for p in q["anchors"]["parts"]]:
            an = norm_text(a)
            anchor_pages |= {pno for pno, txt in qtext_norm.items() if an in txt}
        start_page = min(anchor_pages) if anchor_pages else None
        end_page = closure_page.get(q["n"])
        for fig in q["figures"]:
            if fig["kind"] == "vectorGrid":
                lattice_ok = False
                if start_page is not None and end_page is not None:
                    for pno in range(start_page, end_page + 1):
                        vcount = 0
                        for d in qdraws[pno]:
                            for it in d["items"]:
                                if it[0] == "l" and abs(it[1].x - it[2].x) < 0.3 \
                                   and abs(it[1].y - it[2].y) > 200 and 150 < it[1].x < 445:
                                    vcount += 1
                        if vcount >= 40:
                            lattice_ok = True
                            break
                grid_ok += 1
                if not lattice_ok:
                    fig_misses.append(f"grid lattice missing for {q['id']} (range p{start_page}-{end_page})")
                continue
            fig_total += 1
            w_exp, h_exp = fig["expectedW"], fig["expectedH"]
            hits = []
            for pno, boxes in qimgs.items():
                for b in boxes:
                    if abs((b[2] - b[0]) - w_exp) <= 4 and (h_exp is None or abs((b[3] - b[1]) - h_exp) <= 5):
                        hits.append((pno, b))
                        break
            if not hits:
                fig_misses.append(f"{q['id']} {os.path.basename(fig['path'])} "
                                  f"not drawn at w={round(w_exp or -1, 1)} h={round(h_exp or -1, 1)}")
                continue
            fig_drawn += 1
            # crops of similar size exist across the paper; the invariant is
            # that the figure is drawn at least once INSIDE its question's
            # page range — outside hits belong to other questions' own crops
            inside = [h for h in hits if start_page is not None and end_page is not None
                      and start_page <= h[0] <= end_page]
            if inside:
                fig_contained += 1
            else:
                cont_misses.append(f"{q['id']} {os.path.basename(fig['path'])} on p{sorted(p for p, _ in hits)} "
                                   f"outside its range p{start_page}-{end_page}")
            if fig["path"] in TRIMMED_CREDITS and inside:
                pno, b = inside[0]
                credit = any(s["text"].strip().startswith("(Source:")
                             and s["bbox"][1] >= b[3] - 3
                             for blk in qdoc[pno - 1].get_text("dict")["blocks"]
                             if blk.get("type") == 0
                             for line in blk.get("lines", [])
                             for s in line.get("spans", []))
                if not credit:
                    fig_misses.append(f"{q['id']} credit line missing under {os.path.basename(fig['path'])}")
    figs_expected = fig_total + grid_ok
    figs_verified = fig_drawn + grid_ok
    ok(f"R{rn} figures: {figs_verified}/{figs_expected} drawn at expected size, "
       f"{fig_contained}/{fig_total} inside their question's page range ({grid_ok} grid lattices)",
       not fig_misses and not cont_misses and fig_drawn == fig_total and fig_contained == fig_total,
       "; ".join((fig_misses + cont_misses)[:3]))

    dur = time.time() - t0
    qp_pages, ms_pages = n_post, nm_post
    qdoc.close()
    mdoc.close()
    return {
        "run": rn, "label": run["label"], "seed": run["seed"], "pool": run["pool"]["kind"],
        "questions": n, "marks": exp["marks"],
        "sectionA": exp["sectionA"]["count"], "sectionB": exp["sectionB"]["count"],
        "qpPages": qp_pages,
        "msPages": ms_pages,
        "figureDraws": fig_total, "gridLattices": grid_ok,
        "seconds": round(dur, 1),
        "qpSha256": hashlib.sha256(qp_post).hexdigest(),
        "msSha256": hashlib.sha256(ms_post).hexdigest(),
        "qpPath": os.path.relpath(qp_path, ROOT), "msPath": os.path.relpath(ms_path, ROOT),
    }

# ------------------------------------------------------------------- main
print("=" * 74)
print("PHASE 7 GATE — robustness and readiness proof")
print("=" * 74)

print("\nLayer 1 — Phase 1-6 regression + engine freeze")
ONLY = int(os.environ.get("PHASE7_ONLY_RUN", "0"))  # debug: single run, skips Layer 1
if ONLY:
    print("  (skipped: PHASE7_ONLY_RUN debug mode)")
else:
    r = subprocess.run(["python3", "scripts/phase6_gate.py"], cwd=ROOT, capture_output=True, text=True)
    ok("phase6_gate.py regression (nests phases 1-5)", "GATE: PASS" in r.stdout,
       (r.stdout[-500:] + r.stderr[-300:]) if "GATE: PASS" not in r.stdout else "")
    r = subprocess.run(["python3", "-m", "pipeline.engine.test_golden"], cwd=ROOT, capture_output=True, text=True)
    ok("engine golden regression (96 records digest-locked to the accepted build)",
       r.returncode == 0 and "GOLDEN OK" in r.stdout, (r.stdout[-300:] + r.stderr[-200:]))

print("\nLayer 2 — ten randomized full regenerations (production path)")
data = json.load(open(RUNS_JSON))
print(f"  master seed {data['masterSeed']} · 10 runs: every strategy ×2, every target"
      f" mode ≥2, every spread ≥2, all three ramp shapes, 3 topic-subset pools,"
      f" one real-booklet run (80 marks), two edge runs (written-only / MCQ-only)")
results = []
for run in data["runs"]:
    if ONLY and run["run"] != ONLY:
        continue
    results.append(check_run(run))
    e = results[-1]
    print(f"    -> R{e['run']}: {e['questions']} questions · {e['marks']} marks "
          f"(A:{e['sectionA']} B:{e['sectionB']}) · QP {e['qpPages']} pp · MS {e['msPages']} pp · "
          f"{e['figureDraws']} figure draws + {e['gridLattices']} grid lattices · {e['seconds']}s")

manifest = {
    "masterSeed": data["masterSeed"],
    "generatedBy": "scripts/phase7_driver.ts + scripts/phase7_gate.py",
    "runs": results,
}
with open(f"{RUNS_DIR}/manifest.json", "w") as f:
    json.dump(manifest, f, indent=1)

print("\nLayer 3 — visual spot checks")
r = subprocess.run(["python3", "scripts/phase7_evidence.py"], cwd=ROOT, capture_output=True, text=True)
ev_ok = r.returncode == 0 and os.path.exists(f"{ROOT}/download/Phase7-Evidence.png") \
    and os.path.getsize(f"{ROOT}/download/Phase7-Evidence.png") > 200000
ok("contact sheet of 30 pages across the ten runs (Phase7-Evidence.png)", ev_ok,
   (r.stdout[-400:] + r.stderr[-300:]) if not ev_ok else "")

print()
print("=" * 74)
if errors:
    print(f"PHASE 7 GATE: FAIL ({len(errors)} errors / {checks} checks)")
    for e in errors:
        print("  -", e)
    sys.exit(1)
print(f"PHASE 7 GATE: PASS (0 errors / {checks} checks)")
print("=" * 74)
print("readiness: one engine · production export path · deterministic rebuilds ·")
print("digest-locked bank · ten randomized papers with all invariants green —")
print("expansion to more units and subjects may now be considered with evidence.")
