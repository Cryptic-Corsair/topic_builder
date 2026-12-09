/**
 * verify_page_breaks.ts — the gate for the paper-flow policies the teacher
 * commissioned (2026-12):
 *   D9 "fresh page per written question" — the page where written question
 *      N ends must never also open written question N+1.
 *   D12 "the real booklets' part flow" (2026-12-09) — parts typeset
 *      CONTINUOUSLY like the printed papers (audited against every source:
 *      scripts/audit_question_pages.py — 154 over-pushes dropped to ~18
 *      borderline deltas): a part's RUN (label + text + figures + marks
 *      line) places atomically when it fits the remaining space and moves
 *      to the next page otherwise; the ANSWER space splits under F2; and
 *      the question's FIRST part rides the stem's page — when its whole
 *      unit does not fit the remaining space it still STARTS there if its
 *      head + two answer rows fit, letting the rest flow (the
 *      big-diagram-in-part-(a) class the teacher reported, evidenced by
 *      WPH12 June 2025 Q13(a) and January 2025 Q15(a) in their real
 *      papers — asserted here as regression cases).
 *
 * Proofs, all on REAL DB questions:
 *   P1 STRUCTURAL (live canvas pipeline) — planQpSections (qp-plan.ts, the
 *      exact blocks PaperCanvas paginates) + paginateBlocks with estimated
 *      text heights. The between-question brk is an unconditional flush, so
 *      the D9 invariant holds for ANY heights; estimates only shape the
 *      within-question flow.
 *   P1-NEGATIVE CONTROL — the same plan with the between-question brks
 *      stripped MUST violate the D9 invariant, proving the check can
 *      detect the defect it exists for.
 *   P1b RUN ATOMICITY — a part run that fits a page never SPLITS mid-run
 *      (label+text+figures+marks stay together); a synthetic mid-run split
 *      must fire the checker.
 *   P1c FIRST-RIDER REGRESSION — the D12 evidence questions: their first
 *      part must share the stem's page in the LIVE plan.
 *   P2 ARTIFACT (export engine) — buildPaperWithAudit (pdf.ts, real formula
 *      heights, real fonts, cover + furniture) → PDF bytes → pdftotext
 *      -layout per page → no written question's stem may appear after a
 *      written question's "(Total for Question N" on the same page.
 *   P2b RUN ATOMICITY on the export engine's own exposed plan, plus the
 *      synthetic mid-run split arming control.
 *   P2c FIRST-RIDER REGRESSION in the export engine — the D12 evidence
 *      questions' PDFs: part (a) on the same page as the stem.
 *
 * Exit 0 = policies hold everywhere and every negative control fired.
 */
import { writeFileSync, mkdirSync } from "fs";
import { execFileSync } from "child_process";
import { PrismaClient } from "@prisma/client";
import { buildPaperWithAudit } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";
import { planQpSections } from "../src/components/quanta/paper/qp-plan";
import { paginateBlocks, type ResolvedBlock } from "../src/components/quanta/paper/paginate";
import { MEASURED_KINDS, type Block } from "../src/components/quanta/paper/paper-blocks";
import { LIMIT, TOP_FIRST } from "../src/lib/paper-layout";
import { partUnitEnd, type UnitBlock, isPartRun } from "../src/lib/part-units";

const DB = new PrismaClient();
const TMP = "/tmp/quanta-pagebreak";
const fails: string[] = [];
const notes: string[] = [];
let armFired = 0;
const fail = (m: string) => { fails.push(m); console.error("  FAIL", m); };
const ok = (m: string) => { notes.push(m); console.log("  ok  ", m); };

/* ------------------------------------------------------------ P1 helpers */

/** Rough text-height estimate for the DOM-measured kinds — plenty for a
 * structural proof (the brk flush is unconditional; heights only shape the
 * within-question flow the policy does not touch). */
function estimateH(b: Block): number {
  if (!MEASURED_KINDS.has(b.kind)) return (b as Block & { h: number }).h;
  const words = ("words" in b ? (b as { words: unknown[][] }).words : []) as unknown[][];
  const chars = words.reduce((a, line) => a + line.length, 0) * 5.5;
  const w = ("w" in b && (b as { w?: number }).w ? (b as { w: number }).w : 460);
  const lines = Math.max(1, Math.ceil(chars / Math.max(40, w)));
  const pad = ((b as { padTop?: number }).padTop ?? 0) + ((b as { paraPad?: number }).paraPad ?? 0);
  const lh = (b as { lh?: number }).lh ?? 14;
  if (b.kind === "opts") return 4 * 24 + 14;
  return pad + lines * lh + 4;
}

const num = (s: string) => parseInt(s.replace(/^\*/, ""), 10);

interface PageMap { ends: Set<number>; opens: Set<number>; }

/** D9: the page that CLOSES written question N must not also OPEN written
 * question N+1 (and never a later one). `negative` runs only COUNT. */
function checkInvariant(tag: string, pages: ResolvedBlock[][], mcqCount: number, writtenCount: number, negative = false): number {
  const maps: PageMap[] = [];
  for (const page of pages) {
    const m: PageMap = { ends: new Set(), opens: new Set() };
    for (const b of page) {
      if (b.kind === "qstem") {
        const n = num((b as { num: string }).num);
        if (n > mcqCount) m.opens.add(n);
      }
      if (b.kind === "qtotal") {
        const mT = /\(Total for Question (\d+) =/.exec((b as { text: string }).text);
        if (mT && parseInt(mT[1], 10) > mcqCount) m.ends.add(parseInt(mT[1], 10));
      }
    }
    maps.push(m);
  }
  let violations = 0;
  for (const m of maps) {
    for (const e of m.ends) {
      for (const o of m.opens) {
        if (o > e) {
          violations++;
          if (!negative) fail(`${tag}: a page both closes written Q${e} and opens written Q${o}`);
        }
      }
    }
  }
  return violations;
}

/* ------------------------------------------- part-run helpers (D12) ----- */

/** Is block index i the opener of its part run? Runs are contiguous. */
const isRunOpener = (blocks: UnitBlock[], i: number) => {
  const R = blocks[i].run;
  return !!R && isPartRun(R) && (i === 0 || blocks[i - 1].run !== R);
};

/** The question's FIRST part rider: run id ends '-p0' and it has no child
 * runs anywhere in the block list (a leaf). It may legitimately flow
 * block-by-block under D12, so run atomicity does not apply to it. */
function isFirstLeafRider(blocks: UnitBlock[], i: number): boolean {
  const R = blocks[i].run;
  if (!R || !R.endsWith("-p0")) return false;
  for (const b of blocks) {
    if (b.run && b.run.startsWith(R + "-")) return false;
  }
  return true;
}

/** D12 run atomicity: a part run (label + text + figures + marks line) that
 * fits on one page must have ALL its blocks on ONE page. The first leaf
 * rider is exempt (it may flow block-by-block like the real booklet's
 * continuous typesetting); answer blocks after the run are NOT part of the
 * run and split freely under F2. */
function checkRunAtomicity(tag: string, blocks: UnitBlock[], pages: UnitBlock[][], usable: number, negative = false): number {
  let violations = 0;
  let checked = 0;
  for (let i = 0; i < blocks.length; i++) {
    if (!isRunOpener(blocks, i)) continue;
    const R = blocks[i].run!;
    if (isFirstLeafRider(blocks, i)) continue;
    let runH = 0;
    let j = i;
    while (j < blocks.length && blocks[j].run === R) { runH += blocks[j].h; j++; }
    if (runH > usable) continue;                       // oversize run: flows under F1–F5
    checked++;
    const home = new Set<number>();
    for (let t = i; t < j; t++) {
      let found = -1;
      for (let pi = 0; pi < pages.length && found < 0; pi++) {
        if (pages[pi].includes(blocks[t])) found = pi;
      }
      home.add(found);
    }
    if (home.size > 1 || home.has(-1)) {
      violations++;
      if (!negative) fail(`${tag}: part run ${R} (${runH.toFixed(1)}pt, fits a page) split across pages ${[...home].map((p) => (p < 0 ? "?" : p + 1)).join("/")}`);
    }
    i = j - 1;
  }
  if (!negative && !violations) ok(`${tag}: ${checked} part runs atomic (label+text+figures+marks stay whole)`);
  return violations;
}

/** D12 first-rider regression: in the LIVE plan, the question's first leaf
 * part's partFirst must sit on the SAME page as the question's qstem. */
function checkFirstRider(tag: string, blocks: UnitBlock[], pages: UnitBlock[][]): void {
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].kind !== "qstem") continue;
    const qn = num((blocks[i] as { num: string }).num);
    // the SAME question's first part run (never a later question's)
    let j = i + 1;
    while (j < blocks.length && !(isRunOpener(blocks, j) && blocks[j].run!.startsWith(`q${qn}-p0`))) j++;
    if (j >= blocks.length) continue;                    // MCQs have no parts
    const R = blocks[j].run!;
    if (!isFirstLeafRider(blocks, j)) continue;         // parents: D11 parent rule still governs
    const stemPage = pages.findIndex((p) => p.includes(blocks[i]));
    const firstPage = pages.findIndex((p) => p.some((b) => b.run === R && b.kind === "partFirst"));
    if (stemPage >= 0 && firstPage >= 0 && stemPage !== firstPage) {
      fail(`${tag}: question stem on page ${stemPage + 1} but its first part ${R} opens page ${firstPage + 1} (the first leaf part must ride the stem's page)`);
    } else if (stemPage >= 0 && firstPage >= 0) {
      ok(`${tag}: first part ${R} rides the stem's page ${stemPage + 1} (D12)`);
    }
  }
}

/* --------------------------------------------------------------- P1 run */

function p1(tag: string, qs: Question[]) {
  const mcqCount = qs.filter((q) => q.type === "mcq").length;
  const writtenCount = qs.length - mcqCount;
  if (!writtenCount) return ok(`${tag}: no written questions — policy not applicable`);
  const { blocks } = planQpSections(qs);

  const brkAt = (b: Block) => b.kind === "brk";
  // between-written brks sit immediately BEFORE a written question's stem
  const isBetweenWritten = (i: number): boolean => {
    if (!brkAt(blocks[i])) return false;
    const next = blocks.slice(i + 1).find((b) => b.kind !== "brk");
    return !!next && next.kind === "qstem" && num((next as { num: string }).num) > mcqCount;
  };
  const brkCount = blocks.filter((_, i) => isBetweenWritten(i)).length;
  if (brkCount !== writtenCount - 1) {
    return fail(`${tag}: expected ${writtenCount - 1} between-written brks in the plan, found ${brkCount}`);
  }

  const resolve = (bs: Block[]) => bs.map((b) => ({ ...b, h: estimateH(b) }) as ResolvedBlock);
  const usable = LIMIT - TOP_FIRST;

  // P1 — the D9 policy must hold
  const resolved = resolve(blocks);
  const pages = paginateBlocks(resolved, usable);
  const v = checkInvariant(tag, pages, mcqCount, writtenCount);
  if (!v) ok(`${tag}: live-plan pagination clean — ${pages.length} pages, ${writtenCount} written Qs each on a fresh opener`);

  // P1b — D12 run atomicity must hold on the same plan
  checkRunAtomicity(`${tag}-RUNS`, resolved as unknown as UnitBlock[], pages as unknown as UnitBlock[][], usable);

  // P1b arming control — a synthetic mid-run split of a real fitting run
  // must fire the checker (proving it detects splits in live-plan data)
  const flat = (pages as unknown as UnitBlock[][]).flat();
  let cut = -1;
  for (let idx = 0; idx < flat.length; idx++) {
    if (!isRunOpener(flat, idx) || isFirstLeafRider(flat, idx)) continue;
    let runH = 0, k = idx;
    while (k < flat.length && flat[k].run === flat[idx].run) { runH += flat[k].h; k++; }
    if (runH <= usable && k - idx >= 2) { cut = idx; break; }
  }
  if (cut >= 0) {
    const synthetic = [flat.slice(0, cut + 1), flat.slice(cut + 1)] as unknown as UnitBlock[][];
    const sv = checkRunAtomicity(`${tag}-RUNARM`, flat, synthetic, usable, true);
    if (sv > 0) { armFired += sv; ok(`${tag}: synthetic mid-run split FIRED the run checker (${sv}) — armed`); }
    else fail(`${tag}: synthetic mid-run split did NOT fire — the run checker cannot detect splits`);
  }

  // P1c — the first rider must ride the stem's page
  checkFirstRider(`${tag}-RIDER`, resolved as unknown as UnitBlock[], pages as unknown as UnitBlock[][]);

  // negative control — strip the between-written brks (the old behaviour);
  // violations here are the SUCCESS signal (the check detects the defect)
  const old = blocks.filter((_, i) => !isBetweenWritten(i));
  const oldPages = paginateBlocks(resolve(old), usable);
  const oldV = checkInvariant(`${tag}-NEGATIVE`, oldPages, mcqCount, writtenCount, true);
  if (oldV > 0) ok(`${tag}: negative control FIRED (${oldV} violation(s) without the brks) — the check is armed`);
  else fail(`${tag}: negative control did NOT fire — check cannot detect the defect`);

  console.log(`      ${tag} page map: ${pageSummary(pages)}`);
}

function pageSummary(pages: ResolvedBlock[][]): string {
  return pages.map((p, i) => {
    const open = p.find((b) => b.kind === "qstem");
    const close = [...p].reverse().find((b) => b.kind === "qtotal");
    const parts: string[] = [];
    if (open) parts.push(`opens Q${num((open as { num: string }).num)}`);
    if (close) parts.push(`closes Q${/\(Total for Question (\d+)/.exec((close as { text: string }).text)?.[1]}`);
    return `p${i + 1}:` + (parts.join(" ") || "flow");
  }).join("  ");
}

/* --------------------------------------------------------------- P2 run */

/* Stem lines in pdftotext -layout output. The leading-whitespace bound is
 * generous because -layout pads columns per-page (on the SECTION B header
 * page the stem sits at col ~28, on plain pages at col 0). Two shapes:
 *   TEXT — "12 In an experiment …" (the common one; QWC asterisk may carry
 *          its own gap after the mark);
 *   LONE — the bold number on its own line (observed on the QWC question,
 *          where the gutter asterisk + bold number split into separate runs).
 * The LONE shape collides with EVEN-PAGE FOOTERS: decorateQPPage draws the
 * page number at x=52.1 (left edge) on even pages. Footer numbers are always
 * among the LAST two non-empty lines of a page (odd pages end "Turn over"),
 * while stems open a page — so a lone number counts only outside that
 * footer zone. */
const STEM_TEXT_RE = /^ {0,60}(?:\*\s*)?(\d{1,2})\s+\S/;
const STEM_LONE_RE = /^ {0,60}(?:\*\s*)?(\d{1,2})\s*$/;
const TOTAL_RE = /\(Total for Question (\d+) =/;
const PART_A_RE = /^ {0,30}\(a\)/m;

async function p2(tag: string, qs: Question[]) {
  const mcqCount = qs.filter((q) => q.type === "mcq").length;
  const writtenCount = qs.length - mcqCount;
  if (!writtenCount) return ok(`${tag}: no written questions — engine artifact not applicable`);
  const { bytes, profile, plan } = await buildPaperWithAudit(qs, "qp", undefined, { exposePlan: true });
  const pdf = `${TMP}/${tag}.pdf`;
  writeFileSync(pdf, bytes);

  /* P2b — D12 run atomicity on the export engine's OWN paginated pages
   * (captured before drawing, so this is the real plan), plus the synthetic
   * mid-run split arming control on the real engine blocks. */
  if (plan) {
    const eBlocks = plan.blocks as unknown as UnitBlock[];
    const ePages = plan.pages as unknown as UnitBlock[][];
    const usable = LIMIT - TOP_FIRST;
    checkRunAtomicity(`${tag}-P2RUNS`, eBlocks, ePages, usable);
    checkFirstRider(`${tag}-P2RIDER`, eBlocks, ePages);
    const flat = ePages.flat();
    let cut = -1;
    for (let idx = 0; idx < flat.length; idx++) {
      if (!isRunOpener(flat, idx) || isFirstLeafRider(flat, idx)) continue;
      let runH = 0, k = idx;
      while (k < flat.length && flat[k].run === flat[idx].run) { runH += flat[k].h; k++; }
      if (runH <= usable && k - idx >= 2) { cut = idx; break; }
    }
    if (cut >= 0) {
      const synthetic = [flat.slice(0, cut + 1), flat.slice(cut + 1)] as unknown as UnitBlock[][];
      const sv = checkRunAtomicity(`${tag}-P2ARM`, flat, synthetic, usable, true);
      if (sv > 0) ok(`${tag}: export engine — synthetic mid-run split FIRED the checker (${sv}) — armed on engine blocks`);
      else fail(`${tag}: synthetic mid-run split did NOT fire on engine blocks`);
    } else {
      fail(`${tag}: no multi-block fitting run found for the synthetic arming split`);
    }
  } else {
    fail(`${tag}: exposePlan returned no plan — gate cannot check the export engine's parts`);
  }

  const layout = execFileSync("pdftotext", ["-layout", pdf, "-"], { stdio: ["ignore", "pipe", "pipe"] }).toString();
  const rawPages = layout.split(/\f/);
  if (rawPages.length && !rawPages[rawPages.length - 1].trim()) rawPages.pop();

  let scanning = false;
  const seenOpens = new Set<number>();
  let violations = 0;
  const map: string[] = [];
  rawPages.forEach((text, pi) => {
    const lines = text.split("\n");
    if (!scanning) {
      if (lines.some((l) => /SECTION (A|B)/.test(l))) scanning = true;
      else return;   // cover pages carry no questions
    }
    if (!text.trim()) { fail(`${tag}: BLANK content page at pdf page ${pi + 1}`); return; }
    const nonEmptyIdx = lines.map((l, i) => [l, i] as const).filter(([l]) => l.trim());
    const footerZone = new Set(nonEmptyIdx.slice(-2).map(([, i]) => i));
    const endsHere: number[] = [];
    const opensHere: number[] = [];
    let lastTotal: number | null = null;
    lines.forEach((line, li) => {
      const tm = TOTAL_RE.exec(line);
      if (tm) { lastTotal = parseInt(tm[1], 10); if (lastTotal > mcqCount) endsHere.push(lastTotal); }
      const m = STEM_TEXT_RE.exec(line)
        ?? (footerZone.has(li) ? null : STEM_LONE_RE.exec(line));
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > mcqCount) {
          opensHere.push(n);
          seenOpens.add(n);
          if (lastTotal != null && lastTotal > mcqCount && lastTotal < n) {
            violations++;
            fail(`${tag}: pdf page ${pi + 1} opens written Q${n} AFTER written Q${lastTotal} closed on the same page`);
          }
        }
      }
    });
    if (endsHere.length || opensHere.length) {
      map.push(`pdfp${pi + 1}:` + [
        opensHere.length ? `opens Q${[...new Set(opensHere)].join(",")}` : "",
        endsHere.length ? `closes Q${[...new Set(endsHere)].join(",")}` : "",
      ].filter(Boolean).join(" "));
    }
  });
  if (!scanning) return fail(`${tag}: no SECTION header found in pdftotext output — parse failed`);
  if (seenOpens.size < writtenCount) {
    fail(`${tag}: only ${[...seenOpens].sort((a, b) => a - b).join(",")}/${writtenCount} written stems detected — stem regex missed lines (harness bug, not policy)`);
  }
  if (!violations) ok(`${tag}: exported PDF (${profile.paperCode}, ${bytes.length}B) clean — no written question shares its closer's page`);
  console.log(`      ${tag} artifact map: ${map.join("  ")}`);
}

/* P2c — the D12 EVIDENCE questions from the teacher's complaint: their
 * first part (a) must share the stem's page in the exported PDF. */
async function p2c(id: string) {
  const row = await DB.question.findUnique({ where: { id } });
  if (!row) return fail(`P2c: ${id} not in DB`);
  const q = JSON.parse((row as { payload: string }).payload) as Question;
  const { bytes } = await buildPaperWithAudit([q], "qp", undefined, {});
  const pdf = `${TMP}/p2c-${id}.pdf`;
  writeFileSync(pdf, bytes);
  const layout = execFileSync("pdftotext", ["-layout", pdf, "-"], { stdio: ["ignore", "pipe", "pipe"] }).toString();
  const pages = layout.split(/\f/);
  if (pages.length && !pages[pages.length - 1].trim()) pages.pop();
  const stemPage = pages.findIndex((t) => new RegExp(`^ {0,60}(?:\\*\\s*)?1\\s+\\S`, "m").test(t));
  const partAPage = pages.findIndex((t) => PART_A_RE.test(t));
  if (stemPage < 0 || partAPage < 0) {
    return fail(`P2c ${id}: stem or part (a) not found in the pdftotext map (harness)`);
  }
  if (stemPage !== partAPage) {
    fail(`P2c ${id}: part (a) opens pdf page ${partAPage + 1} while the stem sits on page ${stemPage + 1} — the first part must ride the stem's page`);
  } else {
    ok(`P2c ${id}: part (a) rides the stem's page ${stemPage + 1} (D12 evidence)`);
  }
}

/* ----------------------------------------------------------------- main */

async function main() {
  mkdirSync(TMP, { recursive: true });
  const sessions = await DB.question.findMany({ distinct: ["sessionKey"], select: { sessionKey: true } });
  const keys = sessions.map((s) => s.sessionKey).sort();
  const pick = (want: string) => keys.includes(want) ? want : keys[0];
  const sessionKeys = [...new Set([pick("wph11-2024-oct"), pick("wph12-2021-oct")])];
  console.log(`sessions under test: ${sessionKeys.join(", ")}`);

  for (const key of sessionKeys) {
    const rows = await DB.question.findMany({ where: { sessionKey: key }, orderBy: { number: "asc" } });
    const qs = rows.map((r) => JSON.parse((r as { payload: string }).payload) as Question);
    console.log(`== ${key}: ${qs.length} questions ==`);
    p1(key, qs);
    await p2(key, qs);
  }

  // multi-session topical draft — the exact shape the builder produces
  const mixedIds = [
    "wph11-2024-oct-Q3", "wph11-2024-oct-Q10", "wph11-2025-jun-Q2", "wph11-2024-jan-Q6",
    "wph11-2025-jan-Q5", "wph11-2024-jun-Q8", "wph11-2024-oct-Q14",
    "wph11-2025-jun-Q18", "wph11-2024-jan-Q18", "wph11-2024-oct-Q18",
  ];
  const rows = await DB.question.findMany({ where: { id: { in: mixedIds } } });
  if (rows.length === mixedIds.length) {
    const byId = new Map(rows.map((r) => [r.id, JSON.parse((r as { payload: string }).payload) as Question]));
    const mixed = mixedIds.map((id) => byId.get(id)!).filter(Boolean);
    console.log(`== topical-mixed: ${mixed.length} questions ==`);
    p1("topical-mixed", mixed);
    await p2("topical-mixed", mixed);
  } else {
    fail(`topical-mixed lookup incomplete: ${rows.length}/${mixedIds.length}`);
  }

  // the D12 regression evidence (the teacher's reported class, real papers)
  await p2c("wph12-2025-jun-Q13");
  await p2c("wph12-2025-jan-Q15");

  console.log("");
  if (armFired === 0) {
    fail("run-atomicity arming control never fired — the run checker would not detect splits");
  }
  if (fails.length) {
    console.error(`PAGE-BREAK GATE FAILED — ${fails.length} problem(s)`);
    process.exit(1);
  }
  console.log(`PAGE-BREAK GATE PASSED — ${notes.length} checks green (incl. negative controls)`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => DB.$disconnect());
