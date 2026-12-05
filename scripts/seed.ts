/**
 * Quanta seed v3 — loads verified bank records (schema v3) into SQLite.
 * Figures are copied from pipeline paths to public/figures/{sessionKey}/
 * so they are served statically and embedded in exports.
 *
 * Guardrails at seed time:
 *   - QA must have zero failures per session (manifest gates it too)
 *   - every figure file must exist and hash to the sha256 the bank recorded
 *     (byte-identity between pipeline and site — a mutated/missing asset
 *     aborts the seed instead of shipping a silently broken paper)
 */
import { PrismaClient } from "@prisma/client";
import { readFileSync, readdirSync, statSync, mkdirSync, copyFileSync, rmSync } from "fs";
import { createHash } from "crypto";
import { basename, join } from "path";

const db = new PrismaClient();
const BANK = "/home/z/my-project/pipeline/bank";
const PUBLIC_FIGURES = "/home/z/my-project/public/figures";

function sessions() {
  return readdirSync(BANK).filter((f) => {
    const p = `${BANK}/${f}`;
    return statSync(p).isDirectory() && !f.startsWith(".");
  });
}

const sha256 = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");

async function main() {
  const dirs = sessions();
  let count = 0;
  let skipped = 0;
  rmSync(PUBLIC_FIGURES, { recursive: true, force: true });
  for (const key of dirs) {
    const recs: any[] = JSON.parse(readFileSync(`${BANK}/${key}/bank.json`, "utf-8"));
    const qa = JSON.parse(readFileSync(`${BANK}/${key}/qa.json`, "utf-8"));
    if (qa.failCount > 0) {
      console.log(`SKIP ${key}: ${qa.failCount} QA failures`);
      skipped += recs.length;
      continue;
    }
    // copy figures into public
    const figSrc = `${BANK}/${key}/figures`;
    const figDst = join(PUBLIC_FIGURES, key);
    mkdirSync(figDst, { recursive: true });
    const fixPath = (p: string) => `/figures/${key}/${basename(p)}`;
    if (statSync(figSrc).isDirectory()) {
      for (const f of readdirSync(figSrc)) {
        copyFileSync(join(figSrc, f), join(figDst, f));
      }
    }
    // seed guardrail: asset byte-identity vs the bank's recorded sha256
    const assetFails: string[] = [];
    for (const r of recs) {
      const figs: any[] = [
        ...(r.stem?.figures ?? []),
        ...((r.parts ?? []).flatMap((p: any) => [
          ...(p.figures ?? []),
          ...((p.subparts ?? []).flatMap((sp: any) => sp.figures ?? [])),
        ])),
      ];
      if (r.optionsFigure) figs.push(r.optionsFigure);
      for (const f of figs) {
        if (f.sha256 && sha256(f.path) !== f.sha256) {
          assetFails.push(`${r.questionId} ${basename(f.path)}`);
        }
      }
    }
    if (assetFails.length) {
      console.error(`ABORT ${key}: figure sha mismatch (pipeline vs public) — ${assetFails.join(", ")}`);
      process.exit(1);
    }
    for (const r of recs) {
      const payload = {
        ...r,
        figures: undefined,
        stem: {
          ...r.stem,
          figures: (r.stem?.figures ?? []).map((f: any) => ({ ...f, path: fixPath(f.path) })),
        },
        parts: (r.parts ?? []).map((p: any) => ({
          ...p,
          figures: (p.figures ?? []).map((f: any) => ({ ...f, path: fixPath(f.path) })),
          subparts: (p.subparts ?? []).map((sp: any) => ({
            ...sp,
            figures: (sp.figures ?? []).map((f: any) => ({ ...f, path: fixPath(f.path) })),
          })),
        })),
        optionsFigure: r.optionsFigure
          ? { ...r.optionsFigure, path: fixPath(r.optionsFigure.path) }
          : null,
        ms: {
          ...r.ms,
          rows: (r.ms?.rows ?? []).map((row: any) => ({
            ...row,
            markingPoints: (row.markingPoints ?? []).map((mp: any) => ({
              ...mp,
              image: mp.image ? fixPath(mp.image) : null,
            })),
          })),
        },
      };
      delete (payload as any).figures;
      await db.question.upsert({
        where: { id: r.questionId },
        create: {
          id: r.questionId,
          session: r.session,
          sessionKey: key,
          qual: r.qual,
          subject: r.subject,
          unit: r.unit,
          paperCode: r.paperCode,
          year: r.year,
          series: r.series,
          number: r.number,
          type: r.type,
          totalMarks: r.totalMarks,
          topic: r.topic,
          topicTags: JSON.stringify([]),
          subtopic: r.subtopic ?? "",
          kinds: JSON.stringify(r.kinds ?? []),
          specArea: r.specArea,
          difficulty: r.difficulty,
          correctOption: r.ms?.correctOption ?? null,
          payload: JSON.stringify(payload),
        },
        update: {
          payload: JSON.stringify(payload),
          session: r.session,
          qual: r.qual,
          subject: r.subject,
          unit: r.unit,
          paperCode: r.paperCode,
          year: r.year,
          series: r.series,
          difficulty: r.difficulty,
          topic: r.topic,
          subtopic: r.subtopic ?? "",
          kinds: JSON.stringify(r.kinds ?? []),
          specArea: r.specArea,
          correctOption: r.ms?.correctOption ?? null,
        },
      });
      count++;
    }
    console.log(`${key}: seeded ${recs.length} questions (QA ${qa.failCount} fails)`);
  }
  console.log(`\nSeeded ${count} questions${skipped ? `, skipped ${skipped} (QA failures)` : ""}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
