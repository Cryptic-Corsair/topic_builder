"use client";

/**
 * PaperPreview — a paginated A4 replica of the exported PDF, rendered in the DOM.
 *
 * Layout constants mirror src/lib/pdf.ts (v3 Edexcel-faithful template) and are
 * scaled by px-per-pt. Block heights are measured with a canvas text-metrics
 * pass (same wrap simulation as the PDF engine), then paginated with the same
 * keep-together rules: whole MCQs stay on one page, part labels never orphan,
 * answer areas split at ≥3 dotted rows.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Question, Part, SubPart, Option } from "@/lib/types";

/* ------------------------------------------------------------- constants */

const PT = { left: 60, right: 50, top: 58, bottom: 64, numW: 26, body: 10.5, lh: 15.8, ruleSp: 22 };
const SHEET_RATIO = 841.89 / 595.28;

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

type Word = { runs: Seg[] };

function tokenize(text: string): Word[] {
  const words: Word[] = [];
  let cur: Seg[] = [];
  for (const s of parseSegments(text)) {
    const parts = s.text.split(/(\s+)/);
    for (const p of parts) {
      if (!p) continue;
      if (/^\s+$/.test(p)) {
        if (cur.length) words.push({ runs: cur });
        words.push({ runs: [{ text: " ", sup: false, sub: false }] });
        cur = [];
      } else {
        cur.push({ text: p, sup: s.sup, sub: s.sub });
      }
    }
  }
  if (cur.length) words.push({ runs: cur });
  return words;
}

let canvas2d: CanvasRenderingContext2D | null = null;
const wCache = new Map<string, number>();
function textWidth(word: Word, fontSpec: (fs: number) => string, size: number): number {
  let w = 0;
  for (const r of word.runs) {
    const fs = r.sup || r.sub ? size * 0.62 : size;
    const key = `${fs}|${fontSpec(fs)}|${r.text}`;
    let v = wCache.get(key);
    if (v === undefined) {
      if (!canvas2d) canvas2d = document.createElement("canvas").getContext("2d");
      v = canvas2d ? canvas2d.measureText(r.text.replace(/^\s+/, "\u00a0")).width : r.text.length * fs * 0.5;
      // spaces collapse in measureText — approximate with em-width
      if (/^\s*$/.test(r.text)) v = fs * 0.26;
      wCache.set(key, v);
    }
    w += v;
  }
  return w;
}

function wrapWords(words: Word[], fontSpec: (fs: number) => string, size: number, width: number): number {
  let lines = 1;
  let lw = 0;
  for (const word of words) {
    const ww = textWidth(word, fontSpec, size);
    if (lw + ww > width && lw > 0) { lines++; lw = ww; }
    else lw += ww;
  }
  return lines;
}

/* ---------------------------------------------------------------- blocks */

type PBlock =
  | { k: "qhead"; num: number; tag: string; h: number; soft: boolean; keep?: string }
  | { k: "para"; text: string; h: number; soft: boolean; keep?: string; lh: number }
  | { k: "partFirst"; label: string; qwc: boolean; marks: number | null; text: string; labelW: number; h: number; soft: boolean; keep?: string; lh: number }
  | { k: "figure"; src: string; dw: number; dh: number; h: number; soft: boolean; keep?: string }
  | { k: "answer"; labels: string[]; extra: number; h: number; soft: boolean; keep?: string }
  | { k: "opts"; options: Option[]; twoCol: boolean; h: number; soft: boolean; keep?: string }
  | { k: "optsFig"; src: string; dw: number; dh: number; h: number; soft: boolean; keep?: string }
  | { k: "qtotal"; text: string; h: number; soft: boolean; keep?: string };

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

const answerRows = (marks: number) => Math.min(13, marks + (marks >= 4 ? 2 : 1));

/* ------------------------------------------------------------- planner */

interface LayoutInput {
  questions: Question[];
  imgs: Map<string, ImgInfo>;
  scale: number;          // px per pt
  pageW: number;          // sheet width px
}

interface PPage { blocks: PBlock[]; number: number }

const serifF = (w: 400 | 600) => (fs: number) => `${w} ${fs}px "Source Serif 4", Georgia, serif`;
const sansF = (fs: number) => `${fs}px "IBM Plex Sans", sans-serif`;

function planPartPrev(
  part: Part | SubPart,
  isSub: boolean,
  ctxIn: LayoutInput,
  s: number,
  keepId?: string,
): PBlock[] {
  const blocks: PBlock[] = [];
  const indent = isSub ? 24 : 0;
  const contentX = (PT.left + PT.numW + indent) * s;
  const contentW = ctxIn.pageW - (PT.right + PT.left + PT.numW + indent) * s;
  const label = part.label ? `(${part.label})${"qwc" in part && part.qwc ? "*" : ""}` : null;
  const maxFigH = (isSub ? 200 : 240) * s;
  const maxFigW = contentW * 0.92;

  for (const f of part.figures ?? []) {
    if (f.position === "before" && (f.afterLine == null || f.afterLine === 0)) {
      const info = ctxIn.imgs.get(f.path);
      if (info) {
        const sc = Math.min(maxFigW / info.w, maxFigH / info.h, 1);
        blocks.push({ k: "figure", src: f.path, dw: info.w * sc, dh: info.h * sc, h: info.h * sc + 16 * s, soft: true });
      }
    }
  }

  const ownBegin = blocks.length;
  if (label) {
    const labelW = tokenize(label).reduce((a, w) => a + textWidth(w, serifF(600), PT.body * s), 0) + 7 * s;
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
    const firstText = body[0] ?? "";
    const firstW = Math.max(40 * s, contentW - labelW);
    const firstLines = Math.max(1, wrapWords(tokenize(firstText), serifF(400), PT.body * s, firstW));
    blocks.push({
      k: "partFirst", label, qwc: "qwc" in part && !!part.qwc, marks: part.marks ?? null,
      text: firstText, labelW,
      h: firstLines * PT.lh * s, soft: false, lh: PT.lh * s,
    });
    for (let i = 1; i < body.length; i++) {
      const f = (part.figures ?? []).find((ff) => ff.afterLine === i);
      if (f) {
        const info = ctxIn.imgs.get(f.path);
        if (info) {
          const sc = Math.min(maxFigW / info.w, maxFigH / info.h, 1);
          blocks.push({ k: "figure", src: f.path, dw: info.w * sc, dh: info.h * sc, h: info.h * sc + 16 * s, soft: true });
        }
      }
      const lines = Math.max(1, wrapWords(tokenize(body[i]), serifF(400), PT.body * s, contentW));
      blocks.push({ k: "para", text: body[i], h: lines * PT.lh * s, soft: true, lh: PT.lh * s });
    }
    for (const f of part.figures ?? []) {
      if (f.position !== "before" && f.afterLine == null) {
        const info = ctxIn.imgs.get(f.path);
        if (info) {
          const sc = Math.min(maxFigW / info.w, maxFigH / info.h, 1);
          blocks.push({ k: "figure", src: f.path, dw: info.w * sc, dh: info.h * sc, h: info.h * sc + 16 * s, soft: true });
        }
      }
    }
    const marks = part.marks ?? 0;
    const hasSubs = "subparts" in part ? (part as Part).subparts.length > 0 : false;
    if (marks > 0 && !hasSubs) {
      const rows = answerRows(marks);
      const extra = Math.max(1, rows - tailLabels.length);
      blocks.push({ k: "answer", labels: tailLabels, extra, h: (tailLabels.length + extra) * PT.ruleSp * s, soft: true });
    }
  } else {
    const raw = part.lines ?? [];
    for (let i = 0; i < raw.length; i++) {
      const f = (part.figures ?? []).find((ff) => ff.afterLine === i);
      if (f) {
        const info = ctxIn.imgs.get(f.path);
        if (info) {
          const sc = Math.min(maxFigW / info.w, maxFigH / info.h, 1);
          blocks.push({ k: "figure", src: f.path, dw: info.w * sc, dh: info.h * sc, h: info.h * sc + 16 * s, soft: true });
        }
      }
      const lines = Math.max(1, wrapWords(tokenize(raw[i]), serifF(400), PT.body * s, contentW));
      blocks.push({ k: "para", text: raw[i], h: lines * PT.lh * s, soft: true, lh: PT.lh * s });
    }
  }

  const ownEnd = blocks.length;
  if ("subparts" in part) {
    (part as Part).subparts.forEach((sp, si) => {
      blocks.push(...planPartPrev(sp, true, ctxIn, s, keepId ? `${keepId}-${si}` : undefined));
    });
  }
  // bind the part's own blocks so text never strands above a break while its figure jumps
  if (keepId) {
    const usable = ctxIn.pageW * SHEET_RATIO - (PT.top + PT.bottom) * s;
    let ownH = 0;
    for (let i = ownBegin; i < ownEnd; i++) ownH += blocks[i].h;
    if (ownH <= usable * 0.9) {
      for (let i = ownBegin; i < ownEnd; i++) {
        blocks[i] = { ...blocks[i], keep: keepId, soft: blocks[i].k === "answer" ? false : blocks[i].soft };
      }
    }
  }
  return blocks;
}

function planQuestionPrev(q: Question, num: number, ctxIn: LayoutInput, s: number): PBlock[] {
  const contentW = ctxIn.pageW - (PT.right + PT.left + PT.numW) * s;
  const blocks: PBlock[] = [];
  blocks.push({
    k: "qhead", num,
    tag: `${q.session}  ·  ${q.paperCode}  ·  Q${q.number}  ·  ${q.difficulty}`,
    h: 24 * s, soft: false,
  });

  const stemLines = q.stem?.lines ?? [];
  for (let i = 0; i < stemLines.length; i++) {
    for (const f of q.stem.figures ?? []) {
      if (f.afterLine === i) {
        const info = ctxIn.imgs.get(f.path);
        if (info) {
          const sc = Math.min(contentW * 0.92 / info.w, 250 * s / info.h, 1);
          blocks.push({ k: "figure", src: f.path, dw: info.w * sc, dh: info.h * sc, h: info.h * sc + 16 * s, soft: true });
        }
      }
    }
    const lines = Math.max(1, wrapWords(tokenize(stemLines[i]), serifF(400), PT.body * s, contentW));
    blocks.push({ k: "para", text: stemLines[i], h: lines * PT.lh * s, soft: true, lh: PT.lh * s });
  }
  for (const f of q.stem.figures ?? []) {
    if (f.afterLine == null) {
      const info = ctxIn.imgs.get(f.path);
      if (info) {
        const sc = Math.min(contentW * 0.92 / info.w, 250 * s / info.h, 1);
        blocks.push({ k: "figure", src: f.path, dw: info.w * sc, dh: info.h * sc, h: info.h * sc + 16 * s, soft: true });
      }
    }
  }

  if (q.type === "mcq") {
    if (q.options.length === 4) {
      const maxLen = Math.max(...q.options.map((o) => o.text.length));
      const twoCol = maxLen <= 20;
      const letterW = 30 * s;
      let h = 8 * s;
      if (twoCol) {
        const colW = (contentW - 8 * s) / 2;
        const cellHs = q.options.map((o) =>
          Math.max(1, wrapWords(tokenize(o.text), serifF(400), PT.body * s, colW - letterW)) * 14 * s + 6 * s,
        );
        h += Math.max(cellHs[0], cellHs[2]) + 4 * s + Math.max(cellHs[1], cellHs[3]) + 8 * s;
      } else {
        for (const o of q.options) {
          const lines = Math.max(1, wrapWords(tokenize(o.text), serifF(400), PT.body * s, contentW - letterW));
          h += lines * PT.lh * s + 8 * s;
        }
      }
      blocks.push({ k: "opts", options: q.options, twoCol, h, soft: false, keep: `mcq${num}` });
    } else if (q.optionsFigure) {
      const info = ctxIn.imgs.get(q.optionsFigure.path);
      if (info) {
        const sc = Math.min(contentW * 0.94 / info.w, 205 * s / info.h, 1);
        blocks.push({ k: "optsFig", src: q.optionsFigure.path, dw: info.w * sc, dh: info.h * sc, h: info.h * sc + 14 * s, soft: false, keep: `mcq${num}` });
      }
    }
    blocks.push({ k: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`, h: 26 * s, soft: false, keep: `mcq${num}` });
    const total = blocks.reduce((a, b) => a + b.h, 0);
    const usable = ctxIn.pageW * SHEET_RATIO - (PT.top + PT.bottom) * s;
    if (total <= usable - 6 * s) {
      return blocks.map((b) => ({ ...b, keep: `mcq${num}`, soft: false }));
    }
    return blocks;
  }

  for (const p of q.parts) blocks.push(...planPartPrev(p, false, ctxIn, s, `p${num}-${q.parts.indexOf(p)}`));
  blocks.push({ k: "qtotal", text: `(Total for Question ${num} = ${q.totalMarks} mark${q.totalMarks > 1 ? "s" : ""})`, h: 26 * s, soft: false });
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
      const fitRows = Math.floor((y - 6) / (PT.ruleSp * (b.h / Math.max(1, totalRows))));
      if (fitRows >= 3 && fitRows < totalRows) {
        const firstExtra = fitRows - b.labels.length;
        if (firstExtra >= 1) {
          const rowH = PT.ruleSp * (b.h / Math.max(1, totalRows));
          cur.push({ ...b, labels: b.labels, extra: firstExtra, h: fitRows * rowH, soft: false });
          y -= fitRows * rowH;
          newPage();
          cur.push({ ...b, labels: [], extra: totalRows - fitRows, h: (totalRows - fitRows) * rowH, soft: false });
          y -= (totalRows - fitRows) * rowH;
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

function RichTextIn({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  const segs = parseSegments(text);
  parts.push(...segs.map((s, i) =>
    s.sup ? <sup key={i} className="text-[0.62em]">{s.text}</sup>
      : s.sub ? <sub key={i} className="text-[0.62em]">{s.text}</sub>
        : <span key={i}>{s.text}</span>,
  ));
  return <>{parts}</>;
}

export function PaperPreview({ questions }: { questions: Question[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pageW, setPageW] = useState(680);
  const [imgs, setImgs] = useState<Map<string, ImgInfo>>(new Map());
  const [fontTick, setFontTick] = useState(0);

  // container width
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

  // wait for webfonts so canvas metrics match the DOM
  useEffect(() => {
    let alive = true;
    document.fonts.ready.then(() => { if (alive) setFontTick((t) => t + 1); });
    return () => { alive = false; };
  }, []);

  // preload figures once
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
  }, [questions.map((q) => q.questionId).join(",")]);

  const { pages, total } = useMemo(() => {
    if (!imgs.size) return { pages: [] as PPage[], total: 0 };
    wCache.clear();
    const s = pageW / 595.28;
    const ctxIn: LayoutInput = { questions, imgs, scale: s, pageW };
    const usableH = pageW * SHEET_RATIO - (PT.top + PT.bottom) * s - 2;
    const blocks = questions.flatMap((q, i) => planQuestionPrev(q, i + 1, ctxIn, s));
    const pgs = paginatePrev(blocks, usableH);
    return { pages: pgs.map((b, i) => ({ blocks: b, number: i + 1 })), total: pgs.length };
  }, [questions.map((q) => q.questionId).join(","), imgs, pageW, fontTick]);

  const s = pageW / 595.28;
  const sheetH = pageW * SHEET_RATIO;
  const padX1 = (PT.left + PT.numW) * s;
  const padXr = PT.right * s;
  const padTop = PT.top * s;
  const contentW = pageW - padX1 - padXr;

  const cover = (
    <div className="q-sheet relative overflow-hidden rounded-[2px] shrink-0" style={{ width: pageW, height: sheetH }}>
      <div className="absolute top-0 left-0 right-0" style={{ height: 104 * s, background: "#1D3A5F" }}>
        <div className="absolute" style={{ left: PT.left * s, top: 30 * s }}>
          <div style={{ fontFamily: "var(--font-qmono)", fontSize: 21 * s, letterSpacing: 5 * s / 2, color: "#fff" }}>QUANTA</div>
          <div style={{ fontSize: 7 * s, letterSpacing: 3 * s / 2, color: "#BFCBDB", marginTop: 4 * s }}>TOPICAL PAPER ENGINE</div>
        </div>
        <div className="absolute text-right" style={{ right: PT.right * s, top: 30 * s }}>
          <div style={{ fontSize: 12 * s, fontWeight: 600, color: "#fff" }}>WPH11/01</div>
          <div style={{ fontSize: 7.5 * s, letterSpacing: 2 * s / 2, color: "#BFCBDB", marginTop: 4 * s }}>QUESTION PAPER</div>
        </div>
      </div>
      <div className="absolute" style={{ left: PT.left * s, right: PT.right * s, top: (104 + 40) * s }}>
        <div style={{ fontSize: 8 * s, fontWeight: 600, letterSpacing: 2 * s / 2, color: "#1D3A5F" }}>PEARSON EDEXCEL IAL · PHYSICS</div>
        <div style={{ fontSize: 19 * s, fontWeight: 600, fontFamily: "var(--font-source-serif)", marginTop: 14 * s }}>Unit 1: Mechanics and Materials</div>
        <div style={{ fontSize: 10.5 * s, fontStyle: "italic", fontFamily: "var(--font-source-serif)", color: "#4b5563", marginTop: 8 * s }}>
          A topical practice paper compiled from past exam questions
        </div>
        <div style={{ borderTop: `${Math.max(1, 0.8 * s)}px solid #C9CFD8`, marginTop: 20 * s }} />
        <div className="flex" style={{ gap: 12 * s, marginTop: 26 * s }}>
          {[["QUESTIONS", String(questions.length)], ["TOTAL MARKS", String(questions.reduce((a, q) => a + q.totalMarks, 0))],
            ["SUGGESTED TIME", `${Math.round(questions.reduce((a, q) => a + q.totalMarks, 0) * (90 / 80))} min`]].map(([k, v]) => (
            <div key={k} className="flex-1" style={{ border: "1px solid #C9CFD8", padding: `${14 * s}px ${14 * s}px`, background: "#fff" }}>
              <div style={{ fontSize: 7 * s, letterSpacing: 1.5 * s / 2, color: "#8b95a3" }}>{k}</div>
              <div style={{ fontSize: 15 * s, fontWeight: 600, fontFamily: "var(--font-source-serif)", marginTop: 8 * s }}>{v}</div>
            </div>
          ))}
        </div>
        <div className="flex" style={{ gap: 24 * s, marginTop: 32 * s }}>
          <div className="flex-1 flex items-end" style={{ gap: 8 * s }}>
            <span style={{ fontSize: 7 * s, letterSpacing: 1.5 * s / 2, color: "#8b95a3" }}>NAME</span>
            <div className="flex-1" style={{ borderBottom: `1px solid #C9CFD8`, height: 12 * s }} />
          </div>
          <div className="flex-1 flex items-end" style={{ gap: 8 * s }}>
            <span style={{ fontSize: 7 * s, letterSpacing: 1.5 * s / 2, color: "#8b95a3" }}>DATE</span>
            <div className="flex-1" style={{ borderBottom: `1px solid #C9CFD8`, height: 12 * s }} />
          </div>
        </div>
        <div style={{ marginTop: 34 * s, background: "#F6F7F9", border: "1px solid #E2E5EA", padding: `${16 * s}px ${16 * s}px` }}>
          <div style={{ fontSize: 7.5 * s, fontWeight: 600, letterSpacing: 2 * s / 2, color: "#1D3A5F" }}>INSTRUCTIONS</div>
          <ul style={{ marginTop: 10 * s, display: "flex", flexDirection: "column", gap: 7 * s }}>
            {["Answer all questions in the spaces provided.",
              "Show all your working for calculations and include units where appropriate.",
              "The marks for each part are shown in brackets — use them as a time guide.",
              "Questions are taken from Pearson Edexcel IAL WPH11 past papers."].map((line) => (
              <li key={line} className="flex" style={{ gap: 8 * s, fontSize: 9.5 * s, fontFamily: "var(--font-source-serif)" }}>
                <span style={{ color: "#4b5563" }}>•</span><span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
        <div style={{ marginTop: 30 * s }}>
          <div style={{ fontSize: 7 * s, letterSpacing: 2 * s / 2, color: "#8b95a3" }}>COVERAGE</div>
          <div className="flex flex-wrap" style={{ gap: 8 * s, marginTop: 12 * s }}>
            {[...new Set(questions.map((q) => q.topic))].map((t) => (
              <span key={t} style={{ border: "1px solid #C9CFD8", padding: `${4 * s}px ${10 * s}px`, fontSize: 8.5 * s }}>{t}</span>
            ))}
          </div>
        </div>
      </div>
      <div className="absolute" style={{ left: PT.left * s, right: PT.right * s, bottom: 38 * s }}>
        <div style={{ borderTop: `${Math.max(1, 0.6 * s)}px solid #E2E5EA` }} />
        <div style={{ fontSize: 7.5 * s, color: "#8b95a3", marginTop: 10 * s }}>
          Generated with Quanta — topical past-paper engine · Question content © Pearson Edexcel
        </div>
      </div>
    </div>
  );

  return (
    <div ref={containerRef} className="w-full">
      {pages.length === 0 && (
        <div className="q-sheet rounded-[2px] shrink-0 mx-auto" style={{ width: Math.min(pageW, 680), height: Math.min(pageW, 680) * SHEET_RATIO }} />
      )}
      {cover}
      {pages.map((pg) => (
        <div
          key={pg.number}
          className="q-sheet relative overflow-hidden rounded-[2px] shrink-0 mx-auto mt-6"
          style={{ width: pageW, height: sheetH }}
        >
          <div
            className="absolute"
            style={{ left: padX1, right: padXr, top: padTop, bottom: PT.bottom * s, width: contentW }}
          >
            {pg.blocks.map((b, bi) => {
              switch (b.k) {
                case "qhead":
                  return (
                    <div key={bi} className="relative" style={{ height: b.h }}>
                      <span
                        className="absolute font-semibold"
                        style={{ left: -PT.numW * s, top: 0, fontSize: 12 * s, fontFamily: "var(--font-source-serif)", color: "#131a24" }}
                      >
                        {b.num}
                      </span>
                      <span className="absolute text-right w-full" style={{ top: 3 * s, fontSize: 7.5 * s, color: "#8b95a3", fontFamily: "var(--font-qmono)" }}>
                        {b.tag}
                      </span>
                    </div>
                  );
                case "para":
                  return (
                    <p
                      key={bi}
                      style={{
                        fontSize: PT.body * s, lineHeight: `${b.lh}px`, fontFamily: "var(--font-source-serif)",
                        color: "#131a24", margin: 0,
                      }}
                    >
                      <RichTextIn text={b.text} />
                    </p>
                  );
                case "partFirst":
                  return (
                    <div key={bi} className="relative" style={{ marginTop: 3 * s }}>
                      <span
                        className="absolute"
                        style={{ right: 0, top: 0, fontSize: PT.body * s, fontFamily: "var(--font-source-serif)", color: "#4b5563" }}
                      >
                        {b.marks != null ? `(${b.marks})` : ""}
                      </span>
                      <div style={{ paddingLeft: b.labelW, fontSize: PT.body * s, lineHeight: `${b.lh}px`, fontFamily: "var(--font-source-serif)", color: "#131a24" }}>
                        <span className="font-semibold" style={{ marginLeft: -b.labelW }}>
                          {b.label}{b.qwc ? "*" : ""}
                        </span>{" "}
                        <RichTextIn text={b.text} />
                      </div>
                    </div>
                  );
                case "figure":
                  return (
                    <div key={bi} className="flex justify-center" style={{ paddingTop: 8 * s }}>
                      <img src={b.src} alt="" style={{ width: b.dw, height: b.dh, border: "1px solid #E8E6E0", background: "#fff", padding: 4 * s }} />
                    </div>
                  );
                case "optsFig":
                  return (
                    <div key={bi} className="flex justify-center" style={{ paddingTop: 6 * s }}>
                      <img src={b.src} alt="" style={{ width: b.dw, height: b.dh, border: "1px solid #E8E6E0", background: "#fff", padding: 4 * s }} />
                    </div>
                  );
                case "opts":
                  return b.twoCol ? (
                    <div key={bi} className="grid grid-cols-2" style={{ columnGap: 8 * s, paddingTop: 6 * s }}>
                      {[b.options[0], b.options[2], b.options[1], b.options[3]].map((o) => (
                        <div key={o.letter} className="flex" style={{ gap: 8 * s }}>
                          <span style={{ width: 7.5 * s, height: 7.5 * s, border: "1px solid #C9CFD8", marginTop: 3 * s, flexShrink: 0 }} />
                          <span className="font-semibold" style={{ fontSize: PT.body * s, fontFamily: "var(--font-source-serif)" }}>{o.letter}</span>
                          <span style={{ fontSize: PT.body * s, lineHeight: `${PT.lh * s}px`, fontFamily: "var(--font-source-serif)" }}><RichTextIn text={o.text} /></span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div key={bi} style={{ paddingTop: 6 * s }}>
                      {b.options.map((o) => (
                        <div key={o.letter} className="flex" style={{ gap: 9 * s, marginBottom: 8 * s }}>
                          <span style={{ width: 7.5 * s, height: 7.5 * s, border: "1px solid #C9CFD8", marginTop: 4 * s, flexShrink: 0 }} />
                          <span className="font-semibold" style={{ fontSize: PT.body * s, fontFamily: "var(--font-source-serif)", width: 12 * s }}>{o.letter}</span>
                          <span style={{ fontSize: PT.body * s, lineHeight: `${PT.lh * s}px`, fontFamily: "var(--font-source-serif)", flex: 1 }}>
                            <RichTextIn text={o.text} />
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                case "answer": {
                  const rows: (string | null)[] = [
                    ...b.labels,
                    ...Array.from({ length: b.extra }, () => null),
                  ];
                  return (
                    <div key={bi} style={{ paddingTop: 4 * s }}>
                      {rows.map((label, ri) => (
                        <div key={ri} className="relative" style={{ height: PT.ruleSp * s }}>
                          {label && (
                            <span
                              className="absolute"
                              style={{ left: 0, top: 5 * s, fontSize: PT.body * s, fontFamily: "var(--font-source-serif)", color: "#131a24", background: "#fff", zIndex: 1, paddingRight: 8 * s }}
                            >
                              {label}
                            </span>
                          )}
                          <div
                            className="absolute"
                            style={{
                              left: label ? `${tokenize(label).reduce((a, w) => a + textWidth(w, serifF(400), PT.body * s), 0) + 12 * s}px` : 10 * s,
                              right: 0,
                              top: `${PT.ruleSp * s - 7 * s}px`,
                              borderBottom: "1.2px dotted #B8BFC9",
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  );
                }
                case "qtotal":
                  return (
                    <div key={bi} style={{ height: b.h, borderTop: "1px solid #E2E5EA", paddingTop: 5 * s }}>
                      <div className="text-right font-semibold" style={{ fontSize: 9.5 * s, fontFamily: "var(--font-source-serif)", color: "#131a24" }}>
                        {b.text}
                      </div>
                    </div>
                  );
              }
            })}
          </div>
          {/* footer */}
          <div className="absolute" style={{ left: PT.left * s, right: PT.right * s, bottom: 32 * s }}>
            <div style={{ borderTop: `${Math.max(1, 0.5 * s)}px solid #E2E5EA` }} />
            <div className="flex justify-between" style={{ fontSize: 7.5 * s, color: "#8b95a3", marginTop: 9 * s, fontFamily: "var(--font-qmono)" }}>
              <span>Quanta · WPH11 Topical Paper · Unit 1 — Mechanics and Materials</span>
              <span>Page {pg.number + 1} of {total + 1}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
