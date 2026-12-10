/**
 * render_kite_check.ts — eyes-on verification for the teacher's kite
 * question (wph11-2022-jun-Q16, the question in the 2026-12-10 review
 * screenshots): export the single-question QP, report the page map and
 * write the PDF for rendering. The (a) drawing space must fill its page's
 * foot (D13 stretch) and (b) must sit whole on one page (D11 keep).
 */
import { writeFileSync } from "fs";
import { PrismaClient } from "@prisma/client";
import { buildPaperWithAudit } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const DB = new PrismaClient();

async function main() {
  const id = process.argv[2] ?? "wph11-2022-jun-Q16";
  const row = await DB.question.findUnique({ where: { id } });
  if (!row) throw new Error("question not in DB");
  const q = JSON.parse((row as { payload: string }).payload) as Question;
  const { bytes, plan } = await buildPaperWithAudit([q], "qp", undefined, { exposePlan: true });
  writeFileSync("/tmp/kite-check.pdf", bytes);
  console.log(`PDF bytes: ${bytes.length}`);
  if (plan) {
    const pages = plan.pages as { kind: string; run?: string; labels?: unknown[]; extra?: number; h: number }[][];
    pages.forEach((p, i) => {
      const summary = p.map((b) => {
        if (b.kind === "answer") return `answer(extra=${b.extra},h=${Math.round(b.h)})`;
        if (b.kind === "fig") return "fig";
        return b.kind;
      });
      console.log(`p${i + 1}: ${summary.join(" ")}`);
    });
  }
  await DB.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
