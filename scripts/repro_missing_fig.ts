/** Reproduce the reported defect: 2024-oct Q14 "metre rule / strobe" question.
 *  The real paper has TWO diagrams (metre-rule line drawing + strobe photo).
 *  The user's topic-builder export showed only the first one.  Render the
 *  question exactly the way /api/export does (DB payload, public/figures paths)
 *  and dump the block plan + the raster so we can see what the engine did. */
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

async function main() {
  const recs = JSON.parse(readFileSync(`${BANK}/2024-oct/bank.json`, "utf-8"));
  const q = normalize("2024-oct", recs.find((x: any) => x.number === 14));
  console.log("question:", q.questionId, "type:", q.type, "marks:", q.totalMarks);
  console.log("stem figures:", q.stem.figures.map((f) => `${f.path} afterLine=${f.afterLine} pos=${f.position}`));
  console.log("stem paraBreaks:", q.stem.paraBreaks);

  const bytes = await buildPaper([q], "qp");
  writeFileSync("/tmp/repro_q14.pdf", bytes);
  console.log("wrote /tmp/repro_q14.pdf", bytes.length, "bytes");
}

main().catch((e) => { console.error(e); process.exit(1); });
