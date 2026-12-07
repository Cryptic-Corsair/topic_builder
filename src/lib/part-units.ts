/**
 * part-units.ts — the part-level keep-together policy for paper flow (P10).
 *
 * Teacher commission (2026-12): "even parts of a question (like part a, b, c
 * etc) should not start in a page if the entirety of it can not fit." A part
 * may begin on the current page only if the WHOLE part — label, text,
 * figures, the "(N)" marks line and its answer space (or answer-space
 * figures), plus the question's closure line when it is the final part —
 * fits in the space remaining on that page; otherwise it begins on a fresh
 * page. A part taller than a full page begins on the fresh page and flows
 * internally under the existing F1–F5 rules, with every subpart re-applying
 * the same test at its own opening. MCQs (Section A) keep the real booklet's
 * continuous flow (D9), and merged/unlabeled single-part questions keep
 * their whole-question atomicity — the policy governs labelled part units.
 *
 * The mechanism: partUnitNeed(blocks, i) returns the minimum page space the
 * paginators require to place the part unit opening at block i with NO
 * internal flush and NO internal split. It is the maximum of the paginators'
 * own placement checkpoints over the unit's subtree — every inner run
 * opener's "run height + needAfter" and every inner answer's "height +
 * closure reserve" — so the check is EXACTLY consistent with the flow rules:
 * when y >= need nothing inside the unit can flush or split, and when
 * y < need the opener flushes the unit to a fresh page. One helper serves
 * both engines (paginate.ts for the live canvas, pdf.ts for the export) so
 * they cannot drift.
 *
 * A part unit is the contiguous block range of one (sub)part: the blocks of
 * its run (leading figures, label line, paragraphs, trailing figures, marks
 * line), the run-less answer block(s) that follow it, and all descendant
 * subpart units (runs are `qN-pK`, `qN-pK-sJ`, … so a run id containing
 * "-p" marks a part unit and run-prefix descent marks the subtree).
 */
import { ANS_PAD_TOP, ROW } from "./paper-layout";

/** the fields both paginators' flow rules read — pdf.ts Block and the live
 *  paper-blocks Block both satisfy this structurally */
export interface UnitBlock {
  kind: string;
  run?: string;
  h: number;
  splittable?: boolean;
}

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
 * The keep-together need of the part unit opening at block i, or null when
 * block i does not open a labelled part unit (not a part run, or not the
 * first block of its run — runs are contiguous, so the opener check is
 * "previous block's run differs").
 *
 * The returned need is the maximum, over every internal placement checkpoint
 * the paginators would evaluate, of the page space consumed up to that
 * checkpoint plus the checkpoint's own requirement:
 *   - every inner run opener (the part's own run and every descendant
 *     subpart run): consumed-before + run height + needAfter;
 *   - every inner run-less answer block: consumed-before + answer height +
 *     closure reserve (the question's closure rides the final part's last
 *     answer, exactly as the answer branch reserves it).
 * With y >= need every checkpoint is satisfied, so the unit places whole.
 */
export function partUnitNeed(blocks: UnitBlock[], i: number): number | null {
  const R = blocks[i].run;
  if (!isPartRun(R)) return null;
  if (i > 0 && blocks[i - 1].run === R) return null;

  /** a block belongs to the unit when its run is the unit's own or a
   *  descendant (run-prefix descent); run-less answer blocks belong to the
   *  deepest part whose run precedes them; everything else (qtotal,
   *  secTotal, secHead, brk, the next question's stem, MCQ/merged runs)
   *  closes the unit */
  const inside = (b: UnitBlock): boolean => {
    if (b.run) return b.run === R || b.run.startsWith(R + "-");
    return b.kind === "answer";
  };

  let consumed = 0; // unit blocks already accounted for
  let need = 0; // max checkpoint so far
  let k = i;
  while (k < blocks.length) {
    const b = blocks[k];
    if (!inside(b)) break;
    if (b.run) {
      // runs are contiguous and consumed whole — the only way a mid-run
      // block is reached is as its opener
      let j = k;
      while (j < blocks.length && blocks[j].run === b.run) j++;
      let runH = 0;
      for (let t = k; t < j; t++) runH += blocks[t].h;
      const checkpoint = consumed + runH + needAfter(blocks, j, k);
      if (checkpoint > need) need = checkpoint;
      consumed += runH;
      k = j;
      continue;
    }
    // run-less answer block inside the unit — its whole-placement checkpoint
    // (the answer branch places it whole when y >= h + closure reserve)
    const checkpoint = consumed + b.h + closureAhead(blocks, k);
    if (checkpoint > need) need = checkpoint;
    consumed += b.h;
    k++;
  }
  return need;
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
