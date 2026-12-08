/**
 * probe_part_units.ts — design probe for the P10 part keep-together policy
 * (run once, ad hoc; not part of verify:all). Answers, over EVERY session in
 * the DB:
 *   1. how many labelled part units exist, and how many are taller than a
 *      full page (those will open fresh and flow);
 *   2. the page-count delta the policy causes per session (P10 on vs off);
 *   3. whether the part invariant holds with P10 on and is VIOLATED with it
 *      off (the negative control) — the same checks the gate will make.
 *
 * Text heights use the same rough estimator as the gate's P1; the export
 * engine measures real font metrics, so the split between fitting/oversize
 * units is approximate here (the gate checks the real engine exactly).
 */
import { PrismaClient } from "@prisma/client";
import type { Question } from "../src/lib/types";
import { planQpSections } from "../src/components/quanta/paper/qp-plan";
import { paginateBlocks, type ResolvedBlock } from "../src/components/quanta/paper/paginate";
import { MEASURED_KINDS, type Block } from "../src/components/quanta/paper/paper-blocks";
import { LIMIT, TOP_FIRST } from "../src/lib/paper-layout";
import { partUnitNeed, partUnitEnd, renamePartRuns, restorePartRuns, type UnitBlock } from "../src/lib/part-units";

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

/** the part-unit invariant: every part unit that fits on one page must have
 *  ALL its blocks on ONE page (extent partUnitEnd: own run + answers + FIRST
 *  subpart's unit — D11; later subparts are their own units and may lawfully
 *  open the next page). A split answer's fragments are new objects,
 *  so the un-split original is simply absent from every page — seen as
 *  "not found", which is a violation, exactly the defect class). Oversize
 *  units are exempt (they cannot fit anywhere and flow under F1–F5). */
function checkPartUnits(tag: string, blocks: ResolvedBlock[], pages: ResolvedBlock[][], usable: number): number {
  let violations = 0;
  for (let i = 0; i < blocks.length; i++) {
    const need = partUnitNeed(blocks, i);
    if (need == null) continue;
    if (need > usable) continue; // oversize unit: exempt
    const R = blocks[i].run!;
    const end = partUnitEnd(blocks, i);
    const home = new Set<number>();
    for (let t = i; t < end; t++) {
      let found = -1;
      for (let pi = 0; pi < pages.length && found < 0; pi++) {
        if (pages[pi].includes(blocks[t])) found = pi;
      }
      home.add(found);
    }
    if (home.size > 1 || home.has(-1)) {
      violations++;
      if (violations <= 8) {
        console.error(`    VIOLATION ${tag}: unit ${R} (need ${need.toFixed(1)}) spans pages ${[...home].join(",")}`);
      }
    }
    i = end - 1; // inner blocks are not openers
  }
  return violations;
}

async function main() {
  const sessions = await DB.question.findMany({ distinct: ["sessionKey"], select: { sessionKey: true } });
  const keys = sessions.map((s) => s.sessionKey).sort();
  const usable = LIMIT - TOP_FIRST;
  let totUnits = 0;
  let totOversize = 0;
  let totPagesOn = 0;
  let totPagesOff = 0;
  let totUnitsOnViol = 0;
  let totUnitsOffViol = 0;

  for (const key of keys) {
    const rows = await DB.question.findMany({ where: { sessionKey: key }, orderBy: { number: "asc" } });
    const qs = rows.map((r) => JSON.parse((r as { payload: string }).payload) as Question);
    const { blocks } = planQpSections(qs);
    const resolved = blocks.map((b) => ({ ...b, h: estimateH(b) }) as ResolvedBlock);

    let units = 0;
    let oversize = 0;
    for (let i = 0; i < resolved.length; i++) {
      const need = partUnitNeed(resolved, i);
      if (need == null) continue;
      units++;
      if (need > usable) oversize++;
    }
    totUnits += units;
    totOversize += oversize;

    // P10 ON (current code)
    const pagesOn = paginateBlocks(resolved, usable);
    // P10 OFF (negative control: renamed runs, paginated, runs restored so the
    // checker sees the real unit structure on the OLD behaviour's pages)
    const offBlocks = resolved.map((b) => ({ ...b }) as ResolvedBlock);
    const rename = renamePartRuns(offBlocks as unknown as UnitBlock[]);
    const pagesOff = paginateBlocks(offBlocks, usable);
    restorePartRuns(offBlocks as unknown as UnitBlock[], rename);

    const vOn = checkPartUnits(key + "-ON", resolved, pagesOn, usable);
    const vOff = checkPartUnits(key + "-OFF", offBlocks, pagesOff, usable);
    totUnitsOnViol += vOn;
    totUnitsOffViol += vOff;
    totPagesOn += pagesOn.length;
    totPagesOff += pagesOff.length;
    console.log(
      `${key}: units=${units} oversize=${oversize} pages ${pagesOff.length}→${pagesOn.length} (Δ${pagesOn.length - pagesOff.length}) ` +
      `viol on=${vOn} off=${vOff}${vOn ? "  <-- P10 FAILED" : ""}${vOff === 0 ? "  <-- NEGATIVE DID NOT FIRE" : ""}`,
    );
  }

  console.log("\n== bank totals ==");
  console.log(`part units: ${totUnits} (oversize > ${usable.toFixed(1)}pt: ${totOversize} = ${(100 * totOversize / Math.max(1, totUnits)).toFixed(1)}%)`);
  console.log(`pages: ${totPagesOff} → ${totPagesOn} (Δ${totPagesOn - totPagesOff}, +${(100 * (totPagesOn - totPagesOff) / Math.max(1, totPagesOff)).toFixed(1)}%)`);
  console.log(`part-unit violations: P10-on=${totUnitsOnViol} (must be 0), P10-off=${totUnitsOffViol} (must be > 0)`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => DB.$disconnect());
