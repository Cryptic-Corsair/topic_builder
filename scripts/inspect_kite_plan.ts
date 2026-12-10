/** Inspect the kite plan: answer block slots + page placement. */
import { PrismaClient } from "@prisma/client";
import { buildPaperWithAudit } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const DB = new PrismaClient();

async function main() {
  const row = await DB.question.findUnique({ where: { id: "wph11-2022-jun-Q16" } });
  const q = JSON.parse((row as { payload: string }).payload) as Question;
  const { plan } = await buildPaperWithAudit([q], "qp", undefined, { exposePlan: true });
  if (!plan) throw new Error("no plan");
  const blocks = plan.blocks as any[];
  const pages = plan.pages as any[][];
  blocks.forEach((b, i) => {
    if (b.kind === "answer" || b.kind === "marks" || (b.run ?? "").endsWith("p1")) {
      const page = pages.findIndex((p) => p.includes(b));
      console.log(
        `#${i} kind=${b.kind} run=${b.run} page=${page} extra=${b.extra} labels=${b.labels?.length} ` +
        `min=${b.minSlots} max=${b.maxSlots} h=${Math.round(b.h)} blank=${b.blank}`,
      );
    }
  });
  await DB.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
