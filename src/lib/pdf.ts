/**
 * Quanta exam-paper PDF engine (pdf-lib) — v4 "Pearson replica".
 *
 * Every measurement below was taken from a real WPH11/01 paper (June 2021)
 * with pymupdf so the output is a striking visual replica of the original
 * booklet: same framed content area, "DO NOT WRITE IN THIS AREA" edge
 * strips, binding bars, crop marks, barcode footers, Times-body /
 * Myriad-headings typography, dotted answer spaces, "(Total for Question
 * N = M marks)" closures and the printed list of data, formulae and
 * relationships.  The mark scheme mirrors the official tables
 * (Question Number | Answer | Mark) including the General Marking
 * Guidance front matter.
 *
 * Figures are drawn at their NATURAL size (source crops carry the original
 * PDF rect, or were rendered at zoom 2.6) so figure text matches the 12pt
 * body text and figures sit left-aligned on the text grid — they belong on
 * the page instead of floating in oversized boxes.
 *
 * Block convention: ctx.y is the baseline (top-based) of the last drawn
 * text line.  A block draws its first visual element below that baseline
 * (padTop) and reports h = padTop + content + padBottom, leaving ctx.y at
 * the next block's first baseline.
 */
import { PDFDocument, rgb, PDFFont, PDFImage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { Question, Part, SubPart, Option } from "@/lib/types";

/* ----------------------------------------------------------- geometry (top-based pts) */
const PAGE_W = 595.28;
const PAGE_H = 841.89;

const FRAME = { x0: 35, y0: 36.4, x1: 560.3, y1: 794.1, r: 6 };   // frame on question pages
const NUM_X = 42.5;          // question number x
const RIGHT = 510.2;         // right edge of question text / totals / marks
const RULE_X0 = 42.5, RULE_X1 = 552.8;   // hairline rule under MCQ totals
const DOT_X1 = 545;          // dotted answer lines end
const TOP_FIRST = 70.5;      // first text baseline on a content page
const LIMIT = 780;           // last allowed baseline
const BODY = 12;             // body text size (Times 12 in the real paper)
const LH = 14;               // body leading
const OPT_PITCH = 24;        // MCQ option baseline pitch
const ROW = 22;              // dotted answer row pitch
const ZOOM = 2.6;            // pipeline crop zoom → px / ZOOM = natural pt

const INK = rgb(0.12, 0.12, 0.13);
const FRAME_C = rgb(0.65, 0.66, 0.67);
const STRIP_C = rgb(0.577, 0.586, 0.596);
const RULE_C = rgb(0.577, 0.586, 0.596);
const DOT_C = rgb(0.42, 0.43, 0.44);
const BOXFILL = rgb(0.86, 0.868, 0.872);
const TEAL = rgb(0.18, 0.64, 0.81);
const HEADFILL = rgb(0.902, 0.902, 0.902);
const TOTALFILL = rgb(0.937, 0.937, 0.937);
const GRAY6 = rgb(0.427, 0.432, 0.442);   // cover box stroke
const DARK = rgb(0.345, 0.348, 0.356);    // paper-reference box fill
const BLACK = rgb(0.1, 0.1, 0.1);

const F = "/usr/share/fonts/truetype/liberation/";
const F_DEJAVU = "/usr/share/fonts/truetype/dejavu/";

const ty = (yTop: number) => PAGE_H - yTop;   // top-based → pdf-lib

/* ---------------------------------------------------------------- text */
function sanitize(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\u2009\u200a\u202f\u00a0\u2007\u2008]/g, " ")
    .replace(/\u2212/g, "-")
    .replace(/\u2011/g, "-")
    .replace(/\u20d7/g, "")
    .replace(/\u0da5/g, "\u221a")
    .replace(/\u0d6b/g, "(")
    .replace(/\u0d6f/g, ")")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u0d00-\u0dff]/g, "");
}

type Seg = { text: string; sup: boolean; sub: boolean };

function parseSegments(text: string): Seg[] {
  const segs: Seg[] = [];
  const re = /(\^\{([^}]*)\})|(_\{([^}]*)\})/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) segs.push({ text: sanitize(text.slice(last, m.index)), sup: false, sub: false });
    if (m[2] !== undefined) segs.push({ text: sanitize(m[2]), sup: true, sub: false });
    else if (m[4] !== undefined) segs.push({ text: sanitize(m[4]), sup: false, sub: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) segs.push({ text: sanitize(text.slice(last)), sup: false, sub: false });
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

type Run = { text: string; sup: boolean; sub: boolean; fb: boolean; b?: boolean; box?: boolean };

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
  sans: PDFFont; sansBold: PDFFont;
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
  const fs = r.sup || r.sub ? size * 0.58 : size;
  const f = r.fb ? fonts.fallback : r.b ? fonts.serifBold : fonts.serif;
  return f.widthOfTextAtSize(r.text, fs);
}

/** advance width measured with the SAME fonts that will draw the run */
function advWidth(r: Run, reg: PDFFont, bold: PDFFont, fb: PDFFont, size: number): number {
  if (r.box) return 12.8;
  const fs = r.sup || r.sub ? size * 0.58 : size;
  return (r.fb ? fb : r.b ? bold : reg).widthOfTextAtSize(r.text, fs);
}

/** word-wrap runs; pure — used to measure AND draw. */
function wrapRuns(words: Run[][], fonts: Fonts, size: number, width: number): Run[][] {
  const lines: Run[][] = [];
  let cur: Run[][] = [];
  let w = 0;
  const push = () => { if (cur.length) { lines.push(cur.flat()); cur = []; w = 0; } };
  for (const word of words) {
    const ww = word.reduce((a, r) => a + runWidth(r, fonts, size), 0);
    if (w + ww > width && w > 0) push();
    if (ww > width && !word[0].box) {
      for (const r of word) {
        let rest = r.text;
        const fs = r.sup || r.sub ? size * 0.58 : size;
        while (rest.length) {
          let n = 1;
          while (n < rest.length && (r.fb ? fonts.fallback : r.b ? fonts.serifBold : fonts.serif).widthOfTextAtSize(rest.slice(0, n + 1), fs) <= width) n++;
          cur.push([{ ...r, text: rest.slice(0, n) }]);
          w += (r.fb ? fonts.fallback : r.b ? fonts.serifBold : fonts.serif).widthOfTextAtSize(rest.slice(0, n), fs);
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

type Block =
  | { kind: "secHead"; title: string; sub: string; h: number; soft: boolean; keep?: string }
  | { kind: "instr"; words: Run[][]; h: number; soft: boolean; keep?: string }
  | { kind: "qstem"; num: string; numBold: boolean; words: Run[][]; x: number; wrapX: number; w: number; h: number; soft: boolean; keep?: string }
  | { kind: "partFirst"; label: string; labelX: number; words: Run[][]; x: number; w: number; h: number; soft: boolean; keep?: string }
  | { kind: "para"; words: Run[][]; x: number; w: number; size: number; font: FKey; lh: number; h: number; soft: boolean; keep?: string }
  | { kind: "fig"; path: string; img: PDFImage; dw: number; dh: number; x: number; h: number; soft: boolean; keep?: string }
  | { kind: "opts"; options: Option[]; x: number; h: number; soft: boolean; keep?: string }
  | { kind: "optsFig"; path: string; img: PDFImage; dw: number; dh: number; h: number; soft: boolean; keep?: string }
  | { kind: "marks"; n: number; h: number; soft: boolean; keep?: string }
  | { kind: "answer"; labels: string[]; extra: number; x: number; h: number; soft: boolean; splittable: boolean; keep?: string }
  | { kind: "qtotal"; text: string; rule: boolean; h: number; soft: boolean; keep?: string }
  | { kind: "secTotal"; text: string; h: number; soft: boolean; keep?: string };

const blockH = (b: { h: number }) => b.h;

/** natural draw size for a cropped figure: original rect when known, else px/ZOOM */
function naturalSize(a: Asset, rect?: number[] | null): { w: number; h: number } {
  if (rect && rect.length === 4 && rect[2] > rect[0] && rect[3] > rect[1]) {
    return { w: rect[2] - rect[0], h: rect[3] - rect[1] };
  }
  return { w: a.w / ZOOM, h: a.h / ZOOM };
}

function figBlock(path: string, assets: Map<string, Asset>, rects: Map<string, number[] | null>, x: number, maxW: number, maxH: number, keep?: string): Block | null {
  const a = assets.get(path);
  if (!a) return null;
  const n = naturalSize(a, rects.get(path) ?? null);
  const scale = Math.min(maxW / n.w, maxH / n.h, 1);
  const dw = n.w * scale, dh = n.h * scale;
  return { kind: "fig", path, img: a.img, dw, dh, x, h: 10 + dh + 10, soft: true, keep };
}

function paraBlock(text: string, x: number, w: number, fonts: Fonts, opts: Partial<{ size: number; font: FKey; lh: number }> = {}): Block {
  const size = opts.size ?? BODY;
  const lh = opts.lh ?? LH;
  const words = tokenizeBold(text, false);
  const lines = wrapRuns(words, fonts, size, w);
  return {
    kind: "para", words, x, w, size, font: opts.font ?? "serif", lh,
    h: Math.max(1, lines.length) * lh, soft: true,
  };
}

/** trailing "X =" lines become inline answer labels */
function isLabelLine(s: string): string | null {
  const m = s.trim().match(/^([A-Za-z ()α-ω]{0,26}?[a-zA-Z)])\s*=\s*$/);
  return m ? `${m[1].trim()} =` : null;
}

function planPart(
  part: Part | SubPart,
  level: number,
  assets: Map<string, Asset>,
  rects: Map<string, number[] | null>,
  fonts: Fonts,
  keepId?: string,
): Block[] {
  const blocks: Block[] = [];
  const labelX = level === 0 ? 60.9 : level === 1 ? 74.9 : 86;
  const textX = level === 0 ? 88 : level === 1 ? 102 : 113;
  const maxFigW = RIGHT - labelX - 8;
  const maxFigH = level === 0 ? 250 : 220;
  const label = "label" in part && part.label ? `(${part.label})` : null;

  for (const f of part.figures ?? []) {
    if (f.position === "before" && (f.afterLine == null || f.afterLine === 0)) {
      const b = figBlock(f.path, assets, rects, labelX, maxFigW, maxFigH);
      if (b) blocks.push(b);
    }
  }
  const ownBegin = blocks.length;
  if (label) {
    const raw = (part.lines ?? []).map((l) => sanitize(l));
    const tailLabels: string[] = [];
    let end = raw.length;
    while (end > 1) {
      const cand = isLabelLine(raw[end - 1]);
      if (!cand) break;
      tailLabels.unshift(cand);
      end--;
    }
    const body = raw.slice(0, end);
    // first body line shares its baseline with the "(a)" label
    const firstText = body[0] ?? "";
    const firstW = Math.max(40, RIGHT - textX);
    blocks.push({
      kind: "partFirst", label, labelX, words: tokenizeBold(firstText, false),
      x: textX, w: firstW, h: LH, soft: false,
    });
    for (let i = 1; i < body.length; i++) {
      const f = (part.figures ?? []).find((ff) => ff.afterLine === i);
      if (f) { const b = figBlock(f.path, assets, rects, labelX, maxFigW, maxFigH); if (b) blocks.push(b); }
      blocks.push(paraBlock(body[i], textX, RIGHT - textX, fonts));
    }
    for (const f of part.figures ?? []) {
      if (f.position !== "before" && f.afterLine == null) {
        const b = figBlock(f.path, assets, rects, labelX, maxFigW, maxFigH);
        if (b) blocks.push(b);
      }
    }
    const marks = part.marks ?? 0;
    const hasSubs = "subparts" in part ? (part as Part).subparts.length > 0 : false;
    if (marks > 0 && !hasSubs) {
      blocks.push({ kind: "marks", n: marks, h: 14, soft: false });
      const rows = Math.min(14, Math.max(3, marks * 2)) + tailLabels.length;
      const extra = rows - tailLabels.length;
      blocks.push({
        kind: "answer", labels: tailLabels, extra, x: labelX, h: rows * ROW + 4, soft: true, splittable: true,
      });
    } else if (tailLabels.length) {
      blocks.push({ kind: "answer", labels: tailLabels, extra: 0, x: labelX, h: tailLabels.length * ROW, soft: true, splittable: false });
    }
  } else {
    const raw = (part.lines ?? []).map((l) => sanitize(l));
    for (let i = 0; i < raw.length; i++) {
      const f = (part.figures ?? []).find((ff) => ff.afterLine === i);
      if (f) { const b = figBlock(f.path, assets, rects, labelX, maxFigW, maxFigH); if (b) blocks.push(b); }
      blocks.push(paraBlock(raw[i], labelX, RIGHT - labelX, fonts));
    }
    for (const f of part.figures ?? []) {
      if (f.position !== "before" && f.afterLine == null) {
        const b = figBlock(f.path, assets, rects, labelX, maxFigW, maxFigH);
        if (b) blocks.push(b);
      }
    }
    // question-level answer space (e.g. *15 evaluate questions): no per-part marks line
    const marks = part.marks ?? 0;
    if (marks > 0 && !("subparts" in part && (part as Part).subparts.length)) {
      const raw2 = (part.lines ?? []).map((l) => sanitize(l));
      const tailLabels: string[] = [];
      let e2 = raw2.length;
      while (e2 > 1) {
        const cand = isLabelLine(raw2[e2 - 1]);
        if (!cand) break;
        tailLabels.unshift(cand);
        e2--;
      }
      const rows = Math.min(14, Math.max(3, marks * 2)) + tailLabels.length;
      blocks.push({
        kind: "answer", labels: tailLabels, extra: rows - tailLabels.length, x: labelX,
        h: rows * ROW + 4, soft: true, splittable: true,
      });
    }
  }

  const ownEnd = blocks.length;
  if ("subparts" in part) {
    const subIds = (part as Part).subparts.map((_, si) => (keepId ? `${keepId}-${si}` : undefined));
    (part as Part).subparts.forEach((sp, si) => {
      blocks.push(...planPart(sp, level + 1, assets, rects, fonts, subIds[si]));
    });
  }
  // bind the part's own blocks so its label/figure/marks never strand across pages
  if (keepId) {
    const usable = LIMIT - TOP_FIRST;
    let ownH = 0;
    for (let i = ownBegin; i < ownEnd; i++) ownH += blocks[i].h;
    if (ownH <= usable * 0.85) {
      for (let i = ownBegin; i < ownEnd; i++) {
        const b = blocks[i];
        if (b.kind === "answer") blocks[i] = { ...b, splittable: false, soft: false };
        blocks[i] = { ...blocks[i], keep: keepId };
      }
    }
  }
  return blocks;
}

function planQuestion(q: Question, num: number, assets: Map<string, Asset>, rects: Map<string, number[] | null>, fonts: Fonts): Block[] {
  const blocks: Block[] = [];
  const qwc = (q as any).qwc || q.parts.some((p) => (p as Part).qwc);
  const numStr = qwc ? `*${num}` : String(num);
  const numW = fonts.serif.widthOfTextAtSize(numStr, BODY);
  const textX = NUM_X + numW + 6;
  const stemX = textX, stemW = RIGHT - textX, stemWrap = textX + 6.4;
  const stemKeep = `q${num}`;

  const stemLines = (q.stem?.lines ?? []).map((l) => sanitize(l));
  // figures that belong before the first stem line
  for (const f of q.stem.figures ?? []) {
    if (f.afterLine === 0 || (f.afterLine == null && stemLines.length <= 1)) {
      const b = figBlock(f.path, assets, rects, stemX, RIGHT - stemX - 4, 250, stemKeep);
      if (b) blocks.push(b);
    }
  }
  // stem first line carries the question number
  const stemWords = tokenizeBold(stemLines[0] ?? "", false);
  blocks.push({
    kind: "qstem", num: numStr, numBold: q.type === "written", words: stemWords,
    x: stemX, wrapX: stemWrap, w: stemW, h: LH, soft: false, keep: stemKeep,
  });
  for (let i = 1; i < stemLines.length; i++) {
    const f = q.stem.figures?.find((ff) => ff.afterLine === i);
    if (f) { const b = figBlock(f.path, assets, rects, stemWrap, RIGHT - stemWrap - 4, 250); if (b) blocks.push(b); }
    blocks.push(paraBlock(stemLines[i], stemWrap, RIGHT - stemWrap, fonts));
  }
  for (const f of q.stem.figures ?? []) {
    if (f.afterLine == null && stemLines.length > 1) {
      const b = figBlock(f.path, assets, rects, stemX, RIGHT - stemX - 4, 250);
      if (b) blocks.push(b);
    }
  }

  if (q.type === "mcq") {
    if (q.options.length === 4) {
      const pitchOf = (o: Option) => {
        const lines = wrapRuns(tokenizeBold(o.text, false), fonts, BODY, RIGHT - 97.5).length;
        return Math.max(OPT_PITCH, lines * LH + 6);
      };
      let h = 33;                                    // stem baseline → first option baseline
      q.options.forEach((o, k) => {
        const lines = wrapRuns(tokenizeBold(o.text, false), fonts, BODY, RIGHT - 97.5).length;
        h += k < q.options.length - 1 ? pitchOf(o) : lines * LH;
      });
      h += 12;                                       // last option → total line
      blocks.push({ kind: "opts", options: q.options, x: 60.6, h, soft: false, keep: stemKeep });
    } else if (q.optionsFigure) {
      const a = assets.get(q.optionsFigure.path);
      if (a) {
        const n = naturalSize(a, rects.get(q.optionsFigure.path) ?? null);
        const scale = Math.min((RIGHT - 57.5) / n.w, 300 / n.h, 1);
        blocks.push({
          kind: "optsFig", path: q.optionsFigure.path, img: a.img,
          dw: n.w * scale, dh: n.h * scale, h: 12 + n.h * scale + 12, soft: false, keep: stemKeep,
        });
      }
    }
    blocks.push({
      kind: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`,
      rule: true, h: 34, soft: false, keep: stemKeep,
    });
    const total = blocks.reduce((a, b) => a + blockH(b), 0);
    const usable = LIMIT - TOP_FIRST;
    if (total <= usable - 4) return blocks.map((b) => ({ ...b, keep: stemKeep, soft: false }));
    return blocks;
  }

  for (const p of q.parts) {
    blocks.push(...planPart(p, 0, assets, rects, fonts, `p${num}-${q.parts.indexOf(p)}`));
  }
  blocks.push({
    kind: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`,
    rule: false, h: 30, soft: false,
  });
  return blocks;
}

/* ------------------------------------------------------------- pagination */

function paginate(blocks: Block[], usableH: number): Block[][] {
  const pages: Block[][] = [];
  let cur: Block[] = [];
  let y = usableH;
  const groupHeights = new Map<string, number>();
  for (const b of blocks) if (b.keep) groupHeights.set(b.keep, (groupHeights.get(b.keep) ?? 0) + b.h);

  const newPage = () => { pages.push(cur); cur = []; y = usableH; };

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if ((b as any).kind === "brk") { newPage(); continue; }
    if (b.keep) {
      const gh = groupHeights.get(b.keep) ?? b.h;
      if (gh <= usableH) {
        const group: Block[] = [];
        let j = i;
        while (j < blocks.length && blocks[j].keep === b.keep) { group.push(blocks[j]); j++; }
        if (y - gh < 0) newPage();
        cur.push(...group);
        y -= gh;
        i = j - 1;
        continue;
      }
    }
    if ("splittable" in b && b.splittable && y - b.h < 0) {
      const ab = b;
      const totalRows = ab.labels.length + ab.extra;
      const fitRows = Math.floor((y - 4) / ROW);
      if (fitRows >= 3 && fitRows < totalRows) {
        const firstExtra = fitRows - ab.labels.length;
        if (firstExtra >= 1) {
          const first: Block = { ...ab, extra: firstExtra, h: fitRows * ROW + 4, splittable: false, soft: false };
          const restRows = totalRows - fitRows;
          const rest: Block = { ...ab, labels: [], extra: restRows, h: restRows * ROW + 4, splittable: false, soft: false };
          cur.push(first);
          y -= first.h;
          newPage();
          cur.push(rest);
          y -= rest.h;
          continue;
        }
      }
      newPage();
    } else if (!b.soft && i + 1 < blocks.length) {
      const next = blocks[i + 1];
      const nextH = Math.min(next.h, usableH * 0.55);
      if (y - b.h - nextH < 0) newPage();
    } else if (y - b.h < 0) {
      newPage();
    }
    cur.push(b);
    y -= b.h;
  }
  if (cur.length) pages.push(cur);
  return pages;
}

/* ------------------------------------------------------------------ draw */

interface Ctx {
  doc: PDFDocument;
  page: ReturnType<PDFDocument["addPage"]>;
  y: number;                 // current baseline, top-based
  fonts: Fonts;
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
    const fs = r.sup || r.sub ? size * 0.58 : size;
    const dy = r.sup ? size * 0.34 : r.sub ? -size * 0.18 : 0;
    const f = r.fb ? ctx.fonts.fallback : r.b ? (boldFont ?? ctx.fonts.serifBold) : ctx.fonts.serif;
    T(ctx, r.text, cx, yBase + dy, fs, f, color);
    cx += runWidth(r, ctx.fonts, size);
  }
}

/** exam checkbox: light-filled square sitting on the baseline; crossed variant for instructions */
function drawBox(ctx: Ctx, x: number, yBase: number, crossed: boolean) {
  const s = 8.8;
  const y = ty(yBase - 0.3);
  ctx.page.drawRectangle({ x, y, width: s, height: s, color: BOXFILL, borderColor: BLACK, borderWidth: 0.8 });
  if (crossed) {
    ctx.page.drawLine({ start: { x: x + 1, y: y + 1 }, end: { x: x + s - 1, y: y + s - 1 }, thickness: 0.8, color: BLACK });
    ctx.page.drawLine({ start: { x: x + 1, y: y + s - 1 }, end: { x: x + s - 1, y: y + 1 }, thickness: 0.8, color: BLACK });
  }
}

function drawDots(ctx: Ctx, x0: number, x1: number, yBase: number) {
  ctx.page.drawLine({
    start: { x: x0, y: ty(yBase + 1.5) }, end: { x: x1, y: ty(yBase + 1.5) },
    thickness: 1.15, color: DOT_C, dashArray: [0.05, 3.55], lineCap: 1,
  });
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

function cropMark(ctx: Ctx, cx: "left" | "right", cy: "top" | "bottom") {
  const len = 14.2;
  const xH = cx === "right" ? PAGE_W - len - 1.2 : 1.2;
  const yH = cy === "top" ? 0.2 : PAGE_H - 0.2;
  ctx.page.drawLine({ start: { x: xH, y: ty(yH) }, end: { x: xH + len, y: ty(yH) }, thickness: 0.5, color: BLACK });
  const xV = cx === "right" ? PAGE_W - 0.2 : 0.2;
  const yV0 = cy === "top" ? 1.2 : PAGE_H - len - 1.2;
  ctx.page.drawLine({ start: { x: xV, y: ty(yV0) }, end: { x: xV, y: ty(yV0 + len) }, thickness: 0.5, color: BLACK });
}

function pseudoBarcode(ctx: Ctx, xc: number, yTop: number, width: number, seed: string) {
  let s = 0;
  for (let i = 0; i < seed.length; i++) s = (s * 31 + seed.charCodeAt(i)) >>> 0;
  const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return ((s >> 8) & 0x7f) / 0x7f; };
  let x = xc - width / 2;
  const end = xc + width / 2;
  while (x < end) {
    const bw = [1, 1, 1.6, 2.4, 1, 3][Math.min(5, Math.floor(rnd() * 6))];
    if (rnd() > 0.28) ctx.page.drawRectangle({ x, y: ty(yTop + 16), width: Math.min(bw, end - x), height: 16, color: BLACK });
    x += bw + (rnd() > 0.5 ? 1 : 1.8);
  }
}

/** all booklet furniture on a question page: frame, strips, bars, marks, footer */
function decorateQPPage(ctx: Ctx, pageNum: number, turnOver: boolean) {
  // frame
  roundRect(ctx, FRAME.x0, FRAME.y0, FRAME.x1 - FRAME.x0, FRAME.y1 - FRAME.y0, FRAME.r, 1.3, FRAME_C);
  // DO NOT WRITE IN THIS AREA strips
  const stripTop = 92, stripBot = 737;
  for (const sx of [12.8, 574]) {
    ctx.page.drawRectangle({ x: sx, y: ty(stripBot), width: 8.4, height: stripBot - stripTop, color: STRIP_C });
    const label = "DO NOT WRITE IN THIS AREA";
    const segH = (stripBot - stripTop - 40) / 3;
    for (let k = 0; k < 3; k++) {
      const yBase = stripBot - 14 - k * segH;
      ctx.page.drawText(label, {
        x: sx + 7.4, y: ty(yBase), size: 7.5, font: ctx.fonts.sansBold,
        color: rgb(1, 1, 1), rotate: { type: "degrees", angle: 90 } as any,
      });
    }
  }
  // binding bars + crop marks (mirrored by parity)
  const even = pageNum % 2 === 0;
  const barSide = even ? "left" : "right";
  for (const yb of [29.4, 809]) {
    ctx.page.drawRectangle({
      x: barSide === "left" ? 0 : PAGE_W - 26.5, y: ty(yb + 3.5), width: 26.5, height: 3.5, color: BLACK,
    });
  }
  cropMark(ctx, even ? "right" : "left", "top");
  cropMark(ctx, even ? "right" : "left", "bottom");
  // footer: page number (outside corner), barcode, turn over
  const pn = String(pageNum);
  if (even) T(ctx, pn, 49.3, 808.3, 10, ctx.fonts.sansBold, BLACK);
  else T(ctx, pn, rightX(ctx, pn, 10, ctx.fonts.sansBold, PAGE_W - 49.3), 808.3, 10, ctx.fonts.sansBold, BLACK);
  pseudoBarcode(ctx, PAGE_W / 2 + 22, 799.5, 205, `QU${pageNum}WPH`);
  const code = `QUANTA WPH11 ${String(pageNum).padStart(2, "0")}`;
  const spaced = code.split("").join(" ");
  T(ctx, spaced, centerX(ctx, spaced, 7, ctx.fonts.sans, PAGE_W / 2 + 22), 829, 7, ctx.fonts.sans, BLACK, 1.2);
  if (turnOver) {
    const t = "Turn over";
    const f = ctx.fonts.serifBoldItalic;
    const tx = rightX(ctx, t, 12, f, PAGE_W - 49.3) - 13;
    T(ctx, t, tx, 821, 12, f, BLACK);
    const triX = tx + f.widthOfTextAtSize(t, 12) + 7;
    ctx.page.drawSvgPath("M 0 0 L 0 9 L 8 4.5 Z", { x: triX, y: ty(829.7), color: FRAME_C } as any);
  }
}

/* ---------------------------------------------------------- QP rendering */

function renderQPBlocks(ctx: Ctx, blocks: Block[]) {
  for (const b of blocks) {
    switch (b.kind) {
      case "secHead": {
        T(ctx, b.title, centerX(ctx, b.title, BODY, ctx.fonts.serifBold), ctx.y, BODY, ctx.fonts.serifBold, INK);
        T(ctx, b.sub, centerX(ctx, b.sub, BODY, ctx.fonts.serifBold), ctx.y + 24, BODY, ctx.fonts.serifBold, INK);
        ctx.y += b.h;
        break;
      }
      case "instr": {
        const lines = wrapRuns(b.words, ctx.fonts, BODY, 460);
        let yy = ctx.y + 6;
        for (const line of lines) {
          const w = line.reduce((a, r) => a + runWidth(r, ctx.fonts, BODY), 0);
          drawRunsAt(ctx, line, (PAGE_W - w) / 2, yy, BODY, INK);
          yy += 16;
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
        ctx.y += b.h;
        break;
      }
      case "partFirst": {
        T(ctx, b.label, b.labelX, ctx.y, BODY, ctx.fonts.serif, INK);
        const lines = wrapRuns(b.words, ctx.fonts, BODY, b.w);
        if (lines.length) {
          drawRunsAt(ctx, lines[0], b.x, ctx.y, BODY, INK);
          for (const line of lines.slice(1)) {
            ctx.y += LH;
            drawRunsAt(ctx, line, b.x, ctx.y, BODY, INK);
          }
        }
        ctx.y += b.h;
        break;
      }
      case "para": {
        const f = fontOf(ctx.fonts, b.font);
        const lines = wrapRuns(b.words, ctx.fonts, b.size, b.w);
        for (const line of lines) {
          drawRunsAt(ctx, line, b.x, ctx.y, b.size, INK, f);
          ctx.y += b.lh;
        }
        ctx.y += b.h - lines.length * b.lh;
        break;
      }
      case "fig": {
        ctx.page.drawImage(b.img, { x: b.x, y: ty(ctx.y + 10 + b.dh), width: b.dw, height: b.dh });
        ctx.y += b.h;
        break;
      }
      case "opts": {
        let yy = ctx.y + 33;                       // stem baseline → first option baseline
        const n = b.options.length;
        b.options.forEach((o, k) => {
          const lines = wrapRuns(tokenizeBold(o.text, false), ctx.fonts, BODY, RIGHT - 97.5);
          drawBox(ctx, b.x, yy, false);
          T(ctx, o.letter, 69.6, yy, BODY, ctx.fonts.serif, INK);
          lines.forEach((line, li) => {
            drawRunsAt(ctx, line, 97.5, yy + li * LH, BODY, INK);
          });
          yy += k < n - 1
            ? Math.max(OPT_PITCH, lines.length * LH + 6)
            : lines.length * LH;
        });
        ctx.y += b.h;
        break;
      }
      case "optsFig": {
        ctx.page.drawImage(b.img, { x: 57.5, y: ty(ctx.y + 12 + b.dh), width: b.dw, height: b.dh });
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
        for (let i = 0; i < totalRows; i++) {
          const label = i >= b.extra ? b.labels[i - b.extra] : null;   // label row sits LAST, as in real papers
          if (label) {
            const lw = ctx.fonts.serif.widthOfTextAtSize(label, BODY);
            const lx = Math.max(b.x + 16, RIGHT - lw - 70);
            T(ctx, label, lx, ctx.y, BODY, ctx.fonts.serif, INK);
            drawDots(ctx, lx + lw + 6, RIGHT, ctx.y);
          } else {
            drawDots(ctx, b.x + 2, DOT_X1, ctx.y);
          }
          ctx.y += ROW;
        }
        ctx.y += b.h - totalRows * ROW;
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

function minutesLabel(totalMarks: number): string {
  const m = Math.max(10, Math.round((totalMarks * 90 / 80) / 5) * 5);
  const h = Math.floor(m / 60), rem = m % 60;
  const hh = h > 0 ? `${h} hour${h > 1 ? "s" : ""}` : "";
  return [hh, rem > 0 ? `${rem} minutes` : ""].filter(Boolean).join(" ").trim() || `${m} minutes`;
}

const COVER_INSTR: string[] = [
  "**Use black** ink or ball-point pen.",
  "Fill in the boxes at the top of this page with your name, centre number and candidate number.",
  "Answer **all** questions.",
  "Answer the questions in the spaces provided \u2013 **there may be more space than you need**.",
  "**Show all your working** in calculations and include units where appropriate.",
];
const COVER_INFO = (total: number): string[] => [
  `The total mark for this paper is ${total}.`,
  "The marks for **each** question are shown in brackets \u2013 use this as a guide as to how much time to spend on each question.",
  "In questions marked with an asterisk (*), marks will be awarded for your ability to structure your answer logically showing how the points that you make are related or follow on from each other where appropriate.",
  "The list of data, formulae and relationships is printed at the end of this booklet.",
];
const COVER_ADVICE: string[] = [
  "Read each question carefully before you start to answer it.",
  "Try to answer every question.",
  "Check your answers if you have time at the end.",
  "**Good luck with your examination**.",
];

function coverBulletBlock(ctx: Ctx, header: string, bullets: string[], yTop: number): number {
  const sans = ctx.fonts.sans, sansB = ctx.fonts.sansBold;
  T(ctx, header, 96.4, yTop, 13, sansB, INK);
  let y = yTop + 20;
  for (const b of bullets) {
    const words = tokenizeBold(b, true);
    const lines = wrapRuns(words, ctx.fonts, 9.5, 520 - 110.4);
    T(ctx, "\u2022", 100.6, y, 9.5, sans, INK);
    lines.forEach((line, li) => {
      let cx = 110.4;
      for (const r of line) {
        const fs = r.sup || r.sub ? 5.5 : 9.5;
        const f = r.fb ? ctx.fonts.fallback : r.b ? sansB : sans;
        T(ctx, r.text, cx, y + li * 12.4, fs, f, INK);
        cx += advWidth(r, sans, sansB, ctx.fonts.fallback, 9.5);
      }
    });
    y += Math.max(1, lines.length) * 12.4 + 3.4;
  }
  return y + 14;
}

function drawCoverQp(ctx: Ctx, totalMarks: number) {
  cropMark(ctx, "left", "top");
  cropMark(ctx, "left", "bottom");
  for (const yb of [29.3, 809]) {
    ctx.page.drawRectangle({ x: PAGE_W - 26.5, y: ty(yb + 3.5), width: 26.5, height: 3.5, color: BLACK });
  }
  const sans = ctx.fonts.sans, sansB = ctx.fonts.sansBold, serif = ctx.fonts.serif;
  // outer details box
  roundRect(ctx, 97.2, 37.1, 534.5 - 97.2, 358.3 - 37.1, 10, 2, GRAY6);
  T(ctx, "Please check the examination details below before entering your candidate information",
    centerX(ctx, "Please check the examination details below before entering your candidate information", 9, sansB), 52, 9, sansB, INK);
  // candidate name row
  roundRect(ctx, 111.9, 56.8, 520.4 - 111.9, 87.2 - 56.8, 6, 2, GRAY6);
  ctx.page.drawLine({ start: { x: 360.3, y: ty(87) }, end: { x: 360.3, y: ty(57) }, thickness: 2, color: GRAY6 });
  roundRect(ctx, 117.5, 62, 354 - 117.5, 21.5, 5, 1.2, GRAY6, rgb(1, 1, 1));
  roundRect(ctx, 366.5, 62, 514.5 - 366.5, 21.5, 5, 1.2, GRAY6, rgb(1, 1, 1));
  T(ctx, "Candidate surname", 123, 76, 9, sans, INK);
  T(ctx, "Other names", 372, 76, 9, sans, INK);
  // awarding-body wordmark
  T(ctx, "Quanta", 116.4, 105, 22, sansB, INK);
  T(ctx, "Topical Paper Engine", 117, 123, 10.5, sans, INK);
  // centre / candidate numbers
  T(ctx, "Centre Number", 287.7, 100, 9, sans, INK);
  roundRect(ctx, 287.7, 104.9, 408.4 - 287.7, 132.9 - 104.9, 4, 2, GRAY6);
  for (const dx of [312.2, 336.2, 360.2, 384.1]) ctx.page.drawLine({ start: { x: dx, y: ty(132.5) }, end: { x: dx, y: ty(105.3) }, thickness: 2, color: GRAY6 });
  T(ctx, "Candidate Number", 418.4, 100, 9, sans, INK);
  roundRect(ctx, 418.4, 104.9, 520.4 - 418.4, 132.9 - 104.9, 4, 2, GRAY6);
  for (const dx of [443.7, 469.4, 495.1]) ctx.page.drawLine({ start: { x: dx, y: ty(132.5) }, end: { x: dx, y: ty(105.3) }, thickness: 2, color: GRAY6 });
  // time row + paper reference
  T(ctx, "Time", 119.5, 165, 12, sansB, INK);
  T(ctx, minutesLabel(totalMarks), 153, 165, 12, sans, INK);
  ctx.page.drawRectangle({ x: 305, y: ty(178.7), width: 520.4 - 305, height: 178.7 - 141.9, color: DARK });
  ctx.page.drawLine({ start: { x: 111.4, y: ty(178.7) }, end: { x: 300, y: ty(178.7) }, thickness: 2, color: GRAY6 });
  T(ctx, "Paper", 313, 158, 12, sansB, rgb(1, 1, 1));
  T(ctx, "reference", 313, 172, 12, sansB, rgb(1, 1, 1));
  const code = "WPH11/01";
  let cs = 27;
  while (sansB.widthOfTextAtSize(code, cs) > 138 && cs > 16) cs -= 1;
  T(ctx, code, centerX(ctx, code, cs, sansB, 444), 171, cs, sansB, rgb(1, 1, 1));
  // title block
  T(ctx, "Physics", 119.5, 204.7, 24, sansB, INK);
  T(ctx, "International Advanced Subsidiary/Advanced Level", 119.5, 228, 16, sansB, INK);
  T(ctx, "UNIT 1: Mechanics and Materials", 119.7, 249, 18, sansB, INK);
  T(ctx, "Topical practice paper \u00b7 compiled from past Pearson Edexcel questions", 119.7, 270, 10, sans, DARK);
  // you must have / total marks
  roundRect(ctx, 111.8, 303, 457.9 - 111.8, 351.2 - 303, 6, 2, GRAY6);
  T(ctx, "You must have:", 118.4, 319, 12, sansB, INK);
  T(ctx, "Scientific calculator", 118.4, 338, 12, sans, INK);
  roundRect(ctx, 464.3, 303, 520.4 - 464.3, 351.2 - 303, 6, 2, GRAY6);
  T(ctx, "Total Marks", 468.3, 316, 10, sans, INK);
  // instructions / information / advice
  let y = 377.6;
  y = coverBulletBlock(ctx, "Instructions", COVER_INSTR, y);
  y = coverBulletBlock(ctx, "Information", COVER_INFO(totalMarks), y);
  y = coverBulletBlock(ctx, "Advice", COVER_ADVICE, y);
  // bottom-left code box
  ctx.page.drawRectangle({ x: 28.8, y: ty(812), width: 123.2 - 28.8, height: 812 - 762.8, borderColor: BLACK, borderWidth: 1 });
  T(ctx, "QUANTA", 36, 782, 13, sansB, INK);
  T(ctx, "Topical Paper Engine", 36, 793, 6.5, sans, INK);
  T(ctx, "Questions \u00a9 Pearson Education Ltd.", 36, 802, 6.5, sans, INK);
  // bottom-right: turn over, logo, barcode
  const t = "Turn over";
  const f = ctx.fonts.serifBoldItalic;
  const tx = rightX(ctx, t, 12, f, 546) - 13;
  T(ctx, t, tx, 741, 12, f, INK);
  ctx.page.drawSvgPath("M 0 0 L 0 9 L 8 4.5 Z", { x: tx + f.widthOfTextAtSize(t, 12) + 7, y: ty(745), color: FRAME_C } as any);
  roundRect(ctx, 502.8, 754.3, 32, 35.7, 4, 0, BLACK, BLACK);
  T(ctx, "Q", centerX(ctx, "Q", 20, sansB, 518.8), 781, 20, sansB, rgb(1, 1, 1));
  pseudoBarcode(ctx, 518.5, 791, 71, "QUANTACOVER");
  const dg = "Q U A N T A  W P H 1 1";
  T(ctx, dg, centerX(ctx, dg, 6.5, sans, 518.5), 822, 6.5, sans, INK);
}

/* ------------------------------------------- list of data, formulae and relationships */

type FPart = { t?: string; sup?: string; sub?: string; frac?: [string, string]; small?: boolean };
interface FRow { name?: string; group?: string; subgroup?: string; parts?: FPart[]; note?: string; indent?: number }

const D = (s: string): FPart => ({ t: s });
const SUP = (s: string): FPart => ({ sup: s });
const SUB = (s: string): FPart => ({ sub: s });
const FR = (a: string, b: string): FPart => ({ frac: [a, b] });

const DATA_ROWS: FRow[] = [
  { name: "Acceleration of free fall", parts: [D("g = 9.81 m s"), SUP("-2")], note: "(close to Earth's surface)" },
  { name: "Boltzmann constant", parts: [D("k = 1.38 \u00d7 10"), SUP("-23"), D(" J K"), SUP("-1")] },
  { name: "Coulomb's law constant", parts: [D("k = "), FR("1", "4\u03c0\u03b5"), SUB("0")] },
  { name: "Electron charge", parts: [D("e = -1.60 \u00d7 10"), SUP("-19"), D(" C")] },
  { name: "Electron mass", parts: [D("m"), SUB("e"), D(" = 9.11 \u00d7 10"), SUP("-31"), D(" kg")] },
  { name: "Electronvolt", parts: [D("1 eV = 1.60 \u00d7 10"), SUP("-19"), D(" J")] },
  { name: "Gravitational constant", parts: [D("G = 6.67 \u00d7 10"), SUP("-11"), D(" N m"), SUP("2"), D(" kg"), SUP("-2")] },
  { name: "Gravitational field strength", parts: [D("g = 9.81 N kg"), SUP("-1")], note: "(close to Earth's surface)" },
  { name: "Permittivity of free space", parts: [D("\u03b5"), SUB("0"), D(" = 8.85 \u00d7 10"), SUP("-12"), D(" F m"), SUP("-1")] },
  { name: "Planck constant", parts: [D("h = 6.63 \u00d7 10"), SUP("-34"), D(" J s")] },
  { name: "Proton mass", parts: [D("m"), SUB("p"), D(" = 1.67 \u00d7 10"), SUP("-27"), D(" kg")] },
  { name: "Speed of light in a vacuum", parts: [D("c = 3.00 \u00d7 10"), SUP("8"), D(" m s"), SUP("-1")] },
  { name: "Stefan-Boltzmann constant", parts: [D("\u03c3 = 5.67 \u00d7 10"), SUP("-8"), D(" W m"), SUP("-2"), D(" K"), SUP("-4")] },
  { name: "Unified atomic mass unit", parts: [D("u = 1.66 \u00d7 10"), SUP("-27"), D(" kg")] },
  { group: "Unit 1" },
  { subgroup: "Mechanics" },
  { name: "Kinematic equations of motion", parts: [D("s = "), FR("(u + v)t", "2")] },
  { parts: [D("v = u + at")] },
  { parts: [D("s = ut + "), FR("1", "2"), D("at"), SUP("2")] },
  { parts: [D("v"), SUP("2"), D(" = u"), SUP("2"), D(" + 2as")] },
  { name: "Forces", parts: [D("\u03a3F = ma")] },
  { parts: [D("g = "), FR("F", "m")] },
  { parts: [D("W = mg")] },
  { name: "Momentum", parts: [D("p = mv")] },
  { name: "Moment of force", parts: [D("moment = Fx")] },
  { name: "Work and energy", parts: [D("\u0394W = F\u0394s")] },
  { parts: [D("E"), SUB("k"), D(" = "), FR("1", "2"), D("mv"), SUP("2")] },
  { parts: [D("\u0394E"), SUB("grav"), D(" = mg\u0394h")] },
  { name: "Power", parts: [D("P = "), FR("E", "t")] },
  { parts: [D("P = "), FR("W", "t")] },
  { name: "Efficiency", parts: [D("efficiency = "), FR("useful energy output", "total energy input"), { small: true }] },
  { parts: [D("efficiency = "), FR("useful power output", "total power input"), { small: true }] },
  { subgroup: "Materials" },
  { name: "Density", parts: [D("\u03c1 = "), FR("m", "V")] },
  { name: "Stokes' law", parts: [D("F = 6\u03c0r\u03b7v")] },
  { name: "Hooke's law", parts: [D("\u0394F = k\u0394x")] },
  { name: "Elastic strain energy", parts: [D("\u0394E"), SUB("el"), D(" = "), FR("1", "2"), D("F\u0394x")] },
  { parts: [D("\u0394E"), SUB("el"), D(" = "), FR("1", "2"), D("k\u0394x"), SUP("2")] },
  { name: "Young modulus", parts: [D("E = "), FR("\u03c3", "\u03b5"), D("  where")] },
  { parts: [D("Stress \u03c3 = "), FR("F", "A")] },
  { parts: [D("Strain \u03b5 = "), FR("\u0394x", "x")] },
];

/** width of a formula part at given size */
function fPartWidth(p: FPart, fonts: Fonts, size: number): number {
  if (p.frac) {
    const fs = p.small ? 8.5 : 10;
    const w1 = fonts.serif.widthOfTextAtSize(p.frac[0], fs);
    const w2 = fonts.serif.widthOfTextAtSize(p.frac[1], fs);
    return Math.max(w1, w2) + 3;
  }
  const fs = p.sup || p.sub ? size * 0.58 : size;
  return fonts.serif.widthOfTextAtSize(p.t ?? "", fs);
}

function drawFormulaRow(ctx: Ctx, row: FRow, y: number, fonts: Fonts, widthLimit: { name?: number }): number {
  const serif = fonts.serif, serifB = fonts.serifBold, serifBI = fonts.serifBoldItalic;
  if (row.group) {
    T(ctx, row.group, 57.5, y, 12, serifB, INK);
    return 26;
  }
  if (row.subgroup) {
    T(ctx, row.subgroup, 68, y, 11, serifBI, INK);
    return 24;
  }
  if (row.name) T(ctx, row.name, 78 + (row.indent ?? 0), y, 11, serif, INK);
  let x = 247;
  for (const p of row.parts ?? []) {
    if (p.frac) {
      const fs = p.small ? 8.5 : 10;
      const w = fPartWidth(p, fonts, fs);
      const cx = x + w / 2;
      const w1 = fonts.serif.widthOfTextAtSize(p.frac[0], fs);
      T(ctx, p.frac[0], cx - w1 / 2, y - 1.5, fs, serif, INK);
      ctx.page.drawLine({ start: { x: cx - w / 2, y: ty(y + 3.2) }, end: { x: cx + w / 2, y: ty(y + 3.2) }, thickness: 0.8, color: INK });
      const w2 = fonts.serif.widthOfTextAtSize(p.frac[1], fs);
      T(ctx, p.frac[1], cx - w2 / 2, y + 12.5, fs, serif, INK);
      x += w + 2;
    } else {
      const fs = p.sup || p.sub ? 11 * 0.58 : 11;
      const dy = p.sup ? 11 * 0.34 : p.sub ? -11 * 0.18 : 0;
      T(ctx, p.t ?? "", x, y + dy, fs, serif, INK);
      x += fPartWidth(p, fonts, 11) + (p.sup || p.sub ? 0 : 0.5);
    }
  }
  if (row.note) T(ctx, row.note, 385, y, 11, serif, INK);
  return x > 247 && (row.parts ?? []).some((p) => p.frac) ? 27 : 24;
}

function drawFormulaPages(ctx: Ctx): number {
  const serifB = ctx.fonts.serifBold;
  let first = true;
  let idx = 0;
  let count = 0;
  while (idx < DATA_ROWS.length || first) {
    ctx.page = ctx.doc.addPage([PAGE_W, PAGE_H]);
    ctx.y = TOP_FIRST;
    count++;
    if (first) {
      T(ctx, "List of data, formulae and relationships", centerX(ctx, "List of data, formulae and relationships", 12, serifB), ctx.y, 12, serifB, INK);
      ctx.y += 36;
      first = false;
    } else {
      ctx.y += 6;
    }
    while (idx < DATA_ROWS.length) {
      const row = DATA_ROWS[idx];
      const isHead = !!(row.group || row.subgroup);
      const h = isHead ? 26 : (row.parts ?? []).some((p) => p.frac) ? 27 : 24;
      // keep group/subgroup headers with the following row
      if (ctx.y + h + (isHead ? 60 : 0) > LIMIT - 8) break;
      ctx.y += drawFormulaRow(ctx, row, ctx.y, ctx.fonts, {});
      idx++;
    }
    if (idx >= DATA_ROWS.length) break;
  }
  return count;
}

/* --------------------------------------------------------------- MS engine */

interface MsPtPre {
  runs: Run[][];          // wrapped main lines @11
  guide: Run[][];         // wrapped guidance @9.5
  exampleHeader: boolean;
  img?: { img: PDFImage; dw: number; dh: number };
  marks: number | null;
  h: number;
}

interface MsTr {
  kind: "header" | "row" | "total";
  label?: string;         // "12(a)" / question number
  pts?: MsPtPre[];
  total?: number | null;
  h: number;
}

const MS = { x0: 36, c1: 91, c2: 489.5, x1: 544.7, top: 57.2, limit: 790 };

/** strip inline "(1)"-style mark artifacts and table-header debris from parsed MS text */
function cleanMsText(t: string): string {
  return sanitize(t)
    .replace(/\s*Answer\s*\|\s*Mark\s*$/i, "")
    .replace(/\((\d)\)/g, " ")
    .replace(/^[\s\u2212-]+/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** split an MCQ marking-point blob into correct answer + distractor lines */
function splitMcqBlob(text: string): { correct: string; note: string; distractors: string[] } {
  const t = cleanMsText(text).replace(/\s+/g, " ");
  let m = t.match(/^The (?:only )?correct answer is\s+([A-D])\s*\(([^)]*)\)\s*/i);
  if (!m) m = t.match(/^The (?:only )?correct answer is\s+([A-D])\s*/i);
  if (!m) m = t.match(/^([A-D])\s+is\s+the\s+(?:only\s+)?correct\s+answer\s*(\(([^)]*)\))?/i);
  if (m) {
    const correct = `${m[1]} is the correct answer`;
    const note = (m[2] && !/^\s*$/.test(m[2]) && m[2].includes("^{")) || (m[3] && m[3].includes("^{"))
      ? (m[2] ?? m[3] ?? "")
      : "";
    const rest = t.slice(m[0].length).trim();
    const parts = rest
      .split(/(?=\b[A-D]\s+is\s+(?:not\s+the\s+correct|not\s+correct|incorrect|the\s+correct|wrong))/g)
      .map((s) => s.trim())
      .filter(Boolean);
    return { correct, note: note ? `(${note.trim()})` : "", distractors: parts };
  }
  return { correct: "", note: "", distractors: [t] };
}

function planMsPoints(pts: Array<{ text: string; marks: number | null; guidance: string[]; example: boolean; image?: string | null }>, assets: Map<string, Asset>, fonts: Fonts): MsPtPre[] {
  const out: MsPtPre[] = [];
  for (const pt of pts) {
    if (pt.image) {
      const a = assets.get(pt.image);
      if (a) {
        const nat = { w: a.w / ZOOM, h: a.h / ZOOM };
        const scale = Math.min(360 / nat.w, 150 / nat.h, 1);
        const dw = nat.w * scale, dh = nat.h * scale;
        out.push({ runs: [], guide: [], exampleHeader: false, img: { img: a.img, dw, dh }, marks: pt.marks, h: dh + 12 });
        continue;
      }
    }
    const isExample = pt.example;
    const rawLines = isExample
      ? cleanMsText(pt.text).split(/(?=Example (?:of )?calculation)/i).map((s) => s.trim()).filter(Boolean)
      : [cleanMsText(pt.text)];
    const runs: Run[][] = [];
    for (const l of rawLines) runs.push(...wrapRuns(tokenizeBold(l, false), fonts, 11, MS.c2 - 124 - 14));
    const guide: Run[][] = [];
    for (const g of (pt.guidance ?? []).map(cleanMsText)) {
      if (!g) continue;
      if (/^or\b/i.test(g)) guide.push(...wrapRuns(tokenizeBold(`**${g.slice(0, 2)}**${g.slice(2)}`, true), fonts, 9.5, MS.c2 - 138 - 6));
      else guide.push(...wrapRuns(tokenizeBold(g, false), fonts, 9.5, MS.c2 - 138 - 6));
    }
    const h = runs.length * 13.8 + guide.length * 12 + (isExample ? 4 : 0) + 3;
    out.push({ runs, guide, exampleHeader: isExample, marks: pt.marks, h });
  }
  return out;
}

function mcqRowHeight(pre: Array<{ correctLines: number; distractorLines: number }>): number {
  let h = 8;
  for (const p of pre) h += p.correctLines * 13.8 + p.distractorLines * 12;
  return h + 8;
}

function buildMsTables(questions: Question[], numById: Map<string, number>, assets: Map<string, Asset>, fonts: Fonts): MsTr[] {
  const trs: MsTr[] = [];
  const mcqs = questions.filter((q) => q.type === "mcq");
  const written = questions.filter((q) => q.type !== "mcq");

  if (mcqs.length) {
    trs.push({ kind: "header", h: 43.4 });
    for (const q of mcqs) {
      const num = numById.get(q.questionId) ?? 0;
      const blob = (q.ms.rows ?? []).flatMap((r) => r.markingPoints).map((p) => p.text).join(" ");
      const { correct, note, distractors } = blob ? splitMcqBlob(blob) : { correct: `${q.ms.correctOption ?? ""} is the correct answer`, note: "", distractors: [] };
      const cl = correct
        ? wrapRuns(tokenizeBold(note ? `**${correct}** ${note}` : `**${correct}**`, true), fonts, 11, MS.c2 - 114.6 - 10)
        : [];
      const dl = distractors.flatMap((d) => wrapRuns(tokenizeBold(d, false), fonts, 9.5, MS.c2 - 114.6 - 10));
      const contentH = cl.length * 13.8 + dl.length * 12 + (cl.length ? 4 : 0);
      trs.push({
        kind: "row", label: String(num), total: 1, h: 8 + contentH + 9,
        pts: [], ...({ mcqPre: [{ cl, dl }] } as any),
      });
    }
  }

  for (const q of written) {
    trs.push({ kind: "header", h: 43.4 });
    const rows = q.ms.rows ?? [];
    let sum = 0;
    for (const row of rows) {
      const pts = planMsPoints(row.markingPoints ?? [], assets, fonts);
      const inner = pts.reduce((a, p) => a + p.h, 0);
      const rowTotal = row.marks ?? pts.reduce((a, p) => a + (p.marks ?? 0), 0) ?? null;
      sum += rowTotal ?? 0;
      trs.push({ kind: "row", label: row.label ?? String(q.number), pts, total: rowTotal, h: 9 + inner + 9 });
    }
    trs.push({ kind: "total", label: `Total for question ${q.number}`, total: q.ms.total ?? sum, h: 24 });
  }
  return trs;
}

function drawMsHeaderRow(ctx: Ctx, yTop: number): number {
  const serif = ctx.fonts.serif;
  const h = 43.4;
  ctx.page.drawRectangle({ x: MS.x0, y: ty(yTop + h), width: MS.x1 - MS.x0, height: h, color: HEADFILL, borderColor: BLACK, borderWidth: 0.7 });
  ctx.page.drawLine({ start: { x: MS.c1, y: ty(yTop) }, end: { x: MS.c1, y: ty(yTop + h) }, thickness: 0.7, color: BLACK });
  ctx.page.drawLine({ start: { x: MS.c2, y: ty(yTop) }, end: { x: MS.c2, y: ty(yTop + h) }, thickness: 0.7, color: BLACK });
  T(ctx, "Question", 41.6, yTop + 12.6, 11, serif, INK);
  T(ctx, "Number", 41.6, yTop + 34.2, 11, serif, INK);
  T(ctx, "Answer", 96.6, yTop + 12.6, 11, serif, INK);
  T(ctx, "Mark", 495, yTop + 12.6, 11, serif, INK);
  return h;
}

function drawMsRow(ctx: Ctx, tr: MsTr, yTop: number, numFor?: number) {
  const serif = ctx.fonts.serif, serifB = ctx.fonts.serifBold;
  const h = tr.h;
  ctx.page.drawRectangle({ x: MS.x0, y: ty(yTop + h), width: MS.x1 - MS.x0, height: h, borderColor: BLACK, borderWidth: 0.7 });
  ctx.page.drawLine({ start: { x: MS.c1, y: ty(yTop) }, end: { x: MS.c1, y: ty(yTop + h) }, thickness: 0.7, color: BLACK });
  ctx.page.drawLine({ start: { x: MS.c2, y: ty(yTop) }, end: { x: MS.c2, y: ty(yTop + h) }, thickness: 0.7, color: BLACK });
  if (tr.kind === "total") {
    ctx.page.drawRectangle({ x: MS.x0 + 0.35, y: ty(yTop + h - 0.35), width: MS.x1 - MS.x0 - 0.7, height: h - 0.7, color: TOTALFILL });
    ctx.page.drawLine({ start: { x: MS.c1, y: ty(yTop) }, end: { x: MS.c1, y: ty(yTop + h) }, thickness: 0.7, color: BLACK });
    T(ctx, tr.label ?? "", 96.6, yTop + 16.5, 11, serifB, INK);
    const v = String(tr.total ?? "");
    T(ctx, v, rightX(ctx, v, 11, serifB, 539.5), yTop + 16.5, 11, serifB, INK);
    return;
  }
  if (tr.label) T(ctx, tr.label, 41.6, yTop + 13, 11, serifB, INK);
  let y = yTop + 11;
  const mcqPre = (tr as any).mcqPre as Array<{ cl: Run[][]; dl: Run[][] }> | undefined;
  if (mcqPre) {
    for (const p of mcqPre) {
      for (const line of p.cl) {
        drawRunsAt(ctx, line, 114.6, y, 11, INK, serifB);
        y += 13.8;
      }
      for (const line of p.dl) {
        drawRunsAt(ctx, line, 114.6, y, 9.5, INK);
        y += 12;
      }
    }
    const v = "(1)";
    T(ctx, v, rightX(ctx, v, 11, serifB, 539.5), yTop + h - 12, 11, serifB, INK);
    return;
  }
  let marksDrawn = false;
  for (const pt of tr.pts ?? []) {
    if (pt.img) {
      const ix = MS.c1 + 20 + (MS.c2 - MS.c1 - 40 - pt.img.dw) / 2;
      ctx.page.drawImage(pt.img.img, { x: ix, y: ty(y + pt.img.dh + 4), width: pt.img.dw, height: pt.img.dh });
      y += pt.img.dh + 12;
      continue;
    }
    if (pt.exampleHeader) {
      T(ctx, "Example of calculation", 114.6, y, 11, serifB, INK);
      y += 13.8;
    }
    pt.runs.forEach((line, li) => {
      if (!pt.exampleHeader && li === 0) {
        ctx.page.drawCircle({ x: 106.3, y: ty(y - 3.6), size: 1.7, color: INK });
      }
      drawRunsAt(ctx, line, 124, y, 11, INK, serifB);
      if (li === 0 && pt.marks != null) {
        const v = `(${pt.marks})`;
        T(ctx, v, rightX(ctx, v, 11, serif, 484.2), y, 11, serif, INK);
        marksDrawn = true;
      }
      y += 13.8;
    });
    for (const line of pt.guide) {
      drawRunsAt(ctx, line, 138, y, 9.5, INK, serifB);
      y += 12;
    }
    y += 3;
  }
  if (tr.total != null) {
    const v = tr.total > 0 ? `(${tr.total})` : "";
    if (v) T(ctx, v, rightX(ctx, v, 11, serifB, 539.5), yTop + h - 12, 11, serifB, INK);
  }
}

function renderMsTables(ctx: Ctx, trs: MsTr[]) {
  let y = MS.top;
  let i = 0;
  while (i < trs.length) {
    const tr = trs[i];
    if (tr.kind === "header") {
      // keep the header with the first row of its table: never strand it at a page bottom
      const nextRow = trs[i + 1];
      const lookahead = (nextRow?.h ?? 0) + 60;
      if (y + tr.h + lookahead > MS.limit) {
        ctx.page = ctx.doc.addPage([PAGE_W, PAGE_H]);
        ctx.y = 0; y = MS.top;
      }
      y += drawMsHeaderRow(ctx, y);
      i++;
      continue;
    }
    if (y + tr.h > MS.limit) {
      ctx.page = ctx.doc.addPage([PAGE_W, PAGE_H]);
      ctx.y = 0; y = MS.top;
      y += drawMsHeaderRow(ctx, y);   // repeat header row on continuation pages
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

function msFlow(ctx: Ctx, items: FlowItem[], startX = 60, w = 478): void {
  const sans = ctx.fonts.sans, sansB = ctx.fonts.sansBold, serif = ctx.fonts.serif, serifB = ctx.fonts.serifBold;
  let y = 75;
  const newPage = () => { msFlowPage(ctx); y = 75; };
  for (const it of items) {
    if (it.kind === "gap") { y += it.gapAfter ?? 10; continue; }
    const isSans = it.kind === "h1" || it.kind === "h2" || it.kind === "bullet" || it.kind === "p";
    const size = it.kind === "h1" ? 11 : it.kind === "h2" ? 10.5 : 10;
    const regFont = it.kind === "h1" || it.kind === "h2" ? sansB : isSans ? sans : serif;
    const boldFont = isSans ? sansB : serifB;
    const lh = it.kind === "h1" ? 15 : 13.5;
    const indent = it.kind === "bullet" ? 14 : it.kind === "num" ? 24 : it.kind === "indent" ? 24 : 0;
    const lines = wrapRuns(tokenizeBold(it.text ?? "", it.kind !== "num"), ctx.fonts, size, w - indent);
    if (y + lines.length * lh > 788) newPage();
    if (it.kind === "bullet") T(ctx, "\u2022", startX, y, size, sans, INK);
    if (it.kind === "num") T(ctx, (it.text ?? "").split(" ")[0], startX, y, size, serifB, INK);
    if (it.kind === "indent") T(ctx, "\u2022", startX + 10, y, 9, sans, INK);
    lines.forEach((line, li) => {
      let cx = startX + indent;
      for (const r of line) {
        if (it.kind === "num" && li === 0 && r.text === (it.text ?? "").split(" ")[0]) continue;
        const fs = r.sup || r.sub ? size * 0.58 : size;
        const f = r.fb ? ctx.fonts.fallback : r.b ? boldFont : regFont;
        T(ctx, r.text, cx, y + li * lh, fs, f, INK);
        cx += advWidth(r, regFont, boldFont, ctx.fonts.fallback, size);
      }
    });
    y += lines.length * lh + (it.gapAfter ?? 2);
  }
}

function drawMsCover(ctx: Ctx, dateLabel: string) {
  const sans = ctx.fonts.sans, sansB = ctx.fonts.sansBold, serif = ctx.fonts.serif, serifB = ctx.fonts.serifBold;
  // logo mark + wordmark
  ctx.page.drawSvgPath(`M 75 57 A 18 18 0 1 1 74.9 57 Z`, { x: 0, y: PAGE_H, color: rgb(0.11, 0.29, 0.5) } as any);
  T(ctx, "Q", centerX(ctx, "Q", 20, sansB, 75), 81, 20, sansB, rgb(1, 1, 1));
  T(ctx, "Quanta", 104, 88, 30, sansB, INK);
  T(ctx, "Topical Paper Engine", 106, 110, 13, sans, GRAY6);
  T(ctx, "Mark Scheme", 60, 212, 26, serifB, INK);
  T(ctx, dateLabel, 60, 262, 22, serif, INK);
  T(ctx, "Pearson Edexcel International Advanced Subsidiary Level in Physics (WPH11)", 60, 334, 15, sans, TEAL);
  T(ctx, "Topical Paper: Mechanics and Materials", 60, 360, 15, sans, TEAL);
}

/* ------------------------------------------------------------------ main */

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

export async function buildPaper(questions: Question[], mode: "qp" | "ms"): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(mode === "qp" ? "Quanta Topical Paper \u2014 WPH11 Unit 1" : "Quanta Mark Scheme \u2014 WPH11 Unit 1");
  doc.setProducer("Quanta — topical paper engine");
  const fs = await import("fs/promises");
  const readFont = async (name: string) => new Uint8Array(await fs.readFile(name));
  const fonts: Fonts = {
    serif: await doc.embedFont(await readFont(`${F}LiberationSerif-Regular.ttf`), { subset: true }),
    serifBold: await doc.embedFont(await readFont(`${F}LiberationSerif-Bold.ttf`), { subset: true }),
    serifItalic: await doc.embedFont(await readFont(`${F}LiberationSerif-Italic.ttf`), { subset: true }),
    serifBoldItalic: await doc.embedFont(await readFont(`${F}LiberationSerif-BoldItalic.ttf`), { subset: true }),
    sans: await doc.embedFont(await readFont(`${F}LiberationSans-Regular.ttf`), { subset: true }),
    sansBold: await doc.embedFont(await readFont(`${F}LiberationSans-Bold.ttf`), { subset: true }),
    fallback: await doc.embedFont(await readFont(`${F_DEJAVU}DejaVuSans.ttf`), { subset: true }),
  };

  const assets = new Map<string, Asset>();
  const rects = new Map<string, number[] | null>();
  const paths = new Set<string>();
  for (const q of questions) {
    for (const p of collectFigurePaths(q)) paths.add(p);
    for (const f of q.stem?.figures ?? []) rects.set(f.path, f.rect ?? null);
    for (const p of q.parts ?? []) {
      for (const f of p.figures ?? []) rects.set(f.path, f.rect ?? null);
      for (const sp of p.subparts ?? []) for (const f of sp.figures ?? []) rects.set(f.path, f.rect ?? null);
    }
    if (q.optionsFigure) rects.set(q.optionsFigure.path, q.optionsFigure.rect ?? null);
  }
  for (const p of paths) {
    try {
      const bytes = await fs.readFile(`/home/z/my-project/public${p}`);
      const img = await doc.embedPng(bytes);
      assets.set(p, { img, w: img.width, h: img.height });
    } catch { /* missing figure — skip; QA validated presence */ }
  }

  const totalMarks = questions.reduce((a, q) => a + q.totalMarks, 0);
  const numById = new Map(questions.map((q, i) => [q.questionId, i + 1]));
  const ctx: Ctx = { doc, page: doc.addPage([PAGE_W, PAGE_H]), y: 0, fonts };

  if (mode === "qp") {
    drawCoverQp(ctx, totalMarks);

    const mcqs = questions.filter((q) => q.type === "mcq");
    const written = questions.filter((q) => q.type !== "mcq");
    const blocks: Block[] = [];
    if (mcqs.length) {
      blocks.push({ kind: "secHead", title: "SECTION A", sub: "Answer ALL questions.", h: 44, soft: false });
      const instrText = `For questions 1\u2013${mcqs.length}, in Section A, select one answer from A to D and put a cross in the box \u2610. If you change your mind, put a line through the box \u2610 and then mark your new answer with a cross \u2610.`;
      const instrWords = tokenizeWithBoxes(instrText, true);
      const instrLines = wrapRuns(instrWords, fonts, BODY, 460).length;
      blocks.push({ kind: "instr", words: instrWords, h: 6 + instrLines * 16 + 4, soft: false });
      mcqs.forEach((q, i) => blocks.push(...planQuestion(q, i + 1, assets, rects, fonts)));
      blocks.push({ kind: "secTotal", text: `TOTAL FOR SECTION A = ${mcqs.reduce((a, q) => a + q.totalMarks, 0)} MARKS`, h: 34, soft: false });
    blocks.push({ kind: "brk", h: 0, soft: false } as any);
    }
    if (written.length) {
      blocks.push({ kind: "secHead", title: "SECTION B", sub: "Answer ALL questions in the spaces provided.", h: 44, soft: false });
      written.forEach((q, i) => blocks.push(...planQuestion(q, mcqs.length + i + 1, assets, rects, fonts)));
      blocks.push({ kind: "secTotal", text: `TOTAL FOR SECTION B = ${written.reduce((a, q) => a + q.totalMarks, 0)} MARKS`, h: 34, soft: false });
    }
    blocks.push({ kind: "secTotal", text: `TOTAL FOR PAPER = ${totalMarks} MARKS`, h: 34, soft: false });

    const usable = LIMIT - TOP_FIRST;
    const pages = paginate(blocks, usable);
    for (let pi = 0; pi < pages.length; pi++) {
      ctx.page = doc.addPage([PAGE_W, PAGE_H]);
      ctx.y = TOP_FIRST;
      renderQPBlocks(ctx, pages[pi]);
    }
    // formula pages: content only — decorations applied uniformly below
    const qpPageCount = doc.getPageCount();          // cover + question pages
    drawFormulaPages(ctx);
    const total = doc.getPageCount();
    const pagesAll = doc.getPages();
    for (let i = 1; i < total; i++) {
      ctx.page = pagesAll[i];
      const pageNum = i + 1;
      const isFormula = pageNum > qpPageCount;
      const turnOver = pageNum % 2 === 1 && pageNum !== total && !isFormula;
      decorateQPPage(ctx, pageNum, turnOver);
    }
  } else {
    const now = new Date();
    const dateLabel = now.toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "Asia/Dhaka" });
    drawMsCover(ctx, dateLabel);

    // page 2 — about
    msFlowPage(ctx);
    msFlow(ctx, [
      { kind: "h1", text: "Quanta topical papers" },
      { kind: "p", text: "Quanta topical papers are compiled from publicly available Pearson Edexcel International Advanced Level question papers and mark schemes. Questions are selected by topic so that a single paper targets one area of the specification, and every question keeps its original wording, figures and mark allocation." },
      { kind: "gap", gapAfter: 14 },
      { kind: "h2", text: "Quanta \u2014 helping teachers build better practice papers" },
      { kind: "p", text: "Quanta aspires to make past-paper practice effortless: filter the question bank by topic, difficulty and question type, assemble a draft with a live mark scheme, and export a print-ready PDF that follows the original Pearson Edexcel layout. Every mark scheme in this publication is generated from the official Pearson Edexcel mark scheme for the source question." },
      { kind: "gap", gapAfter: 60 },
      { kind: "p", text: dateLabel },
      { kind: "p", text: "Engine: Quanta Topical Paper Engine" },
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

  return await doc.save();
}
