# DECISIONS.md — durable invariants and the incident record

This is the agent's long-term memory. Decisions here survive session resets.
When a user-visible problem repeats, that means a rule below was missing or
ignored — fix the rule, not just the symptom.

---

## Incident log

### INC-001 — Page proportions drift from real past papers (recurring)

**Symptom.** "We have different proportions than actual past papers" —
reported at least twice (first fixed around commit `3f3aff1` "100% identity
with the exported PDF", regressed again in late 2025).

**Root cause.** Layout values (page size, margins, column width, type scale)
were adjusted by eyeballing the live preview instead of measuring a real
Edexcel paper, and no recorded, checkable baseline existed — so each
"improvement" could silently move numbers away from ground truth, and nothing
in the repo could detect the drift.

**Standing rules that prevent a repeat.**
1. `AGENTS.md` §0: real papers are the only ground truth; measure before and
   after; record numbers in the JOURNAL entry.
2. Three-way comparison (real paper vs generated PDF vs live preview) is part
   of the definition of done for any layout touch.
3. Any future proportions work must start from the recorded baseline in this
   file (see "Layout baseline" below), and a deviation from it is a bug by
   definition, not a style choice.

---

## Standing decisions

### D1. Ground truth = real Edexcel papers
Official WPH11/WPH12 QP/MS PDFs under `pipeline/sources/` are the reference
for structure, wording, marks, figures, covers, formula pages and layout.
Live preview and exported PDF must both match them; preview↔PDF identity is
necessary but NOT sufficient.

### D2. Data changes, not code changes, for bank growth
New papers/sessions/topics = registry + sources + taxonomy data
(`pipeline/ONBOARDING.md`). Engine, renderer and site stay subject-agnostic.
Never special-case a session in code.

### D3. Gates are law
`npm run verify:all` (doctor → build QA → golden → seed → E2E) is the
release gate. QA `expected` blocks (question counts, marks, MCQ shape) come
from the real papers and are the anti-regression tripwire for content.
Golden updates only with explicit intent after review.

### D4. Question data is never "improved"
User rule, standing since the subtopic-labelling task: extracted questions are
never reworded, reordered or "corrected" during any processing step. Labels
(topic, subtopic, kind, difficulty) may be added around them; the content
itself is immutable. Any pipeline change must prove text-coverage ≥ 99% and
byte-identical figure crops.

### D5. Scale architecture
- One paper's questions ≈ bounded (~1.3MB JSON). Client cost keyed to paper,
  never bank (`/api/questions?paper=`; LRU of 4; `tb-paper` in localStorage).
- Figures: static assets, never traced into the serverless bundle; renderer
  refuses to emit if any planned figure fails to load (planned == drawn).
- Full E2E gate is the release gate; `--only=` scoped runs are for onboarding.

### D6. Push discipline
GitHub PATs are used only for pushing, never stored in the repo; any output
containing one is redacted to `github_pat_…`/`REDACTED` before showing a
user. Push only green, gated commits.

### D7. UX direction (standing, from the UI track)
The product's bigger problem is clarity and liveliness, not capability.
Every UI change must make the interface more self-evident (users never "talk
to a wall"), and micro-interactions must never cost perceivable latency.
Automatepapers is the visual benchmark to study and beat on typographic
fidelity to real papers.

### D8. Mark-scheme/QP format variants are DATA about the wild, not code smell
Pearson's output is not one format. Catalogued in the 2026-12-06 JOURNAL
entry, and all handled generically in the parser (never per-session):
- MS labels: `11(a)` / compact `11a`+`12ai` / spaced `13 (a)` / mis-printed
  `12(b(i)` — all normalise to the canonical `11(a)(i)` at parse time.
- Row totals print as `(N)` in the marks column for 2020-era WPH12 and WPH11
  alike; they sit in a separate x-cluster right of every point mark, and may
  be bottom-aligned (above the next label) or top-aligned (on the row's own
  first line). Point segmentation relies on `•` bullets, not tokens.
- QP combined rows `15\t (a)\t prose` need the number stripped when a part
  label follows.
- `tidy_markers`' unit-exponent regex must stay gated to OCR-recovery paths —
  on real prose it corrupts names (ICESat-2). Question text is immutable (D4).
New sessions from unseen years may reveal more variants: the QA gates are the
detector; fix generically, record here.

---

## Layout baseline (measured, not assumed)

> Rule: every session below must be re-measured from the actual source PDFs
> before being used to judge or fix layout code. Numbers here are the record
> of the measurements taken when each decision was made; if a new measurement
> contradicts a number here, the new measurement wins and this table gets
> updated with the date and script used.

- WPH11 QP page box: A4 (595.28 × 841.89 pt). Body text ~10pt, serif
  (Times-family), left question-number gutter with mark column on the right
  ("(Total for Question X is Y marks)" rule). Measured with
  `scripts/measure_real.py` / `scripts/inspect_real_layout.py` during the
  Phase-3 parity work (`3f3aff1`) and the Dec-2025 fidelity round.
- The live preview reproduces the A4 page as CSS at 96dpi
  (595.28pt → 793.7px wide); pt→px mapping lives in
  `src/lib/paper-layout.ts`; the export path in `src/lib/pdf.ts` must use the
  same constants. **If you edit one, check the other in the same commit.**
- Update log for this section:
  - 2025-12 (Phase 3, `3f3aff1`): initial measurement round, preview==PDF
    parity established.
  - 2026-12-06: re-verified tree green before WPH12 expansion; baseline
    values unchanged (checkpoint `dee492c`).

## D8 — Question text fidelity (2026-12-06, WPH12 review)

**Invariant: the printed paper is the only authority for question text.**
Machine gates prove coverage, not correctness — a mangled formula can
still pass every coverage check (the 2020-jan Q15 "v = gλ" stood green
through the whole expansion). Text review means glyph-level comparison
against the source PDF, and VLM reads of rendered crops for typeset math
(radicals, brackets, stacked fractions) where span text is meaningless.

> Rule: any new session bank goes through `scripts/review_u2/audit_text2.py`
> (token diff) + `audit_figcrops.py` (cut-off labels) + spot VLM reads of
> every MCQ-with-fractions and every formula line BEFORE it is called done.
> The audit scripts are generic — rename the session list to use them on
> any unit.

> Rule: corrections NEVER edit bank.json (it regenerates). They go in
> `pipeline/engine/text_corrections.json` (exact-match, glyph-verified,
> with a _note per question) and are applied by build.py before the QA
> gates, so the gates check the corrected data.

> Rule: `seed` writes the DB, but a RUNNING dev server memo-caches
> /api/questions per process — restart the server after every seed, or the
> site silently serves the previous bank (bit me on 2026-12-06: browser
> showed old data while the DB and PDF renders were already correct).

---

## D9 — Paper-flow policy: a written question opens on a fresh page (2026-12-08)

**User commission.** "Another question should not start in the same page
where a question ends. For instance, question 16 should not start in the same
as the one where question 15 ends."

**Decision.** This is the ONE deliberate divergence from the real-booklet
flow model (F5 "content flows continuously"): in OUR papers, every written
(Section B) question after the first opens on a page the previous question
never touched. Bookkeeping chosen deliberately:

- **MCQs (Section A) keep flowing**, like the real booklet — a page per MCQ
  would be ~10 mostly-empty pages, and MCQs have no writable answer space.
- **The first written question shares the SECTION B header's page** — a
  header-only page would read as a misprint.
- **Section/paper totals ride the last question's page** — they are paper
  furniture, not a question.
- **Flow inside a question is untouched** — F1–F5 still govern a long
  question spanning several pages; the policy lives only at question
  boundaries.

**Mechanism.** The engine's own `{kind:"brk"}` block (the same unconditional
flush that already started Section B on a fresh page) inserted between
consecutive written questions in BOTH engines — `qp-plan.ts planQpSections`
(live canvas) and `pdf.ts buildPaper` (export). A flush of an empty page is a
no-op, so the policy cannot strand blank pages; the identical insertion in
both files keeps the live paper and the export from drifting (rule 0.4).

**Guardrail.** `npm run gate:pagebreak` (scripts/verify_page_breaks.ts, part
of verify:all): plans both engines' sequences on real DB questions, parses
the EXPORTED PDF per page with pdftotext, and fails if any written question's
stem follows a written total on the same page; its negative control strips
the brks and must reproduce the old shared-page behaviour, proving the check
is armed. Detail: pdftotext -layout pads columns per page and splits the QWC
question's bold number onto its own line, while even-page footers sit at the
left edge — the stem matcher therefore bounds leading spaces literally,
accepts lone numbers outside the two-line footer zone, and fails loud (stem
count check) rather than silently.
