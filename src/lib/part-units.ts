/**
 * part-units.ts — the part-level keep-together policy for paper flow (P10/D11).
 *
 * Teacher commission (2026-12): "even parts of a question (like part a, b, c
 * etc) should not start in a page if the entirety of it can not fit." Refined
 * against a real booklet (2026-12-09, teacher-supplied evidence — WPH11 June
 * 2019 P60480A Question 18: page 20 closes with (a) AND (b)(i); page 21 opens
 * with (b)(ii)): parts of the same question DO share a page when there is
 * space for the next one whole — "part b(i) can start in same page as part a
 * but other shift to next page due to lack of space."
 *
 * The unit of the guarantee is therefore a (sub)part's OWN blocks — its run
 * (label, text, figures, "(N)" marks line), its answer space (or answer-space
 * figures), and the question's closure line when it is the final part — PLUS,
 * when the part HAS subparts, its FIRST subpart's unit: a parent's intro must
 * never dangle alone at a page bottom, so the intro is glued to its first
 * subpart (which recursively glues ITS first grandchild the same way). The
 * LATER subparts are their own units and may lawfully open the next page —
 * that is precisely the real-paper behaviour commissioned above. A unit may
 * begin on the current page only if the WHOLE unit fits in the space
 * remaining; otherwise it opens on a fresh page. A unit taller than a full
 * page begins on the fresh page and flows internally under F1–F5 (the only
 * possible behaviour — it fits nowhere), with every later subpart re-applying
 * the same test at its own opening. MCQs (Section A) keep the real booklet's
 * continuous flow (D9), and merged/unlabeled single-part questions keep
 * their whole-question atomicity — the policy governs labelled part units.
 *
 * The mechanism: partUnitNeed(blocks, i) returns the minimum page space the
 * paginators require to place the part unit opening at block i with NO
 * internal flush and NO internal split. It is the maximum of the paginators'
 * own placement checkpoints over the unit's extent — the opening run's
 * "run height + needAfter", every run-less answer's "height + closure
 * reserve", and, when the first subpart rides, the child opener's own
 * partUnitNeed — so the check is EXACTLY consistent with the flow rules:
 * when y >= need nothing inside the unit can flush or split, and when
 * y < need the opener flushes the unit to a fresh page. One helper serves
 * both engines (paginate.ts for the live canvas, pdf.ts for the export) so
 * they cannot drift. partUnitEnd walks the same extent so the gate checks
 * the same units the paginators guard.
 *
 * A part unit's blocks: the contiguous run of one (sub)part (`qN-pK`,
 * `qN-pK-sJ`, … — any run id containing "-p"), the run-less answer blocks
 * that follow it before the first child (answers belong to the deepest part
 * whose run precedes them), and — when a child run follows directly — the
 * FIRST child's whole extent (recursively). Everything else (later siblings,
 * qtotal, secTotal, secHead, brk, the next question's stem, MCQ/merged runs)
 * lies OUTSIDE the unit.
 */
import { ANS_PAD_TOP, ROW, answerH } from "./paper-layout";

/** the fields both paginators' flow rules read — pdf.ts Block and the live
 *  paper-blocks Block both satisfy this structurally */
export interface UnitBlock {
  kind: string;
  run?: string;
  h: number;
  splittable?: boolean;
}


/* ── Part-flow policy history ────────────────────────────────────────────
 * D10/D11 (2026-12-08/09): whole-part keep-together, refined to subpart
 * granularity — the unit is a (sub)part's own run + answer space + closure,
 * with a parent's intro glued to its first subpart.
 * D12 (2026-12-09): an audit of the source booklets (audit_question_pages.py)
 * switched the default to "continuous" (runs place atomically, answer rows
 * split under F2, the first leaf part rides the stem's page).
 * 2026-12-10: the teacher reviewed an exported topical paper (28 pages,
 * WPH11/01) and rejected the continuous result — eight places where parts
 * were spread over two pages: answer-row spill left near-blank pages (a
 * lone "Acceleration =" row + total on an otherwise empty page) and parent
 * intro lines were stranded from their figure/table at a page bottom.
 * Commission: "parts of questions are being spread over two pages … fix
 * this for good." The default is therefore back to the D11 keep-together
 * ("keep"); "continuous" remains available as a switch but is no longer
 * the default. */
export type PartFlow = "keep" | "continuous";
export const DEFAULT_PART_FLOW: PartFlow = "keep";

/** run id of a labelled (sub)part unit — `qN`, `qN-pK`, `qN-pK-sJ`: only ids
 *  with a "-p" segment are parts; MCQ/merged questions and section headers
 *  (`qN`, `secA`, `secB`) are governed by their own flow rules */
export const isPartRun = (run?: string): boolean => !!run && run.includes("-p");

/** height of the qtotal/secTotal closure chain immediately after index i */
export function closureAhead(blocks: UnitBlock[], i: number): number {
  let h = 0;
  let j = i + 1;
  while (j < blocks.length && (blocks[j].kind === "qtotal" || blocks[j].kind === "secTotal")) {
    h += blocks[j].h;
    j++;
  }
  return h;
}

/** the needAfter both paginators attach to a run opening at i and ending at
 *  j (exclusive): two answer rows below the head, or the closure ahead —
 *  verbatim replication, including the after-figure clearance variant */
function needAfter(blocks: UnitBlock[], j: number, i: number): number {
  const next = blocks[j];
  if (next && next.kind === "answer") {
    if (!next.splittable) return Math.min(next.h, ANS_PAD_TOP + 2 * ROW);
    const afterFig = j > i && blocks[j - 1].kind === "fig";
    return 2 * ROW + (afterFig ? 0 : ANS_PAD_TOP);
  }
  return closureAhead(blocks, j - 1);
}

/**
 * The end index (exclusive) of the part unit opening at block i — the extent
 * both the gate and the probe walk, identical to the blocks partUnitNeed
 * accounts for: the part's own contiguous run, the run-less answers that
 * follow it before any child, and — when a first child run follows directly
 * — the first child's whole extent (recursively; the child carries its own
 * first grandchild the same way). Later subpart siblings are OUTSIDE the
 * parent's unit: they are their own units and may open the next page.
 * Only valid on a part-unit opener (the same guard partUnitNeed applies).
 */
export function partUnitEnd(blocks: UnitBlock[], i: number): number {
  const R = blocks[i].run!;
  let j = i;
  while (j < blocks.length && blocks[j].run === R) j++;
  let k = j;
  while (k < blocks.length) {
    const b = blocks[k];
    if (b.run || b.kind !== "answer") break;
    k++;
  }
  if (k < blocks.length) {
    const child = blocks[k];
    if (child.run && child.run.startsWith(R + "-")) {
      return partUnitEnd(blocks, k);
    }
  }
  return k;
}

/**
 * The keep-together need of the part unit opening at block i, or null when
 * block i does not open a labelled part unit (not a part run, or not the
 * first block of its run — runs are contiguous, so the opener check is
 * "previous block's run differs").
 *
 * The returned need is the maximum, over every internal placement checkpoint
 * the paginators would evaluate inside the unit's extent, of the page space
 * consumed up to that checkpoint plus the checkpoint's own requirement:
 *   - the opening run's own placement: run height + needAfter;
 *   - every run-less answer block: consumed-before + answer height +
 *     closure reserve (the question's closure rides the final part's last
 *     answer, exactly as the answer branch reserves it);
 *   - when the part has subparts, the FIRST child's opener: consumed-before
 *     + the child's own partUnitNeed (the intro glues to its first subpart —
 *     the child's need already carries its own first grandchild).
 * With y >= need every checkpoint is satisfied, so the unit places whole;
 * with y < need the opener flushes the unit to a fresh page.
 *
 * `minAnswer` (D13) computes the same need with every answer block shrunk to
 * its minSlots floor — the least page space the unit needs to stay WHOLE by
 * trimming answer rows. The paginators flush a unit only when even this
 * minimum does not fit; between the two needs the run places and the answer
 * branch shrinks the rows to fit, keeping the part on one page.
 */
export function partUnitNeed(blocks: UnitBlock[], i: number, minAnswer = false): number | null {
  const R = blocks[i].run;
  if (!isPartRun(R)) return null;
  if (i > 0 && blocks[i - 1].run === R) return null;

  let need = 0; // max checkpoint so far
  let consumed = 0; // unit blocks already accounted for
  let k = i;

  // the part's own run — contiguous blocks (leading figures, label line,
  // paragraphs, trailing figures, "(N)" marks line)
  let j = k;
  while (j < blocks.length && blocks[j].run === R) j++;
  let runH = 0;
  for (let t = k; t < j; t++) runH += blocks[t].h;
  const cpRun = consumed + runH + needAfter(blocks, j, k);
  if (cpRun > need) need = cpRun;
  consumed += runH;
  k = j;

  // the part's own run-less answers — a parent with subparts emits none (the
  // plan only emits answers for subpart-less parts), but answers before the
  // first child, when present, belong to the part whose run precedes them
  while (k < blocks.length) {
    const a = blocks[k];
    if (a.run || a.kind !== "answer") break;
    let ansH = a.h;
    if (minAnswer) {
      // D13: the shrunk floor — the rows the answer branch may trim down to
      const ab = a as UnitBlock & { labels?: unknown[]; extra?: number; minSlots?: number; padTop?: number };
      const slots = (ab.labels?.length ?? 0) + (ab.extra ?? 0);
      const floor = ab.minSlots ?? slots;
      if (floor < slots) {
        ansH = answerH(floor, ab.padTop ?? ANS_PAD_TOP, ab.labels?.length ?? 0);
      }
    }
    const cpAns = consumed + ansH + closureAhead(blocks, k);
    if (cpAns > need) need = cpAns;
    consumed += ansH;
    k++;
  }

  // D11 — the first subpart rides the parent: the intro must never dangle
  // alone at a page bottom, so the unit extends into the FIRST child's own
  // unit. The child's later siblings are their own units and may lawfully
  // open the next page when the space remaining runs out (real-paper Q18:
  // (a)+(b)(i) close page 20; (b)(ii) opens page 21).
  if (k < blocks.length) {
    const child = blocks[k];
    if (child.run && child.run.startsWith(R + "-")) {
      const childNeed = partUnitNeed(blocks, k, minAnswer);
      if (childNeed != null) {
        const cpChild = consumed + childNeed;
        if (cpChild > need) need = cpChild;
      }
    }
  }
  return need;
}

/**
 * D13 — fill-to-bottom (2026-12-10): the answer space that ends a page
 * absorbs the page's leftover height, in whole rows and never beyond the
 * block's maxSlots cap. This is the real booklet's own look — P70968A p18
 * gives the 4-mark drawing part the whole remaining page (~300pt) with its
 * "Tension =" line at the foot; p19 closes with 10 rows + the question
 * total at the foot. Our fixed 2×marks spaces left 45% of Unit-1 pages
 * under 70% full (scripts/probe_fill.ts) and near-blank spill pages; the
 * stretch turns that waste into writing space without moving a single block
 * (pagination is already final — only the trailing answer grows).
 *
 * Mutates blocks IN PLACE: the gate's atomicity walk matches blocks by
 * identity, so replacing objects would break it. Both paginators call this
 * once on their finished page lists; the live canvas rebuilds its resolved
 * blocks from the plan on every pass, so mutations never leak across builds.
 */
export function stretchAnswerTails(pages: any[][], usableH: number): void {
  for (const page of pages) {
    let used = 0;
    for (const b of page) used += b.h;
    const leftover = usableH - used;
    if (leftover < ROW) continue;
    // the trailing CONTENT block, skipping the closure chain (qtotal/secTotal)
    let ai = -1;
    for (let k = page.length - 1; k >= 0; k--) {
      const kind = page[k].kind;
      if (kind === "qtotal" || kind === "secTotal") continue;
      if (kind === "answer") ai = k;
      break;                      // any other block ends the page: not stretchable
    }
    if (ai < 0) continue;
    const b = page[ai];
    const slots = (b.labels?.length ?? 0) + (b.extra ?? 0);
    const maxSlots = b.maxSlots ?? slots;         // unbounded blocks never stretch
    const addRows = Math.min(Math.floor(leftover / ROW), maxSlots - slots);
    if (addRows <= 0) continue;
    if (b.blank) {
      // D18: blank booklet paper (D14 drawing space or a measured-ZERO
      // source space — figure/sketch/diagram work) grows CLEAN: the real
      // booklet fills the page foot with drawing room, never with dotted
      // rows, so only the height grows and extra stays the true dot count.
      b.h += addRows * ROW;                        // exact: rows are ROW pitch
    } else {
      b.extra = (b.extra ?? 0) + addRows;
      b.h += addRows * ROW;                        // exact: rows are ROW pitch
    }
  }
}

/**
 * The gate's negative control: rename every part run injectively so no run id
 * carries "-p" any more. Run ATOMICITY is preserved (each renamed run still
 * groups its blocks exactly as before — the map is injective per distinct
 * run), but partUnitNeed no longer recognises any part unit, which disables
 * the P10 flushes — the pre-P10 behaviour. A pagination of the renamed plan
 * must therefore reproduce shared-page parts, proving the gate's check is
 * armed. Non-part runs (MCQ questions, section headers) keep their ids.
 * Returns the old→new map so callers can restore the original ids after
 * paginating (the blocks are renamed in place).
 */
export function renamePartRuns(blocks: UnitBlock[]): Map<string, string> {
  const seen = new Map<string, string>();
  for (const b of blocks) {
    if (!b.run || !b.run.includes("-p")) continue;
    let fresh = seen.get(b.run);
    if (!fresh) {
      fresh = `unit${seen.size}`;
      seen.set(b.run, fresh);
    }
    b.run = fresh;
  }
  return seen;
}

/** restore the original run ids renamed by renamePartRuns (in place) */
export function restorePartRuns(blocks: UnitBlock[], rename: Map<string, string>): void {
  const back = new Map([...rename].map(([old, fresh]) => [fresh, old]));
  for (const b of blocks) {
    if (!b.run) continue;
    const old = back.get(b.run);
    if (old) b.run = old;
  }
}
