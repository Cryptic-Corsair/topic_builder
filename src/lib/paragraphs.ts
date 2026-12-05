/**
 * paragraphs.ts — the paragraph reflow model, shared by BOTH renderers
 * (the live HTML paper's qp-plan and the exported PDF's pdf.ts).
 *
 * The bank stores question text as the source booklet's visual LINES — each
 * one a hard break taken from Edexcel's typeset column. Re-typesetting the
 * paper on our own (slightly different) column needs those lines JOINED back
 * into true paragraphs, then re-wrapped at our width: sentences break at
 * word boundaries and lines fill the column instead of ending in short
 * ragged fragments wherever the source column happened to end.
 *
 * Paragraph boundaries, in order of authority:
 *   1. paraBreaks — the pipeline's captured 24pt paragraph rhythm (source truth)
 *   2. extraBreaks — figure anchors: a figure between two source lines splits
 *      the flow there so it keeps its exact reading position (the text above
 *      and below it re-wrap independently, no run-on prose across a diagram)
 */

export interface Para {
  /** the joined, re-wrappable paragraph text */
  text: string;
  /** original line indices composing this paragraph (figure anchors + the
   *  paraBreaks rhythm refer to these) */
  idx: number[];
  /** true = a source paragraph break (24pt rhythm); false = a figure-induced
   *  split (the figure's own padding provides the separation) */
  gap: boolean;
}

export function joinParagraphs(
  lines: string[],
  paraBreaks?: number[] | null,
  extraBreaks: number[] = [],
): Para[] {
  if (!lines.length) return [];
  const gapAt = new Set<number>();
  for (const i of paraBreaks ?? []) {
    if (i > 0 && i < lines.length) gapAt.add(i);
  }
  const splitAt = new Set<number>();
  for (const i of extraBreaks) {
    if (i > 0 && i < lines.length) splitAt.add(i);
  }
  const paras: Para[] = [];
  let cur: number[] = [];
  const flush = () => {
    if (!cur.length) return;
    paras.push({ text: cur.map((j) => lines[j].trim()).join(" "), idx: cur, gap: gapAt.has(cur[0]) });
    cur = [];
  };
  for (let i = 0; i < lines.length; i++) {
    if (cur.length && (gapAt.has(i) || splitAt.has(i))) flush();
    cur.push(i);
  }
  flush();
  return paras;
}
