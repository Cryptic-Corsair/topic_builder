/** Generate sample topical paper + mark scheme PDFs from the v2 bank (user-draft mix). */
import { readFileSync, writeFileSync } from "fs";
import { buildPaper } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const BANK = "/home/z/my-project/pipeline/bank";

const picks: Array<[string, number]> = [
  ["2024-oct", 10], ["2024-jan", 18], ["2025-jun", 2], ["2024-jun", 16],
  ["2025-jan", 16], ["2024-jun", 18], ["2024-jun", 7], ["2025-jun", 19],
  ["2024-oct", 13],
  // Phase 1 evidence carriers:
  //  2024-jun Q5  — C3 shared-stem cross-reference ("Questions 5 and 6 refer ...")
  //  2024-oct Q11 — C4 summary row "Magnitude of resultant force =  N" (lost dotted row)
  //  2025-jun Q14 — C5 duplicated "Efficiency =" answer prompt (part without label)
  ["2024-jun", 5], ["2024-oct", 11], ["2025-jun", 14],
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
  const qp = await buildPaper(questions, "qp");
  writeFileSync("/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf", qp);
  const ms = await buildPaper(questions, "ms");
  writeFileSync("/home/z/my-project/download/Sample-WPH11-Mark-Scheme.pdf", ms);
  console.log("wrote sample PDFs:", questions.map((q) => `Q${q.number}`).join(", "));
}

main().catch((e) => { console.error(e); process.exit(1); });
