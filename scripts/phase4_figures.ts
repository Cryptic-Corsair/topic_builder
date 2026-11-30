/** Phase 4 evidence sample: one paper containing EVERY figure-bearing question
 * of the bank (59 questions) — the eyeball sign-off target for F4. */
import { readFileSync, writeFileSync } from "fs";
import { buildPaper } from "../src/lib/pdf";
import type { Question } from "@/lib/types";

const BANK = "/home/z/my-project/pipeline/bank";
const SESSIONS = ["2024-jan", "2024-jun", "2024-oct", "2025-jan", "2025-jun"];

function norm(key: string, r: any): Question {
  const F = (f: any) => ({ ...f, path: `/figures/${key}/${f.path.split("/").pop()}` });
  return {
    ...r,
    stem: { ...r.stem, figures: (r.stem?.figures ?? []).map(F) },
    parts: r.parts.map((p: any) => ({
      ...p,
      figures: (p.figures ?? []).map(F),
      subparts: (p.subparts ?? []).map((sp: any) => ({ ...sp, figures: (sp.figures ?? []).map(F) })),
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
  const questions: Question[] = [];
  const picks: Array<[string, number]> = [];
  for (const key of SESSIONS) {
    const recs = JSON.parse(readFileSync(`${BANK}/${key}/bank.json`, "utf-8"));
    for (const r of recs) {
      const figs = [
        ...(r.stem?.figures ?? []),
        ...r.parts.flatMap((p: any) => [...(p.figures ?? []), ...(p.subparts ?? []).flatMap((sp: any) => sp.figures ?? [])]),
      ];
      if (figs.length || r.optionsFigure) {
        questions.push(norm(key, r));
        picks.push([key, r.number]);
      }
    }
  }
  console.log(`figure sample: ${questions.length} questions, ${questions.reduce((a, q) => a + q.totalMarks, 0)} marks`);
  const qp = await buildPaper(questions, "qp");
  writeFileSync("/home/z/my-project/download/Phase4-Figure-Sample.pdf", qp);
  writeFileSync("/tmp/p4-picks.json", JSON.stringify(picks));
  console.log("wrote download/Phase4-Figure-Sample.pdf:", picks.map(([k, n]) => `${k.slice(2)}Q${n}`).join(", "));
}

main().catch((e) => { console.error(e); process.exit(1); });
