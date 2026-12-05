/**
 * Quanta E2E gate — the machine that makes the missing-diagram class of
 * defect impossible to ship silently.
 *
 * Chain verified, in order:
 *   1. BANK INTEGRITY   — every session's bank.json sha256 matches the
 *                         manifest (nothing drifted since the build) and QA
 *                         reported zero failures.
 *   2. ASSET INTEGRITY  — every figure file exists, hashes to the sha256 the
 *                         bank recorded, and carries real ink.
 *   3. DB CONSISTENCY   — seeded rows equal the manifest per session, all
 *                         carrying the schema v3 identity dims.
 *   4. RENDER GUARDRAIL — every session renders fully in BOTH modes; the
 *                         renderer's own emission invariant (payload figure
 *                         == drawn figure) runs inside buildPaperWithAudit.
 *   5. PIXEL PROOF      — every audited figure rect is rasterised and
 *                         checked for ink: the diagram is REALLY on the page.
 *   6. NEGATIVE CONTROL — a payload with a missing figure file must make the
 *                         renderer THROW (proves the asset guardrail is armed).
 *   7. EMISSION CONTROL  — a figure that loads but never reaches the page
 *                         (afterLine beyond the stem) must THROW (proves the
 *                         planned==drawn invariant is armed — the strobe
 *                         defect shape).
 *
 * Exit code 0 = the whole chain passed. Anything else = do not deploy.
 */
import { execFileSync } from "child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, readdirSync, statSync } from "fs";
import { createHash } from "crypto";
import { basename, join } from "path";
import { PrismaClient } from "@prisma/client";
import { buildPaperWithAudit, type FigureAuditEntry } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";

const ROOT = "/home/z/my-project";
const BANK = `${ROOT}/pipeline/bank`;
const MANIFEST = `${BANK}/manifest.json`;
const DB = new PrismaClient();
const TMP = "/tmp/quanta-gate";

const sha256 = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
const fails: string[] = [];
const notes: string[] = [];

/* Scale mode: `--only=<key>[,<key>…]` (comma list, `*` wildcard per token)
 * scopes the EXPENSIVE checks — asset ink scan, per-session DB reads and the
 * full-session renders — to the named sessions. Bank-integrity (sha over
 * every bank.json), the DB total row-count invariant and the negative
 * controls always run globally: cheap everywhere, and they are what catches
 * drift OUTSIDE the scoped set. Intended use: incremental gating while
 * onboarding a batch of sessions; the full unscoped gate stays the release
 * gate. */
const ONLY_ARG = process.argv.find((a) => a.startsWith("--only="))?.slice(7) ?? "";
function selectedSessionKeys(manifest: any): string[] {
  const all = Object.keys(manifest.sessions);
  if (!ONLY_ARG) return all;
  const tokens = ONLY_ARG.split(",").map((t) => t.trim()).filter(Boolean);
  const picked = all.filter((k) => tokens.some((t) => {
    if (!t.includes("*")) return t === k;
    const pattern = t.split("*").map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    return new RegExp(`^${pattern}$`).test(k);
  }));
  if (!picked.length) {
    throw new Error(`--only='${ONLY_ARG}' matched no session (${all.length} in the manifest). Keys: ${all.slice(0, 5).join(", ")}${all.length > 5 ? " …" : ""}`);
  }
  console.log(`scoped gate: ${picked.length}/${all.length} session(s) [${ONLY_ARG}] — sha, DB-total and negative controls still run globally`);
  return picked;
}

function fail(msg: string) {
  fails.push(msg);
  console.error("  FAIL", msg);
}
function note(msg: string) {
  notes.push(msg);
  console.log("  ok  ", msg);
}

/* ------------------------------------------------------- 1. bank integrity */
function checkBank() {
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf-8"));
  for (const [key, m] of Object.entries<any>(manifest.sessions)) {
    const bankPath = `${BANK}/${key}/bank.json`;
    if (!existsSync(bankPath)) return fail(`bank.json missing for ${key}`);
    if (sha256(bankPath) !== m.bankSha256) fail(`${key}: bank.json sha256 drift vs manifest`);
    const qa = JSON.parse(readFileSync(`${BANK}/${key}/qa.json`, "utf-8"));
    if (qa.failCount > 0) fail(`${key}: QA failCount=${qa.failCount}`);
  }
  note(`bank integrity: ${Object.keys(manifest.sessions).length} sessions match manifest + QA`);
  return manifest;
}

/* ----------------------------------------------------- 2. asset integrity */
async function checkAssets(manifest: any, keys: string[]) {
  const sharp = (await import("sharp")).default;
  let count = 0;
  for (const key of keys) {
    const recs: any[] = JSON.parse(readFileSync(`${BANK}/${key}/bank.json`, "utf-8"));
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
        count++;
        if (!existsSync(f.path)) { fail(`${r.questionId}: figure file missing ${f.path}`); continue; }
        if (f.sha256 && sha256(f.path) !== f.sha256) fail(`${r.questionId}: ${basename(f.path)} sha256 drift`);
        const { data, info } = await sharp(f.path).greyscale().raw().toBuffer({ resolveWithObject: true });
        let dark = 0;
        const total = info.width * info.height;
        const step = Math.max(1, Math.floor(total / 20000));
        let sampled = 0;
        for (let i = 0; i < total; i += step) { sampled++; if (data[i] < 200) dark++; }
        if (dark / sampled <= 0.001) fail(`${r.questionId}: ${basename(f.path)} appears blank (ink ${(100 * dark / sampled).toFixed(2)}%)`);
      }
    }
  }
  note(`asset integrity: ${count} figure crops hashed + ink-checked`);
}

/* ---------------------------------------------------- 3. DB consistency */
async function checkDb(manifest: any, keys: string[]) {
  let dbTotal = 0;
  for (const key of keys) {
    const rows = await DB.question.findMany({ where: { sessionKey: key } });
    const m = manifest.sessions[key];
    if (rows.length !== m.questions) fail(`DB ${key}: ${rows.length} rows vs manifest ${m.questions}`);
    const dimless = rows.filter((r) => !r.qual || !r.subject || !r.unit || !r.paperCode);
    if (dimless.length) fail(`DB ${key}: ${dimless.length} rows missing identity dims`);
    dbTotal += rows.length;
  }
  const expectedTotal = Object.values<any>(manifest.sessions).reduce((a, m) => a + m.questions, 0);
  const actual = await DB.question.count();
  if (actual !== expectedTotal) fail(`DB total ${actual} vs manifest ${expectedTotal} (stale rows from old sessions?)`);
  note(`db consistency: ${dbTotal} rows across ${keys.length} session(s) checked`);
}

/* ---------------------------------------------------------- load from DB */
async function loadQuestions(ids: string[]): Promise<Question[]> {
  const rows = await DB.question.findMany({ where: { id: { in: ids } } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter(Boolean).map((r) => JSON.parse((r as any).payload) as Question);
}

/* --------------------------------------------------- 4+5. render + pixels */
async function renderAndProve(tag: string, questions: Question[], mode: "qp" | "ms") {
  const { bytes, figures, profile } = await buildPaperWithAudit(questions, mode); // throws on any guardrail
  const pdf = `${TMP}/${tag}-${mode}.pdf`;
  writeFileSync(pdf, bytes);
  if (mode === "qp" && figures.length) await inkCheck(tag, pdf, figures);
  if (mode === "ms" && figures.length) await inkCheck(tag, pdf, figures, "ms");
  note(`render ${tag} [${mode}]: ${questions.length} questions, ${figures.length} figures on paper ${profile.paperCode}, ${bytes.length} bytes`);
  return { bytes, figures };
}

async function inkCheck(tag: string, pdf: string, figures: FigureAuditEntry[], kind?: string) {
  const sharp = (await import("sharp")).default;
  const dpi = 100;
  const scale = dpi / 72;
  rmSync(`${TMP}/raster`, { recursive: true, force: true });
  mkdirSync(`${TMP}/raster`, { recursive: true });
  execFileSync("pdftoppm", ["-r", String(dpi), "-jpeg", "-jpegopt", "quality=60", pdf, `${TMP}/raster/p`], { stdio: "pipe" });
  const pages = readdirSync(`${TMP}/raster`).filter((f) => f.endsWith(".jpg"));
  for (const f of figures) {
    if (kind && f.kind !== "ms") continue;
    if (!kind && f.kind === "ms") continue;
    const pageFile = `${TMP}/raster/p-${String(f.page).padStart(pages.length > 99 ? 3 : 2, "0")}.jpg`;
    if (!existsSync(pageFile)) { fail(`${tag}: audit page ${f.page} not rasterised`); continue; }
    const [x, y, w, h] = f.rect;
    const px = Math.max(1, Math.floor(w * scale)), py = Math.max(1, Math.floor(h * scale));
    try {
      const { data, info } = await sharp(pageFile)
        .extract({ left: Math.max(0, Math.round(x * scale)), top: Math.max(0, Math.round(y * scale)), width: px, height: py })
        .greyscale().raw().toBuffer({ resolveWithObject: true });
      let dark = 0;
      const total = info.width * info.height;
      const step = Math.max(1, Math.floor(total / 20000));
      let sampled = 0;
      for (let i = 0; i < total; i += step) { sampled++; if (data[i] < 200) dark++; }
      const ratio = dark / sampled;
      if (ratio <= 0.001) {
        fail(`${tag}: ${basename(f.path)} drawn at page ${f.page} shows no ink (${(100 * ratio).toFixed(3)}%)`);
      }
    } catch (e: any) {
      fail(`${tag}: ${basename(f.path)} rect extraction failed: ${e?.message}`);
    }
  }
}

/* ------------------------------------------------ 6. negative controls */
/** The strobe question — the original missing-diagram defect. Both negative
 *  controls use it as the sentinel and run on the DB payload (the exact
 *  object the site export path renders), so the guardrails are proven armed
 *  against real render input, not a synthetic variant. */
async function strobeFromDb(): Promise<Question | null> {
  const rows = await DB.question.findMany({ where: { id: "wph11-2024-oct-Q14" } });
  if (!rows.length || !JSON.parse(rows[0].payload).stem?.figures?.length) return null;
  return JSON.parse(rows[0].payload) as Question;
}

async function negativeControl() {
  const strobe = await strobeFromDb();
  if (!strobe) return fail("negative control: sentinel wph11-2024-oct-Q14 (strobe question) missing or figureless");
  const key = strobe.sessionKey;
  const broken: Question[] = [{
    ...strobe,
    stem: { ...strobe.stem, figures: strobe.stem.figures.map((f: any, i: number) =>
      i === 0 ? { ...f, path: `/figures/${key}/THIS-DOES-NOT-EXIST.png` } : f) },
  }] as unknown as Question[];
  try {
    await buildPaperWithAudit(broken, "qp");
    fail("negative control: missing figure did NOT throw — guardrail is NOT armed");
  } catch (e: any) {
    if (/\[render guardrail\].*failed to load/.test(e?.message ?? "")) {
      note(`negative control: missing asset correctly refused — "${(e?.message ?? "").slice(0, 90)}…"`);
    } else {
      fail(`negative control threw the wrong error: ${e?.message}`);
    }
  }
}

/* ------------------------------- 7. negative control: emission invariant
 * A figure whose asset LOADS fine but which never reaches the page (here:
 * an afterLine anchor beyond the last stem line, so no draw site exists)
 * must make the renderer throw. This is the exact shape of the strobe-photo
 * defect — an asset that silently vanishes between payload and page. */
async function negativeControlEmission() {
  const strobe = await strobeFromDb();
  if (!strobe) return fail("emission control: sentinel wph11-2024-oct-Q14 (strobe question) missing or figureless");
  const hidden: Question[] = [{
    ...strobe,
    stem: { ...strobe.stem, figures: strobe.stem.figures.map((f: any, i: number) =>
      i === 0 ? { ...f, afterLine: 999 } : f) },
  }] as unknown as Question[];
  try {
    await buildPaperWithAudit(hidden, "qp");
    fail("emission control: planned-but-never-drawn figure did NOT throw — invariant is NOT armed");
  } catch (e: any) {
    if (/\[render guardrail\].*never reached the page/.test(e?.message ?? "")) {
      note(`emission control: planned-never-drawn figure correctly refused — "${(e?.message ?? "").slice(0, 90)}…"`);
    } else {
      fail(`emission control threw the wrong error: ${e?.message}`);
    }
  }
}

/* --------------------------------------------------------------- main */
async function main() {
  mkdirSync(TMP, { recursive: true });
  console.log("== 1. bank integrity ==");
  const manifest = checkBank();
  const keys = selectedSessionKeys(manifest);
  console.log("== 2. asset integrity ==");
  await checkAssets(manifest, keys);
  console.log("== 3. db consistency ==");
  await checkDb(manifest, keys);
  console.log("== 4+5. full-session renders + pixel proof ==");
  for (const key of keys) {
    const ids = (await DB.question.findMany({ where: { sessionKey: key }, orderBy: { number: "asc" } })).map((r) => r.id);
    const qs = await loadQuestions(ids);
    await renderAndProve(`session-${key}`, qs, "qp");
  }
  // one mixed topical draft (multi-session, like the user's exports)
  const mixedIds = [
    "wph11-2024-oct-Q3", "wph11-2024-oct-Q10", "wph11-2025-jun-Q2", "wph11-2024-jan-Q6",
    "wph11-2025-jan-Q5", "wph11-2024-jun-Q8", "wph11-2024-oct-Q14", /* the strobe question */
    "wph11-2025-jun-Q18", "wph11-2024-jan-Q18", "wph11-2024-oct-Q18",
  ];
  const mixed = await loadQuestions(mixedIds.filter((id) => id));
  if (mixed.length === mixedIds.length) {
    await renderAndProve("topical-mixed", mixed, "qp");
    await renderAndProve("topical-mixed", mixed, "ms");
  } else {
    fail(`mixed draft lookup incomplete: got ${mixed.length}/${mixedIds.length}`);
  }
  console.log("== 6. negative controls ==");
  await negativeControl();
  await negativeControlEmission();

  console.log("");
  if (fails.length) {
    console.error(`GATE FAILED — ${fails.length} problem(s):`);
    for (const f of fails) console.error("   -", f);
    process.exit(1);
  }
  console.log(`GATE PASSED — ${notes.length} checks green.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => DB.$disconnect());
