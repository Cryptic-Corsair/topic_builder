/** Build a test paper PDF from the exact draft the user exported (Moments & equilibrium). */
import { readFileSync, writeFileSync } from "fs";
import { buildPaper } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const BANK = "/home/z/my-project/pipeline/bank";

const picks: Array<[string, number]> = [
  ["2024-oct", 10], // MCQ with options figure
  ["2024-jan", 18], // written with subparts (i)(ii)(iii)
  ["2025-jun", 2],  // MCQ with table options figure
  ["2025-jan", 16], // written
  ["2024-jun", 18], // written with "P =" / "Q =" labels
  ["2024-jun", 7],  // MCQ with text options
  ["2025-jun", 19], // written
  ["2024-oct", 13], // written with "Moment =" label
];

function normalize(key: string, r: any): Question {
  return {
    ...r,
    stem: { ...r.stem, figures: (r.stem?.figures ?? []).map((f: any) => ({ ...f, path: `/figures/${key}/${f.path.split("/").pop()}` })) },
    parts: r.parts.map((p: any) => ({
      ...p,
      figures: (p.figures ?? []).map((f: any) => ({ ...f, path: `/figures/${key}/${f.path.split("/").pop()}` })),
      subparts: (p.subparts ?? []).map((sp: any) => ({
        ...sp,
        figures: (sp.figures ?? []).map((f: any) => ({ ...f, path: `/figures/${key}/${f.path.split("/").pop()}` })),
      })),
    })),
    optionsFigure: r.optionsFigure
      ? { ...r.optionsFigure, path: `/figures/${key}/${r.optionsFigure.path.split("/").pop()}` }
      : null,
    ms: {
      ...r.ms,
      rows: (r.ms?.rows ?? []).map((row: any) => ({
        ...row,
        markingPoints: (row.markingPoints ?? []).map((mp: any) => ({
          ...mp,
          image: mp.image ? `/figures/${key}/${mp.image.split("/").pop()}` : null,
        })),
      })),
    },
  } as Question;
}

async function main() {
  const questions = picks.map(([key, n]) => {
    const recs = JSON.parse(readFileSync(`${BANK}/${key}/bank.json`, "utf-8"));
    const r = recs.find((x: any) => x.number === n);
    if (!r) throw new Error(`missing ${key} Q${n}`);
    return normalize(key, r);
  });
  const marks = questions.reduce((a, q) => a + q.totalMarks, 0);
  console.log("draft:", questions.length, "questions,", marks, "marks");
  const qp = await buildPaper(questions, "qp");
  writeFileSync("/tmp/test-paper.pdf", qp);
  const ms = await buildPaper(questions, "ms");
  writeFileSync("/tmp/test-ms.pdf", ms);
  console.log("wrote /tmp/test-paper.pdf and /tmp/test-ms.pdf");
}

main().catch((e) => { console.error(e); process.exit(1); });
