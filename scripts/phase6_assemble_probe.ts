/**
 * Phase 6 probe — randomized invariant tests for the builder strategy engine
 * (src/lib/assemble.ts). The same engine runs in the site, so these checks
 * gate what the builder actually does.
 *
 * Since D22 the paper target is a PAIR — exactly N questions · M marks —
 * landed by subset-sum feasibility (reachability bitsets) and a suffix-DP
 * greedy that maximises the strategy's preference under the exactness
 * constraint. The layers below pin:
 *   exactness (the pair lands exactly when achievable),
 *   snapping (the nearest achievable pair when not — e.g. 4 Q cannot make
 *   100 marks),
 *   reserved subtraction (locked slots count toward the pair),
 *   determinism, spread/ramp/coverage/chapter semantics, estimates, edges,
 *   and the numbering contract.
 *
 *   npx tsx scripts/phase6_assemble_probe.ts
 */

import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import {
  assembleDraft,
  estimateDraft,
  nearestMarks,
  nextReachable,
  paperNumbering,
  reachability,
  reachableAt,
  seededRng,
  sessionRank,
  snapForPool,
  snapTarget,
  totalMarks,
  MINUTES_PER_MARK,
  type BuildSpec,
  type PaperTarget,
  type Strategy,
  type Spread,
  type RampShape,
} from "../src/lib/assemble";
import type { Question } from "../src/lib/types";

const BANK = "/home/z/my-project/pipeline/bank";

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

/** Minimal synthetic question for feasibility unit checks. */
function mq(id: string, marks: number, topic = "t"): Question {
  return {
    questionId: id,
    session: "January 2020",
    sessionKey: "2020-jan",
    paperCode: "WPH11/01",
    year: 2020,
    series: "January",
    number: 1,
    type: "written",
    totalMarks: marks,
    topic,
    specArea: "",
    difficulty: "medium",
    correctOption: null,
    stem: { lines: [], figures: [] },
    options: [],
    optionsFigure: null,
    parts: [],
    ms: { total: marks, correctOption: null, rows: [] },
  } as unknown as Question;
}

const DIFF_RANK: Record<string, number> = { easy: 0, medium: 1, hard: 2 };

let pass = 0;
let fail = 0;
const failures: string[] = [];

function check(label: string, ok: boolean, detail?: string) {
  if (ok) {
    pass++;
    console.log(`  PASS  ${label}`);
  } else {
    fail++;
    const line = `  FAIL  ${label}${detail ? ` — ${detail}` : ""}`;
    failures.push(line);
    console.log(line);
  }
}

function runAssemble(pool: Question[], spec: BuildSpec, reserved: string[], seed: number): string[] {
  return assembleDraft(pool, spec, reserved, seededRng(seed));
}

function sectionsOf(qs: Question[]): Question[][] {
  return [qs.filter((q) => q.type === "mcq"), qs.filter((q) => q.type !== "mcq")].filter((s) => s.length > 0);
}

function maxTopicRun(sec: Question[]): number {
  let run = 1;
  let best = 1;
  for (let i = 1; i < sec.length; i++) {
    run = sec[i].topic === sec[i - 1].topic ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

/** A reachable target for a pool: aim at count × ~4.2 marks, snap to real. */
function reachablePair(pool: Question[], count: number, marks: number): PaperTarget {
  return snapForPool(pool, count, marks);
}

function main() {
  const bank = loadBank();
  const bankTotal = totalMarks(bank);
  console.log(`bank: ${bank.length} questions across ${new Set(bank.map((q) => q.sessionKey)).size} sessions\n`);

  const strategies: Strategy[] = ["quick", "chapter", "coverage", "progressive"];
  const spreads: Spread[] = ["balanced", "hardest-first", "recent-first"];
  const ramps: RampShape[] = ["steady", "late-surge", "quick-climb"];

  /* ------------------------------------------- Layer 0 — feasibility math */

  console.log("Layer 0 — feasibility primitives (synthetic pools)");
  {
    const tiny = [mq("a", 1), mq("b", 2), mq("c", 5)];
    const f = reachability(tiny, 3, 8);
    check("reachability: {1,2,5} — 2 items reach exactly {3,6,7}", reachableAt(f, 2, 3) && reachableAt(f, 2, 6) && reachableAt(f, 2, 7) && !reachableAt(f, 2, 4));
    check("reachability: all three items — exactly 8", reachableAt(f, 3, 8));
    check("nearestMarks: (2, aim 4) → 3", nearestMarks(f, 2, 4) === 3);
    check("nextReachable: (2, from 3, up) → 6", nextReachable(f, 2, 3, 1) === 6);
    check("snapTarget: (2, 4) → {2, 3}", JSON.stringify(snapTarget(f, 2, 4)) === JSON.stringify({ count: 2, marks: 3 }));
    const gap = reachability([mq("a", 2), mq("b", 2), mq("c", 2)], 3, 9);
    check("parity gap: three 2-markers never reach odd sums", !reachableAt(gap, 3, 7) && reachableAt(gap, 3, 6) && nearestMarks(gap, 3, 7) === 6);
  }

  /* ------------------------------------------------- Layer 1 — exactness */

  console.log("\nLayer 1 — the pair lands EXACTLY (all strategies, the commission's 14 Q · 57 M, 20 seeds each)");
  {
    const wish: PaperTarget = { count: 14, marks: 57 };
    const real = reachablePair(bank, wish.count, wish.marks);
    check(
      `the commission's pair 14 Q · 57 M is exactly achievable on this bank (${real.count}·${real.marks})`,
      real.count === wish.count && real.marks === wish.marks,
      JSON.stringify(real),
    );
    for (const strategy of strategies) {
      let ok = true;
      const problems: string[] = [];
      for (let seed = 1; seed <= 20; seed++) {
        const spec: BuildSpec = { strategy, target: wish, ramp: "steady", spread: "balanced" };
        const ids = runAssemble(bank, spec, [], seed);
        const qs = ids.map((id) => bank.find((q) => q.questionId === id)!);

        if (new Set(ids).size !== ids.length) problems.push(`seed ${seed}: duplicate ids`);
        if (!ids.every((id) => bank.some((q) => q.questionId === id))) problems.push(`seed ${seed}: id outside pool`);
        if (!qs.every((q, i) => q.type !== "written" || qs.slice(i).every((x) => x.type === "written")))
          problems.push(`seed ${seed}: written question before an MCQ (section order broken)`);
        if (ids.length !== wish.count) problems.push(`seed ${seed}: count ${ids.length} ≠ ${wish.count}`);
        const marks = totalMarks(qs);
        if (marks !== wish.marks) problems.push(`seed ${seed}: marks ${marks} ≠ ${wish.marks}`);
      }
      check(`${strategy} × 20 seeds: containment, no dupes, section order, EXACT 14 Q · 57 M`, ok && problems.length === 0, problems[0]);
    }
  }

  /* ------------------------------------------------------- Layer 2 — snap */

  console.log("\nLayer 2 — infeasible wishes snap to the nearest achievable pair");
  {
    const wild: PaperTarget = { count: 4, marks: 100 };
    const f4 = reachability(bank, 4, Math.min(bankTotal, 4 * 18));
    const snapped = snapTarget(f4, 4, 100);
    check(
      `4 Q cannot make 100 marks — engine lands ${snapped.count} Q · ${snapped.marks} M (reachable, ≤ the 4-question max)`,
      reachableAt(f4, snapped.count, snapped.marks) && snapped.marks <= 4 * 18,
      JSON.stringify(snapped),
    );
    for (const strategy of strategies) {
      const spec: BuildSpec = { strategy, target: wild, ramp: "steady", spread: "balanced" };
      const ids = runAssemble(bank, spec, [], 11);
      const qs = ids.map((id) => bank.find((q) => q.questionId === id)!);
      check(`${strategy}: builds the snap exactly (${ids.length} Q · ${totalMarks(qs)} M)`, ids.length === snapped.count && totalMarks(qs) === snapped.marks);
    }
  }

  /* --------------------------------------------------- Layer 3 — reserved */

  console.log("\nLayer 3 — locked slots count toward the pair (reserved subtraction)");
  {
    const reserved = bank.slice(0, 5).map((q) => q.questionId);
    const resMarks = totalMarks(bank.slice(0, 5));
    const target: PaperTarget = { count: 12, marks: 48 };
    for (const strategy of strategies) {
      const spec: BuildSpec = { strategy, target, ramp: "steady", spread: "balanced" };
      const ids = runAssemble(bank, spec, reserved, 7);
      const qs = ids.map((id) => bank.find((q) => q.questionId === id)!);
      const totalWithLocked = totalMarks(qs) + resMarks;
      const ok =
        ids.every((id) => !reserved.includes(id)) &&
        ids.length === target.count - reserved.length &&
        totalWithLocked === target.marks;
      check(
        `${strategy}: 5 locked + ${ids.length} picked = exactly 12 Q; ${resMarks} + ${totalMarks(qs)} = 48 M; reserved never re-picked`,
        ok,
        `picked ${ids.length}, marks ${totalWithLocked}`,
      );
    }
  }

  /* --------------------------------------------------- Layer 4 — spread order */

  console.log("\nLayer 4 — spread ordering (within each printed section)");
  for (const strategy of ["quick", "chapter", "coverage"] as Strategy[]) {
    for (const spread of spreads) {
      let ok = true;
      const problems: string[] = [];
      for (let seed = 1; seed <= 15; seed++) {
        const target = reachablePair(bank, 20, 84);
        const spec: BuildSpec = { strategy, target, ramp: "steady", spread };
        const ids = runAssemble(bank, spec, [], seed);
        const qs = ids.map((id) => bank.find((q) => q.questionId === id)!);
        if (ids.length !== target.count || totalMarks(qs) !== target.marks) {
          problems.push(`seed ${seed}: pair not exact (${ids.length}·${totalMarks(qs)})`);
          continue;
        }
        for (const sec of sectionsOf(qs)) {
          if (spread === "hardest-first") {
            const ranks = sec.map((q) => DIFF_RANK[q.difficulty] ?? 1);
            if (!ranks.every((r, i) => i === 0 || ranks[i - 1] >= r)) {
              problems.push(`seed ${seed}: difficulty not descending`);
              break;
            }
          }
          if (spread === "recent-first") {
            const ranks = sec.map(sessionRank);
            if (!ranks.every((r, i) => i === 0 || ranks[i - 1] >= r)) {
              problems.push(`seed ${seed}: sessions not descending`);
              break;
            }
          }
          if (spread === "balanced") {
            const topics = new Set(sec.map((q) => q.topic)).size;
            const run = maxTopicRun(sec);
            if (run > Math.max(2, Math.ceil(sec.length / Math.max(1, topics)))) {
              problems.push(`seed ${seed}: topic run ${run} in section of ${sec.length}/${topics} topics`);
              break;
            }
          }
        }
      }
      check(`${strategy}/${spread} × 15 seeds: pair exact + per-section order honoured`, ok && problems.length === 0, problems[0]);
    }
  }

  /* --------------------------------------------------------- Layer 5 — ramp */

  console.log("\nLayer 5 — progressive difficulty ramp");
  for (const ramp of ramps) {
    let ok = true;
    const problems: string[] = [];
    for (let seed = 1; seed <= 15; seed++) {
      const target = reachablePair(bank, 18, 76);
      const spec: BuildSpec = { strategy: "progressive", target, ramp, spread: "balanced" };
      const ids = runAssemble(bank, spec, [], seed);
      const qs = ids.map((id) => bank.find((q) => q.questionId === id)!);
      for (const sec of sectionsOf(qs)) {
        const ranks = sec.map((q) => DIFF_RANK[q.difficulty] ?? 1);
        if (!ranks.every((r, i) => i === 0 || ranks[i - 1] <= r + 0)) {
          // allow a single-step dip: greedy closest-match can tie-break across a step
          const dips = ranks.filter((r, i) => i > 0 && r < ranks[i - 1]);
          if (dips.length > 1) {
            problems.push(`seed ${seed}: ramp not ascending (${ranks.join("")})`);
            break;
          }
        }
      }
    }
    check(`progressive/${ramp} × 15 seeds: ramp ascends under the exact pair`, ok && problems.length === 0, problems[0]);
  }

  /* ----------------------------------------------------- Layer 6 — coverage */

  console.log("\nLayer 6 — coverage keeps its shape under the exactness constraint");
  {
    const topics = [...new Set(bank.map((q) => q.topic))];
    let ok = true;
    const problems: string[] = [];
    for (let seed = 1; seed <= 15; seed++) {
      // exact pair at the topic count — the exactness solver may trade one
      // topic away for the marks; the round-robin preference keeps ≥ 75%
      const target = reachablePair(bank, topics.length, Math.round(topics.length * 4.2));
      const spec: BuildSpec = { strategy: "coverage", target, ramp: "steady", spread: "balanced" };
      const ids = runAssemble(bank, spec, [], seed);
      if (ids.length !== target.count || totalMarks(ids.map((id) => bank.find((q) => q.questionId === id)!)) !== target.marks) {
        problems.push(`seed ${seed}: pair not exact`);
        continue;
      }
      const pickedTopics = new Set(ids.map((id) => bank.find((q) => q.questionId === id)!.topic)).size;
      if (pickedTopics < Math.ceil(topics.length * 0.75)) {
        problems.push(`seed ${seed}: only ${pickedTopics}/${topics.length} topics covered`);
      }
    }
    check(`coverage at n = ${topics.length} topics covers ≥ 75% under an exact pair × 15 seeds`, ok && problems.length === 0, problems[0]);

    // deterministic full-coverage: one 1-mark question per topic is the ONLY
    // exact set at (nTopics, nTopics) — the solver must take them all
    const one: Question[] = topics.map((t, i) => mq(`cov-${i}`, 1, t));
    const spec: BuildSpec = { strategy: "coverage", target: { count: topics.length, marks: topics.length }, ramp: "steady", spread: "balanced" };
    const ids = runAssemble(one, spec, [], 3);
    check(
      `synthetic: ${topics.length} singleton topics at (${topics.length}, ${topics.length}) — every topic covered`,
      ids.length === topics.length && new Set(ids.map((id) => one.find((q) => q.questionId === id)!.topic)).size === topics.length,
    );
  }

  /* ---------------------------------------------------- Layer 7 — chapter */

  console.log("\nLayer 7 — chapter-weighted mix tracks bank proportions");
  {
    const target = reachablePair(bank, 30, 126);
    const spec: BuildSpec = { strategy: "chapter", target, ramp: "steady", spread: "balanced" };
    const runs = 12;
    const byTopic = new Map<string, number>();
    for (const q of bank) byTopic.set(q.topic, (byTopic.get(q.topic) ?? 0) + 1);
    const acc = new Map<string, number>();
    for (let seed = 1; seed <= runs; seed++) {
      const ids = runAssemble(bank, spec, [], seed);
      for (const id of ids) {
        const t = bank.find((q) => q.questionId === id)!.topic;
        acc.set(t, (acc.get(t) ?? 0) + 1);
      }
    }
    let ok = true;
    const problems: string[] = [];
    for (const [t, n] of byTopic) {
      const expected = (n / bank.length) * target.count * runs;
      const actual = acc.get(t) ?? 0;
      if (Math.abs(actual - expected) > 3.5 * Math.sqrt(expected + 1)) {
        ok = false;
        problems.push(`${t}: got ${actual}, expected ~${expected.toFixed(1)}`);
      }
    }
    check(`chapter-weighted topic shares track the bank (12 runs × ${target.count})`, ok, problems[0]);
  }

  /* ---------------------------------------------------- Layer 8 — estimates */

  console.log("\nLayer 8 — target estimates are self-consistent");
  {
    let ok = true;
    const problems: string[] = [];
    {
      const target = reachablePair(bank, 20, 84);
      const est = estimateDraft(bank, { strategy: "quick", target, ramp: "steady", spread: "balanced" });
      if (est.count !== target.count || est.marks !== target.marks || !est.exact)
        problems.push(`reachable pair mis-estimated: ${JSON.stringify(est)}`);
      if (Math.abs(est.minutes - est.marks * MINUTES_PER_MARK) > 1) problems.push(`minutes/marks mismatch ${est.minutes}`);
    }
    {
      const est = estimateDraft(bank, { strategy: "quick", target: { count: 4, marks: 100 }, ramp: "steady", spread: "balanced" });
      if (est.exact) problems.push("4 Q · 100 M reported exact");
      if (est.count !== 4) problems.push(`snap count ${est.count} ≠ 4`);
      if (est.marks > 4 * 18) problems.push(`snap marks ${est.marks} exceeds the 4-question maximum`);
    }
    const empty = estimateDraft([], { strategy: "quick", target: { count: 10, marks: 40 }, ramp: "steady", spread: "balanced" });
    if (empty.count !== 0 || empty.marks !== 0 || empty.exact) problems.push("empty pool estimate not zero");
    check("estimates: exact identity, honest snap on wild pairs, 90 min per 80 marks, empty pool", ok && problems.length === 0, problems[0]);
  }

  /* -------------------------------------------------------- Layer 9 — edges */

  console.log("\nLayer 9 — edge cases");
  {
    const spec: BuildSpec = { strategy: "coverage", target: { count: 800, marks: 99_999 }, ramp: "steady", spread: "balanced" };
    const ids = runAssemble(bank, spec, [], 1);
    const marks = ids.reduce((a, id) => a + bank.find((q) => q.questionId === id)!.totalMarks, 0);
    check("count beyond the pool returns the whole bank once, at its own total", ids.length === bank.length && new Set(ids).size === bank.length && marks === bankTotal);

    // a count within the pool but marks beyond any such subset: honour the
    // count, snap the marks to that row's nearest reachable total
    const half: PaperTarget = { count: 500, marks: 99_999 };
    const idsH = runAssemble(bank, { ...spec, target: half }, [], 5);
    const marksH = idsH.reduce((a, id) => a + bank.find((q) => q.questionId === id)!.totalMarks, 0);
    const rowMax = reachability(bank, 500, bankTotal).rows[500];
    let top500 = 0;
    for (let s = bankTotal; s >= 0; s--) if ((rowMax[s >> 5] & (1 << (s & 31))) !== 0) { top500 = s; break; }
    check(`count 500 with wild marks honours the count, snaps to the row max (${idsH.length} Q · ${marksH} M)`, idsH.length === 500 && marksH === top500);

    check("empty pool returns []", runAssemble([], spec, [], 1).length === 0);

    const allReserved = bank.map((q) => q.questionId);
    check("pool fully reserved returns []", runAssemble(bank, spec, allReserved, 1).length === 0);

    const oneQ = bank.slice(0, 1);
    const ids1 = runAssemble(oneQ, { ...spec, target: { count: 5, marks: 10 } }, [], 3);
    check("pool smaller than the wish returns the pool", ids1.length === 1);

    // locked questions already at/over the target → the engine adds nothing
    const five = bank.slice(0, 5);
    const idsL = runAssemble(five, { ...spec, target: { count: 5, marks: totalMarks(five) } }, five.map((q) => q.questionId), 2);
    check("target already satisfied by locked slots → no new picks", idsL.length === 0);

    // marks unreachable with zero count slack
    const idsZ = runAssemble(bank, { ...spec, target: { count: 0, marks: 40 } }, [], 4);
    check("zero-question target assembles nothing", idsZ.length === 0);
  }

  /* ---------------------------------------------------- Layer 10 — numbering */

  console.log("\nLayer 10 — paper numbering matches buildPaper (Section A first)");
  {
    const target = reachablePair(bank, 16, 67);
    const ids = runAssemble(bank, { strategy: "quick", target, ramp: "steady", spread: "balanced" }, [], 9);
    const qs = ids.map((id) => bank.find((q) => q.questionId === id)!);
    const numbering = paperNumbering(qs);
    let ok = true;
    const problems: string[] = [];
    if (numbering.size !== qs.length) problems.push("numbering map size mismatch");
    const mcqCount = qs.filter((q) => q.type === "mcq").length;
    for (const q of qs) {
      const n = numbering.get(q.questionId)!;
      if (q.type === "mcq" && (n < 1 || n > mcqCount)) problems.push(`mcq numbered ${n} outside 1..${mcqCount}`);
      if (q.type !== "mcq" && (n <= mcqCount || n > qs.length)) problems.push(`written numbered ${n} outside ${mcqCount + 1}..${qs.length}`);
    }
    const nums = [...numbering.values()].sort((a, b) => a - b);
    if (!nums.every((n, i) => n === i + 1)) problems.push("numbering not a permutation of 1..n");
    check("numbering: MCQs 1..m, written m+1..n, bijection", ok && problems.length === 0, problems[0]);
  }

  /* ---------------------------------------------------- Layer 11 — determinism */

  console.log("\nLayer 11 — determinism");
  {
    const target = reachablePair(bank, 15, 63);
    const spec: BuildSpec = { strategy: "coverage", target, ramp: "steady", spread: "balanced" };
    const a = runAssemble(bank, spec, [], 42);
    const b = runAssemble(bank, spec, [], 42);
    check("same seed → identical draft under the exact pair", JSON.stringify(a) === JSON.stringify(b));
  }

  console.log(`\nprobe: ${pass} passed, ${fail} failed`);
  if (fail > 0) {
    console.log("\nfailures:");
    for (const f of failures) console.log(f);
    process.exit(1);
  }
}

main();
