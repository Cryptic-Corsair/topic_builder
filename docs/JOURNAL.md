# Worklog (JOURNAL)

Newest entries first. One entry per work session, appended before finishing.
Every entry: what was done → evidence → what is left open. Facts only.

---

## 2026-12-19 — Paper target refined to Mac Settings grouped control

**Commission.** Owner, after seeing the deployed sidebar: the paper target
was not redesigned with the rest of the rail — refine it.

**Done.** Design only, feasibility logic untouched (`nearestMarks`,
`nextReachable`, `snapTarget`, reachable-band domain, glow-ahead all as
before). `paper-target.tsx`: tiny Q/MKS unit subscripts removed.
`globals.css`: final override block — one quiet inset group (14px radius,
hairline, translucent panel wash), sentence-case 12.5px labels, 17px
tabular values, Mac segmented stepper with divider, slim 6px accent slider
(#007aff light / #0a84ff dark / gold grad) with round 20px white thumb and
soft shadow, readable 10.5px scale numerals, accent focus ring.

**Evidence.** tsc clean (app), ESLint clean on the component, `npm run
gate` 7/7 green (see commit). Visual proof is the live site after deploy.

**Left open.** Owner's visual verdict at landscape width.

---

## 2026-12-19 — Left sidebar redesign (Mac-style); paper source moved to bank dropdown

**Commission.** Owner: keep the original three-section layout (sidebar |
question bank | paper), redesign only the left sidebar, Mac-like UI at
muse.ai component quality, nothing fancy, design changes only, do not
break anything. Paper source to move out of the sidebar into the question
pool as a dropdown; sidebar recomposed around the freed space (previous
prototype read as suffocating).

**Done.**
1. `src/components/quanta/rail.tsx` — Topics lead (airy rows, soft circular
   checks, readable counts, All-topics row), existing paper-target section
   quiet below with logic unchanged, Sessions / Difficulty / Question type /
   Question kind as collapsed single-line Refine disclosure rows with
   selection summaries, translucent Mac-style sidebar material, wider
   padding, Shuffle footer with matching-pool count. Paper-source section
   removed from the rail. All handlers/state/props preserved.
2. `src/components/quanta/bank.tsx` — new paper-source dropdown in the bank
   header (current source + unit + count, checkmark menu with counts,
   Escape/outside-click close, menuitemradio semantics) switching via the
   existing papers/setPaper/paperCounts store flow. Bank column rebalanced
   so ~1150px landscape gives the paper more room.
3. `src/app/globals.css` — thinner Mac-style overlay scrollbars only.
4. No logic, data, export or paper-generation changes. Sources re-staged
   into gitignored `pipeline/sources/` for the gate (sha256 acceptance);
   seeded `db/custom.db` change reverted, not committed.

**Evidence.** `npm run gate` — 7/7 green: tsc 0 app errors, doctor RED =
exactly the documented `wph11-2019-oct` srcQp, golden 757 byte-identical,
seed 757, e2e 48, pagebreak 33, assemble 45/45. ESLint clean on both edited
components. Dev API verified WPH11 354 / WPH12 349 / WPH01 54.

**Left open.** Visual check of the deployed sidebar at landscape width by
the owner; screenshot verification in-session was blocked by the sandbox
renderer, so the live site is the visual proof.

---

## 2026-12-13 — D24b: pill de-smoked (glow/donut removed, ahead per-theme); sources fully re-staged; WPH12 Oct-2019 QP recovered — allowed-RED tightened

**Commission.** "Restart dev server. Then see the site and think about it.
Is it perfect?" — answered honestly: no. Three rendering defects found by
looking at the light theme at 3x zoom, plus the environmental gate debt
(recycled sandbox had wiped `pipeline/sources/`).

**Done.**
1. **Stale-environment triage.** A leftover `next-server` from the wedged
   session still held port 3000 (EADDRINUSE in dev.log); killed, restarted
   clean. `pipeline/sources/` was gone (recycle) — re-staged all 69 missing
   files with the proven per-era fetch scripts run in sequence
   (`fetch_pearson_sources`, `fetch_qp_2123`, `fetch_wph12_sources`,
   `fetch_sources_u2_1921/2223/2425`, `fetch_wph11_2425`,
   `fetch_wph12_1925/2324`, `fetch_sources_wph01`), sha256-equality
   acceptance throughout.
2. **The one real find: `wph12-2019-oct` QP recovered byte-identically.**
   `fetch_wph12_1925.py` staged `ial-wph12-01-oct19.pdf` — sha256
   `858155d993ac0b13…` matches the manifest's recorded source hash exactly.
   The D17 "unobtainable" verdict is now false for WPH12 (Pearson exposed
   the file publicly). Doctor RED is down to ONE error
   (`wph11-2019-oct/srcQp`), so `gate_benchmark.sh`'s allowed list was
   tightened to exactly that line and GUARDRAILS §3 updated (gate change +
   GUARDRAILS edit = the §2 sign-off paper trail; a removed tolerance is a
   tightening, not a weakening).
3. **Pill de-smoked** (`globals.css`, 3 defects seen with own eyes):
   - `.pt-fill` carried `0 0 14px var(--q-accent-ring)` — a 14px black blur
     bleeding past the fill edge; in light theme the black fill read as a
     shadow/smear instead of ending at the thumb. Glow removed.
   - `.pt-thumb` carried `0 0 0 4px var(--q-accent-ring)` (5px while
     dragging) — a fat grey donut halo around every thumb. Ring removed;
     thumb is now the clean white pill from the reference (hairline border +
     soft drop shadow).
   - `.pt-ahead` opacity was a global 0.15 — over the light rail it doubled
     into a muddy slab that clashed with the Questions trough. Now a
     per-theme `--pt-ahead-o` (0.06 light / 0.13 dark / 0.13 grad).
4. **Verified with own eyes** after a Turbopack `.next` purge (the wedge had
   left a stale compiled module serving the old rules alongside the new —
   the served chunk contained BOTH `opacity: .15` and `--pt-ahead-o: .06`):
   all three themes screenshotted and read clean (crisp fill edge, plain
   thumb, quiet ahead tint, amber notch above the fill); keyboard stepping
   checked live (Questions 12→14, Marks 48→49 exact-reachable, head value +
   thumb + dot all follow).

**Evidence.** `npm run gate` — 7/7 green with the tightened allowed list
(doctor RED = exactly wph11-2019-oct srcQp, golden 757/757 byte-identical,
seed 757, e2e 48, pagebreak 33, assemble 45/45). Screenshots of all three
themes in-session.

**Left open.** Push (this commit) still needs the PAT provided in-env.
`wph11-2019-oct` QP remains the single documented unobtainable.

---

## 2026-12-13 — D24: the pill rebalanced to the S1 reference — tall capsule trough, value on the thumb, min/max markings only

**Commission.** "no you went too extreme. Redesign again. See the image. Don't
get rid of ALL text. Balance it. Show only max and min markings. Please see
the current paper target controls with your own eyes and then fix them." The
attached spec card ("S1 · Control-Center Pill") defines the shape: a tall
26px capsule trough with a full-height edge-to-edge internal fill and the
value riding on the thumb.

**Done.**
1. **Component** (`paper-target.tsx`, D24 rewrite): each row is now label
   ("QUESTIONS" / "MARKS", small caps mono) top-left + value top-right
   (with the single status dot on the marks row), then the capsule slider,
   then min / max numerals under the ends — the ONLY markings (the D23 tick
   ruler and all its labels are gone; the drag bubble is gone too, the thumb
   itself carries the value). The trough is 26px; the fill runs full-height
   from the left cap to the thumb (`pt-fill`, accent gradient); reachable
   totals ahead of the thumb glow faintly inside the trough (`pt-ahead`,
   0.15) — feasibility stays visible without any text; the amber real-paper
   hairline (80 marks) is painted ABOVE the fill (z-index 1) so the
   reference survives the fill passing over it. Keyboard (arrows/Home/End),
   pointer capture, snapping (`nearestMarks` on drag, `nextReachable` on
   arrows) and the count-commit re-snap (`snapTarget`) are unchanged from
   D23 — the engine surface did not move.
2. **CSS**: the `.pt-*` block replaced wholesale (tall trough, fill,
   ahead glow, notch, value-thumb 30px glass pill, `.pt-ends` numerals);
   themes keep their `--pt-*` variable sets (white / navy / leather glass).
3. **Incident (the user's broken screenshot)**: the phone showed old D23
   CSS against D24 markup — a stale `next-server` survived the session
   wedge on port 3000 and kept serving pre-rewrite chunks, so ends
   collapsed into "140"/"12177" and thumbs rendered as bare dots spilling
   their text. Fixed by killing the stale server (pids 4592/4593/4606),
   `rm -rf .next`, cold rebuild; the checkpoint commit `9785bc4` had
   preserved all D24 work through the wedge.
4. **Verified with own eyes** (agent-browser): 1280px viewport (the user's
   phone renders the desktop rail), 1440px, and a full drag test — drag to
   the right end → thumb 177, fill full, head value + dot follow live;
   notch visible above the fill at 80; three themes screenshotted (light /
   dark / grad all correct); `pt-ahead` softened 0.22 → 0.15 after seeing
   it read muddy in daylight.

**Evidence.** `npm run gate` — 7/7 green (tsc 0 app errors, doctor RED =
exactly the 2 documented unobtainable QPs, golden 757/757 byte-identical,
seed 757, e2e 48, pagebreak 33, assemble 45/45).

**Left open.** Push still needs a fresh PAT in-env (D21/D23 commits and
this one are local). The mobile layout (below the 1024px breakpoint) hides
the rail entirely — the pill is only reachable in the desktop rail, which
is where the user runs it.

---

## 2026-12-13 — D23: the paper target distilled to a Control-Center pill — two liquid-glass sliders, feasibility folded into the tracks, all prose removed

**Commission.** "I can't preview. Restart dev server. After that, refine the
ui. Get rid of all that text. Have just two sliders with proper markings and
UX" + a "Control-Center Pill — Skin: Mac Liquid Glass (light)" token sheet
(`.cmp-slider-control-pill`: translucent white surfaces, `blur(28px)
saturate(205%)`, white 0.94 border) to "customize for our site".

**Done.**
1. **Dev server** restarted on port 3000 (setsid/nohup per the preview
   contract); preview-check reports `ready`.
2. **Component** (`src/components/quanta/paper-target.tsx`, rewritten):
   769 → ~330 lines. Everything textual is gone — section head, captions,
   fit line, mini-stats (Time / Marks-per-Q / Pool), presets, the marks
   ribbon header, and the achievable-papers constellation. What remains is
   the instrument: two rows ("12 Q" / "48 MK" tabular readouts + status
   dot), each a custom pointer-driven slider with a real ruler.
3. **The math moved into the tracks.** The marks slider's domain IS the
   reachable band at the chosen count (`runsOf` over the feasibility row);
   its lit segments are the achievable totals; pointer drags snap through
   `nearestMarks` and arrows step through `nextReachable`, so the thumb can
   never rest on an impossible number. Committing a question count re-snaps
   marks via `snapTarget` — the shown pair is always buildable. The amber
   ruler notch marks the measured real-paper line (80 marks), colliding
   regular labels yield to it. The status dot: green = exact pair, amber =
   will snap (pulsing), faint = no pool.
4. **Skin** (`globals.css` `.pt-glass` block): the user's Mac Liquid Glass
   tokens mapped onto the site's theme system as `--pt-*` variables —
   daylight reads through edge + glint + drop shadow over the solid white
   rail (blur alone is invisible there), dark and grad themes get genuinely
   translucent navy/leather glass. Glass thumb grows (scale 1.3) while
   dragging and floats the exact value in a mini glass bubble; focus-visible
   ring, aria slider roles, reduced-motion collapse all preserved.
5. **Ruler fix found in browser**: the first `rulerTicks` stepped from
   `min`, so labels only ever landed on the left endpoint — rewritten to
   tick on round multiples with endpoint labels always present (muting any
   crowding neighbour).
6. Verified visually in agent-browser across all three themes (light / dark
   / grad screenshots): drag to 85% → value 155, bubble floats, thumb
   grows; click 14 on the questions ruler → marks stay 155, dot green
   "exact: 14 questions · 155 marks are achievable".

**Evidence.** `npm run gate` — 7/7 green (tsc 0 app errors, doctor RED =
exactly the 2 documented unobtainable QPs, golden 757/757 byte-identical,
seed 757, e2e 48, pagebreak 33, assemble 45/45). No gate script referenced
the removed UI text (assemble probe tests the engine; e2e/pagebreak test
PDF output). Stale D22-era ad-hoc visual scripts (`verify_toolbar.sh`,
`verify_pass2.sh`) still reference the old input-based UI — not part of the
gate, left as historical artifacts.

**Left open.** Push (if requested) needs a fresh PAT in-env — none survives
the recycle. The drag bubble can slightly overlap the questions ruler when
dragging the marks slider at the top of its range (floating-glass layering,
deemed acceptable).

---

## 2026-12-12 — D22: the paper target rebuilt — an exact (questions, marks) pair with live feasibility; target first in the rail; assemble gate joins the benchmark

**Commission.** "We need to bring the paper target at the start of left sidebar
and rebuild it completely… what if I want 14 questions and 57 marks? We can't
do it right now… can't just expect 100 marks from 4 questions… extremely smart
solution and smart ui ux that looks cool as well." — the old either/or target
(Questions OR Marks, one slider) became a linked pair, feasibility-driven from
the live pool, first section in the rail.

**Done.**
1. **Engine** (`src/lib/assemble.ts`): `BuildSpec.target` is now a
   `PaperTarget { count, marks }` pair. Feasibility = bounded knapsack over
   the pool's marks (`reachability` bitsets, one row per question count);
   selection = suffix-DP greedy that takes a candidate iff the strictly-later
   candidates can complete the pair — the lexicographically best exact subset
   the strategy's preference admits. Infeasible wishes snap to the nearest
   achievable pair (`snapTarget`); locked slots subtract their count+marks
   from the target before solving. Strategies now pace marks toward the pair's
   per-question average (within-topic ordering) so their shape survives
   exactness; progressive's presentation re-sorts each section by difficulty
   (the ramp is the order again); `reachability` caps at the pool total (a
   wild marks wish can no longer allocate a 42M-word DP).
2. **UI** (`src/components/quanta/paper-target.tsx`, rendered FIRST in the
   rail): linked steppers (the marks stepper steps only onto achievable
   totals — `nextReachable`), derived stats (cover-convention Time / Marks-per-Q
   / Pool), an honest fit line with snap chips, the marks ribbon (reachable
   bands per question count, dashed-hollow thumb when the aim can't land),
   the **achievable-papers constellation** (canvas dot-cloud of every (Q, M)
   the pool can make, click to aim, real-paper star at the measured session
   shape), and presets measured live from the pool's sessions (Full 19·80,
   Half 10·40, Quiz 6·26, Drill 4·17 — snapped). The old mode pill, slider and
   quick chips are gone; rail dead helpers removed; store `filters.count`
   (vestigial) deleted.
3. **Probe** (`scripts/phase6_assemble_probe.ts`, 11 layers, 45 checks):
   feasibility primitives, the commission's 14·57 pair exact × 20 seeds × 4
   strategies, the 4·100 snap, locked-slot subtraction (5 locked + 7 picked =
   12 Q · 48 M), spread/ramp/coverage/chapter semantics under exactness,
   estimates, edges (count beyond pool, wild marks honour the count, empty,
   fully reserved, zero-target), numbering, determinism. phase6_sort_check +
   phase7_driver migrated to the pair spec (phase7 runs: "15q 60m", "30q 30m"
   exact).
4. **Gate**: `gate:assemble` joined the benchmark chain (7 steps now);
   ONBOARDING §4, GUARDRAILS §2 and BENCHMARK.md updated with what it
   protects. This gate-chain change is recorded here and in DECISIONS D22 per
   GUARDRAILS §2 (commissioned with the feature — flagged to the owner in the
   delivery message).
5. Verified visually with agent-browser + VLM (screenshots
   /tmp/render/target-0{1..9}*.png): default 12·48 exact; typed 14·57 → green
   "Exactly 14 questions · 57 marks"; typed 4·100 → amber "builds 4·65" +
   nearest chip + hollow ribbon thumb + aim crosshair on the map; preset click
   → 19·80; map click → snapped (24, 323); ribbon drag → snapped 205; built
   draft shows exactly "24 questions · 205 marks"; narrow and wide rail both
   clean; zero console/page errors. The Time stat now uses the cover's
   TIME-card convention (nearest 5 min) so the rail and the printed paper
   agree.

**Evidence.** `npm run gate` — 7/7 green (tsc 0 app errors, doctor RED =
exactly the 2 documented unobtainable QPs, golden 757/757 byte-identical,
seed 757, e2e 48, pagebreak 33, assemble 45/45). Sandbox recycled mid-session
a THIRD time (INC-002 pattern): the gate correctly refused (33 REDs beyond
the documented set), sources re-staged by the canonical sweep (31/33 found
+ the 2 documented unobtainables), gate re-ran green — the exact-set doctor
guardrail earned its keep in the same session it was declared.

**Left open.** The map's hover tooltip (dot → exact pair readout) is not
built — click-to-aim covers the need. Marks-ribbon keyboard stepping exists
(arrows) but the ribbon is not focus-visible styled. The WPH01 pool's real
median session is 18·80 — its presets derive correctly, but nobody has
looked at the WPH01 target UI in a browser yet.

---

## 2026-12-12 — D21: benchmark/v1 declared + strict guardrails (gate script, pre-push hook, server-side protection, operator rules)

**Commission.** "Push code… This is our best version of site. Put this as our
benchmark. Set up strict guardrails. You need guardrails for you yourself as
well (especially" — push the D20 state to origin, declare it the benchmark,
and write the protection contract in three layers.

**Done.**
1. Full gate suite measured on `dc938a2` before any artifact was written:
   tsc 0 app errors (7 skills/ noise), doctor RED on exactly the 2 documented
   unobtainable QPs (D17), golden 757/757 byte-identical, seed 757 (0 QA
   fails), gate:e2e 48 green, gate:pagebreak 33 green. Sources re-staged by
   the canonical sweep after the recycle (INC-002 pattern); the two 2019-oct
   QPs remain unobtainable — never substituted (D17).
2. `scripts/gate_benchmark.sh` (`npm run gate`): one strict command —
   tsc (app errors only) → doctor with EXACT-set RED equality (any new
   RED/WARN fails) → golden → seed → e2e → pagebreak. The full `bank:build`
   is deliberately not in the gate (needs all sources; the corpus invariant
   on a recycled workspace is golden byte-identity).
3. `scripts/githooks/pre-push` (armed via `core.hooksPath=scripts/githooks`,
   re-armed by every gate run): rejects deletion of anything on origin, tag
   moves (immutable tags), non-fast-forward branch updates, and pushes whose
   gate is not green.
4. `GUARDRAILS.md` — the three-layer protection contract (gate / hook /
   server-side), documented-RED policy, branch+tag policy (backup/* branches
   are frozen incident evidence), secrets discipline, and §operator rules
   binding AI agents (no force-push/rewrite/--no-verify/tag deletion, no gate
   weakening, sha256-equality sources, scope discipline, journal mandate,
   stop-and-surface escalation).
5. `BENCHMARK.md` — the measured baseline table (757 questions, 41 sessions,
   48 e2e, 33 pagebreak) and the next-benchmark procedure (new tag + release).
6. AGENTS.md §9 points every agent at GUARDRAILS.md as binding.
7. Push: `main` fast-forward `40b82de` → benchmark state; annotated tag
   `benchmark/v1` on the guardrail commit; GitHub Release "Benchmark v1"
   published (id 479439896). Branch protection + tag ruleset NOT applied:
   the PAT lacks `Administration: write` (API 403) — exact UI/API steps are
   recorded in GUARDRAILS.md §7 as the pending owner action.

**Left open.** (1) Rotate the PAT used for this push (pasted in chat =
assumed exposed). (2) Apply server-side enforcement — branch protection on
`main` + `benchmark/*` tag ruleset (GUARDRAILS.md §7; needs an
Administration-scoped token or 3 minutes in the UI). (3) CI (GitHub Actions)
deliberately not added: without a lockfile the runner's npm install could
drift from the local accepted tree — the pre-push hook is the enforcement for
now; reconsider CI when package-lock.json lands.

---

## 2026-12-12 — D20: Unit 2 2019-2021 audited leaf-by-leaf (157 leaves, 0 mismatches); LEFT-anchored word labels + the 2019 shifted-font decode in the counter

**Commission.** "Now do for 2019 , 2020 , 2021 unit 2 papers." — completes
the WPH12 measurement: wph12-2019-jun, 2020-{jan,oct}, 2021-{jan,jun,oct}
(wph12-2019-oct stays out of scope — QP unobtainable, D17). These are the
exact sessions D19 reverted because no counter covered them.

**Done.**
1. Re-staged the six sessions' QP+MS (scoped sweep
   `fetch_sources_u2_1921.py`, sha256-with-manifest acceptance), rebuilt
   them with the current engine, reconciled leaf-by-leaf with the canonical
   counter (`count_dotted_lines_u2_1921.py`).
2. Three real defects surfaced and were fixed with corpus scans:
   - WORD LABELS: wph12-2021-jan Q12 prints `Position A.......` /
     `Position B.......` — label at the LEFT gutter (x0=42.5), dots to the
     right edge, no '='. `isLabelLine` could not admit the two-token shape,
     so the site printed them as body prose. New admission
     `^[A-Z][a-z]{2,20} [A-Z]$` (second token a single capital letter, so
     'Diagram 2' can never match — corpus scan `scan_word_labels.py`) plus
     the explicit `left` geometry in BOTH renderers: word labels draw at the
     gutter with dots after. Measured against the booklets: 'Position A'
     x0=42.5 (2021-jan p8), 'Advantage' x0=42.4 (wph01-2018-jan p11) — the
     D12 single-word lines had been drawn right-anchored like 'X =' labels;
     corrected for both.
   - The counter needed the 2019 SHIFTED-FONT decode (mirroring spans.py's
     SHIFT_HIGH / decode_shifted_span / ITALIC_MATH_MAP, font-scoped): the
     June-2019 QP prints whole rows in a shifted subset (char = real − 29,
     space=\x03, '='=\x20) and maps italic θ/ε to stray codepoints. Without
     it the counter could not find the shifted '(i)' leaf label (Q15(c)(i)
     framed as one 18-row zone), the shifted Q16 gutter number (Q16 was
     never audited — now 25 leaves vs 22), and the θ/ε label texts compared
     as 'ș'/'İ'.
   - Propagation: the rebuild applied the D19 artifact guard and restored
     `Reading on voltmeter =` (2021-jun Q12); D18's DATA_RE/flow fixes
     restored `θ =` / `ε =` (2019-jun Q18/Q19) — verified against source
     rows before the golden update.
3. Docs: D20 appended to DECISIONS.md; this entry.

**Evidence.** counter 0 mismatches / 157 leaves (count AND label text; one
benign framing note, 2021-oct Q15(a) — '(a)' shares the question-number
row, same class as the D19 note). Planner probe "u1921": 137/137; all other
probes still 0 (110 + 216 + 143 + 132). Golden re-frozen 757 — 52 records
drifted (exactly the six sessions), line-level review ZERO removed lines;
seed 757; gate:e2e 48 green; gate:pagebreak 33 green; tsc clean in app
scope. Own eyes on the export: 2021-jan Q12 'Position A'/'Position B' at
the left gutter (labels travel with the final rows under F2); 2019-jun
Q15(c)(i) decoded '(i) In normal daylight…' + 'resistance of fixed resistor
= 8.00 kΩ' + 5 rows + `Power =`; Q18(c) 4 rows + `θ =`; Q19(b) 8 rows +
`ε =` + `r =`; 2021-jun Q12(b) 5 rows + `Reading on voltmeter =`; 2019-jun
Q16 'In 1857, Heinrich Geissler…' + `Photon energy = eV` — page-for-page
with the real booklets.

**Left open.** Push needs a fresh PAT. wph12-2019-oct remains legacy
(pre-D15, golden-verified) pending its withdrawn QP source. Mid-session the
sandbox recycled the staged sources again (INC-002); the full re-staging
sweep was re-run before the final counter suite.

---

## 2026-12-12 — D19: Unit 2 2022/23 audited leaf-by-leaf (159 leaves, 0 mismatches); subscript label rows + the 'Reading' artifact prefix

**Commission.** "Now let's do this for 2022 to 2023 unit 2." — the D16/D17/
D18 measurement audit extended to the six wph12-2022/2023 sessions.

**Done.**
1. Staged the six sessions' QP+MS with the scoped sweep
   (`fetch_sources_u2_2223.py`, wrapper over the canonical
   `fetch_sources_all.py`), sha256-equality acceptance against the manifest.
2. Baseline counter (`count_dotted_lines_u2_2223.py`, same canonical counter,
   session list swapped): all six banks were pre-D15 — 0/159 `answerRows`,
   so every answer space was still marks-proportional.
3. Rebuilt the six sessions with the current engine, reconciled leaf-by-leaf.
   Three real defects surfaced and were fixed with corpus scans:
   - `isLabelLine` could not match subscript-marked labels `v_{p} =`,
     `θ_{2} =` (charset lacked `_{}`/`^{}`, final-char guard rejected `}`).
     Fixed in pdf.ts + paper-text.ts + probe + counter mirror; label rows are
     now DRAWN AS RUNS in both renderers so the subscript prints (first render
     showed literal `v_{p} =` — caught by looking at the page, not the logs).
   - `_DUAL_SEG_RE` had the same gap, so `v_{p} =` failed flow.py's
     answer-label guard and was dropped as DROP[inside] into the equation
     figure (2022-jun Q14(i) lost one of its two label rows). Charset widened.
   - `is_artifact_row` ate `Reading on voltmeter = ......` because the row
     starts with the artifact prefix "Reading" (2023-oct Q13(ii)). Answer-
     label rows now short-circuit the artifact filter.
   - Propagation: rebuilding wph11-2024-oct applied D18's DATA_RE fix and
     restored `W = 580 N` (Q13) with the figure re-cropped.
4. Scope guard: the full rebuild also re-measured nine pre-D15 sessions with
   no counter coverage (wph01-2018 ×3, wph12-2019/2021 ×6). Reverted those
   banks + manifest entries to HEAD — unverified answer-space changes do not
   ship. Known gap for the next U2 expansion: wph12-2021-jan Q12 prints
   `Position A =` / `Position B =` label rows the bank lacks (6+2L vs 6+0L).
5. Docs: D19 appended to DECISIONS.md; this entry.

**Evidence.** counter 0 mismatches / 159 leaves (count AND label text);
planner probe "u2223" 132/132; regressions 110/110 (2024/25 U1), 216/216
(2021-23 U1), 143/143 (2024/25 U2). Golden re-frozen 757 questions — 51
records drifted, line-level review found ZERO removed lines (only added
label rows `v_{p} =`, `Total resistance =`, `ε =` ×2,
`Reading on voltmeter =`, `W = 580 N`, plus answerRows on every leaf and 3
U1 keepLines metadata records). Seed 757. gate:e2e 48 green;
gate:pagebreak 33 green; tsc clean in app scope (skills/ noise pre-existing).
Own eyes on the export: 2022-jun Q14(i) 6 rows + `v_p =` + `v_s =`;
2022-oct Q18(a) 3 rows + `θ_2 =`; 2023-oct Q13(a) 5 + `Thickness of layer
of carbon =`, (b)(i) 5 + `Internal resistance =`, (b)(ii) 2 + `Reading on
voltmeter =`; 2022-jan Q15(b)(i) graph + 9 rows + `Total mass of hanging
masses =` — all page-for-page with the real booklets.

**Left open.** Push needs a fresh PAT (commits local). The 2019-2021 U2
banks remain pre-D15 by choice (no counter coverage yet); wph12-2021-jan
Q12's missing `Position A/B` label rows are the first known defect there.
The two 2019-oct QPs stay unobtainable (doctor RED on those two srcQp
entries only).

---

## 2026-12-12 — D18: Unit 2 2024/25 audited leaf-by-leaf (167 leaves, 0 mismatches); measured-zero spaces are blank paper

**Commission.** "Alright. Let's do the same for 2024 and 2025 unit 2
papers. Take your time. Be cautious." — the D16/D17 measurement audit
extended to the six wph12-2024/2025 sessions.

**Found.** The six U2 2024/25 banks were pre-D15 legacy extractions: ZERO
`answerRows` anywhere (167 leaves), so every U2 answer space was still
marks-proportional — exactly what D15/D16 abolished for U1. Four real
defects fixed, each corpus-scanned before touching shared code: (1)
`isLabelLine` admitted no `.` so the booklet's `e.m.f. = ......` dotted
label row (wph12-2024-jan Q14(c)(i)) rendered as prose — dot-abbreviation
admission, scan says exactly one leaf changes; (2) the counter's
`LABEL_RES` lacked `(e)` (wph12-2024-oct Q19 — bank was already correct);
(3) the D13 page-foot stretch printed 3 INVENTED dotted rows on
measured-zero drawing paper (Q14(b) "Draw a circuit diagram") —
`answerSpaceSpec` now resolves blank = D14 phrasing OR measured 0 and
`stretchAnswerTails` grows blank blocks clean (also repairs 25 U1
measured-0 leaves the D14 phrasing rule never matched); (4) `flow.py
DATA_RE` missed bare-symbol/Greek data lines so `λ = 1.8 × 10⁻¹¹ m` was
absorbed (its crop swallowed the prose above → prose double-rendered on
the LIVE site) and `l = 0.85 m` vanished — Greek + `{0,60}` fix, both
lines restored by rebuild with crops ending at the figure.

**Done.** Sources re-staged hash-verified after the recycle (scoped
`fetch_sources_u2_2425.py` wrapper first, then the full corpus sweep; the
two Oct-2019 QPs stay unobtainable — doctor red on exactly those two, per
D17). Six scoped rebuilds with the current engine; counter wrapper
`count_dotted_lines_u2_2425.py`; probe extended with argv "u2". Golden
re-frozen (51 written records, then 3 after the DATA_RE fix), DB re-seeded
(757).

**Evidence.** counter 0 mismatches over the six U2 sessions (167 leaves,
count AND label-text level); U1 counters unchanged (14 sessions still 0);
probe 143/143 u2 + 110/110 + 216/216 U1; seed 757; gate:e2e 48;
gate:pagebreak 33; tsc clean in app scope. Verify export inspected
page-by-page: e.m.f./Internal-resistance double label rows, blank circuit-
diagram paper, Q19(d)/(e) 7+1L boundary, `l = 0.85 m` + `μ =`, λ line once,
`Resistance of resistor X =` / `Power =` — all booklet-faithful.

**Left open.** Unit 2 older sessions (2019-2023 U2) still carry legacy
marks-proportional answer spaces — the D18 measurement method applies to
them verbatim when commissioned. Unit 2 MCQ visuals deferred earlier
remain deferred.

---

## 2026-12-11 (later) — D17: 2021-2023 U1 audited leaf-by-leaf (268 leaves, 0 mismatches); stacked-fraction label rule

**Commission.** "Now do this for 2021 to 2023 unit 1 papers. Don't make
mistakes. Be cautious and consistent." — the D16 measurement audit extended
to the nine wph11-2021..2023 sessions.

**Found.** Two real bank defects (both the D16 strip_dots Greek bug living
in pre-D16 banks the scoped D16 rebuild never touched): 2021-jan Q17(b)
missing `θ =` (booklet: 12 rows + 2 label rows), 2021-jun Q18(iii) missing
`η =` (booklet: 4 rows + label). One modeling gap: 2023-jun Q11's printed
stacked-fraction answer label (`v_M` over `v_E` with `= ......` on the
mid-baseline) was flattened to two prose lines printed before the marks
line — the booklet's sixth dotted row did not exist on the site.

**Done.** Sources re-staged first (recycle had wiped pipeline/sources/
again): 2021-23 QPs+MSs hash-verified vs manifest (`fetch_qp_2123.py`,
June-2021 MS needed a two-year publication window; 2024/25 sources also
restaged) then ALL remaining registry sessions (`fetch_sources_all.py`).
Counter hardened (leading space before `*15`, standalone gutter numbers of
2021-oct/2022-jun, TAIL-walk bank label mirror). Scoped rebuilds: 6/9
byte-identical, 2021-jan/jun restored their Greek labels, 2023-jun gained
the new `_merge_fraction_label_tails` rule (`vM/vE =`) with isLabelLine
admitting `/` (zero corpus-wide false positives). Golden updated for
exactly the three intended leaves; DB re-seeded (757). The two October-
2019 QPs (wph11, wph12) are unobtainable (Pearson secure-only, PMT copies
hash-differ, Wayback CDX down) — doctor red on exactly those two entries;
never stage a non-matching substitute.

**Evidence.** counter 0 mismatches, 14 sessions / 395 leaves (2021-25);
planner probe 110/110 + 216/216; golden/seed/gate:e2e 48/gate:pagebreak 33
green; tsc clean (app scope; the sandbox's own skills/ folder noise is
pre-existing); doctor red ONLY on the two withdrawn-Oct-2019 srcQp
entries. Own eyes on the verify export
(download/d16-2123-verify-paper.pdf): all four touched leaves render
row-for-row with the real booklets.

**Left open.** Push needs a fresh PAT (commits are local). Unit 2 papers
are NOT covered by the counter yet (the teacher scopes U1 first).

---

## 2026-12-11 — D16: dotted lines are measured, not marks-proportional; 2024/25 U1 audited leaf-by-leaf, two extraction bugs fixed

**Commission.** The teacher rejected marks-proportional answer spaces ("2
marks does not always mean 4 dotted lines", "we aren't supposed to be like AP
engine … one mark=2 dotted lines and that's NOT what we ought to be doing")
and ordered a precise per-question audit: "Go through 2024 and 2025 new spec
unit 1 papers and assign number dotted lines for each question precisely …
count the dotted lines and input in our site."

**Found.** The design was already measured (D15: payload `answerRows` =
plain dotted rows counted in the source QP; `X =` label lines ride the
leaf's lines; the 2×marks rule is only the unmeasured-extraction fallback)
and every WPH11 session 2019-2025 in the bank carries measurements — the
complaint's premise was about the FALLBACK path, not the shipped sizing.
But the audit found two real extraction defects that silently deleted
answer-label lines:
1. `qp.py strip_dots` treated a Greek-only residue (`θ = `) as punctuation
   junk → 2024-jan Q18(ii) lost its `θ = ......` row (rendered 7 rows +
   `F =`, missing the second label).
2. `flow.py classify_leak` nearlabel rule absorbed short no-value lines
   near figures → 2025-jan Q17(a) lost `Strain = ......` under the
   stress-strain graph, and the graph crop was widened to swallow the
   printed row (double-render risk fixed with the line restored).

**Done.** Independent counter `scripts/count_dotted_lines_2425.py` (own
detection, no engine code): 127 leaves across the five 2024/25 sessions
reconcile with bank+DB at count AND label-text level — 0 mismatches. Engine
fixes above; scoped rebuild of the five sessions (`build.py <sessions>`;
`load_registry` validates only selected sessions now); golden +2 records;
DB re-seeded (757). End-to-end probe `scripts/probe_answer_rows_2425.ts`:
the LIVE planner renders 110/110 dotted answer spaces exactly as the source
prints them (17 leaves are answerArea drawing parts — figure spaces, no
dots). Sources re-staged for the five sessions after the INC-003 recycle
(`fetch_wph11_2425.py`).

**Evidence.** doctor/build(5 sessions PASS)/golden/seed/gate:e2e 48/
gate:pagebreak 33 green; tsc clean in app scope. Own eyes: p28/p10 renders
of 2024-jan confirm 7 rows + `F =` + `θ =`, and Q12(a) 3 marks → 6 rows vs
Q12(b) 2 marks → 3 rows + `D =` — visibly not marks-proportional, matching
the real booklet. Open: WPH01/2018 extractions remain unmeasured (fallback
rule); other-unit sessions not re-audited by this counter.

---

## 2026-12-10 — Page breaks fixed for good: D11 keep-together restored, D13 elastic answer spaces, D14 blank drawing spaces

**Commission.** The teacher rejected the D12 continuous-flow export
(12-question WPH11/01 topical paper, 28 pp): eight places spread parts over
two pages — near-blank spill pages (pp. 5, 9, 17, 24, 26), parent intros
stranded from their figure/table (pp. 7→8, 22→23), Q8(a) split by the
first-leaf rider. Then: "we are also wasting some space at the bottom unlike
edexcel … fix this for good … tackle this efficiently, you can't fix it
question by question. For now, let's only focus on unit 1 written
questions." Follow-up screenshots (kite Q16 vs the real P70968A pp. 18/19)
pinned the remaining defect: our scale-drawing parts printed dotted rows
where the real booklet leaves clean drawing paper.

**Done (three decisions, all bank-independent — no data change):**
1. D12 reversed (see DECISIONS D12): `DEFAULT_PART_FLOW = "keep"`, the
   first-leaf-rider exception deleted from BOTH paginators, the gate
   rewritten to assert unit atomicity (run + answers + glued first subpart
   whole on one page, paginators' own `partUnitNeed` criterion, no
   exemptions) with the rider regression inverted.
2. D13 elastic answer spaces (see DECISIONS D13): `minSlots`/`maxSlots`
   bounds on every answer block in both planners, shrink-to-fit trims rows
   (floor 1.5 rows/mark) to keep a part on one page, `stretchAnswerTails`
   fills the page foot (cap 3 rows/mark) — the real booklet's full-page look.
3. D14 blank drawing spaces (see DECISIONS D14): `isDrawingSpace` (7 U1
   parts) suppresses bare dot rows in both engines; the foot label keeps its
   dotted segment.

**Evidence.** verify chain GREEN end to end: doctor PASS; build ALL SESSIONS
PASS (41 sessions, sources re-staged 76/76 + wph01 6/6 after the INC-002
recycle); GOLDEN OK (757 byte-identical — D13/D14 touch no bank data); seed
757/QA-0-fails; gate_e2e 48 checks; gate:pagebreak 29 checks (unit
atomicity both engines + FILL armed + negative/arming controls). tsc clean.
Own eyes: the kite question (wph11-2022-jun-Q16, the teacher's screenshot
subject) exported — (a) full-page BLANK drawing space + "Tension =" at the
foot, (b) whole on the next page, 10 rows + total: the real P70968A p18/19
layout; wph11-2019-jan Q15(a) blank over its grid; live canvas walked in
agent-browser on a fresh 12-question build (24 pp) — MCQ flow, table cells,
fractions, fresh-page written questions, rows filling to the foot, closures
whole. The dev server (port 3000) serves the new code; the teacher's next
build picks it up.

**Noted, not fixed (no repro on current code).** The rejected PDF's cover
printed TOTAL MARKS 204 while its 12 questions sum to 113 (and its TIME,
3 h 50 min, matches 113 × 2 min/mark) — the current export derives both
from the same `questions.reduce`, so the artifact cannot be produced by
this tree; if a wrong cover total ever reappears, re-derive from a fresh
export with known ids.

**Left open.** Unit 2 (WPH12) inherits every rule here (code-level), but the
teacher asked for a U2-specific audit pass LATER ("We'll fix unit 2 after
this but not now"). The D12 "continuous" switch stays available but
undocumented in the UI. Push needs a fresh PAT (commits are local).


---

## 2026-12-09 — D11 page-break refinement: subpart-granularity keep-together; sources re-staged (INC-002 repeat); 2018-2019 U1 work committed+pushed

**Commission.** "We need to tweak our page breaks a little bit. Parts of the
same question can start on same page if there's sufficient space. So part
b(i) can start in same page as part a but other shift to next page due to
lack of space. Please let's get this right." — supplied with real-paper
evidence (WPH11 Jan 2020 P60480A Q18: p20 holds (a)+(b)(i), p21 opens
(b)(ii); topical reprint P66393A). Also re-sent: "Push them get 2018-2019
questions for unit 1" (PAT in-chat; one-shot push URL, never stored).

**Context found.** The 2026-12-08 session had finished WPH11-2019 +
WPH01-2018 onboarding (757 questions) but left it UNCOMMITTED when context
ran out; a further sandbox recycle had again wiped untracked
pipeline/sources/ (INC-002 repeat). DB/banks/registry in-tree were intact.

**Done.**
1. D11 — the part-unit granularity change (see docs/DECISIONS.md D11):
   `part-units.ts` extent = own run + own answers + FIRST subpart's unit
   (recursive); later subparts are their own units and may open the next
   page; `partUnitEnd` exported so gate+probe walk the identical extent.
   Both paginators unchanged at the insertion point (one helper, no drift).
   gate/probe scripts updated to the same extent (verify_page_breaks,
   probe_part_units) + new evidence probe scripts/probe_subpart_flow.ts.
2. Sources re-staged: fetch_sources_wph01.py 6/6 + fetch_sources_all.py
   76/76 sha==manifest (0 drift).
3. Site walkthrough (dev server): sidebar papers WPH11 354 / WPH12 349 /
   WPH01 54; legacy cards carry topics; drafts; live paper; QP+MS exports;
   no console errors.

**Evidence.** The teacher's own example, wph11-2020-jan Q18, verified in
BOTH engines: live HTML paper puts (a)+(b)intro+(b)(i) on page 5 and
(b)(ii)+(b)(iii)+closure on page 6; the exported PDF (pdftotext page map)
shows the same split on its pages 5/6. Bank-wide probe: 0 glued-head
strays (fitting units), 104 parents now flow across pages at subpart
boundaries (was 0 under D10). Full chain green: doctor PASS; build ALL
SESSIONS PASS; GOLDEN OK (757 byte-identical); seed 757/QA-0-fails;
gate_e2e 48 checks; gate:pagebreak 21 checks (incl. negative controls:
renamed-runs pagination reproduces shared-page parts; brk-less plan
reproduces question-sharing). tsc clean (app code). WPH01 export carries
the legacy formula sheet (Pressure row, v=u+at lead; no Boltzmann/Coulomb/
Stefan/momentum/moment rows). Nothing published — dev server only.

**Left open.** WPH01 2019 (legacy final sittings) if the user wants the
legacy paper extended past 2018. The 2 WPH12 'Work, energy & power' label
notes from the previous pass remain deliberate.

---
## 2026-12-08 — Push (PAT); Unit 1 backfill: WPH11 2019 finished + WPH01 2018 (legacy spec) onboarded

**Commission.** "Push them. Get 2018-2019 questions for unit 1." (PAT provided
in-chat; used for a one-shot push URL, never stored.)

**Push.** 833 mode-only phantoms restored to 644 (INC-002 rule 3), tree
cleaned, 5 local commits pushed: `35caf5e..4e7f8d0 main -> main`.

**Scope established from the sources.** WPH11 (2018 spec) has NO 2018 paper —
first teaching Sept 2018, first exam Jan 2019 (Pearson's Algolia index, per
`scripts/probe_2019_index.py`). So: 2019 = finish the three already-banked
WPH11 sessions (jan/jun/oct existed in `pipeline/bank/` + registry but were
never seeded — oct had 3 QA fails, jan/jun were built after the last seed);
2018 = the legacy-spec WPH01 'Physics on the Go' papers (Jan/Jun/Oct 2018,
all found on the public index under `.../2013/Exam materials/`).

**WPH11 2019 finishing.**
- Sources re-staged 76/76 sha-verified (`fetch_sources_all.py`).
- oct QA fails root-caused and fixed at engine level:
  - MS row labels '15(b) (i)' — `_cell_label` now retries whitespace-stripped
    (2019 sheets space the letter/roman groups);
  - wrapped labels '15(b)' + '(ii)' — `_merge_wrapped_labels` now merges a
    bare-roman fragment row into the preceding complete-label row;
  - QP Q17(a)(iii): the custom font glues the answer line's '=' at the head
    of the next span ('= (iii) The equation…'), so SUB_RE never fired and the
    whole subpart fused into a(ii) — `_parse_parts` now drops the artifact
    and starts the subpart at the label; coverage matcher mirrors it.
  Result: Q15 MS rows 5+4+3+4=16 with correct labels; Q17 1+2+2+4+3=12.
- MCQ AUDIT (new check, run per session): every parsed correct-answer letter
  compared against the MS text. Found and fixed TWO silent-wrong classes:
  - 2018-legacy jun layout: answer line is the FIRST line of each ruled band
    with the number cell vertically CENTRED — the parser attached answers to
    the previous question (7 of 10 jun answers wrong/missing, QA-blind).
    Fix: `_band_rules` + band re-anchoring in `parse_ms` (label mid-band ⇒
    the band's first row starts the question). All 30 WPH01 MCQs + 30 WPH11
    2019 MCQs now audit clean against the real mark schemes.
  - 'The only incorrect answer is D' (negative stems) + fused 'correctanswer'
    spans — CORRECT_ANSWER_RE extended (space-tolerant, neg-stem phrase).
- Topics human-verified question-by-question for all 6 new sessions (53 +
  54 entries in `topics_verified.json`; drift warnings reviewed).

**WPH01 2018 onboarding (per ONBOARDING §2, data-first).**
- Sources staged content-verified (`fetch_sources_wph01.py`): series line +
  WPH01 + no PMT + 80 marks per QP; MS candidates disambiguated BY CONTENT
  (msc/rms dates do not map to sessions: 'rms_20190124' is the Oct-2018 MS).
- Registry: paper WPH01/01 (`spec: "2013"`, unitLabel 'Unit 1 · Physics on
  the Go (legacy spec)', pubCode P51629A) + sessions wph01-2018-jan/jun/oct.
  Doctor gate evolved: papers unique per subject+unit+**spec** (WPH01 and
  WPH11 are both Physics Unit 1 by design; unmarked papers still collide).
- Formula sheet: legacy sheet transcribed from the real Jan-2018 booklet
  (P51629A p24) — 7 constants + legacy Unit 1 block (no momentum/moment/
  power/efficiency; a Pressure row the 2018 spec dropped; inline-solidus
  ratios) as `physics-unit1-legacy` in pdf.ts + mirrored in formulae-data.ts.
- 54 questions banked; QA gates green (17/19/18 questions, 80 marks each).

**Figure pipeline (one targeted fix, golden-arbitrated).** The 2018-oct
guitar question's two photo crops overlapped: the axis-label absorb re-claims
a shared annotation band ('rotating cylinder' sits between the photos), the
guitar crop straddled the headstock's arrow by 1.9pt → containment FAIL, and
the rendered paper would print the annotation twice. First attempt (skip
labels inside sibling regions) broke wph12-2022-jan Q14 golden — the
double-grab is LOAD-BEARING there (it merges three sparse diagram regions).
Final fix: `figures.deoverlap_finalized` — after finalize, a later crop that
overlaps an earlier one is trimmed ALONG THE MINIMUM-AREA EDGE, only when
every text line in the stripped band is already inside the earlier crop.
wph12-2022-jan rebuilt byte-identical to golden; oct guitar crops merge into
one faithful figure block [169→519] (as the booklet prints it).

**INC-002 addendum.** Pearson's CDN serves MULTIPLE REVISIONS under the same
exam-materials name family: wph11-2021-jun/ms came back as `msc_20210517`
(sha eb4a49e6) instead of the accepted `rms_20210604` (5e55e703) — different
vector geometry, parses with different fraction crops (golden caught 3
drifted questions). Original bytes restored from `WPH11_01_rms_20210604.pdf`;
`fetch_sources_all.py` now hunts an EXACT sha match across ALL candidates
before accepting any content-OK drift.

**Evidence.** doctor PASSED (0 warnings); build ALL SESSIONS PASS; MCQ
audits 60/60 match; tsc clean (app code); golden/seed/gates — see final
chain run below. Nothing published — dev server only.

**Left open.** WPH01 2019 (jan/jun, legacy final sittings) exist on the
index if the user wants the legacy paper extended past 2018. The 2 WPH12
'Work, energy & power' labels from the previous pass remain deliberate.

---

## 2026-12-08 — Extensive test & review pass; ReplacePicker zero-result fix; sources re-staged after sandbox recycle

**Commission.** "Extensively test and review the site. Go through everything."
(Continuing the session after the pagination commissions D9/D10 — this pass
is the review-and-polish phase the commissions asked for.)

**Environment found.** Sandbox recycle had wiped the untracked
`pipeline/sources/` (70 PDFs) AND `node_modules` survived but the DB was
stale. Doctor gate red on all 35 sessions (environmental — see DECISIONS
INC-002 for the full re-staging story). Bank JSONs in git were intact.

**Source re-staging (pre-condition for the full chain).** 67/70 files restored
with PROOF of identity (sha256 match against the manifest's recorded source
hashes): proven per-era fetch scripts + new Algolia-discovery fetcher
(`scripts/fetch_wph11_2425.py`, all 10 WPH11 2024-2025 files byte-identical)
+ COVID-era sweeps (`fetch_sources_recover.py`, `fetch_sources_sweep.py`;
`_msc_` naming and April-2021 exam dates were the missing keys). The 3 files
Pearson no longer serves under original bytes (wph12-2021-jan/ms,
wph12-2021-jun/qp+ms) staged content-verified and arbitrated by golden: jun
QP parses to identical text (figure bytes only), jan MS differs in ONE QWC
levels-grid string — reviewed, accepted, golden updated with explicit intent
(+4 jun figure crops, visually compared old vs new: identical photos,
re-encoded). `pipeline/engine/build.py` twice: "ALL SESSIONS PASS".

**ReplacePicker fix (the one real defect found).** The picker initialised its
topic filter to the slot question's topic; when that topic names zero OTHER
pool questions (a rare topic, or a draft that survived a paper switch), the
`<select>` value sat outside its own option list — the UI displayed "All
topics" while the filter matched nothing, showing "Nothing matches here" on
an open picker with no search. Reproduced live (WPH12 slot with topic "Work,
energy & power" — 2 banked WPH12 questions carry that label, only one was in
the slot; the picker opened empty). Fix: clamp to `effTopic` (fall back to
"All topics" when the slot's topic has no candidates; "Best match" sort still
leads with same-topic). Verified live: picker now opens to 337 candidates on
WPH12, place-here + undo/redo cycle clean. Note recorded: those 2 WPH12
"Work, energy & power" labels (watt-units MCQs) are the verifier's deliberate
choice — left untouched (labels are data; no evidence of error).

**Browser review (agent-browser on dev server, nothing published).**
- Home/filter rail: unit pills, session grid, year combos, topic tree with
  subtopic counts, difficulty/kind chips — all render and filter; bank search
  ("standing wave" → 19 sessions · 42 questions) with inline figures.
- Paper build (WPH11 + WPH12): Shuffle & build with Full Coverage and
  Hardest-first distribution; target slider −/+; compose panel expands.
- **Pagination re-verified live on THREE builds** (WPH11 12q/14pp, WPH12
  12q/16pp incl. QWC *(b) part, WPH12 13q/15pp): structural DOM walk of every
  `.qpp-page` — zero straddles, every "(N)" marks line keeps answer rows
  below it on the same page, every part lands whole; page-text map shows each
  written question opening fresh (D9) and Section B hosting the first written
  question. QWC asterisk visually confirmed on the *(b) opener (gutter-hung,
  label tab unmoved).
- Live↔export identity: /api/export GET for the browser-built topical paper
  → 14 pages, per-page text matches the live canvas page-for-page (both
  engines D9/D10 green).
- MS view: guidance page + marking table render faithful (correct-answer +
  distractor rows + "(1)" column); MS PDF subview 8 pages, QP PDF subview 14
  canvases = live count.
- Draft operations: move-down, empty-slot, undo/redo cycle, ReplacePicker
  place-here — all re-paginate live with 0 straddle issues after each op.
- Paper studio: font switch (Times↔Arial — re-paginates 28↔27 pages, metrics
  legitimately differ), cover style, exam chrome, section totals, extraPages
  =2 via API (5→7 pages), org prints on cover, watermark "DRAFT" visually
  confirmed on every page (pdftotext misses rotated text — check by render).
- Themes: Midnight/Dune/Daylight — paper replica stays white in dark chrome.
- Console: zero errors/warnings across all views (dev-mode notices only).

**Gates (final state).** `npx tsc --noEmit` clean for app code. Chain green
in one invocation: doctor PASSED (0 warnings) → build ALL SESSIONS PASS →
GOLDEN OK (650 byte-identical, 3 reviewed hashes updated) → seed 650 →
GATE PASSED (42 checks) → PAGE-BREAK GATE PASSED (21 checks incl. negative
controls). Commit hygiene: the rebuild rewrote 797 PNGs — byte-compared
against HEAD: 793 content-identical mode-only phantoms (index 100755 vs
umask 644) restored, only the 4 real jun crops kept (INC-002 rule 3).

**Left open.** Push needs the user's PAT (not in this session). The 2 WPH12
"Work, energy & power" labels — revisit only if the user wants units questions
elsewhere. WPH12 backfill shelved as before. The MS table flow stays
continuous (real Edexcel MS style) — out of scope.

---

## 2026-12-08 — Part keep-together (P10): parts land whole or open fresh; gate extended

**Commission.** "Even parts of a question (like part a,b,c etc) should not
start in a page if the entirety of it can not fit. The best way you can
understand everything is if you look up an actual past paper. … After you
are done, please test and review the site. Polish up all flaws … Make sure
our formatting and layout or anything is not changed or compromised."

**Done.**
1. Studied the real Jan-2023 WPH11/01 booklet at part boundaries (upload/
   wph11-01-que-20230111.pdf): real papers START parts at page bottoms and
   split answer rows after two lines — F1–F5 already model that faithfully,
   so P10 is a deliberate second divergence (recorded as DECISIONS D10):
   a part unit (text+figures+marks+answer+subparts, closure when final)
   may begin on a page only if the whole unit fits there, else it opens
   fresh; oversize units (8% of the bank) open fresh and flow, with each
   subpart re-applying the test. No layout/formatting constant was touched
   — the policy is pure pagination, both renderers keep identical geometry.
2. `src/lib/part-units.ts` — one helper for BOTH paginators computing the
   exact minimum page space to place a part unit whole (max of the
   paginators' own internal placement checkpoints over the unit subtree:
   run openers' h+needAfter, answers' h+closure reserve). `y >= need`
   provably cannot flush/split inside (checkpoint construction); `y < need`
   flushes. Identical insertion in `paginate.ts` and `pdf.ts` `paginate` —
   the two engines cannot drift.
3. `BuildOptions.exposePlan` (gate-only observability, no behaviour change)
   lets the gate structurally re-check the export engine's OWN paginated
   pages. Bank-wide probe `scripts/probe_part_units.ts`: 920 part units,
   0 violations with P10, 152 without (the old defect class, now proven
   real and pervasive), +7.9% content pages.
4. Gate extended to 21 checks: P1b part invariant on the live plan;
   P1b-negative (part runs renamed — P10 off, atomicity on — must fire,
   aggregate); P2b part invariant on the real export plan + synthetic split
   arming control; D9 checks unchanged and still green.

**Evidence.** `npx tsc --noEmit` clean for app code (skills/ errors
pre-existing). Chain green: bank golden "650 questions byte-identical",
seed "Seeded 650 questions", "GATE PASSED — 42 checks green",
"PAGE-BREAK GATE PASSED — 21 checks green (incl. negative controls)".
(doctor/bank-build fail only on missing untracked pipeline/sources PDFs
lost to a sandbox recycle — environmental, bank content unaffected, golden
proves it.) Browser run (agent-browser on the dev server): 5 written
questions → 17 pages; DOM walk of every `.qpp-page` shows every part's
label + (N) + answer rows on ONE page, 0 straddles (Q16 (b)(i) p8 → (ii)
opens p9 whole; Q18 (a)(b) share p13, (c)(i) p14, (ii) p15); QWC "*(a)"
intact; Sans face re-check 0 problems; MS view, PDF subview (17 = 17),
Export dropdown + GET /api/export (200, 17 pages, label map identical to
the canvas), add→remove re-pagination — zero console/page errors.

**Left open.** Pushing to GitHub needs the user's PAT again (not in this
session). WPH12 backfill still shelved. The MS table flow (real Edexcel MS
style) stays continuous — out of scope of the commission.

---

## 2026-12-08 — Fresh page per written question; gate:pagebreak added to the chain

**Commission.** "Another question should not start in the same page where a
question ends. For instance, question 16 should not start in the same as the
one where question 15 ends. Implement this but after much thought and
consideration. Don't mess up."

**Done.**
1. Traced the pipeline: the paper is a block flow paginated by the F1–F5
   rules in TWO engines — `paginateBlocks` (live canvas, measured heights)
   and `paginate` inside `pdf.ts` (export, formula heights). The page break
   therefore belongs in the block ASSEMBLY, not CSS: the engine's own
   `{kind:"brk"}` block (the unconditional flush that already opened Section
   B on a fresh page) is inserted between consecutive written questions in
   `qp-plan.ts planQpSections` and in `pdf.ts buildPaper` — identical code,
   identical comment, so the two renderers cannot drift. Scope decided
   deliberately (recorded as DECISIONS D9): MCQs keep the real booklet's
   flowing Section A; the first written question shares the SECTION B
   header's page; totals ride the last question's page; flow INSIDE a long
   question is untouched.
2. New gate `scripts/verify_page_breaks.ts` (`npm run gate:pagebreak`, now
   part of `verify:all`): (P1) plans the live canvas sequence for real DB
   sessions and the topical mixed draft and asserts no page holds a written
   question's closure and the next written question's opener; (P2) builds
   the real exported PDFs with `buildPaperWithAudit` and re-checks the
   invariant on pdftotext-per-page text (stem regex handles per-page column
   padding, the QWC lone-number line, and the left-edge even-page footer
   inside a two-line footer zone); (P1-negative) strips the brks and MUST
   reproduce the old behaviour — 8/5/3 violations fired, proving the check
   is armed. Harness bugs found and fixed en route: unbounded `\s*` after
   the leading-space bound (matched right-aligned footers) and a capture
   group shift that nulled every stem match.
3. Wired into `verify:all` after gate:e2e; documented in
   `pipeline/ONBOARDING.md` §4 and `docs/DECISIONS.md` D9.

**Evidence.** `npx tsc --noEmit` clean for app code. `verify:all` chain
green: doctor PASSED (0 warnings), bank build "ALL SESSIONS PASS", "GOLDEN
OK — 650 questions byte-identical", seed "Seeded 650 questions" (QA 0 fails),
"GATE PASSED — 42 checks green", "PAGE-BREAK GATE PASSED — 9 checks green
(incl. negative control)". Page maps: wph12-2021-oct live plan — Q11 opens
p8 closes p10, Q12 opens p11 … each written opener on a fresh page; artifact
map — Q12 opens pdfp12 after Q11 closes pdfp11, Q16 opens pdfp20 after Q15
closes pdfp19. Visual (own eyes): exported WPH12/01 renders — p11 = Q11
closure only, p12 = Q12 stem+figure at TOP_FIRST, p19 = Q15 closure only,
p20 = Q16 `*(a)` QWC opener intact, p9 = SECTION B header hosting first
written question; live canvas screenshots — Q1 closes on page 3
"(Total for Question 1 = 9 marks)", Q2 opens fresh on page 4, 6 written
questions → 15 pages.

**Left open.** WPH12 backfill (2023/2024 entry check, 2025/2019 sources)
still shelved. The MS mark-scheme table still flows continuously (real
Edexcel MS style) — not part of the commission; revisit only on request.

---

## 2026-12-08 — QWC asterisk moved to the part label; site republished; remote synced

**Commission.** "Asterisk question don't look like the way in our site.
Improve them" + two screenshots: the real WPH12 Oct-2021 booklet page 20
(Q16 hydrogen, `*(a)`) vs our live render showing `*13` glued to the
question number and no asterisk on the part.

**State found.** Both renderers placed the mark on the question-number gutter
(`numStr = qwc ? \`*${num}\` : num` in `pdf.ts planQuestion` + `qp-plan.ts
planQuestion`) — a misreading of the booklet convention. Bank data was
already correct: 22 questions carry `qwc: true` on a LABELLED part (20 on
top-level `(a)`-style parts, 2 on `(ii)` subparts: wph12-2022-oct-Q15,
wph12-2024-jun-Q17; 8 of the 22 are WPH11). No top-level `q` flags, no
unlabelled flagged parts.

**Measured (scripts/measure_qwc.mjs, source qp.pdf p20).** `*(a)` is ONE
text run at x=83.23 w=19.32; normal `(a)` labels in the same paper sit at
x=89.29–89.30 w≈13.3 → the asterisk advance is 6.0pt and `(a)` lands exactly
on the label tab: the booklet GLUES the asterisk left of the tab, the tab
never moves. `(6)` marks share the bold number font (bold is correct — no
change).

**Done.** `qwcMark` flag added to the partFirst block (pdf.ts 547,
paper-blocks.ts 19); planPart passes `(part).qwc` (pdf.ts 703, qp-plan.ts
79); draw sites hang the mark with its RIGHT edge on the label tab:
pdf.ts draws `*` at `labelX − runWidth("*")`, qp-render uses an absolutely
positioned `right:100%` span (no clipping; measure cache key carries the
flag). planQuestion keeps the number clean whenever a labelled part carries
the flag, falling back to the old `*<num>` gutter only for merged/unlabelled
shapes (none exist in the bank). Comments rewritten to the measured truth.

**Gates.** tsc clean; doctor 0 warnings; golden 650 byte-identical (data
untouched); seed 650; E2E scoped wph12-* (26 green, covers 14 QWC questions
incl. both `*(ii)` shapes) and wph11-* (23 green, covers 8).

**Evidence (three-way, eyeballed).** Real: pdftoppm p20 of source qp.pdf;
ours: /tmp/quanta-gate/session-wph12-2021-oct-qp.pdf p17 — `16` clean,
`*(a)` glued; live: dev server + agent-browser screenshot of the built
Oct-2021 draft (span markup `<span style="position:absolute;right:100%">*
</span>(a)` at the 60.2 tab). Numeric: our `*` draw starts at 54.20 = tab
60.2 − advance 6.0 (booklet: 83.23 = 89.29 − 6.06).

**Also this session.** Fresh PAT arrived: pushed the rewritten history
(96 commits) with `--force-with-lease` after snapshotting remote main to
`backup/pre-rewrite-main-20261207`; remote main = 46c274f, then the QWC fix
910fbb0 pushed on top (0/0 divergence). Republished the site (deploys
2129968020613922816 → 2129989338633629696 → 2129989842050772992 →
2129990457397112832): stage rebuilt allow-list style (no pipeline/
tool-results/upload/download/skills, no typescript, no foreign-DB Prisma
wasm, no .env), 629MB trace → 190MB package.

**Incident repeat (caught by the deploy guardrail, not the user).** My
first stage rebuild OMITTED the nested-prisma-runtime step from the
2026-12-07 (later) entry — deploys 9/10 served static routes but every DB
route 500'd in the cloud (platform strips script-bearing npm packages:
`@prisma/client`, sharp; local check cannot reproduce). Fixed by re-applying
the documented recipe: scripts-free `@prisma/client` (runtime/ − wasm-base64
variants + default.js + clean package.json) nested at
`node_modules/.prisma/client/node_modules/@prisma/client/`. start.sh also
hardened: db snapshot seeded once per instance into `$DATA_DIR`,
`DATABASE_URL=file:$DATA_DIR/custom.db` (defensive; the old
`file:$(pwd)/db/custom.db` also worked). Live-verified per guardrail #2:
`/api/papers` 200, `/api/questions?paper=WPH12/01` = 349 q,
`/figures/wph12-2021-jan/Q14_f9.png` 200. Lesson reinforced: the nested
prisma step is PART of the stage recipe, never optional.

**Open.** Nothing known. (Deploy URL https://wowowos99w-5k9c.zai-ai.site.)

---

## 2026-12-07 (late) — repo cleanup + history rewrite; lossless figure optimization; dep prune

**Commission.** "Many unnecessary files taking up space in repo. Organize the
codebase, keep it tidy. Optimize the site without breaking anything. Organize
everything locally too." (+ GitHub PAT in chat.)

**State found.** Local HEAD was 14 commits behind origin/main (remote had the
sub-topic taxonomy + paper-target redesign + merge d303026); the whole
WPH12 bank (19 sessions, 349 q) was UNTRACKED on disk; docs/, AGENTS.md
uncommitted; tool-results/ download/ upload/ pipeline/sources/ .env
db/custom.db all tracked (tracked tree 322M, .git 340M, GitHub repo 213MB).

**Done.**
- Reconciled: `git reset origin/main` (mixed) — 0 deletions, disk contained
  remote content + WIP. tsc + prisma regen + gates → checkpoint commit
  (bank 650 q, engine, AGENTS.md, docs/), then hygiene commit (untracked
  725 junk files; .gitignore rewritten).
- History rewrite (git-filter-repo): stripped tool-results/, download/,
  upload/, pipeline/sources/, .env, .zscripts/, mini-services/, examples/,
  tests/, .zcode-site.json, db/custom.db history, *.mp4 from all commits.
  db/custom.db re-added at tip (re-seeded deterministically). .git 340M →
  42M; tracked tree 322M → 78M. Stale branches consolidated to archive/*
  (design/paper-builder-redesign + design/session-based-question-bank were
  0-commit duplicates; workspace-refinement + backup refs archived locally).
- **Lossless figure optimization became part of the pipeline**: new
  `pipeline/engine/pngopt.py` hooked into figures.py + ms.py BEFORE sha256
  recording; strictly pixel-identical outputs (palette round-trip proof, no
  dither). Bank rebuilt all 35 sessions: figures 63MB → 56MB. Golden
  updated after review — git diff vs pre-change HEAD shows 0 non-sha256
  field changes across every session bank.json.
- Fixed a real engine bug found by the gates: scoped `build.py <sessions>`
  clobbered manifest.json entries for unrebuilt sessions (the E2E gate
  caught the resulting "bank.json sha256 drift vs manifest"). Scoped runs
  now carry previous manifest entries forward.
- App prune: ui closure = button/toast/toaster only → 45 never-imported
  shadcn components + use-mobile hook removed; package.json 71 → 21 deps
  (bun.lock resynced). tsc clean, prod build green, standalone smoke test
  OK (home 200, /api/papers 301+349, figures 200).
- README.md written; ONBOARDING §6.2 documents pngopt + the seed-time
  public/figures mirror; roadmap scratch scripts → scripts/archive/.
- Final gates after ALL changes: doctor 0 warnings, build ALL SESSIONS
  PASS, golden 650 byte-identical, seed 650, E2E 23 + 26 green.

**Incident (push blocked).** The GitHub PAT from the chat worked for API
reads and `git fetch` at session start, then began returning 401 on ALL
calls (including reads) — revoked or expired mid-session. A write probe
(refs API) also 401. Nothing was pushed. Everything is committed locally on
`main`; push needs a fresh token with Contents: Read and write, then
`git push --force origin main` (history was rewritten — force is required;
0 watchers/forks so no third-party impact).

**Evidence.** /tmp/build.log, /tmp/b1.log (35/35 PASS lines); git log
8512a02 (engine+data), 1ddce8b (app prune); du: .git 42M, tracked 78M.

**Open.** (1) Push to GitHub pending fresh token (force push main; optionally
delete redundant remote branches design/paper-builder-redesign,
design/session-based-question-bank, backup/remote-main-402c210 and
force-push rewritten design/workspace-refinement). (2) GitHub size metric
shrinks only after its server-side GC catches up. (3) Source PDFs now
local-only — a fresh clone cannot rebuild banks without re-fetching them.

---


## 2026-12-07 (evening) — WPH12 2019 + 2025 verified complete (650 q bank); UI/UX polish pass

**Commission.** "Get 2025 and 2019 unit 2 questions. Be consistent and
cautious. Always check what you done. Visually check as well. Polish the UI
UX as well after you are done with papers." ("Are you done? If not continue")

**State found.** The context-lost session had already finished the ingestion
at the data layer: bank dirs + bank.json/qa.json for wph12-2019-jun,
wph12-2019-oct, wph12-2025-jan, wph12-2025-jun, wph12-2025-oct; registry
entries; all 93 questions hand-verified in topics_verified.json; golden and
DB re-snapshotted (650 rows = 301 WPH11 + 349 WPH12; WPH12 now covers EVERY
exam session that exists: 2019 Jun/Oct + 2020–2025 Jan/Jun/Oct). Nothing was
journaled and the gates had not been run in this sandbox. Two session-lost
breakages found on the way:
- SQLite table was stale again (no `subtopic`/`kinds` columns — the sandbox
  reset reverted the generated client + table while the repo kept the new
  schema): seed crashed with `Unknown argument 'subtopic'`. Fixed with
  `npx prisma db push --accept-data-loss` (additive; 650 rows preserved) +
  client regen. Lesson (durable): after ANY sandbox recycle, run prisma db
  push + generate BEFORE verify:all.
- The client renderer did not compile: `qp-render.tsx` imported
  `pageCodeOf`/`pubCodeOf` from `@/lib/paper-layout` (they had been moved to
  `@/lib/pdf` in the uncommitted UI work) and `paper-canvas.tsx` referenced
  an undefined `pub` in QpLivePages — the whole app 500'd. Fix: helpers now
  live in `@/lib/paper-meta` (the documented client-safe registry module;
  pdf.ts must NEVER enter a client bundle — it pulls fs/child_process), and
  QpLivePages derives `const pub = pubCodeOf(meta.paperCode)`.

**Paper verification (all green, evidence kept).**
- `doctor.py` PASSED — 35 sessions, 0 warnings (incl. after the registry
  pubCode edit). Golden: 650 questions byte-identical. Seed: 650 rows.
- E2E gate green for ALL sessions (run as halves to fit the 10-min tool
  cap: `--only=wph11-*` 23 checks, `--only=wph12-*` 26 checks, plus the
  five new sessions scoped 12 checks) — full-session renders + pixel proof
  + negative controls; QA failCount 0 everywhere; coverage 100% (2019-jun,
  2025-jan/jun/oct) and 99.7% (2019-oct: the one known Brewster
  fraction-numerator row, see below).
- Text fidelity, independent re-derivation: `scripts/audit_u2_1925_text.py`
  (audit_2324_text methodology + the engine's 2019 shifted-font decode).
  Raw `page.get_text()` comparison flags ~50 lines — ALL of them the
  documented 2019-era font classes: `í\x15` = superscript "–2" (custom cmap,
  control codes = digits via +29), `İ`/`ο` = ε, `ș` = θ, Caesar-garbled
  shifted spans, dotted answer lines, figure-embedded values, stacked
  fractions. At engine-extraction level only 5 lines remain unmatched, and
  EVERY one was visually verified against a rendered source crop
  (`scripts/chk_1925_crops.py`, 18 crops + 3 answer-line crops, contact
  sheets in /tmp/render/audit_crops): e.g. "tan θB = ng/na" (matches MS
  18cii: tan⁻¹(1.50/1.00) = 56°), "Transition from ___ eV to ___ eV",
  "Photon energy = ___ eV", "Maximum kinetic energy = ___ eV",
  "gradient of 1/(4l²μ)". 0 real mismatches.
- MCQ answer keys, all 50 across the five sessions, independently re-checked
  against raw MS text: 2019 papers say "X is the correct answer", 2025 papers
  say "The only correct answer is X" — 50/50 match, no mismatches.

**Visual check (browser, own eyes — agent-browser).** Dev server restarted
after reseed (a running server never sees DB changes). Home → WPH11 301 /
WPH12 349 pills; WPH12 → 19 sessions listed, Jun/Oct 2019 + Jan/Jun/Oct 2025
present (19/19/19/18/18 = DB exact); June 2025 cards with topic · subtopic ·
marks chips, correct-letter ticks, perspex figure rendering; Oct 2019
Brewster Q18 in DOM ("tan θB = ng/na", "θB + r = 90°"); Shuffle & build
(12 q · 27 marks) → cover "Unit 2 · Waves and Electricity", P78754A cover
code + Code39 barcode chrome, Section A MCQ tick boxes, June 2019
pulse-echo figure in the mix; Mark scheme tab renders; export → real PDF
downloaded, rendered all 14 pages — cover/Section A/Section B/Unit 2 formula
sheet all faithful. Topics rail: 11 topics with counts summing to 349;
difficulty 87+178+84 = 349; MCQ 190 + Written 159 = 349 — all consistent.
No console errors.

**UI/UX polish (this pass).**
- Fixed the compile breakage above (the app was fully down).
- **Per-paper publication codes**: the registry had no `pubCode`, so every
  WPH12 paper carried the WPH11 June-2021 code (Q66393A) — the observation
  logged at the 2020-2022 expansion. Now: WPH11/01 → P66393A, WPH12/01 →
  P78754A (real banked codes: P78754A verified in the June-2025 WPH12 source
  page furniture; WPH12 papers stop carrying a Unit 1 code). pdf.ts
  profileOf picks it up automatically; client mirror in paper-meta.ts.
- Breadcrumb observation from the publish session ("Unit 1 · WPH11" stuck
  when WPH12 active) — confirmed FIXED by the uncommitted UI work (top bar
  shows "Unit 2 · WPH12").
- Verified the whole uncommitted UI overhaul end-to-end: split workbench
  (bank + draft + live paper), widen/minimize sidebar, Question type/kind
  filters, difficulty chips, Paper target slider with questions/marks modes
  + live pool estimate, Compose the paper, Paper studio, three themes
  (Daylight/Midnight/Dune), How-drafting-works banner, search (topic/
  session/number scope), full-screen, export menu — all working, no
  dead ends found.
- `tsc --noEmit` clean (app code), `eslint src/ --quiet` clean,
  `next build` production bundle GREEN (/, /api, /api/papers, /api/questions,
  /api/export).

**Left open.** Git push still deferred by the user (fresh PAT needed at push
time — everything committed locally). The deployed cloud site
(topical-builder-yj3r.zai-ai.site) still serves the pre-2019/2025 snapshot
(557 q) — redeploy when the user wants the new sessions live. Tasks A/B/C of
the old UI track are materially covered by the overhaul now in the tree;
remaining polish candidates: none outstanding.

---

## 2026-12-07 (later) — Site published to ZCode Cloud; prisma-in-cloud incident fixed

**Commission.** "Publish my site." (PAT deferred — nothing pushed to GitHub;
everything committed locally.)

**Done.** Built the Next standalone bundle (`output: "standalone"` already
configured), assembled a stage = standalone server + node_modules trace +
public (figures) + db/custom.db + assets (fonts) + `start.sh`
(`PORT="${PORT:-3000}"`, `HOSTNAME=0.0.0.0`, `DATABASE_URL=file:$(pwd)/db/
custom.db`, `exec node server.js`). Deployed with the site-deploy tool to
**https://topical-builder-yj3r.zai-ai.site**.

**Incident: Bank 0 on the live site — /api/questions 500.**
- Symptom: static routes 200; every DB route 500 in the cloud, while the
  identical stage ran perfectly locally (clean-env sim in /tmp, read-only-app
  sim, same Node 24).
- Diagnosis (temporary probe at `/api` — import + fs evidence returned as
  JSON): the deployed `/app` was missing `node_modules/@prisma` and
  `node_modules/sharp` entirely, while `.prisma/client` (generated client +
  engine + wasm) survived. The turbopack external shim
  `.next/node_modules/@prisma/client-<hash>` then failed inside the generated
  client's `require('@prisma/client/runtime/library.js')` — thrown at module
  load, before any handler, so plain try/catch in the route never fired.
- Root cause: the platform strips packages that carry lifecycle install
  scripts (`@prisma/client` postinstall, sharp install) — stripping the
  scripts did NOT stop the strip, so the trigger is broader than the scripts;
  treat "script-bearing npm packages may be dropped by the platform" as the
  durable lesson.
- **Fix that works:** nest a copy of `@prisma/client` (runtime/ + default.js
  + scripts-free package.json) into
  `node_modules/.prisma/client/node_modules/@prisma/client/` in the stage.
  Node resolves `@prisma/client/runtime/library.js` from the nearest
  node_modules first; `.prisma/client/**` demonstrably survives every deploy.
  Probe then reported questionCount = 557 in the cloud.
- Live verification after the fix: `/api` 200, `/api/papers` 200,
  `/api/questions?paper=WPH12/01` = 256 q (2023: 54, 2024: 56),
  `/api/questions?paper=WPH11/01` 200, figures 200 from
  `/figures/wph12-2023-jan/...`; browser: home → WPH11 "All 301", WPH12 pill →
  "All 256 · 14 sessions" with Jan/Jun/Oct 2023 (18/18/18) and Jan/Jun/Oct
  2024 (19/18/19) all present.
- The `/api/questions` GET now wraps its body in try/catch returning a JSON
  error (name/message/clientVersion) instead of a bare 500 — kept
  permanently for observability.

**Guardrails for future deploys (durable):**
1. Stage recipe: `rm -rf .zcode-site/stage && mkdir -p …` then copy
   `.next/standalone/{node_modules,.next,server.js,package.json}` +
   `public` + `db` + `assets` + start.sh, THEN the nested-prisma-runtime
   step above (copy from the project's real node_modules/@prisma/client).
2. Always `zcode-site check .zcode-site/stage` before deploy, and after any
   deploy hit `/api/questions?paper=WPH12/01` and one figure URL — a 200 on
   `/` alone does NOT prove the DB routes work in the cloud.
3. Don't ship the full project package.json scripts confusion — the stage
   package.json is the standalone one; keep the nested prisma fix in place.

**Observation (pre-existing cosmetic bug, for the UI track).** The top-bar
breadcrumb stays "Unit 1 · WPH11" when the WPH12 pill is active (sidebar
correctly shows "Unit 2 · Waves and Electricity"). Fix in tasks A/B/C.

**Left open.** Git push still deferred (fresh PAT needed). Tasks A/B/C
unchanged. WPH12 2025 sessions (Jan/Jun) are the next expansion candidates.

---

## 2026-12-07 — WPH12 2023 & 2024 verified into the bank; gates green

**Commission.** "Add 2023 and 2024 unit 2 now. Be consistent and cautious.
Always check what you done. Visually check as well." PAT deferred ("don't
bother about pat now. We will push later") — commits stay local this session.

**State found.** The prior (context-lost) session had already extracted the
six WPH12 2023/2024 sessions into `pipeline/bank/wph12-202{3,4}-{jan,jun,oct}/`
(bank.json + qa.json + 150 figure crops, Dec 6 15:28–15:30) and their rows sat
in the DB, but the pipeline gates had never been run to completion against
them. Two latent breakages were found on the way:
- `seed.ts` crashed (`Unknown argument 'subtopic'`): the Prisma schema had
  `subtopic`/`kinds` columns but `prisma db push` was never run, so the SQLite
  table was stale. Fixed by running `npx prisma db push --accept-data-loss`
  (additive), regenerating the client, restarting the dev server. Seed then
  completed: **557 questions across 30 sessions**.
- The E2E gate had been failing on figure loads for the same reason (stale
  public asset set from the failed seed). Re-seed fixed it.

**Verification (all green, evidence kept).**
- `doctor.py` PASSED — registry 30 sessions, 0 warnings.
- `test_golden` — GOLDEN OK, 557 questions byte-identical to the accepted build.
- `gate_e2e.ts` — **GATE PASSED, 37 checks green**, including full-session
  renders + pixel proof for all six new sessions: wph12-2023-jan (18 q / 17
  figs), 2023-jun (18/20), 2023-oct (18/25), 2024-jan (19/25), 2024-jun
  (18/30), 2024-oct (19/25); negative controls still refuse degraded papers.
- New independent audit `scripts/audit_2324_text.py`: every stem/part/subpart/
  option line of all 110 new questions checked verbatim against the source QP
  PDFs (whitespace-stripped comparison — PDF exponents render as separate
  spans). After fixing the audit's own false positives (fraction layouts
  extracted reordered by fitz, dotted answer lines stripped as artifacts,
  `V^{2}`/`R` fraction represented as numerator+denominator lines per engine
  convention), **0 real mismatches in 110 questions**.
- Session shape audit: each new session = 80 marks, 10 MCQ + 8/9 written,
  sequential numbering, topicSource=verified 100%, subtopic coverage 100%,
  topic distribution plausible for Unit 2 (resistance/components and
  photoelectricity heaviest).
- `npx tsc --noEmit`: app code clean (only pre-existing sandbox noise in
  `examples/`, `skills/`).

**Visual check (browser, own eyes — agent-browser).** Dev server restarted
after prisma generate. WPH12 pill → "All 256" · 14 sessions listed with the
six new ones (Jan/Jun/Oct 2023 = 18/18/18, Jan/Jun/Oct 2024 = 19/18/19,
matching the DB exactly); Jan 2023 expanded → cards with topic · subtopic ·
marks chips, MCQ options with correct-letter tick, LDR circuit figure and
answer-table figure rendering; Shuffle & build (12 q · 69 marks) → live
preview cover (Unit 2: Waves and Electricity), question pages with real
fractions (T/2, T²/4), "(Total for Question n)" anchors, superscripts
(1.4 × 10⁻⁵ s), written parts with marks; Mark scheme tab renders its cover.

**Left open.** Push deferred by the user (fresh PAT needed at push time —
everything is committed locally). Tasks A/B/C of the UI track unchanged.
Unit 2 2025 sessions (WPH12 Jan/Jun 2025) are the next natural expansion if
wanted.

---

## 2026-12-06 (evening) — WPH12 full question-by-question review: 21 defect groups found and fixed

**Commission.** "Revise and review all new unit 2 questions. Take time, don't
rush. Go through carefully." — a full text-fidelity audit of all 146 WPH12
questions against the source QP PDFs, not just the machine gates.

**Method (kept for future audits — scripts/review_u2/).**
- `audit_text2.py` — token-multiset diff per question: bank text vs the
  PDF's own question region (pdftotext -layout, split on
  "(Total for Question N = ...)"). Filters front matter, P-codes, page
  numbers, Turn-over. `--dump` prints bank-vs-PDF side by side.
- `audit_figcrops.py` — for every figure crop, lists text lines that sit
  near/inside the rect band but OUTSIDE the crop (the cut-off-label class).
- Glyph-level span dumps (PyMuPDF) + VLM reads of rendered formula crops
  whenever a token diff pointed at typeset math. VLM reads were treated as
  ground truth for radical/bracket/fraction shapes (e.g. the Bohr formula is
  (e²/kh)² × m/8 with BRACKETS, not a radical).
- MCQ answer keys (all 80), part-marks sums, MS totals re-checked: clean.

**Defects found (21 groups across 6 sessions; 2021-jun/2021-oct clean).**
1. Fraction-option MCQs mangled (Greek-letter numerators never merge):
   2020-jan Q1 (λ/2, π/2), 2022-jan Q9 (λ/8 in stem + stray "8" line),
   2021-jan Q6 (ε/R family — utterly wrong options, "isR." fused stem).
2. Formula text mangled: 2020-jan Q15(b) ("d> λ, v = gλ" → d > λ/2,
   v = √(gλ/2π); "(gd)" → √(gd); duplicate formula-fragment figure f12),
   2020-oct Q15 (Bohr E and r formulas), 2022-jun Q17(c) ("o/" → φ,
   "_{2}" → ½, stray axis-label line "f / ×10^{14} Hz").
3. Figure crops cutting labels + label text leaking into stems: 2020-jan
   Q11 (vibration-generator label + "Sourced from:" URL line), 2020-oct
   Q3 ("screen"), 2020-oct Q16 (diagram-A axes: Speed label, 1520, 0-1300
   scale, "Depth / m"), 2022-jun Q16 (part-b caption "Diagram NOT to
   scale" sliced), 2022-jun Q17 (f25 graph x-axis label).
4. Duplicated photo credits (figure credit data + stem text line):
   2020-oct Q17, 2022-jun Q13.
5. Unit-spacing fusions (2021-jan only): 0.01V, 20.0nm, 3.68eV, 1.61m,
   532nm, 1.00W, 902MHz, 1200W, 432Hz, 440Hz, "1 kWh"→"1 kW h"; three
   acute-accent "´" glyphs (font-mapped ×) → ×.
6. Subscript markup inconsistencies: 2022-jun Q14 (vp= → v_{p} =),
   2022-oct Q18 (θ2 = → θ_{2} =).
7. **Engine bugs (root causes, fixed in code):**
   - `SHARED_RE` matched only "refer to the information below" — the
     2021-jan/2022-jan "Questions 5 and 6 refer to the following
     information." never cloned → Q6s had no context, no circuit diagram
     (unanswerable). Regex generalised + the clone now cuts at the FIRST
     numbered row of Q's own text (a wrapped question used to leak its own
     lines into the other question).
   - `_strip_number` only stripped lines[0] — with a context preamble the
     question's own "5 Which of..." kept its number. Now searches the first
     6 lines for ^N[\t ].
   - **QWC asterisk detection was dead code**: `t2 = t.lstrip("*")` ran
     BEFORE PART_RE/SUB_RE, so their "(\*?)" groups could never match.
     5 of 8 papers had silently lost the QWC marker. `starred` is now
     captured before the lstrip; subpart records carry qwc; both renderers
     (pdf.ts, qp-plan.ts) check part OR subpart qwc for the *N gutter.

**Corrections mechanism (rebuild-safe).** `pipeline/engine/text_corrections.json`
+ `_apply_text_corrections()` in build.py: exact-match line
replaces/removals with paraBreaks + figure-afterLine remapping, option
replacements, figure-rect updates (re-cropped from the source PDF),
figure credits, added figures. Applied AFTER parse, BEFORE the QA gates —
a rebuild reproduces the fixes forever and the gates still check the
corrected data. NEVER hand-edit bank.json: the file regenerates.

**Gate-side upgrades the corrections forced.**
- `_norm` maps the font-mapped acute accent to × (coverage compares
  like-for-like); roman-numeral strip tolerates a leading QWC asterisk;
  figure `credit` data counts as covered text (it IS printed under the
  figure).
- `_looks_like_radical` accepts stroke-drawn radicals and the taller
  over-fraction shape (h ≤ 34, vinculum 55-92% of width) — the 2020-jan
  p12 √(gλ/2π) pair previously relied on a figure crop for coverage.
- `_para_breaks_issues` refactored into `_derive_record_breaks`
  (compare/sync): build.py re-derives and stores the source-geometry
  breaks for corrected questions (hand-edited lines otherwise leave stale
  break indices); find_row gained prefix + whitespace-skeleton fallbacks
  so corrected lines still verify against the source rows.
- Both renderers place figures anchored EXACTLY one past the stem body
  (trailing position — corrected diagrams after the last stem line);
  deeper beyond-body anchors still trip the render guardrail.

**Verification (see with own eyes, per discipline).**
- Full rebuild: 24 sessions PASS, 8 WPH12 with corrections applied
  (6/7/12/0/0/1/6/1 edit groups); golden re-snapshotted (447), DB
  re-seeded (447), `gate_e2e` **31 checks GREEN** incl. per-figure pixel
  ink proof + negative controls; `tsc --noEmit` clean for src/+pipeline.
- Rendered all 21 corrected questions through the real export engine
  (scripts/render_u2_fixes.ts) → VLM-verified page by page: λ/2 and π/2
  options; Q11 apparatus diagram with vibration-generator label and no
  junk lines (credit prints under the figure, faithful to the paper);
  √(gλ/2π)/√(gd); (e²/kh)² × m/8; ε/R-family options with the shared
  circuit diagram; "path difference ... is λ/8."; 20.0 nm / 3.68 eV /
  432 Hz / 440 Hz spacing; hf = φ + ½mv²max with the labelled graph;
  Q16 caption inside the crop; the QWC asterisk riding the question
  number (*15-style) exactly like the real booklet.
- Live site: dev server restarted (the /api/questions scope memo cache
  predates the reseed — a running server NEVER sees DB changes; restart
  after every seed), then agent-browser verified the WPH12 Jan-2020 cards
  show the corrected options/formulas.

**Left open.** Push needs a fresh PAT (commits are local). UI-track tasks
A/B/C unchanged. WPH12 2023-2025 expansion next (now ~an hour with the
corrections mechanism in place).

---

## 2026-12-06 (later) — WPH12 expansion COMPLETE: 8 sessions, 146 questions, all gates green

**Acquisition (commit `80f1655`).** WPH12/01 QP+MS for 2020-2022 = 8 sessions
(2020-jan, 2020-oct, 2021-jan, 2021-jun, 2021-oct, 2022-jan, 2022-jun,
2022-oct), 16 PDFs, every one content-verified before banking (WPH12 on
front pages, series title, 10×1-mark MCQs, structured marks summing to
exactly 80, no PMT watermark) and every cover visually inspected via a
rendered contact sheet. Discovery notes:
- Pearson upload dates vary from exam month to results month; October-2020
  series mark schemes use an `msc` filename stem (not `rms`).
- Pearson never hosted the June-2021 QPs (same hole as WPH11 2021-jun). The
  clean official copy came from edephy.alevelclouds.com (`21_06_QP_U2.pdf`,
  P66614A) and was cross-checked against the June-2021 MS log number. The
  PMT copies are watermarked and were NOT banked (policy).
- October-series papers carry May-2020 cover dates (Oct 2020 series sat the
  cancelled May/June 2020 papers) — same convention as the banked WPH11
  2020-oct source. Not a mismatch.

**Parser fixes (all generic, all gate-verified).** The WPH12 mark schemes
exposed four format variants the WPH11-calibrated parser didn't know:
1. compact labels `11a`/`12ai` (2020-2022 series) → accepted + normalised to
   `11(a)(i)` (`norm_ms_label`/`COMPACT_*` in ms.py);
2. spaced labels `13 (a)` (2021-jan) → QCELL_RE tolerates whitespace;
3. Edexcel's own mis-print `12(b(i)` (2022-jun) → `_cell_label` salvage;
4. row totals printed as `(N)` in the marks column (2020-era WPH12 and WPH11
   alike), sometimes riding the NEXT label's line (bottom-aligned) or the
   row's own first line (top-aligned, WPH11-2022-jan) → per-page x-cluster
   split (point marks vs totals, gap ≥ 18pt) + alignment-aware steal.
   This also removed a long-standing artifact: row totals surfacing as bogus
   marking points (e.g. WPH11-2020-jan Q12(b) had a fake 5-mark point).
5. combined QP number+part rows `15\t (a)\t …` (2021-oct) → number stripped
   when a part label follows (qp.py, mirrored in owner mapping).
6. `tidy_markers` was corrupting names (ICESat-2 → ICESat^{-2}); the unit
   regex now runs only for OCR-recovered example text (D4: question text is
   never altered). The para-breaks gate now compares like-for-like.
7. verify.py: typeset radicals (√ signs) classified as equation furniture;
   MCQ stem figures with no matching owner line anchor as `position: after`.
8. adaptive recovered-label answer edge (2021-oct answers start at x=91.96,
   the old hardcoded 92.0 cut them off entirely — WPH12-2021-oct Q16(b) was
   empty before this).

**Topic verification.** All 146 WPH12 questions hand-verified in
`topics_verified.json` (topic + subtopic + difficulty + kinds) after reading
every stem/part dump from the built bank; 0 machine-topic records remain.
Unit 2 taxonomy added to `taxonomies/physics.json` (10 topics: waves ×5,
photon model ×2, electricity ×3) + specAreas + TOPIC_ORDER/SUBTOPIC_ORDER
incl. new "Intensity of radiation" subtopic.

**Formula sheet.** `physics-unit2` added to BOTH `src/lib/pdf.ts` and
`src/lib/formulae-data.ts` (they must stay in sync — header note in the
file): constants + Unit 1 block + Unit 2 block transcribed from the real
2022-jan data page. Two documented approximations: √(T/μ) renders the
radical as a glyph before the stacked fraction; P = V²/R is inline with a
solidus (the renderer's fractions cannot carry a superscript in the
numerator without touching pixel-tuned Unit-1 code).

**Verification.** `verify:all` GREEN — doctor → build (24 sessions) → golden
(updated: 447 questions) → seed (447 rows) → E2E gate 31 checks incl.
pixel-proof of every figure rect + negative controls. tsc clean. Browser
verification with my own eyes: WPH12 pill, 8 sessions/146 questions, topic
filter rail with verified counts, question cards with topics + figures,
built paper (12 questions · 54 marks), cover + question pages + Unit 2
formula sheet rendered from the real export engine
(scripts/render_wph12_sample.ts).

**Observation (not a defect, for the next UI pass).** The practice-paper
cover shows a random banked P-code ("Q66393A" — a WPH11 June-2021 code) on
WPH12 papers; fine for a topical practice paper, worth revisiting if the
user wants per-unit codes.

**Left open.** Push needs a fresh PAT (no credentials in this sandbox —
commits are local). UI-track tasks A/B/C unchanged. WPH12 2023-2025
sessions are the natural next expansion and now cost ~an hour, not a day.

---

## 2026-12-06 — Guardrails + WPH12 expansion kickoff

**Context.** User reported (a) page proportions drifting from real past papers
again — a repeat of an earlier incident — and (b) asked for strict guardrails:
a worklog/journal/memory in the repo. Then commissioned the expansion:
WPH12 (Physics Unit 2) questions from 2020–2022 papers, with explicit
"Be cautious. Don't rush. Always check what you have done."

**Done.**
1. Re-orientated from repo state (previous session context was lost):
   - `git log` + `git status` showed ~7,000 lines of verified-but-uncommitted
     work from prior sessions sitting in the tree — risky. Ran
     `npx tsc --noEmit` (clean for app code) and `npm run verify:all`
     (23 checks green, 301 rows / 16 sessions / 357 figures) and committed
     everything as checkpoint `dee492c` before starting anything new.
   - Confirmed no git remote is configured in this sandbox and no credentials
     are stored anywhere (checked env, git config, gh CLI) → push at the end
     of this session needs a fresh PAT from the user; everything will be
     committed locally regardless.
2. Wrote the guardrail system: `AGENTS.md` (hard rules: ground-truth
   hierarchy, checkpoint discipline, never bypass gates, see-with-own-eyes,
   PAT redaction, mandatory journaling), this JOURNAL, and
   `docs/DECISIONS.md` (durable invariants + incident record, seeded with the
   proportions-regression incident).

**Evidence.** verify:all tail: "GATE PASSED — 23 checks green." tsc clean for
`src/`+`pipeline` code. Checkpoint commit `dee492c`.

**Left open.** WPH12 2020–2022 expansion (in progress, entries below);
tasks A/B/C from the UI track (navbar rows, paper target, sidebar polish,
automatepapers study) are NOT started in this session — recorded here so the
next session picks them up deliberately.

---

## 2026-12-06 — Pre-history reconstruction (for the record)

Entries before this date were not journaled (the process starts today). The
commit history is the source of truth for that period. Key reconstructed
milestones, from `git log`:

- `c88a1bc` interaction model: preview read-only, explicit build, sessions
  folder restructure.
- `c7633d8` preview pre-build UX + dark theme re-grade.
- `5b8d147` → `ce60db7` live HTML paper + draft undo/redo.
- `36d4303` live-paper measurement root cause fixed (measure layer ran inside
  `display:none`; zero heights poisoned the tape).
- `3f3aff1` Phase 3 polish: "baseline-exact live paper (100% identity with the
  exported PDF)" — the first proportions incident was fixed HERE with real
  measurement (scripts `measure_real*.py`, `inspect_real_layout.py`,
  `prop_*.py` date from this period).
- `438f1a3`/`a4bf16e` Phase 4/5 fidelity: portion structure, composite figure
  bands, question structuring to the real booklets.
- `d6a2b4f` UX round 2: formula-sheet fractions on the math axis, QWC
  asterisk, cover bullets centred, live dot rows clipped, richer bank cards.
- `dee492c` checkpoint (this session): proportions/preview-fidelity round,
  bank cards, taxonomy labels.
