# GUARDRAILS.md — the protection contract for `topic_builder`

Adopted 2026-12-12, when `benchmark/v1` was declared the best version of the
site. This file binds every operator of this repo — human or AI agent. It is
enforced in three independent layers:

1. **the benchmark gate** — `npm run gate` (one command, exact RED set);
2. **the pre-push hook** — `scripts/githooks/pre-push` (armed via
   `core.hooksPath=scripts/githooks`), which re-runs the gate and rejects
   deletions, tag moves and non-fast-forward pushes;
3. **server-side protection** on GitHub (branch protection on `main`, tag
   rulesets), so the rules survive even a compromised or careless local
   clone — **PENDING**: the PAT used for the benchmark push lacks
   `Administration: write`, so layer 3 must be applied by the owner via the
   UI or a scoped token; exact steps in §7.

## 1. What the benchmark is

- **`benchmark/v1`** = tag on commit `6a0a894` — the D20 state (`dc938a2`)
  plus the guardrail artifacts themselves (no product-code change; gates
  re-verified green on the tagged commit). See `BENCHMARK.md` for the
  measured baseline.
- The benchmark tag **never moves and is never deleted**. Improvements land on
  `main`; the *next* benchmark is a **new** tag `benchmark/v2` plus a GitHub
  Release describing what improved.
- Any state on `main` whose gate is green is at least as good as the
  benchmark; if it is not meant to be, the gate or the change is wrong — stop.

## 2. The benchmark gate (one command decides pushability)

```
npm run gate          # == bash scripts/gate_benchmark.sh
```

Chain (per `pipeline/ONBOARDING.md` §4): **tsc → doctor → golden → seed →
e2e → pagebreak → assemble**. What each protects is documented in ONBOARDING §4;
the gate prints one line per step. Notes:

- The full `bank:build` is **not** in the benchmark gate by design: a full
  rebuild needs every source PDF on disk, and the Oct-2019 WPH11 QP is
  unobtainable (D17; the WPH12 counterpart was recovered byte-identically
  in D24b). On a recycled workspace the corpus invariant is
  `bank:golden` (byte-identity with the accepted build). Scoped
  `build.py <sessions>` runs happen inside work sessions after sources are
  staged by the `fetch_sources_*.py` sweeps (sha256-equality acceptance).
- The gate re-arms the pre-push hook on every run
  (`git config core.hooksPath scripts/githooks`).
- `gate:assemble` was added in D22 with the exact-target engine and is part
  of the push contract since — this addition (and any future gate change)
  is recorded in a JOURNAL/DECISIONS entry, per §2's rule.
- The gate script is enforcement, not preferences. **Changing it requires
  human sign-off and a JOURNAL/DECISIONS entry.** Never weaken, comment out,
  or add tolerance to a gate (AGENTS.md §2).

## 3. Documented RED — the only allowed failures

The gate enforces the doctor RED set as **exact equality** with this list:

- `session wph11-2019-oct: srcQp file missing` — QP unobtainable (D17):
  Pearson withdrew the October 2019 series behind a secure login; PMT's
  re-hosted copies hash-differ from the manifest bytes the bank was built
  from; the Wayback CDX hunt failed. **Never stage a non-matching substitute.**
- ~~`session wph12-2019-oct: srcQp file missing`~~ — recovered in D24b:
  `fetch_wph12_1925.py` staged `ial-wph12-01-oct19.pdf` (the URL Pearson
  later exposed publicly) whose sha256 matches the manifest's recorded
  source hash exactly (`858155d993ac0b13…`); the allowed-RED list was
  tightened accordingly (gate change + this entry = the sign-off paper
  trail per §2).

`tsc` noise under `skills/` and `examples/` is sandbox tooling, not product;
the app itself must typecheck clean. Any NEW doctor RED/WARN, or any app type
error, fails the gate.

## 4. Branch & tag policy

- **`main`**: protected server-side — no force-push, no deletion, linear
  history. The hook mirrors this locally.
- **`backup/*` branches** (e.g. `backup/pre-rewrite-main-20261207`,
  `backup/remote-main-402c210`): frozen incident evidence from the Dec 2026
  history-rewrite incident. **Never delete, never rewrite.**
- **Tags**: immutable once pushed. Existing tags are never updated, moved or
  deleted; the hook rejects non-no-op tag pushes.
- Work lands on `main` (gate green first) or on a branch that fast-forwards.

## 5. Secrets & push discipline (extends AGENTS.md §5)

- PATs exist only in the environment for the exact push command. **Never**
  in files, scripts, logs, commit messages, `.git/config`, or shell history.
- Any output that could contain a token gets redacted before showing anyone.
- A PAT pasted into a chat is assumed compromised: **use it, then recommend
  rotation**. Rotate the token used to declare benchmark/v1.
- Push only from a tree whose gate is green on the exact commit being pushed.

## 6. Operator rules — guardrails for AI agents working in this repo

These bind agents (including the primary assistant) explicitly. A violation
is an incident → `docs/DECISIONS.md`.

1. **Never run** `git push -f` / `--force` / `+refspec`; `git reset --hard`
   to anything before `origin/main`; `filter-branch` or `rebase` on pushed
   commits; `commit --amend` after push; `push --no-verify`; `tag -d` / `-f`
   on a pushed tag; deletion of remote branches/tags/releases; `git clean
   -xdf` in the repo (kills sources and banks); `checkout -- .` / `restore .`
   discarding uncommitted work without stashing first.
2. **Never bypass or weaken a gate.** Fix the data or the root cause. Golden
   `--update` only after human review of the diff, and say so in the commit
   (AGENTS.md §2).
3. **Never stage a source that does not hash-match the manifest** (D17
   rule). Acceptance is sha256 equality — nothing else counts.
4. **Scope discipline.** One logical task = one commit. When an engine change
   rebuilds banks, audit the blast radius; any out-of-scope session touched
   by a rebuild is reverted to its committed bank state, not silently
   committed.
5. **Leave memory.** Every work session ends with a JOURNAL.md entry
   (AGENTS.md §6); user-visible incidents also get a DECISIONS.md entry.
6. **Data vs code** (AGENTS.md §4): new papers/sessions/topics are data
   changes (registry + sources + taxonomy), never code changes.
7. **Escalation rule.** If a guardrail blocks legitimate work: STOP and
   surface the conflict to the user. Never route around a guardrail — not
   with flags, not by editing this file, not by writing around the hook.
8. **Secrets hygiene.** Use credentials only for their stated purpose; never
   persist them; recommend rotation after exposure in chat.

## 7. Server-side enforcement — PENDING (owner action, ~3 minutes)

The benchmark/v1 push PAT has Contents (push/release) but **not**
Administration, so the API returned 403 for branch protection and rulesets.
Until these are applied, layers 1–2 still enforce everything on any clone
that has this repo's hook armed — apply layer 3 so a hook-less clone can do
no harm either:

**Option A — GitHub UI (Settings → Rules → Rulesets → New ruleset):**

1. "New branch ruleset", name `guardrails-main`:
   - Bypass list: empty; Enforcement: Active
   - Targets: All branches matching `main`
   - Rules: Restrict deletions; Restrict non-fast-forward updates
     (aka force-push); Require linear history. Do NOT require PR reviews
     (solo repo, direct pushes stay allowed).
2. "New branch ruleset", name `guardrails-benchmark-tags`:
   - Targets: branches/tags matching `benchmark/*` (ref pattern
     `refs/tags/benchmark/*`)
   - Rules: Restrict deletions; Restrict non-fast-forward updates.
     Do NOT restrict creations — future tags `benchmark/v2…` must remain
     possible.

**Option B — API**: same payloads as above via a PAT with
`Administration: read/write` on this repo:
`PUT /repos/Cryptic-Corsair/topic_builder/branches/main/protection`
`POST /repos/Cryptic-Corsair/topic_builder/rulesets`.

When done, tick these two lines off in a JOURNAL entry.

## 8. Recovery

- Inspect the benchmark state locally: `git switch --detach benchmark/v1`.
- Restore a broken local `main` from origin (allowed; touches only local
  refs): `git fetch origin && git switch main && git reset --hard origin/main`.
- Nothing here ever rewrites, deletes or force-updates a ref on origin. If
  origin itself seems broken: stop, and hand it to the human owner.
