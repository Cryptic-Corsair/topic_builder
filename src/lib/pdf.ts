/**
 * Quanta exam-paper PDF engine (pdf-lib) — v3 "Edexcel-faithful" template.
 *
 * Design goals:
 *  - Question number in the left margin, marks "(N)" right-aligned on the first
 *    line of each part, dotted answer lines with inline "F =" style labels,
 *    "(Total for Question N = M marks)" closure — matching real WPH11 papers.
 *  - Two-phase layout: blocks are planned and measured with the same word-wrap
 *    algorithm used for drawing, then paginated with keep-together rules so a
 *    question is never split from its options and part labels are never orphaned.
 *  - Answer-space blocks can split across pages at line granularity (≥3 rows).
 *  - Figures scaled by BOTH width and height caps and centred.
 *  - Liberation Serif/Sans (Times/Arial look); word-level DejaVu fallback for
 *    glyphs Liberation lacks (e.g. ∝).
 */
import { PDFDocument, rgb, PDFFont, PDFImage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { Question, Part, SubPart, Option } from "@/lib/types";

const A4: [number, number] = [595.28, 841.89];
const M = { left: 60, right: 50, top: 58, bottom: 64 };
const NUM_W = 26;               // gutter for the question number
const BODY = 10.5;              // body text size
const LH = 15.8;                // body line height
const RULE_SP = 22;             // answer-line spacing

const INK = rgb(0.09, 0.10, 0.13);
const SOFT = rgb(0.32, 0.35, 0.41);
const FAINT = rgb(0.55, 0.58, 0.64);
const NAVY = rgb(0.11, 0.21, 0.34);
const RULE = rgb(0.72, 0.75, 0.80);
const HAIR = rgb(0.84, 0.86, 0.89);
const CHIP_BG = rgb(0.965, 0.97, 0.977);

const F = "/usr/share/fonts/truetype/liberation/";
const F_DEJAVU = "/usr/share/fonts/truetype/dejavu/";

/* ------------------------------------------------------------------ text */

/** Normalize text for embedded fonts: map extraction artifacts to safe glyphs. */
function sanitize(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\u2009\u200a\u202f\u00a0\u2007\u2008]/g, " ")
    .replace(/\u2212/g, "-")
    .replace(/\u2011/g, "-")
    .replace(/\u20d7/g, "")
    .replace(/\u0da5/g, "\u221a")   // Sinhala artifact → √
    .replace(/\u0d6b/g, "(")        // Malayalam artifacts → brackets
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

/** Chars Liberation lacks → draw with the DejaVu fallback font. */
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

type Run = { text: string; sup: boolean; sub: boolean; fb: boolean };

function tokenize(text: string): Run[][] {
  const segs = parseSegments(text);
  const words: Run[][] = [];
  let cur: Run[] = [];
  for (const s of segs) {
    const parts = s.text.split(/(\s+)/);
    for (const p of parts) {
      if (!p) continue;
      if (/^\s+$/.test(p)) {
        if (cur.length) words.push(cur);
        words.push([{ text: " ", sup: false, sub: false, fb: false }]);
        cur = [];
      } else {
        cur.push({ text: p, sup: s.sup, sub: s.sub, fb: needsFallback(p) });
      }
    }
  }
  if (cur.length) words.push(cur);
  return words;
}

interface Fonts {
  serif: PDFFont; serifBold: PDFFont; serifItalic: PDFFont;
  sans: PDFFont; sansBold: PDFFont;
  fallback: PDFFont;
}

function runWidth(r: Run, font: PDFFont, size: number, fb: PDFFont): number {
  const fs = r.sup || r.sub ? size * 0.62 : size;
  return (r.fb ? fb : font).widthOfTextAtSize(r.text, fs);
}

/** Word-wrap runs; returns lines of runs. Pure — used to measure AND draw. */
function wrapRuns(words: Run[][], font: PDFFont, size: number, fb: PDFFont, width: number): Run[][] {
  const lines: Run[][] = [];
  let cur: Run[][] = [];
  let w = 0;
  const push = () => { if (cur.length) { lines.push(cur.flat()); cur = []; w = 0; } };
  for (const word of words) {
    const ww = word.reduce((a, r) => a + runWidth(r, font, size, fb), 0);
    if (w + ww > width && w > 0) push();
    if (ww > width) {
      for (const r of word) {
        let rest = r.text;
        const fs = r.sup || r.sub ? size * 0.62 : size;
        while (rest.length) {
          let n = 1;
          while (n < rest.length && (r.fb ? fb : font).widthOfTextAtSize(rest.slice(0, n + 1), fs) <= width) n++;
          cur.push([{ ...r, text: rest.slice(0, n) }]);
          w += (r.fb ? fb : font).widthOfTextAtSize(rest.slice(0, n), fs);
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

type FKey = "serif" | "serifBold" | "serifItalic" | "sans" | "sansBold";

type Block =
  | { kind: "qhead"; q: Question; num: number; h: number; soft: boolean; keep?: string }
  | { kind: "para"; text: string; x: number; w: number; size: number; font: FKey; lh: number; color: "ink" | "soft" | "faint"; h: number; soft: boolean; keep?: string }
  | { kind: "partFirst"; label: string; qwc: boolean; marks: number | null; text: string; x: number; w: number; labelW: number; size: number; lh: number; h: number; soft: boolean; keep?: string }
  | { kind: "figure"; path: string; img: PDFImage; dw: number; dh: number; h: number; soft: boolean; keep?: string }
  | { kind: "answer"; labels: string[]; extra: number; x: number; w: number; h: number; soft: boolean; splittable: boolean; keep?: string }
  | { kind: "opts"; options: Option[]; x: number; w: number; h: number; soft: boolean; keep?: string }
  | { kind: "optsFig"; path: string; img: PDFImage; dw: number; dh: number; h: number; soft: boolean; keep?: string }
  | { kind: "qtotal"; text: string; h: number; soft: boolean; keep?: string };

interface Asset { img: PDFImage; w: number; h: number }

const blockH = (b: { h: number }) => b.h;

/* ---------------------------------------------------------------- planner */

function figBlock(path: string, assets: Map<string, Asset>, maxW: number, maxH: number, keep?: string): Block | null {
  const a = assets.get(path);
  if (!a) return null;
  const scale = Math.min(maxW * 0.92 / a.w, maxH / a.h, 1);
  const dw = a.w * scale;
  const dh = a.h * scale;
  return { kind: "figure", path, img: a.img, dw, dh, h: dh + 16, soft: true, keep };
}

function paraBlock(text: string, x: number, w: number, fonts: Fonts, opts: Partial<{ size: number; font: FKey; lh: number; color: "ink" | "soft" | "faint"; keep: string; soft: boolean }> = {}): Block {
  const size = opts.size ?? BODY;
  const font = opts.font ?? "serif";
  const lh = opts.lh ?? LH;
  const f = fonts[font] as PDFFont;
  const lines = wrapRuns(tokenize(text), f, size, fonts.fallback, w);
  return {
    kind: "para", text, x, w, size, font, lh,
    color: opts.color ?? "ink",
    h: Math.max(1, lines.length) * lh,
    soft: opts.soft ?? true,
    keep: opts.keep,
  };
}

/** dotted answer rows for a marks value (≈ 1 line per mark + slack) */
function answerRows(marks: number): number {
  return Math.min(13, marks + (marks >= 4 ? 2 : 1));
}

/** "F =", "P =", "Minimum value of F =" → inline label for the answer area */
function isLabelLine(s: string): string | null {
  const m = s.trim().match(/^([A-Za-z ()α-ω]{0,26}?[a-zA-Z)])\s*=\s*$/);
  return m ? `${m[1].trim()} =` : null;
}

function planPart(
  part: Part | SubPart,
  isSub: boolean,
  assets: Map<string, Asset>,
  fonts: Fonts,
  contentX: number,
  contentW: number,
  keepId?: string,
): Block[] {
  const blocks: Block[] = [];
  const indent = isSub ? 24 : 0;
  const x = contentX + indent;
  const w = contentW - indent;
  const label = part.label ? `(${part.label})${"qwc" in part && part.qwc ? "*" : ""}` : null;
  const maxFigH = isSub ? 200 : 240;

  for (const f of part.figures ?? []) {
    if (f.position === "before" && (f.afterLine == null || f.afterLine === 0)) {
      const b = figBlock(f.path, assets, w, maxFigH);
      if (b) blocks.push(b);
    }
  }
  const ownBegin = blocks.length;
  if (label) {
    const labelW = (isSub ? fonts.serif : fonts.serifBold).widthOfTextAtSize(label, BODY) + 7;
    const raw = (part.lines ?? []).map((l) => sanitize(l));
    // trailing "X =" lines become inline answer labels
    const tailLabels: string[] = [];
    let end = raw.length;
    while (end > 1) {
      const cand = isLabelLine(raw[end - 1]);
      if (!cand) break;
      tailLabels.unshift(cand);
      end--;
    }
    const body = raw.slice(0, end);
    const firstText = body[0] ?? "";
    const firstW = Math.max(40, w - labelW);
    const firstLines = wrapRuns(tokenize(firstText), fonts.serif, BODY, fonts.fallback, firstW);
    blocks.push({
      kind: "partFirst", label, qwc: "qwc" in part && !!part.qwc, marks: part.marks ?? null,
      text: firstText, x, w, labelW, size: BODY, lh: LH,
      h: Math.max(1, firstLines.length) * LH, soft: false,
    });
    for (let i = 1; i < body.length; i++) {
      const f = (part.figures ?? []).find((ff) => ff.afterLine === i);
      if (f) { const b = figBlock(f.path, assets, w, maxFigH); if (b) blocks.push(b); }
      blocks.push(paraBlock(body[i], x, w, fonts));
    }
    for (const f of part.figures ?? []) {
      if (f.position !== "before" && f.afterLine == null) {
        const b = figBlock(f.path, assets, w, maxFigH);
        if (b) blocks.push(b);
      }
    }
    const marks = part.marks ?? 0;
    const hasSubs = "subparts" in part ? (part as Part).subparts.length > 0 : false;
    if (marks > 0 && !hasSubs) {
      const rows = answerRows(marks);
      const extra = Math.max(1, rows - tailLabels.length);
      blocks.push({
        kind: "answer", labels: tailLabels, extra, x, w,
        h: (tailLabels.length + extra) * RULE_SP, soft: true, splittable: true,
      });
    }
  } else {
    const raw = (part.lines ?? []).map((l) => sanitize(l));
    for (let i = 0; i < raw.length; i++) {
      const f = (part.figures ?? []).find((ff) => ff.afterLine === i);
      if (f) { const b = figBlock(f.path, assets, w, maxFigH); if (b) blocks.push(b); }
      blocks.push(paraBlock(raw[i], x, w, fonts));
    }
    for (const f of part.figures ?? []) {
      if (f.position !== "before" && f.afterLine == null) {
        const b = figBlock(f.path, assets, w, maxFigH);
        if (b) blocks.push(b);
      }
    }
  }

  const ownEnd = blocks.length;
  if ("subparts" in part) {
    const subIds = (part as Part).subparts.map((_, si) => (keepId ? `${keepId}-${si}` : undefined));
    (part as Part).subparts.forEach((sp, si) => {
      blocks.push(...planPart(sp, true, assets, fonts, contentX + 2, contentW - 2, subIds[si]));
    });
  }
  // bind the part's own blocks (label → lines → figures → answer) so a part never
  // strands its text above a page break while its figure jumps to the next page
  if (keepId) {
    const usable = A4[1] - M.top - M.bottom;
    let ownH = 0;
    for (let i = ownBegin; i < ownEnd; i++) ownH += blocks[i].h;
    if (ownH <= usable * 0.9) {
      for (let i = ownBegin; i < ownEnd; i++) {
        const b = blocks[i];
        if (b.kind === "answer") {
          blocks[i] = { ...b, splittable: false, soft: false };
        }
        blocks[i] = { ...blocks[i], keep: keepId };
      }
    }
  }
  return blocks;
}

function planQuestion(q: Question, num: number, assets: Map<string, Asset>, fonts: Fonts): Block[] {
  const contentX = M.left + NUM_W;
  const contentW = A4[0] - M.right - contentX;
  const blocks: Block[] = [];
  blocks.push({ kind: "qhead", q, num, h: 24, soft: false });

  const stemLines = q.stem?.lines ?? [];
  for (let i = 0; i < stemLines.length; i++) {
    for (const f of q.stem.figures ?? []) {
      if (f.afterLine === i) { const b = figBlock(f.path, assets, contentW, 250); if (b) blocks.push(b); }
    }
    blocks.push(paraBlock(stemLines[i], contentX, contentW, fonts));
  }
  for (const f of q.stem.figures ?? []) {
    if (f.afterLine == null) { const b = figBlock(f.path, assets, contentW, 250); if (b) blocks.push(b); }
  }

  if (q.type === "mcq") {
    if (q.options.length === 4) {
      const maxLen = Math.max(...q.options.map((o) => o.text.length));
      const twoCol = maxLen <= 20;
      const letterW = 30, boxW = 0;
      let h = 8;
      if (twoCol) {
        const colW = (contentW - 8) / 2;
        const cellHs = q.options.map((o) =>
          Math.max(1, wrapRuns(tokenize(o.text), fonts.serif, BODY, fonts.fallback, colW - letterW).length) * 14 + 6,
        );
        h += Math.max(cellHs[0], cellHs[2]) + 4 + Math.max(cellHs[1], cellHs[3]) + 8;
      } else {
        for (const o of q.options) {
          const lines = wrapRuns(tokenize(o.text), fonts.serif, BODY, fonts.fallback, contentW - letterW);
          h += Math.max(1, lines.length) * LH + 8;
        }
      }
      blocks.push({ kind: "opts", options: q.options, x: contentX + 4, w: contentW - 4, h, soft: false, keep: `mcq${num}` });
    } else if (q.optionsFigure) {
      const a = assets.get(q.optionsFigure.path);
      if (a) {
        const scale = Math.min((contentW * 0.94) / a.w, 205 / a.h, 1);
        blocks.push({
          kind: "optsFig", path: q.optionsFigure.path, img: a.img,
          dw: a.w * scale, dh: a.h * scale, h: a.h * scale + 14, soft: false, keep: `mcq${num}`,
        });
      }
    }
    blocks.push({ kind: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`, h: 26, soft: false, keep: `mcq${num}` });
    // bind the whole MCQ together when it fits one page
    const total = blocks.reduce((a, b) => a + blockH(b), 0);
    const usable = A4[1] - M.top - M.bottom;
    if (total <= usable - 6) {
      return blocks.map((b) => ({ ...b, keep: `mcq${num}`, soft: false }));
    }
    return blocks;
  }

  for (const p of q.parts) {
    blocks.push(...planPart(p, false, assets, fonts, contentX, contentW, `p${num}-${q.parts.indexOf(p)}`));
  }
  blocks.push({ kind: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`, h: 26, soft: false });
  return blocks;
}

/* -------------------------------------------------------- mark scheme plan */

const LABEL_COL = 50;
const MARKS_COL = 42;

interface MsPoint { text: string; marks: number | null; example: boolean; guidance: string[]; image?: string | null }

/** Precomputed (at plan time) rendering data for one marking point. */
interface PtPre {
  lines: Run[][];          // wrapped main text @9.5 serif
  guideLines: Run[][];     // wrapped guidance @8.5 italic
  img?: { dw: number; dh: number };  // image draw size
  distractor: boolean;
  height: number;          // exact height this point consumes when drawn
}

type MsBlock =
  | { kind: "msQHead"; q: Question; num: number; h: number; soft: boolean; keep?: string }
  | { kind: "msRow"; label: string; points: MsPoint[]; marksSum: number | null; x: number; w: number; labelX: number; textX: number; textW: number; h: number; soft: boolean; ptsPre: PtPre[]; keep?: string };

function distractor(t: string): boolean {
  return /^[A-D] is (not )?/.test(t.trim()) && /because/i.test(t);
}

function planPoints(pts: MsPoint[], textW: number, assets: Map<string, Asset>, fonts: Fonts): PtPre[] {
  const pre: PtPre[] = [];
  for (const pt of pts) {
    const dis = distractor(pt.text);
    if (pt.image) {
      const a = assets.get(pt.image);
      const scale = a ? Math.min(175 / a.h, (textW - 20) / a.w, 1) : 0;
      const dw = a ? a.w * scale : 0;
      const dh = a ? a.h * scale : 0;
      pre.push({ lines: [], guideLines: [], img: { dw, dh }, distractor: dis, height: dh + 12 });
    } else {
      const lines = wrapRuns(tokenize(pt.text), fonts.serif, 9.5, fonts.fallback, textW - 20);
      const guideLines = (pt.guidance ?? []).flatMap((g) => wrapRuns(tokenize(g), fonts.serifItalic, 8.5, fonts.fallback, textW - 34));
      const height = lines.length * 13.5 + guideLines.length * 12 + 4;
      pre.push({ lines, guideLines, distractor: dis, height });
    }
  }
  return pre;
}

function planMs(qs: Question[], numById: Map<string, number>, assets: Map<string, Asset>, fonts: Fonts): MsBlock[] {
  const contentX = M.left + NUM_W;
  const contentW = A4[0] - M.right - contentX;
  const blocks: MsBlock[] = [];
  for (const q of qs) {
    const num = numById.get(q.questionId) ?? 0;
    blocks.push({ kind: "msQHead", q, num, h: 24, soft: false });

    const labelX = contentX;
    const textX = contentX + LABEL_COL;
    const textW = contentW - LABEL_COL - MARKS_COL;

    if (q.type === "mcq") {
      const pts = (q.ms.rows ?? []).flatMap((r) => r.markingPoints);
      const pre = planPoints(pts, textW, assets, fonts);
      const h = pre.reduce((a, p) => a + p.height, 0) + 14;
      blocks.push({ kind: "msRow", label: "Ans", points: pts, marksSum: q.totalMarks, x: contentX, w: contentW, labelX, textX, textW, h, soft: false, ptsPre: pre });
      continue;
    }

    for (const row of q.ms.rows ?? []) {
      const pre = planPoints(row.markingPoints, textW, assets, fonts);
      const h = pre.reduce((a, p) => a + p.height, 0) + 14;
      const label = row.label && row.label !== String(q.number)
        ? row.label.replace(new RegExp(`^${q.number}`), "")
        : "";
      blocks.push({
        kind: "msRow", label, points: row.markingPoints, marksSum: row.marks,
        x: contentX, w: contentW, labelX, textX, textW, h, soft: true, ptsPre: pre,
      });
    }
  }
  return blocks;
}

/* ------------------------------------------------------------- pagination */

type AnyBlock = Block | MsBlock;

function paginate(blocks: AnyBlock[], usableH: number): AnyBlock[][] {
  const pages: AnyBlock[][] = [];
  let cur: AnyBlock[] = [];
  let y = usableH;
  const groupHeights = new Map<string, number>();
  for (const b of blocks) {
    if (b.keep) groupHeights.set(b.keep, (groupHeights.get(b.keep) ?? 0) + b.h);
  }

  const newPage = () => { pages.push(cur); cur = []; y = usableH; };

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];

    // keep-together groups (whole MCQ on one page)
    if (b.keep) {
      const gh = groupHeights.get(b.keep) ?? b.h;
      if (gh <= usableH) {
        const group: AnyBlock[] = [];
        let j = i;
        while (j < blocks.length && blocks[j].keep === b.keep) { group.push(blocks[j]); j++; }
        if (y - gh < 0) newPage();
        cur.push(...group);
        y -= gh;
        i = j - 1;
        continue;
      }
      // degraded: fall through to per-block placement
    }

    // splittable answer space: place as many dotted rows as fit (≥3), push the rest
    if ("splittable" in b && b.splittable && y - b.h < 0) {
      const ab = b;
      const totalRows = ab.labels.length + ab.extra;
      const fitRows = Math.floor((y - 6) / RULE_SP);
      if (fitRows >= 3 && fitRows < totalRows) {
        const firstExtra = fitRows - ab.labels.length;
        if (firstExtra >= 1) {
          const first: AnyBlock = { ...ab, extra: firstExtra, h: fitRows * RULE_SP, splittable: false, soft: false };
          const restRows = totalRows - fitRows;
          const rest: AnyBlock = { ...ab, labels: [], extra: restRows, h: restRows * RULE_SP, splittable: false, soft: false };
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
      // keep-with-next: headers and labels never sit alone at the bottom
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

/* ----------------------------------------------------------------- draw */

interface Ctx {
  doc: PDFDocument;
  page: ReturnType<PDFDocument["addPage"]>;
  y: number;
  fonts: Fonts;
}

function newPage(ctx: Ctx) {
  ctx.page = ctx.doc.addPage(A4);
  ctx.y = A4[1] - M.top;
}

function colorOf(c: "ink" | "soft" | "faint") {
  return c === "ink" ? INK : c === "soft" ? SOFT : FAINT;
}

function drawRuns(
  ctx: Ctx, lines: Run[][], x: number, size: number, font: PDFFont, lh: number, color: ReturnType<typeof rgb>,
) {
  for (const line of lines) {
    let cx = x;
    for (const r of line) {
      const fs = r.sup || r.sub ? size * 0.62 : size;
      const dy = r.sup ? size * 0.33 : r.sub ? -size * 0.15 : 0;
      textCS(ctx, r.text, {  x: cx, y: ctx.y - size + dy, size: fs, font: r.fb ? ctx.fonts.fallback : font, color });
      cx += runWidth(r, font, size, ctx.fonts.fallback);
    }
    ctx.y -= lh;
  }
}

function wrapText(words: Run[][], fonts: Fonts, font: PDFFont, size: number, width: number): Run[][] {
  return wrapRuns(words, font, size, fonts.fallback, width);
}

function framedImage(ctx: Ctx, img: PDFImage, dw: number, dh: number, centerX: number, gap: number) {
  const pad = 4;
  const x0 = centerX - dw / 2 - pad;
  const y0 = ctx.y - dh - pad;
  ctx.page.drawRectangle({ x: x0, y: y0, width: dw + pad * 2, height: dh + pad * 2, color: rgb(1, 1, 1), borderColor: HAIR, borderWidth: 0.6 });
  ctx.page.drawImage(img, { x: x0 + pad, y: y0 + pad, width: dw, height: dh });
  ctx.y -= dh + gap;
}


/** drawText with letter-spacing (pdf-lib runtime supports it; typings do not). */
function textCS(ctx: Ctx, t: string, o: { x: number; y: number; size: number; font: PDFFont; color: ReturnType<typeof rgb> }, cs = 0) {
  ctx.page.drawText(t, { ...o, characterSpacing: cs } as Parameters<typeof ctx.page.drawText>[1]);
}

function drawDotted(ctx: Ctx, x: number, w: number) {
  ctx.page.drawLine({
    start: { x, y: ctx.y - 9 }, end: { x: x + w, y: ctx.y - 9 },
    thickness: 0.8, color: RULE, dashArray: [1.4, 2.6],
  });
}

function renderQPPage(ctx: Ctx, blocks: Block[]) {
  const contentX = M.left + NUM_W;
  const contentW = A4[0] - M.right - contentX;
  for (const b of blocks) {
    switch (b.kind) {
      case "qhead": {
        ctx.page.drawText(String(b.num), { x: M.left + 2, y: ctx.y - 12, size: 12, font: ctx.fonts.serifBold, color: INK });
        const tag = `${b.q.session}  ·  ${b.q.paperCode}  ·  Q${b.q.number}  ·  ${b.q.difficulty}`;
        const tw = ctx.fonts.sans.widthOfTextAtSize(tag, 7.5);
        ctx.page.drawText(tag, { x: A4[0] - M.right - tw, y: ctx.y - 9.5, size: 7.5, font: ctx.fonts.sans, color: FAINT });
        ctx.y -= b.h;
        break;
      }
      case "para": {
        const lines = wrapText(tokenize(b.text), ctx.fonts, ctx.fonts[b.font] as PDFFont, b.size, b.w);
        drawRuns(ctx, lines, b.x, b.size, ctx.fonts[b.font] as PDFFont, b.lh, colorOf(b.color));
        break;
      }
      case "partFirst": {
        const label = `${b.label}${b.qwc ? "*" : ""}`;
        ctx.page.drawText(label, { x: b.x, y: ctx.y - BODY, size: BODY, font: ctx.fonts.serifBold, color: INK });
        const firstW = Math.max(40, b.w - b.labelW);
        const lines = wrapText(tokenize(b.text), ctx.fonts, ctx.fonts.serif, b.size, firstW);
        if (lines.length) {
          let cx = b.x + b.labelW;
          for (const r of lines[0]) {
            const fs = r.sup || r.sub ? b.size * 0.62 : b.size;
            const dy = r.sup ? b.size * 0.33 : r.sub ? -b.size * 0.15 : 0;
            ctx.page.drawText(r.text, { x: cx, y: ctx.y - b.size + dy, size: fs, font: r.fb ? ctx.fonts.fallback : ctx.fonts.serif, color: INK });
            cx += runWidth(r, ctx.fonts.serif, b.size, ctx.fonts.fallback);
          }
          ctx.y -= b.lh;
          drawRuns(ctx, lines.slice(1), b.x + b.labelW, b.size, ctx.fonts.serif, b.lh, INK);
        } else {
          ctx.y -= b.lh;
        }
        if (b.marks != null) {
          const mt = `(${b.marks})`;
          const mw = ctx.fonts.serif.widthOfTextAtSize(mt, BODY);
          ctx.page.drawText(mt, { x: A4[0] - M.right - mw, y: ctx.y + b.lh - BODY, size: BODY, font: ctx.fonts.serif, color: SOFT });
        }
        break;
      }
      case "figure": framedImage(ctx, b.img, b.dw, b.dh, contentX + contentW / 2, 16); break;
      case "optsFig": framedImage(ctx, b.img, b.dw, b.dh, contentX + contentW / 2, 14); break;
      case "opts": {
        const maxLen = Math.max(...b.options.map((o) => o.text.length));
        const twoCol = maxLen <= 20;
        const boxS = 7.5;
        if (twoCol) {
          const colW = (b.w - 8) / 2;
          const cellHs = b.options.map((o) =>
            Math.max(1, wrapText(tokenize(o.text), ctx.fonts, ctx.fonts.serif, BODY, colW - 30).length) * 14 + 6,
          );
          const drawOpt = (o: Option, cx: number) => {
            const top = ctx.y;
            ctx.page.drawRectangle({ x: cx, y: top - boxS + 2, width: boxS, height: boxS, borderColor: RULE, borderWidth: 0.8 });
            ctx.page.drawText(o.letter, { x: cx + 13, y: top - BODY + 2, size: BODY, font: ctx.fonts.serifBold, color: INK });
            const lines = wrapText(tokenize(o.text), ctx.fonts, ctx.fonts.serif, BODY, colW - 30);
            ctx.y = top + 2; // drawRuns baseline = top + 2 - BODY → matches letter baseline
            drawRuns(ctx, lines, cx + 30, BODY, ctx.fonts.serif, 14, INK);
            ctx.y = top;
          };
          const r1 = Math.max(cellHs[0], cellHs[2]);
          const r2 = Math.max(cellHs[1], cellHs[3]);
          drawOpt(b.options[0], b.x);
          drawOpt(b.options[2], b.x + colW + 8);
          ctx.y -= r1 + 4;
          drawOpt(b.options[1], b.x);
          drawOpt(b.options[3], b.x + colW + 8);
          ctx.y -= r2 + 8;
        } else {
          for (const o of b.options) {
            const baseY = ctx.y;
            ctx.page.drawRectangle({ x: b.x, y: baseY - boxS + 2, width: boxS, height: boxS, borderColor: RULE, borderWidth: 0.8 });
            ctx.page.drawText(o.letter, { x: b.x + 13, y: baseY - BODY + 2, size: BODY, font: ctx.fonts.serifBold, color: INK });
            const lines = wrapText(tokenize(o.text), ctx.fonts, ctx.fonts.serif, BODY, b.w - 30);
            ctx.y = baseY + 2; // first run baseline lands on the letter baseline
            drawRuns(ctx, lines, b.x + 30, BODY, ctx.fonts.serif, LH, INK);
            ctx.y = baseY - (Math.max(1, lines.length) * LH + 8);
          }
        }
        break;
      }
      case "answer": {
        const totalRows = b.labels.length + b.extra;
        for (let i = 0; i < totalRows; i++) {
          const label = i < b.labels.length ? b.labels[i] : null;
          if (label) {
            const lw = ctx.fonts.serif.widthOfTextAtSize(label, BODY);
            ctx.page.drawText(label, { x: b.x, y: ctx.y - BODY + 2, size: BODY, font: ctx.fonts.serif, color: INK });
            drawDotted(ctx, b.x + lw + 12, b.w - lw - 12);
          } else {
            drawDotted(ctx, b.x + 10, b.w - 10);
          }
          ctx.y -= RULE_SP;
        }
        break;
      }
      case "qtotal": {
        ctx.page.drawLine({ start: { x: contentX, y: ctx.y - 4 }, end: { x: A4[0] - M.right, y: ctx.y - 4 }, thickness: 0.7, color: HAIR });
        const tw = ctx.fonts.serifBold.widthOfTextAtSize(b.text, 9.5);
        ctx.page.drawText(b.text, { x: A4[0] - M.right - tw, y: ctx.y - 18, size: 9.5, font: ctx.fonts.serifBold, color: INK });
        ctx.y -= b.h;
        break;
      }
    }
  }
}

// module-level asset map used by the MS renderer for worked-example images
let ctxAssets = new Map<string, Asset>();

function renderMsPage(ctx: Ctx, blocks: MsBlock[]) {
  const contentX = M.left + NUM_W;
  const contentW = A4[0] - M.right - contentX;
  for (const b of blocks) {
    switch (b.kind) {
      case "msQHead": {
        ctx.page.drawRectangle({ x: contentX, y: ctx.y - 18, width: contentW, height: 18, color: CHIP_BG });
        ctx.page.drawText(`Question ${b.num}`, { x: contentX + 10, y: ctx.y - 13, size: 9.5, font: ctx.fonts.sansBold, color: INK });
        const tag = `${b.q.session}  ·  ${b.q.totalMarks} mark${b.q.totalMarks > 1 ? "s" : ""}`;
        const tw = ctx.fonts.sans.widthOfTextAtSize(tag, 7.5);
        ctx.page.drawText(tag, { x: A4[0] - M.right - 10 - tw, y: ctx.y - 12.5, size: 7.5, font: ctx.fonts.sans, color: FAINT });
        ctx.y -= b.h + 4;
        break;
      }
      case "msRow": {
        const rowTop = ctx.y;
        if (b.label) {
          ctx.page.drawText(b.label, { x: b.labelX + 2, y: rowTop - 11, size: 9.5, font: ctx.fonts.serifBold, color: NAVY });
        }
        let marksDrawn = false;
        for (let pi = 0; pi < b.points.length; pi++) {
          const pt = b.points[pi];
          const pre = b.ptsPre[pi];
          if (pre.img && pt.image) {
            const a = ctxAssets.get(pt.image);
            if (a && pre.img.dh > 0) {
              const ix = b.textX + 4 + (b.textW - 24 - pre.img.dw) / 2;
              ctx.page.drawImage(a.img, { x: ix, y: ctx.y - pre.img.dh - 4, width: pre.img.dw, height: pre.img.dh });
              ctx.y -= pre.img.dh + 12;
            }
          } else {
            // per-point marks token on the first line of the point
            if (pt.marks != null) {
              const mt = `(${pt.marks})`;
              ctx.page.drawText(mt, { x: A4[0] - M.right - ctx.fonts.serif.widthOfTextAtSize(mt, 9), y: ctx.y - 9.5, size: 9, font: ctx.fonts.serif, color: SOFT });
              marksDrawn = true;
            }
            drawRuns(ctx, pre.lines, b.textX + 2, 9.5, ctx.fonts.serif, 13.5, pre.distractor ? FAINT : INK);
            drawRuns(ctx, pre.guideLines, b.textX + 16, 8.5, ctx.fonts.serifItalic, 12, FAINT);
            ctx.y -= 4;
          }
        }
        if (!marksDrawn && b.marksSum != null && b.points.length === 0) {
          const mt = `(${b.marksSum})`;
          ctx.page.drawText(mt, { x: A4[0] - M.right - ctx.fonts.serif.widthOfTextAtSize(mt, 9), y: rowTop - 9.5, size: 9, font: ctx.fonts.serif, color: SOFT });
        }
        ctx.page.drawLine({ start: { x: b.x, y: ctx.y - 3 }, end: { x: A4[0] - M.right, y: ctx.y - 3 }, thickness: 0.5, color: HAIR });
        ctx.y -= 14;
        break;
      }
    }
  }
}

/* ----------------------------------------------------------------- cover */

function drawCover(ctx: Ctx, title: string, subtitle: string, totalMarks: number, minutes: number, topics: string[], count: number, forMs: boolean) {
  const width = A4[0] - M.left - M.right;
  const bandH = 104;
  ctx.page.drawRectangle({ x: 0, y: A4[1] - bandH, width: A4[0], height: bandH, color: NAVY });
  textCS(ctx, "QUANTA", { x: M.left, y: A4[1] - 52, size: 21, font: ctx.fonts.sansBold, color: rgb(1, 1, 1) }, 5);
  textCS(ctx, "TOPICAL PAPER ENGINE", {  x: M.left + 1, y: A4[1] - 68, size: 7, font: ctx.fonts.sans, color: rgb(0.75, 0.8, 0.87) }, 3);
  const code = "WPH11/01";
  const cw = ctx.fonts.sansBold.widthOfTextAtSize(code, 12);
  textCS(ctx, code, {  x: A4[0] - M.right - cw, y: A4[1] - 50, size: 12, font: ctx.fonts.sansBold, color: rgb(1, 1, 1) });
  const kind = forMs ? "MARK SCHEME" : "QUESTION PAPER";
  const kw = ctx.fonts.sans.widthOfTextAtSize(kind, 7.5);
  textCS(ctx, kind, { x: A4[0] - M.right - kw, y: A4[1] - 66, size: 7.5, font: ctx.fonts.sans, color: rgb(0.75, 0.8, 0.87) }, 2);

  let y = A4[1] - bandH - 40;
  textCS(ctx, "PEARSON EDEXCEL IAL  ·  PHYSICS", {  x: M.left, y, size: 8, font: ctx.fonts.sansBold, color: NAVY }, 2);
  y -= 27;
  textCS(ctx, title, {  x: M.left, y, size: 19, font: ctx.fonts.serifBold, color: INK });
  y -= 20;
  ctx.page.drawText(subtitle, { x: M.left, y, size: 10.5, font: ctx.fonts.serifItalic, color: SOFT });
  y -= 26;
  ctx.page.drawLine({ start: { x: M.left, y }, end: { x: M.left + width, y }, thickness: 0.8, color: RULE });

  // stat boxes
  y -= 26;
  const gap = 12;
  const bw = (width - gap * 2) / 3;
  const bh = 62;
  const stats: Array<[string, string]> = [
    ["QUESTIONS", String(count)],
    ["TOTAL MARKS", String(totalMarks)],
    ["SUGGESTED TIME", `${minutes} min`],
  ];
  for (let i = 0; i < 3; i++) {
    const bx = M.left + i * (bw + gap);
    ctx.page.drawRectangle({ x: bx, y: y - bh, width: bw, height: bh, borderColor: RULE, borderWidth: 1, color: rgb(1, 1, 1) });
    textCS(ctx, stats[i][0], { x: bx + 14, y: y - 24, size: 7, font: ctx.fonts.sansBold, color: FAINT }, 1.5);
    textCS(ctx, stats[i][1], {  x: bx + 14, y: y - 48, size: 15, font: ctx.fonts.serifBold, color: INK });
  }
  y -= bh + 32;

  // name / date write-in lines
  const halfW = (width - 24) / 2;
  textCS(ctx, "NAME", { x: M.left, y: y - 8, size: 7, font: ctx.fonts.sansBold, color: FAINT }, 1.5);
  ctx.page.drawLine({ start: { x: M.left + 42, y: y - 8 }, end: { x: M.left + halfW, y: y - 8 }, thickness: 0.8, color: RULE });
  textCS(ctx, "DATE", {  x: M.left + halfW + 24, y: y - 8, size: 7, font: ctx.fonts.sansBold, color: FAINT }, 1.5);
  ctx.page.drawLine({ start: { x: M.left + halfW + 62, y: y - 8 }, end: { x: M.left + width, y: y - 8 }, thickness: 0.8, color: RULE });
  y -= 34;

  // instructions box
  const instrH = 110;
  ctx.page.drawRectangle({ x: M.left, y: y - instrH, width, height: instrH, color: CHIP_BG, borderColor: HAIR, borderWidth: 1 });
  textCS(ctx, "INSTRUCTIONS", {  x: M.left + 16, y: y - 24, size: 7.5, font: ctx.fonts.sansBold, color: NAVY }, 2);
  const instr = forMs
    ? [
        "Mark scheme generated from the official Pearson Edexcel mark schemes.",
        "Accept alternative wording carrying the same physics; ranges shown where allowed.",
        "Each marking point scores the marks shown in brackets at the right of its row.",
        "For MCQs the correct option is stated first, followed by the distractor rationale.",
      ]
    : [
        "Answer all questions in the spaces provided.",
        "Show all your working for calculations and include units where appropriate.",
        "The marks for each part are shown in brackets — use them as a time guide.",
        "Questions are taken from Pearson Edexcel IAL WPH11 past papers.",
      ];
  let iy = y - 44;
  for (const line of instr) {
    textCS(ctx, "•", {  x: M.left + 18, y: iy, size: 9.5, font: ctx.fonts.serif, color: SOFT });
    ctx.page.drawText(line, { x: M.left + 32, y: iy, size: 9.5, font: ctx.fonts.serif, color: INK });
    iy -= 17;
  }
  y -= instrH + 30;

  // coverage chips
  textCS(ctx, "COVERAGE", { x: M.left, y: y - 6, size: 7, font: ctx.fonts.sansBold, color: FAINT }, 2);
  let cx = M.left;
  let cy = y - 28;
  for (const t of topics) {
    const tw = ctx.fonts.sans.widthOfTextAtSize(t, 8.5) + 20;
    if (cx + tw > M.left + width) { cx = M.left; cy -= 24; }
    ctx.page.drawRectangle({ x: cx, y: cy - 14, width: tw, height: 19, borderColor: RULE, borderWidth: 0.8, color: rgb(1, 1, 1) });
    ctx.page.drawText(t, { x: cx + 10, y: cy - 8, size: 8.5, font: ctx.fonts.sans, color: INK });
    cx += tw + 8;
  }

  ctx.page.drawLine({ start: { x: M.left, y: 52 }, end: { x: M.left + width, y: 52 }, thickness: 0.6, color: HAIR });
  ctx.page.drawText("Generated with Quanta — topical past-paper engine  ·  Question content © Pearson Edexcel", {
    x: M.left, y: 40, size: 7.5, font: ctx.fonts.sans, color: FAINT,
  });
}

/* ---------------------------------------------------------------- footer */

function drawPageFooter(ctx: Ctx, pageNum: number, total: number, label: string) {
  ctx.page.drawLine({ start: { x: M.left, y: 46 }, end: { x: A4[0] - M.right, y: 46 }, thickness: 0.5, color: HAIR });
  ctx.page.drawText(label, { x: M.left, y: 34, size: 7.5, font: ctx.fonts.sans, color: FAINT });
  const pn = `Page ${pageNum} of ${total}`;
  const pw = ctx.fonts.sans.widthOfTextAtSize(pn, 7.5);
  ctx.page.drawText(pn, { x: A4[0] - M.right - pw, y: 34, size: 7.5, font: ctx.fonts.sans, color: FAINT });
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
  doc.setTitle(mode === "qp" ? "Quanta Topical Paper — WPH11" : "Quanta Mark Scheme — WPH11");
  doc.setProducer("Quanta");
  const fs = await import("fs/promises");
  const readFont = async (name: string) => new Uint8Array(await fs.readFile(name));
  const fonts: Fonts = {
    serif: await doc.embedFont(await readFont(`${F}LiberationSerif-Regular.ttf`), { subset: true }),
    serifBold: await doc.embedFont(await readFont(`${F}LiberationSerif-Bold.ttf`), { subset: true }),
    serifItalic: await doc.embedFont(await readFont(`${F}LiberationSerif-Italic.ttf`), { subset: true }),
    sans: await doc.embedFont(await readFont(`${F}LiberationSans-Regular.ttf`), { subset: true }),
    sansBold: await doc.embedFont(await readFont(`${F}LiberationSans-Bold.ttf`), { subset: true }),
    fallback: await doc.embedFont(await readFont(`${F_DEJAVU}DejaVuSans.ttf`), { subset: true }),
  };

  // load unique figures
  const assets = new Map<string, Asset>();
  const paths = new Set<string>();
  for (const q of questions) for (const p of collectFigurePaths(q)) paths.add(p);
  for (const p of paths) {
    try {
      const bytes = await fs.readFile(`/home/z/my-project/public${p}`);
      const img = await doc.embedPng(bytes);
      assets.set(p, { img, w: img.width, h: img.height });
    } catch { /* missing figure — skip; QA validated presence */ }
  }
  ctxAssets = assets;

  const totalMarks = questions.reduce((a, q) => a + q.totalMarks, 0);
  const minutes = Math.round(totalMarks * (90 / 80));
  const topics = [...new Set(questions.map((q) => q.topic))];
  const numById = new Map(questions.map((q, i) => [q.questionId, i + 1]));
  const usableH = A4[1] - M.top - M.bottom;

  const ctx: Ctx = { doc, page: doc.addPage(A4), y: 0, fonts };
  drawCover(
    ctx,
    "Unit 1: Mechanics and Materials",
    mode === "qp"
      ? "A topical practice paper compiled from past exam questions"
      : "Mark schemes for the accompanying topical practice paper",
    totalMarks, minutes, topics, questions.length, mode === "ms",
  );

  if (mode === "qp") {
    const planned = questions.flatMap((q, i) => planQuestion(q, i + 1, assets, fonts));
    const qpages = paginate(planned, usableH) as Block[][];
    for (const pb of qpages) {
      newPage(ctx);
      renderQPPage(ctx, pb);
    }
  } else {
    const planned = planMs(questions, numById, assets, fonts);
    const mpages = paginate(planned, usableH) as MsBlock[][];
    for (const pb of mpages) {
      newPage(ctx);
      renderMsPage(ctx, pb);
    }
  }

  // footers on content pages
  const pages = doc.getPages();
  const label = mode === "qp"
    ? "Quanta  ·  WPH11 Topical Paper  ·  Unit 1 — Mechanics and Materials"
    : "Quanta  ·  WPH11 Mark Scheme  ·  Unit 1 — Mechanics and Materials";
  for (let i = 1; i < pages.length; i++) {
    drawPageFooter({ ...ctx, page: pages[i] } as Ctx, i + 1, pages.length, label);
  }

  return await doc.save();
}
