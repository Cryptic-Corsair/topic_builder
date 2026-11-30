"use client";

/**
 * PaperPreview — a paginated A4 replica of the exported PDF, rendered in the DOM.
 *
 * Layout constants mirror src/lib/pdf.ts (v4 Pearson-replica template): framed
 * content area, "DO NOT WRITE IN THIS AREA" edge strips, binding bars, crop
 * marks, barcode footers, Times-body typography, dotted answer spaces with
 * trailing "F =" rows, "(Total for Question N = M marks)" closures and a
 * Pearson-style cover.  Figures render at their natural size (source PDF rect)
 * so they sit on the text grid exactly as in the exported paper.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Question, Part, SubPart, Option } from "@/lib/types";

/* ------------------------------------------------------------- constants (top-based pt, mirroring pdf.ts) */

const G = {
  frame: { x0: 35, y0: 36.4, x1: 560.3, y1: 794.1, r: 0 },
  numX: 42.5,
  right: 510.2,
  ruleX1: 552.8,
  dotX0: 42.5,
  dotX1: 552.8,
  topFirst: 70.5,
  limit: 780,
  body: 12,
  lh: 14,
  optPitch: 24,
  optLetterX: 86.5,
  optTextX: 97.5,
  optBoxX: 60.6,
  row: 28,
  ansPadTop: 16,
  pageW: 595.28,
  pageH: 841.89,
};
const SHEET_RATIO = G.pageH / G.pageW;

/* ---------------------------------------------------------- text helpers */

type Seg = { text: string; sup: boolean; sub: boolean };

function parseSegments(text: string): Seg[] {
  const segs: Seg[] = [];
  const re = /(\^\{([^}]*)\})|(_\{([^}]*)\})/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) segs.push({ text: text.slice(last, m.index), sup: false, sub: false });
    if (m[2] !== undefined) segs.push({ text: m[2], sup: true, sub: false });
    else if (m[4] !== undefined) segs.push({ text: m[4], sup: false, sub: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) segs.push({ text: text.slice(last), sup: false, sub: false });
  return segs.filter((s) => s.text.length > 0);
}

type Word = { runs: Seg[]; bold?: boolean };

function tokenize(text: string, bold = false): Word[] {
  const words: Word[] = [];
  let cur: Seg[] = [];
  for (const s of parseSegments(text)) {
    const parts = s.text.split(/(\s+)/);
    for (const p of parts) {
      if (!p) continue;
      if (/^\s+$/.test(p)) {
        if (cur.length) words.push({ runs: cur, bold });
        words.push({ runs: [{ text: " ", sup: false, sub: false }], bold });
        cur = [];
      } else {
        cur.push({ text: p, sup: s.sup, sub: s.sub });
      }
    }
  }
  if (cur.length) words.push({ runs: cur, bold });
  return words;
}

let canvas2d: CanvasRenderingContext2D | null = null;
const wCache = new Map<string, number>();

function textWidth(word: Word, size: number): number {
  let w = 0;
  for (const r of word.runs) {
    const fs = r.sup || r.sub ? size * 0.58 : size;
    const key = `${fs}|${word.bold ? 1 : 0}|${r.text}`;
    let v = wCache.get(key);
    if (v === undefined) {
      if (!canvas2d) canvas2d = document.createElement("canvas").getContext("2d");
      v = canvas2d ? canvas2d.measureText(r.text.replace(/^\s+/, "\u00a0")).width : r.text.length * fs * 0.5;
      if (/^\s*$/.test(r.text)) v = fs * 0.25;
      wCache.set(key, v);
    }
    w += v;
  }
  return w;
}

function wrapWords(words: Word[], size: number, width: number): number {
  let lines = 1;
  let lw = 0;
  for (const word of words) {
    const ww = textWidth(word, size);
    if (lw + ww > width && lw > 0) { lines++; lw = ww; }
    else lw += ww;
  }
  return lines;
}

/* ---------------------------------------------------------------- blocks */

type PBlock =
  | { k: "secHead"; title: string; sub: string; h: number; soft: boolean; keep?: string }
  | { k: "instr"; text: string; h: number; soft: boolean; keep?: string }
  | { k: "qstem"; num: string; numBold: boolean; text: string; x: number; wrapX: number; w: number; h: number; soft: boolean; keep?: string }
  | { k: "partFirst"; label: string; labelX: number; text: string; x: number; w: number; h: number; soft: boolean; keep?: string }
  | { k: "para"; text: string; x: number; w: number; h: number; soft: boolean; keep?: string }
  | { k: "figure"; src: string; x: number; dw: number; dh: number; h: number; soft: boolean; keep?: string }
  | { k: "opts"; options: Option[]; x: number; h: number; soft: boolean; keep?: string }
  | { k: "optsFig"; src: string; dw: number; dh: number; h: number; soft: boolean; keep?: string }
  | { k: "marks"; n: number; h: number; soft: boolean; keep?: string }
  | { k: "answer"; labels: string[]; extra: number; x: number; h: number; soft: boolean; keep?: string }
  | { k: "qtotal"; text: string; rule: boolean; h: number; soft: boolean; keep?: string }
  | { k: "secTotal"; text: string; h: number; soft: boolean; keep?: string }
  | { k: "brk"; h: number; soft: boolean; keep?: string };

interface ImgInfo { w: number; h: number }

function collectPaths(q: Question): string[] {
  const paths: string[] = [];
  for (const f of q.stem?.figures ?? []) paths.push(f.path);
  for (const p of q.parts ?? []) {
    for (const f of p.figures ?? []) paths.push(f.path);
    for (const sp of p.subparts ?? []) for (const f of sp.figures ?? []) paths.push(f.path);
  }
  if (q.optionsFigure) paths.push(q.optionsFigure.path);
  return paths;
}

const isLabelLine = (s: string): string | null => {
  const m = s.trim().match(/^([A-Za-z ()α-ω]{0,26}?[a-zA-Z)])\s*=\s*$/);
  return m ? `${m[1].trim()} =` : null;
};

/** natural size: original PDF rect when known, else px / 2.6 */
function natural(info: ImgInfo, rect?: number[] | null): { w: number; h: number } {
  if (rect && rect.length === 4 && rect[2] > rect[0] && rect[3] > rect[1]) {
    return { w: rect[2] - rect[0], h: rect[3] - rect[1] };
  }
  return { w: info.w / 2.6, h: info.h / 2.6 };
}

/* ------------------------------------------------------------- planner */

interface CtxIn { imgs: Map<string, ImgInfo>; s: number; pageW: number }

function figBlockPrev(path: string, rect: number[] | null | undefined, ctxIn: CtxIn, x: number, maxW: number, maxH: number, keep?: string): PBlock | null {
  const info = ctxIn.imgs.get(path);
  if (!info) return null;
  const n = natural(info, rect);
  const sc = Math.min(maxW / n.w, maxH / n.h, 1);
  const dw = n.w * sc, dh = n.h * sc;
  const cx = x + Math.max(0, (maxW - dw) / 2);   // centred in the column, as in the PDF
  return { k: "figure", src: path, x: cx, dw, dh, h: (13 + dh + 17) * ctxIn.s, soft: true, keep };
}

function planPartPrev(
  part: Part | SubPart,
  level: number,
  ctxIn: CtxIn,
  keepId?: string,
  rects?: Map<string, number[] | null>,
): PBlock[] {
  const s = ctxIn.s;
  const blocks: PBlock[] = [];
  const labelX = level === 0 ? 60.9 : level === 1 ? 74.9 : 86;
  const textX = level === 0 ? 88 : level === 1 ? 102 : 113;
  const maxFigW = G.right - labelX - 8;
  const maxFigH = level === 0 ? 250 : 220;
  const label = "label" in part && part.label ? `(${part.label})` : null;

  for (const f of part.figures ?? []) {
    if (f.position === "before" && (f.afterLine == null || f.afterLine === 0)) {
      const b = figBlockPrev(f.path, rects?.get(f.path) ?? f.rect, ctxIn, G.dotX0, G.dotX1 - G.dotX0, maxFigH);
      if (b) blocks.push(b);
    }
  }
  const ownBegin = blocks.length;
  if (label) {
    const raw = part.lines ?? [];
    const tailLabels: string[] = [];
    let end = raw.length;
    while (end > 1) {
      const cand = isLabelLine(raw[end - 1]);
      if (!cand) break;
      tailLabels.unshift(cand);
      end--;
    }
    const body = raw.slice(0, end);
    blocks.push({
      k: "partFirst", label, labelX, text: body[0] ?? "", x: textX, w: G.right - textX,
      h: Math.max(1, wrapWords(tokenize(body[0] ?? ""), G.body * s, G.right - textX)) * G.lh * s, soft: false,
    });
    for (let i = 1; i < body.length; i++) {
      const f = (part.figures ?? []).find((ff) => ff.afterLine === i);
      if (f) { const b = figBlockPrev(f.path, rects?.get(f.path) ?? f.rect, ctxIn, G.dotX0, G.dotX1 - G.dotX0, maxFigH); if (b) blocks.push(b); }
      blocks.push({ k: "para", text: body[i], x: textX, w: G.right - textX, h: Math.max(1, wrapWords(tokenize(body[i]), G.body * s, G.right - textX)) * G.lh * s, soft: true });
    }
    for (const f of part.figures ?? []) {
      if (f.position !== "before" && f.afterLine == null) {
        const b = figBlockPrev(f.path, rects?.get(f.path) ?? f.rect, ctxIn, G.dotX0, G.dotX1 - G.dotX0, maxFigH);
        if (b) blocks.push(b);
      }
    }
    const marks = part.marks ?? 0;
    const hasSubs = "subparts" in part ? (part as Part).subparts.length > 0 : false;
    if (marks > 0 && !hasSubs) {
      blocks.push({ k: "marks", n: marks, h: 14 * s, soft: false });
      const rows = Math.min(16, Math.max(3, marks * 2)) + tailLabels.length;
      blocks.push({ k: "answer", labels: tailLabels, extra: rows - tailLabels.length, x: labelX, h: (G.ansPadTop + rows * G.row + 5) * s, soft: true });
    } else if (tailLabels.length) {
      blocks.push({ k: "answer", labels: tailLabels, extra: 0, x: labelX, h: (G.ansPadTop + tailLabels.length * G.row + 3) * s, soft: true });
    }
  } else {
    const raw = part.lines ?? [];
    for (let i = 0; i < raw.length; i++) {
      const f = (part.figures ?? []).find((ff) => ff.afterLine === i);
      if (f) { const b = figBlockPrev(f.path, rects?.get(f.path) ?? f.rect, ctxIn, G.dotX0, G.dotX1 - G.dotX0, maxFigH); if (b) blocks.push(b); }
      blocks.push({ k: "para", text: raw[i], x: labelX, w: G.right - labelX, h: Math.max(1, wrapWords(tokenize(raw[i]), G.body * s, G.right - labelX)) * G.lh * s, soft: true });
    }
    for (const f of part.figures ?? []) {
      if (f.position !== "before" && f.afterLine == null) {
        const b = figBlockPrev(f.path, rects?.get(f.path) ?? f.rect, ctxIn, G.dotX0, G.dotX1 - G.dotX0, maxFigH);
        if (b) blocks.push(b);
      }
    }
    const marks = part.marks ?? 0;
    if (marks > 0 && !("subparts" in part && (part as Part).subparts.length)) {
      const tailLabels: string[] = [];
      let e2 = raw.length;
      while (e2 > 1) {
        const cand = isLabelLine(raw[e2 - 1]);
        if (!cand) break;
        tailLabels.unshift(cand);
        e2--;
      }
      const rows = Math.min(16, Math.max(3, marks * 2)) + tailLabels.length;
      blocks.push({ k: "answer", labels: tailLabels, extra: rows - tailLabels.length, x: labelX, h: (G.ansPadTop + rows * G.row + 5) * s, soft: true });
    }
  }

  const ownEnd = blocks.length;
  if ("subparts" in part) {
    (part as Part).subparts.forEach((sp, si) => {
      blocks.push(...planPartPrev(sp, level + 1, ctxIn, keepId ? `${keepId}-${si}` : undefined, rects));
    });
  }
  if (keepId) {
    const usable = (G.limit - G.topFirst) * s;
    let ownH = 0;
    for (let i = ownBegin; i < ownEnd; i++) ownH += blocks[i].h;
    if (ownH <= usable * 0.85) {
      for (let i = ownBegin; i < ownEnd; i++) {
        blocks[i] = { ...blocks[i], keep: keepId, soft: blocks[i].k === "answer" ? false : blocks[i].soft };
      }
    }
  }
  return blocks;
}

function planQuestionPrev(q: Question, num: number, ctxIn: CtxIn, rects: Map<string, number[] | null>): PBlock[] {
  const s = ctxIn.s;
  const blocks: PBlock[] = [];
  const qwc = (q as any).qwc || q.parts.some((p) => (p as Part).qwc);
  const numStr = qwc ? `*${num}` : String(num);
  const numW = tokenize(numStr).reduce((a, w) => a + textWidth(w, G.body * s), 0);
  const textX = G.numX + numW + 5;
  const stemWrap = 60.9;
  const stemKeep = `q${num}`;
  const stemLines = q.stem?.lines ?? [];

  for (const f of q.stem.figures ?? []) {
    if (f.afterLine === 0 || (f.afterLine == null && stemLines.length <= 1)) {
      const b = figBlockPrev(f.path, rects.get(f.path) ?? f.rect, ctxIn, G.dotX0, G.dotX1 - G.dotX0, 250, stemKeep);
      if (b) blocks.push(b);
    }
  }
  blocks.push({
    k: "qstem", num: numStr, numBold: q.type === "written", text: stemLines[0] ?? "",
    x: textX, wrapX: stemWrap, w: G.right - textX,
    h: Math.max(1, wrapWords(tokenize(stemLines[0] ?? ""), G.body * s, G.right - textX)) * G.lh * s,
    soft: false, keep: stemKeep,
  });
  for (let i = 1; i < stemLines.length; i++) {
    const f = q.stem.figures?.find((ff) => ff.afterLine === i);
    if (f) { const b = figBlockPrev(f.path, rects.get(f.path) ?? f.rect, ctxIn, G.dotX0, G.dotX1 - G.dotX0, 250); if (b) blocks.push(b); }
    blocks.push({ k: "para", text: stemLines[i], x: stemWrap, w: G.right - stemWrap, h: Math.max(1, wrapWords(tokenize(stemLines[i]), G.body * s, G.right - stemWrap)) * G.lh * s, soft: true });
  }
  for (const f of q.stem.figures ?? []) {
    if (f.afterLine == null && stemLines.length > 1) {
      const b = figBlockPrev(f.path, rects.get(f.path) ?? f.rect, ctxIn, G.dotX0, G.dotX1 - G.dotX0, 250);
      if (b) blocks.push(b);
    }
  }

  if (q.type === "mcq") {
    if (q.options.length === 4) {
      let h = 33;
      q.options.forEach((o) => {
        const lines = Math.max(1, wrapWords(tokenize(o.text), G.body * s, G.right - G.optTextX));
        h += lines * G.optPitch;
      });
      h += 26;
      blocks.push({ k: "opts", options: q.options, x: G.optBoxX, h: h * s, soft: false, keep: stemKeep });
    } else if (q.optionsFigure) {
      const info = ctxIn.imgs.get(q.optionsFigure.path);
      if (info) {
        const n = natural(info, rects.get(q.optionsFigure.path) ?? q.optionsFigure.rect);
        const sc = Math.min((G.right - 57.5) / n.w, 300 / n.h, 1);
        blocks.push({ k: "optsFig", src: q.optionsFigure.path, dw: n.w * sc, dh: n.h * sc, h: (12 + n.h * sc + 12) * s, soft: false, keep: stemKeep });
      }
    }
    blocks.push({ k: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`, rule: true, h: 34 * s, soft: false, keep: stemKeep });
    const total = blocks.reduce((a, b) => a + b.h, 0);
    const usable = (G.limit - G.topFirst) * s;
    if (total <= usable - 4 * s) return blocks.map((b) => ({ ...b, keep: stemKeep, soft: false }));
    return blocks;
  }

  for (const p of q.parts) blocks.push(...planPartPrev(p, 0, ctxIn, `p${num}-${q.parts.indexOf(p)}`, rects));
  blocks.push({ k: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`, rule: false, h: 30 * s, soft: false });
  return blocks;
}

/* ----------------------------------------------------------- pagination */

function paginatePrev(blocks: PBlock[], usableH: number): PBlock[][] {
  const pages: PBlock[][] = [];
  let cur: PBlock[] = [];
  let y = usableH;
  const gh = new Map<string, number>();
  for (const b of blocks) if (b.keep) gh.set(b.keep, (gh.get(b.keep) ?? 0) + b.h);
  const newPage = () => { pages.push(cur); cur = []; y = usableH; };

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.k === "brk") { newPage(); continue; }
    if (b.keep) {
      const g = gh.get(b.keep) ?? b.h;
      if (g <= usableH) {
        const group: PBlock[] = [];
        let j = i;
        while (j < blocks.length && blocks[j].keep === b.keep) { group.push(blocks[j]); j++; }
        if (y - g < 0) newPage();
        cur.push(...group);
        y -= g;
        i = j - 1;
        continue;
      }
    }
    if (b.k === "answer" && y - b.h < 0) {
      const totalRows = b.labels.length + b.extra;
      const rowH = (b.h * G.row) / (G.ansPadTop + totalRows * G.row + 5);   // px per row, scale-free
      const pad = b.h - totalRows * rowH;
      const fitRows = Math.floor((y - pad) / rowH);
      if (fitRows >= 3 && fitRows < totalRows) {
        const firstExtra = fitRows - b.labels.length;
        if (firstExtra >= 1) {
          cur.push({ ...b, extra: firstExtra, h: pad + fitRows * rowH, soft: false } as PBlock);
          y -= pad + fitRows * rowH;
          newPage();
          cur.push({ ...b, labels: [], extra: totalRows - fitRows, h: pad + (totalRows - fitRows) * rowH, soft: false } as PBlock);
          y -= pad + (totalRows - fitRows) * rowH;
          continue;
        }
      }
      newPage();
    } else if (!b.soft && i + 1 < blocks.length) {
      const next = blocks[i + 1];
      if (y - b.h - Math.min(next.h, usableH * 0.55) < 0) newPage();
    } else if (y - b.h < 0) {
      newPage();
    }
    cur.push(b);
    y -= b.h;
  }
  if (cur.length) pages.push(cur);
  return pages;
}

/* ------------------------------------------------------------- component */

function RichTextIn({ text, size }: { text: string; size: number }) {
  const parts: React.ReactNode[] = [];
  const segs = parseSegments(text);
  parts.push(...segs.map((sg, i) =>
    sg.sup ? <sup key={i} style={{ fontSize: 0.58 * size, verticalAlign: "super" }}>{sg.text}</sup>
      : sg.sub ? <sub key={i} style={{ fontSize: 0.58 * size, verticalAlign: "sub" }}>{sg.text}</sub>
        : <span key={i}>{sg.text}</span>,
  ));
  return <>{parts}</>;
}

function CrossBox({ s, crossed }: { s: number; crossed: boolean }) {
  return (
    <span
      className="inline-block align-baseline"
      style={{
        width: 8.8 * s, height: 8.8 * s, background: "#DCDDDE", border: `${Math.max(0.6, 0.8 * s)}px solid #1a1a1a`,
        verticalAlign: "-1px", position: "relative",
        backgroundImage: crossed
          ? "linear-gradient(45deg, transparent 44%, #1a1a1a 44% 56%, transparent 56%), linear-gradient(-45deg, transparent 44%, #1a1a1a 44% 56%, transparent 56%)"
          : undefined,
      }}
    />
  );
}

function BoldBits({ text, size }: { text: string; size: number }) {
  const parts = text.split("**");
  return (
    <>
      {parts.map((p, i) =>
        p ? (
          <span key={i} style={{ fontWeight: i % 2 === 1 ? 700 : 400 }}>
            <RichTextIn text={p} size={size} />
          </span>
        ) : null,
      )}
    </>
  );
}

function Barcode({ s, width, height, seed }: { s: number; width: number; height: number; seed: string }) {
  const bars = useMemo(() => {
    let h = 0;
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    const rnd = () => { h = (h * 1103515245 + 12345) >>> 0; return ((h >> 8) & 0x7f) / 0x7f; };
    const out: Array<{ x: number; w: number }> = [];
    let x = 0;
    while (x < width) {
      const bw = [1, 1, 1.6, 2.4, 1, 3][Math.min(5, Math.floor(rnd() * 6))];
      if (rnd() > 0.28) out.push({ x, w: Math.min(bw, width - x) });
      x += bw + (rnd() > 0.5 ? 1 : 1.8);
    }
    return out;
  }, [seed, width]);
  return (
    <div className="relative" style={{ width, height }}>
      {bars.map((b, i) => (
        <div key={i} className="absolute" style={{ left: b.x * s, width: b.w * s, top: 0, bottom: 0, background: "#1a1a1a" }} />
      ))}
    </div>
  );
}

export function PaperPreview({ questions }: { questions: Question[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pageW, setPageW] = useState(680);
  const [imgs, setImgs] = useState<Map<string, ImgInfo>>(new Map());
  const [fontTick, setFontTick] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      setPageW(Math.max(420, Math.min(720, w - 8)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let alive = true;
    document.fonts.ready.then(() => { if (alive) setFontTick((t) => t + 1); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    const paths = [...new Set(questions.flatMap(collectPaths))];
    const next = new Map(imgs);
    let pending = 0;
    for (const p of paths) {
      if (next.has(p)) continue;
      pending++;
      const im = new Image();
      im.onload = () => {
        if (!alive) return;
        next.set(p, { w: im.naturalWidth, h: im.naturalHeight });
        if (--pending === 0) setImgs(new Map(next));
      };
      im.onerror = () => { if (--pending === 0) setImgs(new Map(next)); };
      im.src = p;
    }
    if (pending === 0) setImgs(new Map(next));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questions.map((q) => q.questionId).join(",")]);

  const rects = useMemo(() => {
    const m = new Map<string, number[] | null>();
    for (const q of questions) {
      for (const f of q.stem?.figures ?? []) m.set(f.path, f.rect ?? null);
      for (const p of q.parts ?? []) {
        for (const f of p.figures ?? []) m.set(f.path, f.rect ?? null);
        for (const sp of p.subparts ?? []) for (const f of sp.figures ?? []) m.set(f.path, f.rect ?? null);
      }
      if (q.optionsFigure) m.set(q.optionsFigure.path, q.optionsFigure.rect ?? null);
    }
    return m;
  }, [questions.map((q) => q.questionId).join(",")]);

  const { pages } = useMemo(() => {
    if (!imgs.size) return { pages: [] as PBlock[][] };
    wCache.clear();
    const s = pageW / G.pageW;
    const ctxIn: CtxIn = { imgs, s, pageW };
    const mcqs = questions.filter((q) => q.type === "mcq");
    const written = questions.filter((q) => q.type !== "mcq");
    const blocks: PBlock[] = [];
    if (mcqs.length) {
      blocks.push({ k: "secHead", title: "SECTION A", sub: "Answer ALL questions.", h: 44 * s, soft: false });
      const instrText = `For questions 1\u2013${mcqs.length}, in Section A, select one answer from A to D and put a cross in the box \u2610. If you change your mind, put a line through the box \u2610 and then mark your new answer with a cross \u2610.`;
      const lines = wrapWords(tokenize(instrText), G.body * s, 460);
      blocks.push({ k: "instr", text: instrText, h: (6 + lines * 16 + 4) * s, soft: false });
      mcqs.forEach((q, i) => blocks.push(...planQuestionPrev(q, i + 1, ctxIn, rects)));
      blocks.push({ k: "secTotal", text: `TOTAL FOR SECTION A = ${mcqs.reduce((a, q) => a + q.totalMarks, 0)} MARKS`, h: 34 * s, soft: false });
      blocks.push({ k: "brk", h: 0, soft: false });
    }
    if (written.length) {
      blocks.push({ k: "secHead", title: "SECTION B", sub: "Answer ALL questions in the spaces provided.", h: 44 * s, soft: false });
      written.forEach((q, i) => blocks.push(...planQuestionPrev(q, mcqs.length + i + 1, ctxIn, rects)));
      blocks.push({ k: "secTotal", text: `TOTAL FOR SECTION B = ${written.reduce((a, q) => a + q.totalMarks, 0)} MARKS`, h: 34 * s, soft: false });
    }
    blocks.push({ k: "secTotal", text: `TOTAL FOR PAPER = ${questions.reduce((a, q) => a + q.totalMarks, 0)} MARKS`, h: 34 * s, soft: false });
    const usableH = (G.limit - G.topFirst) * s;
    const pgs = paginatePrev(blocks, usableH);
    return { pages: pgs };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questions.map((q) => q.questionId).join(","), imgs, pageW, fontTick, rects]);

  const s = pageW / G.pageW;
  const sheetH = pageW * SHEET_RATIO;
  const totalMarks = questions.reduce((a, q) => a + q.totalMarks, 0);
  const minutes = Math.max(10, Math.round((totalMarks * 90 / 80) / 5) * 5);
  const minutesLabel = `${Math.floor(minutes / 60) > 0 ? `${Math.floor(minutes / 60)} hour${Math.floor(minutes / 60) > 1 ? "s" : ""} ` : ""}${minutes % 60 > 0 ? `${minutes % 60} minutes` : ""}`.trim();

  /* -------- page furniture (frame, strip, bars, marks, footer) -------- */
  const furniture = (pageNum: number, totalPages: number, turnOver: boolean) => {
    const even = pageNum % 2 === 0;
    const stripX = even ? 574.2 : 12.9;   // strip sits opposite the binding bars
    const strip = (
      <div key="strip" className="absolute" style={{ left: stripX * s, top: 92 * s, width: 8.4 * s, height: 645 * s }}>
        {[0, 1, 2].map((k) => (
          <div
            key={k}
            style={{
              position: "absolute", left: "50%", bottom: (14 + k * 202) * s,
              transform: "translateX(-50%) rotate(180deg)",
              writingMode: "vertical-rl", fontSize: 7.5 * s, fontWeight: 700, letterSpacing: 1.1,
              color: "#939799", whiteSpace: "nowrap", fontFamily: "Arial, Helvetica, sans-serif",
            }}
          >
            DO NOT WRITE IN THIS AREA
          </div>
        ))}
      </div>
    );
    return (
      <>
        <div className="absolute" style={{
          left: G.frame.x0 * s, top: G.frame.y0 * s, width: (G.frame.x1 - G.frame.x0) * s, height: (G.frame.y1 - G.frame.y0) * s,
          border: `${Math.max(1, 1.4 * s)}px solid #A8A9AA`, pointerEvents: "none",
        }} />
        {strip}
        {[29.4, 809].map((yb) => (
          <div key={yb} className="absolute" style={{
            [even ? "left" : "right"]: 0, top: yb * s, width: 26.5 * s, height: 3.5 * s, background: "#231820",
          } as React.CSSProperties} />
        ))}
        {/* page number */}
        <div className="absolute" style={{
          [even ? "left" : "right"]: (even ? 52.1 : G.pageW - 545.4) * s, bottom: (G.pageH - 818.3) * s,
          fontSize: 10 * s, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif", color: "#231820",
        } as React.CSSProperties}>
          {pageNum}
        </div>
        {/* barcode */}
        <div className="absolute" style={{ left: (G.pageW / 2) * s - 108 * s, bottom: (G.pageH - 826) * s, width: 216 * s, height: 26.5 * s }}>
          <Barcode s={s} width={216} height={26.5} seed={`QU${pageNum}WPH`} />
          <div style={{ marginTop: 3 * s, textAlign: "center", fontSize: 7.5 * s, letterSpacing: 0.4, color: "#231820", fontFamily: "Arial, Helvetica, sans-serif" }}>
            {`QW${String(pageNum).padStart(2, "0")}WPH11`.split("").join(" ")}
          </div>
        </div>
        {turnOver && (
          <div className="absolute" style={{ right: (G.pageW - 561.5) * s, bottom: (G.pageH - 838) * s, fontSize: 12 * s, fontStyle: "italic", fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif", color: "#231820" }}>
            Turn over <span style={{ color: "#A8A9AA", fontStyle: "normal" }}>▶</span>
          </div>
        )}
        <div style={{ display: "none" }}>{totalPages}</div>
      </>
    );
  };

  /* ------------------------------ cover ------------------------------ */
  const cover = (
    <div className="q-sheet relative overflow-hidden rounded-[2px] shrink-0" style={{ width: pageW, height: sheetH, background: "#fff" }}>
      {/* binding bars right + crop marks left */}
      {[29.3, 809].map((yb) => (
        <div key={yb} className="absolute" style={{ right: 0, top: yb * s, width: 26.5 * s, height: 3.5 * s, background: "#1a1a1a" }} />
      ))}
      {/* outer details box */}
      <div className="absolute" style={{ left: 97.2 * s, top: 37.1 * s, width: (534.5 - 97.2) * s, height: (358.3 - 37.1) * s, border: `${2 * s}px solid #6D6E71`, borderRadius: 10 * s }}>
        <div style={{ position: "absolute", top: 6 * s, left: 0, right: 0, textAlign: "center", fontSize: 9 * s, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif", color: "#1a1a1a" }}>
          Please check the examination details below before entering your candidate information
        </div>
        {/* candidate name row */}
        <div style={{ position: "absolute", left: (111.9 - 97.2) * s, top: (56.8 - 37.1) * s, width: (520.4 - 111.9) * s, height: (87.2 - 56.8) * s, border: `${2 * s}px solid #6D6E71`, borderRadius: 6 * s }}>
          <div style={{ position: "absolute", left: (360.3 - 111.9) * s, top: 0, bottom: 0, borderLeft: `${2 * s}px solid #6D6E71` }} />
          <div style={{ position: "absolute", left: 5.5 * s, top: 5 * s, width: (354 - 117.5) * s, height: 21.5 * s, border: `${1.2 * s}px solid #6D6E71`, borderRadius: 5 * s, background: "#fff" }}>
            <span style={{ position: "absolute", left: 6 * s, top: 4 * s, fontSize: 9 * s, fontFamily: "Arial, Helvetica, sans-serif" }}>Candidate surname</span>
          </div>
          <div style={{ position: "absolute", left: (366.5 - 111.9) * s, top: 5 * s, width: (514.5 - 366.5) * s, height: 21.5 * s, border: `${1.2 * s}px solid #6D6E71`, borderRadius: 5 * s, background: "#fff" }}>
            <span style={{ position: "absolute", left: 6 * s, top: 4 * s, fontSize: 9 * s, fontFamily: "Arial, Helvetica, sans-serif" }}>Other names</span>
          </div>
        </div>
        {/* awarding-body wordmark */}
        <div style={{ position: "absolute", left: (116.4 - 97.2) * s, top: (85 - 37.1) * s }}>
          <div style={{ fontSize: 22 * s, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif", color: "#231820" }}>Quanta</div>
          <div style={{ fontSize: 14 * s, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif", color: "#231820", marginTop: 1 * s }}>Topical Paper Engine</div>
        </div>
        {/* centre + candidate numbers */}
        {[
          { label: "Centre Number", x: 287.7, divs: [312.2, 336.2, 360.2, 384.1] },
          { label: "Candidate Number", x: 418.4, divs: [443.7, 469.4, 495.1] },
        ].map((box) => (
          <div key={box.label}>
            <div style={{ position: "absolute", left: (box.x - 97.2) * s, top: (88 - 37.1) * s, fontSize: 9 * s, fontFamily: "Arial, Helvetica, sans-serif" }}>{box.label}</div>
            <div style={{ position: "absolute", left: (box.x - 97.2) * s, top: (104.9 - 37.1) * s, width: (520.4 - box.x) * s, height: (132.9 - 104.9) * s, border: `${2 * s}px solid #6D6E71`, borderRadius: 4 * s }}>
              {box.divs.map((dx) => (
                <div key={dx} style={{ position: "absolute", left: (dx - box.x) * s, top: 0, bottom: 0, borderLeft: `${2 * s}px solid #6D6E71` }} />
              ))}
            </div>
          </div>
        ))}
        {/* time + paper reference */}
        <div style={{ position: "absolute", left: (119.5 - 97.2) * s, top: (153 - 37.1) * s, fontSize: 12 * s, fontFamily: "Arial, Helvetica, sans-serif" }}>
          <b>Time</b>&nbsp;&nbsp;{minutesLabel}
        </div>
        <div style={{ position: "absolute", left: (305 - 97.2) * s, top: (141.9 - 37.1) * s, width: (520.4 - 305) * s, height: (178.7 - 141.9) * s, background: "#58595B" }}>
          <div style={{ position: "absolute", left: 8 * s, top: 4 * s, fontSize: 12 * s, fontWeight: 700, color: "#fff", fontFamily: "Arial, Helvetica, sans-serif", lineHeight: `${13.5 * s}px` }}>
            Paper<br />reference
          </div>
          <div style={{ position: "absolute", right: 8 * s, top: "50%", transform: "translateY(-50%)", fontSize: 29 * s, fontWeight: 700, color: "#fff", fontFamily: "Arial, Helvetica, sans-serif" }}>
            WPH11/01
          </div>
        </div>
        <div style={{ position: "absolute", left: (111.4 - 97.2) * s, top: (178.7 - 37.1) * s, width: (300 - 111.4) * s, borderTop: `${2 * s}px solid #6D6E71` }} />
        {/* the two small squares flush under the reference box right end (as original) */}
        <div style={{ position: "absolute", left: (485.9 - 97.2) * s, top: (178.7 - 37.1) * s, width: 17.1 * s, height: 17.2 * s, background: "#D2D4D4" }} />
        <div style={{ position: "absolute", left: (503 - 97.2) * s, top: (178.7 - 37.1) * s, width: 17.1 * s, height: 17.2 * s, background: "#57595C" }} />
        {/* title block */}
        <div style={{ position: "absolute", left: (119.5 - 97.2) * s, top: (186 - 37.1) * s }}>
          <div style={{ fontSize: 24 * s, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif", color: "#231820" }}>Physics</div>
          <div style={{ fontSize: 16 * s, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif", color: "#231820", marginTop: 6 * s }}>International Advanced Subsidiary/Advanced Level</div>
          <div style={{ fontSize: 18 * s, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif", color: "#231820", marginTop: 2 * s }}>UNIT 1: Mechanics and Materials</div>
        </div>
        {/* you must have / total marks */}
        <div style={{ position: "absolute", left: (111.8 - 97.2) * s, top: (303 - 37.1) * s, width: (457.9 - 111.8) * s, height: (351.2 - 303) * s, border: `${2 * s}px solid #6D6E71`, borderRadius: 6 * s }}>
          <div style={{ position: "absolute", left: 6.6 * s, top: 6 * s, fontSize: 12 * s, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif" }}>You must have:</div>
          <div style={{ position: "absolute", left: 6.6 * s, top: 25 * s, fontSize: 12 * s, fontFamily: "Arial, Helvetica, sans-serif" }}>Scientific calculator</div>
        </div>
        <div style={{ position: "absolute", left: (464.3 - 97.2) * s, top: (303 - 37.1) * s, width: (520.4 - 464.3) * s, height: (351.2 - 303) * s, border: `${2 * s}px solid #6D6E71`, borderRadius: 6 * s }}>
          <div style={{ position: "absolute", left: 4 * s, top: 6 * s, fontSize: 10 * s, fontFamily: "Arial, Helvetica, sans-serif" }}>Total Marks</div>
        </div>
      </div>
      {/* instructions / information / advice */}
      <div style={{ position: "absolute", left: 96.4 * s, width: 428 * s, top: 364 * s, color: "#231820" }}>
        {[
          ["Instructions", [
            "**Use black** ink or ball-point pen.",
            "Fill in the boxes at the top of this page with your name, centre number and candidate number.",
            "Answer **all** questions.",
            "Answer the questions in the spaces provided – **there may be more space than you need**.",
            "**Show all your working** in calculations and include units where appropriate.",
          ]],
          ["Information", [
            `The total mark for this paper is ${totalMarks}.`,
            "The marks for **each** question are shown in brackets – use this as a guide as to how much time to spend on each question.",
            "In questions marked with an asterisk (*), marks will be awarded for your ability to structure your answer logically showing how the points that you make are related or follow on from each other where appropriate.",
            "The list of data, formulae and relationships is printed at the end of this booklet.",
          ]],
          ["Advice", [
            "Read each question carefully before you start to answer it.",
            "Try to answer every question.",
            "Check your answers if you have time at the end.",
            "**Good luck with your examination**.",
          ]],
        ].map(([header, items]) => (
          <div key={header as string} style={{ marginBottom: 13 * s }}>
            <div style={{ fontSize: 14 * s, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif", marginBottom: 7 * s }}>{header as string}</div>
            {(items as string[]).map((line) => (
              <div key={line} className="flex" style={{ gap: 8 * s, fontSize: 12 * s, fontFamily: "Arial, Helvetica, sans-serif", lineHeight: `${15 * s}px`, marginBottom: 2.2 * s }}>
                <span>•</span>
                <span><BoldBits text={line} size={12 * s} /></span>
              </div>
            ))}
          </div>
        ))}
      </div>
      {/* bottom-left publication box: solid border + dashed inner + barcode + copyright */}
      <div className="absolute" style={{ left: 28.8 * s, top: 762.8 * s, width: (123.2 - 28.8) * s, height: (812 - 762.8) * s, border: `${1 * s}px solid #231820` }}>
        <div style={{ position: "absolute", left: 1.6 * s, top: 1.6 * s, right: 1.6 * s, bottom: 1.6 * s, border: `${0.7 * s}px dashed #231820` }} />
        <div style={{ position: "absolute", left: 7 * s, top: 7 * s, fontSize: 12 * s, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif", color: "#231820" }}>QUANTA</div>
        <div style={{ position: "absolute", left: 7 * s, top: 24 * s, width: 74 * s, height: 13 * s }}>
          <Barcode s={s} width={74} height={13} seed="QUANTACOVER" />
        </div>
        <div style={{ position: "absolute", left: 7 * s, top: 40 * s, fontSize: 6.5 * s, fontFamily: "Arial, Helvetica, sans-serif", color: "#231820" }}>Questions © Pearson Education Ltd.</div>
      </div>
      {/* bottom-right: turn over + brand block */}
      <div className="absolute" style={{ right: (G.pageW - 546) * s, top: 730 * s, fontSize: 12 * s, fontStyle: "italic", fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif", color: "#231820" }}>
        Turn over <span style={{ color: "#A8A9AA", fontStyle: "normal" }}>▶</span>
      </div>
      <div className="absolute flex items-center justify-center" style={{ left: 502.8 * s, top: 754.3 * s, width: 32 * s, height: 35.7 * s, background: "#231820", borderRadius: 4 * s }}>
        <span style={{ color: "#fff", fontSize: 20 * s, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif" }}>Q</span>
      </div>
      <div className="absolute" style={{ left: 497.8 * s, top: 793 * s, width: 42 * s, textAlign: "center", fontSize: 10.5 * s, fontWeight: 700, letterSpacing: 0.5, color: "#231820", fontFamily: "Arial, Helvetica, sans-serif" }}>
        QUANTA
      </div>
    </div>
  );

  /* ------------------------------ content pages ------------------------------ */
  const totalPages = pages.length + 1;

  return (
    <div ref={containerRef} className="w-full">
      {pages.length === 0 && (
        <div className="q-sheet rounded-[2px] shrink-0 mx-auto" style={{ width: Math.min(pageW, 680), height: Math.min(pageW, 680) * SHEET_RATIO, background: "#fff" }} />
      )}
      {cover}
      {pages.map((pg, pi) => {
        const pageNum = pi + 2;
        const even = pageNum % 2 === 0;
        const turnOver = pageNum % 2 === 1 && pageNum !== totalPages;
        void even;
        return (
          <div
            key={pageNum}
            className="q-sheet relative overflow-hidden rounded-[2px] shrink-0 mx-auto mt-6"
            style={{ width: pageW, height: sheetH, background: "#fff" }}
          >
            {furniture(pageNum, totalPages, turnOver)}
            <div
              className="absolute"
              style={{ left: G.numX * s, top: G.topFirst * s, width: (G.right - G.numX) * s, fontFamily: '"Liberation Serif","Times New Roman",Times,serif', color: "#1f1f20" }}
            >
              {pg.map((b, bi) => {
                switch (b.k) {
                  case "secHead":
                    return (
                      <div key={bi} style={{ height: b.h, marginLeft: -G.numX * s, marginRight: -(G.pageW - G.right) * s }}>
                        <div style={{ textAlign: "center", fontSize: G.body * s, fontWeight: 700, height: G.lh * s }}>{b.title}</div>
                        <div style={{ textAlign: "center", fontSize: G.body * s, fontWeight: 700, marginTop: (24 - G.lh) * s }}>{b.sub}</div>
                      </div>
                    );
                  case "instr": {
                    const segs = b.text.split("\u2610");
                    return (
                      <div key={bi} style={{ paddingTop: 4 * s, fontSize: G.body * s, fontWeight: 700, lineHeight: `${14 * s}px`, textAlign: "center", marginLeft: -G.numX * s, marginRight: -(G.pageW - G.right) * s }}>
                        {segs.map((chunk, i) => (
                          <span key={i}>
                            {chunk}
                            {i < segs.length - 1 && <CrossBox s={s} crossed />}
                          </span>
                        ))}
                      </div>
                    );
                  }
                  case "qstem":
                    return (
                      <div key={bi} className="relative" style={{ height: b.h }}>
                        <span className="absolute" style={{ left: 0, top: 0, fontSize: G.body * s, fontWeight: b.numBold ? 700 : 400 }}>{b.num}</span>
                        <p style={{ margin: 0, paddingLeft: (b.wrapX - G.numX) * s, textIndent: -6.4 * s, fontSize: G.body * s, lineHeight: `${G.lh * s}px` }}>
                          <RichTextIn text={b.text} size={G.body * s} />
                        </p>
                      </div>
                    );
                  case "partFirst":
                    return (
                      <div key={bi} className="relative" style={{ height: b.h }}>
                        <span className="absolute" style={{ left: (b.labelX - G.numX) * s, top: 0, fontSize: G.body * s }}>{b.label}</span>
                        <p style={{ margin: 0, paddingLeft: (b.x - G.numX) * s, fontSize: G.body * s, lineHeight: `${G.lh * s}px` }}>
                          <RichTextIn text={b.text} size={G.body * s} />
                        </p>
                      </div>
                    );
                  case "para":
                    return (
                      <p key={bi} style={{ margin: 0, paddingLeft: (b.x - G.numX) * s, fontSize: G.body * s, lineHeight: `${G.lh * s}px` }}>
                        <RichTextIn text={b.text} size={G.body * s} />
                      </p>
                    );
                  case "figure":
                    return (
                      <div key={bi} style={{ paddingTop: 13 * s, paddingBottom: 17 * s, paddingLeft: (b.x - G.numX) * s }}>
                        <img src={b.src} alt="" style={{ width: b.dw * s, height: b.dh * s, background: "#fff" }} />
                      </div>
                    );
                  case "optsFig":
                    return (
                      <div key={bi} style={{ paddingTop: 12 * s, paddingBottom: 12 * s, paddingLeft: (57.5 - G.numX) * s }}>
                        <img src={b.src} alt="" style={{ width: b.dw * s, height: b.dh * s, background: "#fff" }} />
                      </div>
                    );
                  case "opts":
                    return (
                      <div key={bi} style={{ paddingTop: 33 * s - G.lh * s }}>
                        {b.options.map((o, oi) => {
                          const lines = Math.max(1, wrapWords(tokenize(o.text), G.body * s, G.right - G.optTextX));
                          return (
                            <div key={o.letter} className="relative" style={{ height: lines * G.optPitch * s }}>
                              <span className="absolute" style={{ left: (b.x - G.numX) * s, top: 2.4 * s }}>
                                <CrossBox s={s} crossed={false} />
                              </span>
                              <span className="absolute" style={{ left: (G.optLetterX - G.numX) * s, top: 0, fontSize: G.body * s, fontWeight: 700 }}>{o.letter}</span>
                              <span style={{ position: "absolute", left: (G.optTextX - G.numX) * s, right: (G.pageW - G.right) * s, top: 0, fontSize: G.body * s, lineHeight: `${G.lh * s}px` }}>
                                <RichTextIn text={o.text} size={G.body * s} />
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    );
                  case "marks":
                    return (
                      <div key={bi} style={{ height: b.h, textAlign: "right", fontSize: G.body * s, fontWeight: 700 }}>({b.n})</div>
                    );
                  case "answer": {
                    const totalRows = b.labels.length + b.extra;
                    const rows: Array<string | null> = [];
                    for (let i = 0; i < totalRows; i++) rows.push(i >= b.extra ? b.labels[i - b.extra] : null);
                    // answer rows are lines of 6pt period glyphs, as in the printed original
                    const nDots = Math.floor((G.dotX1 - G.dotX0) / 2.1);
                    return (
                      <div key={bi} style={{ paddingTop: G.ansPadTop * s }}>
                        {rows.map((label, ri) => {
                          const lw = label ? tokenize(label).reduce((a, w) => a + textWidth(w, G.body * s), 0) : 0;
                          const lx = label ? Math.max((b.x - G.numX) + 16, G.right - G.numX - lw / s - 70) * s : 0;
                          return (
                            <div key={ri} className="relative" style={{ height: G.row * s }}>
                              <div
                                className="absolute"
                                style={{
                                  left: (G.dotX0 - G.numX) * s,
                                  width: nDots * 2.1 * s,
                                  top: `${G.row * s - 6.5 * s}px`,
                                  fontFamily: '"Liberation Serif","Times New Roman",serif',
                                  fontSize: 6 * s, letterSpacing: 0.6 * s, lineHeight: 1,
                                  color: "#231820", whiteSpace: "nowrap", overflow: "hidden",
                                }}
                              >
                                {".".repeat(nDots)}
                              </div>
                              {label && (
                                <span className="absolute bg-white" style={{ left: lx, top: `${G.row * s - 12 * s}px`, fontSize: G.body * s, paddingRight: 4 * s, zIndex: 1 }}>
                                  {label}
                                </span>
                              )}
                            </div>
                          );
                        })}
                        <div style={{ height: 5 * s }} />
                      </div>
                    );
                  }
                  case "qtotal":
                    return (
                      <div key={bi} style={{ height: b.h }}>
                        <div className="text-right" style={{ fontSize: G.body * s, fontWeight: 700 }}>{b.text}</div>
                        {b.rule && <div style={{ marginTop: 2 * s, borderTop: `${Math.max(0.7, 0.9 * s)}px solid #939799`, marginLeft: -(G.numX - G.frame.x0) * s, marginRight: (G.pageW - G.ruleX1) * s }} />}
                      </div>
                    );
                  case "secTotal":
                    return (
                      <div key={bi} style={{ height: b.h }}>
                        <div className="text-right" style={{ fontSize: G.body * s, fontWeight: 700 }}>{b.text}</div>
                      </div>
                    );
                  default:
                    return null;
                }
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
