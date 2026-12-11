/**
 * D18 verification export — render the site's current output for the
 * leaves the Unit-2 2024/25 dotted-line audit touched, for visual
 * comparison against the real booklets:
 *   wph12-2024-jan-Q14   'e.m.f. =' + 'Internal resistance =' double label
 *                        rows (D18 isLabelLine dot-abbreviation admission)
 *   wph12-2024-oct-Q19   (d)/(e) boundary — 7+1L then 7+1L rows, labels
 *                        'Kinetic energy J' / 'Internal resistance'
 *   wph12-2025-jan-Q17   'μ =' printed label row folded into the leaf
 *   wph12-2025-jun-Q15   flow-fidelity note leaf (DROP[nearlabel] +
 *                        fig rect extension around 'λ = 1.8 × 10⁻¹¹ m')
 *   wph12-2025-jun-Q16   'Power =' fold + current-engine re-crop Q16_f19
 */
import { PrismaClient } from "@prisma/client";
import { writeFileSync } from "fs";
import { buildPaperWithAudit } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const DB = new PrismaClient();

const IDS = [
  "wph12-2024-jan-Q14",
  "wph12-2024-oct-Q19",
  "wph12-2025-jan-Q17",
  "wph12-2025-jun-Q15",
  "wph12-2025-jun-Q16",
];

async function main() {
  const qs: Question[] = [];
  for (const id of IDS) {
    const row = await DB.question.findUnique({ where: { id } });
    if (!row) throw new Error(`missing question ${id}`);
    qs.push(JSON.parse((row as { payload: string }).payload) as Question);
  }
  const { bytes, profile } = await buildPaperWithAudit(qs, "qp", undefined, {});
  writeFileSync("/home/z/my-project/download/d18-u2-2425-verify-paper.pdf", bytes);
  console.log(`wrote download/d18-u2-2425-verify-paper.pdf (${profile.paperCode}, ${bytes.length}B, ${qs.length} questions)`);
  await DB.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
