/**
 * verify_page_breaks.ts — the gate for the paper-flow policies the teacher
 * commissioned (2026-12):
 *   D9 "fresh page per written question" — the page where written question
 *      N ends must never also open written question N+1.
 *   P10/D11 "part keep-together" — a part (a, b, c … and subparts) must not
 *      START on a page unless the entirety of it fits on that page; a parent
 *      part's intro glues to its FIRST subpart (never dangling at a page
 *      bottom), and the LATER subparts are their own units that may open the
 *      next page — the real-paper behaviour the teacher evidenced with
 *      WPH11 June 2019 Q18: (a)+(b)(i) share page 20, (b)(ii)+(iii) page 21.
 *
 * Proofs, all on REAL DB questions:
 *   P1 STRUCTURAL (live canvas pipeline) — planQpSections (qp-plan.ts, the
 *      exact blocks PaperCanvas paginates) + paginateBlocks with estimated
 *      text heights. The between-question brk is an unconditional flush, so
 *      the D9 invariant holds for ANY heights; estimates only shape the
 *      within-question flow.
 *   P1-NEGATIVE CONTROL — the same plan with the between-question brks
 *      stripped (the pre-2026-12 behaviour) MUST violate the D9 invariant,
 *      proving the check can actually detect the defect it exists for.
 *   P1b PART UNITS (live pipeline, P10) — every part unit that fits on one
 *      page must have ALL its blocks on ONE page of the paginated plan.
 *   P1b-NEGATIVE CONTROL — the same plan with the part runs renamed (P10
 *      disabled, run atomicity preserved): the pre-P10 behaviour MUST
 *      violate the part invariant somewhere under test, proving the P10
 *      flushes are load-bearing.
 *   P2 ARTIFACT (export engine) — buildPaperWithAudit (pdf.ts, real formula
 *      heights, real fonts, cover + furniture) → PDF bytes → pdftotext
 *      -layout per page → no written question's stem may appear after a
 *      written question's "(Total for Question N" on the same page.
 *   P2b PART UNITS (export engine, exposePlan) — the engine's OWN paginated
 *      pages (captured before drawing) re-checked for the part invariant,
 *      plus a synthetic split of a real fitting unit that MUST fire the
 *      checker (arming proof on real engine blocks).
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
import { partUnitNeed, partUnitEnd, renamePartRuns, restorePartRuns, type UnitBlock } from "../src/lib/part-units";

const DB = new PrismaClient();
const TMP = "/tmp/quanta-pagebreak";
const fails: string[] = [];
const notes: string[] = [];
/** negative-control counters: the P10 and D9 arms must each fire at least
 * once across the sessions under test (a single session's old behaviour can
 * legitimately happen to be clean — the aggregate is the proof) */
let p1bNegFired = 0;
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

function mapPages(pages: ResolvedBlock[][]): PageMap[] {
  return pages.map((blocks) => {
    const m: PageMap = { ends: new Set(), opens: new Set() };
    for (const b of blocks) {
      if (b.kind === "qtotal") {
        const t = /Question (\d+) =/.exec(b.text);
        if (t) m.ends.add(parseInt(t[1], 10));
      } else if (b.kind === "qstem") {
        m.opens.add(num(b.num));
      }
    }
    return m;
  });
}

/** THE invariant: for consecutive written questions n, n+1 — no page holds
 * both n's closure and n+1's stem. MCQ pages are exempt (Section A flows,
 * like the real booklet); the written range is derived from the plan.
 * `negative` runs (the pre-2026-12 behaviour) EXPECT violations — they are
 * counted, never registered as gate failures. */
function checkInvariant(tag: string, pages: ResolvedBlock[][], mcqCount: number, writtenCount: number, negative = false): number {
  const maps = mapPages(pages);
  let violations = 0;
  maps.forEach((m, pi) => {
    if (m.ends.size === 0) return;
    for (const n of m.ends) {
      if (n <= mcqCount || n >= mcqCount + writtenCount) continue;   // MCQ or last written: no successor constraint
      if (m.opens.has(n + 1)) {
        violations++;
        if (!negative) fail(`${tag}: written Q${n} closes on page ${pi + 1} which ALSO opens Q${n + 1}`);
      }
    }
  });
  if (pages.some((p) => p.length === 0) && !negative) fail(`${tag}: paginator produced an EMPTY page`);
  return violations;
}

function pageSummary(pages: ResolvedBlock[][]): string {
  return mapPages(pages).map((m, i) => {
    const parts: string[] = [];
    if (m.opens.size) parts.push(`opens Q${[...m.opens].sort((a, b) => a - b).join(",")}`);
    if (m.ends.size) parts.push(`closes Q${[...m.ends].sort((a, b) => a - b).join(",")}`);
    return `p${i + 1}:${parts.length ? parts.join(" ") : "flow"}`;
  }).join("  ");
}

/* -------------------------------------------------- part-unit helpers (P10) */

/** THE part invariant: every part unit that fits on one page must have ALL
 * its blocks on ONE page — extent is partUnitEnd: the part's own run and
 * answers plus its FIRST subpart's unit (D11); later subparts are their own
 * units, so a parent straddling pages at subpart boundaries is lawful.
 * A split answer's fragments are new objects, so
 * the un-split original is simply absent from every page — seen as "not
 * found", which is a violation, exactly the defect class. Oversize units
 * (taller than a full page) are exempt: they cannot fit anywhere and flow
 * under F1–F5. `negative` runs (pre-P10 behaviour) only COUNT violations.
 * Works on the live plan's ResolvedBlocks and on the export engine's
 * exposed plan blocks alike (the fields are the same). */
function checkPartUnits(tag: string, blocks: UnitBlock[], pages: UnitBlock[][], usable: number, negative = false): number {
  let violations = 0;
  for (let i = 0; i < blocks.length; i++) {
    const need = partUnitNeed(blocks, i);
    if (need == null) continue;
    if (need > usable) continue;                                   // oversize unit: exempt
    const R = blocks[i].run!;
    const end = partUnitEnd(blocks, i);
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
      if (!negative) fail(`${tag}: part unit ${R} (need ${need.toFixed(1)}pt, fits a page) spans pages ${[...home].map((p) => (p < 0 ? "split" : p + 1)).join("/")}`);
    }
    i = end - 1;                                                   // inner blocks are not openers
  }
  return violations;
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

  // P1b — the P10 part invariant must hold on the same plan
  const pv = checkPartUnits(`${tag}-P10`, resolved as unknown as UnitBlock[], pages as unknown as UnitBlock[][], usable);
  let fittingUnits = 0;
  for (let i = 0; i < resolved.length; i++) {
    const need = partUnitNeed(resolved as unknown as UnitBlock[], i);
    if (need != null && need <= usable) fittingUnits++;
  }
  if (!pv) ok(`${tag}: ${fittingUnits} fitting part units all land whole on one page (P10)`);

  // P1b negative control — rename the part runs (P10 disabled, run
  // atomicity preserved); restore the ids after paginating so the checker
  // sees the real unit structure. Violations are the SUCCESS signal; a
  // single session's old behaviour can legitimately be clean, so the
  // aggregate (checked in main) is the proof.
  const offBlocks = resolved.map((b) => ({ ...b }) as ResolvedBlock);
  const rename = renamePartRuns(offBlocks as unknown as UnitBlock[]);
  const offPages = paginateBlocks(offBlocks, usable);
  restorePartRuns(offBlocks as unknown as UnitBlock[], rename);
  const offV = checkPartUnits(`${tag}-P10NEG`, offBlocks as unknown as UnitBlock[], offPages as unknown as UnitBlock[][], usable, true);
  if (offV > 0) {
    p1bNegFired += offV;
    ok(`${tag}: P10 negative control FIRED (${offV} shared-page part(s) without the keep-together flushes)`);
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
 * footer zone. Any residual ambiguity fails LOUD (seen-count check), never
 * silently. */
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

  /* P2b — the part invariant on the export engine's OWN paginated pages
   * (captured before drawing, so this is the real plan, not a re-implementation).
   * Then the synthetic arming control: the REAL block objects re-chunked so
   * that a genuinely fitting unit straddles a page boundary — the checker
   * MUST fire on it, proving it can detect a split in engine data. */
  if (plan) {
    const eBlocks = plan.blocks as unknown as UnitBlock[];
    const ePages = plan.pages as unknown as UnitBlock[][];
    const usable = LIMIT - TOP_FIRST;
    const pv = checkPartUnits(`${tag}-P2P10`, eBlocks, ePages, usable);
    let fitting = 0;
    for (let i = 0; i < eBlocks.length; i++) {
      const need = partUnitNeed(eBlocks, i);
      if (need != null && need <= usable) fitting++;
    }
    if (!pv) ok(`${tag}: export engine — ${fitting} fitting part units whole on one page of the REAL plan`);
    // synthetic split: flat-map the real pages, then cut a boundary right
    // after the opener of the first fitting unit with ≥2 blocks; the unit
    // must straddle the boundary and the checker must flag it
    const flat = ePages.flat();
    let cut = -1;
    for (let idx = 0; idx < flat.length; idx++) {
      const need = partUnitNeed(flat, idx);
      if (need == null || need > usable) continue;
      const k = partUnitEnd(flat, idx);
      if (k - idx >= 2) { cut = idx; break; }
    }
    if (cut >= 0) {
      const synthetic = [flat.slice(0, cut + 1), flat.slice(cut + 1)] as unknown as UnitBlock[][];
      const sv = checkPartUnits(`${tag}-P2ARM`, flat, synthetic, usable, true);
      if (sv > 0) ok(`${tag}: synthetic split of a real fitting unit FIRED the checker (${sv}) — armed on engine blocks`);
      else fail(`${tag}: synthetic split did NOT fire — the part checker cannot detect a split in engine data`);
    } else {
      fail(`${tag}: no multi-block fitting unit found for the synthetic arming split`);
    }
  } else {
    fail(`${tag}: exposePlan returned no plan — gate cannot check the export engine's parts`);
  }

  const layout = execFileSync("pdftotext", ["-layout", pdf, "-"], { stdio: ["ignore", "pipe", "pipe"] }).toString();
  const rawPages = layout.split(/\f/);
  // pdftotext terminates the LAST page with \f too — the trailing split
  // artifact must not be mistaken for a blank content page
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
    const footerZone = new Set(nonEmptyIdx.slice(-2).map(([, i]) => i));   // page furniture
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

  console.log("");
  if (p1bNegFired === 0) {
    // the aggregate across ALL sessions under test — one session's old flow
    // can legitimately happen to be clean, but every session being clean
    // would mean the P10 mechanism is not load-bearing anywhere
    fail("P10 negative control never fired across the sessions under test — the part-keep-together flushes change nothing, either the policy or the check is dead");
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
