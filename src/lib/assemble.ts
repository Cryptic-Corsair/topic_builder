/**
 * assemble.ts — the strategy layer of the builder (roadmap S3).
 *
 * Pure functions, no React / store imports, deterministic when given an rng:
 * `assembleDraft(pool, spec, reserved, rng)` returns the ordered question ids
 * of a draft, so the same engine runs in the app and in the phase 6 gate
 * probe (scripts/phase6_assemble_probe.ts).
 *
 * Targets can be set three ways — question count, total marks, or total time
 * (the real booklet's 90 min per 80 marks). Selection is by strategy; the
 * final order is by spread (or by the ramp for the progressive strategy) and
 * always mirrors the printed paper: Section A (MCQs) first, then Section B.
 */

import type { Question } from "@/lib/types";

export type Strategy = "quick" | "chapter" | "coverage" | "progressive";
export type TargetMode = "count" | "marks" | "time";
export type RampShape = "steady" | "late-surge" | "quick-climb";
export type Spread = "balanced" | "hardest-first" | "recent-first";

export const STRATEGIES: { key: Strategy; label: string; hint: string }[] = [
  { key: "quick", label: "Quick Random", hint: "Random questions that match your filters" },
  { key: "chapter", label: "Chapter-Weighted", hint: "Topic mix tracks the bank — bigger chapters contribute more" },
  { key: "coverage", label: "Full Coverage", hint: "Every selected topic appears before any repeats" },
  { key: "progressive", label: "Progressive Difficulty", hint: "Difficulty ramps through the paper" },
];

export const SPREADS: { key: Spread; label: string; hint: string }[] = [
  { key: "balanced", label: "Balanced mix", hint: "Roughly even spread across topics" },
  { key: "hardest-first", label: "Hardest first", hint: "Lead with the trickier questions" },
  { key: "recent-first", label: "Recent first", hint: "Newest sessions lead" },
];

export const RAMP_SHAPES: { key: RampShape; label: string; hint: string }[] = [
  { key: "steady", label: "Steady", hint: "Even climb from easy to hard" },
  { key: "late-surge", label: "Late surge", hint: "Gentle start, hard finish" },
  { key: "quick-climb", label: "Quick climb", hint: "Steps up quickly, eases at the end" },
];

export const MINUTES_PER_MARK = 90 / 80;

export interface BuildSpec {
  strategy: Strategy;
  targetMode: TargetMode;
  /** count (questions) | marks | minutes, per targetMode */
  targetValue: number;
  ramp: RampShape;
  spread: Spread;
}

export type Rng = () => number;

/** Deterministic rng for tests (mulberry32); Math.random in the app. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: T[], rng: Rng = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const DIFF_RANK: Record<string, number> = { easy: 0, medium: 1, hard: 2 };

/** Target difficulty (0..2) at normalised position t (0..1) of the ramp. */
export function rampTarget(shape: RampShape, t: number): number {
  const x = Math.max(0, Math.min(1, t));
  switch (shape) {
    case "steady":
      return 2 * x;
    case "late-surge":
      return 2 * x * x;
    case "quick-climb":
      return 2 * Math.sqrt(x);
  }
}

/** Sessions sort as 2024-jan < 2024-jun < 2024-oct < 2025-jan < 2025-jun. */
export function sessionRank(q: Question): number {
  const s = q.sessionKey ?? "";
  const m = s.match(/^(\d{4})-(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i);
  if (!m) return q.year * 12;
  const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(
    m[2].toLowerCase(),
  );
  return q.year * 12 + (month < 0 ? 0 : month);
}

/* ------------------------------------------------------------ estimates */

export interface Estimate {
  count: number;
  marks: number;
  minutes: number;
}

/** Live estimate of what the current pool + target would produce. */
export function estimateDraft(pool: Question[], spec: BuildSpec): Estimate {
  if (!pool.length) return { count: 0, marks: 0, minutes: 0 };
  const avgMarks = pool.reduce((a, q) => a + q.totalMarks, 0) / pool.length;
  switch (spec.targetMode) {
    case "count": {
      const count = Math.min(spec.targetValue, pool.length);
      const marks = Math.round(count * avgMarks);
      return { count, marks, minutes: Math.round(marks * MINUTES_PER_MARK) };
    }
    case "marks": {
      const marks = Math.min(spec.targetValue, totalMarks(pool));
      const count = Math.max(1, Math.round(marks / avgMarks));
      return { count, marks, minutes: Math.round(marks * MINUTES_PER_MARK) };
    }
    case "time": {
      const minutes = spec.targetValue;
      const marks = Math.round(minutes / MINUTES_PER_MARK);
      const count = Math.max(1, Math.round(marks / avgMarks));
      return { count, marks, minutes };
    }
  }
}

export function totalMarks(qs: Question[]): number {
  return qs.reduce((a, q) => a + q.totalMarks, 0);
}

/* -------------------------------------------------------------- picking */

/** Ranked ordering of the pool per strategy (selection semantics). */
function strategyOrder(avail: Question[], spec: BuildSpec, estCount: number, rng: Rng): Question[] {
  switch (spec.strategy) {
    case "quick":
      return shuffle(avail, rng);

    case "chapter": {
      // Efraimidis–Spirakis weighted sampling: key = rng()^(1/w), w = topic
      // count, so a topic with twice the questions contributes ~ twice as
      // often while the within-topic pick stays random.
      const byTopic = new Map<string, number>();
      for (const q of avail) byTopic.set(q.topic, (byTopic.get(q.topic) ?? 0) + 1);
      return [...avail]
        .map((q) => ({ q, key: Math.pow(rng(), 1 / (byTopic.get(q.topic) ?? 1)) }))
        .sort((a, b) => b.key - a.key)
        .map((x) => x.q);
    }

    case "coverage": {
      // Scarcest-topic-first round robin: every topic contributes before any
      // topic repeats, even spread, random within each topic.
      const byTopic = new Map<string, Question[]>();
      for (const q of shuffle(avail, rng)) {
        const arr = byTopic.get(q.topic) ?? [];
        arr.push(q);
        byTopic.set(q.topic, arr);
      }
      const groups = [...byTopic.values()].sort((a, b) => a.length - b.length);
      const out: Question[] = [];
      let added = true;
      while (added) {
        added = false;
        for (const g of groups) {
          const q = g.shift();
          if (q) {
            out.push(q);
            added = true;
          }
        }
      }
      return out;
    }

    case "progressive": {
      // Greedy walk along the ramp curve: position i aims at difficulty
      // rampTarget(t) and takes the closest remaining question, tie-breaking
      // toward the least-represented topic so the ramp stays topic-mixed.
      // The walk covers the WHOLE pool (no truncation at the estimated count):
      // positions beyond the estimate continue at the end-of-ramp difficulty,
      // so marks/time targets can always be reached.
      const remaining = [...avail];
      const out: Question[] = [];
      const topicCount = new Map<string, number>();
      const n = Math.max(1, estCount);
      while (remaining.length) {
        const i = out.length;
        const t = Math.min(1, i / Math.max(1, n - 1));
        const target = rampTarget(spec.ramp, t);
        let best = 0;
        let bestScore = Infinity;
        for (let j = 0; j < remaining.length; j++) {
          const q = remaining[j];
          const dist = Math.abs((DIFF_RANK[q.difficulty] ?? 1) - target);
          const topicBias = (topicCount.get(q.topic) ?? 0) * 0.25;
          const jitter = rng() * 0.1;
          const score = dist + topicBias + jitter;
          if (score < bestScore) {
            bestScore = score;
            best = j;
          }
        }
        const q = remaining.splice(best, 1)[0];
        topicCount.set(q.topic, (topicCount.get(q.topic) ?? 0) + 1);
        out.push(q);
      }
      return out;
    }
  }
}

/** Take from the ranked order until the target is satisfied. */
function takeToTarget(order: Question[], spec: BuildSpec): Question[] {
  const poolTotal = totalMarks(order);
  if (spec.targetMode === "count") {
    return order.slice(0, Math.min(spec.targetValue, order.length));
  }
  const targetMarks =
    spec.targetMode === "marks"
      ? Math.min(spec.targetValue, poolTotal)
      : Math.min(Math.round(spec.targetValue / MINUTES_PER_MARK), poolTotal);
  if (targetMarks <= 0) return [];
  const taken: Question[] = [];
  let sum = 0;
  for (const q of order) {
    taken.push(q);
    sum += q.totalMarks;
    if (sum >= targetMarks) break;
  }
  // Sweeten the fit: if the overshoot is more than half the last question,
  // look for a lighter swap among the untaken that still reaches the target.
  const last = taken[taken.length - 1];
  if (last && sum - targetMarks > last.totalMarks / 2) {
    let bestSwap: { idx: number; gain: number } | null = null;
    for (let j = taken.length; j < order.length; j++) {
      const cand = order[j];
      const newSum = sum - last.totalMarks + cand.totalMarks;
      if (newSum >= targetMarks && newSum < sum) {
        const gain = sum - newSum;
        if (!bestSwap || gain > bestSwap.gain) bestSwap = { idx: j, gain };
      }
    }
    if (bestSwap) {
      sum -= last.totalMarks - order[bestSwap.idx].totalMarks;
      taken[taken.length - 1] = order[bestSwap.idx];
    }
  }
  return taken;
}

/* ------------------------------------------------------------- ordering */

/** Presentation order of the picked set per spread (ramp keeps its own). */
function spreadOrder(picked: Question[], spec: BuildSpec, rng: Rng): Question[] {
  if (spec.strategy === "progressive") return picked; // the ramp IS the order
  switch (spec.spread) {
    case "hardest-first":
      return shuffle(picked, rng).sort(
        (a, b) => (DIFF_RANK[b.difficulty] ?? 1) - (DIFF_RANK[a.difficulty] ?? 1),
      );
    case "recent-first":
      return shuffle(picked, rng).sort((a, b) => sessionRank(b) - sessionRank(a));
    case "balanced": {
      // Proportional interleave: each topic's j-th question sits at key
      // (j + 0.5) / count, so a dominant topic spreads evenly through the
      // paper instead of pooling into a run at the end (round-robin degrades
      // to runs when buckets are lopsided; this does not).
      const byTopic = new Map<string, Question[]>();
      for (const q of shuffle(picked, rng)) {
        const arr = byTopic.get(q.topic) ?? [];
        arr.push(q);
        byTopic.set(q.topic, arr);
      }
      const keyed: { q: Question; key: number }[] = [];
      for (const arr of byTopic.values()) {
        arr.forEach((q, j) => keyed.push({ q, key: (j + 0.5) / arr.length + rng() * 1e-6 }));
      }
      return keyed.sort((a, b) => a.key - b.key).map((x) => x.q);
    }
  }
}

/** Section A (MCQ) first, then Section B — mirrors buildPaper's numbering. */
export function sectionOrder(qs: Question[]): Question[] {
  return [...qs.filter((q) => q.type === "mcq"), ...qs.filter((q) => q.type !== "mcq")];
}

/**
 * Assemble a draft: pick per strategy to the target, then order. The spread
 * is applied WITHIN each section (after the Section A / Section B split, which
 * mirrors the printed paper's layout) so interleaving survives the split —
 * removing the MCQs from a globally interleaved sequence would otherwise
 * reunite same-topic written questions into runs.
 * `reserved` ids (locked slots) are never picked; they stay in their slot.
 */
export function assembleDraft(
  pool: Question[],
  spec: BuildSpec,
  reserved: string[] = [],
  rng: Rng = Math.random,
): string[] {
  const reservedSet = new Set(reserved);
  const avail = pool.filter((q) => !reservedSet.has(q.questionId));
  if (!avail.length) return [];
  const est = estimateDraft(avail, spec);
  const order = strategyOrder(avail, spec, est.count, rng);
  const taken = takeToTarget(order, spec);
  const mcq = taken.filter((q) => q.type === "mcq");
  const written = taken.filter((q) => q.type !== "mcq");
  const spreadOne = (qs: Question[]) =>
    spec.strategy === "progressive" ? qs : spreadOrder(qs, spec, rng);
  return [...spreadOne(mcq), ...spreadOne(written)].map((q) => q.questionId);
}

/** Paper numbering as buildPaper computes it — Section A first. */
export function paperNumbering(qs: Question[]): Map<string, number> {
  const mcqQs = qs.filter((q) => q.type === "mcq");
  const writtenQs = qs.filter((q) => q.type !== "mcq");
  return new Map<string, number>([
    ...mcqQs.map((q, i) => [q.questionId, i + 1] as [string, number]),
    ...writtenQs.map((q, i) => [q.questionId, mcqQs.length + i + 1] as [string, number]),
  ]);
}
