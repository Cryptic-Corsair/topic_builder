/**
 * D15 verification export — rebuild a paper from the measured-evidence
 * questions with the current planners and emit the PDF for visual
 * comparison against the real booklets:
 *   wph11-2021-jun-Q11  three 2-mark parts: real 4 / 5+label / 4+label rows
 *   wph11-2022-jun-Q16  kite: (a) full-page BLANK drawing space, (b) 10 rows
 *   wph11-2019-jan-Q12  (c) 3-marker that the real booklet gives 14 rows
 *   wph11-2023-jan-Q13  2023 "MARK (N)" format; (ii) 5 rows + label
 *   wph11-2024-oct-Q11  D14 drawing part (2 marks, blank)
 *   wph11-2020-jan-Q11  answerArea figure sketch (0 dotted rows)
 * plus two MCQs so the paper opens like a real one.
 */
import { PrismaClient } from "@prisma/client";
import { writeFileSync } from "fs";
import { buildPaperWithAudit } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const DB = new PrismaClient();

const IDS = [
  "wph11-2021-jun-Q2",
  "wph11-2021-jun-Q4",
  "wph11-2021-jun-Q11",
  "wph11-2022-jun-Q16",
  "wph11-2019-jan-Q12",
  "wph11-2023-jan-Q13",
  "wph11-2024-oct-Q11",
  "wph11-2020-jan-Q11",
];

async function main() {
  const qs: Question[] = [];
  for (const id of IDS) {
    const row = await DB.question.findUnique({ where: { id } });
    if (!row) throw new Error(`missing question ${id}`);
    qs.push(JSON.parse((row as { payload: string }).payload) as Question);
  }
  const { bytes, profile } = await buildPaperWithAudit(qs, "qp", undefined, {});
  writeFileSync("/home/z/my-project/download/d15-verify-paper.pdf", bytes);
  console.log(`wrote download/d15-verify-paper.pdf (${profile.paperCode}, ${bytes.length}B, ${qs.length} questions)`);
  await DB.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
