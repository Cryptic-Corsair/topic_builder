/**
 * verify_page_breaks.ts — the gate for the "fresh page per written question"
 * paper-flow policy (teacher request, 2026-12): the page where written
 * question N ends must never also open written question N+1.
 *
 * Three proofs, all on REAL DB questions:
 *   P1 STRUCTURAL (live canvas pipeline) — planQpSections (qp-plan.ts, the
 *      exact blocks PaperCanvas paginates) + paginateBlocks with estimated
 *      text heights. The between-question brk is an unconditional flush, so
 *      the invariant holds for ANY heights; estimates only shape the
 *      within-question flow.
 *   P1-NEGATIVE CONTROL — the same plan with the between-question brks
 *      stripped (the pre-2026-12 behaviour) MUST violate the invariant,
 *      proving the check can actually detect the defect it exists for.
 *   P2 ARTIFACT (export engine) — buildPaperWithAudit (pdf.ts, real formula
 *      heights, real fonts, cover + furniture) → PDF bytes → pdftotext
 *      -layout per page → no written question's stem may appear after a
 *      written question's "(Total for Question N" on the same page.
 *
 * Exit 0 = policy holds everywhere and the negative control fired.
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

const DB = new PrismaClient();
const TMP = "/tmp/quanta-pagebreak";
const fails: string[] = [];
const notes: string[] = [];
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

  // P1 — the policy must hold
  const pages = paginateBlocks(resolve(blocks), usable);
  const v = checkInvariant(tag, pages, mcqCount, writtenCount);
  if (!v) ok(`${tag}: live-plan pagination clean — ${pages.length} pages, ${writtenCount} written Qs each on a fresh opener`);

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
  const { bytes, profile } = await buildPaperWithAudit(qs, "qp");
  const pdf = `${TMP}/${tag}.pdf`;
  writeFileSync(pdf, bytes);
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
  if (fails.length) {
    console.error(`PAGE-BREAK GATE FAILED — ${fails.length} problem(s)`);
    process.exit(1);
  }
  console.log(`PAGE-BREAK GATE PASSED — ${notes.length} checks green (incl. negative control)`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => DB.$disconnect());
