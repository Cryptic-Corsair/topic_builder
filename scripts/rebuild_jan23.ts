/** Rebuild the full WPH11 Jan-2023 paper through the export engine and save it,
 *  so every metric can be diffed against the real Pearson booklet directly. */
import { readFileSync, writeFileSync } from "fs";
import { buildPaper } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const recs: any[] = JSON.parse(readFileSync("/home/z/my-project/pipeline/bank/wph11-2023-jan/bank.json", "utf-8"));

function normalize(r: any): Question {
  return {
    ...r,
    stem: { ...r.stem, figures: (r.stem?.figures ?? []).map((f: any) => ({ ...f, path: `/figures/wph11-2023-jan/${f.path.split("/").pop()}` })) },
    parts: r.parts.map((p: any) => ({
      ...p,
      figures: (p.figures ?? []).map((f: any) => ({ ...f, path: `/figures/wph11-2023-jan/${f.path.split("/").pop()}` })),
      subparts: (p.subparts ?? []).map((sp: any) => ({
        ...sp,
        figures: (sp.figures ?? []).map((f: any) => ({ ...f, path: `/figures/wph11-2023-jan/${f.path.split("/").pop()}` })),
      })),
    })),
    optionsFigure: r.optionsFigure
      ? { ...r.optionsFigure, path: `/figures/wph11-2023-jan/${r.optionsFigure.path.split("/").pop()}` }
      : null,
    ms: r.ms,
  } as Question;
}

async function main() {
  // full jan-2023 paper in original order — all 18 questions, 80 marks
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
  const questions = nums
    .map((n) => recs.find((x) => x.number === n))
    .filter(Boolean)
    .map(normalize);
  console.log("questions:", questions.length, "marks:", questions.reduce((a, q) => a + (q.totalMarks ?? 0), 0));
  const out = await buildPaper(questions as Question[], "qp", { orgName: "" }, {});
  writeFileSync("/tmp/render/rebuilt-jan23.pdf", out);
  console.log("wrote /tmp/render/rebuilt-jan23.pdf bytes:", out.length);
}

main().catch((e) => { console.error(e); process.exit(1); });
