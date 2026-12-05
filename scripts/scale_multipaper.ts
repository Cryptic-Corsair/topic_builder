/**
 * Synthetic multi-paper scale test — INSERT side.
 *
 * Clones 3 real WPH11 questions as WPH12/01 rows so the site can be driven
 * with TWO papers in the bank (paper pills appear, paper switching, draft
 * persistence across switches, localStorage restore). This is the
 * ONBOARDING-legal shape: a registry paper + seeded rows.
 *
 * The rows carry _synthetic markers and are removed by the --remove side.
 * NEVER run the release gate with these rows present (the DB-total
 * invariant would correctly fail).
 *
 *   npx tsx scripts/scale_multipaper.ts          insert
 *   npx tsx scripts/scale_multipaper.ts --remove delete + verify clean
 */
import { PrismaClient } from "@prisma/client";

const DB = new PrismaClient();
const MARK = "_syntheticScaleTest";
const SYNTH_SESSION = "wph12-test";
const SOURCES = ["wph11-2024-oct-Q3", "wph11-2025-jun-Q2", "wph11-2024-jun-Q8"];

async function insert() {
  for (let i = 0; i < SOURCES.length; i++) {
    const src = await DB.question.findUnique({ where: { id: SOURCES[i] } });
    if (!src) throw new Error(`source ${SOURCES[i]} not found`);
    const payload = JSON.parse(src.payload);
    payload.questionId = `wph12-test-Q${i + 1}`;
    payload.sessionKey = SYNTH_SESSION;
    payload.session = "Synthetic 2026";
    payload.paperCode = "WPH12/01";
    payload.unit = 2;
    payload.mark = MARK;
    const id = `wph12-test-Q${i + 1}`;
    await DB.question.upsert({
      where: { id },
      create: {
        id,
        session: "Synthetic 2026",
        sessionKey: SYNTH_SESSION,
        qual: "IAL",
        subject: "physics",
        unit: 2,
        paperCode: "WPH12/01",
        year: 2026,
        series: "January",
        number: i + 1,
        type: src.type,
        totalMarks: src.totalMarks,
        topic: src.topic,
        topicTags: "[]",
        specArea: src.specArea,
        difficulty: src.difficulty,
        correctOption: src.correctOption,
        payload: JSON.stringify(payload),
      },
      update: { payload: JSON.stringify(payload) },
    });
  }
  const total = await DB.question.count();
  console.log(`inserted ${SOURCES.length} synthetic WPH12/01 rows (db total ${total})`);
}

async function remove() {
  const del = await DB.question.deleteMany({ where: { sessionKey: SYNTH_SESSION } });
  const total = await DB.question.count();
  const left = await DB.question.findMany({ where: { paperCode: "WPH12/01" } });
  if (left.length) throw new Error(`${left.length} WPH12/01 rows still present`);
  if (total !== 301) throw new Error(`db total ${total} != 301 after cleanup`);
  console.log(`removed ${del.count} synthetic rows — db back to ${total}, WPH12/01 gone`);
}

const removeMode = process.argv.includes("--remove");
(removeMode ? remove() : insert())
  .catch((e) => { console.error("FAILED:", e); process.exit(1); })
  .finally(() => DB.$disconnect());
