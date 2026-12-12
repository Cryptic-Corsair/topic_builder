/**
 * D20 verification export — render the site's current output for the leaves
 * the Unit-2 2019-2021 dotted-line audit touched, for visual comparison
 * against the real booklets:
 *   wph12-2021-jan-Q12   'Position A' / 'Position B' LEFT-anchored word
 *                        labels (D20 two-token word-label admission)
 *   wph12-2019-jun-Q15   shifted-subset decode leaf — (i) '(i) In normal
 *                        daylight…', 5 rows + 'Power =' label, (ii) 13 rows
 *   wph12-2019-jun-Q18   'θ =' label row restored (italic-math map)
 *   wph12-2019-jun-Q19   'ε =' + 'r =' label rows restored
 *   wph12-2021-jun-Q12   'Reading on voltmeter =' restored (D19 artifact
 *                        guard propagation)
 *   wph12-2019-jun-Q16   newly-audited question (counter decode)
 */
import { PrismaClient } from "@prisma/client";
import { writeFileSync } from "fs";
import { buildPaperWithAudit } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const DB = new PrismaClient();

const IDS = [
  "wph12-2021-jan-Q12",
  "wph12-2019-jun-Q15",
  "wph12-2019-jun-Q18",
  "wph12-2019-jun-Q19",
  "wph12-2021-jun-Q12",
  "wph12-2019-jun-Q16",
];

async function main() {
  const qs: Question[] = [];
  for (const id of IDS) {
    const row = await DB.question.findUnique({ where: { id } });
    if (!row) throw new Error(`missing question ${id}`);
    qs.push(JSON.parse((row as { payload: string }).payload) as Question);
  }
  const { bytes, profile } = await buildPaperWithAudit(qs, "qp", undefined, {});
  writeFileSync("/tmp/render/d20-u2-1921-verify-paper.pdf", bytes);
  console.log(`wrote /tmp/render/d20-u2-1921-verify-paper.pdf (${profile.paperCode}, ${bytes.length}B, ${qs.length} questions)`);
  await DB.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
