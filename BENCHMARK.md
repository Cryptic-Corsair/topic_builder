# BENCHMARK.md — the baseline that defines "our best version"

Declared 2026-12-12. Tag **`benchmark/v1`** = commit `6a0a894` (the D20
state `dc938a2` plus the guardrail artifacts; site behavior identical).
Policy: `GUARDRAILS.md`. The next benchmark is a NEW tag (`benchmark/v2`);
tags are never moved or deleted.

## Baseline facts (measured on the tagged state; the pre-push hook re-runs the full gate on every push)

| Layer | Value |
| --- | --- |
| Corpus | 2 quals · 3 papers · 41 sessions · **757 published questions** |
| Manifest | schemaVersion 3, engine accepted build byte-identical |
| doctor | RED on **exactly** the 2 documented unobtainable QPs (`wph11/wph12-2019-oct`, D17) — enforced as exact set equality by the gate |
| `tsc --noEmit` | 0 app errors (7 sandbox-noise errors under `skills/`, excluded) |
| golden | **757/757 byte-identical** to the accepted build |
| seed | 757 questions seeded, 0 QA fails |
| `gate:e2e` | **48 checks green**, incl. missing-asset and planned-never-drawn negative controls |
| `gate:pagebreak` | **33 checks green**, incl. negative controls (D9 openers, D10 part atomicity) |
| `gate:assemble` | **45 checks green** (added D22: exact-target engine — pair lands exactly, snap honest, locked slots counted, strategy shape preserved) |

Measurement audit state: WPH11 and WPH12 answer spaces are measured,
leaf-by-leaf audited on 2022/23 (D19), 2024/25 (D18) and 2019–2021 (D20);
Unit 1 audited 2018–2025 (D16/D17 and earlier).

## How to compare any future state

```
npm run gate
```

Green means pushable. Counts may move only when a change INTENDS to move them
(new sessions change corpus counts; new gates change check counts) — in that
case the journal entry must say so explicitly.

## Declaring the next benchmark

1. Land the work on `main` with `npm run gate` green.
2. Cut an annotated tag `benchmark/vN` and push it (hook verifies immutability
   rules; apply the server-side tag ruleset per GUARDRAILS.md §7 once an
   Administration-scoped token is available).
3. Publish a GitHub Release for the tag describing what improved.
4. Update this file's table with the new measured numbers (human-reviewed).
