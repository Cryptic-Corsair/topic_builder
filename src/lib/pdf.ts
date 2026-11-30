/**
 * Quanta exam-paper PDF engine (pdf-lib).
 * Renders exam-style question papers and mark schemes from verified bank records.
 * Handles ^{...} superscript / _{...} subscript markers, figures, MCQ options,
 * answer spaces scaled to marks, cover page, footers.
 */
import { PDFDocument, rgb, PDFFont, PDFImage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { Question, Part, Figure } from "@/lib/types";

const A4: [number, number] = [595.28, 841.89];
const M = { left: 56, right: 56, top: 60, bottom: 56 };

const INK = rgb(0.11, 0.12, 0.16);
const FAINT = rgb(0.45, 0.48, 0.55);
const ACCENT = rgb(0.05, 0.55, 0.48);
const PAPER = rgb(1, 1, 1);
const RULE = rgb(0.82, 0.82, 0.86);

interface Ctx {
  doc: PDFDocument;
  page: ReturnType<PDFDocument["addPage"]>;
  y: number;
  serif: PDFFont;
  serifBold: PDFFont;
  serifItalic: PDFFont;
  helv: PDFFont;
  helvBold: PDFFont;
  mono: PDFFont;
}

function newPage(ctx: Ctx, footer?: (page: number) => void) {
  ctx.page = ctx.doc.addPage(A4);
  ctx.y = A4[1] - M.top;
}

function ensureSpace(ctx: Ctx, needed: number, drawFooter: () => void) {
  if (ctx.y - needed < M.bottom) {
    drawFooter();
    newPage(ctx);
  }
}

type Seg = { text: string; sup: boolean; sub: boolean };

/** Normalize text for embedded fonts: math-alphanumerics → ASCII, special spaces → space. */
function sanitize(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\u2009\u200a\u202f\u00a0\u2007]/g, " ")
    .replace(/\u2212/g, "-")
    .replace(/\u03bc/g, "\u00b5");
}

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

interface TextStyle {
  size: number;
  font: PDFFont;
  color?: ReturnType<typeof rgb>;
  lineHeight?: number;
}

/** Word-wrapped paragraph writer with sup/sub support. Returns height used. */
function writeParagraph(ctx: Ctx, text: string, style: TextStyle, x: number, width: number): number {
  const size = style.size;
  const lh = style.lineHeight ?? size * 1.42;
  const segs = parseSegments(text);
  // tokenize into words with per-word segment runs
  type Run = { text: string; sup: boolean; sub: boolean };
  const words: Run[][] = [];
  let cur: Run[] = [];
  for (const s of segs) {
    const parts = s.text.split(/(\s+)/);
    for (const p of parts) {
      if (p.length === 0) continue;
      if (/^\s+$/.test(p)) {
        if (cur.length) words.push(cur);
        words.push([{ text: " ", sup: false, sub: false }]);
        cur = [];
      } else {
        cur.push({ text: p, sup: s.sup, sub: s.sub });
      }
    }
  }
  if (cur.length) words.push(cur);

  const runWidth = (r: Run) => {
    const fs = r.sup || r.sub ? size * 0.64 : size;
    return style.font.widthOfTextAtSize(r.text, fs);
  };

  const drawLine = (lineWords: Run[][]) => {
    let cx = x;
    for (const w of lineWords) {
      for (const r of w) {
        const fs = r.sup || r.sub ? size * 0.64 : size;
        const dy = r.sup ? size * 0.34 : r.sub ? -size * 0.16 : 0;
        ctx.page.drawText(r.text, {
          x: cx,
          y: ctx.y - size + dy,
          size: fs,
          font: style.font,
          color: style.color ?? INK,
        });
        cx += runWidth(r);
      }
    }
  };

  const lineWords: Run[][] = [];
  let lw = 0;
  let totalH = 0;
  const flush = () => {
    if (!lineWords.length) return;
    drawLine(lineWords);
    ctx.y -= lh;
    totalH += lh;
    lineWords.length = 0;
    lw = 0;
  };

  for (const w of words) {
    const wWidth = w.reduce((a, r) => a + runWidth(r), 0);
    if (lw + wWidth > width && lw > 0) {
      flush();
    }
    if (wWidth > width) {
      // very long token: hard-break by characters
      for (const r of w) {
        let rest = r.text;
        while (rest.length) {
          let n = 1;
          while (n < rest.length && style.font.widthOfTextAtSize(rest.slice(0, n + 1), r.sup || r.sub ? size * 0.64 : size) <= width) n++;
          const chunk = rest.slice(0, n);
          rest = rest.slice(n);
          lineWords.push([{ text: chunk, sup: r.sup, sub: r.sub }]);
          lw += style.font.widthOfTextAtSize(chunk, r.sup || r.sub ? size * 0.64 : size);
          if (lw >= width * 0.98) flush();
        }
      }
    } else {
      lineWords.push(w);
      lw += wWidth;
    }
  }
  flush();
  return totalH;
}

function drawDottedRules(ctx: Ctx, x: number, width: number, lines: number) {
  ctx.page.setFont(ctx.serif);
  for (let i = 0; i < lines; i++) {
    ensureSpace(ctx, 24, () => {});
    const y = ctx.y - 12;
    ctx.page.drawLine({
      start: { x, y },
      end: { x: x + width, y },
      thickness: 0.7,
      color: RULE,
      dashArray: [1.6, 2.6],
    });
    ctx.y -= 24;
  }
}

function figurePaths(q: Question): string[] {
  const paths: string[] = [];
  for (const f of q.stem?.figures ?? []) paths.push(f.path);
  for (const p of q.parts ?? []) {
    for (const f of p.figures ?? []) paths.push(f.path);
    for (const sp of p.subparts ?? [])
      for (const f of sp.figures ?? []) paths.push(f.path);
  }
  if (q.optionsFigure) paths.push(q.optionsFigure.path);
  for (const row of q.ms?.rows ?? [])
    for (const mp of row.markingPoints ?? [])
      if (mp.image) paths.push(mp.image);
  return paths;
}

function drawImage(ctx: Ctx, img: PDFImage, width: number, maxScale = 0.86) {
  const maxW = width * maxScale;
  const scale = Math.min(maxW / img.width, 1);
  const w = img.width * scale;
  const h = img.height * scale;
  ensureSpace(ctx, h + 26, () => {});
  ctx.page.drawImage(img, { x: M.left + (width - w) / 2, y: ctx.y - h - 6, width: w, height: h });
  ctx.y -= h + 18;
}

function drawFigures(ctx: Ctx, figs: { path: string }[] | undefined, assets: Map<string, PDFImage>, width: number) {
  for (const f of figs ?? []) {
    const img = assets.get(f.path);
    if (img) drawImage(ctx, img, width);
  }
}

async function drawQuestion(ctx: Ctx, q: Question, displayNum: number, assets: Map<string, PDFImage>, skipAnswerSpace = false) {
  const width = A4[0] - M.left - M.right;
  // source tag line
  ensureSpace(ctx, 60, () => {});
  ctx.page.drawText(`Question ${displayNum}`, {
    x: M.left, y: ctx.y - 13, size: 11.5, font: ctx.helvBold, color: INK,
  });
  const tag = `${q.session}  ·  ${q.paperCode}  ·  Q${q.number}`;
  const tagW = ctx.helv.widthOfTextAtSize(tag, 8.5);
  ctx.page.drawText(tag, { x: M.left + width - tagW, y: ctx.y - 11, size: 8.5, font: ctx.helv, color: FAINT });
  const diff = q.difficulty.toUpperCase();
  const diffW = ctx.helvBold.widthOfTextAtSize(diff, 7);
  ctx.page.drawText(diff, { x: M.left + width - tagW - diffW - 14, y: ctx.y - 11, size: 7, font: ctx.helvBold, color: ACCENT });
  ctx.y -= 22;
  ctx.page.drawLine({ start: { x: M.left, y: ctx.y }, end: { x: M.left + width, y: ctx.y }, thickness: 0.8, color: rgb(0.85, 0.86, 0.9) });
  ctx.y -= 10;

  // stem (figures with afterLine interleave at their anchored positions;
  // unanchored figures render after all stem lines)
  const tableOpts = q.type === "mcq" && q.options.some((o) => o.text.includes(" | "));
  const tableCols = tableOpts
    ? Math.max(...q.options.map((o) => o.text.split(" | ").length))
    : 0;
  const stemLines = q.stem?.lines ?? [];
  const stemFigs = q.stem?.figures ?? [];
  const stemAt = new Map<number, { path: string }[]>();
  const stemTail: { path: string }[] = [];
  for (const f of stemFigs) {
    if (f.afterLine != null) {
      const arr = stemAt.get(f.afterLine) ?? [];
      arr.push(f);
      stemAt.set(f.afterLine, arr);
    } else {
      stemTail.push(f);
    }
  }
  for (let i = 0; i < stemLines.length; i++) {
    drawFigures(ctx, stemAt.get(i), assets, width);
    const line = stemLines[i];
    ensureSpace(ctx, 26, () => {});
    if (tableCols > 1 && line.includes(" | ") && !/[.?]$/.test(line.trim())) {
      const colW = (width - 60) / tableCols;
      const parts = line.split(" | ");
      for (let c = 0; c < parts.length; c++) {
        writeParagraph(ctx, parts[c].trim(), { size: 10.5, font: ctx.serif, lineHeight: 15.5 },
                       M.left + 40 + c * colW, colW - 10);
      }
    } else {
      writeParagraph(ctx, line, { size: 10.5, font: ctx.serif, lineHeight: 15.5 }, M.left, width);
    }
  }
  drawFigures(ctx, stemTail, assets, width);

  // parts
  const drawPartLines = (lines: string[], indent: number,
                         figs: Figure[] | undefined = undefined) => {
    // only line-anchored figures with afterLine >= 1 are drawn here;
    // afterLine 0 belongs above the part label, unanchored ones are handled
    // by the pre-label / post-lines filters outside
    const at = new Map<number, Figure[]>();
    for (const f of figs ?? []) {
      if (f.afterLine != null && f.afterLine > 0) {
        const arr = at.get(f.afterLine) ?? [];
        arr.push(f);
        at.set(f.afterLine, arr);
      }
    }
    const cellW = width - indent - 8;
    for (let i = 0; i < lines.length; i++) {
      drawFigures(ctx, at.get(i), assets, width);
      ensureSpace(ctx, 26, () => {});
      const line = lines[i];
      if (line.includes(" | ") && !/[.?]$/.test(line.trim())) {
        // data-table row: find the full consecutive run for column layout
        let j = i;
        while (j < lines.length && lines[j].includes(" | ")
               && !/[.?]$/.test(lines[j].trim())) j++;
        const run = lines.slice(i, j);
        const cols = Math.max(...run.map((l) => l.split(" | ").length));
        const colW = (cellW - 40) / cols;
        for (const rl of run) {
          ensureSpace(ctx, 26, () => {});
          const cells = rl.split(" | ");
          for (let c = 0; c < cells.length; c++) {
            writeParagraph(ctx, cells[c].trim(),
                           { size: 10.5, font: ctx.serif, lineHeight: 15.5 },
                           M.left + indent + 40 + c * colW, colW - 8);
          }
        }
        i = j - 1;
        continue;
      }
      writeParagraph(ctx, line, { size: 10.5, font: ctx.serif, lineHeight: 15.5 }, M.left + indent, width - indent);
    }
  };

  for (const p of q.parts) {
    const indent = p.label ? 22 : 0;
    // figures above the part label: unanchored 'before' diagrams and
    // afterLine-0 anchors (the original prints them before the label)
    drawFigures(ctx, (p.figures ?? []).filter((f) => f.position === "before"
                   && (f.afterLine == null || f.afterLine === 0)), assets, width);
    if (p.label) {
      ensureSpace(ctx, 26, () => {});
      const label = `(${p.label})${p.qwc ? "*" : ""}`;
      ctx.page.drawText(label, { x: M.left + 2, y: ctx.y - 10.5, size: 10.5, font: ctx.serifBold, color: INK });
      // part marks in right margin
      if (p.marks != null) {
        const mt = `(${p.marks})`;
        ctx.page.drawText(mt, { x: M.left + width - ctx.serif.widthOfTextAtSize(mt, 10) , y: ctx.y - 10.5, size: 10, font: ctx.serif, color: FAINT });
      }
      ctx.y -= 16;
    }
    drawPartLines(p.lines, indent, p.figures);
    drawFigures(ctx, (p.figures ?? []).filter((f) => f.position !== "before" && f.afterLine == null), assets, width);
    for (const sp of p.subparts) {
      ensureSpace(ctx, 26, () => {});
      ctx.page.drawText(`(${sp.label})`, { x: M.left + indent + 2, y: ctx.y - 10.5, size: 10.5, font: ctx.serif, color: INK });
      if (sp.marks != null) {
        const mt = `(${sp.marks})`;
        ctx.page.drawText(mt, { x: M.left + width - ctx.serif.widthOfTextAtSize(mt, 10), y: ctx.y - 10.5, size: 10, font: ctx.serif, color: FAINT });
      }
      ctx.y -= 16;
      drawFigures(ctx, (sp.figures ?? []).filter((f) => f.afterLine == null || f.afterLine === 0), assets, width);
      drawPartLines(sp.lines, indent + 22, sp.figures);
    }
    // answer space for written questions scaled to marks
    if (!skipAnswerSpace && q.type === "written") {
      const m = (p.marks ?? 0) + p.subparts.reduce((a, s) => a + (s.marks ?? 0), 0);
      const lines = p.subparts.length > 0 ? 0 : Math.max(2, Math.min(14, m * 2));
      if (lines > 0) drawDottedRules(ctx, M.left + indent + 8, width - indent - 30, lines);
    }
  }

  // MCQ options
  if (q.type === "mcq") {
    if (q.options.length === 4) {
      const isTable = q.options.some((o) => o.text.includes(" | "));
      if (isTable) {
        const cells = Math.max(...q.options.map((o) => o.text.split(" | ").length));
        const colW = (width - 60) / cells;
        for (const o of q.options) {
          ensureSpace(ctx, 24, () => {});
          ctx.page.drawText(`${o.letter}`, { x: M.left + 18, y: ctx.y - 10.5, size: 10.5, font: ctx.serifBold, color: FAINT });
          const parts = o.text.split(" | ");
          for (let c = 0; c < parts.length; c++) {
            writeParagraph(ctx, parts[c].trim(), { size: 10.5, font: ctx.serif, lineHeight: 15 }, M.left + 40 + c * colW, colW - 10);
          }
          ctx.y -= 8;
        }
      } else {
        for (const o of q.options) {
          ensureSpace(ctx, 24, () => {});
          ctx.page.drawText(`${o.letter}`, { x: M.left + 18, y: ctx.y - 10.5, size: 10.5, font: ctx.serifBold, color: FAINT });
          writeParagraph(ctx, o.text, { size: 10.5, font: ctx.serif, lineHeight: 15 }, M.left + 40, width - 60);
        }
      }
      ctx.y -= 4;
    } else if (q.optionsFigure) {
      const img = assets.get(q.optionsFigure.path);
      if (img) drawImage(ctx, img, width, 0.92);
    }
    ctx.y -= 6;
  }

  ctx.y -= 14;
}

function drawFooter(ctx: Ctx, pageNum: number, label: string) {
  ctx.page.drawText(label, { x: M.left, y: 34, size: 8, font: ctx.helv, color: FAINT });
  const pn = `${pageNum}`;
  const pw = ctx.helv.widthOfTextAtSize(pn, 8);
  ctx.page.drawText(pn, { x: A4[0] - M.right - pw, y: 34, size: 8, font: ctx.helv, color: FAINT });
}

function drawCover(ctx: Ctx, title: string, subtitle: string, totalMarks: number, minutes: number, topics: string[], count: number) {
  const width = A4[0] - M.left - M.right;
  // brand row
  ctx.page.drawText("QUANTA", { x: M.left, y: A4[1] - 96, size: 22, font: ctx.helvBold, color: INK, characterSpacing: 6 });
  ctx.page.drawRectangle({ x: M.left, y: A4[1] - 104, width: 64, height: 3, color: ACCENT });
  ctx.page.drawText("Topical Practice Paper", { x: M.left, y: A4[1] - 126, size: 10, font: ctx.helv, color: FAINT });

  // title block
  ctx.page.drawText(title, { x: M.left, y: A4[1] - 172, size: 17, font: ctx.helvBold, color: INK });
  ctx.page.drawText(subtitle, { x: M.left, y: A4[1] - 192, size: 11, font: ctx.helv, color: FAINT });

  // meta grid
  const rowY = A4[1] - 236;
  const rows: Array<[string, string]> = [
    ["Name", ""],
    ["Date", ""],
    ["Questions", String(count)],
    ["Total marks", String(totalMarks)],
    ["Suggested time", `${minutes} minutes`],
  ];
  let y = rowY;
  for (const [k, v] of rows) {
    ctx.page.drawText(k.toUpperCase(), { x: M.left, y: y - 2, size: 8.5, font: ctx.helvBold, color: FAINT, characterSpacing: 1.5 });
    ctx.page.drawLine({ start: { x: M.left + 130, y: y - 2 }, end: { x: M.left + width - 40, y: y - 2 }, thickness: 0.8, color: RULE });
    if (v) {
      ctx.page.drawText(v, { x: M.left + 138, y: y + 4, size: 10.5, font: ctx.serif, color: INK });
    }
    y -= 34;
  }

  // instruction box
  const boxTop = y - 16;
  const boxH = 108;
  ctx.page.drawRectangle({
    x: M.left, y: boxTop - boxH, width: width, height: boxH,
    borderColor: RULE, borderWidth: 1, color: rgb(0.985, 0.985, 0.99),
  });
  ctx.page.drawText("INSTRUCTIONS", { x: M.left + 16, y: boxTop - 26, size: 8.5, font: ctx.helvBold, color: ACCENT, characterSpacing: 1.5 });
  const instr = [
    "Answer all questions in the spaces provided.",
    "Show all your working out for calculations and include units.",
    "The marks for each question are shown on the right — use them as a time guide.",
    "Source questions are taken from Pearson Edexcel IAL past papers (WPH11).",
  ];
  let iy = boxTop - 48;
  for (const line of instr) {
    ctx.page.drawText("•", { x: M.left + 18, y: iy, size: 10, font: ctx.serif, color: INK });
    ctx.page.drawText(line, { x: M.left + 32, y: iy, size: 10, font: ctx.serif, color: INK });
    iy -= 19;
  }

  // topic coverage
  ctx.page.drawText("COVERAGE", { x: M.left, y: boxTop - boxH - 34, size: 8.5, font: ctx.helvBold, color: FAINT, characterSpacing: 1.5 });
  let ty = boxTop - boxH - 52;
  for (const t of topics) {
    ctx.page.drawText(`—  ${t}`, { x: M.left, y: ty, size: 10, font: ctx.serif, color: INK });
    ty -= 17;
  }

  ctx.page.drawText("Generated with Quanta — topical past-paper engine", {
    x: M.left, y: 46, size: 8, font: ctx.helv, color: FAINT,
  });
}

export interface ExportRequest {
  mode: "qp" | "ms";
  ids: string[];
}

export async function buildPaper(questions: Question[], mode: "qp" | "ms"): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(mode === "qp" ? "Quanta Topical Paper — WPH11" : "Quanta Mark Scheme — WPH11");
  doc.setProducer("Quanta");
  // DejaVu fonts: full Unicode coverage for physics notation (−, Δ, μ, °, ×, ⁄ …)
  const F = "/usr/share/fonts/truetype/dejavu/";
  const fs = await import("fs/promises");
  const readFont = async (name: string) => new Uint8Array(await fs.readFile(`${F}${name}`));
  const serif = await doc.embedFont(await readFont("DejaVuSerif.ttf"), { subset: true });
  const serifBold = await doc.embedFont(await readFont("DejaVuSerif-Bold.ttf"), { subset: true });
  const serifItalic = await doc.embedFont(await readFont("DejaVuSerif.ttf"), { subset: true });
  const helv = await doc.embedFont(await readFont("DejaVuSans.ttf"), { subset: true });
  const helvBold = await doc.embedFont(await readFont("DejaVuSans-Bold.ttf"), { subset: true });
  const mono = await doc.embedFont(await readFont("DejaVuSansMono.ttf"), { subset: true });

  // load unique figures
  const assets = new Map<string, PDFImage>();
  const paths = new Set<string>();
  for (const q of questions) {
    for (const p of figurePaths(q)) paths.add(p);
  }
  for (const p of paths) {
    try {
      const file = `/home/z/my-project/public${p}`;
      const bytes = await fs.readFile(file);
      const img = await doc.embedPng(bytes);
      assets.set(p, img);
    } catch {
      // missing figure — skip silently; QA already validated presence
    }
  }

  const ctx: Ctx = { doc, page: doc.addPage(A4), y: 0, serif, serifBold, serifItalic, helv, helvBold, mono };
  const totalMarks = questions.reduce((a, q) => a + q.totalMarks, 0);
  const minutes = Math.round(totalMarks * (90 / 80));
  const topics = [...new Set(questions.map((q) => q.topic))];

  drawCover(ctx, "Physics — Unit 1: Mechanics and Materials", "Pearson Edexcel IAL  ·  WPH11  ·  topical past-paper questions", totalMarks, minutes, topics, questions.length);

  let pageNum = 1;
  // questions start on page 2
  ctx.page = doc.addPage(A4);
  ctx.y = A4[1] - M.top;

  if (mode === "qp") {
    questions.forEach((q, i) => {
      drawQuestion(ctx, q, i + 1, assets);
    });
  } else {
    // mark scheme layout
    for (const q of questions) {
      ensureSpace(ctx, 80, () => {});
      ctx.page.drawText(`Question ${q.number}`, { x: M.left, y: ctx.y - 13, size: 11.5, font: ctx.helvBold, color: INK });
      const tag = `${q.session}  ·  Q${q.number}  ·  ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""}`;
      const tw = ctx.helv.widthOfTextAtSize(tag, 8.5);
      ctx.page.drawText(tag, { x: M.left + (A4[0] - M.left - M.right) - tw, y: ctx.y - 11, size: 8.5, font: ctx.helv, color: FAINT });
      ctx.y -= 22;
      ctx.page.drawLine({ start: { x: M.left, y: ctx.y }, end: { x: A4[0] - M.right, y: ctx.y }, thickness: 0.8, color: rgb(0.85, 0.86, 0.9) });
      ctx.y -= 12;
      if (q.type === "mcq" && q.ms?.correctOption) {
        writeParagraph(ctx, `Correct answer: ${q.ms.correctOption}`, { size: 10.5, font: ctx.helvBold, lineHeight: 15 }, M.left, A4[0] - M.left - M.right);
        ctx.y -= 4;
      }
      for (const row of q.ms?.rows ?? []) {
        ensureSpace(ctx, 40, () => {});
        const prefix = row.label && row.label !== String(q.number) ? row.label : "";
        const rowMarks = row.marks != null ? `${row.marks}` : "";
        if (prefix) {
          writeParagraph(ctx, prefix, { size: 9, font: ctx.helvBold, lineHeight: 13, color: ACCENT }, M.left, 70);
          if (rowMarks) {
            const rm = `${rowMarks} mark${Number(rowMarks) > 1 ? "s" : ""}`;
            const rmW = ctx.helv.widthOfTextAtSize(rm, 8);
            ctx.page.drawText(rm, { x: A4[0] - M.right - rmW, y: ctx.y + 2, size: 8, font: ctx.helv, color: FAINT });
          }
        } else if (rowMarks) {
          const rm = `${rowMarks} mark${Number(rowMarks) > 1 ? "s" : ""}`;
          const rmW = ctx.helv.widthOfTextAtSize(rm, 8);
          ctx.page.drawText(rm, { x: A4[0] - M.right - rmW, y: ctx.y - 9, size: 8, font: ctx.helv, color: FAINT });
          ctx.y -= 14;
        }
        const bodyX = M.left + (prefix ? 70 : 0);
        const rightRail = rowMarks ? 56 : 32; // room for row marks + (n) token
        const avail = A4[0] - M.left - M.right - 70 - rightRail;
        for (const mp of row.markingPoints) {
          const marks = mp.marks != null ? `(${mp.marks})` : "";
          // estimate wrapped height so long examples never run past the margin
          const estLines = Math.max(1, Math.ceil((mp.text.length * 5.4) / avail));
          ensureSpace(ctx, 14 + estLines * 14 + 8, () => {});
          const before = ctx.y;
          let drewImage = false;
          if (mp.image) {
            const img = assets.get(mp.image);
            if (img) {
              const maxW = A4[0] - M.left - M.right - (prefix ? 70 : 0) - rightRail;
              const scale = Math.min(maxW / img.width, 1);
              const w = img.width * scale;
              const h = img.height * scale;
              ensureSpace(ctx, h + 20, () => {});
              ctx.page.drawImage(img, { x: bodyX, y: ctx.y - h - 4, width: w, height: h });
              ctx.y -= h + 10;
              drewImage = true;
            }
          }
          if (!drewImage) {
            writeParagraph(ctx, mp.text, {
              size: 9.5, font: mp.example ? ctx.serifItalic : ctx.serif,
              lineHeight: 13.5, color: mp.example ? FAINT : INK,
            }, bodyX, A4[0] - M.left - M.right - (prefix ? 70 : 0) - rightRail);
            for (const g of mp.guidance ?? []) {
              writeParagraph(ctx, g, { size: 8.5, font: ctx.serifItalic, lineHeight: 12, color: FAINT }, bodyX + 14, A4[0] - M.left - M.right - (prefix ? 70 : 0) - rightRail - 14);
            }
          }
          if (marks) {
            ctx.page.drawText(marks, { x: A4[0] - M.right - ctx.helv.widthOfTextAtSize(marks, 9), y: Math.max(ctx.y, before - 12) - 2, size: 9, font: ctx.helv, color: FAINT });
          }
          ctx.y -= 3;
        }
        ctx.y -= 6;
      }
      ctx.y -= 16;
    }
  }

  // footers on all pages (skip cover)
  const pages = doc.getPages();
  for (let i = 1; i < pages.length; i++) {
    drawFooter({ ...ctx, page: pages[i] } as Ctx, i + 1, mode === "qp" ? "Quanta  ·  WPH11 Topical Practice Paper" : "Quanta  ·  WPH11 Mark Scheme");
  }

  return await doc.save();
}
