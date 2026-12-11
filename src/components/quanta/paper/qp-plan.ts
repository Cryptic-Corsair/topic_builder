/**
 * qp-plan.ts — port of pdf.ts's planQuestion/planPart for the live HTML paper.
 *
 * Produces the same Block sequence as the export engine (C3 stem scrub, C4
 * stem/part merge, F3 figure anchoring, partFirst paragraph rhythm, MCQ
 * shared-stem rebuild, tail answer-label stripping). Text heights are left
 * for the DOM measuring pass; static heights (figures, answer rows, marks,
 * totals) use the engine's exact formulas.
 */
import type { Part, Question, SubPart, Figure, Option } from "@/lib/types";
import {
  DOT_X0, DOT_X1, RIGHT, TEXT_RIGHT, STEM_TEXT_X, CONTEXT_RIGHT, NUM_X, marksWord,
  BODY, PARA_GAP, ROW, ANS_PAD_TOP, FIG_PAD_TOP, FIG_PAD_BOTTOM, CREDIT_RISE,
  answerH, answerSpaceSpec,
} from "@/lib/paper-layout";
import { sanitize, scrubStem, tokenizeBold, tokenizeWithBoxes, isLabelLine, isDrawingSpace, type Run } from "@/lib/paper-text";
import { joinParagraphs } from "@/lib/paragraphs";
import type { AnsLabel, Block } from "./paper-blocks";
import type { StemTable } from "@/lib/types";

/* the vector-grid figure (scaled-drawing lattice) redrawn as hairlines */
interface GridSpec { x0: number; w: number; h: number; pitch: number; border: number; major: number; majorEvery: number; minor: number }
const VECTOR_GRIDS: Record<string, GridSpec> = {
  "/figures/2024-oct/Q11_f11.png": { x0: 155.9, w: 283.5, h: 396.9, pitch: 5.67, border: 1.5, major: 1.0, majorEvery: 5, minor: 0.5 },
};

function figureSize(f: { path: string; rect?: number[] | null }, maxW: number, maxH: number): { dw: number; dh: number; x: number; vec?: GridSpec } {
  const vec = VECTOR_GRIDS[f.path];
  if (vec) {
    const scale = Math.min(1, 420 / vec.h, (DOT_X1 - DOT_X0) / vec.w);
    const w = vec.w * scale, h = vec.h * scale;
    let x = vec.x0;
    x = Math.min(Math.max(x, DOT_X0), DOT_X1 - w);
    return { dw: w, dh: h, x, vec: { ...vec, w, h, pitch: vec.pitch * scale } };
  }
  const rect = f.rect;
  const n = rect && rect.length === 4 && rect[2] > rect[0] && rect[3] > rect[1]
    ? { w: rect[2] - rect[0], h: rect[3] - rect[1] }
    : null;
  if (!n) return { dw: Math.min(maxW, 300), dh: 0, x: DOT_X0 }; // rect-less: DOM-measured fallback
  const scale = Math.min(maxW / n.w, maxH / n.h, 1);
  const dw = n.w * scale, dh = n.h * scale;
  let x = DOT_X0;
  if (rect && rect.length === 4) x = rect[0];
  x = Math.min(Math.max(x, DOT_X0), DOT_X1 - dw);
  return { dw, dh, x };
}

function figBlock(f: Figure, maxW: number, maxH: number): Block | null {
  const { dw, dh, x, vec } = figureSize(f, maxW, maxH);
  if (vec) return { kind: "fig", path: f.path, dw, dh, x, vec: true, answerArea: (f as Figure).answerArea, h: FIG_PAD_TOP + dh + FIG_PAD_BOTTOM };
  const credit = (f as Figure).credit;
  const creditH = credit ? CREDIT_RISE - 2 + 6 : 0;
  return { kind: "fig", path: f.path, dw, dh, x, credit, answerArea: (f as Figure).answerArea, h: FIG_PAD_TOP + dh + creditH + FIG_PAD_BOTTOM };
}

/** A stored line that is exactly '(n)' is marks metadata that slipped past
 *  the pipeline's marks-cell rule — drop it defensively (mirrors pdf.ts). */
const MARKS_LINE_RE = /^\*?\(\d+\)$/;
const dropMarksLines = (lines: string[]): string[] =>
  lines.filter((l) => !MARKS_LINE_RE.test(l.trim()));

function paraBlock(text: string, x: number, w: number, opts: Partial<{ paraPad: number; centered?: boolean }> = {}): Block {
  return {
    kind: "para", words: tokenizeBold(text, false), x, w,
    size: BODY, lh: 14, font: "serif", paraPad: opts.paraPad ?? 0,
    centered: opts.centered ?? false,
  };
}

/** D12: a borderless property table absorbed out of the text flow — one
 *  positioned cell row per source line, static height rows*pitch. */
function tableBlock(t: StemTable): Block {
  return { kind: "cells", table: t, x: 60.9, h: t.rows.length * (t.rowPitch || 18) };
}

/** D12: display equations print CENTRED on their own paragraph — spanning
 *  the answer band (DOT_X0..DOT_X1) so the centre lands on the page axis
 *  exactly like the real booklet's centred rows. */
function eqBlock(text: string, opts: Partial<{ paraPad: number }> = {}): Block {
  return {
    kind: "para", words: tokenizeBold(text, false),
    x: DOT_X0, w: DOT_X1 - DOT_X0,
    size: BODY, lh: 14, font: "serif", paraPad: opts.paraPad ?? 0, centered: true,
  };
}

function planPart(part: Part | SubPart, level: number, unitId: string): Block[] {
  const blocks: Block[] = [];
  const labelX = level === 0 ? 60.2 : level === 1 ? 77.5 : 95;
  const textX = level === 0 ? 79.4 : level === 1 ? 97.8 : 116.2;
  const maxFigH = level === 0 ? 430 : 380;
  const figW = DOT_X1 - DOT_X0;
  // QWC asterisk: the real booklet glues it to the LABEL of the flagged part
  // (measured, WPH12 2021-oct p20: "*(a)" one run at 83.23 with "(a)" landing
  // exactly on the 89.29 tab — the asterisk hangs in the gutter, the tab
  // never moves). The label string stays clean; qp-render hangs the mark.
  const qwcHere = (part as { qwc?: boolean }).qwc === true;
  const label = "label" in part && part.label ? `(${part.label})` : null;
  const figs = part.figures ?? [];

  const raw = dropMarksLines((part.lines ?? []).map((l) => scrubStem(sanitize(l))));
  const tailLabels: AnsLabel[] = [];
  let end = raw.length;
  while (end > 1 && tailLabels.length < 4) {
    const cand = isLabelLine(raw[end - 1]);
    if (!cand) break;
    tailLabels.unshift(cand);
    end--;
  }
  const body = raw.slice(0, end);

  const leading = figs.filter((f) => f.position === "before" && (f.afterLine == null || f.afterLine === 0));
  const anchored = (i: number) => figs.filter((f) => f.afterLine === i && !leading.includes(f));
  const trailing = figs.filter((f) => {
    if (leading.includes(f)) return false;
    if (f.afterLine == null) return f.position !== "before";
    return f.afterLine >= end;
  });

  /* paragraph reflow: join the source's visual lines back into true
   * paragraphs (paraBreaks rhythm + figure-anchor splits + D12 keepLines
   * own-lines) so our own column re-wraps them — sentences break at word
   * boundaries, never in short ragged fragments left over from the source
   * column's width. centeredLines mark display equations (own centred
   * paragraph); tables are borderless cell rows absorbed out of the flow. */
  const figBreaks = figs
    .filter((f) => f.afterLine != null && f.afterLine > 0 && f.afterLine < body.length && !leading.includes(f))
    .map((f) => f.afterLine as number);
  const paras = joinParagraphs(body, (part as Part).paraBreaks, figBreaks,
    (part as Part).keepLines ?? [], (part as Part).centeredLines ?? []);
  const tables: StemTable[] = (part as Part).tables ?? [];
  const leadingTables = tables.filter((t) => t.afterLine === 0);
  const trailingTables = tables.filter((t) => t.afterLine >= body.length);
  const anchoredTables = (i: number) => tables.filter((t) => t.afterLine === i);

  // answer-area figures ("Sketch on the axes below", "Complete the free-body
  // diagram") ARE the part's answer space: the real booklet prints them after
  // the (N) marks line and omits the dotted rows for that part (pdf.ts twin)
  const marks = part.marks ?? 0;
  const hasSubs = "subparts" in part ? (part as Part).subparts.length > 0 : false;
  const aaFigs = trailing.filter((f) => f.answerArea);
  const aaHere = aaFigs.length > 0 && marks > 0 && !hasSubs && !!label;
  const flowTrailing = aaHere ? trailing.filter((f) => !f.answerArea) : trailing;

  if (label) {
    for (const f of leading) {
      const b = figBlock(f, figW, maxFigH);
      if (b) blocks.push({ ...b, run: unitId });
    }
    for (const t of leadingTables) blocks.push({ ...tableBlock(t), run: unitId });
    const firstW = Math.max(40, TEXT_RIGHT - textX);
    blocks.push({
      kind: "partFirst", label, labelX, qwcMark: qwcHere, words: tokenizeBold(paras[0]?.text ?? "", false), x: textX, w: firstW,
      run: unitId,
    });
    for (let p = 1; p < paras.length; p++) {
      const para = paras[p];
      for (const f of anchored(para.idx[0])) { const b = figBlock(f, figW, maxFigH); if (b) blocks.push({ ...b, run: unitId }); }
      for (const t of anchoredTables(para.idx[0])) blocks.push({ ...tableBlock(t), run: unitId });
      if (para.centered) {
        blocks.push({ ...eqBlock(para.text, { paraPad: para.gap ? PARA_GAP : 0 }), run: unitId });
      } else {
        blocks.push({ ...paraBlock(para.text, textX, TEXT_RIGHT - textX, { paraPad: para.gap ? PARA_GAP : 0 }), run: unitId });
      }
    }
  } else {
    for (let p = 0; p < paras.length; p++) {
      const para = paras[p];
      for (const f of anchored(para.idx[0])) { const b = figBlock(f, figW, maxFigH); if (b) blocks.push({ ...b, run: unitId }); }
      for (const t of anchoredTables(para.idx[0])) blocks.push({ ...tableBlock(t), run: unitId });
      if (para.centered) {
        blocks.push({ ...eqBlock(para.text, { paraPad: p > 0 && para.gap ? PARA_GAP : 0 }), run: unitId });
      } else {
        blocks.push({ ...paraBlock(para.text, labelX, TEXT_RIGHT - labelX, { paraPad: p > 0 && para.gap ? PARA_GAP : 0 }), run: unitId });
      }
    }
  }
  for (const f of flowTrailing) {
    const b = figBlock(f, figW, maxFigH);
    if (b) blocks.push({ ...b, run: unitId });
  }
  for (const t of trailingTables) blocks.push({ ...tableBlock(t), run: unitId });

  if (marks > 0 && !hasSubs) {
    if (label) blocks.push({ kind: "marks", n: marks, h: 14, run: unitId });
    if (aaHere) {
      // (N) then the answer-space figure(s); no dotted rows (real booklet)
      for (const f of aaFigs) {
        const b = figBlock(f, figW, maxFigH);
        if (b) blocks.push({ ...b, run: unitId });
      }
      if (tailLabels.length) {
        blocks.push({
          kind: "answer", labels: tailLabels, extra: 0, x: labelX,
          h: answerH(tailLabels.length, ANS_PAD_TOP, tailLabels.length), splittable: false,
        });
      }
    } else {
      // D15: the measured source answer space rules when the payload carries
      // one (paper-layout.answerSpaceSpec — single sizing rule for BOTH
      // planners); the marks rule is only the fallback for extractions that
      // have not been re-measured yet (WPH01/WPH12)
      const spec = answerSpaceSpec(marks, (part as Part).answerRows,
        tailLabels.length, isDrawingSpace(body));
      blocks.push({
        kind: "answer", labels: tailLabels,
        extra: spec.rows - tailLabels.length, x: labelX,
        h: answerH(spec.rows, ANS_PAD_TOP, tailLabels.length), splittable: true,
        // D13 elastic bounds re-derived from the measured space: the paginator
        // may trim ≤2 rows to keep this part on one page, or extend it to
        // fill the page foot exactly like the real booklets
        minSlots: spec.minSlots,
        maxSlots: spec.maxSlots,
        // D14/D18: drawing parts AND measured-zero spaces print BLANK
        // (spec-resolved; pdf.ts planPart twin)
        blank: spec.blank,
      });
    }
  } else if (tailLabels.length) {
    blocks.push({
      kind: "answer", labels: tailLabels, extra: 0, x: labelX,
      h: answerH(tailLabels.length, ANS_PAD_TOP, tailLabels.length), splittable: false,
    });
  }

  if ("subparts" in part) {
    (part as Part).subparts.forEach((sp, si) => {
      blocks.push(...planPart(sp, level + 1, `${unitId}-${si}`));
    });
  }
  return blocks;
}

export function planQuestion(q: Question, num: number, optFracs?: Map<string, number[]>): Block[] {
  const blocks: Block[] = [];
  let qwc = (q as any).qwc || q.parts.some((p) => (p as Part).qwc)
    || q.parts.some((p: any) => (p.subparts || []).some((sp: any) => sp.qwc));
  const textX = STEM_TEXT_X;
  const stemX = textX, stemW = TEXT_RIGHT - textX, stemWrap = 60.9;
  const qId = `q${num}`;
  const figW = DOT_X1 - DOT_X0;

  let stemLines = dropMarksLines((q.stem?.lines ?? []).map((l) => scrubStem(sanitize(l))));
  let stemFigs: Figure[] = q.stem?.figures ?? [];
  let paraBreaks: number[] = q.stem?.paraBreaks ?? [];
  let keepLines: number[] = q.stem?.keepLines ?? [];
  let centeredLines: number[] = q.stem?.centeredLines ?? [];
  let stemTables: StemTable[] = q.stem?.tables ?? [];

  // C4: empty stem + single unlabeled part → the part text becomes the stem
  const first = q.parts[0];
  const merge = stemLines.length === 0 && q.parts.length === 1 && first && !("label" in first && first.label);
  let mergedTail: AnsLabel[] = [];
  let mergedMarks = 0;
  if (merge) {
    const raw = dropMarksLines((first.lines ?? []).map((l) => scrubStem(sanitize(l))));
    let end = raw.length;
    while (end > 1 && mergedTail.length < 4) {
      const cand = isLabelLine(raw[end - 1]);
      if (!cand) break;
      mergedTail.unshift(cand);
      end--;
    }
    stemLines = raw.slice(0, end);
    mergedMarks = first.marks ?? 0;
    stemFigs = [...stemFigs, ...((first as Part).figures ?? [])];
    paraBreaks = (first as Part).paraBreaks ?? [];
    keepLines = (first as Part).keepLines ?? [];
    centeredLines = (first as Part).centeredLines ?? [];
    stemTables = (first as Part).tables ?? [];
  }

  /* QWC asterisk: the cutter left the gutter marker ("*15") riding the first
   * text line — the real booklet glues the asterisk to the flagged part's
   * LABEL ("*(a)", hanging left of the tab; number line clean — measured
   * WPH12 2021-oct p20), so strip it and flag the question (mirror of
   * pdf.ts planQuestion; qp-plan hangs the mark via planPart's qwcMark). */
  const QWC_MARKER = /^\*(\d{1,2})\s+(.*)$/;
  if (stemLines.length && QWC_MARKER.test(stemLines[0])) {
    stemLines = [stemLines[0].replace(QWC_MARKER, "$2"), ...stemLines.slice(1)];
    qwc = true;
  } else if (!stemLines.length && q.parts[0]?.lines?.[0] && QWC_MARKER.test(q.parts[0].lines[0])) {
    qwc = true;
  }
  const qwcOnLabel = q.parts.some((p) => (p as Part).qwc && (p as Part).label)
    || q.parts.some((p: any) => (p.subparts || []).some((sp: any) => sp.qwc && sp.label));
  const numStr = qwc && !qwcOnLabel ? `*${num}` : String(num);

  /* stem paragraph reflow — same model as planPart: join the source's
   * visual lines into true paragraphs (paraBreaks rhythm, figure-anchor
   * splits, D12 keepLines own-lines) so the stem re-wraps at OUR column
   * instead of breaking where the source column happened to end (pdf.ts
   * twin); centeredLines mark display equations */
  const stemParas = joinParagraphs(
    stemLines,
    paraBreaks,
    stemFigs
      .filter((f) => f.afterLine != null && f.afterLine > 0 && f.afterLine < stemLines.length)
      .map((f) => f.afterLine as number),
    keepLines,
    centeredLines,
  );
  const stemWords = tokenizeBold(stemParas[0]?.text ?? "", false);
  const atomic = q.type === "mcq" || merge;
  const placedFigs = new Set<object>();

  /* shared-stem MCQs: centered bold header, context paragraphs, question line */
  const INTRO_RE = /^The information below is for use in this question\.$/;
  const QLINE_RE = /^\*?\d{1,2}\s+(.+)$/;
  let qLine: string | null = null;
  let qLineIdx = -1;
  if (q.type === "mcq" && !merge && stemLines.length > 1) {
    const m = stemLines[stemLines.length - 1].match(QLINE_RE);
    if (m) { qLine = m[1]; qLineIdx = stemLines.length - 1; }
  }

  if (qLine != null) {
    const hasIntro = INTRO_RE.test(stemLines[0]);
    if (hasIntro) {
      blocks.push({ kind: "intro", words: tokenizeBold(`**${stemLines[0]}**`, true), h: 14 });
    }
    /* context paragraphs — joined and re-wrapped (indices shift by the
     * intro slice; boundaries stay absolute-line based) */
    const ctxStart = hasIntro ? 1 : 0;
    const ctxLines = stemLines.slice(ctxStart, qLineIdx);
    const ctxParas = joinParagraphs(
      ctxLines,
      paraBreaks.filter((b) => b > ctxStart && b < qLineIdx).map((b) => b - ctxStart),
      stemFigs
        .filter((f) => f.afterLine != null && f.afterLine > ctxStart && f.afterLine < qLineIdx)
        .map((f) => (f.afterLine as number) - ctxStart),
      keepLines.filter((k) => k > ctxStart && k < qLineIdx).map((k) => k - ctxStart),
      centeredLines.filter((c) => c > ctxStart && c < qLineIdx).map((c) => c - ctxStart),
    );
    for (const para of ctxParas) {
      for (const f of stemFigs.filter((ff) => ff.afterLine === para.idx[0] + ctxStart)) {
        const b = figBlock(f, figW, 430);
        if (b) blocks.push({ ...b, glueNext: true });
      }
      for (const t of stemTables.filter((tt) => tt.afterLine === para.idx[0] + ctxStart)) {
        blocks.push({ ...tableBlock(t), glueNext: true });
      }
      if (para.centered) {
        blocks.push({ ...eqBlock(para.text, { paraPad: para.gap ? PARA_GAP : 0 }) });
      } else {
        blocks.push(paraBlock(para.text, NUM_X, CONTEXT_RIGHT - NUM_X, { paraPad: para.gap ? PARA_GAP : 0 }));
      }
    }
    for (const f of stemFigs.filter((ff) => ff.afterLine === qLineIdx)) {
      const b = figBlock(f, figW, 430);
      if (b) blocks.push({ ...b, glueNext: true });
    }
    blocks.push({ kind: "qstem", num: numStr, numBold: true, words: tokenizeBold(qLine, false), x: stemX, wrapX: stemWrap, w: stemW });
    for (const f of stemFigs) {
      if (f.afterLine == null && f.position !== "before") {
        const b = figBlock(f, figW, 430);
        if (b) blocks.push({ ...b, glueNext: true });
      }
    }
  } else {
    blocks.push({
      kind: "qstem", num: numStr, numBold: true, words: stemWords,
      x: stemX, wrapX: stemWrap, w: stemW, glueNext: !atomic,
    });
    for (const f of stemFigs) {
      if (f.position === "before" && (f.afterLine === 0 || (f.afterLine == null && stemLines.length <= 1))) {
        placedFigs.add(f);
        const b = figBlock(f, figW, 430);
        if (b) blocks.unshift({ ...b, glueNext: !atomic });
      }
    }
    for (let p = 1; p < stemParas.length; p++) {
      const para = stemParas[p];
      for (const f of stemFigs.filter((ff) => ff.afterLine === para.idx[0])) {
        placedFigs.add(f);
        const b = figBlock(f, figW, 430);
        if (b) blocks.push({ ...b, glueNext: !atomic });
      }
      for (const t of stemTables.filter((tt) => tt.afterLine === para.idx[0])) {
        blocks.push({ ...tableBlock(t), glueNext: !atomic });
      }
      if (para.centered) {
        blocks.push({ ...eqBlock(para.text, { paraPad: para.gap ? PARA_GAP : 0 }), glueNext: !atomic });
      } else {
        blocks.push(paraBlock(para.text, stemWrap, TEXT_RIGHT - stemWrap, { paraPad: para.gap ? PARA_GAP : 0 }));
      }
    }
    // figures anchored exactly one past the body are TRAILING: their anchor
    // line was either a stripped tail label (2024-oct Q11's scaled-drawing
    // grid) or a corrected diagram that follows the last stem line (2020-jan
    // Q11's standing-wave photo) — print after the body text, before the
    // marks line. Deeper beyond-body anchors stay unplaced so the
    // guardrails keep throwing on vanished figures.
    {
      for (const f of stemFigs) {
        if (!placedFigs.has(f) && f.afterLine != null && f.afterLine === stemLines.length) {
          placedFigs.add(f);
          const b = figBlock(f, figW, 430);
          if (b) blocks.push({ ...b, glueNext: !atomic });
        }
      }
      // D12: trailing property tables — the table sits after the stem's
      // last line (e.g. 'The properties of the nylon rope are:')
      for (const t of stemTables.filter((tt) => tt.afterLine >= stemLines.length)) {
        blocks.push({ ...tableBlock(t), glueNext: !atomic });
      }
    }
    // merged unlabeled questions print the right-set '(N)' marks line after
    // the last text line, exactly like the real booklet and pdf.ts (2020-jan
    // Q11: the (5) sits between '...would expect to obtain.' and the axes)
    if (merge && mergedMarks > 0) {
      blocks.push({ kind: "marks", n: mergedMarks, h: 14 });
    }
    for (const f of stemFigs) {
      if (f.afterLine == null && !(f.position === "before" && stemLines.length <= 1)) {
        placedFigs.add(f);
        const b = figBlock(f, figW, 430);
        if (b) blocks.push({ ...b, glueNext: !atomic });
      }
    }
  }

  if (q.type === "mcq") {
    if (q.options.length === 4) {
      blocks.push({ kind: "opts", options: q.options as Option[], x: 60.6 });
    } else if (q.optionsFigure) {
      const orect = q.optionsFigure.rect ?? null;
      const n = orect && orect.length === 4 ? { w: orect[2] - orect[0], h: orect[3] - orect[1] } : { w: 300, h: 200 };
      const scale = Math.min((RIGHT - 57.5) / n.w, 300 / n.h, 1);
      let ox = 57.5;
      if (orect && orect.length === 4) ox = orect[0];
      ox = Math.min(Math.max(ox, 42.5), TEXT_RIGHT - n.w * scale);
      blocks.push({
        kind: "optsFig", path: q.optionsFigure.path,
        dw: n.w * scale, dh: n.h * scale, x: ox, h: 5 + n.h * scale + 20,
        optFracs: optFracs?.get(q.optionsFigure.path),
      });
    }
    blocks.push({
      kind: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`,
      rule: true, h: 34,
    });
    return blocks.map((b) => ({ ...b, run: qId }));
  }

  if (merge) {
    const stemCount = blocks.length;
    if (mergedMarks > 0) {
      // D15: the merged part's own measured answer space (its body became
      // the stem — answerSpaceSpec twin of pdf.ts planQuestion)
      const spec = answerSpaceSpec(mergedMarks,
        (first as Part | undefined)?.answerRows,
        mergedTail.length, isDrawingSpace(stemLines));
      blocks.push({
        kind: "answer", labels: mergedTail,
        extra: spec.rows - mergedTail.length, x: 60.9,
        minSlots: spec.minSlots,
        maxSlots: spec.maxSlots,
        h: answerH(spec.rows, ANS_PAD_TOP, mergedTail.length), splittable: true,
        // D14/D18: merged single-part questions carry the part text as the
        // stem; measured-zero spaces are blank too (spec-resolved)
        blank: spec.blank,
      });
    } else if (mergedTail.length) {
      blocks.push({ kind: "answer", labels: mergedTail, extra: 0, x: 60.9, h: answerH(mergedTail.length, ANS_PAD_TOP, mergedTail.length), splittable: false });
    }
    blocks.push({
      kind: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`,
      rule: false, h: 34,   // real closure → next stem: 33.9–34.0 (all five sources)
    });
    return blocks.map((b, idx) => (idx < stemCount ? { ...b, run: qId } : b));
  }

  for (const p of q.parts) {
    blocks.push(...planPart(p, 0, `${qId}-p${q.parts.indexOf(p)}`));
  }
  blocks.push({
    kind: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`,
    rule: false, h: 34,   // real closure → next stem: 33.9–34.0 (all five sources)
  });

  /* Edexcel paragraph rhythm: part-label line sits one paragraph gap below
   * preceding stem/part text or figure (pdf.ts measured rule) */
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.kind !== "partFirst") continue;
    const prev = blocks[i - 1].kind;
    if (prev === "qstem" || prev === "para" || prev === "partFirst" || prev === "intro"
      || prev === "fig" || prev === "optsFig") {
      b.padTop = (b.padTop ?? 0) + PARA_GAP;
    }
  }
  return blocks;
}

/** Section scaffolding exactly as buildPaper builds it (C2 numbering applied by caller).
 *  settings.sectionTotals (Paper studio) gates the TOTAL FOR SECTION / PAPER
 *  closure rows — the live plan and the engine must gate identically. */
export function planQpSections(questions: Question[], optFracs?: Map<string, number[]>, settings?: { sectionTotals: boolean }): { blocks: Block[]; totalMarks: number } {
  const showTotals = settings?.sectionTotals ?? true;
  const mcqs = questions.filter((q) => q.type === "mcq");
  const written = questions.filter((q) => q.type !== "mcq");
  const blocks: Block[] = [];
  if (mcqs.length) {
    blocks.push({ kind: "secHead", title: "SECTION A", sub: "Answer ALL questions.", h: 44, run: "secA" });
    const instrText = `For questions 1\u2013${mcqs.length}, in Section A, select one answer from A to D and put a cross in the box \u2610. If you change your mind, put a line through the box \u2610 and then mark your new answer with a cross \u2610.`;
    blocks.push({ kind: "instr", words: tokenizeWithBoxes(`**${instrText}**`, true), h: 0, run: "secA" });   // real block is fully bold
    mcqs.forEach((q, i) => blocks.push(...planQuestion(q, i + 1, optFracs)));
    if (showTotals) blocks.push({ kind: "secTotal", text: `TOTAL FOR SECTION A = ${mcqs.reduce((a, q) => a + q.totalMarks, 0)} ${marksWord(mcqs.reduce((a, q) => a + q.totalMarks, 0))}`, h: 32 });
    if (written.length) blocks.push({ kind: "brk", h: 0 });
  }
  if (written.length) {
    // h 52.1: real sub baseline → first Section B stem = 28.1 (94.5→122.6,
    // jan-2023) on top of the shared 24pt title→sub pitch (mirror of pdf.ts)
    blocks.push({ kind: "secHead", title: "SECTION B", sub: "Answer ALL questions in the spaces provided.", h: 52.1, run: "secB" });
    // Paper-flow policy: a written question OPENS ON A FRESH PAGE — the page
    // where question N ends must never also open question N+1 (teacher
    // request, 2026-12). The engine's own brk (the same block that starts
    // Section B on a fresh page) is an unconditional flush and a flush of an
    // empty page is a no-op, so this can never strand a blank page, and the
    // F1–F5 rules inside a question (a long question may span pages) are
    // untouched. Deliberate bookkeeping: the FIRST written question shares
    // the SECTION B header's page (a header-only page would read as a
    // misprint), Section A MCQs keep the real booklet's continuous flow, and
    // the section/paper totals ride the last question's page. The identical
    // insertion lives in pdf.ts buildPaper — the two engines must not drift.
    written.forEach((q, i) => {
      if (i > 0) blocks.push({ kind: "brk", h: 0 });
      blocks.push(...planQuestion(q, mcqs.length + i + 1, optFracs));
    });
    if (showTotals) blocks.push({ kind: "secTotal", text: `TOTAL FOR SECTION B = ${written.reduce((a, q) => a + q.totalMarks, 0)} ${marksWord(written.reduce((a, q) => a + q.totalMarks, 0))}`, h: 32 });
  }
  const totalMarks = questions.reduce((a, q) => a + q.totalMarks, 0);
  if (showTotals) blocks.push({ kind: "secTotal", text: `TOTAL FOR PAPER = ${totalMarks} ${marksWord(totalMarks)}`, h: 16 });
  return { blocks, totalMarks };
}
