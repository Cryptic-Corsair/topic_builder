#!/usr/bin/env python3
"""Phase 1 gate — correctness sprint (C1-C7).

Runs the golden probe and the sample regeneration, then asserts:
  Layer A  markup golden tests — every unit pattern raised/lowered, no leaks
  Layer B  paper invariants — mark sums, QP<->MS numbering 1:1, no orphans,
           scrubbed cross-references, single prompts, dotted label rows

Exit code 0 and "PHASE 1 GATE: PASS (0 errors)" = gate passed.
"""
import subprocess, sys, re, os

ROOT = "/home/z/my-project"
QP = f"{ROOT}/download/Sample-WPH11-Topical-Paper.pdf"
MS = f"{ROOT}/download/Sample-WPH11-Mark-Scheme.pdf"
PROBE_QP = f"{ROOT}/scripts/probe_qp.pdf"
PROBE_MS = f"{ROOT}/scripts/probe_ms.pdf"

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

def run(cmd):
    r = subprocess.run(cmd, cwd=ROOT, shell=True, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout[-2000:], r.stderr[-2000:])
        raise SystemExit(f"subprocess failed: {cmd}")
    return r.stdout

print("=" * 72)
print("PHASE 1 GATE — correctness sprint (C1-C7)")
print("=" * 72)
print("[build] regenerating golden probe + 12-question sample ...")
run("npx tsx scripts/phase1_probe.ts")
run("npx tsx scripts/sample-pdf.ts")

import fitz

def spans(path):
    doc = fitz.open(path)
    out = []
    for pno, page in enumerate(doc, 1):
        d = page.get_text("dict")
        for blk in d["blocks"]:
            if blk.get("type") != 0:
                continue
            for line in blk["lines"]:
                sps = [dict(text=sp["text"], size=round(sp["size"], 2),
                            x=sp["origin"][0], y=sp["origin"][1],
                            font=sp["font"]) for sp in line["spans"]]
                out.append({"page": pno, "spans": sps, "text": "".join(s["text"] for s in sps)})
    return out

def full_text(lines):
    return "\n".join(l["text"] for l in lines)

def small_script_spans(lines):
    """script-size spans that are not dot rows / checkboxes"""
    for l in lines:
        for s in l["spans"]:
            if not s["text"].strip() or set(s["text"].strip()) == {"."}:
                continue
            if 5.4 <= s["size"] <= 7.8:
                yield l, s

def base_of(line, s):
    cands = [b for b in line["spans"] if b["size"] >= 8 and b is not s and b["text"].strip()]
    return min(cands, key=lambda b: abs(b["x"] - s["x"])) if cands else None

def find_line(lines, needle, page_range=None):
    for l in lines:
        if page_range and l["page"] not in page_range:
            continue
        if needle in l["text"]:
            yield l

# ---------------------------------------------------------------- Layer A
print("\nLayer A — markup golden tests")
for name, path in [("probe QP", PROBE_QP), ("probe MS", PROBE_MS), ("sample QP", QP), ("sample MS", MS)]:
    ft = full_text(spans(path))
    ok(f"A1 no raw ^/_ markup in {name}", not re.search(r"[\^_]", ft))

pq = spans(PROBE_QP)
pm = spans(PROBE_MS)

# A2 — no script span sits flat on the baseline anywhere in the probe
flat = []
for l, s in small_script_spans(pq + pm):
    base = base_of(l, s)
    if base and abs(s["y"] - base["y"]) < 1.2:
        flat.append(f"p{l['page']} {s['text']!r}")
ok("A2 every probe script span is raised or lowered (none flat)", not flat, str(flat[:5]))

def assert_script(lines, needle, script_text, direction, where):
    """direction: 'up' (superscript) or 'down' (subscript)"""
    for l in find_line(lines, needle):
        base = [s for s in l["spans"] if s["size"] >= 8]
        scripts = [s for s in l["spans"] if 5.4 <= s["size"] <= 7.8 and s["text"].strip() == script_text]
        if not scripts:
            continue
        s = scripts[0]
        dy = s["y"] - base[0]["y"] if base else 0
        good = dy < -1.2 if direction == "up" else dy > 1.2
        if not good:
            ok(f"A3 {where}: {script_text!r} {direction}", False, f"dy={dy:+.2f}")
        return
    ok(f"A3 {where}: {script_text!r} {direction}", False, "line/span not found")

# golden pairs — every known unit pattern through the probe channels
assert_script(pq, "3500 m", "2", "up", "stem m^{2}")
assert_script(pq, "620 m", "3", "up", "stem m^{3}")
assert_script(pq, "1.03", "-3", "up", "stem kg m^-3 (U+2212)")
assert_script(pq, "acceleration of 9.81 m s", "-2", "up", "stem m s^-2 (en-dash)")
assert_script(pq, "Boltzmann constant is 1.38", "-23", "up", "stem 10^-23")
assert_script(pq, "Boltzmann constant is 1.38", "-1", "up", "stem J K^-1")
assert_script(pq, "Permittivity of free space", "0", "down", "stem epsilon_0 (subscript)")
assert_script(pq, "the speed is", "3", "up", "stem unicode 10^3")
assert_script(pq, "the speed is", "-1", "up", "stem unicode m s^-1")
assert_script(pq, "the area is 12 m", "2", "up", "stem unicode m^2")
assert_script(pq, "Young modulus of copper is 1.1", "11", "up", "part 10^11")
assert_script(pq, "Young modulus of copper is 1.1", "-7", "up", "part 10^-7")
assert_script(pq, "0.048 m s", "-1", "up", "part m s_{-1} promoted negative sub")
assert_script(pq, "1.0 × 10", "3", "up", "MCQ option A 10^3")
assert_script(pq, "9.81 m s", "-2", "up", "MCQ option B m s^-2")
assert_script(pq, "1.38 × 10", "-23", "up", "MCQ option C 10^-23 (unicode)")
assert_script(pq, "3500 m", "2", "up", "MCQ option D m^2")
assert_script(pm, "Use of W = mg", "-1", "up", "MS marking point N kg^-1")
assert_script(pm, "Or 9.8 N kg", "-1", "up", "MS guidance N kg^-1")
assert_script(pm, "0.048 m s", "-1", "up", "MS example m s_-1 promoted")
assert_script(pm, "Use of E = 1.1", "11", "up", "MS marking point 10^11")
ok("A3 golden unit patterns (all channels)", not errors or all(not e.startswith("A3") for e in errors))

# probe numbering: interleaved input [written, mcq] must yield MCQ=1, written=2
ftq = full_text(pq)
ok("A5 probe numbering MCQ=1 / written=2 under interleaved input",
   "(Total for Question 1 = 1 mark)" in ftq and "(Total for Question 2 = 5 marks)" in ftq)
ftm = full_text(pm)
ok("A6 probe MS labels remapped (1, 2(a), 2(b), total 2)",
   bool(re.search(r"Total for question 2", ftm)) and "2(a)" in ftm and "2(b)" in ftm)

# ---------------------------------------------------------------- Layer B
print("\nLayer B — paper invariants (12-question sample)")
sq = spans(QP)
sm = spans(MS)
ftq = full_text(sq)
ftm = full_text(sm)

qp_totals = {int(n): int(m) for n, m in re.findall(r"\(Total for Question (\d+) = (\d+) marks?\)", ftq)}
paper_total = int(re.search(r"TOTAL FOR PAPER = (\d+) MARKS", ftq).group(1))
sec_a = int(re.search(r"TOTAL FOR SECTION A = (\d+) MARKS", ftq).group(1))
sec_b = int(re.search(r"TOTAL FOR SECTION B = (\d+) MARKS", ftq).group(1))
ok("B1 question totals parse (12 questions)", len(qp_totals) == 12, str(sorted(qp_totals)))
ok("B2 marks sum: questions == paper total", sum(qp_totals.values()) == paper_total,
   f"{sum(qp_totals.values())} vs {paper_total}")
ok("B3 Section A = 4 (4 MCQs x 1 mark)", sec_a == 4 and all(qp_totals[i] == 1 for i in [1, 2, 3, 4]))
ok("B4 Section A + Section B == paper", sec_a + sec_b == paper_total)
ok("B5 paper total matches cover", f"The total mark for this paper is {paper_total}." in ftq)

# MS total rows: label line + value span at the mark column on the same baseline
ms_totals = {}
for l in sm:
    m = re.match(r"^Total for question (\d+)$", l["text"].strip())
    if not m:
        continue
    lbl = [s for s in l["spans"] if s["text"].startswith("Total")][0]
    for l2 in sm:
        if l2["page"] != l["page"]:
            continue
        for s2 in l2["spans"]:
            if s2["text"].strip().isdigit() and s2["x"] > 480 and abs(s2["y"] - lbl["y"]) < 2:
                ms_totals[int(m.group(1))] = int(s2["text"].strip())
ok("B6 MS totals present for every written question (5..12)", sorted(ms_totals) == list(range(5, 13)), str(sorted(ms_totals)))
ok("B7 MS totals == QP totals per question", all(ms_totals[n] == qp_totals[n] for n in ms_totals),
   str({n: (ms_totals.get(n), qp_totals.get(n)) for n in qp_totals if ms_totals.get(n) != qp_totals.get(n)}))

# every MS row label maps into paper numbering
labels = set()
for l in sm:
    for s in l["spans"]:
        if s["x"] < 60 and re.match(r"^\d{1,2}(\([a-z]\))?(\([iv]+\))?$", s["text"].strip()):
            labels.add(s["text"].strip())
bad = [x for x in labels if int(re.match(r"^(\d+)", x).group(1)) > 12]
ok("B8 every MS row label maps into paper numbering 1..12", not bad, str(bad))
expected_written = {"11", "12"}  # single-row written questions
ok("B9 written labels renumbered 5(a)..12", {"5(a)", "5(b)", "5(c)(i)", "6(a)", "6(b)", "7(a)", "7(b)", "8(a)", "8(b)", "9(a)", "9(b)(i)", "10(a)", "10(b)"} <= labels and expected_written <= labels, str(sorted(labels)))

# no orphan totals
FURN = {"DO NOT WRITE IN THIS AREA", "Turn over"}
orphans = []
for pno in sorted(set(l["page"] for l in sq)):
    content = []
    for l in sq:
        if l["page"] != pno:
            continue
        for s in l["spans"]:
            if s["text"].strip() and s["text"].strip() not in FURN and 36 < s["y"] < 795 and 35 < s["x"] < 561:
                # Phase 2: answer dot rows ARE page content — a continuation page
                # that opens with rows and ends in its total is not an orphan
                # (the real booklet's Q15 answer page has exactly this shape).
                content.append(s)
    if content:
        first = min(content, key=lambda s: s["y"])
        if first["text"].strip().startswith("(Total for Question"):
            orphans.append(f"p{pno}")
ok("B10 no '(Total for Question ...)' line starts a page", not orphans, str(orphans))

# C3 scrub
ok("B11 no source cross-references survive", "Questions 5 and 6" not in ftq and not re.search(r"Questions? \d+ and \d+ refer", ftq))
ok("B12 neutral shared-stem wording present", "The information below is for use in this question." in ftq)

# C5 single prompt
ok("B13 'Efficiency =' prints exactly once", ftq.count("Efficiency =") == 1, f"count={ftq.count('Efficiency =')}")

# C4 dotted row + trailing unit (spans share a baseline but may split across
# pymupdf line objects — search at page level)
c4 = False
for l in find_line(sq, "Magnitude of resultant force ="):
    lbl = [s for s in l["spans"] if s["text"].startswith("Magnitude")][0]
    same_row = [s for l2 in sq if l2["page"] == l["page"] for s in l2["spans"]
                if abs(s["y"] - lbl["y"]) < 1.5 and s["x"] >= lbl["x"]]
    same_row.sort(key=lambda s: s["x"])
    texts = [s["text"].strip() for s in same_row]
    if any(set(t) == {"."} and len(t) > 20 for t in texts) and "N" in texts:
        c4 = True
ok("B14 'Magnitude of resultant force =' has dotted row + trailing N", c4)

# Section A instruction adapts
ok("B15 Section A instruction adapts to MCQ count", "For questions 1\u20134, in Section A" in ftq)

# sample scripts never flat (question pages only)
formula_start = next(l["page"] for l in sq if "List of data, formulae" in l["text"])
flat = []
for l, s in small_script_spans(sq):
    if l["page"] >= formula_start:
        continue
    base = base_of(l, s)
    if base and abs(s["y"] - base["y"]) < 1.2:
        flat.append(f"p{l['page']} {s['text']!r}")
ok("B16 sample question-page scripts all raised/lowered (none flat)", not flat, str(flat[:5]))

# formula sheet geometry intact
fs = [l for l in sq if l["page"] >= formula_start]
raised = lowered = 0
for l in fs:
    for s in l["spans"]:
        if 5.4 <= s["size"] <= 7.8 and s["text"].strip() and set(s["text"].strip()) != {"."}:
            base = base_of(l, s)
            if base:
                if s["y"] < base["y"] - 1.2:
                    raised += 1
                elif s["y"] > base["y"] + 1.2:
                    lowered += 1
ok("B17 formula sheet scripts raised/lowered", raised > 10 and lowered > 0, f"raised={raised} lowered={lowered}")

print()
print("=" * 72)
if errors:
    print(f"PHASE 1 GATE: FAIL ({len(errors)} error(s) / {checks} checks)")
    for e in errors:
        print("  -", e)
    sys.exit(1)
print(f"PHASE 1 GATE: PASS (0 errors / {checks} checks)")
print("=" * 72)
