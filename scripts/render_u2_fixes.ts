/* Render the CORRECTED WPH12 questions through the real export engine for
   eyes-on verification of the 2026-12-06 review fixes. */
import { PrismaClient } from "@prisma/client";
import { buildPaper } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";
import fs from "fs";

const DB = new PrismaClient();

const TARGETS: Record<string, number[]> = {
  "wph12-2020-jan": [1, 11, 15],
  "wph12-2020-oct": [3, 15, 16, 17],
  "wph12-2021-jan": [5, 6, 17, 20, 21],
  "wph12-2022-jan": [5, 6, 9],
  "wph12-2022-jun": [13, 14, 16, 17],
  "wph12-2022-oct": [15, 18],
};

async function main() {
  for (const [sess, nums] of Object.entries(TARGETS)) {
    const rows = await DB.question.findMany({
      where: { sessionKey: sess },
      orderBy: { number: "asc" },
    });
    const qs = rows
      .filter((r) => nums.includes(r.number))
      .map((r) => JSON.parse((r as any).payload) as Question);
    if (!qs.length) throw new Error(`no questions for ${sess}`);
    const bytes = await buildPaper(qs, "qp");
    const out = `/tmp/render/u2fix-${sess}.pdf`;
    fs.mkdirSync("/tmp/render", { recursive: true });
    fs.writeFileSync(out, bytes);
    console.log(`wrote ${out}: ${bytes.length} bytes, ${qs.length} questions`);
  }
  await DB.$disconnect();
}
main();
