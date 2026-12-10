/**
 * probe_kite.ts — dump the engine's block plan + pagination for the kite
 * question (wph11-2024-oct-Q16, real paper P70968A pages 18/19) so the
 * page-fill can be compared against the real booklet.
 */
import { PrismaClient } from "@prisma/client";
import { buildPaperWithAudit } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const DB = new PrismaClient();

async function main() {
  const id = process.argv[2] ?? "wph11-2024-oct-Q16";
  const row = await DB.question.findUnique({ where: { id } });
  if (!row) throw new Error(`no ${id}`);
  const q = JSON.parse((row as { payload: string }).payload) as Question;
  const { bytes, plan } = await buildPaperWithAudit([q], "qp", undefined, { exposePlan: true });
  const blocks = plan!.blocks as Array<{ kind: string; run?: string; h: number; extra?: number; labels?: string[]; splittable?: boolean }>;
  const pages = plan!.pages as Array<Array<{ kind: string; run?: string; h: number }>>;
  console.log(`question ${id}  totalMarks=${q.totalMarks}`);
  console.log(`pages=${pages.length}`);
  let gi = 0;
  for (let pi = 0; pi < pages.length; pi++) {
    let used = 0;
    for (const b of pages[pi]) used += b.h;
    console.log(`  page ${pi + 1}: ${pages[pi].length} blocks, ${used.toFixed(1)}pt of 709.5 (${(used / 709.5 * 100).toFixed(0)}%)`);
  }
  console.log("\nblock dump (index kind run h [answer slots]):");
  blocks.forEach((b, i) => {
    const ans = b.kind === "answer" ? ` slots=${(b.labels?.length ?? 0) + (b.extra ?? 0)} labels=${b.labels?.length ?? 0} splittable=${b.splittable}` : "";
    const pageOf = pages.findIndex((p) => p.includes(b as any));
    console.log(`  ${String(i).padStart(2)} ${b.kind.padEnd(10)} ${(b.run ?? "").padEnd(12)} h=${b.h.toFixed(1).padStart(7)} page=${pageOf + 1}${ans}`);
  });
  // also write the pdf for eyeballing
  const { writeFileSync } = await import("fs");
  writeFileSync(`/tmp/kite-${id}.pdf`, bytes);
  console.log(`\nwrote /tmp/kite-${id}.pdf (${bytes.length}B)`);
  await DB.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
