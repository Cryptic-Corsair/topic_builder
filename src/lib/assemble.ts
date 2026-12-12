/**
 * assemble.ts — the strategy layer of the builder (roadmap S3, rebuilt D22).
 *
 * Pure functions, no React / store imports, deterministic when given an rng:
 * `assembleDraft(pool, spec, reserved, rng)` returns the ordered question ids
 * of a draft, so the same engine runs in the app and in the phase 6 gate
 * probe (scripts/phase6_assemble_probe.ts).
 *
 * The paper target is now a PAIR — exactly `count` questions and exactly
 * `marks` marks (e.g. 14 Q · 57 M). Whether a pair is achievable from a pool
 * is subset-sum with cardinality: bitset DP (`reachability`) over the pool's
 * marks. The engine always lands the pair exactly when achievable and snaps
 * to the nearest achievable pair when not — the UI computes the same
 * feasibility live so the user aims at targets that exist. Selection is by
 * strategy (preference order); the final order is by spread (or by the ramp
 * for the progressive strategy) and always mirrors the printed paper:
 * Section A (MCQs) first, then Section B.
 */

import type { Question } from "@/lib/types";

export type Strategy = "quick" | "chapter" | "coverage" | "progressive";
export type RampShape = "steady" | "late-surge" | "quick-climb";
export type Spread = "balanced" | "hardest-first" | "recent-first";

/** The paper's size: exactly `count` questions summing to exactly `marks`. */
export interface PaperTarget {
  count: number;
  marks: number;
}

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
  target: PaperTarget;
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

/* ------------------------------------------------------------ feasibility */
//
// Which (n, marks) pairs a pool can hit EXACTLY: a bounded 0/1 knapsack over
// each question's marks, kept as one bitset row per question count. A row's
// bit s is set iff some n-question subset sums to exactly s marks. The same
// math powers the engine's snapping and the rail's live target UI, so the
// interface never offers a target the engine can't build.

function wordsFor(maxM: number): number {
  return (maxM >> 5) + 1;
}

function hasBit(row: Uint32Array, s: number): boolean {
  return s >= 0 && s < row.length * 32 && (row[s >> 5] & (1 << (s & 31))) !== 0;
}

/** row |= (src << m); bits shifted past the row's width are dropped. */
function orShift(row: Uint32Array, src: Uint32Array, m: number): void {
  const k = m >> 5;
  const b = m & 31;
  for (let w = row.length - 1; w >= k; w--) {
    const from = w - k;
    if (from >= src.length) continue;
    const v = b === 0 ? src[from] : (src[from] << b) | (from > 0 ? src[from - 1] >>> (32 - b) : 0);
    row[w] |= v;
  }
}

export interface Feasibility {
  /** rows[n] = bitset of total marks reachable with EXACTLY n questions. */
  rows: Uint32Array[];
  maxN: number;
  maxM: number;
}

/** Subset-sum-with-cardinality over the pool's marks, capped at maxN/maxM. */
export function reachability(pool: Question[], maxN: number, maxM: number): Feasibility {
  const words = wordsFor(maxM);
  const rows: Uint32Array[] = [];
  for (let n = 0; n <= Math.max(0, maxN); n++) rows.push(new Uint32Array(words));
  rows[0][0] = 1; // zero questions, zero marks
  for (const q of pool) {
    const m = q.totalMarks;
    if (m > maxM) continue; // cannot sit inside any sum ≤ maxM
    for (let n = maxN - 1; n >= 0; n--) orShift(rows[n + 1], rows[n], m);
  }
  return { rows, maxN, maxM };
}

export function reachableAt(f: Feasibility, n: number, s: number): boolean {
  if (n < 0 || n >= f.rows.length) return false;
  return hasBit(f.rows[n], s);
}

/** Nearest total (≤, ≥ tie-broken down) reachable with exactly n questions. */
export function nearestMarks(f: Feasibility, n: number, s: number): number | null {
  if (n < 0 || n >= f.rows.length) return null;
  const row = f.rows[n];
  for (let d = 0; d <= f.maxM; d++) {
    if (hasBit(row, s - d)) return s - d;
    if (hasBit(row, s + d)) return s + d;
  }
  return null; // empty row (n beyond the pool, or every sum exceeds maxM)
}

/** Next reachable total strictly past `from` in direction `dir` at exactly
 *  n questions — the marks stepper's "skip impossible numbers" walk. */
export function nextReachable(f: Feasibility, n: number, from: number, dir: 1 | -1): number | null {
  if (n < 0 || n >= f.rows.length) return null;
  const row = f.rows[n];
  let s = from + dir;
  while (s >= 0 && s <= f.maxM) {
    if (hasBit(row, s)) return s;
    s += dir;
  }
  return null;
}

/** The achievable pair closest to the wish: exact → same-count nearest marks
 *  → nearest count. Always returns something when the pool is non-empty. */
export function snapTarget(f: Feasibility, count: number, marks: number): PaperTarget {
  const c = Math.max(0, Math.min(f.maxN, count));
  const m = Math.max(0, Math.min(f.maxM, marks));
  if (reachableAt(f, c, m)) return { count: c, marks: m };
  const same = nearestMarks(f, c, m);
  if (same !== null) return { count: c, marks: same };
  for (let dc = 1; dc <= f.maxN; dc++) {
    for (const c2 of [c - dc, c + dc]) {
      if (c2 < 0 || c2 > f.maxN) continue;
      const m2 = nearestMarks(f, c2, m);
      if (m2 !== null) return { count: c2, marks: m2 };
    }
  }
  return { count: 0, marks: 0 }; // empty pool — nothing is achievable
}

/** Convenience snap over a raw pool (single DP, full marks range). */
export function snapForPool(pool: Question[], count: number, marks: number): PaperTarget {
  if (!pool.length) return { count: 0, marks: 0 };
  const maxN = Math.min(pool.length, Math.max(0, count));
  const maxM = totalMarks(pool);
  return snapTarget(reachability(pool, maxN, maxM), count, marks);
}

/* ------------------------------------------------------------- estimates */

export interface Estimate {
  count: number;
  marks: number;
  minutes: number;
  /** true iff the RAW target is exactly achievable from the pool. */
  exact: boolean;
}

/** What the current pool + target will actually produce (target or its snap). */
export function estimateDraft(pool: Question[], spec: BuildSpec): Estimate {
  if (!pool.length) return { count: 0, marks: 0, minutes: 0, exact: false };
  const raw = spec.target;
  const maxN = Math.min(pool.length, Math.max(0, raw.count));
  const reach = reachability(pool, maxN, Math.max(0, raw.marks));
  const snapped = snapTarget(reach, raw.count, raw.marks);
  const exact = raw.count <= pool.length && reachableAt(reach, raw.count, raw.marks);
  return {
    count: snapped.count,
    marks: snapped.marks,
    minutes: Math.round(snapped.marks * MINUTES_PER_MARK),
    exact,
  };
}

export function totalMarks(qs: Question[]): number {
  return qs.reduce((a, q) => a + q.totalMarks, 0);
}

/* -------------------------------------------------------------- picking */

/** Ranked ordering of the pool per strategy (selection semantics). Since
 *  D22 the target is an exact (count, marks) pair, so the strategies pace
 *  marks toward the pair's per-question average — the exactness solver
 *  then only needs to trim the tail, and the strategy's shape (topic mix,
 *  ramp, weights) survives the exactness constraint. */
function strategyOrder(avail: Question[], spec: BuildSpec, estCount: number, rng: Rng): Question[] {
  /** the pair's per-question ideal — what "paced" questions aim at */
  const ideal = spec.target.count > 0 ? spec.target.marks / spec.target.count : estCount > 0 ? avail.reduce((a, q) => a + q.totalMarks, 0) / avail.length : 4;
  const byPace = (a: Question, b: Question) => Math.abs(a.totalMarks - ideal) - Math.abs(b.totalMarks - ideal);
  switch (spec.strategy) {
    case "quick":
      return shuffle(avail, rng);

    case "chapter": {
      // Weighted interleave by topic size (the E–S exponential-clock race,
      // redrawn each turn): a topic with twice the questions contributes ~
      // twice as many picks — while each topic's own stream is paced toward
      // the pair's average so the exact solver trims only the tail.
      const byTopic = new Map<string, Question[]>();
      for (const q of shuffle(avail, rng)) {
        const arr = byTopic.get(q.topic) ?? [];
        arr.push(q);
        byTopic.set(q.topic, arr);
      }
      for (const arr of byTopic.values()) arr.sort(byPace); // pace: nearest-average first
      const out: Question[] = [];
      const sizes = [...byTopic.entries()].map(([t, arr]) => [t, arr.length] as const);
      while (out.length < avail.length) {
        let best: string | null = null;
        let bestKey = -1;
        for (const [t, w] of sizes) {
          const arr = byTopic.get(t)!;
          if (!arr.length) continue;
          const key = Math.pow(rng(), 1 / w); // E–S weight for this turn
          if (key > bestKey) {
            bestKey = key;
            best = t;
          }
        }
        if (best === null) break;
        out.push(byTopic.get(best)!.shift()!);
      }
      return out;
    }

    case "coverage": {
      // Scarcest-topic-first round robin: every topic contributes before any
      // topic repeats, even spread. Each topic's own stream is paced toward
      // the pair's average (nearest-average first, ties by the shuffle), so
      // the first pass itself lands near the target marks and the exact
      // solver keeps the full coverage.
      const byTopic = new Map<string, Question[]>();
      for (const q of shuffle(avail, rng)) {
        const arr = byTopic.get(q.topic) ?? [];
        arr.push(q);
        byTopic.set(q.topic, arr);
      }
      for (const arr of byTopic.values()) arr.sort(byPace);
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
      // so the exact-target solver below always has the full pool to draw on.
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

/** Exactly `target.count` questions summing to exactly `target.marks`,
 *  taken greedily down the preference order: a candidate is taken iff the
 *  candidates strictly after it can complete the remainder (suffix bitset DP
 *  over exactly-n rows). That is the lexicographically best exact subset the
 *  ranked order admits — the strategy's preference is maximised while the
 *  pair lands exactly. */
function takeExact(order: Question[], target: PaperTarget): Question[] {
  const N = target.count;
  const M = target.marks;
  if (N <= 0 || M <= 0) return [];
  if (N >= order.length) return [...order]; // the whole pool is the only N-subset
  const words = wordsFor(M);
  // suffix[i][n] = bitset of sums achievable with EXACTLY n of order[i..]
  const suffix: Uint32Array[][] = new Array(order.length + 1);
  const last: Uint32Array[] = [];
  for (let n = 0; n <= N; n++) last.push(new Uint32Array(words));
  last[0][0] = 1;
  suffix[order.length] = last;
  for (let i = order.length - 1; i >= 0; i--) {
    const next = suffix[i + 1];
    const cur: Uint32Array[] = [];
    for (let n = 0; n <= N; n++) cur.push(next[n].slice());
    const m = order[i].totalMarks;
    if (m <= M) {
      for (let n = N; n >= 1; n--) orShift(cur[n], next[n - 1], m);
    }
    suffix[i] = cur;
  }
  const taken: Question[] = [];
  let k = 0;
  let s = 0;
  for (let i = 0; i < order.length && k < N; i++) {
    const m = order[i].totalMarks;
    if (s + m > M) continue;
    if (hasBit(suffix[i + 1][N - k - 1], M - s - m)) {
      taken.push(order[i]);
      k++;
      s += m;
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
 * Assemble a draft: pick exactly target.count questions summing to exactly
 * target.marks (snapped to the nearest achievable pair when the pool can't
 * hit the wish exactly). Locked slots (`reserved`) are already in the paper,
 * so their count and marks are subtracted from the target before solving.
 * The spread is applied WITHIN each section (after the Section A / Section B
 * split, which mirrors the printed paper's layout) so interleaving survives
 * the split — removing the MCQs from a globally interleaved sequence would
 * otherwise reunite same-topic written questions into runs.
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
  // the locked questions stay in their slots and count toward the target
  const resQs = pool.filter((q) => reservedSet.has(q.questionId));
  const eff: PaperTarget = {
    count: spec.target.count - resQs.length,
    marks: spec.target.marks - totalMarks(resQs),
  };
  if (eff.count <= 0 || eff.marks <= 0) return [];
  // sums beyond the pool's own total are unreachable — cap the DP there
  const reach = reachability(avail, Math.min(eff.count, avail.length), Math.min(eff.marks, totalMarks(avail)));
  const target = snapTarget(reach, eff.count, eff.marks);
  if (target.count <= 0 || target.marks <= 0) return [];
  const order = strategyOrder(avail, spec, target.count, rng);
  const taken = takeExact(order, target);
  const mcq = taken.filter((q) => q.type === "mcq");
  const written = taken.filter((q) => q.type !== "mcq");
  // progressive: the ramp is the presentation — the picked set's difficulty
  // climbs through the paper (stable sort keeps the ramp walk's tie order)
  const spreadOne = (qs: Question[]) =>
    spec.strategy === "progressive"
      ? [...qs].sort((a, b) => (DIFF_RANK[a.difficulty] ?? 1) - (DIFF_RANK[b.difficulty] ?? 1))
      : spreadOrder(qs, spec, rng);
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
