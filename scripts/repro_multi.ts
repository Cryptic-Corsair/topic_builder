/** Multi-question repro: mimic the user's topical paper — a written 12-mark
 *  question right before 2024-oct-Q14 (metre rule / strobe), plus MCQs, so
 *  Section B numbering puts Q14 at Q7 exactly like the user's screenshot. */
import { readFileSync, writeFileSync } from "fs";
import { buildPaper } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const BANK = "/home/z/my-project/pipeline/bank";

function normalize(key: string, r: any): Question {
  const fix = (f: any) => ({ ...f, path: `/figures/${key}/${f.path.split("/").pop()}` });
  return {
    ...r,
    stem: { ...r.stem, figures: (r.stem?.figures ?? []).map(fix) },
    parts: r.parts.map((p: any) => ({
      ...p,
      figures: (p.figures ?? []).map(fix),
      subparts: (p.subparts ?? []).map((sp: any) => ({ ...sp, figures: (sp.figures ?? []).map(fix) })),
    })),
    optionsFigure: r.optionsFigure ? fix(r.optionsFigure) : null,
  } as Question;
}

const picks: Array<[string, number]> = [
  ["2024-oct", 1],
  ["2024-oct", 3],
  ["2024-oct", 7],
  ["2024-oct", 2],
  ["2024-oct", 5],
  ["2024-oct", 18],  // written 12 marks  -> user's Q6
  ["2024-oct", 14],  // metre rule / strobe -> user's Q7
  ["2024-oct", 19],
];

async function main() {
  const questions = picks.map(([key, n]) => {
    const recs = JSON.parse(readFileSync(`${BANK}/${key}/bank.json`, "utf-8"));
    const r = recs.find((x: any) => x.number === n);
    if (!r) throw new Error(`missing ${key} Q${n}`);
    return normalize(key, r);
  });
  const bytes = await buildPaper(questions, "qp");
  writeFileSync("/tmp/repro_multi.pdf", bytes);
  console.log("wrote /tmp/repro_multi.pdf", bytes.length, "bytes");
  const q14 = questions.find((q) => q.questionId === "2024-oct-Q14")!;
  console.log("Q14 stem figures AFTER buildPaper:", JSON.stringify(q14.stem.figures.map((f) => f.path), null, 1));
}

main().catch((e) => { console.error(e); process.exit(1); });
