/**
 * D19 verification export — render the site's current output for the leaves
 * the Unit-2 2022/23 dotted-line audit touched, for visual comparison
 * against the real booklets:
 *   wph12-2022-jun-Q14   'v_{p} =' + 'v_{s} =' double label rows (D19
 *                        markup admission in isLabelLine / _DUAL_SEG_RE)
 *   wph12-2022-oct-Q18   'θ_{2} =' label row
 *   wph12-2023-oct-Q13   'Reading on voltmeter =' label row (D19 artifact
 *                        guard — the 'Reading' prefix ate it)
 *   wph12-2023-jan-Q18   counter note leaf (a) intro container
 *   wph12-2022-jan-Q15   DROP[nearlabel] '1/f / s' graph axis label
 */
import { PrismaClient } from "@prisma/client";
import { writeFileSync } from "fs";
import { buildPaperWithAudit } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const DB = new PrismaClient();

const IDS = [
  "wph12-2022-jun-Q14",
  "wph12-2022-oct-Q18",
  "wph12-2023-oct-Q13",
  "wph12-2023-jan-Q18",
  "wph12-2022-jan-Q15",
];

async function main() {
  const qs: Question[] = [];
  for (const id of IDS) {
    const row = await DB.question.findUnique({ where: { id } });
    if (!row) throw new Error(`missing question ${id}`);
    qs.push(JSON.parse((row as { payload: string }).payload) as Question);
  }
  const { bytes, profile } = await buildPaperWithAudit(qs, "qp", undefined, {});
  writeFileSync("/tmp/render/d19-u2-2223-verify-paper.pdf", bytes);
  console.log(`wrote /tmp/render/d19-u2-2223-verify-paper.pdf (${profile.paperCode}, ${bytes.length}B, ${qs.length} questions)`);
  await DB.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
