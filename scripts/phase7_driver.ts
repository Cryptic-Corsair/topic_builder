/**
 * Phase 7 driver — ten randomized full regenerations (roadmap phase 7).
 *
 * Randomizes strategy / target mode / spread / ramp / target value / pool /
 * seed with a documented master seed (20261201) so the run matrix is random
 * yet exactly reproducible. Every draft is assembled by the site's own engine
 * (assembleDraft from src/lib/assemble — the code the builder UI runs) and
 * exported through the production endpoint (/api/export) by the gate.
 *
 * Two deliberate edge runs close the matrix:
 *   run 9  — written-only pool (builder type filter), Section A absent
 *   run 10 — MCQ-only pool (builder type filter), Section B absent
 *
 * Output: /tmp/phase7-runs.json — per-run spec + ordered ids + the metadata
 * the invariant checker validates the rendered PDFs against (paper numbering,
 * marks, figure expectations after the renderer's ink-agreement dedup, text
 * anchors for figure containment).
 *
 *   npx tsx scripts/phase7_driver.ts
 */

import { readFileSync, readdirSync, statSync, writeFileSync } from "fs";
import { join, basename } from "path";
import {
  assembleDraft,
  paperNumbering,
  seededRng,
  snapForPool,
  totalMarks,
  type BuildSpec,
  type PaperTarget,
  type Strategy,
  type Spread,
  type RampShape,
} from "../src/lib/assemble";
import type { Question } from "../src/lib/types";

const BANK = "/home/z/my-project/pipeline/bank";
const OUT = "/tmp/phase7-runs.json";
const MASTER_SEED = 20261201;

/** The renderer's ink-agreement dedup decisions (validated bank-wide by the
 *  phase 4 gate G2.1): crops fully contained in a sibling crop of the SAME
 *  question whose pixels agree are never drawn. The bank is frozen, so these
 *  two paths are the complete, paper-independent dropped set. */
const DEDUP_DROPPED = new Set<string>([
  "/figures/2024-oct/Q11_f11.png",
  "/figures/2025-jan/Q18_f19.png",
]);

/** The one crop rebuilt as a vector lattice instead of an image (phase 4 G1). */
const VECTOR_GRID = "/figures/2024-oct/Q11_f12.png";

function loadBank(): Question[] {
  const out: Question[] = [];
  for (const key of readdirSync(BANK)) {
    const p = join(BANK, key);
    if (!statSync(p).isDirectory() || key.startsWith(".")) continue;
    const recs = JSON.parse(readFileSync(join(p, "bank.json"), "utf-8"));
    out.push(...recs);
  }
  return out;
}

/** Normalize a bank record exactly like scripts/seed.ts does before export. */
function normalize(key: string, r: any): Question {
  const fix = (p: string) => `/figures/${key}/${basename(p)}`;
  return {
    ...r,
    stem: { ...r.stem, figures: (r.stem?.figures ?? []).map((f: any) => ({ ...f, path: fix(f.path) })) },
    parts: (r.parts ?? []).map((p: any) => ({
      ...p,
      figures: (p.figures ?? []).map((f: any) => ({ ...f, path: fix(f.path) })),
      subparts: (p.subparts ?? []).map((sp: any) => ({
        ...sp,
        figures: (sp.figures ?? []).map((f: any) => ({ ...f, path: fix(f.path) })),
      })),
    })),
    optionsFigure: r.optionsFigure
      ? { ...r.optionsFigure, path: fix(r.optionsFigure.path) }
      : null,
    ms: {
      ...r.ms,
      rows: (r.ms?.rows ?? []).map((row: any) => ({
        ...row,
        markingPoints: (row.markingPoints ?? []).map((mp: any) => ({
          ...mp,
          image: mp.image ? fix(mp.image) : null,
        })),
      })),
    },
  } as Question;
}

/** Crops that carry a baked "(Source: …)" credit are trimmed above it and the
 *  credit prints as text (phase 4 G3) — the renderer lowers rect[3] to
 *  cut - 2.5, so the drawn height shrinks accordingly. Same map as pdf.ts. */
const CREDIT_BAKED: Record<string, number> = {
  "/figures/2025-jan/Q13_f12.png": 332.0,
  "/figures/2025-jan/Q18_f20.png": 246.2,
  "/figures/2025-jun/Q18_f23.png": 277.9,
};

interface FigureExpectation {
  path: string;
  /** source rect [x0, y0, x1, y1] in source-page points */
  rect: number[] | null;
  /** the width the renderer should draw it at (optionsFigure: fit-scaled) */
  expectedW: number | null;
  /** the height the renderer should draw it at (trim-aware) */
  expectedH: number | null;
  kind: "figure" | "optionsFigure" | "vectorGrid";
  /** which text block the figure belongs to: the stem or a (sub)part */
  owner: string;
}

interface RunMeta {
  run: number;
  label: string;
  spec: BuildSpec;
  seed: number;
  pool: { kind: string; topics: string[]; questions: number; marks: number };
  ids: string[];
  numbering: Record<string, number>;
  questions: Array<{
    id: string;
    n: number;
    type: string;
    marks: number;
    topic: string;
    difficulty: string;
    sessionKey: string;
    anchors: { stem: string[]; parts: Array<{ key: string; anchor: string }> };
    figures: FigureExpectation[];
  }>;
  expected: {
    count: number;
    marks: number;
    sectionA: { count: number; marks: number };
    sectionB: { count: number; marks: number };
  };
}

const master = seededRng(MASTER_SEED);
const pick = <T,>(arr: T[]): T => arr[Math.floor(master() * arr.length)];
const randInt = (lo: number, hi: number) => lo + Math.floor(master() * (hi - lo + 1));

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(master() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function questionMeta(key: string, q: Question, n: number) {
  const clean = (s: string) => !!s && !/\^\{|_\{/.test(s);
  // up to 5 stem-line anchors (the stem may flow across a page break with its
  // figure glued to a later line), preferring markup-free lines
  const stemAnchors: string[] = [];
  const stemLines: string[] = q.stem?.lines ?? [];
  const stemCands = stemLines.filter((l) => (l ?? "").trim().length >= 12);
  const seenStem = new Set<string>();
  for (const l of [...stemCands.filter(clean), ...stemCands]) {
    const t = (l ?? "").trim();
    const a = t.slice(0, 40);
    if (!seenStem.has(a)) {
      seenStem.add(a);
      stemAnchors.push(a);
    }
    if (stemAnchors.length >= 5) break;
  }
  const partAnchors: Array<{ key: string; anchor: string }> = [];
  const figures: FigureExpectation[] = [];
  const pushFig = (f: any, kind: FigureExpectation["kind"], owner: string) => {
    if (!f?.path) return;
    if (DEDUP_DROPPED.has(f.path)) return; // never drawn (phase 4 G2.1)
    const rect = f.rect ?? null;
    let expectedW: number | null = null;
    let expectedH: number | null = null;
    if (kind === "optionsFigure" && rect && rect.length === 4) {
      const w = rect[2] - rect[0], h = rect[3] - rect[1];
      const scale = Math.min(1, 300 / h, 452.7 / w); // the renderer's option-crop fit
      expectedW = w * scale;
      expectedH = h * scale;
    } else if (rect && rect.length === 4) {
      // drawn at source width (phase 4 G4.1); trimmed crops lose their baked
      // credit strip, so the drawn height stops 2.5pt above the credit (G3)
      expectedW = rect[2] - rect[0];
      expectedH = rect[3] - rect[1];
      const cut = CREDIT_BAKED[f.path];
      if (cut !== undefined) expectedH = Math.min(expectedH, cut - rect[1] - 2.5);
    }
    figures.push({
      path: f.path,
      rect,
      expectedW,
      expectedH,
      kind: f.path === VECTOR_GRID ? "vectorGrid" : kind,
      owner,
    });
  };
  for (const f of q.stem?.figures ?? []) pushFig(f, "figure", "stem");
  for (const p of q.parts ?? []) {
    const pKey = `part:${p.label ?? "null"}`;
    for (const f of p.figures ?? []) pushFig(f, "figure", pKey);
    for (const sp of p.subparts ?? []) {
      const spKey = `subpart:${p.label ?? "null"}:${sp.label ?? "null"}`;
      for (const f of sp.figures ?? []) pushFig(f, "figure", spKey);
      const spLines: string[] = sp.lines ?? [];
      const spCands = spLines.filter((l) => (l ?? "").trim().length >= 12);
      // first two lines: a (sub)part may flow across a page break with its figure;
      // continuation lines print WITHOUT the label prefix
      const seenSp = new Set<string>();
      for (const spLine of [...spCands.filter(clean), ...spCands]) {
        const t = spLine.trim();
        const a = (sp.label && partAnchors.filter((x) => x.key === spKey).length === 0
          ? `(${sp.label}) ${t.slice(0, 36)}` : t.slice(0, 40));
        if (!seenSp.has(a)) {
          seenSp.add(a);
          partAnchors.push({ key: spKey, anchor: a });
        }
        if (partAnchors.filter((x) => x.key === spKey).length >= 2) break;
      }
    }
    const lines: string[] = p.lines ?? [];
    const cands = lines.filter((l) => (l ?? "").trim().length >= 12);
    const seenP = new Set<string>();
    for (const pickLine of [...cands.filter(clean), ...cands]) {
      const t = pickLine.trim();
      const a = (p.label && partAnchors.filter((x) => x.key === pKey).length === 0
        ? `(${p.label}) ${t.slice(0, 36)}` : t.slice(0, 40));
      if (!seenP.has(a)) {
        seenP.add(a);
        partAnchors.push({ key: pKey, anchor: a });
      }
      if (partAnchors.filter((x) => x.key === pKey).length >= 2) break;
    }
  }
  if (q.optionsFigure && !(q.options?.length === 4)) pushFig(q.optionsFigure, "optionsFigure", "stem");
  return {
    id: q.questionId,
    n,
    type: q.type,
    marks: q.totalMarks,
    topic: q.topic,
    difficulty: q.difficulty,
    sessionKey: q.sessionKey,
    anchors: { stem: stemAnchors, parts: partAnchors },
    figures,
  };
}

function makeRun(run: number, label: string, pool: Question[], poolKind: string, poolTopics: string[], spec: BuildSpec, seed: number): RunMeta {
  const ids = assembleDraft(pool, spec, [], seededRng(seed));
  const qs = ids.map((id) => pool.find((q) => q.questionId === id)!);
  const numbering = paperNumbering(qs);
  const mcqCount = qs.filter((q) => q.type === "mcq").length;
  const bankByKey = new Map<string, Question[]>();
  for (const q of qs) {
    const key = q.sessionKey;
    if (!bankByKey.has(key)) bankByKey.set(key, JSON.parse(readFileSync(join(BANK, key, "bank.json"), "utf-8")));
  }
  const questions = qs.map((q) => questionMeta(q.sessionKey, q, numbering.get(q.questionId)!));
  const secA = qs.slice(0, mcqCount);
  const secB = qs.slice(mcqCount);
  return {
    run, label, spec, seed,
    pool: { kind: poolKind, topics: poolTopics, questions: pool.length, marks: totalMarks(pool) },
    ids,
    numbering: Object.fromEntries(numbering),
    questions,
    expected: {
      count: qs.length,
      marks: totalMarks(qs),
      sectionA: { count: secA.length, marks: totalMarks(secA) },
      sectionB: { count: secB.length, marks: totalMarks(secB) },
    },
  };
}

function main() {
  const bank = loadBank();
  const topics = [...new Set(bank.map((q) => q.topic))];
  console.log(`bank: ${bank.length} questions, ${topics.length} topics, ${totalMarks(bank)} marks`);

  const runs: RunMeta[] = [];

  // ---- runs 1-8: stratified randomization over the builder space ------------
  // every strategy twice, paired targets spanning count-led and marks-led
  // shapes, every spread ≥2, ramps spread across the progressive runs;
  // pools full-bank except three topic-subset runs; one run carries the
  // real-booklet shape (19 Q · 80 marks / 90 min).
  const strategies = shuffled<Strategy>(["quick", "chapter", "coverage", "progressive", "quick", "chapter", "coverage", "progressive"]);
  const markLed = shuffled([true, false, true, false, true, false, true, false]);
  const spreads = shuffled<Spread>(["balanced", "hardest-first", "recent-first", "balanced", "hardest-first", "recent-first", "balanced", "hardest-first"]);
  const ramps = shuffled<RampShape>(["steady", "late-surge", "quick-climb"]);
  const subsetRuns = new Set(shuffled([1, 2, 3, 4, 5, 6, 7, 8]).slice(0, 3));
  const BOOKLET_SHAPE_RUN = 5; // the stratified real-booklet run (19 Q · 80 marks)

  let rampIdx = 0;
  for (let i = 0; i < 8; i++) {
    const run = i + 1;
    const strategy = strategies[i];
    const spread = spreads[i];
    const ramp = strategy === "progressive" ? ramps[rampIdx++ % ramps.length] : "steady";
    let target: PaperTarget;
    if (run === BOOKLET_SHAPE_RUN) {
      target = { count: 19, marks: 80 }; // the real WPH11 booklet: 80 marks ≈ 90 minutes
    } else if (markLed[i]) {
      const marks = randInt(30, 76);
      target = { count: Math.max(3, Math.round(marks / 4.2)), marks };
    } else {
      const count = randInt(10, 22);
      target = { count, marks: Math.round(count * (3.4 + master() * 1.4)) };
    }
    target = snapForPool(bank, target.count, target.marks);

    let pool = bank;
    let poolKind = "full bank";
    let poolTopics: string[] = [...topics];
    if (subsetRuns.has(run)) {
      const size = randInt(3, 5);
      poolTopics = shuffled(topics).slice(0, size);
      pool = bank.filter((q) => poolTopics.includes(q.topic));
      poolKind = `topic subset (${size} topics)`;
    }
    const spec: BuildSpec = { strategy, target, ramp, spread };
    const seed = randInt(1, 1_000_000);
    runs.push(makeRun(run, `R${run} ${strategy}/${target.count}Q·${target.marks}M/${spread}${strategy === "progressive" ? "/" + ramp : ""}`,
      pool.map((q) => normalize(q.sessionKey, q as any)), poolKind, poolTopics, spec, seed));
  }

  // ---- run 9: written-only pool (Section A absent) --------------------------
  {
    const pool = bank.filter((q) => q.type !== "mcq");
    const spec: BuildSpec = { strategy: "quick", target: { count: 15, marks: 60 }, ramp: "steady", spread: "hardest-first" };
    runs.push(makeRun(9, "R9 edge: written-only pool, no Section A",
      pool.map((q) => normalize(q.sessionKey, q as any)), "type filter: written only", [...topics], spec, randInt(1, 1_000_000)));
  }

  // ---- run 10: MCQ-only pool (Section B absent) ------------------------------
  {
    const pool = bank.filter((q) => q.type === "mcq");
    const spec: BuildSpec = { strategy: "progressive", target: { count: 30, marks: 30 }, ramp: "quick-climb", spread: "balanced" };
    runs.push(makeRun(10, "R10 edge: MCQ-only pool, no Section B",
      pool.map((q) => normalize(q.sessionKey, q as any)), "type filter: MCQ only", [...topics], spec, randInt(1, 1_000_000)));
  }

  for (const r of runs) {
    const figQs = r.questions.filter((q) => q.figures.length > 0).length;
    console.log(
      `run ${r.run}: ${r.label} | seed ${r.seed} | pool ${r.pool.kind} ${r.pool.questions}q/${r.pool.marks}m` +
      ` -> ${r.expected.count}q ${r.expected.marks}m (A:${r.expected.sectionA.count} B:${r.expected.sectionB.count}) | ${figQs} figure questions`
    );
  }

  writeFileSync(OUT, JSON.stringify({ masterSeed: MASTER_SEED, runs }, null, 1));
  console.log(`\nwrote ${OUT}`);
}

main();
