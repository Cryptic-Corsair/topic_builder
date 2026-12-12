# DECISIONS.md — durable invariants and the incident record

This is the agent's long-term memory. Decisions here survive session resets.
When a user-visible problem repeats, that means a rule below was missing or
ignored — fix the rule, not just the symptom.

---

## D7 — Legacy-spec papers are first-class, distinguished by `spec` (2026-12-08)

The 2018-spec IAL papers (WPH11/12) start Jan/Jun 2019. Years before that,
a unit's questions come from the LEGACY spec (Unit 1 = WPH01 'Physics on
the Go', 2013 spec, final sittings 2019). Both are the same user-facing
unit, so the registry carries an optional `spec` marker on the paper entry
(`"2013"` for WPH01) and the doctor's uniqueness gate is
**subject+unit+spec**: unmarked papers still collide, so an accidental
double registration of the same unit still fails, while deliberate
legacy/current pairs coexist. Legacy data rules that follow from this:
- the legacy paper gets its OWN `formulaSheet` key (the 2013 data sheet
  differs: fewer constants, a Pressure row, no momentum/power/efficiency
  block — transcribed from the real booklet, never approximated from the
  2018 sheet);
- session keys keep the paper's fileLabel (`wph01-2018-jan`), so figures
  dirs, DB rows and manifests never mix specs;
- QA `expected` blocks are declared from the real legacy paper's structure
  (WPH01 2018: 17/19/18 questions, 80 marks, 10 MCQ × 1 — same SHAPE as
  WPH11, independently verified per session).

## D8 — MCQ answer letters are audited against the MS text, not just gate-internal (2026-12-08)

The `Q*_ms_answer` gate only checks that a letter was parsed — it cannot see
a WRONG letter. Two silent-wrong classes shipped green before this rule:
the 2014-2019 legacy MS layout (answer line first in a ruled band, number
cell vertically centred — the parser attached answers to the previous
question: 7 of 10 wrong in wph01-2018-jun) and negative-stem phrasing
('The only incorrect answer is X' means X IS the answer). Standing rule:
whenever a new MS layout era is onboarded, run the MCQ audit (extract each
'N … The only … answer is X' from the MS text and compare with the parsed
bank letters) — it is the only check that compares parser output with the
printed scheme directly. The band re-anchoring fix lives in
`ms.parse_ms` (`_band_rules` + mid-band label demotion).

---

## Incident log

### INC-002 — Sandbox recycle wipes untracked `pipeline/sources/` (2026-12-08)

**Symptom.** `verify:all` doctor gate failed on every session: "srcQp file
missing". All 70 source PDFs (35 sessions × QP/MS) were gone — they are
untracked (only `pipeline/bank/` is committed), and the sandbox was recycled
between sessions.

**Resolution (recorded as the recovery path).** Sources were re-staged from
Pearson's CDN in one session:
1. The proven per-era scripts still worked for exact-URL sessions
   (`fetch_wph12_2324.py` 12/12, `fetch_wph12_1925.py` 10/10) and partially
   for probe-date sessions.
2. Cross-checking the staging dir against `pipeline/bank/manifest.json`
   source sha256s promotes files that are PROVABLY byte-identical to what the
   bank was built from (48 matched).
3. `scripts/fetch_wph11_2425.py` (new) discovers WPH11 2024-2025 URLs via
   Pearson's own Algolia past-paper index (public keys in the page source);
   all 10 files landed byte-identical (verified against the manifest).
4. COVID-era files have unpredictable dates/naming (`_msc_` vs `_rms_`,
   April exam dates, MS published days after the exam). Two sweeps
   (`fetch_sources_recover.py`, `fetch_sources_sweep.py`) recovered 5 more by
   sha match (`WPH11_01_msc_20210113/20210304`, `WPH11_01_que_20220111`,
   `WPH11_01_que_20210429`, `WPH11_01_rms_20210604`).
5. Three WPH12 2021 files are no longer served under their original bytes
   (Pearson re-uploaded them): `wph12-2021-jan/ms`, `wph12-2021-jun/qp`,
   `wph12-2021-jun/ms`. They were staged as content-verified candidates and
   arbitrated by the golden gate: jun QP parses to IDENTICAL text (only
   figure-crop bytes + provenance hashes differ — same document, re-encoded);
   jan MS changes ONE QWC levels-grid marking-point string (Pearson's current
   official file, cleaner text layer). Reviewed per D3, golden updated with
   explicit intent (3 hashes), journal documents the review.

**Addendum (2026-12-08, later same day).** Pearson's CDN serves MULTIPLE
REVISIONS under the same exam-materials name family: `wph11-2021-jun/ms`
re-staged as `WPH11_01_msc_20210517.pdf` (sha eb4a49e6) although the accepted
bank was built from `WPH11_01_rms_20210604.pdf` (5e55e703) — same paper,
different vector geometry, parses with different fraction crops (golden
caught 3 drifted questions: Q15/Q17/Q18). Original bytes restored from the
rms_20210604 URL; `fetch_sources_all.py` now runs an EXACT-sha pass over
every candidate BEFORE the content-OK fallback, so first-hit acceptance can
never silently swap a revision.

**Standing rules.**
1. After any sandbox recycle, run the recovery sequence above BEFORE trusting
   the gate chain; `doctor` failing on missing sources is environmental, not
   a bank defect (golden proves bank content either way).
2. Never eyeball-match a replacement source: sha256-equality with the
   manifest is the only automatic acceptance; anything else goes through
   build + golden arbitration with a journal entry.
3. PNG rewrites from a rebuild are mode-only phantoms 99% of the time
   (content-identical, index mode 100755 vs new 644): classify with
   `git show HEAD:<file>` byte-compare before committing, and `git restore`
   the identical ones so the commit carries only real changes.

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

---

## D10 — Part keep-together: a part may start on a page only if it fits entirely (2026-12-08)

**User commission.** "Even parts of a question (like part a, b, c etc)
should not start in a page if the entirety of it can not fit." The
companion of D9, one level down: D9 owns question boundaries, D10 owns
part boundaries inside a question.

**Reference study.** The real booklets do NOT do this — measured on the
Jan-2023 WPH11/01 source: Q13 p12 starts (a)(ii) at the very bottom with two
rows and continues on p13, and Q15 runs answer rows across whole continuation
pages (plus literal "BLANK PAGE" working sheets). That is exactly what F1–F5
model, so P10 is the SECOND deliberate divergence from the real-booklet flow
(F5), taken knowingly: OUR papers optimise for the student never writing
across a page turn mid-part.

**Decision.** A part unit — the (sub)part's label, text and figures, its
"(N)" marks line, its answer space (dotted rows or answer-space figures), all
its subparts, and the question's closure line when it is the final part —
may begin on the current page only if the whole unit fits in the space
remaining; otherwise it opens on a fresh page. Scope bookkeeping:

- **Units taller than a full page also open on a fresh page and then flow**
  under F1–F5 (the only possible behaviour — they fit nowhere), with every
  subpart re-applying the same test at its own opening. Bank-wide that is
  8% of part units; the other 92% land whole.
- **Subparts are units too** — "(b)(ii)" gets the same guarantee at its own
  boundary; the parent "(b)" carries its whole subtree, so a parent that fits
  can never straddle at all (and a spanning parent never leaves its intro
  text dangling alone at a page bottom — the parent's own need includes its
  children).
- **MCQs (Section A) stay flowing** (D9's bookkeeping) — MCQ runs are already
  atomic per question and have no answer rows to split.
- **Merged/unlabeled single-part questions stay as-is** — D9 already opens
  them fresh and their stem run is atomic, so their answer can only split
  when the whole question is taller than a page (unavoidable).

**Mechanism.** `src/lib/part-units.ts partUnitNeed(blocks, i)` — one helper
used by BOTH paginators (`paginate.ts` live, `pdf.ts` export; identical
insertion, rule 0.4) — computes the minimum page space the flow rules
themselves require to place the part unit opening at block i with NO internal
flush and NO internal split: the maximum of the paginators' own internal
placement checkpoints over the unit's subtree (every inner run opener's
"run height + needAfter", every inner answer's "height + closure reserve").
Because the need is computed from the same trigger conditions the paginators
use, `y >= need` provably cannot flush or split inside the unit (every inner
checkpoint is satisfied by construction), and `y < need` flushes it to a
fresh page. Run ids (`qN-pK`, `qN-pK-sJ`) identify part units and their
subtrees; the run-less answer blocks belong to the part whose run precedes
them; qtotal/secTotal/secHead/brk close every unit.

**Cost.** Bank-wide probe (all 35 sessions, 920 part units): +7.9% content
pages (834 → 900 with D9 already in) — the price of the guarantee, ~2 pages
per session.

**Guardrail.** `npm run gate:pagebreak` (scripts/verify_page_breaks.ts,
verify:all) now also proves P10: (P1b) the live plan must show every
fitting part unit wholly on one page; (P1b-negative) the same plan with the
part runs renamed — P10 disabled, run atomicity preserved — must reproduce
shared-page parts (152 fired bank-wide in the probe; the gate requires the
aggregate to fire); (P2b) the export engine's OWN paginated pages (exposed
via `BuildOptions.exposePlan`, captured before drawing) re-checked
structurally, plus a synthetic split of a real fitting unit that must fire
the checker (arming proof on real engine blocks).

## D11 — Part keep-together granularity: the subpart, with the parent's intro glued to its first subpart (2026-12-09)

**Commission.** The teacher refined D10 against a real booklet (supplied as
evidence: WPH11 Jan 2020 P60480A Q18 — page 20 closes with (a) AND (b)(i);
page 21 opens with (b)(ii); plus topical paper P66393A reprinting the same
question as Q1): "Parts of the same question can start on same page if
there's sufficient space. So part b(i) can start in same page as part a but
other shift to next page due to lack of space."

**Defect in D10.** D10's unit was the parent part carrying its WHOLE subtree:
when (b)'s subtree did not fit after (a), the ENTIRE (b) — intro included —
flushed to the next page, leaving (a) alone above wasted space. The real
booklet instead fills the page: (a) + (b)'s intro + (b)(i) close the page,
(b)(ii) opens the next.

**The rule (D10 amended).** The unit of the guarantee is a (sub)part's OWN
blocks — run (label, text, figures, "(N)" line), answer space, closure when
final — PLUS, when the part has subparts, its FIRST subpart's whole unit:
the parent's intro must never dangle alone at a page bottom. The LATER
subparts are their own units and may lawfully open the next page. Everything
else in D10 stands (MCQ flow, merged questions, oversize units open fresh
and flow).

**Mechanism.** `part-units.ts partUnitNeed` — the extent walk now stops after
the part's own run and answers plus the first child's unit (recursive), and
the need's checkpoints are the same three shapes the paginators test
(run opener, answer whole-placement, first-child opener). `partUnitEnd`
(new export) walks the identical extent for the gate and probes, so the
checker can never diverge from the guarded units. One helper still serves
both engines (live paginate.ts + export pdf.ts — insertion points unchanged).

**Evidence.** The user's own example, wph11-2020-jan Q18, verified twice:
live-plan pagination puts (a)+intro+(b)(i) on one page and (b)(ii)+(iii)
(+closure) on the next; the same split shows in the exported PDF (pdftotext
page map). Bank-wide probe (scripts/probe_subpart_flow.ts): 0 glued-head
strays among fitting units, 104 parents now flow across pages at subpart
boundaries (0 under D10). gate:pagebreak PASSED — 21 checks green incl.
negative controls (renamed-runs pagination still reproduces shared-page
parts). Page cost: D10's +7.9% reverts toward the pre-P10 baseline — the
finer unit wastes far less page space, closer to the real booklets.

---

## D12 — the continuous-flow default, and its reversal the next day (2026-12-09 → 2026-12-10, incident record)

**What happened.** A source audit (`scripts/audit_question_pages.py`, every
session's question-internal layout) showed the printed booklets typeset part
runs continuously across pages — answer rows split under F2, the first leaf
part riding the stem's page — far more often than D10/D11's keep-together
admits. D12 therefore flipped `DEFAULT_PART_FLOW` to "continuous" (commit
`356aa1d`, plus a first-leaf-rider exception in both paginators). The
teacher then exported a 12-question topical paper (WPH11/01, 2026-12-10) and
rejected the result outright: eight places where parts were spread over two
pages — answer-row spill left near-blank pages (a lone "Acceleration =" row
+ the question total on an otherwise empty page: pp. 5, 9, 17, 24, 26) and
parent intro lines stranded from their figure/table at a page bottom
("The graph shows…" at the foot of p7, "The table shows…" at the foot of
p22; also Q8(a) split by the first-leaf-rider exception, pp. 18/19).

**The rule.** The teacher's product requirement — parts of a question are
never spread over two pages — outranks a source-audit generalization about
what the printed booklets tolerate. The default is back to the D11
keep-together (`DEFAULT_PART_FLOW = "keep"`), the first-leaf-rider exception
is deleted from both paginators, and the page-break gate now asserts unit
atomicity (run + answers + glued first subpart whole on one page) with the
D12-era rider regression inverted. "continuous" survives as a switch, not a
default. If it is ever re-proposed, it needs the teacher's explicit sign-off
on a full sample paper first — a real booklet "getting away with" a split
does not mean the product wants splits.

---

## D13 — elastic answer spaces: trim rows to keep the part whole, stretch the page foot to fill (2026-12-10)

**Commission.** Same review: "we are also wasting some space at the bottom
unlike edexcel and that might be why our questions run into another page for
space." The fixed 2×marks answer spaces left 45% of Unit-1 pages under 70%
full (`scripts/probe_fill.ts`), and under keep-together a part that did not
fit flushed whole — waste at the foot of the previous page.

**The rule.** Answer spaces become elastic within measured real-booklet
bounds. Floor `minSlots = max(2, ⌈marks×1.5⌉) + labels` — when a part unit
does not fit the space left but fits at the floor, the paginator trims the
rows and keeps the part on ONE page (`partUnitNeed(blocks, i, true)` prices
the unit at its shrunk floor; the flush fires only when even the floor does
not fit). Cap `maxSlots = max(rows, ⌈marks×3⌉) + labels` — after pagination,
`stretchAnswerTails` grows the page's trailing answer (never past the cap,
whole rows only, never a block followed by a closure chain) so the page
fills to the foot exactly like the real booklets: P70968A p18 gives the
4-mark drawing part the whole remaining page, p19 closes with 10 rows + the
total at the foot (both reproduced).

**Mechanism.** `paper-layout.answerH(slots, pad, labels)` is the single
height formula; answer blocks carry `minSlots`/`maxSlots` set in BOTH
planners (qp-plan.ts + pdf.ts); both paginators share `stretchAnswerTails`
(part-units.ts) called once on the finished page lists. The trim mutates the
planned block in place, so the gate's identity-based atomicity walk still
matches.

**Evidence.** gate:pagebreak 29 checks green: unit atomicity on both engines
for wph11-2024-oct, wph12-2021-oct and a 10-question topical mix (59 part
units), FILL armed on every answer-tailed page, arming controls fire,
D9/D11 negative controls fire. probe_fill: the under-70% share drops from
45% to the real booklet's own level. The kite question re-exported: (a)
fills p1 to the foot, (b) sits whole on p2 with 10 rows + total — the real
P70968A p18/p19 layout.

---

## D14 — scale-drawing parts print a BLANK drawing space, not dotted rows (2026-12-10)

**Evidence.** The teacher compared our kite export with the real booklet side
by side (WPH11 June 2022 P70968A p18): the real "(a) Determine … by using a
scaled vector diagram (4)" gives the whole remaining page as CLEAN paper with
"Tension = …" at the foot — no dotted rows. Ruled dots get in the way of
ruler-and-protractor work and are simply not what Edexcel prints.

**The rule.** A part whose text asks for a scaled vector diagram / scale
drawing (`paper-text.ts isDrawingSpace`, 7 Unit-1 parts: 2019-jan Q15,
2021-jun Q10, 2022-jun Q16, 2023-oct Q14, 2024-jun Q19, 2024-oct Q11,
2025-jan Q18) prints its answer space BLANK — the D13 elastic bounds and the
page-foot stretch still apply, only the bare dot rows are suppressed; the
foot label keeps its own dotted segment. Parts whose answer space is an
answerArea FIGURE already printed blank via the aaFigs branch — D14 covers
the figure-less drawing parts. Both engines (pdf.ts renderQPBlocks +
qp-render.tsx AnswerRows) honour `blank` identically.

**Evidence.** The kite question re-exported both engines: (a) renders the
blank full-page drawing space + "Tension =" at the foot (byte-for-byte the
real p18 convention), (b) 10 rows + total. wph11-2019-jan Q15(a) renders
blank over its grid figure. tsc clean; gate:pagebreak 29 green; gate:e2e 48
green after the change.

---

## D16 — answer-space sizing is MEASURED from the source QP, never marks-proportional; 2024/25 U1 audited leaf-by-leaf (2026-12-11)

**Commission.** The teacher: "Since when are we assigning number of dotted
lines based on marks? It's not always directly proportional. 2 marks does not
always mean you'll have 4 dotted lines … we aren't supposed to be like AP
engine, they distribute dotted lines based on marks … one mark=2 dotted lines
and that's NOT what we ought to be doing." Then: "Go through 2024 and 2025
new spec unit 1 papers and assign number dotted lines for each question
precisely … see the questions and count the dotted lines and input in our
site."

**The rule (already D15's design, now audited and enforced).** The site's
per-part answer space rides payload `answerRows` (plain dotted rows counted
in the source QP) plus the leaf's trailing `X =` label lines; the marks rule
(2×marks) exists ONLY as a fallback for unmeasured extractions. Audit scope:
all five new-spec Unit-1 sessions 2024-jan/jun/oct, 2025-jan/jun.

**Independent audit.** `scripts/count_dotted_lines_2425.py` re-counts every
dotted answer line straight from the five QP PDFs (own detection: bold
question-number rows, gutter label rows with x-bands by depth + label-chain
prefix, "Total for Question N" anchors, dot-run classification
plain/label/inline with a full-width x-guard) and reconciles leaf-by-leaf
against the bank/DB payload at BOTH count and label-text level. Result: 127
leaves, **0 mismatches** after two real defects were found and fixed; then
`scripts/probe_answer_rows_2425.ts` runs the LIVE planner over the same
leaves and asserts the rendered answer spaces equal the source counts:
**110/110 dotted answer spaces exact** (17 excluded leaves are answerArea
drawing parts — their space is a figure, no dots in the source either).

**Defect 1 — engine dropped Greek-only label rows.** `qp.py strip_dots`'s
"punctuation-only residue" test used `[A-Za-z0-9]`; a dotted row like
`θ = ......` (2024-jan Q18(ii), 4 marks, 7 plain rows) has no ASCII alnum,
so the whole label line vanished — the render printed 7 rows + `F =` and no
`θ =`. Fixed to admit Greek (U+0370–1FFF). Visual check: rendered p28 shows
exactly 7 rows + `F =` + `θ =`.

**Defect 2 — flow pass absorbed bare label rows into figures.**
`flow.py classify_leak` nearlabel rule absorbed short no-value lines near a
figure; `Strain =` (2025-jan Q17(a), 2 marks, 3 plain rows under the
stress-strain graph) matched and was dropped AND the graph crop was widened
to swallow the printed row. Fixed: an answer-label row (`_DUAL_SEG_RE` —
label + optional unit, no digits, so data lines like `W = 580 N` are
untouched) is question content, never furniture. The crop is back to the
true rect and the label prints as a dotted line with its label.

**Data.** Bank rebuilt for the five sessions with the fixed engine
(`build.py <sessions>`; `load_registry` now validates only the selected
sessions so a scoped rebuild works from a partially re-staged sources tree);
golden updated (2 records), DB re-seeded (757). Both engines size these
spaces from `answerRows` + labels — the marks rule never fires for WPH11
(only WPH01/2018 legacy extractions remain unmeasured).

**Evidence.** counter 0 mismatches across 127 leaves (count + text);
planner probe 110/110; doctor/build/golden/seed/gate:e2e (48)/gate:pagebreak
(33) all green; tsc clean (app scope). Own eyes: 2024-jan p28 (Q18(ii)) and
p10 (Q12: 3 marks → 6 rows; 2 marks → 3 rows + `D =` label — visibly NOT
marks-proportional).

## D17 — the measurement extends to 2021-2023 U1: 268 leaves audited leaf-by-leaf; one folded fraction label rule (2026-12-11)

**Commission.** Continuation of D16, same rule: "Now do this for 2021 to
2023 unit 1 papers. Don't make mistakes. Be cautious and consistent."

**Audit.** The nine sessions wph11-2021-{jan,jun,oct} … 2023-{jan,jun,oct}
(268 written leaves) re-counted straight from the source QPs by the SAME
independent counter (`count_dotted_lines_2425.py`, driven through the thin
wrapper `count_dotted_lines_2123.py` — one implementation, swapped session
list). Counter hardened for 2021-era print quirks found on the way:
- the gutter Q-number row can carry a SPACE before the `*15` QWC asterisk
  (2021 jan/jun) — `QNUM_RE` now tolerates leading whitespace;
- 2021-oct/2022-jun print some numbers STANDALONE in the gutter (text starts
  on the next row) — number-only rows now match;
- bank-side label reconciliation now mirrors the renderer's TAIL walk
  (planPart walks the line tail backwards while isLabelLine matches, max 4):
  mid-leaf prose matching the label regex (`k = EA` fraction equations,
  `Displacement` graph-axis words) is body text, never a dotted row. This
  makes the audit measure what the SITE prints, not what the leaf contains.

**Found and fixed (real defects, 2).** Both pre-D16 banks carrying the D16
strip_dots Greek bug, restored by scoped rebuilds with the current engine:
- 2021-jan Q17(b): the booklet prints `θ = ......` + `Extension of the
  spring = ......` after 12 plain rows; the bank carried only the latter
  (Greek-only residue dropped at build time). Rebuild restored `θ =`.
- 2021-jun Q18(iii): same — `η = ......` after 4 plain rows was dropped.
  Rebuild restored `η =`.
Six of the nine sessions rebuilt byte-identical (2021-oct, 2022-{jan,jun,
oct}, 2023-{jan,oct}) — the engine changes are surgical.

**New rule — stacked-fraction answer labels fold into one dotted row.**
2023-jun Q11's answer space ends with the printed stacked fraction
`v_M / v_E = ......`: the engine's row assembly had flattened it into two
prose lines (`vM =`, `v_{E}`) printed BEFORE the marks line, losing the
booklet's sixth dotted row. New tail-only engine rule
(`qp.py _merge_fraction_label_tails`, whole-corpus scan: exactly one leaf
matches): bare `X =` line followed by a lone `y_{Z}` subscript fragment →
one label line `X/yZ =`. `isLabelLine` (pdf.ts + paper-text.ts twins + the
probe's copy) admits `/` in the label part for exactly this shape; a
corpus-wide scan shows zero lines newly match the admission, so no other
leaf changes rendering. The site now prints 5 plain rows + `vM/vE = ......`
for that leaf — row-for-row with the booklet.

**Sources.** pipeline/sources/ was wiped by the INC-003-style recycle
(gitignored); every registry session's QP+MS re-staged hash-verified
against the manifest by `fetch_qp_2123.py` (2021-2025 U1) and
`fetch_sources_all.py` (all remaining registry sessions incl. WPH12 +
legacy WPH01 2018). Acceptance is sha256 equality — nothing else counts.
Two files are UNOBTAINABLE and remain unstaged: the wph11-2019-oct and
wph12-2019-oct QPs. Pearson has withdrawn the October 2019 series behind
a secure login (their past-papers page: "No exam series are available"),
PMT's re-hosted copies hash DIFFERENTLY from the manifest (not the bytes
the bank was built from), and the Wayback CDX index timed out from the
sandbox. The doctor therefore stays RED on exactly those two srcQp
entries; their committed banks are intact and golden-verified, but a
future rebuild of those two sessions needs the original files re-obtained
first. Never stage a non-matching substitute: the manifest hash is the
definition of "the same source".

**Evidence.** counter 0 mismatches across 14 sessions / 395 leaves (2021-25,
count AND label-text level); planner probe extended (argv "2123"): 216/216
rendered answer spaces exact for 2021-23, 110/110 for 2024/25; golden
updated (3 records — exactly the three intended leaves), 757 byte-identical
after update; seed 757; gate:e2e 48 green; gate:pagebreak 33 green; tsc
clean in app scope; doctor green EXCEPT the two withdrawn-October-2019
srcQp entries documented above (existence-only — every other registry
source is staged and hash-verified). Own eyes:
2021-jan Q17(b) renders 12 rows + `θ =` + `Extension of the spring =`;
2021-jun Q18(iii) 4 rows + `η =`; 2022-oct Q12(ii) k=EA/x display equation
+ 4 rows + `Young modulus =`; 2023-jun Q11 5 rows + `vM/vE =` — all matching
the real booklets page-for-page.

## D18 — the measurement extends to Unit 2: 2024/25 WPH12 audited leaf-by-leaf; measured-zero spaces are BLANK paper (2026-12-12)

**Commission.** "Alright. Let's do the same for 2024 and 2025 unit 2
papers. Take your time. Be cautious." — the D16/D17 measurement audit
extends to the six wph12-2024-{jan,jun,oct} … wph12-2025-{jan,jun,oct}
sessions.

**Found.** All six Unit-2 2024/25 banks were PRE-D15 legacy extractions:
not one leaf carried `answerRows` (0 of 167), so every U2 answer space was
still sized by the marks-proportional fallback D15/D16 abolished for U1.
The audit (counter wrapper `count_dotted_lines_u2_2425.py` — the SAME
canonical counter, session list swapped; `count_session` now derives the
U1/U2 source path from the session name) measured all 167 written leaves
straight from the source QPs; the six sessions were then rebuilt with the
current engine and reconciled leaf-by-leaf.

**Found and fixed (real defects, 4 — each with a corpus-wide scope scan).**

1. `isLabelLine` could not match DOTTED ABBREVIATIONS. wph12-2024-jan
   Q14(c)(i) prints `e.m.f. = ......` + `Internal resistance = ......` as
   two dotted label rows; the payload carried both lines but the label
   charset admitted no `.`, so `e.m.f. =` rendered as prose and its dotted
   row never printed. Fix (pdf.ts + paper-text.ts + probe + counter
   mirrors): charset admits `.`, and the final-char guard additionally
   accepts a pure letter-dot abbreviation (`[A-Za-z](\.[A-Za-z]){1,5}\.?`).
   Corpus scan (`scripts/scan_islabel_dots.py`): exactly ONE leaf changes.
2. The counter's `LABEL_RES` had no `(e)` — U1 never printed a part (e),
   but wph12-2024-oct Q19 does. Its zone over-captured into (e), framing a
   counter gap as a mismatch; the BANK was already correct ((d) 7+1L
   `Kinetic energy J`, (e) 7+1L `Internal resistance`). `e` added
   (corpus-wide: exactly one `e` leaf).
3. A MEASURED-ZERO answer space is BLANK paper, never a dotted space.
   wph12-2024-jan Q14(b) "Draw a circuit diagram": the booklet gives clean
   paper, the measurement is 0 — but the D13 page-foot stretch printed 3
   INVENTED dotted rows on it (maxSlots was plain+3 even at plain=0).
   `answerSpaceSpec` now resolves `blank = D14 phrasing OR measured === 0`,
   returns the resolution in the spec (single sizing rule for BOTH
   planners), and `stretchAnswerTails` (part-units.ts, shared by pdf.ts and
   paginate.ts) grows blank blocks by height only — dotted rows can never
   be printed on booklet-blank paper again. This also repairs 25 U1 leaves
   with measured 0 that never matched the D14 phrasing rule ("Draw a
   free-body force diagram", "Sketch onto the axes", "Add to the diagram").
4. `flow.py DATA_RE` could not match bare-symbol or Greek-initial data
   lines. `λ = 1.8 × 10⁻¹¹ m` (wph12-2025-jun Q15(b)(ii)) and
   `l = 0.85 m` (wph12-2025-jan Q17(c)(ii)) are printed given-data rows:
   with the ASCII-only leading class AND a `{1,60}` middle that cannot
   bridge a bare symbol to ` = `, they fell through to the nearlabel rule —
   the λ line was absorbed, the crop swallowed the prose above it and the
   prose DOUBLE-RENDERED on the live site; the `l = 0.85 m` line vanished
   entirely. Fix: Greek admitted in the leading class, `{1,60}` → `{0,60}`.
   Rebuilds restore both lines as content with crops ending at the figure.

**Sources.** The recycle wiped pipeline/sources/ again (INC-002 pattern):
first a scoped sweep (`fetch_sources_u2_2425.py`, wrapper over
fetch_sources_all.py narrowed to the six sessions), then the full corpus
sweep for every remaining session; acceptance stays sha256-equality with
the manifest. The two UNOBTAINABLE files remain unstaged: the wph11-2019-oct
and wph12-2019-oct QPs (Pearson secure-only, PMT copies hash-differ) — the
doctor stays RED on exactly those two srcQp entries, as documented in D17.
Never stage a non-matching substitute.

**Evidence.** counter 0 mismatches across the six U2 sessions (167 leaves,
count AND label-text level, 0 inline/odd rows); U1 counters unchanged after
the mirror updates (D16 5 sessions + D17 9 sessions still 0). Planner probe
(argv "u2"): 143/143 rendered answer spaces exact; regressions 110/110
(2024/25 U1) + 216/216 (2021-23 U1). Golden re-frozen: 51 written records
after the first pass (answerRows on every leaf — 9+8+9+9+8+8), 3 records
after the DATA_RE fix (exactly wph12-2025-jan-Q14 keepLines, -Q17, -Q15),
757 byte-identical after update; seed 757; gate:e2e 48 green;
gate:pagebreak 33 green; tsc clean in app scope (the gitignored skills/
folder noise is pre-existing environment tooling). Own eyes: wph12-2024-jan
Q14 renders 4 rows + `e.m.f. =` + `Internal resistance =`, Q14(b) clean
blank drawing paper; wph12-2024-oct Q19(d) 7 rows + `Kinetic energy = J`,
Q19(e) 7 rows + `Internal resistance =`; wph12-2025-jan Q17(c)(ii) graph +
`l = 0.85 m` + 6 rows + `μ =`; wph12-2025-jun Q15(b)(ii) figure → prose
ONCE → `λ = 1.8 × 10⁻¹¹ m` → 5 rows; Q16 `Resistance of resistor X =` /
`Power =` label rows with the re-cropped figures — all matching the real
booklets page-for-page.

## D19 — the measurement extends to 2022/23 Unit 2: 159 leaves audited; subscript label rows and the 'Reading' artifact prefix (2026-12-12)

**Commission.** "Now let's do this for 2022 to 2023 unit 2." — the D16/D17/
D18 measurement audit extends to the six wph12-2022-{jan,jun,oct} …
wph12-2023-{jan,jun,oct} sessions.

**Found.** All six Unit-2 2022/23 banks were PRE-D15 legacy extractions: not
one leaf carried `answerRows` (0 of 159), so every answer space was still
sized by the marks-proportional fallback D15/D16 abolished. The audit
(counter wrapper `count_dotted_lines_u2_2223.py` — the SAME canonical
counter, session list swapped) measured all 159 written leaves straight from
the source QPs; the six sessions were rebuilt with the current engine and
reconciled leaf-by-leaf.

**Found and fixed (real defects, 3 + 1 propagation — each with a corpus
scan).**

1. `isLabelLine` could not match SUBSCRIPT-MARKED labels. The engine folds
   subscripts as `v_{p}`, `θ_{2}`; the label charset admitted no `_`/`{`/`}`
   and the final-char guard rejected a `}` tail, so `v_{p} =` / `θ_{2} =`
   rendered as body prose instead of dotted label rows (wph12-2022-jun
   Q14(i), wph12-2022-oct Q18(a)). Fix: markup admitted in the label charset
   (pdf.ts + paper-text.ts twins + the probe's copy + the counter's mirror);
   corpus scan (`scripts/scan_u2_2223_fixes.py`): exactly TWO stored lines
   newly match (`v_{s} =`, `θ_{2} =`) plus the restored `v_{p} =`. The label
   rows are now DRAWN AS RUNS in both renderers (drawRunsAt / `<Runs>`), so
   the subscript actually prints — the first render showed literal `v_{p} =`
   because the old `T(ctx, lab.label, …)` drew the markup raw.
2. `qp.py _DUAL_SEG_RE` had the same markup gap, so `v_{p} =` failed
   flow.py's answer-label guard and was dropped as `DROP[inside]` into the
   equation figure above it (wph12-2022-jun Q14(i) lost one of its TWO
   printed label rows; the bank carried only `v_{s} =`). Charset widened —
   the guard now holds and both rows ride the leaf.
3. `is_artifact_row` treated the prefix `Reading` as page furniture and
   silently deleted the dotted label row `Reading on voltmeter = ......`
   (wph12-2023-oct Q13(ii) — the leaf printed no label row at all). Answer-
   label rows now short-circuit the artifact filter before the prefix list.
4. Propagation, not a new defect: rebuilding wph11-2024-oct with the current
   engine applied D18's DATA_RE fix and restored the given-data line
   `W = 580 N` (Q13), re-cropping the figure to end at the drawing. The U1
   counters stayed 0 after the change.

**Scope guard (unverified sessions do not ship).** The full-corpus rebuild
needed to apply the shared-code fixes also re-measured nine pre-D15 sessions
outside every counter's coverage: wph01-2018-{jan,jun,oct} and
wph12-2019-jun/2020-{jan,oct}/2021-{jan,jun,oct}. Those nine banks were
REVERTED to their committed, golden-verified state and their manifest
entries restored from HEAD — a measured-but-unverified answer space is not
an improvement, it is a regression risk. Known gap recorded for the next
Unit-2 expansion: wph12-2021-jan Q12 prints `Position A =` / `Position B =`
label rows the bank lacks (source 6+2L vs bank 6+0L).

**Sources.** The six sessions' QP+MS staged by the scoped sweep
(`fetch_sources_u2_2223.py`, wrapper over the canonical
`fetch_sources_all.py`), acceptance sha256-equality with the manifest; the
rest of the corpus re-staged by the full sweep. The two UNOBTAINABLE files
remain unstaged (wph11-2019-oct / wph12-2019-oct QPs — D17), so the doctor
stays RED on exactly those two srcQp entries.

**Evidence.** counter 0 mismatches across the six U2 sessions (159 leaves,
count AND label-text level, 0 inline/odd rows; one benign framing note on
wph12-2023-jan Q18(a), an intro container whose `(a)` shares the question-
number row); planner probe extended (argv "u2223"): 132/132 rendered answer
spaces exact; regressions 110/110 (2024/25 U1), 216/216 (2021-23 U1),
143/143 (2024/25 U2). Golden re-frozen: 757 questions, 51 records drifted —
line-level review found ZERO removed lines, only added label rows
(`v_{p} =`, `Total resistance =`, `ε =` ×2, `Reading on voltmeter =`,
`W = 580 N`) and answerRows on every leaf; seed 757; gate:e2e 48 green;
gate:pagebreak 33 green; tsc clean in app scope. Own eyes on the export:
wph12-2022-jun Q14(i) 6 rows + `v_p =` + `v_s =` (subscripts printed);
wph12-2022-oct Q18(a) 3 rows + `θ_2 =`; wph12-2023-oct Q13(a) 5 rows +
`Thickness of layer of carbon =`, (b)(i) 5 + `Internal resistance =`,
(b)(ii) 2 + `Reading on voltmeter =`; wph12-2022-jan Q15(b)(i) graph with
the `1/f / s` axis label inside the crop + 9 rows + `Total mass of hanging
masses =` — all matching the real booklets page-for-page.

## D20 — the measurement completes Unit 2: 2019-2021 audited leaf-by-leaf; LEFT-anchored word labels + the 2019 shifted-font decode in the counter (2026-12-12)

**Commission.** "Now do for 2019 , 2020 , 2021 unit 2 papers." — the D16-D19
measurement audit completes the WPH12 corpus: wph12-2019-jun,
2020-{jan,oct}, 2021-{jan,jun,oct} (157 written leaves; wph12-2019-oct
stays out of scope — its QP is UNOBTAINABLE, D17).

**Found.** All six banks were PRE-D15 legacy (0/157 `answerRows`;
D19 had reverted exactly these after the full rebuild precisely because no
counter covered them). Scoped rebuild + the same canonical counter
(`count_dotted_lines_u2_1921.py`).

**Found and fixed.**

1. WORD LABELS are LEFT-anchored, and they come in a TWO-TOKEN shape.
   wph12-2021-jan Q12 prints its answer sections as `Position A.......` /
   `Position B.......` — label at the LEFT gutter (x0=42.5 = DOT_X0), dots
   continuing to the right edge, no `=`. The payload already carried the two
   lines; `isLabelLine` could not admit them (the D12 word rule is
   single-token), so the site printed them as body prose above a plain row
   block. Fix (pdf.ts + paper-text.ts + probe + counter mirror): a
   `^[A-Z][a-z]{2,20} [A-Z]$` word-label admission — second token a SINGLE
   capital letter so figure captions can never match (corpus scan
   `scripts/scan_word_labels.py`: the only other tail-line matches are
   'Diagram 2' (wph12-2019-oct, digit — still rejected) and D12's
   'Disadvantage'). And the geometry is now explicit: word labels carry
   `left` and BOTH renderers draw them at the gutter with dots after —
   measured against the booklets ('Position A' x0=42.5, wph12-2021-jan p8;
   'Advantage' x0=42.4, wph01-2018-jan p11 — the D12 single-word lines had
   been drawn right-anchored like 'X =' labels, which the booklet does not
   do; corrected for both).
2. The counter needed the 2019 SHIFTED-FONT decode. The June-2019 QP prints
   whole rows in a shifted subset (char = real char − 29, space=\x03, the
   wide '=' glyph =\x20) and maps italic math glyphs to stray codepoints
   (θ=U+0219, ε=U+0130). The engine has decoded this since the 2019
   ingestion (spans.py SHIFT_HIGH / decode_shifted_span / ITALIC_MATH_MAP);
   the counter's independent rows_of did not, so it could not find the
   shifted '(i)' leaf label (wph12-2019-jun Q15(c)(i) — the audit framed
   (c)/(i)/(ii) as one 18-row zone), the shifted Q16 gutter number (Q16 was
   never audited at all), and the italic θ/ε label texts compared as
   'ș'/'İ'. Counter mirrors both decodes font-scoped exactly like the
   engine; Q16 entered the audit (25 leaves vs 22) and reconciled clean.
3. Propagation: the scoped rebuild applied the D19 artifact guard and
   restored `Reading on voltmeter =` in wph12-2021-jun Q12, and the D18
   DATA_RE/flow fixes restored `θ =` / `ε =` label rows in wph12-2019-jun
   Q18/Q19 — each verified against the source rows before the golden update.

**Evidence.** counter 0 mismatches across the six sessions (157 leaves,
count AND label text; one benign framing note, wph12-2021-oct Q15(a) — an
intro container whose '(a)' shares the question-number row, same class as
the D19 note); planner probe extended (argv "u1921"): 137/137 rendered
answer spaces exact; regressions 110/110 + 216/216 (U1), 143/143 +
132/132 (U2 2024/25 + 2022/23). Golden re-frozen: 757 questions, 52 records
drifted (exactly the six sessions' written questions); line-level review
found ZERO removed lines — only answerRows on every leaf and the three
restored label rows; seed 757; gate:e2e 48 green; gate:pagebreak 33 green;
tsc clean in app scope. Own eyes on the export: wph12-2021-jan Q12 renders
'Position A' / 'Position B' at the LEFT gutter with dots after (label rows
travel with the final rows under F2); wph12-2019-jun Q15(c)(i) prints the
decoded '(i) In normal daylight…' + 'resistance of fixed resistor = 8.00
kΩ' + 5 rows + `Power =`; Q18(c) 4 rows + `θ =`; Q19(b) graph + 8 rows +
`ε =` + `r =`; wph12-2021-jun Q12(b) 5 rows + `Reading on voltmeter =`;
wph12-2019-jun Q16 (the previously-unauditable question) 'In 1857, Heinrich
Geissler…' + photo + 6 rows / 8 rows + `Photon energy = eV` — all matching
the real booklets page-for-page.

**Scope.** wph12-2019-oct remains legacy (pre-D15, golden-verified,
unrebuildable without its withdrawn QP source). The WPH12 measurement now
covers every session with an obtainable source; the D17 doctor-red state on
the two 2019-oct QPs is unchanged.

---

## D22 — the paper target is an exact (questions, marks) pair; the UI may never offer what the engine can't build; gate:assemble joins the benchmark (2026-12-12)

**The rule.** A paper target is a PAIR — exactly N questions summing to
exactly M marks. Feasibility is subset-sum-with-cardinality over the live
pool (bitsets, one row per count). The UI computes the same math the engine
uses, so an impossible combination is never silently accepted: either the
control refuses to land on it (steppers step onto achievable totals only)
or the fit line says what will happen ("100 M isn't reachable at 4 Q —
nearest: 65") and the build snaps to the nearest achievable pair. Locked
slots count toward the pair. Wild wishes honour the question count and snap
the marks, never the reverse.

**Why.** The old either/or target (count OR marks) lied in both directions:
a marks target could silently change the question count, and a count
target let marks land anywhere. Real IAL papers are exactly 80 marks
(every one of the 41 sessions — MCQs 1 mark each, written 2–18), so a
builder that can't hit a pair exactly can't reproduce a real paper's
shape, let alone a bespoke "14 Q · 57 M" one.

**The gate.** `gate:assemble` (scripts/phase6_assemble_probe.ts, 45 checks)
is part of `npm run gate` since D22: exactness when achievable, honest
snapping when not, locked-slot subtraction, strategy shape under exactness
(spread/ramp/coverage/chapter), estimate honesty, edges, determinism.
Adding a gate step is a guardrail-contract change — recorded here per
GUARDRAILS §2, commissioned together with the engine it gates.

**The incident that proved the contract.** Mid-delivery the sandbox recycled
(INC-002, third occurrence): the doctor showed 33 missing-source REDs and
`npm run gate` REFUSED at step 2 — the exact-set guardrail did exactly what
it was declared to do earlier the same day. Sources were re-staged by the
canonical sweep (sha256-equality, 31/33 + the two documented unobtainables)
and the gate re-ran green. No tolerance was widened at any point.
