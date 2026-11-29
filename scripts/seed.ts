/**
 * Quanta seed — loads verified bank records into SQLite.
 * Figures are remapped from pipeline paths to /figures/{sessionKey}/{file} static paths.
 */
import { PrismaClient } from "@prisma/client";
import { readFileSync, readdirSync, statSync } from "fs";
import { basename } from "path";

const db = new PrismaClient();
const BANK = "/home/z/my-project/pipeline/bank";

function sessions() {
  return readdirSync(BANK).filter((f) => {
    const p = `${BANK}/${f}`;
    return statSync(p).isDirectory() && !f.startsWith(".");
  });
}

async function main() {
  const dirs = sessions();
  let count = 0;
  for (const key of dirs) {
    const recs = JSON.parse(readFileSync(`${BANK}/${key}/bank.json`, "utf-8"));
    const qa = JSON.parse(readFileSync(`${BANK}/${key}/qa.json`, "utf-8"));
    if (qa.failCount > 0) {
      console.log(`SKIP ${key}: ${qa.failCount} QA failures`);
      continue;
    }
    for (const r of recs) {
      // remap figure paths to public static paths
      const fixPath = (p: string) => `/figures/${key}/${basename(p)}`;
      const payload = {
        ...r,
        stem: r.stem,
        parts: r.parts,
        figures: (r.figures || []).map((f: any) => ({ ...f, path: fixPath(f.path) })),
        optionsFigure: r.optionsFigure ? { ...r.optionsFigure, path: fixPath(r.optionsFigure.path) } : null,
        ms: r.ms,
      };
      await db.question.upsert({
        where: { id: r.questionId },
        create: {
          id: r.questionId,
          session: r.session,
          sessionKey: key,
          year: r.year,
          series: r.series,
          paperCode: r.paperCode,
          number: r.number,
          type: r.type,
          totalMarks: r.totalMarks,
          topic: r.topic,
          topicTags: JSON.stringify(r.topicTags || []),
          specArea: r.specArea,
          difficulty: r.difficulty,
          correctOption: r.ms?.correctOption ?? null,
          payload: JSON.stringify(payload),
        },
        update: { payload: JSON.stringify(payload), difficulty: r.difficulty, topic: r.topic, correctOption: r.ms?.correctOption ?? null },
      });
      count++;
    }
    console.log(`seeded ${key}: ${recs.length} questions`);
  }
  console.log(`TOTAL SEEDED: ${count}`);
  await db.$disconnect();
}

main();
