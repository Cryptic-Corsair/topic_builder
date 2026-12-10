/**
 * paginate.ts — port of pdf.ts's paginate() (the F1–F5 flow rules).
 *
 * Consumes blocks whose heights are fully resolved (static formulas or DOM
 * measurements) and returns pages of blocks. Rules, verbatim from the
 * engine: F1 marks line keeps two answer rows below; F2 an answer space
 * splits only after two rows, labels travel with the final rows; F3 a
 * figure never separates from its anchor; F4 a closure line never starts a
 * page; F5 content flows continuously — a unit moves only when its head
 * plus two answer rows cannot fit.
 */
import { ANS_PAD_TOP, ROW, ROW_TAIL, ROW_TAIL_LABEL, answerH } from "@/lib/paper-layout";
import { partUnitNeed, DEFAULT_PART_FLOW, stretchAnswerTails, type PartFlow } from "@/lib/part-units";
import type { Block } from "./paper-blocks";

export type ResolvedBlock = Block & { h: number };

function sum(blocks: ResolvedBlock[], from: number, to: number): number {
  let h = 0;
  for (let k = from; k < to; k++) h += blocks[k].h;
  return h;
}

export function paginateBlocks(blocks: ResolvedBlock[], usableH: number, partFlow: PartFlow = DEFAULT_PART_FLOW): ResolvedBlock[][] {
  const pages: ResolvedBlock[][] = [];
  let cur: ResolvedBlock[] = [];
  let y = usableH;
  const flush = () => { if (cur.length) pages.push(cur); cur = []; y = usableH; };

  /** height of the closure chain (qtotal / secTotal) immediately following i */
  const closureAhead = (i: number) => {
    let h = 0, j = i + 1;
    while (j < blocks.length && (blocks[j].kind === "qtotal" || blocks[j].kind === "secTotal")) { h += blocks[j].h; j++; }
    return h;
  };

  /** what must sit below a head on the same page: two answer rows, or the closure ahead */
  const needAfter = (j: number, i: number) => {
    const next = blocks[j];
    if (next && next.kind === "answer") {
      if (!next.splittable) return Math.min(next.h, ANS_PAD_TOP + 2 * ROW);
      const afterFig = j > i && blocks[j - 1].kind === "fig";
      return 2 * ROW + (afterFig ? 0 : ANS_PAD_TOP);
    }
    return closureAhead(j - 1);
  };

  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];

    if (b.kind === "brk") { flush(); i++; continue; }

    /* atomic run — section headers, part label groups, MCQ and merged questions */
    if (b.run) {
      let j = i;
      while (j < blocks.length && blocks[j].run === b.run) j++;
      const h = sum(blocks, i, j);
      /* P10/D11 — part keep-together (teacher request 2026-12, refined
       * 2026-12-09 against a real booklet — WPH11 June 2019 Q18: (a)+(b)(i)
       * share page 20, (b)(ii)+(iii) open page 21): a labelled part unit —
       * its own text and figures and "(N)" line, its answer space, and its
       * FIRST subpart's whole unit (a parent's intro never dangles at a page
       * bottom; later subparts are their own units and may open the next
       * page), plus the question's closure when it is the final part — may
       * begin on this page only if the WHOLE unit fits in the space left;
       * otherwise it opens on a fresh page. partUnitNeed is the exact
       * minimum page space the flow rules below require to place the unit
       * whole (max of their own internal checkpoints), so a fitting unit
       * provably cannot flush or split inside. Units taller than a full page
       * also open fresh and then flow block-by-block under F1–F5. Identical
       * insertion in pdf.ts paginate — the two engines must not drift. */
      const unitNeed = partUnitNeed(blocks, i);
      /* D13: the same unit priced at its shrunk answer floor — the unit may
       * stay on this page with trimmed rows whenever even the floor fits */
      const unitNeedMin = partUnitNeed(blocks, i, true) ?? unitNeed ?? 0;

      /* 2026-12-10: the D12 "first leaf rider" exception is gone — it let
       * the question's first leaf part start on the stem's page and split
       * its answer rows across the page break, which is exactly the defect
       * the teacher rejected in the exported topical paper (Q8 (a) split
       * p18/p19). Under "keep" every part unit — first leaf included — is
       * placed whole or opens the next page whole. */
      if (partFlow === "keep" && unitNeed != null && y < unitNeedMin) flush();
      const need = h + needAfter(j, i);
      if (y < need) {
        if (need <= usableH) {
          flush();
        } else {
          // a run that can never fit on a fresh page together with its
          // requirement flows block-by-block, like the real booklet
          for (; i < j; i++) {
            const blk = blocks[i];
            const nxt = blocks[i + 1];
            let blkNeed = blk.h;
            if (blk.kind === "marks" && nxt && nxt.kind === "answer") {
              blkNeed = blk.h + (nxt.splittable ? ANS_PAD_TOP + 2 * ROW : Math.min(nxt.h, ANS_PAD_TOP + 2 * ROW));
            } else if (blk.kind === "marks" && nxt && nxt.kind === "fig" && nxt.answerArea) {
              // F1 for sketch parts: the (N) line keeps its answer-space figure below
              blkNeed = blk.h + nxt.h;
            } else if (blk.kind === "fig" || blk.glueNext) {
              blkNeed = blk.h + (nxt && nxt.kind !== "answer" ? nxt.h : 0);
            }
            if (y < blkNeed && cur.length) flush();
            cur.push(blk);
            y -= blk.h;
          }
          continue;
        }
      }
      cur.push(...blocks.slice(i, j));
      y -= h;
      i = j;
      continue;
    }

    /* answer space — F2: split only after two rows, labels travel with the final rows */
    if (b.kind === "answer") {
      const reserve = closureAhead(i);
      const slots = b.labels.length + b.extra;
      const pad = b.padTop ?? ANS_PAD_TOP;
      if (!b.splittable) {
        if (y < b.h + reserve) flush();
        cur.push(b); y -= b.h; i++; continue;
      }
      if (y >= b.h + reserve) { cur.push(b); y -= b.h; i++; continue; }
      /* D13 shrink-to-fit: keep this part on ONE page — trim answer rows down
       * to minSlots (1.5 rows/mark) so the space fits what is left, instead of
       * splitting it across the page break (teacher review 2026-12-10: "parts
       * of questions are being spread over two pages"). The trimmed space is
       * still generous; below the floor the F2 flow below takes over. */
      const minSlots = b.minSlots ?? 2;
      let s = slots;
      while (s > minSlots && answerH(s, pad, b.labels.length) + reserve > y) s--;
      if (s >= minSlots && s < slots && answerH(s, pad, b.labels.length) + reserve <= y) {
        b.extra = s - b.labels.length;
        b.h = answerH(s, pad, b.labels.length);
        cur.push(b); y -= b.h; i++; continue;
      }
      if (Math.floor((y - pad) / ROW) < 2 && b.h + reserve <= usableH) {
        flush();
        cur.push(b); y -= b.h; i++; continue;
      }
      let k = Math.floor((y - pad) / ROW);
      if (k >= slots) k = Math.max(2, slots - 2);
      if (k < 2) k = 2;
      if (k < slots && slots - k < 2) k = Math.max(2, slots - 2);
      if (k >= slots) { flush(); cur.push(b); y -= b.h; i++; continue; }
      const first: ResolvedBlock = { ...b, labels: [], extra: k, h: pad + k * ROW, splittable: false, padTop: pad };
      const restSlots = slots - k;
      // closure tail rides the final fragment — bare rows 26.1 / label-final 23.9
      // (mirror of pdf.ts paginate; tails live in paper-layout ROW_TAIL(_LABEL))
      const restTail = b.labels.length > 0 ? ROW_TAIL_LABEL : ROW_TAIL;
      const rest: ResolvedBlock = { ...b, extra: restSlots - b.labels.length, h: restSlots * ROW + restTail, splittable: false, padTop: 0 };
      cur.push(first);
      y -= first.h;
      flush();
      cur.push(rest);
      y -= rest.h;
      i++;
      continue;
    }

    /* "(N)" mark line — F1: keeps at least two answer rows below it */
    if (b.kind === "marks") {
      const next = blocks[i + 1];
      const need = next && next.kind === "answer"
        ? b.h + (next.splittable ? ANS_PAD_TOP + 2 * ROW : Math.min(next.h, ANS_PAD_TOP + 2 * ROW))
        : b.h;
      if (y < need) flush();
      cur.push(b); y -= b.h; i++; continue;
    }

    /* F3: this block must stay on the page of the block after it */
    if (b.glueNext) {
      const next = blocks[i + 1];
      let need = b.h;
      if (next) {
        if (next.run) { let j = i + 1; while (j < blocks.length && blocks[j].run === next.run) j++; need += sum(blocks, i + 1, j); }
        else need += next.h;
      }
      if (y < need) flush();
      cur.push(b); y -= b.h; i++; continue;
    }

    /* F4 fallback: a closure line never starts a page */
    if ((b.kind === "qtotal" || b.kind === "secTotal") && y < b.h && cur.length) {
      const tail = cur.pop()!;
      if (cur.length) pages.push(cur);
      cur = [tail];
      y = usableH - tail.h;
    }
    if (y < b.h) flush();
    cur.push(b);
    y -= b.h;
    i++;
  }
  if (cur.length) pages.push(cur);
  /* D13 fill-to-bottom: the answer space ending each page absorbs the page's
   * leftover height (whole rows, capped by maxSlots) — the real booklet's
   * full-page look; identical call in pdf.ts paginate. */
  stretchAnswerTails(pages as unknown as any[][], usableH);
  return pages;
}
