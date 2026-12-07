# topic_builder — Quanta

Builds Edexcel IAL Physics topical question papers (WPH11/12) from a
verified question bank: live HTML paper preview, pixel-faithful PDF export
(question papers + mark schemes), topic/difficulty rails, shuffle-and-build.

**350-question-per-unit scale, 35 exam sessions.** Ground truth is the real
Edexcel booklet — layout, typography and figure crops are matched against the
printed papers (see `AGENTS.md` for the non-negotiables any contributor or
agent must follow, and `docs/JOURNAL.md` / `docs/DECISIONS.md` for the
running worklog and the lessons behind each rule).

## Architecture

| Area | Path | What it is |
| --- | --- | --- |
| App (Next.js 16 + Prisma/SQLite) | `src/` | live preview, compose UI, REST API |
| Registry (source of truth) | `src/lib/paper-registry.json` | papers + sessions the engine may build |
| Ingestion engine | `pipeline/engine/` | PDF → structured bank, with QA gates |
| Bank data | `pipeline/bank/<session>/` | per-session `bank.json` + `qa.json` + figure crops |
| Source PDFs | `pipeline/sources/` (untracked) | copyrighted Pearson papers, local-only inputs |
| Question figures (static) | `public/figures/<session>/` | served as static assets, mirrored at seed time |
| Deploy DB snapshot | `db/custom.db` | seeded SQLite, bundled into the Vercel function |
| Export engine | `src/lib/pdf.ts` | pdf-lib renderer, fonts from `assets/fonts/` |
| Gates | `scripts/gate_e2e.ts` | full render + pixel-proof + negative controls |

## Getting started

```bash
bun install            # deps (bun is the runtime; bun.lock is canonical)
npx prisma db push     # create/update db/custom.db (idempotent)
npm run db:seed        # bank.json → SQLite + mirror figures to public/
npm run dev            # http://localhost:3000
```

Production:

```bash
npm run build          # standalone output (.next/standalone)
npm run start          # bun .next/standalone/server.js
```

## Verification gates (run before every commit touching bank/pipeline)

```bash
npm run bank:doctor    # registry onboarding sanity
npm run bank:build     # rebuild bank.json from sources (all sessions)
npm run bank:golden    # byte-identical check vs the accepted snapshot
npm run db:seed        # 650 questions → SQLite
npm run gate:e2e       # full-session renders, pixel proof, negative controls
# scoped (fast) variants: -- --only=wph11-*  /  -- --only=wph12-*
```

`npm run verify:all` chains all of the above. After any sandbox/environment
recycle, run `npx prisma db push && npx prisma generate` **before** the gates
(the generated client does not survive resets).

## Adding a new exam session (data change, not a code change)

Follow `pipeline/ONBOARDING.md` §1–§3: drop the source PDFs under
`pipeline/sources/…`, register the session in `paper-registry.json`, extend
`topics_verified.json`, rebuild, hand-verify every question, then run the
gates. The engine refuses unknown sessions rather than guessing.

## What is committed vs ignored

Committed: product code, bank data, figures, fonts, registry, docs, the
seeded `db/custom.db` snapshot. Ignored (never ship): `pipeline/sources/`
(copyrighted source PDFs — required on disk for rebuilds only), sandbox
artifacts (`tool-results/`, `download/`, `upload/`, `.zscripts/`, `skills/`),
build output, `.env`, recordings. See `.gitignore` for the full list.
