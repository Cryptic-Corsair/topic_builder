# Quanta — Topical Paper Engine (WPH11)

Engine v2.0.0 · 96 questions · 5 sessions · all QA gates green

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

## Template v3 (Edexcel-faithful PDF + site redesign)

- PDF engine rebuilt: question numbers in the left margin, per-part marks
  `(N)` right-aligned on the first line, dotted answer lines with inline
  `F =`-style labels (scaled ≈1 row per mark), `(Total for Question N = M marks)`
  closures, whole-MCQ keep-together pagination, figure height caps, and a
  ruled mark-scheme grid with per-point marks.
- Fonts: Liberation Serif/Sans (Times/Arial metrics) with DejaVu fallback for
  glyphs Liberation lacks; extraction artifacts (`ඥ`, `൫`, `൯`, combining
  arrows) are sanitised.
- The site has a light "print-first" redesign with a true paginated A4
  Preview tab that mirrors the PDF template (canvas-measured pagination).

## Files

- `Sample-WPH11-Topical-Paper.pdf` — 8-question mixed topical set
  (the exact draft that surfaced the v2 template defects)
- `Sample-WPH11-Mark-Scheme.pdf` — matching mark scheme
