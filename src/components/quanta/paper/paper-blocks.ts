/**
 * paper-blocks.ts — block descriptors for the live HTML paper.
 *
 * Mirrors pdf.ts's Block union (the flow model F1–F5): each kind carries
 * its content and its x/width; heights are either static (answer rows,
 * figures, marks lines — formula-driven, identical to pdf.ts) or measured
 * in the DOM by PaperCanvas's measuring pass (flowing text, MCQ options).
 * `run` and `glueNext` drive the paginator exactly as in pdf.ts.
 */
import type { Run } from "@/lib/paper-text";
import type { StemTable } from "@/lib/types";

export interface AnsLabel { label: string; unit: string; left?: boolean }

export type HBlock =
  | { kind: "secHead"; title: string; sub: string; h: number }
  | { kind: "instr"; words: Run[][]; h: number }
  | { kind: "intro"; words: Run[][]; h: number }
  | { kind: "qstem"; num: string; numBold: boolean; words: Run[][]; x: number; wrapX: number; w: number; h?: number }
  | { kind: "partFirst"; label: string; labelX: number; qwcMark?: boolean; words: Run[][]; x: number; w: number; h?: number; padTop?: number }
  | { kind: "para"; words: Run[][]; x: number; w: number; size: number; lh: number; font: "serif" | "serifItalic"; paraPad?: number; centered?: boolean; h?: number }
  | { kind: "cells"; table: StemTable; x: number; h: number }
  | { kind: "fig"; path: string; dw: number; dh: number; x: number; credit?: string; vec?: boolean; answerArea?: boolean; h: number }
  | { kind: "opts"; options: Array<{ letter: string; text: string }>; x: number; h?: number }
  | { kind: "optsFig"; path: string; dw: number; dh: number; x: number; h: number; optFracs?: number[] }
  | { kind: "marks"; n: number; h: number }
  | { kind: "answer"; labels: AnsLabel[]; extra: number; x: number; h: number; splittable: boolean; padTop?: number; minSlots?: number; maxSlots?: number; blank?: boolean }
  | { kind: "qtotal"; text: string; rule: boolean; h: number }
  | { kind: "secTotal"; text: string; h: number }
  | { kind: "brk"; h: number };

export type Block = HBlock & { run?: string; glueNext?: boolean };

/** kinds whose height comes from the DOM measuring pass (text flows) */
export const MEASURED_KINDS = new Set(["qstem", "partFirst", "para", "intro", "instr", "opts"]);

export function blockH(b: Block): number {
  return b.h ?? 0;
}
