/**
 * probe_fill.ts — bank-wide page-fill baseline for WPH11 written questions.
 *
 * For every WPH11 session: plan the live paper (qp-plan + estimateH, the
 * gate's P1 estimator), paginate with the CURRENT policy, and measure:
 *   - pages, average fill, pages under 70% fill
 *   - pages whose last block is a stretchable answer (fill candidate)
 *   - answer-space fragments (splits) and how much they missed fitting
 *   - near-blank pages (<30% fill)
 */
import { PrismaClient } from "@prisma/client";
import type { Question } from "../src/lib/types";
import { planQpSections } from "../src/components/quanta/paper/qp-plan";
import { paginateBlocks, type ResolvedBlock } from "../src/components/quanta/paper/paginate";
import { MEASURED_KINDS, type Block } from "../src/components/quanta/paper/paper-blocks";
import { LIMIT, TOP_FIRST } from "../src/lib/paper-layout";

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

async function main() {
  const usable = LIMIT - TOP_FIRST;
  const sessions = await DB.question.findMany({
    where: { sessionKey: { startsWith: "wph11-" } },
    distinct: ["sessionKey"], select: { sessionKey: true },
  });
  const keys = sessions.map((s) => s.sessionKey).sort();
  let totPages = 0, totUnder70 = 0, totBlank = 0, totStretch = 0, totFrag = 0;
  const missSamples: string[] = [];
  for (const key of keys) {
    const rows = await DB.question.findMany({ where: { sessionKey: key }, orderBy: { number: "asc" } });
    const qs = rows.map((r) => JSON.parse((r as { payload: string }).payload) as Question);
    const { blocks } = planQpSections(qs);
    const resolved = blocks.map((b) => ({ ...b, h: estimateH(b) }) as ResolvedBlock);
    const pages = paginateBlocks(resolved, usable);
    let under70 = 0, blank = 0, stretch = 0;
    for (const p of pages) {
      const used = p.reduce((a, b) => a + b.h, 0);
      const fill = used / usable;
      if (fill < 0.7) { under70++; const last = p[p.length-1]; const li = p.length-1;
        let k = p.length-1; while (k>=0 && (p[k].kind==="qtotal"||p[k].kind==="secTotal")) k--;
        const tail = k>=0 ? p[k] : null;
        if (!tail) console.log("  U70: empty");
        else if (tail.kind !== "answer") console.log(`  U70 non-answer tail: ${tail.kind} fill=${(fill*100).toFixed(0)}%`);
        else { const slots=(tail.labels?.length??0)+(tail.extra??0); const max=(tail as any).maxSlots??slots;
          console.log(`  U70 answer tail: slots=${slots}/${max} fill=${(fill*100).toFixed(0)}%`); } }
      if (fill < 0.3) blank++;
      const last = p[p.length - 1];
      if (last && (last.kind === "answer" || (p.length > 1 && p[p.length - 2]?.kind === "answer" && (last.kind === "qtotal" || last.kind === "secTotal")))) stretch++;
    }
    // fragments: answer blocks whose sibling fragment shares a page boundary
    let frag = 0;
    for (const p of pages) for (const b of p) {
      if (b.kind === "answer" && !(b as { splittable?: boolean }).splittable && (b as { extra?: number }).extra === 0 && (b as { labels?: unknown[] }).labels?.length === 0) frag++;
    }
    totPages += pages.length; totUnder70 += under70; totBlank += blank; totStretch += stretch; totFrag += frag;
    console.log(`${key}: ${pages.length}pp  <70%:${under70}  <30%:${blank}  stretchable:${stretch}`);
  }
  console.log(`\nTOTAL: ${totPages} pages, ${totUnder70} under 70% (${(totUnder70 / totPages * 100).toFixed(0)}%), ${totBlank} near-blank (<30%), ${totStretch} stretchable, ${totFrag} bare answer fragments`);
  await DB.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
