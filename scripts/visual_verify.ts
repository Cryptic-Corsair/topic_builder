/** Visual-verification renders: the paragraph-break MCQ (2024-jan Q3), the
 *  strobe question (2024-oct Q14), and the user-style mixed topical draft.
 *  Same buildPaperWithAudit path the /api/export route uses. */
import { writeFileSync } from "fs";
import { readFileSync } from "fs";
import { buildPaperWithAudit } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const BANK = "/home/z/my-project/pipeline/bank";

function load(key: string, n: number): Question {
  const recs: any[] = JSON.parse(readFileSync(`${BANK}/${key}/bank.json`, "utf-8"));
  const r = recs.find((x) => x.number === n);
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
    ms: { ...r.ms, rows: (r.ms?.rows ?? []).map((row: any) => ({
      ...row,
      markingPoints: (row.markingPoints ?? []).map((mp: any) => ({
        ...mp,
        image: mp.image ? `/figures/${key}/${mp.image.split("/").pop()}` : null,
      })),
    })) },
  } as Question;
}

async function main() {
  const jobs: Array<[string, Question[], string]> = [
    ["q3-para-break", [load("wph11-2024-jan", 3)], "/tmp/vv_q3.pdf"],
    ["strobe", [load("wph11-2024-oct", 14)], "/tmp/vv_strobe.pdf"],
    ["mixed-topical", [
      load("wph11-2024-oct", 3), load("wph11-2024-oct", 10), load("wph11-2025-jun", 2),
      load("wph11-2024-jan", 6), load("wph11-2025-jan", 5), load("wph11-2024-jun", 8),
      load("wph11-2024-oct", 14), load("wph11-2025-jun", 18), load("wph11-2024-jan", 18),
      load("wph11-2024-oct", 18),
    ], "/tmp/vv_mixed.pdf"],
  ];
  for (const [tag, qs, out] of jobs) {
    const { bytes, figures } = await buildPaperWithAudit(qs, "qp");
    writeFileSync(out, bytes);
    console.log(`${tag}: ${bytes.length} bytes, ${figures.length} figures audited -> ${out}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
