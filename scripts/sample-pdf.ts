/** Generate sample topical paper + mark scheme PDFs from the v2 bank. */
import { readFileSync, writeFileSync } from "fs";
import { buildPaper } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const BANK = "/home/z/my-project/pipeline/bank";

async function main() {
  // Kinematics-focused sample, mirroring a realistic teacher selection
  const picks: Array<[string, number]> = [
    ["2025-jan", 7], ["2025-jan", 12], ["2024-jan", 5], ["2024-jun", 13],
    ["2025-jan", 19], ["2024-oct", 14], ["2025-jun", 17],
  ];
  const questions: Question[] = picks.map(([key, n]) => {
    const recs = JSON.parse(readFileSync(`${BANK}/${key}/bank.json`, "utf-8"));
    const r = recs.find((x: any) => x.number === n);
    const figBase = (p: string) => p.replace("/home/z/my-project/pipeline/bank", "/home/z/my-project/public/figures");
    const fix = (x: any) => JSON.parse(JSON.stringify(x).replace(/\/home\/z\/my-project\/pipeline\/bank\/figures\//g, "/figures/").replace(/Q(\d+)_/g, (m: string, d: string) => `Q${d}_`));
    const q = {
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
    };
    return q as Question;
  });

  const qp = await buildPaper(questions, "qp");
  writeFileSync("/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf", qp);
  const ms = await buildPaper(questions, "ms");
  writeFileSync("/home/z/my-project/download/Sample-WPH11-Mark-Scheme.pdf", ms);
  console.log("wrote sample PDFs:", questions.map((q) => `Q${q.number}`).join(", "));
}

main().catch((e) => { console.error(e); process.exit(1); });
