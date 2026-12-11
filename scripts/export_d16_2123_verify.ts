/**
 * D16-2123 verification export — render the site's current output for the
 * four leaves the 2021-23 dotted-line audit touched, for visual comparison
 * against the real booklets:
 *   wph11-2023-jun-Q11   stacked-fraction answer label (vM/vE = ...)
 *   wph11-2021-jan-Q17   theta = / Extension of the spring = (Greek fix)
 *   wph11-2021-jun-Q18   eta = (Greek fix) + k = fraction equation
 *   wph11-2022-oct-Q12   k = EA/x display equation + Young modulus = label
 */
import { PrismaClient } from "@prisma/client";
import { writeFileSync } from "fs";
import { buildPaperWithAudit } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const DB = new PrismaClient();

const IDS = [
  "wph11-2021-jan-Q17",
  "wph11-2021-jun-Q18",
  "wph11-2022-oct-Q12",
  "wph11-2023-jun-Q11",
];

async function main() {
  const qs: Question[] = [];
  for (const id of IDS) {
    const row = await DB.question.findUnique({ where: { id } });
    if (!row) throw new Error(`missing question ${id}`);
    qs.push(JSON.parse((row as { payload: string }).payload) as Question);
  }
  const { bytes, profile } = await buildPaperWithAudit(qs, "qp", undefined, {});
  writeFileSync("/home/z/my-project/download/d16-2123-verify-paper.pdf", bytes);
  console.log(`wrote download/d16-2123-verify-paper.pdf (${profile.paperCode}, ${bytes.length}B, ${qs.length} questions)`);
  await DB.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
