/**
 * verify_page_breaks.ts — the gate for the paper-flow policies the teacher
 * commissioned (2026-12):
 *   D9 "fresh page per written question" — the page where written question
 *      N ends must never also open written question N+1.
 *   D11 "part keep-together" (2026-12-09, re-commissioned 2026-12-10) —
 *      a (sub)part's unit — its run (label + text + figures + "(N)" line),
 *      its answer space, and its FIRST subpart's whole unit (a parent's
 *      intro never dangles at a page bottom) — is placed WHOLLY on one page
 *      or opens the next page whole. Later subparts are their own units and
 *      may lawfully open the next page. No part is ever spread over two
 *      pages; units taller than a full page open fresh and flow internally.
 *      (The D12 "continuous" default — answer rows splitting under F2, the
 *      first leaf part riding the stem's page — was rejected by the teacher
 *      on 2026-12-10 after an exported topical paper showed eight such
 *      splits, including near-blank spill pages; the first-rider exception
 *      is gone and this gate now asserts the opposite: atomicity.)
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
 *   P1b UNIT ATOMICITY — every part unit that fits a page (the paginators'
 *      own partUnitNeed <= usable) must have ALL its blocks — run, answers,
 *      glued first subpart — on ONE page. A synthetic mid-unit split must
 *      fire the checker (arming control).
 *   P2 ARTIFACT (export engine) — buildPaperWithAudit (pdf.ts, real formula
 *      heights, real fonts, cover + furniture) → PDF bytes → pdftotext
 *      -layout per page → no written question's stem may appear after a
 *      written question's "(Total for Question N" on the same page.
 *   P2b UNIT ATOMICITY on the export engine's own exposed plan, plus the
 *      synthetic mid-unit split arming control.
 *   P2c the teacher's evidence questions (WPH12 June 2025 Q13, January
 *      2025 Q15 — the cases D12 cited FOR splitting): their first part
 *      must now be atomic in the exported plan (never split across pages).
 *
 * Exit 0 = policies hold everywhere and every negative control fired.
 */
import { writeFileSync, mkdirSync } from "fs";
import { execFileSync } from "child_process";
import { PrismaClient } from "@prisma/client";
import { buildPaperWithAudit } from "../src/lib/pdf";
import type { Question } from "../src/lib/types";
import { planQpSections, planQuestion } from "../src/components/quanta/paper/qp-plan";
import { paginateBlocks, type ResolvedBlock } from "../src/components/quanta/paper/paginate";
import { MEASURED_KINDS, type Block } from "../src/components/quanta/paper/paper-blocks";
import { LIMIT, TOP_FIRST, ROW } from "../src/lib/paper-layout";
import { partUnitEnd, partUnitNeed, type UnitBlock, isPartRun } from "../src/lib/part-units";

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

/* ------------------------------------------- part-unit helpers (D11) --- */

/** Is block index i the opener of its part run? Runs are contiguous. */
const isRunOpener = (blocks: UnitBlock[], i: number) => {
  const R = blocks[i].run;
  return !!R && isPartRun(R) && (i === 0 || blocks[i - 1].run !== R);
};

/** D11 / 2026-12-10 unit atomicity: every part unit — its run (label, text,
 * figures, marks line), its answer space, and the glued first subpart —
 * that fits a page (the paginators' own criterion: partUnitNeed <= usable)
 * must have ALL its blocks on ONE page. No exemptions: the first leaf part
 * is a unit like any other (the D12 first-rider exception was removed by
 * the teacher's 2026-12-10 review — it split Q8 (a) across pages). */
function checkUnitAtomicity(tag: string, blocks: UnitBlock[], pages: UnitBlock[][], usable: number, negative = false): number {
  let violations = 0;
  let checked = 0;
  for (let i = 0; i < blocks.length; i++) {
    if (!isRunOpener(blocks, i)) continue;
    const need = partUnitNeed(blocks, i, true);
    if (need == null || need > usable) continue;         // cannot be whole even shrunk: flows
    const end = partUnitEnd(blocks, i);
    checked++;
    const home = new Set<number>();
    for (let t = i; t < end; t++) {
      let found = -1;
      for (let pi = 0; pi < pages.length && found < 0; pi++) {
        if (pages[pi].includes(blocks[t])) found = pi;
      }
      home.add(found);
    }
    if (home.size > 1 || home.has(-1)) {
      violations++;
      if (!negative) fail(`${tag}: part unit ${blocks[i].run} (${need.toFixed(1)}pt, fits a page) split across pages ${[...home].map((p) => (p < 0 ? "?" : p + 1)).join("/")}`);
    }
    i = end - 1;   // the glued first subpart is inside this extent
  }
  if (!negative && !violations) ok(`${tag}: ${checked} part units atomic (run + answers + first subpart stay whole)`);
  return violations;
}

/* ------------------------------------------------------------- D13 fill --- */

/** D13 fill-to-bottom: every page whose trailing content block is an answer
 * must have consumed the page's leftover rows — unless the answer already
 * sits at its maxSlots cap. Proves the stretch ran on this plan. */
function checkFill(tag: string, pages: any[][], usable: number): void {
  let bad = 0;
  let checked = 0;
  for (const page of pages) {
    let used = 0;
    for (const b of page) used += b.h;
    const leftover = usable - used;
    let k = page.length - 1;
    while (k >= 0 && (page[k].kind === "qtotal" || page[k].kind === "secTotal")) k--;
    const tail = k >= 0 ? page[k] : null;
    if (!tail || tail.kind !== "answer") continue;
    checked++;
    const slots = (tail.labels?.length ?? 0) + (tail.extra ?? 0);
    const max = tail.maxSlots ?? slots;
    if (leftover >= ROW && slots < max) {
      bad++;
      fail(`${tag}: page ends with a ${slots}/${max}-row answer but ${leftover.toFixed(0)}pt remains — the fill-to-bottom stretch did not run`);
    }
  }
  if (!bad) ok(`${tag}: ${checked} answer-tailed pages filled to the bottom (D13 stretch armed)`);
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

  // P1b — D11 unit atomicity must hold on the same plan
  checkUnitAtomicity(`${tag}-UNITS`, resolved as unknown as UnitBlock[], pages as unknown as UnitBlock[][], usable);
  checkFill(`${tag}-FILL`, pages as unknown as any[][], usable);

  // P1b arming control — a synthetic mid-unit split of a real fitting unit
  // must fire the checker (proving it detects splits in live-plan data)
  const flat = (pages as unknown as UnitBlock[][]).flat();
  let cut = -1;
  for (let idx = 0; idx < flat.length; idx++) {
    if (!isRunOpener(flat, idx)) continue;
    const need = partUnitNeed(flat, idx);
    const end = need == null ? idx : partUnitEnd(flat, idx);
    if (need != null && need <= usable && end - idx >= 2) { cut = idx; break; }
  }
  if (cut >= 0) {
    const synthetic = [flat.slice(0, cut + 1), flat.slice(cut + 1)] as unknown as UnitBlock[][];
    const sv = checkUnitAtomicity(`${tag}-UNITARM`, flat, synthetic, usable, true);
    if (sv > 0) { armFired += sv; ok(`${tag}: synthetic mid-unit split FIRED the unit checker (${sv}) — armed`); }
    else fail(`${tag}: synthetic mid-unit split did NOT fire — the unit checker cannot detect splits`);
  } else {
    fail(`${tag}: no fitting multi-block part unit found for the synthetic arming split`);
  }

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

async function p2(tag: string, qs: Question[]) {
  const mcqCount = qs.filter((q) => q.type === "mcq").length;
  const writtenCount = qs.length - mcqCount;
  if (!writtenCount) return ok(`${tag}: no written questions — engine artifact not applicable`);
  const { bytes, profile, plan } = await buildPaperWithAudit(qs, "qp", undefined, { exposePlan: true });
  const pdf = `${TMP}/${tag}.pdf`;
  writeFileSync(pdf, bytes);

  /* P2b — D11 unit atomicity on the export engine's OWN paginated pages
   * (captured before drawing, so this is the real plan), plus the synthetic
   * mid-unit split arming control on the real engine blocks. */
  if (plan) {
    const eBlocks = plan.blocks as unknown as UnitBlock[];
    const ePages = plan.pages as unknown as UnitBlock[][];
    const usable = LIMIT - TOP_FIRST;
    checkUnitAtomicity(`${tag}-P2UNITS`, eBlocks, ePages, usable);
    checkFill(`${tag}-P2FILL`, ePages as unknown as any[][], usable);
    const flat = ePages.flat();
    let cut = -1;
    for (let idx = 0; idx < flat.length; idx++) {
      if (!isRunOpener(flat, idx)) continue;
      const need = partUnitNeed(flat, idx);
      const end = need == null ? idx : partUnitEnd(flat, idx);
      if (need != null && need <= usable && end - idx >= 2) { cut = idx; break; }
    }
    if (cut >= 0) {
      const synthetic = [flat.slice(0, cut + 1), flat.slice(cut + 1)] as unknown as UnitBlock[][];
      const sv = checkUnitAtomicity(`${tag}-P2ARM`, flat, synthetic, usable, true);
      if (sv > 0) ok(`${tag}: export engine — synthetic mid-unit split FIRED the checker (${sv}) — armed on engine blocks`);
      else fail(`${tag}: synthetic mid-unit split did NOT fire on engine blocks`);
    } else {
      fail(`${tag}: no fitting multi-block part unit found for the synthetic arming split`);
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

/* P2c — the teacher's evidence questions (the cases D12 cited FOR splitting):
 * their first part must now be ATOMIC in the exported plan — never spread
 * over two pages (2026-12-10 commission; the old check asserted the opposite
 * and was inverted with the policy). */
async function p2c(id: string) {
  const row = await DB.question.findUnique({ where: { id } });
  if (!row) return fail(`P2c: ${id} not in DB`);
  const q = JSON.parse((row as { payload: string }).payload) as Question;
  const { plan } = await buildPaperWithAudit([q], "qp", undefined, { exposePlan: true });
  if (!plan) return fail(`P2c ${id}: no exposed plan (harness)`);
  const blocks = plan.blocks as unknown as UnitBlock[];
  const pages = plan.pages as unknown as UnitBlock[][];
  const usable = LIMIT - TOP_FIRST;
  const i = blocks.findIndex((b, idx) => isRunOpener(blocks, idx) && b.run!.endsWith("-p0"));
  if (i < 0) return fail(`P2c ${id}: no first part unit found in the plan (harness)`);
  const need = partUnitNeed(blocks, i);
  const end = partUnitEnd(blocks, i);
  if (need != null && need <= usable) {
    const home = new Set<number>();
    for (let t = i; t < end; t++) {
      home.add(pages.findIndex((p) => p.includes(blocks[t])));
    }
    if (home.size > 1 || home.has(-1)) {
      fail(`P2c ${id}: first part spread over pages ${[...home].map((p) => (p < 0 ? "?" : p + 1)).join("/")} — must be atomic`);
    } else {
      ok(`P2c ${id}: first part atomic on page ${[...home][0] + 1} (${need.toFixed(1)}pt unit)`);
    }
  } else {
    ok(`P2c ${id}: first part unit (${need == null ? "?" : need.toFixed(1)}pt) exceeds a page — flows under F1–F5 (exempt)`);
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

  // the teacher's 2026-12-10 evidence questions — the first part must be atomic
  await p2c("wph12-2025-jun-Q13");
  await p2c("wph12-2025-jan-Q15");

  /* P15 — D15 measured answer spaces: the planners must size answer blocks
   * from the payload's measured `answerRows`, not the legacy marks×2 rule.
   * 2021-jun Q11 is the canonical evidence: its three 2-mark parts print 4,
   * 5+label and 4+label rows in the real booklet (P66393A p9) — mechanical
   * 2×marks would give all three the same 4+labels. Checked twice:
   *   1. the LIVE planner (qp-plan.planQuestion, pre-pagination, exact) —
   *      extras must equal the measured counts;
   *   2. the EXPORT plan — part (b) must keep ≥5 plain rows: the marks rule
   *      (2×marks, floor 1.5×marks) can never produce 5 for a 2-mark part,
   *      so this tripwire fires if the export planner reverts. (a)/(c) are
   *      pagination-elastic and only asserted in the live plan. */
  {
    const row = await DB.question.findUnique({ where: { id: "wph11-2021-jun-Q11" } });
    if (!row) fail("P15: wph11-2021-jun-Q11 not in DB");
    else {
      const q = JSON.parse((row as { payload: string }).payload) as Question;
      const want: Array<{ run: string; extra: number; labels: number }> = [
        { run: "q1-p0", extra: 4, labels: 0 },
        { run: "q1-p1", extra: 5, labels: 1 },
        { run: "q1-p2", extra: 4, labels: 1 },
      ];
      const liveBlocks = planQuestion(q, 1) as any[];
      for (const w of want) {
        const i = liveBlocks.findIndex((b, idx) => b.run === w.run
          && (idx === 0 || liveBlocks[idx - 1].run !== b.run));
        const ans = i >= 0 ? liveBlocks.slice(i).find((b) => !b.run && b.kind === "answer") : undefined;
        if (!ans) fail(`P15 live ${w.run}: no answer block after the part run`);
        else if (ans.extra !== w.extra || (ans.labels?.length ?? 0) !== w.labels) {
          fail(`P15 live ${w.run}: planned ${ans.extra}+${ans.labels?.length ?? 0} rows, ` +
            `source booklet measures ${w.extra}+${w.labels} (D15 measured answerRows ignored?)`);
        } else ok(`P15 live ${w.run}: ${ans.extra}+${ans.labels?.length ?? 0} rows — matches the source booklet`);
      }
      const { plan } = await buildPaperWithAudit([q], "qp", undefined, { exposePlan: true });
      if (!plan) fail("P15 export: no exposed plan (harness)");
      else {
        const blocks = plan.blocks as any[];
        const i = blocks.findIndex((b, idx) => b.run === "q1-p1"
          && (idx === 0 || blocks[idx - 1].run !== b.run));
        const ans = i >= 0 ? blocks.slice(i).find((b) => !b.run && b.kind === "answer") : undefined;
        if (!ans) fail("P15 export q1-p1: no answer block after the part run");
        else if ((ans.extra ?? 0) < 5) {
          fail(`P15 export q1-p1: ${ans.extra}+${ans.labels?.length ?? 0} rows — the 2-mark part must ` +
            `keep its measured 5 plain rows (marks×2 fallback would cap at 4)`);
        } else ok(`P15 export q1-p1: ${ans.extra}+${ans.labels?.length ?? 0} rows — measured size survives pagination`);
      }
    }
  }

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
