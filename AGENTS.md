# AGENTS.md — hard rules for any agent working in this repo

> Read this file FIRST, every session, before running any command.
> Then read `docs/JOURNAL.md` (last 2 entries) to know where things stand.
> If you break a rule below, the mistake WILL reach users — these rules exist
> because each one was learned from a real incident (see `docs/DECISIONS.md`).

## 0. Ground truth hierarchy (the proportions rule)

1. **Real Edexcel past papers are the ONLY ground truth** for page size,
   margins, columns, typography, spacing and structure. Never assume, never
   eyeball, never copy a value from memory.
2. Before changing anything in `src/lib/pdf.ts`, `src/lib/paper-layout.ts`,
   `src/components/quanta/paper/*`, measure the real paper
   (`scripts/measure_real.py`, `scripts/inspect_real_layout.py`) and write the
   numbers into the JOURNAL entry for that change.
3. After such a change, produce a three-way comparison — real paper vs
   generated PDF vs live preview — and look at the screenshots yourself
   (render pages to images and Read them). "tsc passes" is not visual proof.
4. Live preview and exported PDF must remain pixel-consistent with each other
   AND with the real paper. If they drift, that is a release blocker.

## 1. Checkpoint discipline (the loop-breaker)

- **Never start new work on an unverified or uncommitted tree.** First:
  `npx tsc --noEmit` (app errors only — `examples/` and `skills/` are sandbox
  noise) and `npm run verify:all`. If green, `git commit` the pending state as
  a checkpoint with a descriptive message. Only then begin.
- One logical task per commit. Commit messages say what and why, never a bare
  UUID.

## 2. Never bypass a gate

- `npm run verify:all` (doctor → bank build → golden → seed → E2E gate) must be
  green before any commit that touches pipeline, bank, DB, registry or render
  code. The gate list and what each protects is in `pipeline/ONBOARDING.md` §4.
- If a gate fails, fix the **data** or the root cause. Never weaken a check,
  never comment out a gate, never "work around" it. ONBOARDING §1 last line
  applies: never work around a gate.
- Golden updates require explicit intent: `python3 -m pipeline.engine.test_golden
  --update` only after human review of the diff, and say so in the commit.

## 3. See things with your own eyes

- Every UI change and every new session/paper must be verified by actually
  looking at rendered output (agent-browser screenshots, or pdftoppm renders
  of generated PDFs), not by trusting logs.
- For new question data: read the extracted text of every question against the
  source PDF before it ships. New sessions are reviewed question-by-question
  (text, marks, topic, figure presence), recorded in `topics_verified.json`.

## 4. Data vs code

- Adding papers/sessions/topics is a DATA change (registry + sources +
  taxonomy), never a code change. See `pipeline/ONBOARDING.md` §1–§3.
- The engine refuses unknown subjects/papers rather than guessing. Keep it
  that way.

## 5. Secrets and push discipline

- GitHub PATs appear in this repo's push workflow only. **Any command output
  that could contain a token must be redacted before showing the user**
  (e.g. `git push https://TOKEN@...` output → `https://REDACTED@...`).
- Never write tokens into files, scripts, logs or commit messages.
- Push only after the gates above are green on the exact commit being pushed.

## 6. Journal (the memory)

- At the end of every work session: append a dated entry to `docs/JOURNAL.md`
  — what was done, evidence (commands + screenshot paths), what is knowingly
  left undone. This is mandatory, not optional.
- Incidents (user-visible bugs, regressions, loops) get an entry in
  `docs/DECISIONS.md` describing root cause and the rule that prevents a
  repeat. If you feel deja-vu ("didn't we fix this before?"), that is a signal
  to check DECISIONS.md first.
- Scale facts (db rows, session counts, gate timings) go in the journal entry;
  the durable conclusions go in DECISIONS.md.

## 7. Scale + performance invariants

- Client cost is keyed to the PAPER, never to the bank (ONBOARDING §6). Never
  re-introduce a full-bank fetch into the live path.
- Micro-interactions and animations must not make the experience laggy; verify
  perceived latency on a real render, not just in dev.
- Figure assets are served from `public/figures` and must never be traced into
  the serverless bundle (next.config.ts excludes them on purpose).

## 8. Repository map (where things live)

| Area | Path |
| --- | --- |
| Onboarding runbook for the bank | `pipeline/ONBOARDING.md` |
| Ingestion engine + gates | `pipeline/engine/` |
| Per-session bank data | `pipeline/bank/<session>/bank.json` |
| Source PDFs (real papers) | `pipeline/sources/<qual>/<subject>/<unit>/<session>/` |
| Registry (papers + sessions) | `src/lib/paper-registry.json` |
| Taxonomy (topics per subject) | `pipeline/engine/taxonomies/*.json` |
| Verified topics/subtopics | `pipeline/engine/topics_verified.json` |
| PDF renderer | `src/lib/pdf.ts` |
| Live preview renderer | `src/components/quanta/paper/` |
| E2E gate | `scripts/gate_e2e.ts` (`--only=` for scoped runs) |
| Measurement toolkit | `scripts/measure_real.py`, `scripts/inspect_real_layout.py`, `scripts/prop_diff*.py` |
| Benchmark gate (pre-push) | `scripts/gate_benchmark.sh` (`npm run gate`) |
| Journal / decisions | `docs/JOURNAL.md`, `docs/DECISIONS.md` |

## 9. Benchmark + push guardrails (binding since 2026-12-12)

- `GUARDRAILS.md` is binding on every agent and human operating this repo.
  Read it right after this file.
- One command decides pushability: `npm run gate` (benchmark gate). The
  pre-push hook (`scripts/githooks/`, armed via `core.hooksPath`) re-runs it
  and rejects deletions of anything on origin, tag moves, and
  non-fast-forward pushes. `--no-verify` is forbidden; editing the gate
  script requires human sign-off plus a JOURNAL/DECISIONS entry.
- `benchmark/v1` (tagged at `6a0a894`: the D20 state + guardrail artifacts)
  is the declared best version (`BENCHMARK.md`). Tags are immutable; the
  next benchmark is a NEW tag `benchmark/v2` plus a GitHub Release — never a
  moved tag.
