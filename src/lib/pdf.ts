/**
 * Quanta exam-paper PDF engine (pdf-lib) — v5 "verified replica".
 *
 * v5 geometry was re-measured vector-by-vector from real WPH11/01 booklets
 * with pymupdf (June 2021 QP + January 2020 MS sources):
 *  - body: Times 12/14 (Liberation Serif); variables Times italic;
 *    furniture/headings: Myriad → Carlito/Liberation Sans;
 *  - framed content area 35,36.4→560.3,794.1, square corners, 0.66 grey;
 *  - ONE "DO NOT WRITE IN THIS AREA" grey text strip per page on the edge
 *    OPPOSITE the binding bars (right on even pages, left on odd);
 *  - answer spaces = rows of 6pt period glyphs (advance 2.1pt, ink),
 *    28pt pitch, spanning 42.5→552.8 like the original;
 *  - MCQ: box 60.6, option letter at 86.5, text at 97.5, pitch 24/line;
 *  - formulae sheet: names 42.5/66.5, formulas 223.5/244.5, 21pt pitch,
 *    italic variables, 7pt superscripts;
 *  - mark scheme: 3-column table 36→545 with mark column at 508.8,
 *    35.8pt header, structured QWC/indicative-content blocks.
 *
 * Block convention: ctx.y is the baseline (top-based) of the last drawn
 * text line.  A block draws its first visual element below that baseline
 * (padTop) and reports h = padTop + content + padBottom, leaving ctx.y at
 * the next block's first baseline.
 */
import {
  PDFDocument, rgb, PDFFont, PDFImage, degrees,
  beginText, endText, setFontAndSize, setCharacterSpacing, setFillingRgbColor, moveText, showText,
  pushGraphicsState, popGraphicsState,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { marksWord, answerSpaceSpec } from "@/lib/paper-layout";
import { partUnitNeed, DEFAULT_PART_FLOW, stretchAnswerTails, type PartFlow } from "@/lib/part-units";
import { normalizePaperSettings, type PaperSettings } from "@/lib/paper-settings";
import { joinParagraphs } from "@/lib/paragraphs";
import { isDrawingSpace } from "@/lib/paper-text";
import { isAbsolute, join, resolve } from "path";
import type { Question, Part, SubPart, Option, StemTable } from "@/lib/types";
import registryJson from "@/lib/paper-registry.json";

/* ------------------------------------------------------------ paper profiles
 * The registry (src/lib/paper-registry.json) is the single source of truth
 * for every paper Quanta can render — the Python pipeline reads the same
 * file. Each question record carries qual/subject/unit/paperCode (bank
 * schema v3); the renderer resolves the profile from those, so physics,
 * chemistry, maths, IAL and IGCSE all flow through one parameterised code
 * path. A question set that mixes papers is a build error, never a paper
 * with a wrong cover. */
export interface PaperProfile {
  key: string;
  qual: string;
  qualLong: string;
  subject: string;
  subjectDisplay: string;
  unit: number;
  unitLabel: string;
  paperCode: string;
  fileLabel: string;
  minutesPerMark: number;
  formulaSheet: string | null;
  msQualLine: string;
  /** publication code stamped on the cover + page barcodes, per paper —
   *  Q-prefixed from a real banked P-code of that unit (WPH11: P66393A,
   *  June 2021; WPH12: P78754A, June 2025) so a Unit 2 paper never carries
   *  a Unit 1 code. */
  pubCode: string;
}

interface RegistryPaper { key: string; qual: string; subject: string; subjectDisplay: string; unit: number; unitLabel: string; fileLabel: string; minutesPerMark: number; formulaSheet: string; msQualLine: string; pubCode?: string }
interface Registry { version: number; quals: Record<string, { long: string }>; papers: Record<string, RegistryPaper>; sessions: Record<string, { paper: string }> }

const REGISTRY = registryJson as unknown as Registry;

function profileOf(paperCode: string): PaperProfile {
  const p = REGISTRY.papers[paperCode];
  if (!p) {
    throw new Error(
      `[render guardrail] paperCode '${paperCode}' is not in the registry — add it to src/lib/paper-registry.json before building papers for it`,
    );
  }
  return {
    key: p.key,
    qual: p.qual,
    qualLong: REGISTRY.quals[p.qual]?.long ?? p.qual,
    subject: p.subject,
    subjectDisplay: p.subjectDisplay,
    unit: p.unit,
    unitLabel: p.unitLabel,
    paperCode,
    fileLabel: p.fileLabel,
    minutesPerMark: p.minutesPerMark ?? 1.125,
    formulaSheet: p.formulaSheet ?? null,
    msQualLine: p.msQualLine ?? "",
    pubCode: p.pubCode ?? PUB_CODE,
  };
}

/** Resolve the profile for an export: every question must belong to the SAME
 * paper — a mixed set (two units, or two subjects) can never silently render
 * under one cover. */
export function profileForQuestions(qs: Question[]): PaperProfile {
  const codes = new Set(qs.map((q) => q.paperCode ?? (q as any).payload?.paperCode).filter(Boolean) as string[]);
  if (codes.size === 0) {
    throw new Error("[render guardrail] questions carry no paperCode — the bank must be rebuilt with schema v3");
  }
  if (codes.size > 1) {
    throw new Error(
      `[render guardrail] mixed paper set: ${[...codes].join(", ")} — a topical paper can only contain questions from one paper`,
    );
  }
  return profileOf([...codes][0]!);
}

/* ------------------------------------------------- figure audit (render guardrail)
 * Every figure the payload promises must appear on the produced PDF: the
 * draw sites record page + rect, and buildPaper asserts planned == drawn.
 * The strobe-photo defect class (a diagram silently vanishing between the
 * bank and the rendered page) makes the export fail loudly instead. */
export interface FigureAuditEntry {
  questionId: string;
  path: string;
  page: number;                       // 1-based page in the produced PDF
  rect: [number, number, number, number]; // top-based pt: x, y, w, h
  kind: "fig" | "optsFig" | "vecgrid" | "ms";
}
export interface FigureAudit { figures: FigureAuditEntry[]; }

/* ----------------------------------------------------------- geometry (top-based pts) */
const PAGE_W = 595.28;
const PAGE_H = 841.89;

const FRAME = { x0: 35, y0: 36.4, x1: 560.3, y1: 794.1, r: 8.5 };  // frame on question pages — the real
                                                                   // booklet's corner arc starts at x=43.5
                                                                   // on the top edge, so radius = 8.5 (jan-2023 p2)
const NUM_X = 42.5;          // question number x
const RIGHT = 510.2;         // right edge for marks "(n)" / "(Total for ...)" lines
                             //   (measured: every marks and totals token ends here)
const TEXT_RIGHT = 502;      // right edge of the QUESTION TEXT column — wrap
                             //   constraints across five real sources (jan-2023,
                             //   jun-2022, jan-2024, jun-2025, jun-2021) bound the
                             //   ordinary column to 492–509: non-final lines never
                             //   pass 501.0 and every wrap point sits below 509.
                             //   (The old 550.1 was 2024-jun's SHARED-STEM context
                             //   lines, which hug the frame at 549–555.8 — that
                             //   wider column stays on CONTEXT_RIGHT below.)
const STEM_TEXT_X = 60.9;    // question-text tab stop: number prints at 42.5, first
                             //   text glyph AND wraps land here (measured on June
                             //   2021, 2024-jan, 2025-jun — 1- and 2-digit numbers)
const CONTEXT_RIGHT = 556.0; // shared-stem context paragraphs run wider still:
                             //   the real 2024-jun context lines end at 549.0/555.8
                             //   (they hug the frame, 35→560.3)
const RULE_X0 = 42.5, RULE_X1 = 552.8;   // hairline rule under MCQ totals
const DOT_X0 = 42.5, DOT_X1 = 552.8;     // answer dot rows span (measured from original)
const TOP_FIRST = 70.5;      // first text baseline on a content page
const LIMIT = 780;           // last allowed baseline
const BODY = 12;             // body text size (Times 12 in the real paper)
const LH = 14;               // body leading
const PARA_GAP = 10;         // extra leading before a paragraph: the real
                             // booklet sets sentence groups 24pt
                             // baseline-to-baseline (14 + 10) — measured
                             // bimodal across all five sources
const OPT_PITCH = 24;        // MCQ option baseline pitch (per line, as original)
const OPT_LETTER_X = 86.5;   // MCQ option letter x (measured)
const OPT_TEXT_X = 104.5;    // MCQ option first text-glyph x — glyph-level truth
                             //   (rawdict): 'A' bold at 86.5, tab at 94.5, a leading
                             //   SPACE glyph at 97.5, first ink glyph at 104.5 in all
                             //   five real sources; span-bbox probes that report
                             //   97.5/98.2 are measuring the space, not the text
const OPT_BOX_X = 60.6;      // MCQ checkbox x
const ROW = 28;              // answer dot row pitch (28.2 measured)
const ANS_PAD_TOP = 12;      // marks line → first answer row (dots drawn +2.1 low: 14+12+2.1 = 28.1 measured)
const ROW_TAIL = -1.9;       // last answer row → closure line: the real booklets put
                             //   "(Total …)" 26.1pt below the last bare row's baseline
                             //   (jan-2023: dot ink → closure 24.0 = 26.1 − 2.1 dot
                             //   offset); the old 28pt stretched every answer space
const ROW_TAIL_LABEL = -4.1; // result-label-final rows: real result line → closure
                             //   23.9pt (jan-2023 Q11: result 629.5 → closure 653.4)
const DOT_SIZE = 5.4;        // answer dot glyph size, ink-matched to the real
                             //   booklet's 6pt Times period with the gate's own
                             //   300dpi methodology (ratio 1.00) — and small
                             //   enough that pymupdf keeps the extracted text
                             //   layer contiguous like the original (5.2pt made
                             //   it insert synthetic spaces between the glyphs;
                             //   6.0pt drew the dots 36% too heavy)
const DOT_ADV = 2.1;         // period advance (243 dots over 509.7pt)
const ZOOM = 2.6;            // pipeline crop zoom → px / ZOOM = natural pt

const INK = rgb(0.14, 0.12, 0.13);        // original ink (0.14,0.12,0.13)
const FRAME_C = rgb(0.66, 0.66, 0.67);    // measured frame grey
const STRIP_C = rgb(0.577, 0.586, 0.596);
const RULE_C = rgb(0.577, 0.586, 0.596);
const BOXFILL = rgb(0.8616, 0.8663, 0.8712);  // measured checkbox fill
const HEADFILL = rgb(0.9019, 0.9021, 0.9019); // measured MS header fill
const TOTALFILL = rgb(0.937, 0.937, 0.937);
const GRAY6 = rgb(0.43, 0.43, 0.44);      // cover box stroke
const BLACK = rgb(0.14, 0.12, 0.13);
const LATTICE_C = rgb(0.65, 0.66, 0.67);  // strip crosshatch ink (measured)

/* Phase 3 furniture — every dimension below was measured from the June 2021
 * WPH11/01 booklet with pymupdf (vector scans + 600 dpi ink centroids):
 *  - strip: 20.2pt-wide diamond-lattice band (x 568.2→588.4 even, mirrored
 *    odd), y 92.1→737.3, 45° diagonals pitch 3.4, 0.35pt hairlines; the grey
 *    "DO NOT WRITE IN THIS AREA" text (outlined in the original) sits centred
 *    in the band (ink 574.0→582.4);
 *  - binding bars: 3.5pt tall, visible width 26.5, at y 29.4 / 809 on EVERY
 *    page, on the edge OPPOSITE the strip; Section A pages additionally carry
 *    one scanner bar per MCQ option row (baseline − 2.7, h 3.5);
 *  - crop marks: registration cross at the two corners of the strip edge —
 *    horizontal 0.5pt arm at y 0.2 / 841.6 (inward 14.2pt, gap ~1.2),
 *    vertical DOUBLED hairlines straddling the page edge (±0.28/0.22),
 *    inward 14.2pt with 1.0pt gap at the crossing;
 *  - footer barcode: genuine Code 39 (BarCode39cHR in the original, size 26)
 *    encoding {pub code}0{page}28 — P66393A0228 style — narrow 1.0pt /
 *    wide 3.1pt, bars 20.4pt tall at y 806.5, human-readable digits 9.5pt
 *    spread at pitch width/(n+2) beneath; the cover prints the same code at
 *    41.3pt bar height (y 756.2) with 10pt digits;
 *  - cover: square outer details box, rounded title block (111.8,142 →
 *    520.2,296.6), white "Paper reference" box + dark code box with rounded
 *    top-right corner, triangle ticks inside the two 17.1pt squares, three-
 *    line bold wordmark, Myriad→Carlito instruction text with 9pt circle
 *    bullets, single brand mark bottom-right. */
const STRIP_BAND = { even: { x0: 568.2, x1: 588.4 }, odd: { x0: 6.9, x1: 27.1 }, y0: 92.1, y1: 737.3, pitch: 3.84, phase: 1.05, lw: 0.25 };
const BAR_H = 3.5;                  // binding bar height
const BAR_Y = [29.4, 809];          // corner binding bars
const OPT_BAR_DY = -3.2;            // MCQ scanner bar: spans baseline−6.7 → baseline−3.2
                                    // (measured: bar y0 = checkbox top + 2.4 on both
                                    // June 2021 and the 2024 source, h 3.5)
const C39_N = 1.0;                  // Code 39 narrow module (pt)
const C39_W = 3.1;                  // Code 39 wide module (pt)
const BARS_Y = 806.5, BARS_H = 20.4, BARS_DIGIT_BASE = 834.6, BARS_DIGIT_SIZE = 9.5;
const COVER_BARS_Y = 756.2, COVER_BARS_H = 41.3, COVER_DIGIT_BASE = 805.0, COVER_DIGIT_SIZE = 10;
const PUB_CODE = "Q66393A";         // publication code in the real format
const paperCode = (page: number) => `${PUB_CODE}0${page}28`;
/** Per-paper publication code for the live renderer (client). */
export const pubCodeOf = (paperCodeStr: string): string =>
  profileOf(paperCodeStr).pubCode;
/** Page barcode payload for a given publication code. */
export const pageCodeOf = (pub: string, page: number) => `${pub}0${page}28`;

/* Font + figure loading (Vercel-portable): everything resolves from the
 * deployment root via process.cwd() — the fonts are bundled in assets/fonts
 * and the cropped figures ship in public/figures. outputFileTracingIncludes
 * in next.config.ts keeps both inside the serverless bundle. */
const PROJECT_ROOT = process.env.QUANTA_PROJECT_ROOT
  ? resolve(process.env.QUANTA_PROJECT_ROOT)
  : process.cwd();
const assetPath = (...parts: string[]) => (isAbsolute(parts[0]) ? join(...parts) : join(PROJECT_ROOT, ...parts));

/** Figure-asset resolver. Figure paths arrive in two shapes: seeded DB
 *  payloads carry public-relative "/figures/<session>/<file>.png", raw bank
 *  records carry pipeline-absolute "/home/z/…/pipeline/bank/…". A path that
 *  is absolute AND inside the project root is used as-is; anything else is
 *  scoped under public/. Getting this wrong turns every asset into a
 *  load failure — which the guardrail turns into a hard error, never a
 *  silently degraded paper. */
function figureAssetPath(p: string): string {
  if (isAbsolute(p) && p.startsWith(PROJECT_ROOT + "/")) return p;
  return join(PROJECT_ROOT, "public", p);
}

const F = assetPath("assets", "fonts") + "/";          // Liberation (serif/sans) + Carlito

const ty = (yTop: number) => PAGE_H - yTop;   // top-based → pdf-lib

/* ---------------------------------------------------------------- text */

/** unicode super/subscript digits → ^{...} / _{...} markup (MS blobs carry raw ¹²⁻ glyphs) */
const SUP_CHARS = "\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079\u207b\u207a\u207f";
const SUP_OF: Record<string, string> = {
  "\u2070": "0", "\u00b9": "1", "\u00b2": "2", "\u00b3": "3", "\u2074": "4",
  "\u2075": "5", "\u2076": "6", "\u2077": "7", "\u2078": "8", "\u2079": "9",
  "\u207b": "-", "\u207a": "+", "\u207f": "n",
};
const SUB_OF: Record<string, string> = {
  "\u2080": "0", "\u2081": "1", "\u2082": "2", "\u2083": "3", "\u2084": "4",
  "\u2085": "5", "\u2086": "6", "\u2087": "7", "\u2088": "8", "\u2089": "9",
  "\u208b": "-", "\u208a": "+",
}

function remapScripts(s: string): string {
  // runs of superscript chars → ^{...}; runs of subscript chars → _{...}
  let out = "";
  let i = 0;
  const n = s.length;
  while (i < n) {
    const ch = s[i];
    if (SUP_OF[ch]) {
      let run = "";
      while (i < n && SUP_OF[s[i]]) { run += SUP_OF[s[i]]; i++; }
      out += `^{${run}}`;
    } else if (SUB_OF[ch]) {
      let run = "";
      while (i < n && SUB_OF[s[i]]) { run += SUB_OF[s[i]]; i++; }
      out += `_{${run}}`;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

/**
 * Canonical script-token pass (C1/C7):
 *  - a subscript whose content is a negative number is a unit exponent the
 *    extractor mis-tagged ("m s_{-1}"); physics subscripts in this bank are
 *    never negative numbers, so promote them to superscripts;
 *  - minus glyphs inside ^{...}/_{...} are normalised to ASCII so the serif
 *    face draws them instead of the fallback (– U+2013 / − U+2212 variants).
 */
function normalizeScriptTokens(s: string): string {
  return s
    .replace(/_\{([−–-]\s*\d+)\}/g, (_m, c: string) => `^{${c}}`)
    .replace(/([\^_])\{([^}]*)\}/g, (_m, k: string, body: string) => `${k}{${body.replace(/[−–]/g, "-")}}`);
}

/**
 * C3 — stem scrub: shared-stem cross-references quote the SOURCE session's
 * numbering ("Questions 5 and 6 refer to the information below"). In a
 * topical paper they must read topic-neutral.
 */
const XREF_RE = /\bQuestions?\s+\d+(?:\s*(?:and|to|[\u2013-])\s*\d+)?\s+refers?\s+to\s+the\s+information\s+below\.?/g;
function scrubStem(s: string): string {
  return s.replace(XREF_RE, "The information below is for use in this question.");
}

function sanitize(s: string): string {
  // remapScripts runs BEFORE NFKC: NFKC decomposes ² ³ ⁻ ¹ … to plain digits,
  // which would flatten raw unicode superscripts instead of raising them.
  const demoted = remapScripts(s);
  return normalizeScriptTokens(remapScripts(
    demoted
      .normalize("NFKC")
      .replace(/[\u2009\u200a\u202f\u00a0\u2007\u2008]/g, " ")
      .replace(/\u2212/g, "-")
      .replace(/\u2011/g, "-")
      .replace(/\u20d7/g, "")
      .replace(/\u0da5/g, "\u221a")
      .replace(/\u0d6b/g, "(")
      .replace(/\u0d6f/g, ")")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\u0d00-\u0dff]/g, "")
      // nested markup from chained remaps: ^{10^{3}} → ^{10^3} keeps one level
      .replace(/\^\{([^{}]*)\^\{([^{}]*)\}\}/g, "^{$1$2}")
      .replace(/_\{([^{}]*)_\{([^{}]*)\}\}/g, "_{$1$2}"),
  ));
}

type Seg = { text: string; sup: boolean; sub: boolean };

/** answer-row label + optional trailing unit ("Magnitude of resultant force =" + "N")
 *  left: the LEFT-anchored WORD-LABEL shape ('Position A', 'Advantage' — D20):
 *  the real booklet prints these at the left answer gutter with the dotted row
 *  continuing to the right edge, unlike the right-anchored 'X =' result labels. */
interface AnsLabel { label: string; unit: string; left?: boolean }

/* One canonical script convention for every text pipeline in this file
 * (stems, MCQ options, part labels, mark scheme, formula sheet, cover).
 * Measured from the real booklet: 7pt scripts on 12pt body, superscripts
 * rise 3.9pt, subscripts drop 2.7pt. */
const SCRIPT_SCALE = 0.58;   // script glyph size as a fraction of body size
const SUP_RISE = 0.325;      // superscript baseline rise, as a fraction of body size
const SUB_DROP = 0.225;      // subscript baseline drop, as a fraction of body size

function parseSegments(text: string): Seg[] {
  const segs: Seg[] = [];
  // composite stacked fractions: ^{num}/_{den} (optionally spaced) -> inline num/den
  const flat = text.replace(/\^\{([^{}]*)\}\s*\/\s*_\{([^{}]*)\}/g, "$1/$2")
                   .replace(/_\{([^{}]*)\}\s*\/\s*\^\{([^{}]*)\}/g, "$1/$2");
  const re = /(\^\{([^}]*)\})|(_\{([^}]*)\})/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(flat))) {
    if (m.index > last) segs.push({ text: sanitize(flat.slice(last, m.index)), sup: false, sub: false });
    // ^{num/den} / _{den} are stacked fractions flattened by extraction: the
    // real booklet prints them as fractions, so the slash form stays INLINE
    // (the pipeline's documented num / den convention), not raised/lowered
    if (m[2] !== undefined) segs.push({ text: sanitize(m[2]), sup: !m[2].includes("/"), sub: false });
    else if (m[4] !== undefined) segs.push({ text: sanitize(m[4]), sup: false, sub: !m[4].includes("/") });
    last = m.index + m[0].length;
  }
  if (last < flat.length) segs.push({ text: sanitize(flat.slice(last)), sup: false, sub: false });
  return segs.filter((s) => s.text.length > 0);
}

function needsFallback(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x2100 && cp <= 0x2fff) {
      if (cp === 0x2260 || cp === 0x2264 || cp === 0x2265 || cp === 0x2248 || cp === 0x221a) continue;
      return true;
    }
    if (cp >= 0x3000 && cp <= 0xdfff) return true;
  }
  return false;
}

type Run = { text: string; sup: boolean; sub: boolean; fb: boolean; b?: boolean; i?: boolean; box?: boolean };

/** tokenize with optional **bold** markers → words (space-separated runs) */
export function tokenizeBold(text: string, allowBold: boolean): Run[][] {
  const words: Run[][] = [];
  let cur: Run[] = [];
  const flushWord = () => { if (cur.length) { words.push(cur); cur = []; } };
  const flushSpace = () => { flushWord(); words.push([{ text: " ", sup: false, sub: false, fb: false }]); };
  const segsRaw: Array<{ t: string; b: boolean }> = [];
  if (allowBold) {
    const parts = text.split("**");
    for (let i = 0; i < parts.length; i++) if (parts[i]) segsRaw.push({ t: parts[i], b: i % 2 === 1 });
  } else {
    segsRaw.push({ t: text, b: false });
  }
  for (const s of segsRaw) {
    for (const seg of parseSegments(s.t)) {
      const pieces = seg.text.split(/(\s+)/);
      for (const p of pieces) {
        if (!p) continue;
        if (/^\s+$/.test(p)) flushSpace();
        else cur.push({ text: p, sup: seg.sup, sub: seg.sub, fb: needsFallback(p), b: s.b });
      }
    }
  }
  flushWord();
  return words;
}

/** like tokenizeBold but "☐" in the text becomes an inline checkbox word */
function tokenizeWithBoxes(text: string, allowBold = false): Run[][] {
  const words: Run[][] = [];
  const chunks = text.split("\u2610");
  chunks.forEach((chunk, i) => {
    if (chunk) words.push(...tokenizeBold(chunk, allowBold));
    if (i < chunks.length - 1) words.push([{ text: "", sup: false, sub: false, fb: false, box: true }]);
  });
  return words;
}

interface Fonts {
  serif: PDFFont; serifBold: PDFFont; serifItalic: PDFFont; serifBoldItalic: PDFFont;
  sans: PDFFont; sansBold: PDFFont; sansItalic: PDFFont; sansBoldItalic: PDFFont;
  carlito: PDFFont; carlitoBold: PDFFont;
  carlitoItalic: PDFFont; carlitoBoldItalic: PDFFont;
  fallback: PDFFont;
}

type FKey = "serif" | "serifBold" | "serifItalic" | "serifBoldItalic" | "sans" | "sansBold";

function fontOf(fonts: Fonts, key: FKey): PDFFont {
  switch (key) {
    case "serifBold": return fonts.serifBold;
    case "serifItalic": return fonts.serifItalic;
    case "serifBoldItalic": return fonts.serifBoldItalic;
    case "sans": return fonts.sans;
    case "sansBold": return fonts.sansBold;
    default: return fonts.serif;
  }
}
function runWidth(r: Run, fonts: Fonts, size: number): number {
  if (r.box) return 12.8;
  const fs = r.sup || r.sub ? size * SCRIPT_SCALE : size;
  const f = r.fb ? fonts.fallback
    : r.b && r.i ? fonts.serifBoldItalic
    : r.b ? fonts.serifBold
    : r.i ? fonts.serifItalic
    : fonts.serif;
  return f.widthOfTextAtSize(r.text, fs);
}

/** measure faces for wrapRuns — when the caller draws with a non-serif face
 * (MS front matter Carlito, cover bullets) wrapping MUST use the same faces
 * or lines are fitted with narrower serif metrics and overflow when drawn. */
interface MeasureFaces { reg: PDFFont; bold: PDFFont; italic?: PDFFont; boldItalic?: PDFFont; fb: PDFFont }
function faceWidth(r: Run, faces: MeasureFaces, size: number): number {
  if (r.box) return 12.8;
  const fs = r.sup || r.sub ? size * SCRIPT_SCALE : size;
  const f = r.fb ? faces.fb
    : r.b && r.i ? (faces.boldItalic ?? faces.bold)
    : r.b ? faces.bold
    : r.i && faces.italic ? faces.italic
    : faces.reg;
  return f.widthOfTextAtSize(r.text, fs);
}

/** advance width measured with the SAME fonts that will draw the run */
function advWidth(r: Run, reg: PDFFont, bold: PDFFont, fb: PDFFont, size: number): number {
  if (r.box) return 12.8;
  const fs = r.sup || r.sub ? size * SCRIPT_SCALE : size;
  return (r.fb ? fb : r.b ? bold : reg).widthOfTextAtSize(r.text, fs);
}

/** word-wrap runs; pure — used to measure AND draw. `mf` overrides the serif
 * measure faces when the caller draws with another family (Carlito MS front
 * matter, cover bullets) so fitting uses the drawn glyph advances. */
function wrapRuns(words: Run[][], fonts: Fonts, size: number, width: number, mf?: MeasureFaces): Run[][] {
  const lines: Run[][] = [];
  let cur: Run[][] = [];
  let w = 0;
  const push = () => { if (cur.length) { lines.push(cur.flat()); cur = []; w = 0; } };
  const widthOf = (r: Run): number => (mf ? faceWidth(r, mf, size) : runWidth(r, fonts, size));
  for (const word of words) {
    const ww = word.reduce((a, r) => a + widthOf(r), 0);
    if (w + ww > width && w > 0) push();
    if (ww > width && !word[0].box) {
      for (const r of word) {
        let rest = r.text;
        const fs = r.sup || r.sub ? size * SCRIPT_SCALE : size;
        while (rest.length) {
          let n = 1;
          const face = (rr: Run) => {
            if (mf) return rr.fb ? mf.fb : rr.b && rr.i ? (mf.boldItalic ?? mf.bold) : rr.b ? mf.bold : rr.i && mf.italic ? mf.italic : mf.reg;
            return rr.fb ? fonts.fallback : rr.b ? fonts.serifBold : fonts.serif;
          };
          while (n < rest.length && face(r).widthOfTextAtSize(rest.slice(0, n + 1), fs) <= width) n++;
          cur.push([{ ...r, text: rest.slice(0, n) }]);
          w += face(r).widthOfTextAtSize(rest.slice(0, n), fs);
          rest = rest.slice(n);
          if (w >= width * 0.98) push();
        }
      }
    } else {
      cur.push(word);
      w += ww;
    }
  }
  push();
  return lines;
}

/* ---------------------------------------------------------------- blocks */

interface Asset { img: PDFImage; w: number; h: number }

/* ------------------------------------------------------ Phase 2 flow model
 * Typed part blocks and the real booklet's flow rules, measured from the
 * June 2021 WPH11/01 reference:
 *   F1  the "(N)" mark label prints on its own line one leading below the
 *       last stem line of the part, right-aligned to RIGHT, bold
 *   F2  a part may split across pages only after two answer rows; the
 *       answer labels always travel with the final rows
 *   F3  a figure never separates from the stem line it is anchored to
 *   F4  a closure line ("(Total for Question N = M marks)" / "TOTAL FOR …")
 *       never starts a page — the final answer rows reserve space for it
 *   F5  content flows continuously: a unit moves to the next page only when
 *       its head plus two answer rows cannot fit
 * Flow metadata rides on the blocks:
 *   run       atomic run id — consecutive blocks with the same id move as one
 *   glueNext  this block must stay on the page of the block after it
 */
type BlockBody =
  | { kind: "secHead"; title: string; sub: string; h: number }
  | { kind: "instr"; words: Run[][]; h: number }
  | { kind: "intro"; words: Run[][]; h: number }
  | { kind: "qstem"; num: string; numBold: boolean; words: Run[][]; x: number; wrapX: number; w: number; h: number }
  | { kind: "partFirst"; label: string; labelX: number; qwcMark?: boolean; words: Run[][]; x: number; w: number; h: number; padTop?: number }
  | { kind: "para"; words: Run[][]; x: number; w: number; size: number; font: FKey; lh: number; h: number; paraPad?: number; centered?: boolean }
  | { kind: "cells"; table: StemTable; x: number; h: number }
  | { kind: "fig"; path: string; img: PDFImage; dw: number; dh: number; x: number; h: number; credit?: string; answerArea?: boolean }
  | { kind: "vecgrid"; path: string; spec: GridSpec; x: number; h: number }
  | { kind: "opts"; options: Option[]; x: number; h: number }
  | { kind: "optsFig"; path: string; img: PDFImage; dw: number; dh: number; x: number; h: number; optFracs?: number[] }
  | { kind: "marks"; n: number; h: number }
  | { kind: "answer"; labels: AnsLabel[]; extra: number; x: number; h: number; splittable: boolean; padTop?: number; minSlots?: number; maxSlots?: number; blank?: boolean }
  | { kind: "qtotal"; text: string; rule: boolean; h: number }
  | { kind: "secTotal"; text: string; h: number }
  | { kind: "brk"; h: number };
type Block = BlockBody & { run?: string; glueNext?: boolean };

/** height of the answer space for a slot count (one trailing row reserved for the closure pitch) */
const answerH = (slots: number, pad = ANS_PAD_TOP, labels = 0) =>
  pad + slots * ROW + (labels > 0 ? ROW_TAIL_LABEL : ROW_TAIL);

const blockH = (b: { h: number }) => b.h;

const FIG_PAD_TOP = 13;      // clearance above a figure
const FIG_PAD_BOTTOM = 17;   // clearance below a figure (kills text/label collisions)
const CREDIT_RISE = 16.2;    // photo credit baseline below the image bottom (measured)
const CREDIT_RIGHT = 490.4;  // photo credit right-align stop (measured, all sources)

/* Phase 4 — figures that belong (F4).  Measured on the June 2021 booklet and
 * the source sessions:
 *  - figure placement is source-faithful: each crop is drawn at the x its ink
 *    occupies in the real source page (the audit's "content margin" idealised
 *    this; the 83 real figure rects sit at their authored positions, 71 of 83
 *    starting at x ≥ 100, so the rect x is the faithful target);
 *  - photo credits print as a 10pt serif line under the photo, right-aligned
 *    at 490.4, baseline 16.2pt below the image — matching
 *    "(Source: © …)" spans measured in all five source sessions;
 *  - the Q11 scaled-drawing grid (2024-oct p8) is redrawn as a vector
 *    lattice: 5.67pt cells, border 1.5pt, every 5th line 1.0pt, minor 0.5pt,
 *    grey 0.74 — replacing the moiré-prone raster crop;
 *  - crops whose rect fully contains a sibling crop AND whose pixels agree
 *    (e.g. the "Not to scale" label cut twice for Q11) are dropped;
 *  - MCQ figure-option blocks keep the real convention (vertical list with
 *    checkboxes at x 60.6 — verified: every WPH11 paper typesets options in
 *    one column; the crops already carry it) drawn at their source x. */
type GridSpec = { x0: number; w: number; h: number; pitch: number; border: number; major: number; majorEvery: number; minor: number; grey: number };
const VECTOR_GRIDS: Record<string, GridSpec> = {
  "/figures/2024-oct/Q11_f11.png": { x0: 155.9, w: 283.5, h: 396.9, pitch: 5.67, border: 1.5, major: 1.0, majorEvery: 5, minor: 0.5, grey: 0.74 },
};
/** legacy fallback for records built before pipeline v2.1 captured credits
 *  as data — the bank now carries `credit` on every photo figure */
const CREDIT_TEXTS: Record<string, string> = {
  "/figures/2024-jan/Q16_f18.png": "(Source: © CMBiles/Getty Images)",
  "/figures/2024-jun/Q12_f8.png": "(Source: © Doug Allan / Science Photo Library)",
  "/figures/2024-oct/Q4_f3.png": "(Source: © zefart/Getty Images)",
  "/figures/2025-jan/Q13_f12.png": "(Source: adapted from © Presse03)",
  "/figures/2025-jan/Q18_f19.png": "(Source: adapted from © PJF Military Collection/Alamy Stock Photo)",
  "/figures/2025-jun/Q18_f23.png": "(Source: © f9photos/Getty Images)",
};

/** natural draw size for a cropped figure: original rect when known, else px/ZOOM */
function naturalSize(a: Asset, rect?: number[] | null): { w: number; h: number } {
  if (rect && rect.length === 4 && rect[2] > rect[0] && rect[3] > rect[1]) {
    return { w: rect[2] - rect[0], h: rect[3] - rect[1] };
  }
  return { w: a.w / ZOOM, h: a.h / ZOOM };
}

/** figure block: drawn at its source-rect position (phase 4), sized rect-faithful.
 * The photo credit comes from the figure DATA (pipeline-captured); the
 * hardcoded map is only a legacy fallback. */
function figBlock(f: { path: string; credit?: string; answerArea?: boolean }, assets: Map<string, Asset>, rects: Map<string, number[] | null>, maxW: number, maxH: number): Block | null {
  const a = assets.get(f.path);
  if (!a) return null;
  const rect = rects.get(f.path) ?? null;
  const n = naturalSize(a, rect);
  const scale = Math.min(maxW / n.w, maxH / n.h, 1);
  const dw = n.w * scale, dh = n.h * scale;
  // source-faithful x: the ink sits where the real booklet put it; clamp into
  // the content column, falling back to the content margin when no rect is known
  let x = DOT_X0;
  if (rect && rect.length === 4) x = rect[0];
  x = Math.min(Math.max(x, DOT_X0), DOT_X1 - dw);
  const credit = f.credit ?? CREDIT_TEXTS[f.path];
  const creditH = credit ? CREDIT_RISE - 2 + 6 : 0;
  return { kind: "fig", path: f.path, img: a.img, dw, dh, x, h: FIG_PAD_TOP + dh + creditH + FIG_PAD_BOTTOM, credit, answerArea: f.answerArea };
}

/** vector-grid block: the scaled-drawing lattice redrawn as hairlines.
 * The grid is the question's answer area — it keeps its full source size
 * (396.9pt for Q11), never squeezed by the ordinary 250pt figure cap. */
function vecGridBlock(path: string): Block | null {
  const spec0 = VECTOR_GRIDS[path];
  if (!spec0) return null;
  const scale = Math.min(1, 420 / spec0.h, (DOT_X1 - DOT_X0) / spec0.w);
  const spec = { ...spec0, w: spec0.w * scale, h: spec0.h * scale, pitch: spec0.pitch * scale };
  let x = spec0.x0;
  x = Math.min(Math.max(x, DOT_X0), DOT_X1 - spec.w);
  return { kind: "vecgrid", path, spec, x, h: FIG_PAD_TOP + spec.h + FIG_PAD_BOTTOM };
}

/** figure emit: vector rebuild takes precedence over the raster crop */
function figureBlock(f: { path: string; credit?: string; answerArea?: boolean }, assets: Map<string, Asset>, rects: Map<string, number[] | null>, maxW: number, maxH: number): Block | null {
  if (VECTOR_GRIDS[f.path]) return vecGridBlock(f.path);
  return figBlock(f, assets, rects, maxW, maxH);
}

/** A stored line that is exactly '(n)' is marks metadata that slipped past
 *  the pipeline's marks-cell rule — drop it defensively (the QA gate keeps
 *  the bank clean; this guards renders of stale payloads). */
const MARKS_LINE_RE = /^\*?\(\d+\)$/;
const dropMarksLines = (lines: string[]): string[] =>
  lines.filter((l) => !MARKS_LINE_RE.test(l.trim()));

function paraBlock(text: string, x: number, w: number, fonts: Fonts, opts: Partial<{ size: number; font: FKey; lh: number; paraPad: number; centered?: boolean }> = {}): Block {
  const size = opts.size ?? BODY;
  const lh = opts.lh ?? LH;
  const paraPad = opts.paraPad ?? 0;
  const words = tokenizeBold(text, false);
  const lines = wrapRuns(words, fonts, size, w);
  return {
    kind: "para", words, x, w, size, font: opts.font ?? "serif", lh,
    paraPad, centered: opts.centered ?? false,
    h: paraPad + Math.max(1, lines.length) * lh,
  };
}

/** D12: a borderless property table absorbed out of the text flow — one
 *  positioned cell row per source line, static height rows*pitch. */
function tableBlock(t: StemTable): Block {
  return { kind: "cells", table: t, x: 60.9, h: t.rows.length * (t.rowPitch || 18) };
}

/** D12: display equations print CENTRED on their own paragraph, spanning the
 *  answer band (DOT_X0..DOT_X1) so the centre lands on the page axis exactly
 *  like the real booklet's centred rows (qp-plan.ts eqBlock twin). */
function eqBlock(text: string, fonts: Fonts, opts: Partial<{ paraPad: number }> = {}): Block {
  return paraBlock(text, DOT_X0, DOT_X1 - DOT_X0, fonts,
    { paraPad: opts.paraPad ?? 0, centered: true });
}

/** trailing "X =" / "X = unit" lines become inline answer rows with a dotted line */
function isLabelLine(s: string): AnsLabel | null {
  // label: 1-42 chars of letters, digits, spaces, parens, slashes, dots or
  // Greek, ending in a letter/digit/')'/Greek OR a pure letter-dot
  // abbreviation so "F =", "R1 =", "θ =", "e.m.f. =" (D18:
  // wph12-2024-jan Q14(c)(i) prints 'e.m.f. =' + 'Internal resistance =' as
  // two dotted rows) and the stacked-fraction fold "vM/vE =" (2023-jun Q11,
  // engine merges the two printed fraction rows) all match; the unit group
  // admits no digits, so given-value lines like "L = 1.60 m" never do. One
  // internal space is allowed so compound units ("Pa s", "kg m") match.
  // D19: '_{}'/'^{}' subscript markup is admitted (and a label may end in
  // '}') so the engine's folded answer labels 'v_{p} =', 'θ_{2} =' match —
  // wph12-2022-jun Q14(i), wph12-2022-oct Q18(a).
  const m = s.trim().match(/^([A-Za-z0-9 .()/\u03b1-\u03c9\u0391-\u03a9_^{}]{1,42}?)\s*=\s*([A-Za-z°/%]{1,6}(?: [A-Za-z°/%]{1,4})?)?\s*$/);
  if (!m) {
    // D12: bare capitalized word tails ('Advantage', 'Disadvantage' —
    // wph01-2018-jan Q13(b)(ii)) are answer-area WORD labels in the real
    // booklet: the word sits LEFT at the answer gutter with the dotted row
    // beside it (measured 2026-12-12: 'Advantage' x0=42.4, dots to the right
    // edge — D20 makes that geometry explicit with `left`). Single word, no
    // punctuation, no '=', never a sentence (sentences end in a period).
    const w = s.trim().match(/^[A-Z][a-z]{2,20}$/);
    if (w) return { label: w[0], unit: "", left: true };
    // D20: 'Position A' / 'Position B' (wph12-2021-jan Q12) — the booklet
    // prints the answer sections as TWO-TOKEN word labels, same left-anchored
    // geometry ('Position A' x0=42.5, dots after). Second token is a single
    // capital letter so figure captions ('Diagram 2') can never match.
    const w2 = s.trim().match(/^[A-Z][a-z]{2,20} [A-Z]$/);
    if (w2) return { label: w2[0], unit: "", left: true };
    return null;
  }
  const label = m[1].trim();
  if (!label || (!/[A-Za-z0-9)\u03b1-\u03c9\u0391-\u03a9]$/.test(label)
      && !/\}$/.test(label)
      && !/^[A-Za-z](?:\.[A-Za-z]){1,5}\.?$/.test(label))) return null;
  return { label: `${label} =`, unit: m[2] ?? "" };
}

function planPart(
  part: Part | SubPart,
  level: number,
  assets: Map<string, Asset>,
  rects: Map<string, number[] | null>,
  fonts: Fonts,
  unitId: string,
): Block[] {
  const blocks: Block[] = [];
  // Real tab columns (measured, all five sources): part labels sit at 60.2,
  // their text tabs to 79.4 and wraps there; subpart labels at ~77.5 tab to
  // 97.8; one more level extrapolates to 116.2.
  const labelX = level === 0 ? 60.2 : level === 1 ? 77.5 : 95;
  const textX = level === 0 ? 79.4 : level === 1 ? 97.8 : 116.2;
  const maxFigH = level === 0 ? 430 : 380;
  const figW = DOT_X1 - DOT_X0;
  // QWC asterisk: the real booklet glues it to the LABEL of the flagged part
  // (measured, WPH12 2021-oct p20: "*(a)" one run at 83.23 with "(a)" landing
  // exactly on the 89.29 tab — the asterisk hangs in the gutter, the tab
  // never moves). The label string stays clean; the draw site hangs the mark.
  const qwcHere = (part as { qwc?: boolean }).qwc === true;
  const label = "label" in part && part.label ? `(${part.label})` : null;
  const figs = part.figures ?? [];

  const raw = dropMarksLines((part.lines ?? []).map((l) => scrubStem(sanitize(l))));
  // QWC gutter marker riding the first part's first line (planQuestion flags
  // the gutter for this shape) — the text keeps it no more
  if (level === 0 && unitId.endsWith("-p0") && raw.length && /^\*\d{1,2}\s+/.test(raw[0])) {
    raw[0] = raw[0].replace(/^\*\d{1,2}\s+/, "");
  }
  const tailLabels: AnsLabel[] = [];
  let end = raw.length;
  while (end > 1 && tailLabels.length < 4) {
    const cand = isLabelLine(raw[end - 1]);
    if (!cand) break;
    tailLabels.unshift(cand);
    end--;
  }
  const body = raw.slice(0, end);

  // F3: figures that introduce the part never leave the first text line —
  // they form the label run together with it (and the first stem paragraph)
  const leading = figs.filter((f) => f.position === "before" && (f.afterLine == null || f.afterLine === 0));
  const anchored = (i: number) => figs.filter((f) => f.afterLine === i && !leading.includes(f));
  const trailing = figs.filter((f) => {
    if (leading.includes(f)) return false;
    if (f.afterLine == null) return f.position !== "before";
    return f.afterLine >= end;
  });

  /* paragraph reflow (qp-plan.ts twin): join the source's visual lines back
   * into true paragraphs — paraBreaks rhythm + figure-anchor splits + D12
   * keepLines own-lines (data lines print one per line) — so this engine
   * re-wraps them at OUR column width; sentences break at word boundaries,
   * never in short ragged fragments left by the source column.
   * centeredLines mark display equations; tables are borderless cell rows
   * absorbed out of the flow. */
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
  // the (N) marks line and omits the dotted rows for that part
  const marks = part.marks ?? 0;
  const hasSubs = "subparts" in part ? (part as Part).subparts.length > 0 : false;
  const aaFigs = trailing.filter((f) => f.answerArea);
  const aaHere = aaFigs.length > 0 && marks > 0 && !hasSubs && !!label;
  const flowTrailing = aaHere ? trailing.filter((f) => !f.answerArea) : trailing;

  if (label) {
    for (const f of leading) {
      const b = figureBlock(f, assets, rects, figW, maxFigH);
      if (b) blocks.push({ ...b, run: unitId });
    }
    for (const t of leadingTables) blocks.push({ ...tableBlock(t), run: unitId });
    const firstW = Math.max(40, TEXT_RIGHT - textX);
    const words = tokenizeBold(paras[0]?.text ?? "", false);
    const firstLines = wrapRuns(words, fonts, BODY, firstW);
    blocks.push({
      kind: "partFirst", label, labelX, qwcMark: qwcHere, words, x: textX, w: firstW,
      h: Math.max(1, firstLines.length) * LH, run: unitId,
    });
    for (let p = 1; p < paras.length; p++) {
      const para = paras[p];
      for (const f of anchored(para.idx[0])) { const b = figureBlock(f, assets, rects, figW, maxFigH); if (b) blocks.push({ ...b, run: unitId }); }
      for (const t of anchoredTables(para.idx[0])) blocks.push({ ...tableBlock(t), run: unitId });
      if (para.centered) {
        blocks.push({ ...eqBlock(para.text, fonts, { paraPad: para.gap ? PARA_GAP : 0 }), run: unitId });
      } else {
        blocks.push({ ...paraBlock(para.text, textX, TEXT_RIGHT - textX, fonts, { paraPad: para.gap ? PARA_GAP : 0 }), run: unitId });
      }
    }
  } else {
    for (let p = 0; p < paras.length; p++) {
      const para = paras[p];
      for (const f of anchored(para.idx[0])) { const b = figureBlock(f, assets, rects, figW, maxFigH); if (b) blocks.push({ ...b, run: unitId }); }
      for (const t of anchoredTables(para.idx[0])) blocks.push({ ...tableBlock(t), run: unitId });
      if (para.centered) {
        blocks.push({ ...eqBlock(para.text, fonts, { paraPad: p > 0 && para.gap ? PARA_GAP : 0 }), run: unitId });
      } else {
        blocks.push({ ...paraBlock(para.text, labelX, TEXT_RIGHT - labelX, fonts, { paraPad: p > 0 && para.gap ? PARA_GAP : 0 }), run: unitId });
      }
    }
  }
  // figures attached to stripped label lines, or trailing figures, stay in the head
  for (const f of flowTrailing) {
    const b = figureBlock(f, assets, rects, figW, maxFigH);
    if (b) blocks.push({ ...b, run: unitId });
  }
  for (const t of trailingTables) blocks.push({ ...tableBlock(t), run: unitId });

  if (marks > 0 && !hasSubs) {
    // only labelled parts carry the "(N)" line — labelless (*-style) questions
    // do not print one in the reference booklet
    if (label) blocks.push({ kind: "marks", n: marks, h: 14, run: unitId });
    if (aaHere) {
      // (N) then the answer-space figure(s) — the student draws on them;
      // the real booklet sets no dotted rows for such parts
      for (const f of aaFigs) {
        const b = figureBlock(f, assets, rects, figW, maxFigH);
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
      // planners; the old "exactly 2×marks across 40+ measured questions"
      // note was the modal case mistaken for the rule — 2021-jun Q11 prints
      // three 2-mark parts with 4, 5+label and 4+label rows). The marks rule
      // is only the fallback for extractions not yet re-measured.
      const spec = answerSpaceSpec(marks, (part as Part).answerRows,
        tailLabels.length, isDrawingSpace(body));
      blocks.push({
        kind: "answer", labels: tailLabels,
        extra: spec.rows - tailLabels.length, x: labelX,
        h: answerH(spec.rows, ANS_PAD_TOP, tailLabels.length), splittable: true,
        // D13 elastic bounds re-derived from the measured space (≤2-row trim,
        // page-foot stretch; blank drawing spaces may fill the whole foot)
        minSlots: spec.minSlots,
        maxSlots: spec.maxSlots,
        // D14/D18: a part that asks for a scaled vector diagram / scale
        // drawing — or whose measured source space is ZERO rows (figure,
        // sketch, diagram paper) — prints a BLANK space: the real booklet
        // keeps drawing paper clean; the result label still sits at the foot
        blank: spec.blank,
      });
    }
  } else if (tailLabels.length) {
    blocks.push({
      kind: "answer", labels: tailLabels, extra: 0, x: labelX,
      h: answerH(tailLabels.length), splittable: false,
    });
  }

  if ("subparts" in part) {
    (part as Part).subparts.forEach((sp, si) => {
      blocks.push(...planPart(sp, level + 1, assets, rects, fonts, `${unitId}-${si}`));
    });
  }
  return blocks;
}

function planQuestion(q: Question, num: number, assets: Map<string, Asset>, rects: Map<string, number[] | null>, fonts: Fonts, optFracsByPath: Map<string, number[]> = new Map()): Block[] {
  const blocks: Block[] = [];
  let qwc = (q as any).qwc || q.parts.some((p) => (p as Part).qwc)
    || q.parts.some((p: any) => (p.subparts || []).some((sp: any) => sp.qwc));
  // The real booklets tab the question text to a FIXED stop: number at 42.5,
  // first glyph and every wrap at 60.9 — for 1- and 2-digit numbers alike
  // (measured: June 2021 'W' at 60.9, 2024-jan Q14 'A' at 60.9).
  const textX = STEM_TEXT_X;
  const stemX = textX, stemW = TEXT_RIGHT - textX, stemWrap = 60.9;   // measured wrap x
  const qId = `q${num}`;
  const figW = DOT_X1 - DOT_X0;

  let stemLines = dropMarksLines((q.stem?.lines ?? []).map((l) => scrubStem(sanitize(l))));
  let stemFigs: Array<{ path: string; rect?: number[] | null; position?: string; afterLine?: number | null; credit?: string }> = q.stem?.figures ?? [];
  // paragraph breaks: stem lines carry them directly; merged unlabeled parts
  // carry them on the part (line indices survive the tail-label strip). D12
  // flow metadata rides the same way (keepLines / centeredLines / tables).
  let paraBreaks: number[] = q.stem?.paraBreaks ?? [];
  let keepLines: number[] = q.stem?.keepLines ?? [];
  let centeredLines: number[] = q.stem?.centeredLines ?? [];
  let stemTables: StemTable[] = q.stem?.tables ?? [];

  // C4: when the cutter left the stem empty and the text sits in a single
  // unlabeled part, that part's text becomes the question stem — the number
  // rides the first line and the figures follow the text, never in front of
  // the number. The whole question then moves as one unit, like an MCQ.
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

  /* QWC asterisk: the source cutter left the gutter marker ("*15") riding the
   * first text line, so the paper printed BOTH the renumbered gutter and the
   * stale "*15". Strip it from the text and flag the question. The real
   * booklet prints the asterisk GLUED to the flagged part's label — "*(a)",
   * hanging in the gutter left of the label tab, number line clean (measured
   * WPH12 2021-oct p20; planPart hangs it). Only when NO labelled part
   * carries the flag (merged/unlabeled shapes absent from the bank) does the
   * mark fall back to the number column. */
  const QWC_MARKER = /^\*(\d{1,2})\s+(.*)$/;
  if (stemLines.length && QWC_MARKER.test(stemLines[0])) {
    stemLines = [stemLines[0].replace(QWC_MARKER, "$2"), ...stemLines.slice(1)];
    qwc = true;
  } else if (!stemLines.length && q.parts[0]?.lines?.[0] && QWC_MARKER.test(q.parts[0].lines[0])) {
    qwc = true;   // rare labelled-first-part shape — the strip happens in planPart
  }
  const qwcOnLabel = q.parts.some((p) => p.qwc && (p as Part).label)
    || q.parts.some((p: any) => (p.subparts || []).some((sp: any) => sp.qwc && sp.label));
  const numStr = qwc && !qwcOnLabel ? `*${num}` : String(num);

  /* stem paragraph reflow (qp-plan.ts twin): join the source's visual lines
   * into true paragraphs — paraBreaks rhythm + figure-anchor splits + D12
   * keepLines own-lines — so the stem re-wraps at OUR column, never in
   * ragged source-column fragments; centeredLines mark display equations */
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
  const stemFirstLines = Math.max(1, wrapRuns(stemWords, fonts, BODY, stemW).length);
  const atomic = q.type === "mcq" || merge;
  const placedFigs = new Set<object>();

  /* Shared-stem MCQs were extracted with the source numbering still riding
   * the QUESTION line ("5 Which of the following ..." after the "Questions 5
   * and 6 refer to the information below." header).  The real booklet prints
   * these as: centered bold header, context paragraphs on the full text
   * column, figures, then the question line carrying its own number.  Detect
   * the numbered tail and rebuild the block order to match. */
  const INTRO_RE = /^The information below is for use in this question\.$/;
  const QLINE_RE = /^\*?\d{1,2}\s+(.+)$/;
  let qLine: string | null = null;
  let qLineIdx = -1;
  if (q.type === "mcq" && !merge && stemLines.length > 1) {
    const m = stemLines[stemLines.length - 1].match(QLINE_RE);
    if (m) { qLine = m[1]; qLineIdx = stemLines.length - 1; }
  }

  if (qLine != null) {
    /* centered bold header, exactly like the real "Questions 5 and 6 refer to
     * the information below." (bold, centred on the text column, 2024-jun p4) */
    const hasIntro = INTRO_RE.test(stemLines[0]);
    if (hasIntro) {
      // whole line bold, like the real header (TimesNewRomanPS-Bo, 2024-jun p4)
      blocks.push({ kind: "intro", words: tokenizeBold(`**${stemLines[0]}**`, true), h: LH });
    }
    /* context paragraphs sit on the FULL text column (real: x 42.5, wrap to
     * 549–555.8 — hugging the frame, wider than question text) — joined and
     * re-wrapped like every other paragraph (indices shift by the intro slice) */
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
        const b = figureBlock(f, assets, rects, figW, 430);
        if (b) blocks.push({ ...b, glueNext: true });
      }
      for (const t of stemTables.filter((tt) => tt.afterLine === para.idx[0] + ctxStart)) {
        blocks.push({ ...tableBlock(t), glueNext: true });
      }
      if (para.centered) {
        blocks.push(eqBlock(para.text, fonts, { paraPad: para.gap ? PARA_GAP : 0 }));
      } else {
        blocks.push(paraBlock(para.text, NUM_X, CONTEXT_RIGHT - NUM_X, fonts, { paraPad: para.gap ? PARA_GAP : 0 }));
      }
    }
    /* figures anchored to the question line sit between the context and it */
    for (const f of stemFigs.filter((ff) => ff.afterLine === qLineIdx)) {
      const b = figureBlock(f, assets, rects, figW, 430);
      if (b) blocks.push({ ...b, glueNext: true });
    }
    const qWords = tokenizeBold(qLine, false);
    const qLines = Math.max(1, wrapRuns(qWords, fonts, BODY, stemW).length);
    blocks.push({
      kind: "qstem", num: numStr, numBold: true, words: qWords,
      x: stemX, wrapX: stemWrap, w: stemW, h: qLines * LH,
    });
    /* unanchored stem figures still print after the stem text (C4 order) */
    for (const f of stemFigs) {
      if (f.afterLine == null && f.position !== "before") {
        const b = figureBlock(f, assets, rects, figW, 430);
        if (b) blocks.push({ ...b, glueNext: true });
      }
    }
  } else {
    blocks.push({
      kind: "qstem", num: numStr, numBold: true, words: stemWords,
      x: stemX, wrapX: stemWrap, w: stemW, h: stemFirstLines * LH,
      glueNext: !atomic,
    });

    // figures that introduce the stem go before the number line
    for (const f of stemFigs) {
      if (f.position === "before" && (f.afterLine === 0 || (f.afterLine == null && stemLines.length <= 1))) {
        placedFigs.add(f);
        const b = figureBlock(f, assets, rects, figW, 430);
        if (b) blocks.unshift({ ...b, glueNext: !atomic });
      }
    }
    for (let p = 1; p < stemParas.length; p++) {
      const para = stemParas[p];
      for (const f of stemFigs.filter((ff) => ff.afterLine === para.idx[0])) {
        placedFigs.add(f);
        const b = figureBlock(f, assets, rects, figW, 430);
        if (b) blocks.push({ ...b, glueNext: !atomic });
      }
      for (const t of stemTables.filter((tt) => tt.afterLine === para.idx[0])) {
        blocks.push({ ...tableBlock(t), glueNext: !atomic });
      }
      if (para.centered) {
        blocks.push({ ...eqBlock(para.text, fonts, { paraPad: para.gap ? PARA_GAP : 0 }), glueNext: !atomic });
      } else {
        blocks.push(paraBlock(para.text, stemWrap, TEXT_RIGHT - stemWrap, fonts, { paraPad: para.gap ? PARA_GAP : 0 }));
      }
    }
    // figures anchored exactly one past the body are TRAILING: their anchor
    // line was either a stripped tail label (2024-oct Q11: the scaled-drawing
    // grid anchored before the 'Magnitude of resultant force =' row) or a
    // corrected diagram that follows the last stem line (2020-jan Q11: the
    // standing-wave photo). Print after the body text, before the marks
    // line, exactly where the real booklet sets them. Deeper beyond-body
    // anchors stay unplaced so the render guardrail keeps throwing on
    // silently-vanished figures.
    {
      for (const f of stemFigs) {
        if (!placedFigs.has(f) && f.afterLine != null && f.afterLine === stemLines.length) {
          placedFigs.add(f);
          const b = figureBlock(f, assets, rects, figW, 430);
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
    // the last text line, exactly like the real booklet (2020-jan Q11: the
    // (5) sits between '...would expect to obtain.' and the answer axes) —
    // labelled parts push theirs inside planPart
    if (merge && mergedMarks > 0) {
      blocks.push({ kind: "marks", n: mergedMarks, h: 14 });
    }
    // unanchored stem figures print after the stem text (C4 order rule)
    for (const f of stemFigs) {
      if (f.afterLine == null && !(f.position === "before" && stemLines.length <= 1)) {
        placedFigs.add(f);
        const b = figureBlock(f, assets, rects, figW, 430);
        if (b) blocks.push({ ...b, glueNext: !atomic });
      }
    }
  }

  if (q.type === "mcq") {
    if (q.options.length === 4) {
      // Real pitch measurements: question-line baseline → option A baseline =
      // 32–33; block entry (ctx.y) already sits 14 below that baseline, so the
      // option run starts at ctx.y + 17.  The total line rides 24 below the
      // last option baseline (2025-jun Q1: 299.6→323.6), which the natural
      // per-option pitch already provides — no extra tail.
      const linesOf = (o: Option) => wrapRuns(tokenizeBold(sanitize(o.text).replace(/^\s+/, ""), false), fonts, BODY, TEXT_RIGHT - OPT_TEXT_X).length;
      let h = 17;
      q.options.forEach((o) => { h += linesOf(o) * OPT_PITCH; });
      blocks.push({ kind: "opts", options: q.options, x: OPT_BOX_X, h });
    } else if (q.optionsFigure) {
      const a = assets.get(q.optionsFigure.path);
      if (a) {
        const orect = rects.get(q.optionsFigure.path) ?? null;
        const n = naturalSize(a, orect);
        const scale = Math.min((RIGHT - 57.5) / n.w, 300 / n.h, 1);
        // source-faithful x: the crop's checkbox column lands at the real x 60.6
        let ox = 57.5;
        if (orect && orect.length === 4) ox = orect[0];
        ox = Math.min(Math.max(ox, 42.5), TEXT_RIGHT - n.w * scale);
        // Real vertical rhythm (28 measured option-figure MCQs): the crop's ink
        // top sits ~19 below the question-line baseline (median; ctx.y entry is
        // baseline+14, hence +5) and the total line ~20 below the crop bottom.
        blocks.push({
          kind: "optsFig", path: q.optionsFigure.path, img: a.img,
          dw: n.w * scale, dh: n.h * scale, h: 5 + n.h * scale + 20,
          optFracs: optFracsByPath.get(q.optionsFigure.path), x: ox,
        });
      }
    }
    blocks.push({
      kind: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`,
      rule: true, h: 34,
    });
    return blocks.map((b) => ({ ...b, run: qId }));
  }

  if (merge) {
    // merged question: the stem + figures move as one unit (C4 order), but the
    // answer rows still flow after them so pages keep filling (F5)
    const stemCount = blocks.length;
    if (mergedMarks > 0) {
      // D15: the merged part's own measured answer space (its body became
      // the stem — answerSpaceSpec twin of qp-plan.ts planQuestion)
      const spec = answerSpaceSpec(mergedMarks,
        (first as Part | undefined)?.answerRows,
        mergedTail.length, isDrawingSpace(stemLines));
      blocks.push({
        kind: "answer", labels: mergedTail,
        extra: spec.rows - mergedTail.length, x: 60.9,
        h: answerH(spec.rows, ANS_PAD_TOP, mergedTail.length), splittable: true,
        minSlots: spec.minSlots,
        maxSlots: spec.maxSlots,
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
    blocks.push(...planPart(p, 0, assets, rects, fonts, `${qId}-p${q.parts.indexOf(p)}`));
  }
  blocks.push({
    kind: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`,
    rule: false, h: 34,   // real closure → next stem: 33.9–34.0 (all five sources)
  });

  /* Edexcel paragraph rhythm: a part-label line sits one paragraph gap
   * (24pt baseline-to-baseline, not 14) below the preceding stem/part text
   * or figure — measured on all five sources (2024-oct Q14: 515.5→539.5;
   * 2024-jun Q16: 58.0→82.2; 2025-jun Q17: photo bottom 174.5→202.2).
   * After answer rows the label keeps the answer block's own tail. */
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.kind !== "partFirst") continue;
    const prev = blocks[i - 1].kind;
    if (prev === "qstem" || prev === "para" || prev === "partFirst" || prev === "intro"
      || prev === "fig" || prev === "vecgrid") {
      b.padTop = (b.padTop ?? 0) + PARA_GAP;
      b.h += PARA_GAP;
    }
  }
  return blocks;
}

/* ------------------------------------------------------------- pagination */

function paginate(blocks: Block[], usableH: number, partFlow: PartFlow = DEFAULT_PART_FLOW): Block[][] {
  const pages: Block[][] = [];
  let cur: Block[] = [];
  let y = usableH;
  const flush = () => { if (cur.length) pages.push(cur); cur = []; y = usableH; };
  const sum = (from: number, to: number) => {
    let h = 0;
    for (let k = from; k < to; k++) h += blocks[k].h;
    return h;
  };
  /** height of the closure chain (qtotal / secTotal) that immediately follows index i */
  const closureAhead = (i: number) => {
    let h = 0, j = i + 1;
    while (j < blocks.length && (blocks[j].kind === "qtotal" || blocks[j].kind === "secTotal")) { h += blocks[j].h; j++; }
    return h;
  };
  /** what must sit below a head on the same page: two answer rows, or the next block's minimum */
  const needAfter = (j: number) => {
    const next = blocks[j];
    if (next && next.kind === "answer") {
      if (!next.splittable) return Math.min(next.h, ANS_PAD_TOP + 2 * ROW);
      // a run that ends in a figure already carries its own bottom clearance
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
      const h = sum(i, j);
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
       * insertion in paginate.ts (live canvas) — the two engines must not
       * drift. */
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
      const need = h + needAfter(j);
      if (y < need) {
        if (need <= usableH) {
          flush();
        } else {
          // a run that can never fit on a fresh page together with its
          // requirement (very tall figures + marks + two rows) flows
          // block-by-block, like the real booklet: figures keep their glue,
          // the marks line keeps its two-row rule, text paras flow
          for (; i < j; i++) {
            const blk = blocks[i];
            const nxt = blocks[i + 1];
            let blkNeed = blk.h;
            if (blk.kind === "marks" && nxt && nxt.kind === "answer") {
              blkNeed = blk.h + (nxt.splittable ? ANS_PAD_TOP + 2 * ROW : Math.min(nxt.h, ANS_PAD_TOP + 2 * ROW));
            } else if (blk.kind === "marks" && nxt && nxt.kind === "fig" && nxt.answerArea) {
              // F1 for sketch parts: the (N) line keeps its answer-space figure below
              blkNeed = blk.h + nxt.h;
            } else if (blk.kind === "fig" || blk.kind === "vecgrid" || blk.glueNext) {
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
      if (y >= b.h + reserve) { cur.push(b); y -= b.h; i++; continue; }   // fits with its closure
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
      // fewer than two rows would stay on this page — move the whole space
      if (Math.floor((y - pad) / ROW) < 2 && b.h + reserve <= usableH) {
        flush();
        cur.push(b); y -= b.h; i++; continue;
      }
      // split: rows here, labels and closure travel with the final rows (F4)
      let k = Math.floor((y - pad) / ROW);
      if (k >= slots) k = Math.max(2, slots - 2);   // rows fit but the closure does not
      if (k < 2) k = 2;                             // degenerate: split from a fresh page
      if (k < slots && slots - k < 2) k = Math.max(2, slots - 2);   // no 1-row widow
      if (k >= slots) { flush(); cur.push(b); y -= b.h; i++; continue; }
      const first: Block = { ...b, labels: [], extra: k, h: pad + k * ROW, splittable: false, padTop: pad };
      const restSlots = slots - k;
      const rest: Block = { ...b, extra: restSlots - b.labels.length, h: restSlots * ROW + (b.labels.length > 0 ? ROW_TAIL_LABEL : ROW_TAIL), splittable: false, padTop: 0 };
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
        if (next.run) { let j = i + 1; while (j < blocks.length && blocks[j].run === next.run) j++; need += sum(i + 1, j); }
        else need += next.h;
      }
      if (y < need) flush();
      cur.push(b); y -= b.h; i++; continue;
    }

    /* F4 fallback: a closure line never starts a page — carry the tail block with it */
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
   * full-page look; identical call in paginate.ts (live canvas). */
  stretchAnswerTails(pages as unknown as any[][], usableH);
  return pages;
}

/* ------------------------------------------------------------------ draw */

interface Ctx {
  doc: PDFDocument;
  page: ReturnType<PDFDocument["addPage"]>;
  y: number;                 // current baseline, top-based
  fonts: Fonts;
  /** accent furniture colour (Paper studio) — recolours the cover rules,
   *  chips and headings; defaults to the classic Quanta deep blue */
  accent: ReturnType<typeof rgb>;
  accentSoft: ReturnType<typeof rgb>;
  /** exam furniture on/off (Paper studio) — barcodes, scanner strips,
   *  binding bars, crop marks, publication codes */
  chrome: boolean;
  /** per-paper publication code (registry profile) — page barcodes + cover
   *  stamp; defaults to the classic WPH11 code for unprofiled builds */
  pubCode: string;
  /** render guardrail: collector for every drawn figure (see FigureAudit) */
  audit?: FigureAudit;
  /** run id (q1, q2...) → questionId, for audit attribution */
  runToQid?: Map<string, string>;
}

/** record a drawn figure into the audit trail (if collecting) */
function auditFigure(ctx: Ctx, kind: "fig" | "optsFig" | "vecgrid" | "ms", path: string, x: number, y: number, w: number, h: number, run?: string) {
  if (!ctx.audit) return;
  const qid = run ? ctx.runToQid?.get(run) ?? run : "ms";
  ctx.audit.figures.push({ questionId: qid, path, page: ctx.doc.getPageCount(), rect: [x, y, w, h], kind });
}

function T(
  ctx: Ctx, s: string, x: number, yBase: number, size: number,
  font: PDFFont, color: ReturnType<typeof rgb>, cs = 0,
) {
  const opts: any = { x, y: ty(yBase), size, font, color };
  if (cs) opts.characterSpacing = cs;
  ctx.page.drawText(s, opts);
}

function rightX(ctx: Ctx, s: string, size: number, font: PDFFont, end: number): number {
  return end - font.widthOfTextAtSize(s, size);
}

function centerX(ctx: Ctx, s: string, size: number, font: PDFFont, mid = PAGE_W / 2): number {
  return mid - font.widthOfTextAtSize(s, size) / 2;
}

function drawRunsAt(
  ctx: Ctx, line: Run[], x: number, yBase: number, size: number,
  color: ReturnType<typeof rgb>, boldFont?: PDFFont,
) {
  let cx = x;
  for (const r of line) {
    if (r.box) { drawBox(ctx, cx, yBase, true); cx += 12.8; continue; }
    const fs = r.sup || r.sub ? size * SCRIPT_SCALE : size;
    // top-based y grows DOWN the page: superscripts rise (negative dy), subscripts drop
    const dy = r.sup ? -size * SUP_RISE : r.sub ? size * SUB_DROP : 0;
    const f = r.fb ? ctx.fonts.fallback
      : r.b && r.i ? ctx.fonts.serifBoldItalic
      : r.b ? (boldFont ?? ctx.fonts.serifBold)
      : r.i ? ctx.fonts.serifItalic
      : ctx.fonts.serif;
    T(ctx, r.text, cx, yBase + dy, fs, f, color);
    cx += runWidth(r, ctx.fonts, size);
  }
}

/** exam checkbox: light-filled square sitting on the baseline; crossed variant for instructions */
function drawBox(ctx: Ctx, x: number, yBase: number, crossed: boolean) {
  const s = 8.8;
  const y = ty(yBase - 0.3);
  ctx.page.drawRectangle({ x, y, width: s, height: s, color: BOXFILL, borderColor: BLACK, borderWidth: 0.5 });
  if (crossed) {
    ctx.page.drawLine({ start: { x: x + 1, y: y + 1 }, end: { x: x + s - 1, y: y + s - 1 }, thickness: 0.8, color: BLACK });
    ctx.page.drawLine({ start: { x: x + 1, y: y + s - 1 }, end: { x: x + s - 1, y: y + 1 }, thickness: 0.8, color: BLACK });
  }
}

/**
 * Answer-space rule: the original booklets print rows of 6pt period glyphs
 * (243 dots spanning 42.5→552.8, advance ≈2.1pt, ink colour).  We reproduce
 * that with a raw text object carrying a real Tc (character-spacing) operator:
 * pdf-lib 1.17.1's drawText silently IGNORES its characterSpacing option, which
 * left the dots advancing only the glyph width (1.3pt) — the rows stopped at
 * x≈357, barely two-thirds across the page.
 */
function drawDots(ctx: Ctx, x0: number, x1: number, yBase: number, dy = 2.1) {
  if (x1 - x0 < 3) return;
  const n = Math.max(3, Math.floor((x1 - x0) / DOT_ADV));
  const font = ctx.fonts.serif;
  const fontKey = ctx.page.node.newFontDictionary(font.name, font.ref);
  const tc = DOT_ADV - font.widthOfTextAtSize(".", DOT_SIZE);
  // q/Q + the explicit reset: Tc is TEXT STATE — it survives ET (BT/ET only
  // reset the text matrix), so an unreset Tc would widen every glyph drawn
  // later on the page (the leaked +0.75pt/char showed up in the photo credits)
  ctx.page.pushOperators(
    pushGraphicsState(),
    beginText(),
    setFontAndSize(fontKey, DOT_SIZE),
    setFillingRgbColor(INK.red, INK.green, INK.blue),
    setCharacterSpacing(tc),
    moveText(x0, ty(yBase + dy)),
    showText(font.encodeText(".".repeat(n))),
    setCharacterSpacing(0),
    endText(),
    popGraphicsState(),
  );
}

function roundRectPath(x: number, yTop: number, w: number, h: number, r: number): string {
  return `M ${x + r} ${yTop} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${yTop + r} V ${yTop + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${yTop + h} H ${x + r} A ${r} ${r} 0 0 1 ${x} ${yTop + h - r} V ${yTop + r} A ${r} ${r} 0 0 1 ${x + r} ${yTop} Z`;
}

function roundRect(ctx: Ctx, x: number, yTop: number, w: number, h: number, r: number, borderWidth: number, borderColor: ReturnType<typeof rgb>, fill?: ReturnType<typeof rgb>) {
  ctx.page.drawSvgPath(roundRectPath(x, yTop, w, h, r), {
    x: 0, y: PAGE_H, borderColor, borderWidth, color: fill,
  } as any);
}

/* ------------------------------------------------------- page decorations */

/**
 * Print crop mark: hairline cross with a small gap at the crossing,
 * arms ~15pt, 0.5pt — measured from the original (doubled 0.5pt hairlines).
 */
function cropMark(ctx: Ctx, cx: "left" | "right", cy: "top" | "bottom") {
  const arm = 14.2;                              // inward arm length (measured 14.2)
  const ex = cx === "right" ? PAGE_W : 0;        // page edge x
  const ey = cy === "top" ? 0 : PAGE_H;          // page edge y
  const yLine = cy === "top" ? 0.2 : PAGE_H - 0.29;   // horizontal arm sits 0.2 inside the edge
  const dirIn = cx === "right" ? -1 : 1;
  const dirYIn = cy === "top" ? 1 : -1;
  // horizontal hairline (0.5pt), inward arm with ~1.2pt gap at the crossing;
  // the outward arm runs off-page and is clipped
  ctx.page.drawLine({
    start: { x: ex + dirIn * 1.2, y: ty(yLine) },
    end: { x: ex + dirIn * (1.2 + arm), y: ty(yLine) },
    thickness: 0.5, color: BLACK,
  });
  ctx.page.drawLine({
    start: { x: ex - dirIn * 1.2, y: ty(yLine) },
    end: { x: ex - dirIn * (1.2 + arm), y: ty(yLine) },
    thickness: 0.5, color: BLACK,
  });
  // vertical arm: DOUBLED 0.5pt hairlines straddling the page edge (measured
  // x = edge−0.28 / edge+0.22), inward 14.2pt with a 1.0pt gap at the crossing
  for (const dx of [-0.28, 0.22]) {
    const xv = ex + dx;
    ctx.page.drawLine({
      start: { x: xv, y: ty(ey + dirYIn * 1.2) },
      end: { x: xv, y: ty(ey + dirYIn * 15.4) },
      thickness: 0.5, color: BLACK,
    });
  }
}

/* ---------------------------------------------------- Code 39 (phase 3 F2)
 * The real booklet prints its footer code with the BarCode39cHR font — a
 * genuine Code 39 symbology.  Measured from the June 2021 vectors: narrow
 * ≈1.0pt, wide ≈3.1pt, inter-character gap = narrow, bars 20.4pt tall
 * (41.3pt on the cover), human-readable digits spread beneath at pitch
 * width/(n+2).  Encoding per ISO/IEC 16388: nine elements per character
 * (5 bars, 4 spaces), exactly three wide; digits carry their wide space in
 * position 2, letters position 1/3/4 by group, start/stop '*' has bars
 * N N W W N and space position 1 wide. */
type C39Pattern = { bars: number[]; spaces: number[] };   // widths per element
const C39_BAR_VAL: Record<number, number[]> = {           // wide-bar positions by 1..10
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
function c39Char(ch: string): C39Pattern {
  if (ch === "*") return { bars: c39Bars(10), spaces: c39Spaces(1) };      // start/stop
  if (ch >= "0" && ch <= "9") return { bars: c39Bars(ch === "0" ? 10 : Number(ch)), spaces: c39Spaces(2) };
  const c = ch.charCodeAt(0) - 64;                                        // A=1..Z=26
  if (c >= 1 && c <= 26) {
    const checksum = c + 9;                                               // A=10..Z=35
    const group = checksum <= 19 ? 3 : checksum <= 29 ? 4 : 1;            // wide-space position
    return { bars: c39Bars(((checksum - 10) % 10) + 1), spaces: c39Spaces(group) };
  }
  if (ch === "-") return { bars: c39Bars(1).map(() => C39_N), spaces: c39Spaces(2) };
  throw new Error(`Code 39: unsupported character ${ch}`);
}
/** Code 39 bar sequence for a payload (start/stop added); returns run widths, bars first */
function c39Runs(payload: string): { runs: number[]; total: number } {
  const seq: number[] = [];
  const chars = [...`*${payload}*`];
  chars.forEach((ch, i) => {
    const p = c39Char(ch);
    for (let k = 0; k < 5; k++) {
      seq.push(p.bars[k]);
      if (k < 4) seq.push(p.spaces[k]);
    }
    if (i < chars.length - 1) seq.push(C39_N);                            // inter-character gap
  });
  return { runs: seq, total: seq.reduce((a, b) => a + b, 0) };
}
/** draw a Code 39 barcode with human-readable digits spread beneath (F2) */
function drawCode39(
  ctx: Ctx, code: string, xc: number, barsYTop: number, barsH: number,
  digitBase: number, digitSize: number,
) {
  const { runs, total } = c39Runs(code);
  let x = xc - total / 2;
  for (let i = 0; i < runs.length; i += 2) {
    const w = runs[i];
    if (x + w > xc + total / 2 + 0.01) break;
    ctx.page.drawRectangle({ x, y: ty(barsYTop + barsH), width: w, height: barsH, color: INK });
    x += w + runs[i + 1];
  }
  // digits: one label per payload character, evenly spread, centred under the bars
  const chars = [...code];
  const pitch = total / (chars.length + 2);
  chars.forEach((ch, i) => {
    const cx = xc - total / 2 + (i + 1.55) * pitch;
    T(ctx, ch, cx - ctx.fonts.carlito.widthOfTextAtSize(ch, digitSize) / 2, digitBase, digitSize, ctx.fonts.carlito, INK);
  });
}

/** all booklet furniture on a question page: frame, strip, bars, marks, footer */
function decorateQPPage(ctx: Ctx, pageNum: number, turnOver: boolean, optRows: number[] = []) {
  // frame — rounded corners (real radius 8.5) at the measured 2.0 stroke
  roundRect(ctx, FRAME.x0, FRAME.y0, FRAME.x1 - FRAME.x0, FRAME.y1 - FRAME.y0, FRAME.r, 2.0, FRAME_C);
  const even = pageNum % 2 === 0;
  /* exam furniture (Paper studio): scanner strips + binding bars + crop
   * marks + Code 39 barcode vanish when chrome is off — a clean school-mock
   * page keeps only the frame, the page number and Turn over */
  if (ctx.chrome) {
    drawStripBand(ctx, even);
    // "DO NOT WRITE IN THIS AREA" grey text inside the band — cap height 8.4pt
    // (ink 574.0→582.4 in the original), i.e. ~12.8pt Carlito Bold
    const stripX = even ? 582.4 : 21.2;
    const label = "DO NOT WRITE IN THIS AREA";
    const stripTop = 92, stripBot = 737;
    const segH = (stripBot - stripTop - 40) / 3;
    for (let k = 0; k < 3; k++) {
      const yBase = stripBot - 14 - k * segH;
      ctx.page.drawText(label, {
        x: stripX, y: ty(yBase), size: 12.8, font: ctx.fonts.carlitoBold,
        color: STRIP_C, rotate: { type: "degrees", angle: 90 } as any,
      });
    }
    // binding bars on the spine edge (mirrored by parity): corner bars on every
    // page + one scanner bar per MCQ option row (aligned to the option baseline)
    const barSide = even ? "left" : "right";
    for (const yb of BAR_Y) {
      ctx.page.drawRectangle({
        x: barSide === "left" ? 0 : PAGE_W - 26.5, y: ty(yb + BAR_H), width: 26.5, height: BAR_H, color: BLACK,
      });
    }
    for (const yy of optRows) {
      ctx.page.drawRectangle({
        x: barSide === "left" ? -28.3 : PAGE_W - 26.5, y: ty(yy - 3.2), width: 54.8, height: BAR_H, color: BLACK,
      });
    }
    cropMark(ctx, even ? "right" : "left", "top");
    cropMark(ctx, even ? "right" : "left", "bottom");
  }
  // footer: page number (Myriad Bold 10 in the original; mirrored by parity),
  // centred Code 39 barcode with the digit line beneath, "Turn over ►" on odd pages
  const pn = String(pageNum);
  if (even) T(ctx, pn, 52.1, 808.4, 10, ctx.fonts.carlitoBold, BLACK);
  else T(ctx, pn, rightX(ctx, pn, 10, ctx.fonts.carlitoBold, 546), 808.9, 10, ctx.fonts.carlitoBold, BLACK);
  if (ctx.chrome) drawCode39(ctx, `${ctx.pubCode}0${pageNum}28`, PAGE_W / 2, BARS_Y, BARS_H, BARS_DIGIT_BASE, BARS_DIGIT_SIZE);
  if (turnOver) {
    const t = "Turn over";
    const f = ctx.fonts.carlitoBoldItalic;
    const tx = rightX(ctx, t, 12, f, 550.8);
    T(ctx, t, tx, 827.9, 12, f, BLACK);
    ctx.page.drawSvgPath("M 0 0 L 0 8.1 L 7 4.05 Z", { x: 552.3, y: ty(820.1), color: FRAME_C } as any);
  }
}

/** diamond-lattice crosshatch band behind the strip text (phase 3 F3).
 * Two families of 45° hairlines clipped to the band rectangle. */
function drawStripBand(ctx: Ctx, even: boolean) {
  const { y0, y1, pitch, phase, lw } = STRIP_BAND;
  const { x0, x1 } = even ? STRIP_BAND.even : STRIP_BAND.odd;
  const w = x1 - x0;
  const segs: string[] = [];
  const clip = (xa: number, ya: number, xb: number, yb: number) => {
    // segment (xa,ya)-(xb,yb) clipped to y in [y0,y1] (top-based, y grows down)
    const dy = yb - ya, dx = xb - xa;
    let t0 = 0, t1 = 1;
    if (dy !== 0) {
      let ta = (y0 - ya) / dy, tb = (y1 - ya) / dy;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    }
    if (t0 > t1) return null;
    return [xa + dx * t0, ya + dy * t0, xa + dx * t1, ya + dy * t1];
  };
  // family ↘ : left-edge intercepts every pitch; family ↗ offset by the measured
  // phase so a horizontal scanline crosses the pairs 1.05 / 2.79 apart, as in the
  // real booklet's pattern fill
  for (let y = y0 - w; y < y1 + w; y += pitch) {
    const c = clip(x0, y, x1, y + w);
    if (c) segs.push(`M ${c[0].toFixed(2)} ${c[1].toFixed(2)} L ${c[2].toFixed(2)} ${c[3].toFixed(2)}`);
  }
  for (let y = y0 - w + phase; y < y1 + w; y += pitch) {
    const c = clip(x0, y + w, x1, y);
    if (c) segs.push(`M ${c[0].toFixed(2)} ${c[1].toFixed(2)} L ${c[2].toFixed(2)} ${c[3].toFixed(2)}`);
  }
  ctx.page.drawSvgPath(segs.join(" "), {
    x: 0, y: PAGE_H, borderColor: LATTICE_C, borderWidth: lw,
  } as any);
}

/* ---------------------------------------------------------- QP rendering */

function renderQPBlocks(ctx: Ctx, blocks: Block[], optRows: number[] = []) {
  for (const b of blocks) {
    switch (b.kind) {
      case "secHead": {
        T(ctx, b.title, centerX(ctx, b.title, BODY, ctx.fonts.serifBold), ctx.y, BODY, ctx.fonts.serifBold, INK);
        T(ctx, b.sub, centerX(ctx, b.sub, BODY, ctx.fonts.serifBold), ctx.y + 24, BODY, ctx.fonts.serifBold, INK);
        ctx.y += b.h;
        break;
      }
      case "instr": {
        const lines = wrapRuns(b.words, ctx.fonts, BODY, 508);
        let yy = ctx.y + 4;                        // measured: sub baseline +24
        for (const line of lines) {
          // real block: LEFT-aligned at 44.8, whole paragraph bold (jan-2023 /
          // jun-2022 / jan-2024 / jun-2025 p2; only the 2021 template centred it)
          drawRunsAt(ctx, line, 44.8, yy, BODY, INK);
          yy += 14;                                // measured 14pt leading
        }
        ctx.y += b.h;
        break;
      }
      case "intro": {
        // shared-stem header — centred bold, like the real "Questions 5 and 6
        // refer to the information below." (2024-jun p4: bold, centred on the
        // text column)
        const lines = wrapRuns(b.words, ctx.fonts, BODY, TEXT_RIGHT - NUM_X);
        let yy = ctx.y;
        for (const line of lines) {
          const w = line.reduce((a, r) => a + runWidth(r, ctx.fonts, BODY), 0);
          drawRunsAt(ctx, line, (PAGE_W - w) / 2, yy, BODY, INK, ctx.fonts.serifBold);
          yy += LH;
        }
        ctx.y += b.h;
        break;
      }
      case "qstem": {
        T(ctx, b.num, NUM_X, ctx.y, BODY, b.numBold ? ctx.fonts.serifBold : ctx.fonts.serif, INK);
        const lines = wrapRuns(b.words, ctx.fonts, BODY, b.w);
        if (lines.length) {
          drawRunsAt(ctx, lines[0], b.x, ctx.y, BODY, INK);
          for (const line of lines.slice(1)) {
            ctx.y += LH;
            drawRunsAt(ctx, line, b.wrapX, ctx.y, BODY, INK);
          }
        }
        // exit = entry + h (the next block's first baseline): the loop already
        // advanced (lines-1) x LH, so only the remainder of h is added —
        // multi-line stems used to double-count (n-1) x LH, pushing everything
        // after them 14/28pt down and diverging from the live paper + real booklets
        ctx.y += b.h - Math.max(0, lines.length - 1) * LH;
        break;
      }
      case "partFirst": {
        const pad = b.padTop ?? 0;
        ctx.y += pad;               // paragraph gap above the label line
        if (b.qwcMark) {
          // asterisk right edge lands exactly on the label tab (booklet:
          // "*(a)" glued, "(a)" still on the 89.29 tab → engine labelX)
          const aw = runWidth({ text: "*", sup: false, sub: false, fb: false }, ctx.fonts, BODY);
          T(ctx, "*", b.labelX - aw, ctx.y, BODY, ctx.fonts.serif, INK);
        }
        T(ctx, b.label, b.labelX, ctx.y, BODY, ctx.fonts.serif, INK);
        const lines = wrapRuns(b.words, ctx.fonts, BODY, b.w);
        if (lines.length) {
          drawRunsAt(ctx, lines[0], b.x, ctx.y, BODY, INK);
          for (const line of lines.slice(1)) {
            ctx.y += LH;
            drawRunsAt(ctx, line, b.x, ctx.y, BODY, INK);
          }
        }
        // exit = entry + h (the next block's first baseline): the loop already
        // advanced (lines-1) x LH — multi-line part labels used to double-count
        // (n-1) x LH on top of the pad, drifting from the live paper + booklets
        ctx.y += b.h - pad - Math.max(0, lines.length - 1) * LH;
        break;
      }
      case "para": {
        const f = fontOf(ctx.fonts, b.font);
        const lines = wrapRuns(b.words, ctx.fonts, b.size, b.w);
        ctx.y += b.paraPad ?? 0;          // paragraph gap: 24pt baseline rhythm
        for (const line of lines) {
          if (b.centered) {
            // D12: display equations centred on the answer band — centre each
            // wrapped line on the block's own column
            const w = line.reduce((a, r) => a + runWidth(r, ctx.fonts, b.size), 0);
            drawRunsAt(ctx, line, b.x + Math.max(0, (b.w - w) / 2), ctx.y, b.size, INK, f);
          } else {
            drawRunsAt(ctx, line, b.x, ctx.y, b.size, INK, f);
          }
          ctx.y += b.lh;
        }
        ctx.y += b.h - (b.paraPad ?? 0) - lines.length * b.lh;
        break;
      }
      case "cells": {
        // D12: borderless two-column property rows — each cell at the source
        // paper's own x position, 12pt serif on the measured row pitch; cells
        // carry ^{sup} markers so they render through the run pipeline
        for (let ri = 0; ri < b.table.rows.length; ri++) {
          const yy = ctx.y + ri * b.table.rowPitch + (b.table.rowPitch - LH) / 2;
          for (const cell of b.table.rows[ri]) {
            const words = tokenizeBold(sanitize(cell.text), false);
            const [line] = wrapRuns(words, ctx.fonts, BODY, TEXT_RIGHT - cell.x);
            if (line) drawRunsAt(ctx, line, cell.x, yy, BODY, INK);
          }
        }
        ctx.y += b.h;
        break;
      }
      case "fig": {
        ctx.page.drawImage(b.img, { x: b.x, y: ty(ctx.y + FIG_PAD_TOP + b.dh), width: b.dw, height: b.dh });
        auditFigure(ctx, "fig", b.path, b.x, ctx.y + FIG_PAD_TOP, b.dw, b.dh, (b as Block).run);
        if (b.credit) {
          // photo credit: 10pt serif, right-aligned at the measured stop, 16.2pt below the image
          T(ctx, b.credit, rightX(ctx, b.credit, 10, ctx.fonts.serif, CREDIT_RIGHT),
            ctx.y + FIG_PAD_TOP + b.dh + (CREDIT_RISE - 2), 10, ctx.fonts.serif, INK);
        }
        ctx.y += b.h;
        break;
      }
      case "vecgrid": {
        // scaled-drawing lattice redrawn as vectors (phase 4)
        const g = b.spec;
        const nCols = Math.round(g.w / g.pitch);
        const nRows = Math.round(g.h / g.pitch);
        const top = ctx.y + FIG_PAD_TOP;
        for (let c = 0; c <= nCols; c++) {
          const x = b.x + c * g.pitch;
          const lw = c === 0 || c === nCols ? g.border : c % g.majorEvery === 0 ? g.major : g.minor;
          ctx.page.drawLine({ start: { x, y: ty(top) }, end: { x, y: ty(top + g.h) }, thickness: lw, color: rgb(g.grey, g.grey, g.grey + 0.005) });
        }
        for (let r = 0; r <= nRows; r++) {
          const y = top + r * g.pitch;
          const lw = r === 0 || r === nRows ? g.border : r % g.majorEvery === 0 ? g.major : g.minor;
          ctx.page.drawLine({ start: { x: b.x, y: ty(y) }, end: { x: b.x + g.w, y: ty(y) }, thickness: lw, color: rgb(g.grey, g.grey, g.grey + 0.005) });
        }
        auditFigure(ctx, "vecgrid", b.path, b.x, top, g.w, g.h, (b as Block).run);
        ctx.y += b.h;
        break;
      }
      case "opts": {
        let yy = ctx.y + 17;                       // question-line baseline +31 (real median 31.0)
        const n = b.options.length;
        b.options.forEach((o, k) => {
          const lines = wrapRuns(tokenizeBold(sanitize(o.text).replace(/^\s+/, ""), false), ctx.fonts, BODY, TEXT_RIGHT - OPT_TEXT_X);
          drawBox(ctx, OPT_BOX_X, yy, false);
          optRows.push(yy);                        // phase 3: scanner bar beside every option row
          T(ctx, o.letter, OPT_LETTER_X, yy, BODY, ctx.fonts.serifBold, INK);
          lines.forEach((line, li) => {
            drawRunsAt(ctx, line, OPT_TEXT_X, yy + li * LH, BODY, INK);
          });
          yy += lines.length * OPT_PITCH;          // measured: pitch 24 per option line
        });
        ctx.y += b.h;
        break;
      }
      case "optsFig": {
        ctx.page.drawImage(b.img, { x: b.x, y: ty(ctx.y + 5 + b.dh), width: b.dw, height: b.dh });
        auditFigure(ctx, "optsFig", b.path, b.x, ctx.y + 5, b.dw, b.dh, (b as Block).run);
        // scanner bars ride the option rows INSIDE the crop (fractions measured
        // from the crop's checkbox ink); baseline = row bottom + 0.3pt
        for (const fr of b.optFracs ?? []) optRows.push(ctx.y + 5 + fr * b.dh + 0.3);
        ctx.y += b.h;
        break;
      }
      case "marks": {
        const s = `(${b.n})`;
        T(ctx, s, rightX(ctx, s, BODY, ctx.fonts.serifBold, RIGHT), ctx.y, BODY, ctx.fonts.serifBold, INK);
        ctx.y += b.h;
        break;
      }
      case "answer": {
        const totalRows = b.labels.length + b.extra;
        let yy = ctx.y + (b.padTop ?? ANS_PAD_TOP);   // continuation fragments start rows at the page top
        for (let i = 0; i < totalRows; i++) {
          const lab = i >= b.extra ? b.labels[i - b.extra] : null;   // label row sits LAST, as in real papers
          if (lab) {
            // D19: labels may carry '_{…}'/'^{…}' script markup ('v_{p} =',
            // 'θ_{2} =') — draw them as runs (drawRunsAt parses the markup)
            // instead of raw text, and measure the run width for the
            // right-anchor exactly as the real booklet's result labels do.
            const labLine = tokenizeBold(lab.label, false).flat();
            const lw = labLine.reduce((a, r) => a + runWidth(r, ctx.fonts, BODY), 0);
            if (lab.left) {
              // D20 WORD labels ('Position A', 'Advantage'): the real booklet
              // prints them LEFT at the answer gutter — 'Position A' x0=42.5
              // (= DOT_X0, wph12-2021-jan p8), 'Advantage' x0=42.4
              // (wph01-2018-jan p11) — with the dotted row continuing to the
              // right edge, not the right-anchored 'X =' result-label shape.
              drawRunsAt(ctx, labLine, DOT_X0, yy, BODY, INK);
              drawDots(ctx, DOT_X0 + lw + 2.6, DOT_X1, yy, 0);
            } else {
              // real result labels END at RIGHT − 60.9 = 449.3 ('Horizontal
              // distance =' 330.6→449.3, 'Viscosity of liquid =', 'Stiffness =' —
              // all five sources; the old −70 sat them 9pt too far left)
              const lx = Math.max(b.x + 16, RIGHT - lw - 60.9);
              drawRunsAt(ctx, labLine, lx, yy, BODY, INK);
              const uw = lab.unit ? ctx.fonts.serif.widthOfTextAtSize(lab.unit, BODY) : 0;
              // label-row dots sit ON the label baseline (36 measured real rows,
              // all Δ=0.0) — not 2.1pt low like bare answer rows
              drawDots(ctx, lx + lw + 2.6, lab.unit ? DOT_X1 - uw - 5 : DOT_X1, yy, 0);   // measured: dots to 552.8
              if (lab.unit) T(ctx, lab.unit, DOT_X1 - uw, yy, BODY, ctx.fonts.serif, INK);
            }
          } else if (!b.blank) {
            // D14: a drawing part's space is BLANK — the real booklet keeps
            // the paper clean for ruler-and-protractor work (P70968A p18);
            // only the foot label's own dotted segment prints
            drawDots(ctx, DOT_X0, DOT_X1, yy);
          }
          yy += ROW;
        }
        ctx.y += b.h;
        break;
      }
      case "qtotal": {
        T(ctx, b.text, rightX(ctx, b.text, BODY, ctx.fonts.serifBold, RIGHT), ctx.y, BODY, ctx.fonts.serifBold, INK);
        if (b.rule) {
          ctx.page.drawLine({ start: { x: RULE_X0, y: ty(ctx.y + 3.3) }, end: { x: RULE_X1, y: ty(ctx.y + 3.3) }, thickness: 0.9, color: RULE_C });
        }
        ctx.y += b.h;
        break;
      }
      case "secTotal": {
        T(ctx, b.text, rightX(ctx, b.text, BODY, ctx.fonts.serifBold, RIGHT), ctx.y, BODY, ctx.fonts.serifBold, INK);
        ctx.y += b.h;
        break;
      }
    }
  }
}

/* ------------------------------------------------------------- QP cover */

function minutesLabel(totalMarks: number, minutesPerMark: number): string {
  const m = Math.max(10, Math.round((totalMarks * minutesPerMark) / 5) * 5);
  const h = Math.floor(m / 60), rem = m % 60;
  const hh = h > 0 ? `${h} hour${h > 1 ? "s" : ""}` : "";
  return [hh, rem > 0 ? `${rem} minutes` : ""].filter(Boolean).join(" ").trim() || `${m} minutes`;
}

const COVER_INSTR: string[] = [
  "Use **black** ink or ball-point pen.",
  "**Fill in the boxes** at the top of this page with your name, centre number and candidate number.",
  "Answer **all** questions.",
  "Answer the questions in the spaces provided \u2013 *there may be more space than you need*.",
  "**Show all your working** in calculations and include units where appropriate.",
];
const COVER_INFO = (total: number, formulaSheet: string | null): string[] => {
  const rows = [
    `The total mark for this paper is ${total}.`,
    "The marks for **each** question are shown in brackets \u2013 *use this as a guide as to how much time to spend on each question*.",
    "Questions marked with an **asterisk** (\\*) award marks for logical structure and sustained lines of reasoning.",
    "You must have a **scientific calculator**.",
  ];
  if (formulaSheet) rows.push("The list of data, formulae and relationships is printed at the end of this booklet.");
  return rows;
};
const COVER_ADVICE: string[] = [
  "Read each question carefully before you start to answer it.",
  "Try to answer every question.",
  "Check your answers if you have time at the end.",
  "Good luck with your examination.",
];

/* Quanta cover palette — own identity, not a Pearson replica */
const ACCENT = rgb(0.114, 0.227, 0.373);       // Quanta deep blue #1D3A5F
const ACCENT_SOFT = rgb(0.929, 0.945, 0.965);  // #EDF1F6
const CHIP_FILL = rgb(0.953, 0.960, 0.972);
const LINE_SOFT = rgb(0.80, 0.83, 0.87);
const MUTED_C = rgb(0.42, 0.45, 0.50);

/** one write-line (candidate details) */
function coverWriteLine(ctx: Ctx, x0: number, x1: number, y: number) {
  ctx.page.drawLine({ start: { x: x0, y: ty(y) }, end: { x: x1, y: ty(y) }, thickness: 0.9, color: LINE_SOFT });
}

/** a row of digit boxes (centre / candidate number) */
function coverDigitBoxes(ctx: Ctx, x: number, yTop: number, n: number, w: number, h: number, gap: number) {
  for (let i = 0; i < n; i++) {
    roundRect(ctx, x + i * (w + gap), yTop, w, h, 5, 1.1, GRAY6, rgb(1, 1, 1));
  }
}

/** section header: bold accent title + hairline running to the right edge */
function coverSection(ctx: Ctx, title: string, y: number) {
  const carB = ctx.fonts.carlitoBold;
  T(ctx, title, 42.5, y, 12.5, carB, ctx.accent);
  const w = carB.widthOfTextAtSize(title, 12.5);
  ctx.page.drawLine({ start: { x: 42.5 + w + 10, y: ty(y - 4.2) }, end: { x: DOT_X1, y: ty(y - 4.2) }, thickness: 0.7, color: LINE_SOFT });
}

/** bullet list at 12pt Carlito; returns the next free baseline */
function coverBullets(ctx: Ctx, bullets: string[], y: number): number {
  const car = ctx.fonts.carlito, carB = ctx.fonts.carlitoBold, carI = ctx.fonts.carlitoItalic;
  for (const b of bullets) {
    // wrap with the Carlito faces that draw this bullet (12pt) — serif fitting
    // used to overflow toward the frame on long guidance lines
    const lines = wrapRuns(coverRuns(b), ctx.fonts, 12, DOT_X1 - 58,
      { reg: car, bold: carB, italic: carI, boldItalic: ctx.fonts.carlitoBoldItalic, fb: ctx.fonts.fallback });
    // dot centred on the line's optical middle (≈3.4pt above the baseline) —
    // the old +1.6 hung every dot at the baseline, visibly low
    ctx.page.drawCircle({ x: 49, y: ty(y - 3.4), size: 3.3, color: ctx.accent });
    lines.forEach((line, li) => {
      let cx = 58;
      for (const r of line) {
        const fs = r.sup || r.sub ? 12 * SCRIPT_SCALE : 12;
        const dy = r.sup ? -12 * SUP_RISE : r.sub ? 12 * SUB_DROP : 0;
        const f = r.fb ? ctx.fonts.fallback : r.b ? carB : r.i ? carI : car;
        T(ctx, r.text, cx, y + li * 13.6 + dy, fs, f, INK);
        cx += (r.fb ? ctx.fonts.fallback : r.b ? carB : r.i ? carI : car).widthOfTextAtSize(r.text, fs);
      }
    });
    y += lines.length * 13.6 + 5;
  }
  return y;
}

/** cover bullet tokenizer: **bold** and *italic* runs over the shared script pipeline.
 * A literal asterisk is written as the escape sequence \* so it survives the
 * italic-marker split ("asterisk (*)" must keep its glyph). */
function coverRuns(text: string): Run[][] {
  const ESC = "\uE000";                                  // private-use placeholder for a literal '*'
  const src = text.replace(/\\\*/g, ESC);
  const segsRaw: Array<{ t: string; b: boolean; i: boolean }> = [];
  const boldParts = src.split("**");
  boldParts.forEach((p, i) => {
    if (!p) return;
    if (i % 2 === 1) segsRaw.push({ t: p.replace(ESC, "*"), b: true, i: false });
    else {
      const itParts = p.split("*");
      itParts.forEach((q, j) => { if (q) segsRaw.push({ t: q.replace(ESC, "*"), b: false, i: j % 2 === 1 }); });
    }
  });
  const words: Run[][] = [];
  let cur: Run[] = [];
  const flushWord = () => { if (cur.length) { words.push(cur); cur = []; } };
  const flushSpace = () => { flushWord(); words.push([{ text: " ", sup: false, sub: false, fb: false }]); };
  for (const s of segsRaw) {
    for (const seg of parseSegments(s.t)) {
      for (const p of seg.text.split(/(\s+)/)) {
        if (!p) continue;
        if (/^\s+$/.test(p)) flushSpace();
        else cur.push({ text: p, sup: seg.sup, sub: seg.sub, fb: needsFallback(p), b: s.b, i: s.i });
      }
    }
  }
  flushWord();
  return words;
}

function drawCoverQp(ctx: Ctx, profile: PaperProfile, totalMarks: number, orgName: string, settings: PaperSettings) {
  if (ctx.chrome) {
    cropMark(ctx, "left", "top");
    cropMark(ctx, "left", "bottom");
    for (const yb of BAR_Y) {
      ctx.page.drawRectangle({ x: PAGE_W - 26.5, y: ty(yb + BAR_H), width: 26.5, height: BAR_H, color: BLACK });
    }
  }
  const car = ctx.fonts.carlito, carB = ctx.fonts.carlitoBold, carBI = ctx.fonts.carlitoBoldItalic;
  const WHITE = rgb(1, 1, 1);

  /* ── header band: institution name left (blank unless the user sets one —
     no branding of our own on the paper), publication code right ── */
  if (orgName) {
    const orgW = (s: number) => carB.widthOfTextAtSize(orgName, s) + 2.6 * Math.max(0, orgName.length - 1);
    let os = 16;
    while (orgW(os) > 320 && os > 8) os -= 0.5;
    T(ctx, orgName, 42.5, 52.5, os, carB, INK, 2.6);
    // sub-line (Paper studio) — sits between the name and the closing rule
    if (settings.orgSub) T(ctx, settings.orgSub, 42.5, 64.5, 7.5, car, MUTED_C, 1.2);
  }
  T(ctx, "TOPICAL PRACTICE PAPER", 552.8 - carB.widthOfTextAtSize("TOPICAL PRACTICE PAPER", 7.5) + 1.5, 39.5, 7.5, carB, MUTED_C, 1.6);
  if (ctx.chrome) T(ctx, ctx.pubCode, rightX(ctx, ctx.pubCode, 11, car, 552.8), 53.5, 11, car, MUTED_C);
  // two-tone rule closing the header
  ctx.page.drawRectangle({ x: 42.5, y: ty(76.6), width: 108, height: 2.6, color: ctx.accent });
  ctx.page.drawRectangle({ x: 154.5, y: ty(76.1), width: 552.8 - 154.5, height: 0.7, color: LINE_SOFT });

  /* ── candidate details panel ── */
  roundRect(ctx, 42.5, 86, 552.8 - 42.5, 208 - 86, 10, 1.3, GRAY6, WHITE);
  T(ctx, "CANDIDATE DETAILS", 58, 104, 7.5, carB, MUTED_C, 1.6);
  // row 1 — surname + centre number
  T(ctx, "Surname", 58, 126, 9, car, MUTED_C);
  coverWriteLine(ctx, 58, 300, 150);
  T(ctx, "Centre number", 368, 126, 9, car, MUTED_C);
  coverDigitBoxes(ctx, 368, 130, 4, 34, 30, 8);
  // row 2 — other names + candidate number
  T(ctx, "Other names", 58, 170, 9, car, MUTED_C);
  coverWriteLine(ctx, 58, 300, 194);
  T(ctx, "Candidate number", 368, 170, 9, car, MUTED_C);
  coverDigitBoxes(ctx, 368, 174, 4, 34, 30, 8);

  /* ── title block — the studio's cover title override shrinks to fit ── */
  ctx.page.drawRectangle({ x: 42.5, y: ty(228), width: 30, height: 4, color: ctx.accent });
  const titleText = settings.coverTitle || profile.subjectDisplay;
  let titleSize = 32;
  while (carB.widthOfTextAtSize(titleText, titleSize) > 470 && titleSize > 18) titleSize -= 1;
  T(ctx, titleText, 42.5, 262, titleSize, carB, INK);
  T(ctx, profile.qualLong, 42.5, 284, 12.5, car, MUTED_C);
  T(ctx, profile.unitLabel, 42.5, 310, 16, carB, ctx.accent);
  // date line (Paper studio) — right-aligned on the title baseline
  if (settings.coverDate) T(ctx, settings.coverDate, rightX(ctx, settings.coverDate, 8.5, car, 552.8), 310, 8.5, car, MUTED_C);

  /* ── meta chips: reference / time / total marks ── */
  roundRect(ctx, 42.5, 326, 150, 54, 8, 0, ctx.accent, ctx.accent);
  T(ctx, "PAPER REFERENCE", 54.5, 342, 7.5, carB, ctx.accentSoft, 1.5);
  T(ctx, profile.paperCode, 54.5, 366, 19, carB, WHITE);
  roundRect(ctx, 202.5, 326, 175, 54, 8, 1.1, LINE_SOFT, CHIP_FILL);
  T(ctx, "TIME", 214.5, 342, 7.5, carB, MUTED_C, 1.5);
  T(ctx, minutesLabel(totalMarks, profile.minutesPerMark), 214.5, 364, 13.5, carB, INK);
  roundRect(ctx, 387.5, 326, 552.8 - 387.5, 54, 8, 1.1, LINE_SOFT, CHIP_FILL);
  T(ctx, "TOTAL MARKS", 399.5, 342, 7.5, carB, MUTED_C, 1.5);
  T(ctx, String(totalMarks), 399.5, 364, 13.5, carB, INK);

  /* ── instructions / information / advice ── */
  let y = 400;
  coverSection(ctx, "Instructions", y);
  y = coverBullets(ctx, COVER_INSTR, y + 18);
  y += 14;
  coverSection(ctx, "Information", y);
  y = coverBullets(ctx, COVER_INFO(totalMarks, settings.formulaSheet ? profile.formulaSheet : null), y + 18);
  y += 14;
  coverSection(ctx, "Advice", y);
  y = coverBullets(ctx, COVER_ADVICE, y + 18);

  /* ── footer: publication box, barcode, turn over + brand block ── */
  if (ctx.chrome) {
    ctx.page.drawRectangle({ x: 28.8, y: ty(812), width: 123.2 - 28.8, height: 812 - 762.8, borderColor: BLACK, borderWidth: 1 });
    ctx.page.drawRectangle({ x: 30.4, y: ty(810.4), width: 121.6 - 30.4, height: 810.4 - 764.4, borderColor: BLACK, borderWidth: 0.7, borderDashArray: [0.4, 3], borderDashPhase: 1.5 } as any);
    T(ctx, ctx.pubCode, 36, 784, 20, car, INK);
    T(ctx, "Questions \u00a9 Pearson Education Ltd", 36, 793.8, 5.5, car, INK);
    if (orgName) T(ctx, `\u00a9 ${new Date().getFullYear()} ${orgName}`, 36, 800.2, 5.5, car, INK);
    T(ctx, "1/1/1/1/", 36, 806.4, 7, car, INK);
    // bottom-centre: the same Code 39 barcode the interior pages carry, taller
    drawCode39(ctx, `${ctx.pubCode}0128`, PAGE_W / 2, COVER_BARS_Y, COVER_BARS_H, COVER_DIGIT_BASE, COVER_DIGIT_SIZE);
  } else if (orgName) {
    T(ctx, `\u00a9 ${new Date().getFullYear()} ${orgName}`, 36, 806.4, 7, car, INK);
  }
  // bottom-right: turn over only — no logo block on the paper
  const t = "Turn over";
  const tx = rightX(ctx, t, 12, carBI, 545.5);
  T(ctx, t, tx, 741.4, 12, carBI, INK);
  ctx.page.drawSvgPath("M 0 0 L 0 8.2 L 7 4.1 Z", { x: 547, y: ty(733.2), color: FRAME_C } as any);
}

/** clean front page (Paper studio: coverStyle "clean") — a minimal title
 *  page: institution, title, qualification line, unit, date, meta row. No
 *  candidate boxes, no instructions, no scanner furniture. */
function drawCleanCoverQp(ctx: Ctx, profile: PaperProfile, totalMarks: number, orgName: string, settings: PaperSettings) {
  const car = ctx.fonts.carlito, carB = ctx.fonts.carlitoBold;
  // header band
  if (orgName) {
    const orgW = (s: number) => carB.widthOfTextAtSize(orgName, s) + 2.6 * Math.max(0, orgName.length - 1);
    let os = 16;
    while (orgW(os) > 320 && os > 8) os -= 0.5;
    T(ctx, orgName, 42.5, 52.5, os, carB, INK, 2.6);
    if (settings.orgSub) T(ctx, settings.orgSub, 42.5, 64.5, 7.5, car, MUTED_C, 1.2);
  }
  T(ctx, "TOPICAL PRACTICE PAPER", 552.8 - carB.widthOfTextAtSize("TOPICAL PRACTICE PAPER", 7.5) + 1.5, 39.5, 7.5, carB, MUTED_C, 1.6);
  ctx.page.drawRectangle({ x: 42.5, y: ty(76.6), width: 108, height: 2.6, color: ctx.accent });
  ctx.page.drawRectangle({ x: 154.5, y: ty(76.1), width: 552.8 - 154.5, height: 0.7, color: LINE_SOFT });

  // centred title block
  const titleText = settings.coverTitle || profile.subjectDisplay;
  let titleSize = 40;
  while (carB.widthOfTextAtSize(titleText, titleSize) > 470 && titleSize > 22) titleSize -= 1;
  const midX = PAGE_W / 2;
  T(ctx, titleText, centerX(ctx, titleText, titleSize, carB, midX), 340, titleSize, carB, INK);
  T(ctx, profile.qualLong, centerX(ctx, profile.qualLong, 12.5, car, midX), 366, 12.5, car, MUTED_C);
  T(ctx, profile.unitLabel, centerX(ctx, profile.unitLabel, 17, carB, midX), 398, 17, carB, ctx.accent);
  if (settings.coverDate) T(ctx, settings.coverDate, centerX(ctx, settings.coverDate, 10, car, midX), 424, 10, car, MUTED_C);

  // meta row — reference / time / marks as quiet centred columns
  const metaY = 470;
  const cols: Array<[string, string]> = [
    ["PAPER REFERENCE", profile.paperCode],
    ["TIME", minutesLabel(totalMarks, profile.minutesPerMark)],
    ["TOTAL MARKS", String(totalMarks)],
  ];
  const colW = 150, gap = 22;
  const rowW = cols.length * colW + (cols.length - 1) * gap;
  ctx.page.drawLine({ start: { x: midX - rowW / 2, y: ty(metaY + 6) }, end: { x: midX + rowW / 2, y: ty(metaY + 6) }, thickness: 0.7, color: LINE_SOFT });
  let cx0 = midX - rowW / 2;
  for (const [k, v] of cols) {
    T(ctx, k, cx0 + colW / 2 - carB.widthOfTextAtSize(k, 7.5) / 2, metaY, 7.5, carB, MUTED_C, 1.5);
    T(ctx, v, cx0 + colW / 2 - carB.widthOfTextAtSize(v, 14) / 2, metaY + 24, 14, carB, INK);
    cx0 += colW + gap;
  }

  // centred instructions block — the essentials only
  T(ctx, "Answer ALL questions.", centerX(ctx, "Answer ALL questions.", 11, car, midX), 540, 11, car, INK);
  T(ctx, "Answer the questions in the spaces provided.", centerX(ctx, "Answer the questions in the spaces provided.", 10, car, midX), 560, 10, car, MUTED_C);
  T(ctx, "Show all your working in calculations and include units where appropriate.", centerX(ctx, "Show all your working in calculations and include units where appropriate.", 10, car, midX), 578, 10, car, MUTED_C);

  // quiet copyright line at the foot
  if (orgName) T(ctx, `\u00a9 ${new Date().getFullYear()} ${orgName}`, centerX(ctx, `\u00a9 ${new Date().getFullYear()} ${orgName}`, 6.5, car, midX), 800, 6.5, car, MUTED_C);
}

/* ------------------------------------------- list of data, formulae and relationships */

type FPart = { t?: string; sup?: string; sub?: string; frac?: [string, string]; big?: boolean; it?: boolean; subIt?: boolean };
interface FRow { name?: string; group?: string; subgroup?: string; parts?: FPart[]; note?: string; indent?: number; h?: number }

const D = (s: string): FPart => ({ t: s });
const I = (s: string): FPart => ({ t: s, it: true });          // italic variable (original prints Times italic)
const SUP = (s: string): FPart => ({ sup: s });
const SUB = (s: string): FPart => ({ sub: s });
const SUBI = (s: string): FPart => ({ sub: s, subIt: true });
const FR = (a: string, b: string, it = false): FPart => ({ frac: [a, b], it });
const FBIG = (a: string, b: string): FPart => ({ frac: [a, b], big: true, it: false });

const DATA_ROWS: FRow[] = [
  { name: "Acceleration of free fall", parts: [I("g"), D(" = 9.81 m s"), SUP("-2")], note: "(close to Earth's surface)" },
  { name: "Boltzmann constant", parts: [I("k"), D(" = 1.38 \u00d7 10"), SUP("-23"), D(" J K"), SUP("-1")] },
  { name: "Coulomb's law constant", parts: [I("k"), D(" = "), FR("1", "4\u03c0\u03b5"), SUB("0")] },
  { name: "Electron charge", parts: [I("e"), D(" = -1.60 \u00d7 10"), SUP("-19"), D(" C")] },
  { name: "Electron mass", parts: [I("m"), SUBI("e"), D(" = 9.11 \u00d7 10"), SUP("-31"), D(" kg")] },
  { name: "Electronvolt", parts: [D("1 eV = 1.60 \u00d7 10"), SUP("-19"), D(" J")] },
  { name: "Gravitational constant", parts: [I("G"), D(" = 6.67 \u00d7 10"), SUP("-11"), D(" N m"), SUP("2"), D(" kg"), SUP("-2")] },
  { name: "Gravitational field strength", parts: [I("g"), D(" = 9.81 N kg"), SUP("-1")], note: "(close to Earth's surface)" },
  { name: "Permittivity of free space", parts: [I("\u03b5"), SUB("0"), D(" = 8.85 \u00d7 10"), SUP("-12"), D(" F m"), SUP("-1")] },
  { name: "Planck constant", parts: [I("h"), D(" = 6.63 \u00d7 10"), SUP("-34"), D(" J s")] },
  { name: "Proton mass", parts: [I("m"), SUBI("p"), D(" = 1.67 \u00d7 10"), SUP("-27"), D(" kg")] },
  { name: "Speed of light in a vacuum", parts: [I("c"), D(" = 3.00 \u00d7 10"), SUP("8"), D(" m s"), SUP("-1")] },
  { name: "Stefan-Boltzmann constant", parts: [I("\u03c3"), D(" = 5.67 \u00d7 10"), SUP("-8"), D(" W m"), SUP("-2"), D(" K"), SUP("-4")] },
  { name: "Unified atomic mass unit", parts: [I("u"), D(" = 1.66 \u00d7 10"), SUP("-27"), D(" kg")] },
  { group: "Unit 1" },
  { subgroup: "Mechanics" },
  { name: "Kinematic equations of motion", indent: 1, parts: [I("s"), D(" = "), FR("(u + v)t", "2", true)] },
  { indent: 1, parts: [I("v"), D(" = "), I("u"), D(" + "), I("at")] },
  { indent: 1, parts: [I("s"), D(" = "), I("ut"), D(" + "), FR("1", "2"), I("at"), SUP("2")] },
  { indent: 1, parts: [I("v"), SUP("2"), D(" = "), I("u"), SUP("2"), D(" + 2"), I("as")] },
  { name: "Forces", indent: 1, parts: [D("\u03a3"), I("F"), D(" = "), I("ma")] },
  { indent: 1, parts: [I("g"), D(" = "), FR("F", "m", true)] },
  { indent: 1, parts: [I("W"), D(" = "), I("mg")] },
  { name: "Momentum", indent: 1, parts: [I("p"), D(" = "), I("mv")] },
  { name: "Moment of force", indent: 1, parts: [D("moment = "), I("Fx")] },
  { name: "Work and energy", indent: 1, parts: [D("\u0394"), I("W"), D(" = "), I("F"), D("\u0394"), I("s")] },
  { indent: 1, parts: [I("E"), SUBI("k"), D(" = "), FR("1", "2"), I("mv"), SUP("2")] },
  { indent: 1, parts: [D("\u0394"), I("E"), SUB("grav"), D(" = "), I("mg"), D("\u0394"), I("h")] },
  { name: "Power", indent: 1, parts: [I("P"), D(" = "), FR("E", "t", true)] },
  { indent: 1, parts: [I("P"), D(" = "), FR("W", "t", true)] },
  { name: "Efficiency", indent: 1, h: 32, parts: [D("efficiency = "), FBIG("useful energy output", "total energy input")] },
  { indent: 1, h: 32, parts: [D("efficiency = "), FBIG("useful power output", "total power input")] },
  { subgroup: "Materials" },
  { name: "Density", indent: 1, parts: [I("\u03c1"), D(" = "), FR("m", "V", true)] },
  { name: "Stokes' law", indent: 1, parts: [I("F"), D(" = 6\u03c0"), I("\u03b7rv")] },
  { name: "Hooke's law", indent: 1, parts: [D("\u0394"), I("F"), D(" = "), I("k"), D("\u0394"), I("x")] },
  { name: "Elastic strain energy", indent: 1, parts: [D("\u0394"), I("E"), SUB("el"), D(" = "), FR("1", "2"), I("F"), D("\u0394"), I("x")] },
  { indent: 1, parts: [D("\u0394"), I("E"), SUB("el"), D(" = "), FR("1", "2"), I("k"), D("\u0394"), I("x"), SUP("2")] },
  { name: "Young modulus", indent: 1, parts: [I("E"), D(" = "), FR("\u03c3", "\u03b5", true), D("  where")] },
  { indent: 1, parts: [D("Stress "), I("\u03c3"), D(" = "), FR("F", "A", true)] },
  { indent: 1, parts: [D("Strain "), I("\u03b5"), D(" = "), FR("\u0394x", "x", true)] },
];

const FX_CONST = 223.5;      // measured: formula column, constants block
const FX_UNIT1 = 244.5;      // measured: formula column, Unit 1 block
const NOTE_X = 372.5;        // measured: note column

/** Unit 2 rows, from the real WPH12 data page (e.g. 2022-jan QP p26):
 *  the Unit 2 booklet reprints the constants + Unit 1 block above these.
 *  Two typographic approximations, noted for the journal: v = √(T/μ) prints
 *  the radical as a glyph before the stacked fraction (the real sheet draws
 *  the radical over it), and P = V²/R is inline with a solidus (the real
 *  sheet stacks V² over R; the renderer's fractions cannot carry a
 *  superscript inside the numerator without touching shared, pixel-tuned
 *  Unit-1 layout code). */
const UNIT2_ROWS: FRow[] = [
  { group: "Unit 2" },
  { subgroup: "Waves" },
  { name: "Wave speed", indent: 1, parts: [I("v"), D(" = "), I("f"), I("\u03bb")] },
  { name: "Speed of a transverse wave", indent: 1, parts: [I("v"), D(" = \u221a"), FR("T", "\u03bc", true)], note: "on a string" },
  { name: "Intensity of radiation", indent: 1, parts: [I("I"), D(" = "), FR("P", "A", true)] },
  { name: "Refractive index", indent: 1, parts: [I("n"), SUB("1"), D(" sin "), I("\u03b8"), SUB("1"), D(" = "), I("n"), SUB("2"), D(" sin "), I("\u03b8"), SUB("2")] },
  { indent: 1, parts: [I("n"), D(" = "), FR("c", "v", true)] },
  { name: "Critical angle", indent: 1, parts: [D("sin "), I("C"), D(" = "), FR("1", "n", true)] },
  { name: "Diffraction grating", indent: 1, parts: [I("n"), I("\u03bb"), D(" = "), I("d"), D(" sin "), I("\u03b8")] },
  { subgroup: "Electricity" },
  { name: "Potential difference", indent: 1, parts: [I("V"), D(" = "), FR("W", "Q", true)] },
  { name: "Resistance", indent: 1, parts: [I("R"), D(" = "), FR("V", "I", true)] },
  { name: "Electrical power, energy", indent: 1, parts: [I("P"), D(" = "), I("VI")] },
  { indent: 1, parts: [I("P"), D(" = "), I("I"), SUP("2"), I("R")] },
  { indent: 1, parts: [I("P"), D(" = "), I("V"), SUP("2"), D("/"), I("R")] },
  { indent: 1, parts: [I("W"), D(" = "), I("VIt")] },
  { name: "Resistivity", indent: 1, parts: [I("R"), D(" = "), FR("\u03c1l", "A", true)] },
  { name: "Current", indent: 1, parts: [I("I"), D(" = "), FR("\u0394Q", "\u0394t", true)] },
  { indent: 1, parts: [I("I"), D(" = "), I("nqvA")] },
  { name: "Resistors in series", indent: 1, parts: [I("R"), D(" = "), I("R"), SUB("1"), D(" + "), I("R"), SUB("2"), D(" + "), I("R"), SUB("3")] },
  { name: "Resistors in parallel", indent: 1, parts: [FR("1", "R"), D(" = "), FR("1", "R"), SUB("1"), D(" + "), FR("1", "R"), SUB("2"), D(" + "), FR("1", "R"), SUB("3")] },
  { subgroup: "Particle nature of light" },
  { name: "Photon model", indent: 1, parts: [I("E"), D(" = "), I("hf")] },
  { name: "Einstein's photoelectric equation", indent: 1, h: 34, parts: [I("hf"), D(" = \u00f8 + "), FR("1", "2"), I("mv"), SUP("2"), SUB("max")] },
  { name: "de Broglie wavelength", indent: 1, parts: [I("\u03bb"), D(" = "), FR("h", "p", true)] },
];

/** Legacy IAL (2013-spec WPH01) data sheet, transcribed from the real
 *  January 2018 booklet (P51629A p24). The legacy sheet carries SEVEN
 *  constants (no Boltzmann/Coulomb/G/permittivity/proton/Stefan/u — those
 *  arrive with the 2018 spec) and a Unit 1 block that differs from the
 *  2018 sheet: no momentum, moment, power or efficiency rows; the second
 *  elastic-strain-energy row (½kΔx²) absent; a Pressure row (p = F/A) the
 *  2018 sheet dropped; kinematics led by v = u + at. Typography kept
 *  faithful: the legacy sheet sets ratios as inline solidi (g = F/m,
 *  ρ = m/V, p = F/A, σ = F/A, ε = Δx/x) where the 2018 sheet stacks them;
 *  ½ renders as the site's small stacked fraction, matching DATA_ROWS. */
const LEGACY_U1_ROWS: FRow[] = [
  { name: "Acceleration of free fall", parts: [I("g"), D(" = 9.81 m s"), SUP("-2")], note: "(close to Earth's surface)" },
  { name: "Electron charge", parts: [I("e"), D(" = -1.60 \u00d7 10"), SUP("-19"), D(" C")] },
  { name: "Electron mass", parts: [I("m"), SUBI("e"), D(" = 9.11 \u00d7 10"), SUP("-31"), D(" kg")] },
  { name: "Electronvolt", parts: [D("1 eV = 1.60 \u00d7 10"), SUP("-19"), D(" J")] },
  { name: "Gravitational field strength", parts: [I("g"), D(" = 9.81 N kg"), SUP("-1")], note: "(close to Earth's surface)" },
  { name: "Planck constant", parts: [I("h"), D(" = 6.63 \u00d7 10"), SUP("-34"), D(" J s")] },
  { name: "Speed of light in a vacuum", parts: [I("c"), D(" = 3.00 \u00d7 10"), SUP("8"), D(" m s"), SUP("-1")] },
  { group: "Unit 1" },
  { subgroup: "Mechanics" },
  { name: "Kinematic equations of motion", indent: 1, parts: [I("v"), D(" = "), I("u"), D(" + "), I("at")] },
  { indent: 1, parts: [I("s"), D(" = "), I("ut"), D(" + "), FR("1", "2"), I("at"), SUP("2")] },
  { indent: 1, parts: [I("v"), SUP("2"), D(" = "), I("u"), SUP("2"), D(" + 2"), I("as")] },
  { name: "Forces", indent: 1, parts: [D("\u03a3"), I("F"), D(" = "), I("ma")] },
  { indent: 1, parts: [I("g"), D(" = "), I("F"), D("/"), I("m")] },
  { indent: 1, parts: [I("W"), D(" = "), I("mg")] },
  { name: "Work and energy", indent: 1, parts: [D("\u0394"), I("W"), D(" = "), I("F"), D("\u0394"), I("s")] },
  { indent: 1, parts: [I("E"), SUBI("k"), D(" = "), FR("1", "2"), I("mv"), SUP("2")] },
  { indent: 1, parts: [D("\u0394"), I("E"), SUB("grav"), D(" = "), I("mg"), D("\u0394"), I("h")] },
  { subgroup: "Materials" },
  { name: "Stokes' law", indent: 1, parts: [I("F"), D(" = 6\u03c0"), I("\u03b7rv")] },
  { name: "Hooke's law", indent: 1, parts: [I("F"), D(" = "), I("k"), D("\u0394"), I("x")] },
  { name: "Density", indent: 1, parts: [I("\u03c1"), D(" = "), I("m"), D("/"), I("V")] },
  { name: "Pressure", indent: 1, parts: [I("p"), D(" = "), I("F"), D("/"), I("A")] },
  { name: "Young modulus", indent: 1, parts: [I("E"), D(" = "), I("\u03c3"), D("/"), I("\u03b5"), D("  where")] },
  { indent: 1, parts: [D("Stress "), I("\u03c3"), D(" = "), I("F"), D("/"), I("A")] },
  { indent: 1, parts: [D("Strain "), I("\u03b5"), D(" = "), D("\u0394"), I("x"), D("/"), I("x")] },
  { name: "Elastic strain energy", indent: 1, parts: [I("E"), SUB("el"), D(" = "), FR("1", "2"), I("F"), D("\u0394"), I("x")] },
];

/** row height by content (roomier pitches than the source scan for legibility:
 * 22 plain, 30 fraction, 34 group, 28 subgroup — fraction rows carry the
 * math-axis stack: numerator rises ~13.5pt above the baseline, denominator
 * sits ~8pt below, so 30 keeps neighbouring rows clear) */
function fRowHeight(row: FRow): number {
  if (row.h) return row.h;
  if (row.group) return 34;
  if (row.subgroup) return 28;
  return (row.parts ?? []).some((p) => p.frac) ? 30 : 22;
}

/** width of a formula part at given size */
function fPartWidth(p: FPart, fonts: Fonts, size: number): number {
  if (p.frac) {
    const fs = p.big ? 12 : 11;
    const f = p.it ? fonts.serifItalic : fonts.serif;
    const w1 = f.widthOfTextAtSize(p.frac[0], fs);
    const w2 = f.widthOfTextAtSize(p.frac[1], fs);
    return Math.max(w1, w2) + 4;
  }
  const fs = p.sup || p.sub ? size * SCRIPT_SCALE : size;
  const f = (p.it || p.subIt) ? fonts.serifItalic : fonts.serif;
  // sup/sub parts carry their text in p.sup / p.sub — measuring p.t would
  // return 0 and the following glyph would print ON TOP of the exponent
  return f.widthOfTextAtSize(p.sup ?? p.sub ?? p.t ?? "", fs);
}

function drawFormulaRow(ctx: Ctx, row: FRow, y: number, fonts: Fonts): number {
  const serif = fonts.serif, serifB = fonts.serifBold, serifI = fonts.serifItalic;
  if (row.group) {
    // section band: bold label with a hairline rule running to the right edge
    T(ctx, row.group, 42.5, y + 10, 12.5, serifB, INK);
    const lw = serifB.widthOfTextAtSize(row.group, 12.5);
    ctx.page.drawLine({
      start: { x: 42.5 + lw + 10, y: ty(y + 6.2) }, end: { x: DOT_X1, y: ty(y + 6.2) },
      thickness: 0.6, color: RULE_C,
    });
    return fRowHeight(row);
  }
  if (row.subgroup) {
    T(ctx, row.subgroup, 42.5, y + 8, 12, serifI, INK);
    return fRowHeight(row);
  }
  const inUnit1 = !!row.indent;
  if (row.name) T(ctx, row.name, inUnit1 ? 66.5 : 42.5, y, 12, serif, INK);
  let x = inUnit1 ? FX_UNIT1 : FX_CONST;
  let afterFrac = false;          // last part was an inline fraction
  for (const p of row.parts ?? []) {
    if (p.frac) {
      const fs = p.big ? 12 : 11;
      const f = p.it ? serifI : serif;
      const w = fPartWidth(p, fonts, fs);
      const cx = x + w / 2;
      if (p.big) {
        // tall fraction (efficiency): the bar sits ON the math axis — the
        // midline of the neighbouring "=" — with the numerator rising above
        // the "efficiency =" line and the denominator hanging symmetrically
        // below (the real booklet's stacked look)
        const w1 = f.widthOfTextAtSize(p.frac[0], fs);
        const w2 = f.widthOfTextAtSize(p.frac[1], fs);
        T(ctx, p.frac[0], cx - w1 / 2, y - 6.2, fs, f, INK);
        ctx.page.drawLine({ start: { x: cx - w / 2, y: ty(y - 2.7) }, end: { x: cx + w / 2, y: ty(y - 2.7) }, thickness: 0.7, color: INK });
        T(ctx, p.frac[1], cx - w2 / 2, y + 8.7, fs, f, INK);
      } else {
        // inline fraction, centred on the MATH AXIS: the bar aligns with the
        // midline of the neighbouring "=" (2.7pt above the baseline), the
        // numerator baseline sits 3.5pt above the bar and the denominator cap
        // 3.5pt below it — the way the real sheet prints W over t. The old
        // +3.4/+13.4 offsets sagged the whole stack below the baseline, so
        // rows read as "t over W over t" and "(1 FΔx) over 2".
        const w1 = f.widthOfTextAtSize(p.frac[0], fs);
        const w2 = f.widthOfTextAtSize(p.frac[1], fs);
        T(ctx, p.frac[0], cx - w1 / 2, y - 6.2, fs, f, INK);
        ctx.page.drawLine({ start: { x: cx - w / 2, y: ty(y - 2.7) }, end: { x: cx + w / 2, y: ty(y - 2.7) }, thickness: 0.7, color: INK });
        T(ctx, p.frac[1], cx - w2 / 2, y + 8.1, fs, f, INK);
      }
      x += w + 3;
      afterFrac = !p.big;
    } else {
      const fs = p.sup || p.sub ? 12 * SCRIPT_SCALE : 12;
      // a script glyph right after an inline fraction rides the denominator's
      // baseline (the "0" of 4πε₀, now at y+8.1), tucked closer than a normal
      // advance
      const snug = afterFrac && (p.sup || p.sub);
      const dy = afterFrac && p.sub ? 8.1
        : p.sup ? -12 * SUP_RISE : p.sub ? 12 * SUB_DROP : 0;
      const f = (p.it || p.subIt) ? serifI : serif;
      const px = snug ? x - 1.8 : x;
      T(ctx, p.sup ?? p.sub ?? p.t ?? "", px, y + dy, fs, f, INK);
      x = px + fPartWidth(p, fonts, 12) + (p.sup || p.sub ? 0.7 : 0.5);
      afterFrac = false;
    }
  }
  if (row.note) T(ctx, row.note, NOTE_X, y, 12, serif, INK);
  return fRowHeight(row);
}

/** formula sheets are DATA per paper profile — physics Unit 1 now; a future
 * chemistry/maths sheet is a new entry here plus a registry key, not code. */
const FORMULA_SHEETS: Record<string, FRow[]> = {
  "physics-unit1": DATA_ROWS,
  "physics-unit2": [...DATA_ROWS, ...UNIT2_ROWS],
  "physics-unit1-legacy": LEGACY_U1_ROWS,
};

function drawFormulaPages(ctx: Ctx, profile: PaperProfile): number {
  const rows = profile.formulaSheet ? FORMULA_SHEETS[profile.formulaSheet] : null;
  if (!rows || !rows.length) return 0;   // papers without a formula sheet (e.g. maths) skip cleanly
  const serifB = ctx.fonts.serifBold;
  const TITLE = "List of data, formulae and relationships";
  let first = true;
  let idx = 0;
  let count = 0;
  while (idx < rows.length || first) {
    ctx.page = ctx.doc.addPage([PAGE_W, PAGE_H]);
    ctx.y = TOP_FIRST;
    count++;
    if (first) {
      T(ctx, TITLE, centerX(ctx, TITLE, 13, serifB), ctx.y, 13, serifB, INK);
      ctx.page.drawLine({
        start: { x: NUM_X, y: ty(ctx.y + 9) }, end: { x: DOT_X1, y: ty(ctx.y + 9) },
        thickness: 0.7, color: RULE_C,
      });
      ctx.y += 34;
      first = false;
    } else {
      ctx.y += 6;
    }
    while (idx < rows.length) {
      const row = rows[idx];
      const isHead = !!(row.group || row.subgroup);
      const h = fRowHeight(row);
      // keep group/subgroup headers with the following row
      if (ctx.y + h + (isHead ? 62 : 0) > LIMIT - 8) break;
      // keep a named row (e.g. "Power") together with its unnamed formula row(s)
      if (row.name && idx + 1 < rows.length && !rows[idx + 1].name) {
        let follow = 0;
        for (let k = idx + 1; k < rows.length && !rows[k].name; k++) follow += fRowHeight(rows[k]);
        if (ctx.y + h + follow > LIMIT - 8) break;
      }
      ctx.y += drawFormulaRow(ctx, row, ctx.y, ctx.fonts);
      idx++;
    }
    if (idx >= rows.length) break;
  }
  return count;
}

/* --------------------------------------------------------------- MS engine */

interface MsPtPre {
  runs: Run[][];          // wrapped main lines @11
  guide: Run[][];         // wrapped guidance @11
  guideBold?: boolean;
  exampleHeader: boolean;
  img?: { img: PDFImage; dw: number; dh: number; path?: string };
  marks: number | null;
  h: number;
}

/** structured QWC / indicative-content row (16(b)-style "assesses" questions) */
interface QwcPre {
  intro: Run[][];
  ics: Array<{ num: string; text: Run[][]; ors: Run[][][] }>;
  h: number;
}

interface MsTr {
  kind: "header" | "row" | "total";
  tbl?: "mcq" | "w";         // table anatomy (phase 5: two measured geometries)
  label?: string;         // "12(a)" / question number
  pts?: MsPtPre[];
  qwc?: QwcPre;
  total?: number | null;
  h: number;
  qid?: string;           // source question id (render audit)
}

/* Measured against the real January 2020 WPH11/01 mark scheme
 * (IAL_PHYSICS_2020_Jan_U1_MS.pdf) — the Phase 5 side-by-side reference.
 * The real booklet uses two table anatomies: the MCQ table (pp6-7, mark
 * column from x 508.3 under a 34.9pt grey header) and the written table
 * (pp8-17, mark column from x 489.4 under a 43.3pt header, per-point "(n)"
 * right-aligned 6.6pt inside the answer column). */
const MS_MCQ = { x0: 36, c1: 89.8, c2: 508.3, x1: 544.7, top: 57.2, limit: 790, hdrH: 34.9, markCx: 526.5 };
const MS_W = { x0: 36, c1: 91, c2: 489.4, x1: 544.7, top: 57.2, limit: 790, hdrH: 43.3, markCx: 517.7 };
const MS = MS_W;                        // shared references (front matter, wrapping)
const MS_HDR_H = MS_W.hdrH;
const MS_MARK_CX = MS_W.markCx;         // "(n)" centred in the written mark column (measured 517.7)
const MS_PT_END = 482.8;                // per-point "(n)" right edge (measured, 6.6 inside the c2 rule)
const MS_BULLET_X = 114.6;              // measured bullet x
const MS_TEXT_X = 132.6;                // measured marking-point text x
const MS_ANS_X = 96.8;                  // measured correct-answer / distractor x
const MS_EX_X = 96.6;                   // measured example body x
const MS_EX_HDR_X = 98.3;               // measured "Example of calculation" header x
const MS_PT_GAP = 13.5;                 // paragraph gap after a point -> 26.1pt bullet pitch (measured)
const MS_TOTAL_H = 21.7;                // grey "Total for question" row height (measured)

/* --------------------------------------------- math-variable italics (phase 5)
 * The real mark scheme sets physics variables and equation runs in Times
 * italic while units and prose stay roman.  The bank text is flat, so the
 * renderer classifies each token: validated at 96-97% token agreement
 * against the real 2020 and 2024/2025 mark schemes (see
 * scripts/phase5_italic_validate3.py). */
const MATH_GREEK = new Set("\u03b8\u03b5\u03b7\u03c1\u03c0\u03bb\u03c9\u03b2\u03b3\u03c7\u03be\u03c6\u03c8\u0398\u03a9".split(""));
const UNIT_LETTERS = new Set(["N", "J", "K", "V", "A", "F", "C", "T", "s", "m", "g", "h", "L", "a", "W"]);
const MULTI_UNITS = new Set(["Pa", "kg", "Hz", "eV", "MeV", "MJ", "kJ", "kW", "MW", "kPa", "MPa", "nm", "mm", "cm", "km", "min", "ms", "mol", "rad", "rev"]);
const KNOWN_PRODUCTS = new Set(["mg", "mgh", "mv", "ut", "vt", "ma", "Fx", "Ek", "Ep", "Eg"]);
const MS_OPS = new Set(["=", "+", "\u2212", "-", "\u00d7", "\u00f7", "/", "\u00b1"]);
const MS_SCRIPT_TOK = /(\^\{[^{}]*\}|_\{[^{}]*\})/g;

const isNumTok = (s: string): boolean => /^[\d.]+$/.test(s);

type TokKind = "op" | "num" | "unit" | "letter" | "math" | "word" | "empty";

function tokenKind(base: string): TokKind {
  if (!base) return "empty";
  if (MS_OPS.has(base)) return "op";
  if (isNumTok(base) || base === "\u00bd") return "num";
  if (MULTI_UNITS.has(base)) return "unit";
  let letters = "";
  for (const ch of base) if (/[A-Za-z]/.test(ch) || MATH_GREEK.has(ch)) letters += ch;
  if (!letters) return "num";
  const c0 = base[0];
  if (MATH_GREEK.has(c0) && c0 !== "\u0394" && c0 !== "\u03a3") return "math";
  if (letters === base) {
    if (base.length === 1) return "letter";
    if (KNOWN_PRODUCTS.has(base)) return "math";
    return "word";
  }
  if (/[()]/.test(base) || base.includes(".")) return "word";   // (a)(i), e.g.
  if (/[-\u2013]/.test(base.slice(1))) return "word";           // x-axis
  return letters.length <= 4 ? "math" : "word";                 // 2as, -g, 6prnv
}

/** wrap math tokens of one plain-text segment in *…* italic markers */
function markMathItalics(text: string): string {
  // markup tokens are atomic: whitespace inside ^{…}/_{…} must not split a
  // token across word boundaries (e.g. "_{(2sin θ)}"), or the italic marker
  // lands inside the token and the script pipeline can no longer parse it
  const guarded = text.replace(/([\^_])\{([^{}]*)\}/g, (_m, k: string, body: string) =>
    `${k}{${body.replace(/\s/g, "\u0000")}}`);
  const toks = guarded.replace(/\*+/g, "").split(/(\s+)/);
  const stripEnds = (s: string) => s.replace(/^[\s.,;:()\[\]'\u2018\u2019\u201c\u201d]+|[\s.,;:()\[\]'\u2018\u2019\u201c\u201d]+$/g, "");
  const cores = toks.map((t) => stripEnds(t));
  const bases = cores.map((c) => c.replace(MS_SCRIPT_TOK, ""));
  const kinds = bases.map((b) => tokenKind(b));
  const n = toks.length;
  const nb = (i: number, step: number): TokKind | "start" | "end" => {
    let j = i + step;
    while (j >= 0 && j < n && kinds[j] === "empty") j += step;
    if (j < 0) return "start";
    if (j >= n) return "end";
    return kinds[j];
  };
  const unitCtx = (i: number): boolean => {
    for (const step of [-1, 1]) {
      let j = i + step;
      while (j >= 0 && j < n && !bases[j]) j += step;
      if (j >= 0 && j < n) {
        const b = bases[j];
        if (isNumTok(b) || MULTI_UNITS.has(b) || (b.length === 1 && UNIT_LETTERS.has(b))) return true;
      }
    }
    return false;
  };
  return toks.map((t, i) => {
    const k = kinds[i];
    let it = k === "math";
    if (k === "letter") {
      const ch = bases[i];
      if ("ABCDEIO".includes(ch)) {
        const nk = nb(i, 1);
        it = nk === "op" || nk === "math" || nk === "letter";
      } else if (ch === "\u0394" || ch === "\u03a3") {
        it = false;
      } else if (ch === "a") {
        it = nb(i, 1) === "op" || nb(i, 1) === "math";
      } else if (UNIT_LETTERS.has(ch)) {
        it = !unitCtx(i) && (nb(i, 1) === "op" || nb(i, 1) === "math" || nb(i, -1) === "op" || nb(i, -1) === "math");
      } else {
        it = true;
      }
    }
    return it && t.trim() ? `*${t}*` : t;
  }).join("").replace(/\u0000/g, " ");
}

/** MS tokenizer: **bold** + *math-italic* markers over the shared script pipeline */
function msTokenize(text: string, allowBold = true): Run[][] {
  const words: Run[][] = [];
  let cur: Run[] = [];
  const flushWord = () => { if (cur.length) { words.push(cur); cur = []; } };
  const flushSpace = () => { flushWord(); words.push([{ text: " ", sup: false, sub: false, fb: false }]); };
  const segsRaw: Array<{ t: string; b: boolean; i: boolean }> = [];
  const boldParts = allowBold ? text.split("**") : [text];
  boldParts.forEach((p, bi) => {
    if (!p) return;
    const bold = allowBold && bi % 2 === 1;
    markMathItalics(p).split("*").forEach((q, ji) => {
      if (q) segsRaw.push({ t: q, b: bold, i: ji % 2 === 1 });
    });
  });
  for (const s of segsRaw) {
    for (const seg of parseSegments(s.t)) {
      for (const p of seg.text.split(/(\s+)/)) {
        if (!p) continue;
        if (/^\s+$/.test(p)) flushSpace();
        else cur.push({ text: p, sup: seg.sup, sub: seg.sub, fb: needsFallback(p), b: s.b, i: s.i });
      }
    }
  }
  flushWord();
  return words;
}

/** targeted repairs for fraction markup flattened by extraction in QWC blobs */
const QWC_TEXT_FIXES: Array<[RegExp, string]> = [
  [/Calculate stress using \^\{force\}and calculate strain using area \^\{extension\} \(allow symbol equations if terms defined\) original length/,
   "Calculate stress using ^{force}/_{area} and calculate strain using ^{extension}/_{original length} (allow symbol equations if terms defined)"],
  [/Calculate Young Modulus using \^\{stress\} \(allow symbol equations strain if terms defined\)/,
   "Calculate Young Modulus using ^{stress}/_{strain} (allow symbol equations if terms defined)"],
];

/** strip inline "(1)"-style mark artifacts and table-header debris from parsed MS text */
function cleanMsText(t: string): string {
  return sanitize(t)
    .replace(/\s*Answer\s*\|\s*Mark\s*$/i, "")
    .replace(/\s*\|\s*/g, " ")
    .replace(/\s*Answer\s+Mark\s*$/i, "")
    .replace(/\((\d)\)/g, " ")
    .replace(/^[\s\u2212-]+/, "")
    .replace(/\s+Example\s*$/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Fraction notes flattened by extraction leave the denominator outside the
 * parens ("( ^{R} ) q−p", "(^{(q−p)×R}) 2", "( ^{5000} ) 42×0.63"): rebuild
 * the engine's ^{num}/_{den} convention from the two pieces. Compound
 * denominators are parenthesized so the inline form stays unambiguous
 * ("R/(q−p)", "5000/(42×0.63)"); the fragment must not contain distractor
 * prose, so a note that really ends at ")" is left untouched.
 */
function repairMcqFractionNote(t: string): string {
  return t.replace(
    /\(\s*\^\{([^{}]+)\}\s*\)\s+((?:(?!\b(?:because|incorrect|correct|wrong)\b).)+?)\s+(?=\b[A-D]\s+is\s+(?:not\s+the\s+correct|not\s+correct|incorrect|the\s+correct|wrong))/,
    (_m, num: string, den: string) => {
      const d = den.trim();
      const wrapped = /[×/+\-]/.test(d) ? `(${d})` : d;
      return `( ^{${num}}/_{${wrapped}} ) `;
    },
  );
}

/** split an MCQ marking-point blob into correct answer + distractor lines */
function splitMcqBlob(text: string): { correct: string; note: string; distractors: string[] } {
  const t = repairMcqFractionNote(cleanMsText(text).replace(/\s+/g, " "));
  const m = t.match(/^(?:The\s+(?:only\s+)?correct\s+answer\s+is\s+([A-D])|([A-D])\s+is\s+the\s+(?:only\s+)?correct\s+answer)\s*/i);
  if (m) {
    const correct = `${m[1] ?? m[2]} is the correct answer`;
    // the note may itself contain parentheses (linearised fractions), so the
    // capture runs to the first distractor sentence instead of the first ")"
    const rest = t.slice(m[0].length).trim();
    const parts = rest
      .split(/(?=\b[A-D]\s+is\s+(?:not\s+the\s+correct|not\s+correct|incorrect|the\s+correct|wrong))/g)
      .map((s) => s.trim())
      .filter(Boolean);
    const note = parts.length > 1 ? parts.shift()! : "";
    return { correct, note, distractors: parts };
  }
  return { correct: "", note: "", distractors: [t] };
}

/** parse a QWC blob: intro + fixed award tables (boilerplate) + IC list */
function planQwc(text: string, fonts: Fonts): QwcPre {
  const fixed = QWC_TEXT_FIXES.reduce((acc, [re, rep]) => acc.replace(re, rep), text);
  const t = cleanMsText(fixed).replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();
  const icIdx = t.search(/Indicative content\b/i);
  const head = icIdx >= 0 ? t.slice(0, icIdx).trim() : t;
  // intro = everything before the boilerplate "The following table …" sentence
  const btIdx = head.search(/The following table shows how the marks should be awarded/i);
  const intro = (btIdx >= 0 ? head.slice(0, btIdx) : head).trim();
  const introLines = wrapRuns(msTokenize(intro, false), fonts, 11, MS.c2 - MS_ANS_X - 8);
  // IC list: split on IC{n} tokens; "Or …" sentences become indented alternatives
  const icPart = icIdx >= 0 ? t.slice(icIdx).replace(/^Indicative content[:\s]*/i, "")
    .replace(/^The following table[^.]*\.\s*/i, "").trim() : "";
  const segs = icPart.split(/(?=IC\d+\s)/g).map((x) => x.trim()).filter((x) => /^IC\d+/.test(x));
  const wTxt = MS.c2 - 124 - 8;
  const wOr = MS.c2 - MS_TEXT_X - 8;
  const ics = segs.map((seg) => {
    const m = seg.match(/^(IC\d+)\s*([\s\S]*)$/);
    const num = m ? m[1] : "IC";
    const body = (m ? m[2] : seg).trim();
    const sentences = body.split(/(?<=\.)\s+(?=Or\s)/g).map((x) => x.trim()).filter(Boolean);
    const main = sentences[0] ?? body;
    const ors = sentences.slice(1);
    return {
      num,
      text: wrapRuns(msTokenize(main, false), fonts, 11, wTxt),
      ors: ors.map((o) => wrapRuns(msTokenize(o, false), fonts, 11, wOr)),
    };
  });
  // height follows the measured drawing sequence exactly (see drawMsRow):
  // intro 13.65 pitch, 13, IC grid 165.2, 12.1, structure table, 32.4,
  // "Indicative content", 26.1, IC lines 12.6 pitch, then the row bottom
  const structH = structureTableHeight(fonts);
  let h = introLines.length * 13.65 + 13 + IC_GRID_H + 12.1 + structH + 32.4 + 26.1;
  for (const ic of ics) h += ic.text.length * 12.6 + 3.2 + ic.ors.reduce((a, o) => a + o.length * 12.6 + 1.6, 0);
  h += 12.2;
  return { intro: introLines, ics, h };
}

/* ---- QWC award tables (phase 5, measured from the real 2020 p10 and the
 * 2024/2025 sources: a 7-row IC grid at column x's 93.8/151.7/199.0/282.7/
 * 354.7 with 10pt 2-line headers and 8pt values — cols 1 and 4 bold — and a
 * 2-column structure table whose header text sits in the RIGHT cell). */
const IC_GRID_H = 36.4 + 7 * 18.4;
const IC_ROWS: Array<[string, string, string, string]> = [
  ["6", "4", "2", "6"], ["5", "3", "2", "5"], ["4", "3", "1", "4"],
  ["3", "2", "1", "3"], ["2", "2", "0", "2"], ["1", "1", "0", "1"], ["0", "0", "0", "0"],
];
const STRUCT_TEXTS = [
  "Answer shows a coherent and logical structure with linkages and fully sustained lines of reasoning demonstrated throughout",
  "Answer is partially structured with some linkages and lines of reasoning",
  "Answer has no linkages between points and is unstructured",
];
const STRUCT_HDR = "Number of marks awarded for structure of answer and sustained line of reasoning";
const STRUCT_COLS = [211.1, 163.6];

/** the indicative-content award grid; returns its height */
function drawIcGrid(ctx: Ctx, x0: number, yTop: number): number {
  const serif = ctx.fonts.serif, serifB = ctx.fonts.serifBold;
  const colW = [57.9, 47.3, 83.7, 72.0];
  const w = colW.reduce((a, b) => a + b, 0);
  const hdrH = 36.4, rowH = 18.4, hh = IC_GRID_H;
  ctx.page.drawRectangle({ x: x0, y: ty(yTop + hh), width: w, height: hh, borderColor: BLACK, borderWidth: 0.6 });
  ctx.page.drawLine({ start: { x: x0, y: ty(yTop + hdrH) }, end: { x: x0 + w, y: ty(yTop + hdrH) }, thickness: 0.6, color: BLACK });
  const hdrs: Array<[string, string]> = [["IC points", ""], ["IC mark", ""], ["Max linkage", "mark available"], ["Max final", "mark"]];
  let cx = x0;
  for (let c = 0; c < colW.length; c++) {
    if (c > 0) ctx.page.drawLine({ start: { x: cx, y: ty(yTop) }, end: { x: cx, y: ty(yTop + hh) }, thickness: 0.6, color: BLACK });
    const [l1, l2] = hdrs[c];
    T(ctx, l1, cx + (colW[c] - serif.widthOfTextAtSize(l1, 10)) / 2, yTop + 10.4, 10, serif, INK);
    if (l2) T(ctx, l2, cx + (colW[c] - serif.widthOfTextAtSize(l2, 10)) / 2, yTop + 22.7, 10, serif, INK);
    cx += colW[c];
  }
  for (let r = 0; r < IC_ROWS.length; r++) {
    const ry = yTop + hdrH + r * rowH;
    if (r > 0) ctx.page.drawLine({ start: { x: x0, y: ty(ry) }, end: { x: x0 + w, y: ty(ry) }, thickness: 0.6, color: BLACK });
    let cx2 = x0;
    for (let c = 0; c < colW.length; c++) {
      const v = IC_ROWS[r][c];
      const f = c === 0 || c === 3 ? serifB : serif;
      T(ctx, v, cx2 + (colW[c] - f.widthOfTextAtSize(v, 8)) / 2, ry + 11.6, 8, f, INK);
      cx2 += colW[c];
    }
  }
  return hh;
}

/** height of the structure-award table for a given wrap (planning mirror) */
function structureTableHeight(fonts: Fonts): number {
  const hdrLines = wrapRuns(msTokenize(STRUCT_HDR, false), fonts, 9, STRUCT_COLS[1] - 11).length;
  let h = 13 + hdrLines * 12.1;
  for (const t of STRUCT_TEXTS) h += 5 + wrapRuns(msTokenize(t, false), fonts, 9, STRUCT_COLS[0] - 11).length * 12.1;
  return h;
}

/** the structure-of-reasoning award table; returns its height */
function drawStructureTable(ctx: Ctx, x0: number, yTop: number, fonts: Fonts): number {
  const serif = ctx.fonts.serif;
  const w = STRUCT_COLS[0] + STRUCT_COLS[1];
  const hdrLines = wrapRuns(msTokenize(STRUCT_HDR, false), fonts, 9, STRUCT_COLS[1] - 11);
  let y = yTop;
  // header row: left cell empty, header text in the right cell (measured)
  const hdrH = 13 + hdrLines.length * 12.1;
  ctx.page.drawRectangle({ x: x0, y: ty(y + hdrH), width: w, height: hdrH, borderColor: BLACK, borderWidth: 0.6 });
  ctx.page.drawLine({ start: { x: x0 + STRUCT_COLS[0], y: ty(y) }, end: { x: x0 + STRUCT_COLS[0], y: ty(y + hdrH) }, thickness: 0.6, color: BLACK });
  hdrLines.forEach((ln, li) => drawRunsAt(ctx, ln, x0 + STRUCT_COLS[0] + 5.5, y + 10.4 + li * 12.1, 9, INK));
  y += hdrH;
  for (let r = 0; r < STRUCT_TEXTS.length; r++) {
    const lines = wrapRuns(msTokenize(STRUCT_TEXTS[r], false), fonts, 9, STRUCT_COLS[0] - 11);
    const rh = 5 + lines.length * 12.1;
    ctx.page.drawRectangle({ x: x0, y: ty(y + rh), width: w, height: rh, borderColor: BLACK, borderWidth: 0.6 });
    ctx.page.drawLine({ start: { x: x0 + STRUCT_COLS[0], y: ty(y) }, end: { x: x0 + STRUCT_COLS[0], y: ty(y + rh) }, thickness: 0.6, color: BLACK });
    lines.forEach((ln, li) => drawRunsAt(ctx, ln, x0 + 5.5, y + 10.2 + li * 12.1, 9, INK));
    const v = String(2 - r);
    T(ctx, v, x0 + STRUCT_COLS[0] + (STRUCT_COLS[1] - serif.widthOfTextAtSize(v, 9)) / 2, y + 10.2, 9, serif, INK);
    y += rh;
  }
  return y - yTop;
}

function planMsPoints(pts: Array<{ text: string; marks: number | null; guidance: string[]; example: boolean; image?: string | null }>, assets: Map<string, Asset>, fonts: Fonts): MsPtPre[] {
  const out: MsPtPre[] = [];
  for (const pt of pts) {
    if (pt.image) {
      const a = assets.get(pt.image);
      if (a) {
        const nat = { w: a.w / ZOOM, h: a.h / ZOOM };
        // phase 5 (measured): MS figures sit inside the answer column at its
        // text x at natural size — the real booklet caps nothing but the column
        const scale = Math.min((MS.c2 - 12 - MS_ANS_X) / nat.w, 240 / nat.h, 1);
        const dw = nat.w * scale, dh = nat.h * scale;
        out.push({ runs: [], guide: [], exampleHeader: false, img: { img: a.img, dw, dh, path: pt.image }, marks: pt.marks, h: dh + 2 + 12.6 + MS_PT_GAP });
        continue;
      }
    }
    // phase 5 (measured): a marking point that carries a worked example splits
    // into the point itself, then a 12pt underlined "Example of calculation"
    // header at 98.3, then the example body at 96.6 (11pt).  The real booklet
    // never repeats the words "Example calculation" in the body.
    const cleaned = cleanMsText(pt.text);
    const exSplit = cleaned.split(/Example (?:of )?calculation[:\s]*/i);
    const pre = (exSplit[0] ?? "").replace(/\s+$/g, "");
    const exBody = exSplit.length > 1 ? exSplit.slice(1).join(" ").trim() : "";
    if (pre) {
      const runs = wrapRuns(msTokenize(pre, false), fonts, 11, MS.c2 - MS_TEXT_X - 8);
      const guide: Run[][] = [];
      for (const g of (pt.guidance ?? []).map(cleanMsText)) {
        if (!g) continue;
        if (/^or\b/i.test(g)) guide.push(...wrapRuns(msTokenize(`**${g.slice(0, 2)}**${g.slice(2)}`, true), fonts, 11, MS.c2 - MS_TEXT_X - 8));
        else guide.push(...wrapRuns(msTokenize(g, false), fonts, 11, MS.c2 - MS_TEXT_X - 8));
      }
      out.push({ runs, guide, guideBold: false, exampleHeader: false, marks: pt.marks, h: (runs.length - 1) * 12.6 + guide.length * 12.6 + 12.6 + MS_PT_GAP });
    }
    if (exBody) {
      const runs = wrapRuns(msTokenize(exBody, false), fonts, 11, MS.c2 - MS_EX_X - 8);
      // header line (13.8 to the first body line, 13.8 between body lines)
      out.push({ runs, guide: [], guideBold: false, exampleHeader: true, marks: null, h: 13.8 + runs.length * 13.8 + 12.3 + MS_PT_GAP });
    }
  }
  return out;
}

function buildMsTables(questions: Question[], numById: Map<string, number>, assets: Map<string, Asset>, fonts: Fonts): MsTr[] {
  const trs: MsTr[] = [];
  const mcqs = questions.filter((q) => q.type === "mcq");
  const written = questions.filter((q) => q.type !== "mcq");

  if (mcqs.length) {
    trs.push({ kind: "header", tbl: "mcq", h: MS_MCQ.hdrH });
    for (const q of mcqs) {
      const num = numById.get(q.questionId) ?? 0;
      const blob = (q.ms.rows ?? []).flatMap((r) => r.markingPoints).map((p) => p.text).join(" ");
      const { correct, note, distractors } = blob ? splitMcqBlob(blob) : { correct: `${q.ms.correctOption ?? ""} is the correct answer`, note: "", distractors: [] };
      const cl = correct
        ? wrapRuns(msTokenize(note ? `**${correct}** ${note}` : `**${correct}**`, true), fonts, 11, MS_MCQ.c2 - MS_ANS_X - 10)
        : [];
      const dl = distractors.flatMap((d) => wrapRuns(msTokenize(d, false), fonts, 11, MS_MCQ.c2 - MS_ANS_X - 10));
      // measured MCQ row: first baseline +10.4, 12.7 pitch, 4.2 bottom pad
      const nLines = cl.length + 1 + dl.length;
      trs.push({
        kind: "row", tbl: "mcq", label: String(num), qid: q.questionId, total: 1, h: 10.4 + (nLines - 1) * 12.7 + 4.2,
        pts: [], ...({ mcqPre: [{ cl, dl }] } as any),
      });
    }
  }

  for (const q of written) {
    trs.push({ kind: "header", tbl: "w", h: MS_W.hdrH });
    const newNum = numById.get(q.questionId) ?? q.number;
    // C2: rewrite source-session labels (e.g. "18(c)(i)") to the topical
    // paper's numbering at assembly time
    const remapLabel = (label: string | null | undefined): string => {
      const t = (label ?? "").trim();
      const m = t.match(/^(\d+)(.*)$/);
      if (m && Number(m[1]) === q.number) return `${newNum}${m[2]}`;
      return t || String(newNum);
    };
    const rows = q.ms.rows ?? [];
    let sum = 0;
    for (const row of rows) {
      const blob = (row.markingPoints ?? []).map((p) => p.text).join(" ");
      const isQwc = /^This question assesses/i.test(blob.trim());
      const rowTotal = row.marks ?? null;
      sum += rowTotal ?? 0;
      if (isQwc) {
        const qwc = planQwc(blob, fonts);
        trs.push({ kind: "row", tbl: "w", label: remapLabel(row.label), qwc, total: rowTotal, h: 11.2 + qwc.h - 1.3 });
      } else {
        const pts = planMsPoints(row.markingPoints ?? [], assets, fonts);
        const inner = pts.reduce((a, p) => a + p.h, 0);
        trs.push({ kind: "row", tbl: "w", label: remapLabel(row.label), pts, total: rowTotal, h: 11.2 + inner - 1.3 });
      }
    }
    trs.push({ kind: "total", tbl: "w", label: `Total for question ${newNum}`, total: q.ms.total ?? sum, h: MS_TOTAL_H });
  }
  return trs;
}

function drawMsHeaderRow(ctx: Ctx, yTop: number, tbl: "mcq" | "w"): number {
  const serif = ctx.fonts.serif;
  const g = tbl === "mcq" ? MS_MCQ : MS_W;
  const h = g.hdrH;
  ctx.page.drawRectangle({ x: g.x0, y: ty(yTop + h), width: g.x1 - g.x0, height: h, color: HEADFILL, borderColor: BLACK, borderWidth: 0.6 });
  ctx.page.drawLine({ start: { x: g.c1, y: ty(yTop) }, end: { x: g.c1, y: ty(yTop + h) }, thickness: 0.6, color: BLACK });
  ctx.page.drawLine({ start: { x: g.c2, y: ty(yTop) }, end: { x: g.c2, y: ty(yTop + h) }, thickness: 0.6, color: BLACK });
  // measured: Question/Number baselines +10.4/+24.0 (MCQ) or +10.4/+32.1 (written);
  // "Answer" and "Mark" sit +5.2..6.4 inside their columns — never on the rule
  T(ctx, "Question", 41.6, yTop + 10.4, 11, serif, INK);
  T(ctx, "Number", 41.6, yTop + (tbl === "mcq" ? 24.0 : 32.1), 11, serif, INK);
  T(ctx, "Answer", tbl === "mcq" ? 95.4 : 96.6, yTop + 10.4, 11, serif, INK);
  T(ctx, "Mark", g.c2 + 5.5, yTop + 10.4, 11, serif, INK);
  return h;
}

function drawMsRow(ctx: Ctx, tr: MsTr, yTop: number) {
  const serif = ctx.fonts.serif, serifB = ctx.fonts.serifBold;
  const g = tr.tbl === "mcq" ? MS_MCQ : MS_W;
  const h = tr.h;
  ctx.page.drawRectangle({ x: g.x0, y: ty(yTop + h), width: g.x1 - g.x0, height: h, borderColor: BLACK, borderWidth: 0.6 });
  ctx.page.drawLine({ start: { x: g.c1, y: ty(yTop) }, end: { x: g.c1, y: ty(yTop + h) }, thickness: 0.6, color: BLACK });
  ctx.page.drawLine({ start: { x: g.c2, y: ty(yTop) }, end: { x: g.c2, y: ty(yTop + h) }, thickness: 0.6, color: BLACK });
  if (tr.kind === "total") {
    // measured: totals rows print the same grey as the header (0.902), h 21.7,
    // label bold at the answer column, value bold centred in the mark column
    ctx.page.drawRectangle({ x: g.x0 + 0.3, y: ty(yTop + h - 0.3), width: g.x1 - g.x0 - 0.6, height: h - 0.6, color: HEADFILL });
    T(ctx, tr.label ?? "", MS_ANS_X, yTop + 10.5, 11, serifB, INK);
    const v = String(tr.total ?? "");
    T(ctx, v, g.markCx - serifB.widthOfTextAtSize(v, 11) / 2, yTop + 10.5, 11, serifB, INK);
    return;
  }
  const mcqPre = (tr as any).mcqPre as Array<{ cl: Run[][]; dl: Run[][] }> | undefined;
  if (mcqPre) {
    if (tr.label) T(ctx, tr.label, 41.6, yTop + 10.4, 11, serifB, INK);
    // measured MCQ row: "X is the correct answer" bold, one blank line,
    // distractors regular at 12.7 pitch, first baseline +10.4
    let y = yTop + 10.4;
    for (const p of mcqPre) {
      for (const line of p.cl) {
        drawRunsAt(ctx, line, MS_ANS_X, y, 11, INK, serifB);
        y += 12.7;
      }
      y += 12.7;
      for (const line of p.dl) {
        drawRunsAt(ctx, line, MS_ANS_X, y, 11, INK);
        y += 12.7;
      }
    }
    // measured: the MCQ "(1)" rides 11.4pt above the row bottom, centred in the mark column
    const v = "(1)";
    T(ctx, v, g.markCx - serifB.widthOfTextAtSize(v, 11) / 2, yTop + h - 11.4, 11, serifB, INK);
    return;
  }
  // written row: label baseline +10.8, first content line +11.2
  if (tr.label) T(ctx, tr.label, 41.6, yTop + 10.8, 11, serifB, INK);
  let y = yTop + 11.2;
  if (tr.qwc) {
    const q = tr.qwc;
    for (const line of q.intro) {
      drawRunsAt(ctx, line, MS_ANS_X, y, 11, INK);
      y += 13.65;
    }
    y += 13;
    y += drawIcGrid(ctx, MS_ANS_X, y);
    y += 12.1;
    y += drawStructureTable(ctx, MS_ANS_X, y, ctx.fonts);
    y += 32.4;
    T(ctx, "Indicative content", MS_ANS_X, y, 11, serifB, INK);
    y += 26.1;
    for (const ic of q.ics) {
      T(ctx, ic.num, MS_ANS_X, y, 11, serif, INK);
      ic.text.forEach((line, li) => {
        drawRunsAt(ctx, line, 124, y + li * 12.6, 11, INK);
      });
      y += ic.text.length * 12.6 + 3.2;
      for (const o of ic.ors) {
        o.forEach((line, li) => {
          drawRunsAt(ctx, line, MS_TEXT_X, y + li * 12.6, 11, INK);
        });
        y += o.length * 12.6 + 1.6;
      }
    }
    if (tr.total != null && tr.total > 0) {
      const v = `(${tr.total})`;
      T(ctx, v, g.markCx - serifB.widthOfTextAtSize(v, 11) / 2, yTop + h - 12, 11, serifB, INK);
    }
    return;
  }
  for (const pt of tr.pts ?? []) {
    if (pt.img) {
      // measured: MS figures sit at the answer column's text x, natural size
      ctx.page.drawImage(pt.img.img, { x: MS_ANS_X, y: ty(y + 2 + pt.img.dh), width: pt.img.dw, height: pt.img.dh });
      auditFigure(ctx, "ms", pt.img.path ?? "(ms figure)", MS_ANS_X, y + 2, pt.img.dw, pt.img.dh, tr.qid);
      if (pt.marks != null) {
        const v = `(${pt.marks})`;
        T(ctx, v, rightX(ctx, v, 11, serif, MS_PT_END), y, 11, serif, INK);
      }
      y += pt.img.dh + 2 + 12.6 + MS_PT_GAP;
      continue;
    }
    if (pt.exampleHeader) {
      // measured: "Example of calculation" 12pt at 98.3, underlined for its text width
      T(ctx, "Example of calculation", MS_EX_HDR_X, y, 12, serif, INK);
      const uw = serif.widthOfTextAtSize("Example of calculation", 12);
      ctx.page.drawLine({ start: { x: MS_EX_HDR_X, y: ty(y + 1.4) }, end: { x: MS_EX_HDR_X + uw, y: ty(y + 1.4) }, thickness: 0.6, color: BLACK });
      y += 13.8;
    } else {
      // measured: bullet at 114.6, text at 132.6
      T(ctx, "\u2022", MS_BULLET_X, y, 11, serif, INK);
    }
    pt.runs.forEach((line, li) => {
      drawRunsAt(ctx, line, pt.exampleHeader ? MS_EX_X : MS_TEXT_X, y, pt.exampleHeader ? 11 : 11, INK, pt.exampleHeader ? undefined : serifB);
      if (li === 0 && pt.marks != null && !pt.exampleHeader) {
        // measured: per-point "(n)" regular, right edge 6.6pt inside the answer column rule
        const v = `(${pt.marks})`;
        T(ctx, v, rightX(ctx, v, 11, serif, MS_PT_END), y, 11, serif, INK);
      }
      y += pt.exampleHeader ? 13.8 : 12.6;
    });
    for (const line of pt.guide) {
      drawRunsAt(ctx, line, MS_TEXT_X, y, 11, INK);
      y += 12.6;
    }
    // measured: one blank line between marking points (26.1pt bullet pitch)
    y += MS_PT_GAP;
  }
  if (tr.total != null && tr.total > 0) {
    // measured: the part total rides ~12pt above the row bottom, bold, centred in the mark column
    const v = `(${tr.total})`;
    T(ctx, v, g.markCx - serifB.widthOfTextAtSize(v, 11) / 2, yTop + h - 12, 11, serifB, INK);
  }
}

function renderMsTables(ctx: Ctx, trs: MsTr[]) {
  let y = MS.top;
  let i = 0;
  while (i < trs.length) {
    const tr = trs[i];
    const g = tr.tbl === "mcq" ? MS_MCQ : MS_W;
    if (tr.kind === "header") {
      // keep the header with the first row of its table: never strand it at a page bottom
      const nextRow = trs[i + 1];
      const lookahead = (nextRow?.h ?? 0) + g.hdrH + 60;
      if (y + tr.h + lookahead > g.limit) {
        ctx.page = ctx.doc.addPage([PAGE_W, PAGE_H]);
        ctx.y = 0; y = MS.top;
      }
      y += drawMsHeaderRow(ctx, y, tr.tbl ?? "w");
      i++;
      continue;
    }
    if (y + tr.h > g.limit) {
      ctx.page = ctx.doc.addPage([PAGE_W, PAGE_H]);
      ctx.y = 0; y = MS.top;
      // phase 5 (measured): the real booklet does NOT repeat the header row on
      // continuation pages — a row that moves simply continues bare
    }
    drawMsRow(ctx, tr, y);
    y += tr.h;
    i++;
  }
}

/* ------------------------------------------------------- MS front matter */

function msFlowPage(ctx: Ctx): void {
  ctx.page = ctx.doc.addPage([PAGE_W, PAGE_H]);
  ctx.y = 0;
}

interface FlowItem {
  kind: "h1" | "h2" | "p" | "bullet" | "num" | "gap" | "indent";
  text?: string;
  gapAfter?: number;
}

function msFlow(ctx: Ctx, items: FlowItem[], startX = 36, w = 523): void {
  // measured: real MS front matter is Trebuchet 10.6/12.9 starting at x=36 — Carlito stands in
  const car = ctx.fonts.carlito, carB = ctx.fonts.carlitoBold;
  let y = 75;
  const newPage = () => { msFlowPage(ctx); y = 75; };
  for (const it of items) {
    if (it.kind === "gap") { y += it.gapAfter ?? 10; continue; }
    const size = it.kind === "h1" ? 11.5 : it.kind === "h2" ? 10.8 : 10.6;
    const regFont = it.kind === "h1" || it.kind === "h2" ? carB : car;
    const boldFont = carB;
    const lh = it.kind === "h1" ? 16 : it.kind === "h2" ? 14 : 12.9;
    const indent = it.kind === "bullet" ? 14 : it.kind === "num" ? 24 : it.kind === "indent" ? 24 : 0;
    // wrap with the Carlito faces that draw this item (the live paper wraps
    // with real Carlito metrics — serif fitting used to overflow the column).
    // msFlow draws italic runs with the regular face, so the measure bundle
    // mirrors advWidth's mapping exactly (no italic override here).
    const lines = wrapRuns(tokenizeBold(it.text ?? "", it.kind !== "num"), ctx.fonts, size, w - indent,
      { reg: car, bold: carB, fb: ctx.fonts.fallback });
    if (y + lines.length * lh > 788) newPage();
    if (it.kind === "bullet") T(ctx, "\u2022", startX, y, size, car, INK);
    if (it.kind === "num") T(ctx, (it.text ?? "").split(" ")[0], startX, y, size, carB, INK);
    if (it.kind === "indent") T(ctx, "\u2022", startX + 10, y, 9.5, car, INK);
    lines.forEach((line, li) => {
      let cx = startX + indent;
      for (const r of line) {
        if (it.kind === "num" && li === 0 && r.text === (it.text ?? "").split(" ")[0]) continue;
        const fs = r.sup || r.sub ? size * SCRIPT_SCALE : size;
        const dy = r.sup ? -size * SUP_RISE : r.sub ? size * SUB_DROP : 0;
        const f = r.fb ? ctx.fonts.fallback : r.b ? boldFont : regFont;
        T(ctx, r.text, cx, y + li * lh + dy, fs, f, INK);
        cx += advWidth(r, regFont, boldFont, ctx.fonts.fallback, size);
      }
    });
    y += lines.length * lh + (it.gapAfter ?? 2);
  }
}

function drawMsCover(ctx: Ctx, profile: PaperProfile, dateLabel: string, orgName: string, settings: PaperSettings) {
  const sans = ctx.fonts.sans, sansB = ctx.fonts.sansBold, serif = ctx.fonts.serif;
  const WHITE = rgb(1, 1, 1);
  /* header band — institution name left (blank unless the user sets one), label right */
  if (orgName) {
    const orgW = (s: number) => sansB.widthOfTextAtSize(orgName, s) + 2.6 * Math.max(0, orgName.length - 1);
    let os = 16;
    while (orgW(os) > 320 && os > 8) os -= 0.5;
    T(ctx, orgName, 42.5, 52.5, os, sansB, INK, 2.6);
    if (settings.orgSub) T(ctx, settings.orgSub, 42.5, 64.5, 7.5, sans, MUTED_C, 1.2);
  }
  T(ctx, "MARK SCHEME", 552.8 - sansB.widthOfTextAtSize("MARK SCHEME", 7.5) + 1.2, 39.5, 7.5, sansB, MUTED_C, 1.6);
  ctx.page.drawRectangle({ x: 42.5, y: ty(76.6), width: 108, height: 2.6, color: ctx.accent });
  ctx.page.drawRectangle({ x: 154.5, y: ty(76.1), width: 552.8 - 154.5, height: 0.7, color: LINE_SOFT });

  /* title block */
  ctx.page.drawRectangle({ x: 42.5, y: ty(228), width: 30, height: 4, color: ctx.accent });
  T(ctx, "Mark Scheme", 42.5, 262, 32, sansB, INK);
  T(ctx, "Guidance for marking the accompanying topical question paper", 42.5, 284, 12.5, sans, MUTED_C);
  T(ctx, dateLabel, 42.5, 310, 16, serif, INK);

  /* meta chips mirroring the question paper cover */
  roundRect(ctx, 42.5, 326, 150, 54, 8, 0, ctx.accent, ctx.accent);
  T(ctx, "PAPER REFERENCE", 54.5, 342, 7.5, sansB, ctx.accentSoft, 1.5);
  T(ctx, profile.paperCode, 54.5, 366, 19, sansB, WHITE);
  roundRect(ctx, 202.5, 326, 175, 54, 8, 1.1, LINE_SOFT, CHIP_FILL);
  T(ctx, "SUBJECT", 214.5, 342, 7.5, sansB, MUTED_C, 1.5);
  T(ctx, `${profile.subjectDisplay} \u2014 Unit ${profile.unit}`, 214.5, 364, 13.5, sansB, INK);
  roundRect(ctx, 387.5, 326, 552.8 - 387.5, 54, 8, 1.1, LINE_SOFT, CHIP_FILL);
  T(ctx, "TOPIC", 399.5, 342, 7.5, sansB, MUTED_C, 1.5);
  T(ctx, profile.unitLabel.replace(/^Unit \d+ \u00b7 /, ""), 399.5, 364, 11.5, sansB, INK);

  /* provenance note */
  T(ctx, profile.msQualLine, 42.5, 424, 12, sans, MUTED_C);
  T(ctx, `Topical Paper: ${profile.unitLabel.replace(/^Unit \d+ \u00b7 /, "")}`, 42.5, 446, 12, sans, MUTED_C);
  T(ctx, "Every mark scheme in this publication is generated from the official Pearson Edexcel", 42.5, 472, 10.5, sans, MUTED_C);
  T(ctx, "mark scheme for the source question.", 42.5, 489, 10.5, sans, MUTED_C);

}

/* --------------------------------------------- option-row detection (phase 3)
 * The bank stores MCQ options with recovered mathematics as pixel crops
 * (optionsFigure). The real booklet typesets those options and prints a
 * scanner bar beside each row, so the renderer locates the checkbox ink
 * inside each crop: the boxes sit at the crop's left edge (x ≤ 15pt), one
 * per option, and a checkbox's bottom border is 0.3pt above its baseline.
 * Returns per-option baselines as a fraction of the crop height. */
async function optionRowFracs(png: Uint8Array): Promise<number[] | null> {
  try {
    const sharp = (await import("sharp")).default;
    const { data, info } = await sharp(Buffer.from(png)).greyscale().raw().toBuffer({ resolveWithObject: true });
    const w: number = info.width, h: number = info.height;
    const winW = Math.min(40, w);                     // checkbox column only
    const dark: boolean[] = [];
    for (let y = 0; y < h; y++) {
      let c = 0;
      for (let x = 0; x < winW; x++) if (data[y * w + x] < 140) c++;
      dark.push(c > 0);
    }
    const bands: Array<[number, number]> = [];
    let s = -1;
    for (let y = 0; y < h; y++) {
      if (dark[y] && s < 0) s = y;
      if (!dark[y] && s >= 0) { bands.push([s, y - 1]); s = -1; }
    }
    if (s >= 0) bands.push([s, h - 1]);
    if (!bands.length) return null;
    // merge bands closer than 25px (antialiasing splits); a checkbox is one band
    const clusters: Array<[number, number]> = [];
    let cs = bands[0][0], ce = bands[0][1];
    for (let i = 1; i < bands.length; i++) {
      if (bands[i][0] - ce < 25) ce = bands[i][1];
      else { clusters.push([cs, ce]); cs = bands[i][0]; ce = bands[i][1]; }
    }
    clusters.push([cs, ce]);
    return clusters.map(([, b]) => (b + 1) / h);
  } catch {
    return null;
  }
}

/* --------------------------------------------------------------- main */

function collectFigurePaths(q: Question): string[] {
  const paths: string[] = [];
  for (const f of q.stem?.figures ?? []) paths.push(f.path);
  for (const p of q.parts ?? []) {
    for (const f of p.figures ?? []) paths.push(f.path);
    for (const sp of p.subparts ?? []) for (const f of sp.figures ?? []) paths.push(f.path);
  }
  if (q.optionsFigure) paths.push(q.optionsFigure.path);
  for (const row of q.ms?.rows ?? []) for (const mp of row.markingPoints ?? []) if (mp.image) paths.push(mp.image);
  return paths;
}

/** all QP figure records of a question (stem + parts + subparts) */
function collectQuestionFigures(q: Question): Array<{ path: string; rect?: number[] | null; page?: number }> {
  const out: Array<{ path: string; rect?: number[] | null; page?: number }> = [];
  for (const f of q.stem?.figures ?? []) out.push(f as any);
  for (const p of q.parts ?? []) {
    for (const f of (p as Part).figures ?? []) out.push(f as any);
    for (const sp of (p as Part).subparts ?? []) for (const f of sp.figures ?? []) out.push(f as any);
  }
  return out;
}

/** does the container crop's ink at the contained rect actually match the
 * contained crop's ink? (5px-block ink-presence agreement ≥ 0.85) */
async function inkAgrees(
  aPath: string, aRect: number[], bPath: string, bRect: number[],
  rawBytes: Map<string, Uint8Array>,
): Promise<boolean> {
  const ab = rawBytes.get(aPath), bb = rawBytes.get(bPath);
  if (!ab || !bb) return false;
  try {
    const sharp = (await import("sharp")).default;
    const A = await sharp(Buffer.from(ab)).greyscale().raw().toBuffer({ resolveWithObject: true });
    const B = await sharp(Buffer.from(bb)).greyscale().raw().toBuffer({ resolveWithObject: true });
    const aw = A.info.width, ah = A.info.height;
    const bw = B.info.width, bh = B.info.height;
    // same pipeline zoom: px = source-pt × ZOOM, so the offset is a pure translation
    const ox = Math.round((bRect[0] - aRect[0]) * ZOOM);
    const oy = Math.round((bRect[1] - aRect[1]) * ZOOM);
    const STEP = 5;
    let match = 0, total = 0;
    const inkAt = (data: Uint8Array, W: number, H: number, x: number, y: number, w: number, h: number) => {
      for (let yy = Math.max(0, y); yy < Math.min(H, y + h); yy++)
        for (let xx = Math.max(0, x); xx < Math.min(W, x + w); xx++)
          if (data[yy * W + xx] < 200) return true;
      return false;
    };
    for (let by = 0; by < bh; by += STEP) {
      for (let bx = 0; bx < bw; bx += STEP) {
        const bInk = inkAt(B.data, bw, bh, bx, by, STEP, STEP);
        const aInk = inkAt(A.data, aw, ah, ox + bx, oy + by, STEP, STEP);
        total++;
        if (aInk === bInk) match++;
      }
    }
    return total > 10 && match / total >= 0.85;
  } catch {
    return false;
  }
}

export interface PaperBranding {
  /** Institution name printed on the covers + copyright line; blank = nothing prints. */
  orgName?: string;
  /** Text stamped diagonally across every page; blank = no watermark. */
  watermark?: string;
  /** The Paper studio's settings — defaults reproduce the authentic paper. */
  settings?: Partial<PaperSettings>;
}

/** Build-time options. `figureOrigin` binds the deployment origin (e.g.
 *  "https://topic-builder.vercel.app") so figure bytes can be fetched over
 *  HTTP when they are not on local disk — the serverless scale contract:
 *  public/figures ships as STATIC ASSETS, not inside the function bundle,
 *  so the bundle stays constant while the bank grows to thousands of
 *  questions (the 250MB function ceiling would otherwise be hit at roughly
 *  15–20k figures). Disk wins whenever the file exists (dev, gates,
 *  standalone); a fetch failure still trips the render guardrail. */
export interface BuildOptions {
  figureOrigin?: string;
  /** gate-only observability: attach the qp block plan and the paginated
   *  pages (the engine's OWN output, before drawing) to the audit return so
   *  verify_page_breaks can assert the paper-flow policies structurally on
   *  the real plan — no behaviour change, never set by the app */
  exposePlan?: boolean;
}

export async function buildPaper(questions: Question[], mode: "qp" | "ms", branding?: PaperBranding, opts?: BuildOptions): Promise<Uint8Array> {
  const { bytes } = await buildPaperWithAudit(questions, mode, branding, opts);
  return bytes;
}

/** buildPaper, but returns the figure audit trail (what was drawn where) so
 * the E2E gate can rasterize and verify ink inside every recorded rect. */
export async function buildPaperWithAudit(questions: Question[], mode: "qp" | "ms", branding?: PaperBranding, opts?: BuildOptions): Promise<{ bytes: Uint8Array; figures: FigureAuditEntry[]; profile: PaperProfile; plan?: { blocks: unknown[]; pages: unknown[][] } }> {
  const figureOrigin = opts?.figureOrigin?.replace(/\/$/, "") || null;
  // guardrail: one export = one paper (profile resolves or throws)
  const profile = profileForQuestions(questions);
  const orgName = (branding?.orgName ?? "").trim().slice(0, 80);
  const watermark = (branding?.watermark ?? "").trim().slice(0, 60);
  // Paper studio — every unknown field falls back to the authentic default
  const settings = normalizePaperSettings(branding?.settings);
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(mode === "qp" ? `Topical Paper \u2014 ${profile.paperCode} (${profile.unitLabel})` : `Mark Scheme \u2014 ${profile.paperCode} (${profile.unitLabel})`);
  doc.setProducer("Topical Builder");
  const fs = await import("fs/promises");
  const readFont = async (name: string) => new Uint8Array(await fs.readFile(name));
  const fonts: Fonts = {
    serif: await doc.embedFont(await readFont(`${F}LiberationSerif-Regular.ttf`), { subset: true }),
    serifBold: await doc.embedFont(await readFont(`${F}LiberationSerif-Bold.ttf`), { subset: true }),
    serifItalic: await doc.embedFont(await readFont(`${F}LiberationSerif-Italic.ttf`), { subset: true }),
    serifBoldItalic: await doc.embedFont(await readFont(`${F}LiberationSerif-BoldItalic.ttf`), { subset: true }),
    sans: await doc.embedFont(await readFont(`${F}LiberationSans-Regular.ttf`), { subset: true }),
    sansBold: await doc.embedFont(await readFont(`${F}LiberationSans-Bold.ttf`), { subset: true }),
    sansItalic: await doc.embedFont(await readFont(`${F}LiberationSans-Italic.ttf`), { subset: true }),
    sansBoldItalic: await doc.embedFont(await readFont(`${F}LiberationSans-BoldItalic.ttf`), { subset: true }),
    // Carlito: GSUB-stripped copies in assets/fonts (Calibri-style default ligatures
    // like "ch"/"st"/"tt i" produce glyphs pdf-lib fails to map) and embedded WITHOUT
    // subsetting (pdf-lib's fontkit subsetting collides glyph codes across drawText calls).
    carlito: await doc.embedFont(await readFont(assetPath("assets", "fonts", "Carlito-Regular-noGSUB.ttf")), { subset: false }),
    carlitoBold: await doc.embedFont(await readFont(assetPath("assets", "fonts", "Carlito-Bold-noGSUB.ttf")), { subset: false }),
    carlitoItalic: await doc.embedFont(await readFont(assetPath("assets", "fonts", "Carlito-Italic-noGSUB.ttf")), { subset: false }),
    carlitoBoldItalic: await doc.embedFont(await readFont(assetPath("assets", "fonts", "Carlito-BoldItalic-noGSUB.ttf")), { subset: false }),
    fallback: await doc.embedFont(await readFont(`${F}DejaVuSans.ttf`), { subset: true }),
  };
  /* Paper studio — the serif keys ARE the body face: remap them to the
   * chosen family. Everything else (cover labels use carlito, MS tables use
   * sans) keeps its own identity. Wrapping re-measures automatically, so
   * pagination adapts without any layout changes. */
  if (settings.fontFace === "sans") {
    fonts.serif = fonts.sans;
    fonts.serifBold = fonts.sansBold;
    fonts.serifItalic = fonts.sansItalic;
    fonts.serifBoldItalic = fonts.sansBoldItalic;
  } else if (settings.fontFace === "carlito") {
    fonts.serif = fonts.carlito;
    fonts.serifBold = fonts.carlitoBold;
    fonts.serifItalic = fonts.carlitoItalic;
    fonts.serifBoldItalic = fonts.carlitoBoldItalic;
  }

  const assets = new Map<string, Asset>();
  const rects = new Map<string, number[] | null>();
  const paths = new Set<string>();
  const optFigPaths = new Set<string>();
  for (const q of questions) {
    for (const p of collectFigurePaths(q)) paths.add(p);
    if (q.optionsFigure && !(q.options.length === 4)) optFigPaths.add(q.optionsFigure.path);
    for (const f of q.stem?.figures ?? []) rects.set(f.path, f.rect ?? null);
    for (const p of q.parts ?? []) {
      for (const f of p.figures ?? []) rects.set(f.path, f.rect ?? null);
      for (const sp of p.subparts ?? []) for (const f of sp.figures ?? []) rects.set(f.path, f.rect ?? null);
    }
    if (q.optionsFigure) rects.set(q.optionsFigure.path, q.optionsFigure.rect ?? null);
  }
  const optFracsByPath = new Map<string, number[]>();
  const rawBytes = new Map<string, Uint8Array>();
  /** Figure bytes with a serverless fallback: local disk first (dev, gates,
   *  standalone — zero latency, and pipeline-absolute paths only exist
   *  there), then HTTP from the deployment origin when the file is not on
   *  disk (Vercel serves public/figures as static assets that are NOT inside
   *  the function bundle). Both paths yield identical bytes — the sha256 the
   *  pipeline recorded is verified at seed time, and a 404 still hard-fails
   *  the guardrail below. */
  const readFigureBytes = async (p: string): Promise<Uint8Array> => {
    try {
      return new Uint8Array(await fs.readFile(figureAssetPath(p)));
    } catch (err) {
      // only machine-local files (pipeline-absolute, inside the project root)
      // have no URL form — public-relative "/figures/…" is fetchable
      const machineLocal = isAbsolute(p) && p.startsWith(PROJECT_ROOT + "/");
      if (machineLocal || !figureOrigin) throw err;
    }
    const res = await fetch(`${figureOrigin}${p.startsWith("/") ? p : `/${p}`}`);
    if (!res.ok) {
      throw new Error(`figure ${p}: not on disk, HTTP ${res.status} from ${figureOrigin}`);
    }
    return new Uint8Array(await res.arrayBuffer());
  };
  // RENDER GUARDRAIL: a missing figure asset is a hard error, never a silently
  // degraded paper. The old behaviour (skip + rely on QA) is what let a lost
  // diagram reach a user unseen — now the export fails with the exact paths.
  const loadFailures: Array<{ path: string; reason: string }> = [];
  /* Byte fetches and option-row fraction measurement run in PARALLEL (each
   * HTTP-fetched figure is one round trip on serverless); pdf-lib embedding
   * stays sequential — embedPng mutates the document. The failure collection
   * is identical to the old serial loop: every failed path lands in
   * loadFailures and the guardrail refuses the paper. */
  const fetched: Array<[string, Uint8Array | null]> = await Promise.all(
    [...paths].map(async (p): Promise<[string, Uint8Array | null]> => {
      try {
        const bytes = await readFigureBytes(p);
        if (optFigPaths.has(p)) {
          const fracs = await optionRowFracs(bytes);
          if (fracs && fracs.length) optFracsByPath.set(p, fracs);
        }
        return [p, bytes];
      } catch (e: any) {
        loadFailures.push({ path: p, reason: e?.message ?? "read/embed failed" });
        return [p, null];
      }
    }),
  );
  for (const [p, bytes] of fetched) {
    if (!bytes) continue;
    try {
      // photo credits print as real text from figure DATA (pipeline v2.1
      // captures them and pre-trims the crops above the credit line) — no
      // pixel trimming here anymore
      rawBytes.set(p, bytes);
      const img = await doc.embedPng(bytes);
      assets.set(p, { img, w: img.width, h: img.height });
    } catch (e: any) {
      loadFailures.push({ path: p, reason: e?.message ?? "read/embed failed" });
    }
  }
  if (loadFailures.length) {
    throw new Error(
      `[render guardrail] ${loadFailures.length} figure asset(s) failed to load — refusing to emit a silently degraded paper: ` +
      loadFailures.slice(0, 8).map((f) => f.path).join(", ") + (loadFailures.length > 8 ? " …" : ""),
    );
  }

  // phase 4: a crop fully contained in a sibling crop of the same question is
  // dropped only when the container's pixels agree (kills the duplicated
  // "Not to scale" boxes cut both standalone and inside the diagram)
  const dedupeDropped: string[] = [];
  if (questions.length > 1) {
    const dropped = new Set<string>();
    for (const q of questions) {
      const figs = collectQuestionFigures(q);
      for (const a of figs) {
        for (const b of figs) {
          if (a === b || !a.rect || !b.rect || a.rect.length !== 4 || b.rect.length !== 4) continue;
          if ((a.page ?? -1) !== (b.page ?? -2)) continue;
          const [ax0, ay0, ax1, ay1] = a.rect, [bx0, by0, bx1, by1] = b.rect;
          const contained = ax0 <= bx0 + 0.5 && ay0 <= by0 + 0.5 && ax1 >= bx1 - 0.5 && ay1 >= by1 - 0.5
            && (ax0 !== bx0 || ay0 !== by0 || ax1 !== bx1 || ay1 !== by1);
          if (!contained || dropped.has(b.path)) continue;
          if (await inkAgrees(a.path, a.rect, b.path, b.rect, rawBytes)) dropped.add(b.path);
        }
      }
    }
    if (dropped.size) {
      dedupeDropped.push(...dropped);
      console.warn(`[render] containment dedupe dropped ${dropped.size} duplicate crop(s): ${[...dropped].join(", ")}`);
      const keep = (f: { path: string }) => !dropped.has(f.path);
      for (const q of questions) {
        if (q.stem?.figures) q.stem.figures = q.stem.figures.filter(keep);
        for (const p of q.parts ?? []) {
          (p as Part).figures = ((p as Part).figures ?? []).filter(keep);
          for (const sp of (p as Part).subparts ?? []) sp.figures = (sp.figures ?? []).filter(keep);
        }
      }
    }
  }

  const totalMarks = questions.reduce((a, q) => a + q.totalMarks, 0);
  // C2: paper numbering is Section A first (MCQs 1..m), then Section B (m+1..n).
  // The mark scheme tables are regenerated from this same map, whatever order
  // the questions arrive in (site export, sample script, future strategies).
  const mcqQs = questions.filter((q) => q.type === "mcq");
  const writtenQs = questions.filter((q) => q.type !== "mcq");
  const numById = new Map<string, number>([
    ...mcqQs.map((q, i) => [q.questionId, i + 1] as [string, number]),
    ...writtenQs.map((q, i) => [q.questionId, mcqQs.length + i + 1] as [string, number]),
  ]);
  const ctx: Ctx = { doc, page: doc.addPage([PAGE_W, PAGE_H]), y: 0, fonts, accent: rgb(0, 0, 0), accentSoft: rgb(0, 0, 0), chrome: true, pubCode: profile.pubCode };
  // Paper studio: accent furniture colours + exam-chrome switch ride the ctx
  const PAPER_ACCENTS_MOD = await import("@/lib/paper-settings").then((m) => m.PAPER_ACCENTS);
  const accentDef = PAPER_ACCENTS_MOD[settings.accent];
  ctx.accent = rgb(...accentDef.rgb);
  ctx.accentSoft = rgb(...accentDef.softRgb);
  ctx.chrome = settings.examChrome;
  // render audit: collect every drawn figure for the emission invariant + gate
  const audit: FigureAudit = { figures: [] };
  ctx.audit = audit;
  ctx.runToQid = new Map(questions.map((q, i) => {
    const num = numById.get(q.questionId) ?? i + 1;
    return [`q${num}`, q.questionId] as [string, string];
  }));

  /** gate-only: the qp block plan + the engine's own pagination, captured
   *  before drawing (see BuildOptions.exposePlan) */
  let exposedPlan: { blocks: unknown[]; pages: unknown[][] } | undefined;

  if (mode === "qp") {
    const noCover = settings.coverStyle === "none";
    if (!noCover) {
      if (settings.coverStyle === "clean") drawCleanCoverQp(ctx, profile, totalMarks, orgName, settings);
      else drawCoverQp(ctx, profile, totalMarks, orgName, settings);
    }

    const mcqs = mcqQs;
    const written = writtenQs;
    const blocks: Block[] = [];
    if (mcqs.length) {
      blocks.push({ kind: "secHead", title: "SECTION A", sub: "Answer ALL questions.", h: 44, run: "secA" });
      const instrText = `For questions 1\u2013${mcqs.length}, in Section A, select one answer from A to D and put a cross in the box \u2610. If you change your mind, put a line through the box \u2610 and then mark your new answer with a cross \u2610.`;
      const instrWords = tokenizeWithBoxes(`**${instrText}**`, true);   // real block is fully bold
      const instrLines = wrapRuns(instrWords, fonts, BODY, 508).length;
      // tail 14.2: real last instruction line → first stem = 28.2 (132.4→160.6,
      // jan-2023; the old +10 closed the block 4.2pt early)
      blocks.push({ kind: "instr", words: instrWords, h: 4 + instrLines * 14 + 14.2, run: "secA" });
      mcqs.forEach((q, i) => blocks.push(...planQuestion(q, i + 1, assets, rects, fonts, optFracsByPath)));
      if (settings.sectionTotals) blocks.push({ kind: "secTotal", text: `TOTAL FOR SECTION A = ${mcqs.reduce((a, q) => a + q.totalMarks, 0)} ${marksWord(mcqs.reduce((a, q) => a + q.totalMarks, 0))}`, h: 32 });
      // Section B opens on a fresh page — but only when a Section B follows;
      // in MCQ-only papers the break would strand the paper total alone
      if (written.length) blocks.push({ kind: "brk", h: 0 });
    }
    if (written.length) {
      // h 52.1: real sub baseline → first Section B stem = 28.1 (94.5→122.6,
      // jan-2023) on top of the shared 24pt title→sub pitch; 44 closed 8.1 early
      blocks.push({ kind: "secHead", title: "SECTION B", sub: "Answer ALL questions in the spaces provided.", h: 52.1, run: "secB" });
      // Paper-flow policy: a written question OPENS ON A FRESH PAGE — the page
      // where question N ends must never also open question N+1 (teacher
      // request, 2026-12). brk is the engine's unconditional section-break
      // flush (an empty flush is a no-op → no blank pages); flow rules inside
      // a question are untouched. The FIRST written question shares the
      // SECTION B header's page; MCQs keep the real booklet's continuous
      // Section A flow; totals ride the last question's page. Identical
      // insertion in qp-plan.ts planQpSections — the engines must not drift.
      written.forEach((q, i) => {
        if (i > 0) blocks.push({ kind: "brk", h: 0 });
        blocks.push(...planQuestion(q, mcqs.length + i + 1, assets, rects, fonts, optFracsByPath));
      });
      if (settings.sectionTotals) blocks.push({ kind: "secTotal", text: `TOTAL FOR SECTION B = ${written.reduce((a, q) => a + q.totalMarks, 0)} ${marksWord(written.reduce((a, q) => a + q.totalMarks, 0))}`, h: 32 });
    }
    if (settings.sectionTotals) blocks.push({ kind: "secTotal", text: `TOTAL FOR PAPER = ${totalMarks} ${marksWord(totalMarks)}`, h: 16 });

    const usable = LIMIT - TOP_FIRST;
    const pages = paginate(blocks, usable);
    exposedPlan = opts?.exposePlan
      ? { blocks: blocks as unknown as unknown[], pages: pages as unknown as unknown[][] }
      : undefined;
    const optRowsByPage = new Map<number, number[]>();   // doc page index → option baselines
    for (let pi = 0; pi < pages.length; pi++) {
      /* coverless papers: the FIRST content page reuses the page the ctx
       * opened with (no cover preceded it); numbering shifts down by one */
      if (pi > 0 || !noCover) ctx.page = doc.addPage([PAGE_W, PAGE_H]);
      ctx.y = TOP_FIRST;
      const optRows: number[] = [];
      renderQPBlocks(ctx, pages[pi], optRows);
      // key = the page's DOC index: cover → pi+1 (cover is index 0); no cover → pi
      optRowsByPage.set(noCover ? pi : pi + 1, optRows);
    }
    // Paper studio: additional working pages — before the formula sheet
    for (let k = 0; k < settings.extraPages; k++) {
      ctx.page = doc.addPage([PAGE_W, PAGE_H]);
      const label = "ADDITIONAL SPACE FOR WORKING";
      T(ctx, label, centerX(ctx, label, 8.5, ctx.fonts.carlitoBold, PAGE_W / 2), 70.5, 8.5, ctx.fonts.carlitoBold, STRIP_C, 1.8);
    }
    // formula pages: content only — decorations applied uniformly below
    const qpPageCount = doc.getPageCount();          // cover (if any) + question pages + extras
    if (settings.formulaSheet) drawFormulaPages(ctx, profile);
    const total = doc.getPageCount();
    const pagesAll = doc.getPages();
    const firstContent = noCover ? 0 : 1;
    for (let i = firstContent; i < total; i++) {
      ctx.page = pagesAll[i];
      const pageNum = i + 1;
      const isFormula = settings.formulaSheet && pageNum > qpPageCount;
      const turnOver = pageNum % 2 === 1 && pageNum !== total && !isFormula;
      decorateQPPage(ctx, pageNum, turnOver, optRowsByPage.get(i) ?? []);
    }
  } else {
    const now = new Date();
    const dateLabel = now.toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "Asia/Dhaka" });
    drawMsCover(ctx, profile, dateLabel, orgName, settings);

    // page 2 — about
    msFlowPage(ctx);
    msFlow(ctx, [
      { kind: "h1", text: "About this paper" },
      { kind: "p", text: "This topical paper is compiled from publicly available Pearson Edexcel International Advanced Level question papers and mark schemes. Questions are selected by topic so that a single paper targets one area of the specification, and every question keeps its original wording, figures and mark allocation. Every mark scheme in this publication is generated from the official Pearson Edexcel mark scheme for the source question." },
      { kind: "gap", gapAfter: 60 },
      { kind: "p", text: dateLabel },
      ...(orgName ? [{ kind: "p" as const, text: orgName }] : []),
      ...(settings.orgSub ? [{ kind: "p" as const, text: settings.orgSub }] : []),
      { kind: "p", text: "All the material in this publication is copyright" },
      { kind: "p", text: "Questions \u00a9 Pearson Education Ltd" },
    ]);

    // page 3+ — general marking guidance and notes
    msFlowPage(ctx);
    msFlow(ctx, [
      { kind: "h1", text: "General Marking Guidance" },
      { kind: "gap", gapAfter: 8 },
      { kind: "bullet", text: "All candidates must receive the same treatment. Examiners must mark the first candidate in exactly the same way as they mark the last." },
      { kind: "bullet", text: "Mark schemes should be applied positively. Candidates must be rewarded for what they have shown they can do rather than penalised for omissions." },
      { kind: "bullet", text: "Examiners should mark according to the mark scheme not according to their perception of where the grade boundaries may lie." },
      { kind: "bullet", text: "There is no ceiling on achievement. All marks on the mark scheme should be used appropriately." },
      { kind: "bullet", text: "All the marks on the mark scheme are designed to be awarded. Examiners should always award full marks if deserved, i.e. if the answer matches the mark scheme. Examiners should also be prepared to award zero marks if the candidate\u2019s response is not worthy of credit according to the mark scheme." },
      { kind: "bullet", text: "Where some judgement is required, mark schemes will provide the principles by which marks will be awarded and exemplification may be limited." },
      { kind: "bullet", text: "When examiners are in doubt regarding the application of the mark scheme to a candidate\u2019s response, the team leader must be consulted." },
      { kind: "bullet", text: "Crossed out work should be marked UNLESS the candidate has replaced it with an alternative response." },
      { kind: "gap", gapAfter: 16 },
      { kind: "h1", text: "Mark scheme notes" },
      { kind: "gap", gapAfter: 6 },
      { kind: "h2", text: "Underlying principle" },
      { kind: "p", text: "The mark scheme will clearly indicate the concept that is being rewarded, backed up by examples. It is not a set of model answers." },
      { kind: "gap", gapAfter: 10 },
      { kind: "num", text: "1. Mark scheme format" },
      { kind: "num", text: "1.1 You will not see \u2018wtte\u2019 (words to that effect). Alternative correct wording should be credited in every answer unless the ms has specified specific words that must be present. Such words will be indicated by underlining e.g. \u2018resonance\u2019" },
      { kind: "num", text: "1.2 Bold lower case will be used for emphasis." },
      { kind: "num", text: "1.3 Round brackets ( ) indicate words that are not essential e.g. \u201c(hence) distance is increased\u201d." },
      { kind: "num", text: "1.4 Square brackets [ ] indicate advice to examiners or examples e.g. [Do not accept gravity] [ecf]." },
      { kind: "gap", gapAfter: 8 },
      { kind: "num", text: "2. Unit error penalties" },
      { kind: "num", text: "2.1 A separate mark is not usually given for a unit but a missing or incorrect unit will normally mean that the final calculation mark will not be awarded." },
      { kind: "num", text: "2.2 Incorrect use of case e.g. \u2018Watt\u2019 or \u2018w\u2019 will not be penalised." },
      { kind: "num", text: "2.3 There will be no unit penalty applied in \u2018show that\u2019 questions or in any other question where the units to be used have been given, for example in a spreadsheet." },
      { kind: "num", text: "2.4 The same missing or incorrect unit will not be penalised more than once within one question (one clip in epen)." },
      { kind: "num", text: "2.5 Occasionally, it may be decided not to penalise a missing or incorrect unit e.g. the candidate may be calculating the gradient of a graph, resulting in a unit that is not one that should be known and is complex." },
      { kind: "num", text: "2.6 The mark scheme will indicate if no unit error penalty is to be applied by means of [no ue]." },
      { kind: "gap", gapAfter: 8 },
      { kind: "num", text: "3. Significant figures" },
      { kind: "num", text: "3.1 Use of an inappropriate number of significant figures in the theory papers will normally only be penalised in \u2018show that\u2019 questions where use of too few significant figures has resulted in the candidate not demonstrating the validity of the given answer." },
      { kind: "num", text: "3.2 The use of g = 10 m s^{-2} or 10 N kg^{-1} instead of 9.81 m s^{-2} or 9.81 N kg^{-1} will be penalised by one mark (but not more than once per clip). Accept 9.8 m s^{-2} or 9.8 N kg^{-1}" },
      { kind: "gap", gapAfter: 8 },
      { kind: "num", text: "4. Calculations" },
      { kind: "num", text: "4.1 Bald (i.e. no working shown) correct answers score full marks unless in a \u2018show that\u2019 question." },
      { kind: "num", text: "4.2 If a \u2018show that\u2019 question is worth 2 marks then both marks will be available for a reverse working; if it is worth 3 marks then only 2 will be available." },
      { kind: "num", text: "4.3 Use of the formula means that the candidate demonstrates substitution of physically correct values, although there may be conversion errors e.g. power of 10 error." },
      { kind: "num", text: "4.4 Recall of the correct formula will be awarded when the formula is seen or implied by substitution." },
      { kind: "num", text: "4.5 The mark scheme will show a correctly worked answer for illustration only." },
      { kind: "num", text: "4.6 Example of mark scheme for a calculation:" },
      { kind: "indent", text: "\u2018Show that\u2019 calculation of weight" },
      { kind: "indent", text: "Use of L \u00d7 W \u00d7 H" },
      { kind: "indent", text: "Substitution into density equation with a volume and density" },
      { kind: "indent", text: "Correct answer [49.4 (N)] to at least 3 sig fig. [No ue]" },
      { kind: "indent", text: "[If 5040 g rounded to 5000 g or 5 kg, do not give 3rd mark; if conversion to kg is omitted and then answer fudged, do not give 3rd mark]" },
      { kind: "indent", text: "[Bald answer scores 0, reverse calculation 2/3]" },
      { kind: "indent", text: "Example of answer:" },
      { kind: "indent", text: "80 cm \u00d7 50 cm \u00d7 1.8 cm = 7200 cm^{3}" },
      { kind: "indent", text: "7200 cm^{3} \u00d7 0.70 g cm^{-3} = 5040 g" },
      { kind: "indent", text: "5040 \u00d7 10^{-3} kg \u00d7 9.81 N/kg" },
      { kind: "indent", text: "= 49.4 N" },
      { kind: "gap", gapAfter: 8 },
      { kind: "num", text: "5. Quality of Written Communication" },
      { kind: "num", text: "5.1 Indicated by QoWC in mark scheme. QWC \u2013 Work must be clear and organised in a logical manner using technical wording where appropriate." },
      { kind: "num", text: "5.2 Usually it is part of a max mark, the final mark not being awarded unless the QoWC condition has been satisfied." },
      { kind: "gap", gapAfter: 8 },
      { kind: "num", text: "6. Graphs" },
      { kind: "num", text: "6.1 A mark given for axes requires both axes to be labelled with quantities and units, and drawn the correct way round." },
      { kind: "num", text: "6.2 Sometimes a separate mark will be given for units or for each axis if the units are complex. This will be indicated on the mark scheme." },
      { kind: "num", text: "6.3 A mark given for choosing a scale requires that the chosen scale allows all points to be plotted, spreads plotted points over more than half of each axis and is not an awkward scale e.g. multiples of 3, 7 etc." },
      { kind: "num", text: "6.4 Points should be plotted to within 1 mm:" },
      { kind: "indent", text: "\u2022 Check the two points furthest from the best line. If both OK award mark." },
      { kind: "indent", text: "\u2022 If either is 2 mm out do not award mark." },
      { kind: "indent", text: "\u2022 If both are 1 mm out do not award mark." },
      { kind: "indent", text: "\u2022 If either is 1 mm out then check another two and award mark if both of these OK, otherwise no mark." },
      { kind: "indent", text: "\u2022 For a line mark there must be a thin continuous line which is the best-fit line for the candidate\u2019s results." },
    ]);

    // mark scheme tables
    ctx.page = doc.addPage([PAGE_W, PAGE_H]);
    ctx.y = 0;
    const trs = buildMsTables(questions, numById, assets, fonts);
    renderMsTables(ctx, trs);
  }

  // RENDER GUARDRAIL — figure emission invariant, mode-scoped:
  //   qp mode owes every QP figure (stem / parts / subparts / options);
  //   ms mode owes every marking-point crop (the mark scheme's own images).
  // A figure that never reaches the page is the missing-diagram defect class;
  // this makes it a thrown error listing the exact question + path.
  const expected = new Map<string, number>(); // path -> expected draw count
  const byQuestion = new Map<string, Set<string>>();
  if (mode === "qp") {
    for (const q of questions) {
      const figs = collectQuestionFigures(q).map((f) => (f as { path: string }).path);
      if (q.optionsFigure) figs.push(q.optionsFigure.path);
      const seen = new Set<string>();
      for (const fp of figs) {
        if (dedupeDropped.includes(fp) || seen.has(fp)) continue;
        seen.add(fp);
        expected.set(fp, (expected.get(fp) ?? 0) + 1);
      }
      byQuestion.set(q.questionId, seen);
    }
  } else {
    for (const q of questions) {
      const seen = new Set<string>();
      for (const row of q.ms?.rows ?? []) {
        for (const mp of row.markingPoints ?? []) {
          if (!mp.image || seen.has(mp.image)) continue;
          seen.add(mp.image);
          expected.set(mp.image, (expected.get(mp.image) ?? 0) + 1);
        }
      }
      if (seen.size) byQuestion.set(q.questionId, seen);
    }
  }
  const drawn = new Map<string, number>();
  for (const f of audit.figures) drawn.set(f.path, (drawn.get(f.path) ?? 0) + 1);
  const notDrawn: string[] = [];
  for (const [fp, want] of expected) {
    const got = drawn.get(fp) ?? 0;
    if (got < want) notDrawn.push(fp);
  }
  if (notDrawn.length) {
    const offenders = notDrawn.slice(0, 6).map((fp) => {
      const qs = [...byQuestion.entries()].filter(([, set]) => set.has(fp)).map(([q]) => q);
      return `${fp} (${qs.join(", ") || "ms"})`;
    });
    throw new Error(
      `[render guardrail] ${notDrawn.length} payload figure(s) never reached the page — refusing to emit a paper with missing diagrams: ` +
      offenders.join("; "),
    );
  }

  // custom watermark — light diagonal text stamped on every page (drawn last)
  if (watermark) {
    const wmFont = fonts.carlitoBold;
    const wmLen = wmFont.widthOfTextAtSize(watermark, 1);
    if (wmLen > 0) {
      const wmSize = Math.min(110, 640 / wmLen);
      const wmW = wmFont.widthOfTextAtSize(watermark, wmSize);
      const cosA = Math.SQRT1_2, sinA = Math.SQRT1_2;   // 45°
      for (const page of doc.getPages()) {
        page.drawText(watermark, {
          x: PAGE_W / 2 - (wmW / 2) * cosA,
          y: PAGE_H / 2 - (wmW / 2) * sinA,
          size: wmSize,
          font: wmFont,
          color: rgb(0.55, 0.55, 0.55),
          opacity: 0.15,
          rotate: degrees(45),
        });
      }
    }
  }

  return { bytes: await doc.save(), figures: audit.figures, profile, ...(exposedPlan ? { plan: exposedPlan } : {}) };
}
