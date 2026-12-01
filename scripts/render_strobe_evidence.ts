/**
 * Evidence probe — renders the strobe question (wph11-2024-oct-Q14, the
 * original missing-diagram defect) as a standalone topical paper straight
 * from the DB payload (the exact object /api/export renders).
 *
 * Output: download/Strobe-Question-14-Topical-Evidence.pdf
 * The E2E gate already pixel-proves every figure; this probe exists so a
 * human can eyeball the defect class is dead: metre-rule diagram, strobe
 * photo + credit, paragraph rhythm.
 */
import { writeFileSync, mkdirSync } from "fs";
import { PrismaClient } from "@prisma/client";
import { buildPaperWithAudit } from "../src/lib/pdf";

const DB = new PrismaClient();
const OUT = "/home/z/my-project/download/Strobe-Question-14-Topical-Evidence.pdf";

async function main() {
  const rows = await DB.question.findMany({ where: { id: "wph11-2024-oct-Q14" } });
  if (!rows.length) throw new Error("strobe question not in DB");
  const q = JSON.parse(rows[0].payload);
  const { bytes, figures } = await buildPaperWithAudit([q], "qp");
  mkdirSync("/home/z/my-project/download", { recursive: true });
  writeFileSync(OUT, bytes);
  console.log(`wrote ${OUT} (${bytes.length} bytes)`);
  console.log("figures drawn (page, rect, path):");
  for (const f of figures) console.log("  ", f.page, f.rect.map((v) => Math.round(v)), f.path);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => DB.$disconnect());
