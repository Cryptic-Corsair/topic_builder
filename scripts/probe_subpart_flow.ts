/**
 * probe_subpart_flow.ts — bank-wide evidence probe for the D11 refinement
 * (2026-12-09): "part b(i) can start in same page as part a but other shift
 * to next page due to lack of space" (teacher-supplied real-paper evidence:
 * WPH11 June 2019 Q18 — page 20 holds (a)+(b)(i), page 21 opens (b)(ii)).
 *
 * For every session in the DB, paginate the live plan (estimateH heights,
 * like the gate's P1) and report:
 *   1. STRADDLE — parent parts whose later subparts open the NEXT page while
 *      the parent's glued head (own run + FIRST subpart's unit, per
 *      partUnitEnd) stays on the earlier page: the lawful Q18 pattern, the
 *      behaviour the refinement exists to permit. (Under the pre-D11 policy
 *      the whole parent subtree flushed together, so this count was 0.)
 *   2. GLUE — parent intro + first subpart landing on ONE page (the glued
 *      head never straddles — the invariant partUnitNeed guards).
 *   3. any part unit that straddles (must be 0 — the gate's P1b, cheap
 *      double-check with the same estimator).
 *
 * Not part of verify:all — an ad hoc evidence probe, run once per policy
 * change (same estimator as the gate's P1: the brk flush is unconditional,
 * so the D9 layer holds for any heights; estimates only shape the flow).
 */
import { PrismaClient } from "@prisma/client";
import type { Question } from "../src/lib/types";
import { planQpSections } from "../src/components/quanta/paper/qp-plan";
import { paginateBlocks, type ResolvedBlock } from "../src/components/quanta/paper/paginate";
import { MEASURED_KINDS, type Block } from "../src/components/quanta/paper/paper-blocks";
import { LIMIT, TOP_FIRST } from "../src/lib/paper-layout";
import { partUnitNeed, partUnitEnd, isPartRun, type UnitBlock } from "../src/lib/part-units";

const DB = new PrismaClient();

function estimateH(b: Block): number {
  if (!MEASURED_KINDS.has(b.kind)) return (b as Block & { h: number }).h;
  const words = ("words" in b ? (b as { words: unknown[][] }).words : []) as unknown[][];
  const chars = words.reduce((a, line) => a + line.length, 0) * 5.5;
  const w = ("w" in b && (b as { w?: number }).w ? (b as { w: number }).w : 460);
  const lines = Math.max(1, Math.ceil(chars / Math.max(40, w)));
  const pad = ((b as { padTop?: number }).padTop ?? 0) + ((b as { paraPad?: number }).paraPad ?? 0);
  const lh = (b as { lh?: number }).lh ?? 14;
  if (b.kind === "opts") return 4 * 24 + 14;
  return pad + lines * lh + 4;
}

function main() {
  const usable = LIMIT - TOP_FIRST;
  let straddle = 0;
  let glue = 0;
  let stray = 0;
  const examples: string[] = [];

  DB.question.findMany({ distinct: ["sessionKey"], select: { sessionKey: true } }).then(async (sessions) => {
    const keys = sessions.map((s) => s.sessionKey).sort();
    for (const key of keys) {
      const rows = await DB.question.findMany({ where: { sessionKey: key }, orderBy: { number: "asc" } });
      const qs = rows.map((r) => JSON.parse((r as { payload: string }).payload) as Question);
      const { blocks } = planQpSections(qs);
      const resolved = blocks.map((b) => ({ ...b, h: estimateH(b) }) as ResolvedBlock);
      const pages = paginateBlocks(resolved, usable);
      const home = new Map<object, number>();
      pages.forEach((p, pi) => p.forEach((b) => home.set(b, pi)));

      for (let i = 0; i < resolved.length; i++) {
        const R = resolved[i].run;
        if (!R || !isPartRun(R)) continue;
        if (i > 0 && resolved[i - 1].run === R) continue;
        // the parent's glued head extent (own run + answers + first child's unit)
        const need = partUnitNeed(resolved as unknown as UnitBlock[], i);
        if (need == null) continue;
        if (need > usable) continue; // oversize unit: opens fresh and flows under F1–F5 (unavoidable, gate-exempt)
        const end = partUnitEnd(resolved as unknown as UnitBlock[], i);
        const headPage = home.get(resolved[i]);
        const headStraddle = new Set<number>();
        for (let t = i; t < end; t++) headStraddle.add(home.get(resolved[t]) ?? -1);
        if (headStraddle.size > 1 || headStraddle.has(-1)) {
          stray++;
          console.error(`  STRAY unit ${R}: glued head spans ${[...headStraddle].join("/")}`);
          continue;
        }
        // does this parent have children at all beyond the first?
        let k = i;
        while (k < resolved.length && resolved[k].run === R) k++;
        while (k < resolved.length && !resolved[k].run && resolved[k].kind === "answer") k++;
        const kids: number[] = [];
        const firstKid = k < resolved.length ? resolved[k] : undefined;
        if (firstKid?.run && firstKid.run.startsWith(R + "-")) {
          let c = k;
          while (c < resolved.length) {
            const blk = resolved[c];
            if (!blk.run || !blk.run.startsWith(R + "-")) break;
            kids.push(c);
            // advance past this child's whole extent
            c = partUnitEnd(resolved as unknown as UnitBlock[], c);
          }
        }
        if (!kids.length) continue;
        glue++;
        const laterPages = new Set<number>();
        for (let c = 1; c < kids.length; c++) {
          const kp = home.get(resolved[kids[c]]);
          if (kp !== undefined && kp !== headPage) laterPages.add(kp);
        }
        if (laterPages.size > 0) {
          straddle++;
          if (examples.length < 8) {
            examples.push(`${key} ${R}: head on p${(headPage ?? -1) + 1}, later subparts on ${[...laterPages].map((p) => p + 1).join(",")}`);
          }
        }
      }
    }
    console.log(`\n== D11 evidence ==`);
    console.log(`parents with subparts: ${glue}`);
    console.log(`  glued heads straying (MUST be 0): ${stray}`);
    console.log(`  parents flowing across pages at subpart boundaries (the Q18 pattern): ${straddle}`);
    for (const e of examples) console.log(`    e.g. ${e}`);
    await DB.$disconnect();
  });
}
main();
