# Quanta onboarding runbook — scaling to 2015-2025, physics/chemistry/maths, IAL + IGCSE

This is the operating procedure for growing the bank. The architecture rule:

> **Adding any paper or session is a DATA change (registry + sources + taxonomy),
> never a code change. Every step is gated — a mistake fails a command with an
> actionable message instead of reaching a user.**

The single command that must be green before anything ships or deploys:

```bash
npm run verify:all
# = doctor → bank build (QA gates) → golden regression → seed → E2E gate
```

---

## 1. Add a new session of an EXISTING paper (e.g. WPH11 January 2016)

1. **Sources** — put the official PDFs at:
   ```
   pipeline/sources/IAL/physics/U1/2016-jan/qp.pdf
   pipeline/sources/IAL/physics/U1/2016-jan/ms.pdf
   ```
   Convention: `pipeline/sources/<qual>/<subject>/<unit>/<yyyy>-<mon>/`. Two
   sessions must **never share a source file** (the doctor enforces it).

2. **Registry** — add to `src/lib/paper-registry.json`:
   ```json
   "wph11-2016-jan": {
     "paper": "WPH11/01", "year": 2016, "series": "January",
     "label": "January 2016",
     "srcQp": "IAL/physics/U1/2016-jan/qp.pdf",
     "srcMs": "IAL/physics/U1/2016-jan/ms.pdf"
   }
   ```
   Session key = `<fileLabel-lower>-<yyyy>-<mon>` (the doctor enforces this too —
   it keys the figures dir, DB rows and manifests, so it must be unambiguous).

3. **Verify topics** — after the first build, review `qa.json` warnings:
   machine-proposed topics (`topicMachine`) drift against the verified ones.
   Record human-verified topics/difficulty in
   `pipeline/engine/topics_verified.json` under the session key:
   ```json
   "wph11-2016-jan": { "Q3": { "topic": "Kinematics", "difficulty": "medium" } }
   ```
   Unverified questions still build (topic = machine proposal, flagged as such).

4. **Run the chain** (see §4). Golden requires explicit intent:
   ```bash
   python3 -m pipeline.engine.test_golden --update   # only after review
   ```

## 2. Add a new PAPER of an existing subject (e.g. IAL Physics U2 → WPH12/01)

1. **Registry paper entry** — everything the gates need is declared here:
   ```json
   "WPH12/01": {
     "key": "ial-physics-u2",
     "qual": "IAL", "subject": "physics", "subjectDisplay": "Physics",
     "unit": 2, "unitLabel": "Unit 2 · Waves and DC Electricity",
     "fileLabel": "WPH12", "minutesPerMark": 1.125,
     "formulaSheet": "physics-unit2", "msQualLine": "Pearson Edexcel International Advanced Subsidiary Level in Physics (WPH12)",
     "expected": { "questions": [15, 25], "totalMarks": 80, "mcqCount": 10, "mcqMarks": 1 }
   }
   ```
   - `expected` values come from the real paper's structure — they drive the
     QA gates (question count, numbering, total marks, MCQ shape). A mismatch
     fails the build instead of shipping a wrong paper. `mcqCount: 0` is valid
     for written-only papers.
   - `formulaSheet`: a `FORMULA_SHEETS` key from `src/lib/pdf.ts`, or `null`
     if the paper has no data booklet (the doctor + renderer enforce this —
     a paper promising a formula list must actually print one).
2. Add sessions per §1. The UI picks the paper up automatically: a paper
   selector appears, and the export names itself from `fileLabel`.

## 3. Add a new SUBJECT (chemistry / maths) or qualification (IGCSE)

1. **Qual** (only the first time): register it once:
   `"quals": { "IGCSE": { "long": "International GCSE" } }`
2. **Taxonomy** — one file per subject:
   `pipeline/engine/taxonomies/chemistry.json` with `topics` (ordered! the
   order is the spec display order) + `specAreas` + keyword lists + `fallback`.
   The engine refuses an unknown subject rather than guessing (doctor + build).
3. **Topic display order** (optional, UI polish): add the subject's curated
   order list to `TOPIC_ORDER` in `src/lib/paper-meta.ts` (data-only; without
   it the filter rail sorts topics alphabetically — the doctor warns).
4. **Formula sheet** (only if the paper carries one): add the sheet's rows to
   `FORMULA_SHEETS` in `src/lib/pdf.ts` under a new key.
5. Add the paper(s) per §2 and sessions per §1.

Nothing else changes: parser, gates, renderer, site, and exports are
subject-agnostic and resolve everything through the registry.

## 4. The verification chain (what protects what)

| Command | Gate | Protects against |
| --- | --- | --- |
| `npm run bank:doctor` | registry doctor | malformed entries, missing sources, duplicate sources, unknown formula sheet, missing taxonomy — before anything builds |
| `npm run bank:build` | build QA (per session, registry-driven) | wrong question count / marks / MCQ shape; **lost raster (photo) crops; lost vector (line diagram) clusters; "as shown" text with no figure; figure sha drift; blank crops; clipped drawings; missing paragraph breaks; MS linkage gaps; text-coverage < 99%** |
| `npm run bank:golden` | golden regression | engine changes silently altering published content |
| `npm run db:seed` | seed integrity | QA-failed sessions seeding; figure assets mutated between pipeline and site |
| `npm run gate:e2e` | E2E: bank/asset/DB integrity, full renders in both modes, pixel proof of every figure rect, **negative controls**: a missing asset and a planned-never-drawn figure must each make the renderer throw | the missing-diagram defect class at every layer — nothing ships unless every promised diagram is provably ON the page |

Hard rules that make the "missing diagram" class impossible:
- every figure crop carries the sha256 of its bytes from extraction to render;
- the renderer refuses to emit if a payload figure never reaches the page
  (planned == drawn, asserted on every export);
- the E2E gate rasterises every drawn figure rect and checks for real ink;
- the gate's negative controls prove those guardrails are actually armed.

## 5. Checklist for the 2015-2025 scale-up

Per paper (subject × qual × unit): registry entry with `expected` + taxonomy
(if new subject) + formula sheet (if any) + `msQualLine`.
Per session (paper × year × series): source QP + MS under `sources/`, registry
entry, topic verification pass, `verify:all` green, golden `--update` with intent.

If any step fails: the error message names the exact registry field, file
path, question or asset. Fix the data, re-run — never work around a gate.
