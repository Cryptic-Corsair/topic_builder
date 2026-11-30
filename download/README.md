# Quanta — Topical Paper Engine (WPH11)

Engine v2.0.0 · 96 questions · 5 sessions · all QA gates green
Renderer v5 · Phase 1 (correctness sprint) gate PASSED — 0 errors / 25 checks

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
  (4 MCQ + 8 written, 68 marks) rendered with the v5 renderer (22 pp incl.
  cover + data sheet); carries one question per Phase 1 defect class
- `Sample-WPH11-Mark-Scheme.pdf` — matching mark scheme, renumbered to the
  paper (10 pp incl. guidance pages)
- `Phase1-Evidence.png` — before/after zoom crops of every fixed defect
- `Phase1-Gate-Report.txt` — full gate output (0 errors / 25 checks)
- `Quanta-Audit-Roadmap-Blueprint.pdf` — the audit, roadmap and blueprint
  this phase executes
