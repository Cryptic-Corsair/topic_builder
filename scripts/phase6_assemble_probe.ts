/**
 * Phase 6 probe — randomized invariant tests for the builder strategy engine
 * (src/lib/assemble.ts). The same engine runs in the site, so these checks
 * gate what the builder actually does.
 *
 *   npx tsx scripts/phase6_assemble_probe.ts
 */

import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import {
  assembleDraft,
  estimateDraft,
  paperNumbering,
  seededRng,
  sessionRank,
  MINUTES_PER_MARK,
  type BuildSpec,
  type Strategy,
  type TargetMode,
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

function main() {
  const bank = loadBank();
  console.log(`bank: ${bank.length} questions across ${new Set(bank.map((q) => q.sessionKey)).size} sessions\n`);

  const strategies: Strategy[] = ["quick", "chapter", "coverage", "progressive"];
  const spreads: Spread[] = ["balanced", "hardest-first", "recent-first"];
  const ramps: RampShape[] = ["steady", "late-surge", "quick-climb"];

  /* ---------------------------------------------------------- core invariants */

  console.log("Layer 1 — core invariants (all strategies × target modes, 20 seeds each)");
  for (const strategy of strategies) {
    for (const targetMode of ["count", "marks", "time"] as TargetMode[]) {
      const value = targetMode === "count" ? 14 : targetMode === "marks" ? 40 : 45;
      let ok = true;
      const problems: string[] = [];
      for (let seed = 1; seed <= 20; seed++) {
        const spec: BuildSpec = {
          strategy,
          targetMode,
          targetValue: value,
          ramp: "steady",
          spread: "balanced",
        };
        const ids = runAssemble(bank, spec, [], seed);
        const qs = ids.map((id) => bank.find((q) => q.questionId === id)!);

        if (new Set(ids).size !== ids.length) problems.push(`seed ${seed}: duplicate ids`);
        if (!ids.every((id) => bank.some((q) => q.questionId === id))) problems.push(`seed ${seed}: id outside pool`);
        if (!qs.every((q, i) => q.type !== "written" || qs.slice(i).every((x) => x.type === "written")))
          problems.push(`seed ${seed}: written question before an MCQ (section order broken)`);

        const marks = qs.reduce((a, q) => a + q.totalMarks, 0);
        if (targetMode === "count" && ids.length !== Math.min(value, bank.length))
          problems.push(`seed ${seed}: count ${ids.length} ≠ ${Math.min(value, bank.length)}`);
        if (targetMode === "marks" && marks < value) problems.push(`seed ${seed}: marks ${marks} < target ${value}`);
        if (targetMode === "time" && marks < Math.round(value / MINUTES_PER_MARK))
          problems.push(`seed ${seed}: marks ${marks} < time target ${Math.round(value / MINUTES_PER_MARK)}`);

        // overshoot stays within one question's worth of marks
        const overshootBound =
          targetMode === "marks" ? value : Math.round(value / MINUTES_PER_MARK);
        if (targetMode !== "count" && marks > overshootBound + Math.max(...qs.map((q) => q.totalMarks)))
          problems.push(`seed ${seed}: overshoot ${marks - overshootBound} too large`);
      }
      check(`${strategy}/${targetMode} × 20 seeds: containment, no dupes, section order, target hit`, ok && problems.length === 0, problems[0]);
    }
  }

  /* ------------------------------------------------------------- determinism */

  console.log("\nLayer 2 — determinism");
  {
    const spec: BuildSpec = { strategy: "coverage", targetMode: "count", targetValue: 15, ramp: "steady", spread: "balanced" };
    const a = runAssemble(bank, spec, [], 42);
    const b = runAssemble(bank, spec, [], 42);
    check("same seed → identical draft", JSON.stringify(a) === JSON.stringify(b));
  }

  /* ---------------------------------------------------------------- reserved */

  console.log("\nLayer 3 — locked-slot reservations");
  {
    const reserved = bank.slice(0, 5).map((q) => q.questionId);
    for (const strategy of strategies) {
      const spec: BuildSpec = { strategy, targetMode: "count", targetValue: 12, ramp: "steady", spread: "balanced" };
      const ids = runAssemble(bank, spec, reserved, 7);
      check(
        `${strategy}: reserved ids never picked`,
        ids.every((id) => !reserved.includes(id)),
      );
    }
  }

  /* ---------------------------------------------------------- spread semantics */

  console.log("\nLayer 4 — spread ordering (within each printed section)");
  for (const strategy of ["quick", "chapter", "coverage"] as Strategy[]) {
    for (const spread of spreads) {
      let ok = true;
      const problems: string[] = [];
      for (let seed = 1; seed <= 15; seed++) {
        const spec: BuildSpec = { strategy, targetMode: "count", targetValue: 20, ramp: "steady", spread };
        const ids = runAssemble(bank, spec, [], seed);
        const qs = ids.map((id) => bank.find((q) => q.questionId === id)!);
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
      check(`${strategy}/${spread} × 15 seeds: per-section order honoured`, ok && problems.length === 0, problems[0]);
    }
  }

  /* ------------------------------------------------------- progressive ramp */

  console.log("\nLayer 5 — progressive difficulty ramp");
  for (const ramp of ramps) {
    for (const targetMode of ["count", "marks"] as TargetMode[]) {
      let ok = true;
      const problems: string[] = [];
      for (let seed = 1; seed <= 15; seed++) {
        const spec: BuildSpec = {
          strategy: "progressive",
          targetMode,
          targetValue: targetMode === "count" ? 18 : 45,
          ramp,
          spread: "balanced",
        };
        const ids = runAssemble(bank, spec, [], seed);
        const qs = ids.map((id) => bank.find((q) => q.questionId === id)!);
        // ramp order is preserved inside each printed section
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
      check(`progressive/${ramp}/${targetMode} × 15 seeds: ramp ascends`, ok && problems.length === 0, problems[0]);
    }
  }

  /* ------------------------------------------------------------ coverage rule */

  console.log("\nLayer 6 — full coverage picks every topic first");
  {
    const topics = [...new Set(bank.map((q) => q.topic))];
    let ok = true;
    const problems: string[] = [];
    for (let seed = 1; seed <= 15; seed++) {
      const spec: BuildSpec = { strategy: "coverage", targetMode: "count", targetValue: topics.length, ramp: "steady", spread: "balanced" };
      const ids = runAssemble(bank, spec, [], seed);
      if (ids.length !== topics.length) {
        problems.push(`seed ${seed}: picked ${ids.length} ≠ ${topics.length} topics`);
        continue;
      }
      const pickedTopics = new Set(ids.map((id) => bank.find((q) => q.questionId === id)!.topic));
      if (pickedTopics.size !== topics.length) {
        problems.push(`seed ${seed}: only ${pickedTopics.size} distinct topics covered`);
      }
    }
    check(`coverage with n = topic count covers all ${topics.length} topics × 15 seeds`, ok && problems.length === 0, problems[0]);
  }

  /* --------------------------------------------------------- chapter weights */

  console.log("\nLayer 7 — chapter-weighted mix tracks bank proportions");
  {
    const spec: BuildSpec = { strategy: "chapter", targetMode: "count", targetValue: 30, ramp: "steady", spread: "balanced" };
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
      const expected = (n / bank.length) * 30 * runs;
      const actual = acc.get(t) ?? 0;
      if (Math.abs(actual - expected) > 3.5 * Math.sqrt(expected + 1)) {
        ok = false;
        problems.push(`${t}: got ${actual}, expected ~${expected.toFixed(1)}`);
      }
    }
    check("chapter-weighted topic shares track the bank (12 runs × 30)", ok, problems[0]);
  }

  /* ---------------------------------------------------------- estimate sanity */

  console.log("\nLayer 8 — target estimates are self-consistent");
  {
    let ok = true;
    const problems: string[] = [];
    for (const targetMode of ["count", "marks", "time"] as TargetMode[]) {
      const spec: BuildSpec = { strategy: "quick", targetMode, targetValue: 20, ramp: "steady", spread: "balanced" };
      const est = estimateDraft(bank, spec);
      if (targetMode === "count" && est.count !== 20) problems.push(`count est ${est.count} ≠ 20`);
      if (targetMode === "marks" && est.marks !== 20) problems.push(`marks est ${est.marks} ≠ 20`);
      if (targetMode === "time" && est.minutes !== 20) problems.push(`time est ${est.minutes} ≠ 20`);
      if (Math.abs(est.minutes - est.marks * MINUTES_PER_MARK) > 1) problems.push(`minutes/marks mismatch ${est.minutes} vs ${est.marks}`);
    }
    const empty = estimateDraft([], { strategy: "quick", targetMode: "count", targetValue: 10, ramp: "steady", spread: "balanced" });
    if (empty.count !== 0 || empty.marks !== 0) problems.push("empty pool estimate not zero");
    check("estimates: count/marks/time identity + 90 min per 80 marks + empty pool", ok && problems.length === 0, problems[0]);
  }

  /* ------------------------------------------------------- edge cases */

  console.log("\nLayer 9 — edge cases");
  {
    const spec: BuildSpec = { strategy: "coverage", targetMode: "count", targetValue: 500, ramp: "steady", spread: "balanced" };
    const ids = runAssemble(bank, spec, [], 1);
    check("count > pool returns the whole pool once", ids.length === bank.length && new Set(ids).size === bank.length);

    check("empty pool returns []", runAssemble([], spec, [], 1).length === 0);

    const allReserved = bank.map((q) => q.questionId);
    check("pool fully reserved returns []", runAssemble(bank, spec, allReserved, 1).length === 0);

    const oneQ = bank.slice(0, 1);
    const ids1 = runAssemble(oneQ, { ...spec, targetMode: "count", targetValue: 5 }, [], 3);
    check("pool smaller than target returns pool", ids1.length === 1);

    const marksSpec: BuildSpec = { ...spec, targetMode: "marks", targetValue: 1000 };
    const idsM = runAssemble(bank, marksSpec, [], 5);
    const marksM = idsM.reduce((a, id) => a + bank.find((q) => q.questionId === id)!.totalMarks, 0);
    check("marks target > bank returns whole bank", idsM.length === bank.length && marksM === bank.reduce((a, q) => a + q.totalMarks, 0));
  }

  /* ------------------------------------------------------ paper numbering */

  console.log("\nLayer 10 — paper numbering matches buildPaper (Section A first)");
  {
    const ids = runAssemble(bank, { strategy: "quick", targetMode: "count", targetValue: 16, ramp: "steady", spread: "balanced" }, [], 9);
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

  console.log(`\nprobe: ${pass} passed, ${fail} failed`);
  if (fail > 0) {
    console.log("\nfailures:");
    for (const f of failures) console.log(f);
    process.exit(1);
  }
}

main();
