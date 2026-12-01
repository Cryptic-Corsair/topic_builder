# Quanta — Topical Paper Engine (WPH11)

Engine v2.0.0 · 96 questions · 5 sessions · all QA gates green
Renderer v5 · Phase 1 (correctness sprint) gate PASSED — 0 errors / 25 checks
Phase 2 (question-block flow engine) gate PASSED — 0 errors / 25 + 11 + 4 checks
Phase 3 (furniture fidelity) gate PASSED — 0 errors / 28 checks
Phase 4 (figures that belong) gate PASSED — 0 errors / 15 checks
Phase 5 (mark scheme replica) gate PASSED — 0 errors / 39 checks
Phase 6 (site: one engine, real preview, builder) gate PASSED — 0 errors / 12 checks + 41 probe checks
Phase 7 (robustness and readiness proof) gate PASSED — 0 errors / 173 checks
Phase 8 (typography and alignment fidelity) gate PASSED — 0 errors / 30 checks

## Phase 8 — typography and alignment fidelity (shipped)

The accepted build still had four classes of print-quality defects, each now
measured against the real booklets (June 2021 QP + 2024/2025 sources + the
January 2020 MS) and fixed in `src/lib/pdf.ts`, locked by
`python3 scripts/phase8_gate.py` (T1–T7, 30 checks):

- **The dotted answer lines stopped two-thirds across the page** — pdf-lib
  1.17.1 silently ignores `drawText`'s `characterSpacing` option, so 243 period
glyphs advanced only their glyph width (1.3pt instead of 2.1pt; rows ended at
  x≈357). `drawDots` now emits a real text object with a `Tc` operator through
  `pushOperators`, wrapped in `q…Q` with an explicit reset (Tc is text state —
  it survives `ET`; unreset it leaked +0.75pt onto every later glyph, which
  surfaced as drifting photo credits). Dot size re-tuned to 5.4pt: ink ratio
  1.00 vs the real booklet under the gate's own 300dpi methodology, and the
  extracted text layer stays contiguous like the original. Every answer row
  now spans 42.5→550 like the real; label-row dots sit ON the label baseline
  (Δ=0.0 on all 36 measured real rows).
- **Question text wrapped 40pt short** — the wrap edge was the marks/totals stop
  (510.2), but the real booklets wrap question text at 550.1 (134 measured
  stem lines). New `TEXT_RIGHT` splits the two roles; the question-number →
  text gap is now the real fixed tab stop (60.9 for 1- and 2-digit numbers
  alike, first glyph and wraps), and all question numbers print bold as in
  the real.
- **MCQ structure** — option text now starts at the real first-glyph x (104.5,
  not 97.5), question line → option A baseline is the real 33 (was 47),
  option D → total line 24 (was 50), and the Section A instruction block wraps
  at the real width. Table/fraction option crops ride the measured rhythm
  (crop top ≈ 19 below the question line, total 20 below the crop).
- **Shared-stem MCQs printed a phantom number** — stems extracted as "Questions
  5 and 6 refer to the information below" carry their question line with the
  SOURCE number ("5 Which of the following…"), which printed as a second
  numbered line. These now print like the real booklet: centred bold header,
  context paragraphs on the full 42.5→556 column, figures, then ONE numbered
  question line carrying the paper's own number.
- **Written part geometry** — part labels at the real 60.2, text tab 79.4
  (subparts 97.8), marks "(n)" +14 below the part text, first answer row
  +28.1 below the marks, exactly as measured on the real papers.

Evidence: `Phase8-Evidence.png` (before / after / real crops of all four defect
  classes), `Phase8-Gate-Report.txt`. All earlier gates re-run green on the new
  build (phases 1–7, including the ten randomized phase-7 regenerations).

## Phase 7 — robustness and readiness proof (shipped)

Ten randomized full regenerations through the production export path, each checked
against the roadmap invariant list plus the site's identity properties, gated by
`python3 scripts/phase7_gate.py` (matrix from `scripts/phase7_driver.ts`, master
seed **20261201** — fully reproducible):

- **The randomized matrix** — every build strategy twice, every target mode and
  spread ≥2, all three ramp shapes, three topic-subset pools, one real-booklet
  run (80 marks / late-surge), and two deliberate edge runs: written-only (no
  Section A) and MCQ-only (no Section B). 9–30 questions, 30–80 marks,
  16–28 QP pages per run; 198 figure draws + 3 vector-grid lattices verified.
- **Per-run invariants V1–V9** — paper shape and honest cover (total + Time box),
  numbering bijection, mark sums against builder metadata, QP→MS mapping with
  per-question totals, no raw `^`/`_{` markup tokens, no closure/marks/number
  orphans and no stranded figures, figure containment inside each question's
  page range (grid question as vector lattice, credits as text), preview GET =
  download POST rasters, and re-export determinism.
- **Layer 1 regression** — phase6_gate.py (nests phases 1–5) plus the engine
  golden regression; the bank freeze is now machine-enforced
  (`python3 -m pipeline.engine.test_golden`, 96 records digest-locked to the
  accepted build, re-locked through the documented `--update` path after three
  verified content repairs).
- **Six real defects surfaced and fixed** — the randomized inputs hit cases all
  curated-sample gates had missed: the MCQ blob splitter cut markup tokens on
  nested-parenthesis notes (raw `^{` leaks: 2024-jun Q6, 2025-jun Q7); mangled
  fraction notes left stray denominators on distractor lines (2024-jun Q5/Q6,
  2024-oct Q6); plain-text notes were silently dropped (2024-jun Q7); an
  unconditional section break stranded "TOTAL FOR PAPER" alone on a page in
  MCQ-only papers; the MS italic marker split markup tokens at whitespace
  inside `_{(2sin θ)}`; and three OCR-corrupted answer notes were repaired
  against the real source mark schemes (2025-jan Q6/Q8/Q10 — e.g. "555 / 2"
  was really 5vt/2), then golden re-locked and the site re-seeded.
- **Visual spot checks** — `Phase7-Evidence.png`: a 30-page contact sheet
  (cover / figure page / MS tables for each run), eyeball-verified.

Readiness: the methodology, mechanisms, workflow and environment are proven —
expansion to more units and subjects may be considered with evidence, starting
with one unit (e.g. WPH12) gated by the same randomized proof. Full narrative
and expansion guidance: `Phase7-Readiness-Report.pdf`. Evidence:
`Phase7-Evidence.png`, `Phase7-Gate-Report.txt`, `phase7-runs/` (20 PDFs +
`manifest.json` with SHA-256 per paper).

## Phase 6 — site: one engine, real preview, builder upgrade (shipped)

The S1-S4 defects of the audit are closed; the site is now a builder around
the one thing that matters — the PDF. Gated by `python3 scripts/phase6_gate.py`
(with `npx tsx scripts/phase6_assemble_probe.ts` as its builder-invariant layer):

- **S1/S2 — one layout engine, WYSIWYG by construction.** The 905-line DOM
  replica (`paper-preview.tsx`) is deleted. The Preview tab fetches the PDF
  that `/api/export` builds for the current draft and rasterizes it with
  pdf.js — the same endpoint, the same `buildPaper` bytes the download button
  produces (gate E5/E6 raster-identical; browser-vs-PDF similarity 97.9% on
  the evidence sheet). Debounced live rebuild on every draft change, lazy
  per-page canvas rendering, QP/MS toggle, Fit/100/150/200% zoom, open-in-tab.
- **S3 — the builder layer the benchmark has.** Four build strategies
  (Quick Random, Chapter-Weighted, Full Coverage, Progressive Difficulty with
  Steady / Late-surge / Quick-climb ramp shapes), targets by **questions,
  marks or minutes** (marks/time accumulation with overshoot sweetening,
  90 min per 80 marks like the real booklet), spread options (balanced
  proportional interleave / hardest first / recent first), live
  `≈ n questions · m marks · t min` estimates, per-slot swap and pin with
  provenance chips (session, Qn, topic, difficulty, marks), "Shuffle & build"
  CTA in the rail. All strategy logic lives in one pure module
  (`src/lib/assemble.ts`, seeded-rng testable — 41 randomized invariant
  checks: containment, no dupes, locked-slot reservations, target hits,
  per-section spread order, ramp ascent, coverage, chapter proportions,
  numbering bijection).
- **Draft order mirrors the printed paper.** Assembled drafts come out
  Section A (MCQ) first, then Section B, and the build view numbers cards
  with the same map `buildPaper` uses — the list you edit is the paper that
  prints.
- **S4 — mobile-first ergonomics.** Card controls visible without hover on
  touch devices with larger targets, wrapped status bar with thumb-reachable
  export buttons, filter drawer, and the preview defaults to 150% zoom on
  phones so body text is readable.

Evidence: `Phase6-Evidence.png` (preview-vs-export identity row + desktop and
mobile walkthrough), `Phase6-Gate-Report.txt`.

## Phase 5 — mark scheme replica (shipped)

The mark scheme export is rebuilt to the measured spec of the real January
2020 WPH11/01 MS (`upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf`, the roadmap's
side-by-side reference; every constant measured from its vectors via
`scripts/phase5_measure*.py`), gated by `python3 scripts/phase5_gate.py`:

- **Two table anatomies, as in the real booklet** — the MCQ table
  (columns 36 / 89.8 / 508.3 / 544.7, 34.9pt grey header) and the written
  table (columns 36 / 91 / 489.4 / 544.7, 43.3pt header) with "Mark" set
  inside the mark column, never on the rule.
- **Marks per the real geometry** — per-point "(n)" regular, right edge
  6.6pt inside the answer-column rule (482.8); part totals bold, centred in
  the mark column (517.7); the MCQ "(1)" rides 11.4pt above the row bottom.
- **Totals rows** print the same 0.902 grey as the header (21.7pt, bold
  label + bold centred value) — previously a paler 0.937 band.
- **One blank line between marking points** (26.1pt bullet pitch — the real
  booklet's air), bullets at 114.6, text at 132.6, "Or" alternatives bold.
- **"Example of calculation"** prints once as a 12pt underlined header at
  98.3 with the body at 96.6 — the old template duplicated the words
  "Example calculation" from the bank text; that duplication is gone.
- **Header rows never repeat on continuation pages** (the real doesn't) and
  are never stranded without their first row; one header per table.
- **QWC blocks to spec** — the 7-row indicative-content grid
  (6→4,2,6 … 0→0,0,0 at 18.4pt pitch, 10pt two-line headers, cols 1+4 bold)
  and the structure-award table with its header text in the right cell;
  the old 4-row compressed grid was wrong versus both the 2020 reference
  and the 2024/2025 sources.
- **Math-variable italics** — variables and equation runs set in Times
  italic, units and prose roman (token classifier validated at 96-97%
  agreement against the real italic spans of five official mark schemes).
- **Stacked fractions flattened by extraction** (`^{w/2}`, `^{force}/_{area}`)
  now print inline as `w/2`, `force/area` at body size, per the engine's own
  num / den convention — no more raised "w²"-style artefacts.
- **MS figures** sit inside the answer column at its text x at natural
  size (cap 240pt height), no longer force-centred and shrunk to 150pt.

Known limitation (bank content, not layout): worked examples whose math was
flattened lossily by extraction print their linearised fallback text; the
six worst ones already ship as pixel-perfect crops. Example-text recovery
quality is engine territory, logged for a future phase.

Evidence: `Phase5-Evidence.png` (six side-by-side crops vs the real January
2020 MS: MCQ row, written row, example block, totals row, QWC grids, italic
variables), `Phase5-Gate-Report.txt`.

## Phase 4 — figures that belong (shipped)

Every figure-bearing question of the bank (78 questions, including every
figure-option MCQ) rebuilt into one sample (`Phase4-Figure-Sample.pdf`)
and checked by the gate (`python3 scripts/phase4_gate.py`):

- **Source-faithful placement** — each crop is drawn at the x its ink
  occupies in the real source page (the 83 real figure rects sit at their
  authored positions; measured, not idealised) at its source size.
- **The Q11 scaled-drawing grid is now a vector lattice** (cells 5.67pt,
  border 1.5pt, every 5th line 1.0pt, grey 0.74 — all measured from the
  source vectors), replacing the moire-prone raster crop.
- **Ink-agreement dedup** — crops cut twice (a figure plus a standalone
  copy of a label inside it) are detected by pixel comparison and the
  floating duplicate is dropped; the Q11 "Not to scale" box now prints once.
- **Photo credits as text** — the "(Source: © …)" lines print 10pt serif
  right-aligned at 490.4 with the measured 16.2pt drop, and the three crops
  that carried a clipped credit in their pixels are trimmed above it.
- **Multi-figure anchoring fixed** — two figures anchored to the same stem
  line both render (2024-jan Q18, 2025-jan Q18 lost their second figure).
- **Long parts flow** — a run too tall for a page plus its marks/rows now
  flows block-by-block like the real booklet (figures keep their glue,
  the marks line keeps its two-row rule), so full-size 400pt figures never
  orphan a marks line.

Evidence: `Phase4-Evidence.png` (grid raster vs vector vs real; floating
box before/after; credit line; placement), `Phase4-Gate-Report.txt`.

## Phase 3 — furniture fidelity (shipped)

Every cover / barcode / strip / binding-bar element rebuilt from vectors
measured on the real June 2021 WPH11/01 booklet, with the gate machine
(`python3 scripts/phase3_gate.py`):

- **F1 cover** — square outer details box, rounded title block
  (111.8,142 → 520.2,296.6), white "Paper reference" box beside the dark
  code box (rounded top-right corner), the two triangle ticks inside the
  17.1pt squares, three-line bold wordmark, Myriad→Carlito instruction text
  with real **bold** / *italic* runs and 9pt circle bullets at the measured
  rhythm (15pt lines, 30pt between blocks), publication-code box
  (Q66393A + question copyright + press marks) and a single brand mark.
- **F2 barcode** — the pseudo-bars are gone: every page now carries a
  genuine Code 39 (ISO/IEC 16388) drawn bar-for-bar — narrow 1.0pt,
  wide 3.1pt, bars 20.4pt at y 806.5, human-readable digits spread at
  pitch width/(n+2) beneath — encoding `Q66393A0{page}28` exactly like the
  real `P66393A0228`; the cover prints the same code 41.3pt tall.
- **F3 strips, bars, marks, dots** — the strip label now sits on a diamond-
  lattice crosshatch band (45° hairlines, 3.84pt pitch, 0.25pt, cap-height
  8.4pt label); binding bars: corner bars y 29.4/809 on the spine edge of
  every page **plus one scanner bar per MCQ option row** at the measured
  offset (bar top = checkbox top + 2.4), including bars riding the option
  rows inside figure-option crops (checkbox ink located with sharp);
  corner crop marks rebuilt as doubled 0.5pt hairlines straddling the page
  edge; furniture text set in Carlito (Myriad stand-in); answer dots
  re-weighted to the real booklet's print ink (ratio gate 0.75–1.30).

Evidence: `Phase3-Evidence.png` (eight side-by-side rows vs the real
booklet), `Phase3-Gate-Report.txt`.

## Phase 1 — correctness sprint (shipped)

All seven content-correctness defects from the audit are fixed, with the gate
machine to keep them fixed (`python3 scripts/phase1_gate.py`):

- **C1/C7** — one canonical script pipeline (constants `SCRIPT_SCALE/SUP_RISE/
  SUB_DROP`, measured from the real booklet) shared by stems, MCQ options,
  part labels, mark scheme, MS front matter, cover and formula sheet. The old
  inverted dy sign (superscripts printed *below* the baseline) is gone; minus
  glyphs inside `^{…}`/`_{…}` normalise to ASCII; negative-digit subscripts
  (`m s_{-1}`) are promoted to the exponents they really are; `remapScripts`
  now runs before NFKC so raw unicode superscripts (`10³`, `m²`) survive.
- **C2** — paper numbering (Section A MCQs first, then Section B) is computed
  once in `buildPaper` and the MS table labels/totals are regenerated from
  that map, whatever order questions arrive in (site export included).
- **C3** — shared-stem cross-references ("Questions 5 and 6 refer…") are
  scrubbed to topic-neutral wording.
- **C4 (stopgap)** — label rows accept long labels and trailing units:
  "Magnitude of resultant force = …… N".
- **C5** — answer prompts print once (label lines stripped before part text).
- **C6 (stopgap)** — a totals line never starts a page; it carries its
  question's trailing block-run over the break.

Golden probe: `npx tsx scripts/phase1_probe.ts` feeds every unit pattern
through every text channel; `scripts/phase1_gate.py` asserts raised/lowered
geometry, zero markup leaks, mark sums, QP↔MS 1:1 numbering, no orphans.
Evidence: `Phase1-Evidence.png` (before/after crops), `Phase1-Gate-Report.txt`.

## What this is

Quanta ingests official Pearson Edexcel IAL Physics Unit 1 (WPH11) question
papers and mark schemes, verifies them question-by-question, and re-assembles
topical practice papers with matching mark schemes.

## Engine v2 verification status (2024 Jan/Jun/Oct, 2025 Jan/Jun)

| Gate | Result |
| --- | --- |
| Question count / numbering / 80-mark totals | 5/5 sessions PASS |
| MCQ section (10 × 1 mark, 4 options each) | 50/50 PASS |
| Written part marks reconcile with totals | 46/46 PASS |
| QP ↔ MS part-label linkage | 0 gaps (all leaf parts matched) |
| MS row marks captured | 162/162 rows (v1: 0/157) |
| MS question totals captured | 96/96 (v1: 36/100) |
| MCQ correct answers from MS | 50/50 |
| Text coverage of source QP | ≥ 99% per session |
| Figure crops: existence, order, containment | PASS with ink-aware validator |
| Artifact scan (watermarks, headers, PUA) | 0 leaks (v1: 2024-oct fully contaminated) |
| Topic tags | 96/96 human-verified; machine proposal kept for drift detection |
| Golden regression | 96 records digest-locked; rebuilds are byte-identical |

## Notable engine mechanics

- Superscripts/subscripts are recovered from span **baseline geometry**, not
  font flags (Pearson's embeds report wrong flags).
- CambriaMath spans in 2025 mark schemes have a corrupted text layer
  (zero-width duplicate glyphs, wrong letter mappings). The engine detects
  the corruption, OCRs the span region and sequence-aligns the result.
- Mark schemes come in three layouts (portrait borderless, portrait bordered,
  landscape 3-column with guidance) — including mixed orientation inside one
  file. Marks-column tokens are vertically centred in bordered styles and are
  excluded from row grouping to stop them bridging answer lines.
- Marking points are chunked on the rows that carry their `(1)` token;
  wrapped points and alternative routes both parse correctly.
- Stacked fractions (with and without fraction bars) are linearised as
  `num / den`; worked examples whose math cannot be recovered losslessly are
  emitted as pixel-perfect crops with searchable fallback text.
- Every record carries provenance: source files, SHA-256, QP/MS page spans.

## Commands

```
python3 -m pipeline.engine.build            # rebuild bank + QA + manifest
python3 -m pipeline.engine.test_golden      # regression check (—-update to relock)
npx tsx scripts/seed.ts                     # load verified bank into the app
npx tsx scripts/sample-pdf.ts               # regenerate sample PDFs
```

## Template v4 (Pearson replica — questions, figures, mark scheme)

- **Striking resemblance to a real WPH11 booklet.** Every measurement was
  taken from a real June 2021 paper with pymupdf: the framed content area
  (35.0 / 36.4 / 560.3 / 794.1 pt, 6 pt corner radius), `DO NOT WRITE IN
  THIS AREA` edge strips, parity-mirrored binding bars and crop marks,
  outside-corner page numbers, barcode footers with spaced code digits,
  `Turn over \u25b6` on odd pages, and the printed **List of data, formulae
  and relationships** (with true stacked fractions) closing the paper.
- **Cover replicated**: candidate surname / Other names input boxes, Centre
  and Candidate number grids, `Time` computed from total marks (90 min per
  80 marks, rounded to 5 min), dark `Paper reference WPH11/01` block,
  Physics title block with an honest "Topical practice paper · compiled
  from past Pearson Edexcel questions" line, and the exact Instructions /
  Information / Advice copy with bold emphasis.
- **Question pages**: Times-metric body at 12 pt / 14 leading (numbers at
  x 42.5, text at +6, wraps +6.4), Section A instruction block with drawn
  \u2612 cross boxes, 8.8 pt light-filled MCQ boxes, 24 pt option pitch,
  bold `(N)` marks lines, dotted answer rows at 22 pt with trailing
  `F =`-style label rows (right-aligned block ending at x 510.2), and
  `(Total for Question N = M marks)` with the full-width hairline rule
  under MCQ totals only. `*N` QWC numbering preserved.
- **Figures belong on the page now**: every crop is drawn at its NATURAL
  size (source PDF rect, or px / 2.6 zoom), left-aligned on the text grid,
  with no frames or boxes - figure text matches body text exactly.
- **Mark scheme mirrors the official tables**: Pearson-style cover,
  about page, General Marking Guidance + Mark scheme notes, then bordered
  `Question Number | Answer | Mark` tables with repeated header rows on
  page breaks, bullet marking points with per-point `(1)`, bold row
  totals, `Example of calculation` blocks, natural-size MS figures and
  MCQ rows split into "correct answer" + distractor rationale lines.
- Fonts: Liberation Serif/Sans (Times/Arial metrics) + DejaVu fallback.
- The site Preview tab mirrors the same v4 template in the DOM (cover,
  frame, strips, bars, barcode footers, answer-line styling), so what you
  see on screen is what the export prints.

## Files

- `Sample-WPH11-Topical-Paper.pdf` — 12-question mixed topical set
  (4 MCQ + 8 written, 68 marks) rendered with the v5 renderer (20 pp incl.
  cover + data sheet); carries one question per Phase 1 defect class
- `Sample-WPH11-Mark-Scheme.pdf` — matching mark scheme, renumbered to the
  paper (12 pp incl. guidance pages, rebuilt to the January 2020 MS spec)
- `Phase1-Evidence.png` — before/after zoom crops of every fixed defect
- `Phase1-Gate-Report.txt` — full gate output (0 errors / 25 checks)
- `Quanta-Audit-Roadmap-Blueprint.pdf` — the audit, roadmap and blueprint
  this phase executes
- `Phase8-Evidence.png` — before/after/real crops of the four typography
  defect classes (dots, text column, shared stems, part geometry)
- `Phase8-Gate-Report.txt` — Phase 8 gate output (0 errors / 30 checks)
- `Phase7-Readiness-Report.pdf` — Phase 7 readiness report for expansion
- `Phase7-Gate-Report.txt` — Phase 7 gate output (0 errors / 173 checks)
- `Phase7-Evidence.png` — 30-page visual contact sheet of the ten runs
- `phase7-runs/` — the ten regenerated paper pairs + manifest.json
