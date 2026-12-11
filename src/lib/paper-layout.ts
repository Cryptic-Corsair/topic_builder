/**
 * paper-layout.ts — client-safe geometry of the printed paper.
 *
 * Every constant here is copied verbatim from src/lib/pdf.ts (the export
 * engine, measured from real WPH11/01 booklets) so the live HTML paper
 * (components/quanta/paper) and the PDF typeset the same coordinates.
 * pdf.ts itself is NEVER imported by client code (pdf-lib is Node-only);
 * this file is the shared numeric contract between the two renderers.
 *
 * The HTML paper renders in CSS `pt` units inside a 595.28 × 841.89pt page
 * box, so all values below apply directly as left/top/width/height styles.
 */

export const PAGE_W = 595.28;
export const PAGE_H = 841.89;

export const FRAME = { x0: 35, y0: 36.4, x1: 560.3, y1: 794.1, r: 8.5 };  // real corner radius 8.5
export const NUM_X = 42.5; // question number x
export const RIGHT = 510.2; // right edge for marks "(n)" / totals
export const TEXT_RIGHT = 502; // right edge of the question text column — wrap
                               // constraints across five real sources bound the
                               // ordinary column to 492–509 (non-final lines ≤ 501.0);
                               // shared-stem context stays wider on CONTEXT_RIGHT
export const STEM_TEXT_X = 60.9; // question-text tab stop
export const CONTEXT_RIGHT = 556.0; // shared-stem context paragraphs run wider
export const RULE_X0 = 42.5;
export const RULE_X1 = 552.8;
export const DOT_X0 = 42.5;
export const DOT_X1 = 552.8;
export const TOP_FIRST = 70.5; // first text baseline on a content page
export const LIMIT = 780; // last allowed baseline
export const BODY = 12; // body text size (Times 12)
export const LH = 14; // body leading
export const PARA_GAP = 10; // extra leading before a paragraph
export const OPT_PITCH = 24; // MCQ option per-line pitch
export const OPT_LETTER_X = 86.5;
export const OPT_TEXT_X = 104.5; // MCQ option first text-glyph x — glyph-level truth:
                                 // the real line is 'A'(86.5) + tab + space(97.5) +
                                 // text(104.5); span bboxes that report 97.5/98.2
                                 // measure the leading space, not the text
export const OPT_BOX_X = 60.6;
export const ROW = 28; // answer dot row pitch
export const ANS_PAD_TOP = 12;
/** closure tails below the last answer row (real: bare-final 26.1pt row→closure,
 *  result-label-final 23.9pt — pdf.ts ROW_TAIL / ROW_TAIL_LABEL) */
export const ROW_TAIL = -1.9;
export const ROW_TAIL_LABEL = -4.1;
export const DOT_ADV = 2.1;

/* figure clearances */
export const FIG_PAD_TOP = 13;
export const FIG_PAD_BOTTOM = 17;
export const CREDIT_RISE = 16.2;
export const CREDIT_RIGHT = 490.4;
export const ZOOM = 2.6; // pipeline crop zoom → px / ZOOM = natural pt

/* MCQ scanner/strip furniture */
export const STRIP_BAND = {
  even: { x0: 568.2, x1: 588.4 },
  odd: { x0: 6.9, x1: 27.1 },
  y0: 92.1,
  y1: 737.3,
  pitch: 3.84,
  phase: 1.05, // ↗ family intercept offset (measured pattern fill, pdf.ts)
};
export const BAR_H = 3.5;
export const BAR_Y = [29.4, 809];
export const PUB_CODE = "Q66393A";
export const paperCode = (page: number) => `${PUB_CODE}0${page}28`;

/* Code 39 (footer barcodes) — port of pdf.ts's measured symbology */
export const C39_N = 1.0;
export const C39_W = 3.1;
export const BARS_Y = 806.5;
export const BARS_H = 20.4;
export const BARS_DIGIT_BASE = 834.6;
export const BARS_DIGIT_SIZE = 9.5;
export const COVER_BARS_Y = 756.2;
export const COVER_BARS_H = 41.3;
export const COVER_DIGIT_BASE = 805.0;
export const COVER_DIGIT_SIZE = 10;

const C39_BAR_VAL: Record<number, number[]> = {
  1: [1, 5], 2: [2, 5], 3: [1, 2], 4: [3, 5], 5: [1, 3],
  6: [2, 3], 7: [4, 5], 8: [1, 4], 9: [2, 4], 10: [3, 4],
};
function c39Bars(value: number): number[] {
  const wide = new Set(C39_BAR_VAL[value]);
  return [1, 2, 3, 4, 5].map((p) => (wide.has(p) ? C39_W : C39_N));
}
function c39Spaces(pos: number): number[] {
  return [1, 2, 3, 4].map((p) => (p === pos ? C39_W : C39_N));
}
function c39Char(ch: string): { bars: number[]; spaces: number[] } {
  if (ch === "*") return { bars: c39Bars(10), spaces: c39Spaces(1) };
  if (ch >= "0" && ch <= "9") return { bars: c39Bars(ch === "0" ? 10 : Number(ch)), spaces: c39Spaces(2) };
  const c = ch.charCodeAt(0) - 64;
  if (c >= 1 && c <= 26) {
    const checksum = c + 9;
    const group = checksum <= 19 ? 3 : checksum <= 29 ? 4 : 1;
    return { bars: c39Bars(((checksum - 10) % 10) + 1), spaces: c39Spaces(group) };
  }
  if (ch === "-") return { bars: c39Bars(1).map(() => C39_N), spaces: c39Spaces(2) };
  return { bars: c39Bars(10), spaces: c39Spaces(2) };
}
/** Code 39 bar run widths (bars first) for a payload — same as pdf.ts. */
export function c39Runs(payload: string): { runs: number[]; total: number } {
  const seq: number[] = [];
  const chars = [...`*${payload}*`];
  chars.forEach((ch, i) => {
    const p = c39Char(ch);
    for (let k = 0; k < 5; k++) {
      seq.push(p.bars[k]);
      if (k < 4) seq.push(p.spaces[k]);
    }
    if (i < chars.length - 1) seq.push(C39_N);
  });
  return { runs: seq, total: seq.reduce((a, b) => a + b, 0) };
}

/* MS table geometry (measured) */
export const MS_MCQ = { x0: 36, c1: 89.8, c2: 508.3, x1: 544.7, top: 57.2, limit: 790, hdrH: 34.9, markCx: 526.5 };
export const MS_W = { x0: 36, c1: 91, c2: 489.4, x1: 544.7, top: 57.2, limit: 790, hdrH: 43.3, markCx: 517.7 };
export const MS_PT_END = 482.8;
export const MS_BULLET_X = 114.6;
export const MS_TEXT_X = 132.6;
export const MS_ANS_X = 96.8;
export const MS_EX_X = 96.6;
export const MS_EX_HDR_X = 98.3;
export const MS_PT_GAP = 13.5;
export const MS_TOTAL_H = 21.7;

/* QWC award tables (fixed boilerplate, measured) */
export const IC_GRID_H = 36.4 + 7 * 18.4;
export const IC_ROWS: Array<[string, string, string, string]> = [
  ["6", "4", "2", "6"], ["5", "3", "2", "5"], ["4", "3", "1", "4"],
  ["3", "2", "1", "3"], ["2", "2", "0", "2"], ["1", "1", "0", "1"], ["0", "0", "0", "0"],
];
export const IC_COL_W = [57.9, 47.3, 83.7, 72.0];
export const STRUCT_TEXTS = [
  "Answer shows a coherent and logical structure with linkages and fully sustained lines of reasoning demonstrated throughout",
  "Answer is partially structured with some linkages and lines of reasoning",
  "Answer has no linkages between points and is unstructured",
];
export const STRUCT_HDR = "Number of marks awarded for structure of answer and sustained line of reasoning";
export const STRUCT_COLS = [211.1, 163.6];

/* formula-sheet columns (measured) */
export const FX_CONST = 223.5;
export const FX_UNIT1 = 244.5;
export const NOTE_X = 372.5;

/* colours — hex twins of pdf.ts's rgb() values */
export const INK = "#241f21";
export const FRAME_C = "#a8a9ab";
export const STRIP_C = "#93969a";
export const RULE_C = "#939998";
export const BOXFILL = "#dbdde0";
export const HEADFILL = "#e6e6e6";
export const TOTALFILL = "#efefef";
export const GRAY6 = "#6e6e70";
export const BLACK = "#241f21";
export const LATTICE_C = "#a6a9ab";
export const ACCENT = "#1d3a5f";
export const ACCENT_SOFT = "#edf1f6";
export const CHIP_FILL = "#f3f5f8";
export const LINE_SOFT = "#ccd3de";
export const MUTED_C = "#6b7380";

/** height of the answer space for a slot count (pdf.ts answerH) */
export const answerH = (slots: number, pad = ANS_PAD_TOP, labels = 0) =>
  pad + slots * ROW + (labels > 0 ? ROW_TAIL_LABEL : ROW_TAIL);

/* ── D15 answer-space sizing (measured source fidelity) ────────────────────
 * The real booklets size every answer space to the expected response, NOT
 * mechanically per mark: 2021-jun Q11 prints three 2-mark parts with 4,
 * 5+label and 4+label rows on one page; Jan 2019 Q12(c) gives a 3-marker 14
 * rows because the part landed at a page boundary; scaled-drawing parts
 * print a BLANK space with no rows at all (measured distribution over 448
 * WPH11 leaf parts: modal 2/mark, real spread ±1-6). The engine counts each
 * leaf part's plain dotted rows in the source QP (payload `answerRows`);
 * this helper is the SINGLE sizing rule both planners (qp-plan.ts + pdf.ts)
 * share, so the live canvas and the export can never drift apart.
 *
 *   measured (answerRows present):
 *     rows      = plain + labels — the source's own size
 *     minSlots  = trim at most 2 rows to keep the part whole on a page
 *                 (blank drawing spaces may shrink to their label)
 *     maxSlots  = dotted spaces may gain ≤3 rows when stretched to a page
 *                 foot; blank/drawing spaces may fill the whole foot like
 *                 the real booklet's full-page drawing areas (P70968A p18)
 *   unmeasured (WPH01/WPH12 extractions not yet re-run): the legacy
 *     marks rule (2×marks, min 2, D13's 1.5×/3× elastic bounds).
 *
 *   D18: a measured count of ZERO is the booklet printing NO dotted rows at
 *   all — figure/sketch/diagram paper ('Draw a free-body force diagram',
 *   'Sketch onto the axes', wph12-2024-jan Q14(b) 'Draw a circuit diagram').
 *   It resolves to the same BLANK space the D14 phrasing rule gives (free
 *   foot, clean paper): the resolved `blank` rides the spec so both planners
 *   flag the block identically and stretchAnswerTails grows it without ever
 *   printing dotted rows on it. */
export function answerSpaceSpec(
  marks: number,
  measured: number | undefined,
  labels: number,
  blank: boolean,
): { rows: number; minSlots: number; maxSlots: number; blank: boolean } {
  if (measured == null) {
    const rows = Math.min(16, Math.max(2, marks * 2)) + labels;
    return {
      rows,
      minSlots: Math.max(2, Math.ceil(marks * 1.5)) + labels,
      maxSlots: Math.max(rows, Math.ceil(marks * 3)) + labels,
      blank,
    };
  }
  const plain = Math.max(0, Math.min(24, measured));
  const rows = plain + labels;
  // blank paper: phrasing-matched (D14) or the source itself prints no rows
  const resolvedBlank = blank || plain === 0;
  const freeFoot = resolvedBlank;
  const minPlain = freeFoot ? 0 : Math.max(1, plain - 2);
  const maxPlain = freeFoot ? 30 : plain + 3;
  return {
    rows,
    minSlots: minPlain + labels,
    maxSlots: Math.max(rows, maxPlain + labels),
    blank: resolvedBlank,
  };
}

/* ── baseline calibration (phase 3) ────────────────────────────────────────
 * The engine draws text with its BASELINE at ctx.y; a CSS line box puts the
 * baseline (half-leading + ascent) BELOW the box top. Both offsets come from
 * the font's hhea metrics (units/em 2048), verified against the browser's
 * line boxes. These helpers convert between the two so the live paper and
 * the exported PDF share every coordinate. */
export const SERIF_METRICS = { asc: 1825 / 2048, desc: 443 / 2048 };        // Liberation Serif
export const CARLITO_METRICS = { asc: 1950 / 2048, desc: 550 / 2048 };      // Carlito
export const SANS_METRICS = { asc: 1854 / 2048, desc: 434 / 2048 };         // Liberation Sans
export type FontMetrics = { asc: number; desc: number };

/** baseline offset from the TOP of a line box with line-height L, size S */
export const baselineOffset = (L: number, S: number, f: FontMetrics = SERIF_METRICS) =>
  (L - (f.asc + f.desc) * S) / 2 + f.asc * S;

/** with line-height 0 the baseline sits (asc−desc)/2 below the box top */
export const baselineZero = (S: number, f: FontMetrics = SERIF_METRICS) =>
  ((f.asc - f.desc) / 2) * S;

/* flowing body text (12pt serif on 14pt leading) — the offset used everywhere */
export const BODY_BASELINE = baselineOffset(LH, BODY);

/** period-glyph advance at the engine's dot size (Liberation Serif, 230/2048 em)
 *  — drawDots letter-spaces so the PITCH is DOT_ADV; CSS letter-spacing needs
 *  the glyph advance to subtract. */
export const DOT_GLYPH_ADV = (230 / 2048) * 5.4;

/** minutes label exactly as the cover prints it (pdf.ts minutesLabel) */
export function minutesLabel(totalMarks: number, minutesPerMark: number): string {
  const m = Math.max(10, Math.round((totalMarks * minutesPerMark) / 5) * 5);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  const hh = h > 0 ? `${h} hour${h > 1 ? "s" : ""}` : "";
  return [hh, rem > 0 ? `${rem} minutes` : ""].filter(Boolean).join(" ").trim() || `${m} minutes`;
}

/* cover boilerplate — identical text to pdf.ts */
export const COVER_INSTR: string[] = [
  "Use **black** ink or ball-point pen.",
  "**Fill in the boxes** at the top of this page with your name, centre number and candidate number.",
  "Answer **all** questions.",
  "Answer the questions in the spaces provided \u2013 *there may be more space than you need*.",
  "**Show all your working** in calculations and include units where appropriate.",
];
export const coverInfoRows = (total: number, formulaSheet: string | null): string[] => {
  const rows = [
    `The total mark for this paper is ${total}.`,
    "The marks for **each** question are shown in brackets \u2013 *use this as a guide as to how much time to spend on each question*.",
    "Questions marked with an **asterisk** (\\*) award marks for logical structure and sustained lines of reasoning.",
    "You must have a **scientific calculator**.",
  ];
  if (formulaSheet) rows.push("The list of data, formulae and relationships is printed at the end of this booklet.");
  return rows;
};
export const COVER_ADVICE: string[] = [
  "Read each question carefully before you start to answer it.",
  "Try to answer every question.",
  "Check your answers if you have time at the end.",
  "Good luck with your examination.",
];

/** grammatical MARK/MARKS for the section/paper total lines (both renderers) */
export const marksWord = (n: number) => (n === 1 ? "MARK" : "MARKS");
