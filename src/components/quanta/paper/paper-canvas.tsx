"use client";

/**
 * PaperCanvas — the live HTML paper. Phase 1 of the instant-paper roadmap.
 *
 * The paper is data, not a document: questions already sit fully parsed in
 * the client, so this component plans the same block sequence the export
 * engine plans (qp-plan / MS plan), measures the flowing content once in a
 * hidden layer, paginates with the engine's F1–F5 rules, and renders A4
 * pages with the booklet furniture. Picking a question re-renders the paper
 * in the same frame — no server round trip, no PDF wait. The real PDF stays
 * one click away ("PDF" view), still pre-built in the background by the
 * warm-up machinery for instant export.
 */

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Eye, FileText, Loader2, Maximize2 } from "lucide-react";
import type { Question } from "@/lib/types";
import { paperNumbering } from "@/lib/assemble";
import { activePaperMeta, pubCodeOf } from "@/lib/paper-meta";
import registryJson from "@/lib/paper-registry.json";
import { PAGE_W, PAGE_H, TOP_FIRST, LIMIT, MS_MCQ, MS_W, OPT_PITCH, STRIP_C } from "@/lib/paper-layout";
import { FORMULA_SHEETS } from "@/lib/formulae-data";
import { PdfPreview, type PreviewMode } from "@/components/quanta/pdf-preview";
import { blockGeom, BlockContent, CoverQP, CleanCoverQP, QPPageChrome, FormulaPageContent, planFormulaPages, BodyFaceCtx, bodyFamily, PP_CAR } from "./qp-render";
import { planQpSections } from "./qp-plan";
import { paginateBlocks, type ResolvedBlock } from "./paginate";
import { MEASURED_KINDS, type Block } from "./paper-blocks";
import {
  CoverMS, FlowItemView, MsRowView, planMsRows, ABOUT_ITEMS, GUIDANCE_ITEMS,
  type FlowItem, type MsRow,
} from "./ms-render";
import type { PaperSettings } from "@/lib/paper-settings";

const REG = registryJson as unknown as { papers: Record<string, { formulaSheet?: string }> };
const PT_FROM_PX = 0.75; // browser px → CSS pt (96dpi assumption)

type Zoom = "fit" | 1 | 1.5 | 2;
const ZOOMS: { key: Zoom; label: string }[] = [
  { key: "fit", label: "Fit" },
  { key: 1, label: "100%" },
  { key: 1.5, label: "150%" },
  { key: 2, label: "200%" },
];

/** checkbox-row fractions of an option-figure crop, read client-side — port
 *  of pdf.ts optionRowFracs (dark bands in the leftmost 40px column, clusters
 *  merged below a 25px gap, frac = band bottom + 1 over crop height). */
function optionRowFracsCanvas(img: HTMLImageElement): number[] | null {
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h) return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch {
    return null; // tainted canvas — never possible for same-origin figures
  }
  const winW = Math.min(40, w);
  const dark: boolean[] = [];
  for (let y = 0; y < h; y++) {
    let cnt = 0;
    for (let x = 0; x < winW; x++) {
      const i = (y * w + x) * 4;
      const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      if (lum < 140) cnt++;
    }
    dark.push(cnt > 0);
  }
  const bands: Array<[number, number]> = [];
  let s = -1;
  for (let y = 0; y < h; y++) {
    if (dark[y] && s < 0) s = y;
    if (!dark[y] && s >= 0) { bands.push([s, y - 1]); s = -1; }
  }
  if (s >= 0) bands.push([s, h - 1]);
  if (!bands.length) return null;
  const clusters: Array<[number, number]> = [];
  let cs = bands[0][0], ce = bands[0][1];
  for (let i = 1; i < bands.length; i++) {
    if (bands[i][0] - ce < 25) ce = bands[i][1];
    else { clusters.push([cs, ce]); cs = bands[i][0]; ce = bands[i][1]; }
  }
  clusters.push([cs, ce]);
  return clusters.map(([, b]) => (b + 1) / h);
}

/* measured heights persist across drafts keyed by block content — picking a
 * question only measures ITS blocks; everything else is a cache hit. Only
 * POSITIVE heights are trusted: a zero read (a subtree without layout — e.g.
 * display:none) is evicted instead of stored, so it can never poison the
 * pagination cursor (the phase-3 overlapping-block bug). */
const heightCache = new Map<string, number>();
function cachedHeight(b: Block, face = "serif"): number | undefined {
  const ck = blockCacheKey(b, face);
  if (!ck) return undefined;
  const h = heightCache.get(ck);
  return h && h > 0 ? h : undefined;
}
const runsText = (words: Array<Array<{ text: string }>>) =>
  words.map((w) => w.map((r) => r.text).join("")).join("");
function blockCacheKey(b: Block, face = "serif"): string {
  const pfx = `${face}|`;
  switch (b.kind) {
    case "qstem": return `${pfx}q|${b.x}|${b.w}|${b.num}|${runsText(b.words)}`;
    case "partFirst": return `${pfx}p|${b.x}|${b.w}|${b.qwcMark ? "*" : ""}${b.label}|${runsText(b.words)}`;
    case "para": return `${pfx}a|${b.x}|${b.w}|${b.size}|${b.paraPad ?? 0}|${runsText(b.words)}`;
    case "opts": return `${pfx}o|${b.options.map((o) => o.letter + o.text).join("~")}`;
    case "intro": return `${pfx}i|${runsText(b.words)}`;
    case "instr": return `${pfx}n|${runsText(b.words)}`;
    default: return "";
  }
}

/* ------------------------------------------------------------ measurement */

/** hidden measuring layer: every flowing item at its true width, stacked at
 *  top 0 so each height is read independently in ONE layout pass. Runs in
 *  useLayoutEffect — reading offsetHeight forces the synchronous layout the
 *  render needs anyway, so heights land in the same commit (no rAF hop, no
 *  extra paint); web fonts are awaited only the first time. */
function MeasureLayer({
  items,
  onHeights,
}: {
  items: Array<{ key: string; node: React.ReactNode }>;
  onHeights: (hs: number[]) => void;
}) {
  const els = useRef<Array<HTMLDivElement | null>>([]);
  const face = useContext(BodyFaceCtx);   // measured at the SAME face as render
  useLayoutEffect(() => {
    let cancelled = false;
    let frames = 0;
    const read = () => {
      if (cancelled) return;
      /* getBoundingClientRect (not offsetHeight) — subpixel heights kill the
       * 0.75pt rounding drift that used to accumulate down the page */
      const hs = els.current.map((el) => (el ? el.getBoundingClientRect().height * PT_FROM_PX : 0));
      /* A zero height means the subtree had no layout (display:none ancestor).
       * Never report zeros — retry a few frames; if the environment truly
       * cannot lay out, reporting beats hanging, and the consumer evicts. */
      if (hs.length && hs.some((h) => h <= 0) && frames < 90) {
        frames += 1;
        requestAnimationFrame(read);
        return;
      }
      onHeights(hs);
    };
    if (document.fonts && document.fonts.status !== "loaded") {
      document.fonts.ready.then(read).catch(read);
    } else {
      read();
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  return (
    <div aria-hidden className="qpp-typography" style={{ position: "fixed", left: "-20000pt", top: 0, width: `${PAGE_W}pt`, visibility: "hidden", pointerEvents: "none", zIndex: -1, fontFamily: bodyFamily(face) }}>
      {items.map((it, i) => (
        <div
          key={it.key}
          ref={(el) => { els.current[i] = el; }}
          style={{ position: "absolute", left: 0, top: 0 }}
        >
          {it.node}
        </div>
      ))}
    </div>
  );
}

/** page y-cursor pass: attach __y to each block so renderers just place them */
type YBlock = ResolvedBlock & { __y: number };
function withY(pages: ResolvedBlock[][]): YBlock[][] {
  return pages.map((page) => {
    let y = TOP_FIRST;
    return page.map((b) => {
      const out = { ...b, __y: y } as YBlock;
      y += b.h;
      return out;
    });
  });
}

/* -------------------------------------------------------------- watermark */

function Watermark({ text }: { text: string }) {
  if (!text) return null;
  const size = Math.min(110, 640 / Math.max(4, text.length * 0.52));
  return (
    <div aria-hidden style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute", left: "50%", top: "50%",
          transform: "translate(-50%, -50%) rotate(-45deg)",
          fontFamily: '"Carlito",Calibri,"Liberation Sans",Arial,sans-serif',
          fontWeight: 700, fontSize: `${size}pt`, color: "#8c8c8c", opacity: 0.15, whiteSpace: "nowrap",
        }}
      >
        {text}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- page shell */

function PageShell({
  pageNum,
  scale,
  onVisible,
  bodyFamily: fam,
  children,
}: {
  pageNum: number;
  scale: number;
  onVisible: (n: number) => void;
  /** Paper studio body face — inherited by every PP_SERIF element below */
  bodyFamily?: string;
  children: React.ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    /* the pages live inside nested flex + a scrollable <main>; observing
     * against the viewport makes ancestors' scrollport clipping swallow
     * the margin — observe the real scroll host instead. HTML pages are
     * cheap (pure CSS), so every page renders up front; the IO only
     * tracks the current page for the toolbar counter. */
    let node: HTMLElement | null = el.parentElement;
    let root: HTMLElement | null = null;
    while (node) {
      const style = getComputedStyle(node);
      if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) {
        root = node;
        break;
      }
      node = node.parentElement;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && e.intersectionRatio > 0.5) onVisible(pageNum);
        }
      },
      { root, rootMargin: "0px 0px", threshold: [0, 0.5] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [pageNum, onVisible]);
  return (
    <div
      ref={wrapRef}
      style={{
        width: `${PAGE_W * scale}pt`,
        height: `${PAGE_H * scale}pt`,
        overflow: "hidden",
        position: "relative",
        boxShadow: "0 0 0 1px rgba(19,26,36,0.10), 0 6px 22px -10px rgba(19,26,36,0.30)",
        background: "#fff",
        flexShrink: 0,
      }}
    >
      <div className="qpp-page" style={{ transform: `scale(${scale})`, transformOrigin: "0 0", contentVisibility: "auto", ...(fam ? { fontFamily: fam } : {}) }}>
        {children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ the canvas */

interface PaperCanvasProps {
  questions: Question[];
  mode: PreviewMode;
  onModeChange: (m: PreviewMode) => void;
  active: boolean;
  org: string;
  wm: string;
  /** Paper studio — the live paper re-faces/re-furnishes exactly like the
   *  export engine (same defaults reproduce the authentic paper) */
  settings: PaperSettings;
  /** Controlled Live/PDF view — when provided the canvas hides its own
   *  Live/PDF segment (the pane header owns it) and just follows. */
  subView?: "live" | "pdf";
  onSubViewChange?: (v: "live" | "pdf") => void;
}

export function PaperCanvas({ questions, mode, onModeChange, active, org, wm, settings, subView: subViewProp, onSubViewChange }: PaperCanvasProps) {
  const [subViewState, setSubViewState] = useState<"live" | "pdf">("live");
  const subView = subViewProp ?? subViewState;
  const setSubView = onSubViewChange ?? setSubViewState;
  const [containerW, setContainerW] = useState(0);
  /* the paper defaults to Fit — the page always fills the column; 100/150/200
   * are there when a reader wants the printed size back */
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  /* measurements are KEYED to the plan they measured — stale heights are
   * ignored (never nulled), which removes the reset/measure race entirely:
   * the layout-effect's setMeasured can never be overwritten */
  const [qpMeasured, setQpMeasured] = useState<{ key: string; hs: number[] } | null>(null);
  const [flowMeasured, setFlowMeasured] = useState<{ key: string; hs: number[] } | null>(null);
  const [rowMeasured, setRowMeasured] = useState<{ key: string; hs: number[] } | null>(null);
  const [figDims, setFigDims] = useState<Map<string, { w: number; h: number }>>(new Map());
  const ids = useMemo(() => questions.map((q) => q.questionId), [questions]);
  const idsKey = ids.join(",");

  /* The live view mounts/unmounts on every Live⇄PDF flip, so a plain mount
   * effect would measure ONCE and then keep observing a DETACHED node — the
   * "paper shrinks after switching views and never recovers" bug. A ref
   * callback re-runs for each remount: measure synchronously, then pin the
   * ResizeObserver to the CURRENT node so fit always tracks the real width. */
  const roRef = useRef<ResizeObserver | null>(null);
  const attachContainer = useCallback((el: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    roRef.current = null;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) setContainerW(e.contentRect.width);
    });
    ro.observe(el);
    roRef.current = ro;
    setContainerW(el.getBoundingClientRect().width);
  }, []);

  /* reset measurement whenever the paper content changes — replaced by the
   * keyed measurements above: no reset effect, no race. */

  /* probe MS figure natural sizes (a handful of crops in the whole bank) */
  const msImagePaths = useMemo(() => {
    const paths: string[] = [];
    if (mode !== "ms") return paths;
    for (const q of questions) {
      for (const row of q.ms?.rows ?? []) {
        for (const mp of row.markingPoints ?? []) if (mp.image) paths.push(mp.image);
      }
    }
    return [...new Set(paths)];
  }, [mode, questions]);

  useEffect(() => {
    if (!msImagePaths.length) return;
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        msImagePaths.map((p) => new Promise<[string, { w: number; h: number }] | null>((res) => {
          const img = new Image();
          img.onload = () => res([p, { w: img.naturalWidth, h: img.naturalHeight }]);
          img.onerror = () => res(null);
          img.src = p;
        })),
      );
      if (cancelled) return;
      const map = new Map<string, { w: number; h: number }>();
      for (const e of entries) if (e) map.set(e[0], e[1]);
      setFigDims(map);
    })();
    return () => { cancelled = true; };
  }, [msImagePaths]);

  /* probe option-figure checkbox rows (scanner bars) — same clusters the
   * engine's sharp-based optionRowFracs finds, read client-side via canvas */
  const qpOptFigPaths = useMemo(() => {
    if (mode !== "qp") return [];
    const paths: string[] = [];
    for (const q of questions) {
      if (q.optionsFigure && (q.options?.length ?? 4) !== 4) paths.push(q.optionsFigure.path);
    }
    return [...new Set(paths)];
  }, [mode, questions]);
  const [optFracs, setOptFracs] = useState<Map<string, number[]>>(new Map());

  useEffect(() => {
    if (!qpOptFigPaths.length) {
      setOptFracs((m) => (m.size ? new Map() : m));
      return;
    }
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(qpOptFigPaths.map((p) => new Promise<[string, number[]] | null>((res) => {
        const img = new Image();
        img.onload = () => {
          const fr = optionRowFracsCanvas(img);
          res(fr ? [p, fr] : null);
        };
        img.onerror = () => res(null);
        img.src = p;
      })));
      if (cancelled) return;
      const map = new Map<string, number[]>();
      for (const e of entries) if (e && e[1]) map.set(e[0], e[1]);
      setOptFracs(map);
    })();
    return () => { cancelled = true; };
  }, [qpOptFigPaths]);

  /* QP plan + measure items — only blocks WITHOUT a cached height are
     * measured (each item carries its BLOCK index for the mapping back) */
  const qpPlan = useMemo(() => {
    if (mode !== "qp" || !questions.length) return null;
    const { blocks } = planQpSections(questions, optFracs, settings);
    const face = settings.fontFace;
    const items = blocks
      .map((b, i) => ({ b, i }))
      .filter(({ b }) => MEASURED_KINDS.has(b.kind) && cachedHeight(b, face) === undefined)
      .map(({ b, i }) => {
        const geom = blockGeom(b);
        return {
          key: `b-${i}`,
          bi: i,
          node: (
            <div style={{ position: "relative", left: `${geom.left}pt`, width: `${geom.width}pt` }}>
              <BlockContent b={b} />
            </div>
          ),
        };
      });
    return { blocks, items };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, questions, optFracs, settings.fontFace, settings.sectionTotals]);

  /* MS plan (rows + flow items) — the engine's front matter is THREE flow
   * sections, each starting a fresh page: About (+date/copyright) stands
   * alone, then guidance + notes flow together. Mirroring the section starts
   * keeps the live paper's page breaks identical to the exported PDF. */
  const msPlan = useMemo(() => {
    if (mode !== "ms" || !questions.length) return null;
    const numbering = paperNumbering(questions);
    const rows = planMsRows(questions, numbering, figDims);
    const dateLabel = new Date().toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "Asia/Dhaka" });
    const aboutFlow: FlowItem[] = [
      ...ABOUT_ITEMS,
      { kind: "p", text: dateLabel },
      ...(org ? [{ kind: "p" as const, text: org }] : []),
      { kind: "p", text: "All the material in this publication is copyright" },
      { kind: "p", text: "Questions \u00a9 Pearson Education Ltd" },
    ];
    const flowSections = [aboutFlow, GUIDANCE_ITEMS];
    const flowItems = flowSections.flat();
    return { rows, flowItems, flowSections };
  }, [mode, questions, figDims, org]);

  /* measurement identity: plan content + branding + paper settings + (for MS)
   * probed figure dims + (for QP) probed option-figure rows — measurements
   * made for one key are simply ignored under another */
  const figStamp = useMemo(() => [...figDims.keys()].sort().join("."), [figDims]);
  const optFigStamp = useMemo(() => [...optFracs.keys()].sort().join("."), [optFracs]);
  const settingsKey = useMemo(() => JSON.stringify(settings), [settings]);
  const planKey = `${idsKey}|${mode}|${org}|${wm}|${settingsKey}|${figStamp}|${optFigStamp}`;

  const onQpHeights = useCallback(
    (hs: number[]) => {
      if (!qpPlan) return;
      /* store into the persistent cache; pagination reads cached heights
       * directly, so picking a question only measures ITS blocks. Zeros are
       * evicted (never cached) — a no-layout read must not poison the tape. */
      qpPlan.items.forEach((it, idx) => {
        const b = qpPlan.blocks[it.bi];
        const ck = blockCacheKey(b, settings.fontFace);
        if (!ck) return;
        const h = hs[idx] ?? 0;
        if (h > 0) heightCache.set(ck, h);
        else heightCache.delete(ck);
      });
      setQpMeasured({ key: planKey, hs: [] });
    },
    [qpPlan, planKey],
  );

  /* QP pages: resolve heights (cache first), paginate, cursor the y positions.
   * When every block is cached (a re-pick of known questions) no measure
   * pass is needed — the paper composes straight from the cache. */
  const qpPages = useMemo(() => {
    if (mode !== "qp" || !qpPlan) return null;
    if (qpPlan.items.length > 0 && (!qpMeasured || qpMeasured.key !== planKey)) return null;
    const face = settings.fontFace;
    const resolved = qpPlan.blocks.map((b) => {
      if (!MEASURED_KINDS.has(b.kind)) return { ...b, h: (b as Block & { h: number }).h } as ResolvedBlock;
      const h = cachedHeight(b, face) ?? 14;
      return { ...b, h } as ResolvedBlock;
    });
    return withY(paginateBlocks(resolved, LIMIT - TOP_FIRST));
  }, [mode, qpPlan, qpMeasured, planKey]);

  /* MS flow chunking (mirrors msFlow: each SECTION starts a fresh page;
   * within a section, break at 788 like the engine) */
  const msFlowPages = useMemo(() => {
    if (mode !== "ms" || !msPlan || !flowMeasured || flowMeasured.key !== planKey) return null;
    const flowHeights = flowMeasured.hs;
    const pages: Array<Array<{ item: FlowItem; h: number }>> = [];
    const budget = 788 - 75;
    let idx = 0;
    for (const section of msPlan.flowSections) {
      let cur: Array<{ item: FlowItem; h: number }> = [];
      let used = 0;
      for (const item of section) {
        const h = flowHeights[idx] && flowHeights[idx] > 0 ? flowHeights[idx] : 14;
        idx++;
        if (used + h > budget && cur.length) { pages.push(cur); cur = []; used = 0; }
        cur.push({ item, h });
        used += h;
      }
      if (cur.length) pages.push(cur); // section end → the next one starts fresh
    }
    return pages;
  }, [mode, msPlan, flowMeasured, planKey]);

  /* MS table pagination (mirrors renderMsTables: header keeps with its first row) */
  const msTablePages = useMemo(() => {
    if (mode !== "ms" || !msPlan || !rowMeasured || rowMeasured.key !== planKey) return null;
    const rowHeights = rowMeasured.hs;
    const resolved = msPlan.rows.map((r, i) => ({
      ...r,
      h: r.kind === "header" || r.kind === "totalRow"
        ? (r as MsRow & { h: number }).h
        : rowHeights[i] && rowHeights[i] > 0 ? rowHeights[i] : 30,
    })) as Array<MsRow & { h: number }>;
    const pages: Array<Array<MsRow & { h: number }>> = [];
    let cur: Array<MsRow & { h: number }> = [];
    let y = MS_W.top;
    for (let i = 0; i < resolved.length; i++) {
      const row = resolved[i];
      const g = row.tbl === "mcq" ? MS_MCQ : MS_W;
      if (row.kind === "header") {
        const nextRow = resolved[i + 1];
        const lookahead = (nextRow?.h ?? 0) + g.hdrH + 60;
        if (y + row.h + lookahead > g.limit) { pages.push(cur); cur = []; y = MS_W.top; }
      } else if (y + row.h > MS_W.limit) {
        pages.push(cur); cur = []; y = MS_W.top;
      }
      cur.push(row);
      y += row.h;
    }
    if (cur.length) pages.push(cur);
    return pages;
  }, [mode, msPlan, rowMeasured, planKey]);

  const meta = useMemo(
    () => activePaperMeta(questions.map((q) => q.paperCode).filter(Boolean) as string[]),
    [questions],
  );
  const formulaSheetId = REG.papers[meta.paperCode]?.formulaSheet ?? null;
  const formulaSheet = settings.formulaSheet ? formulaSheetId : null;
  const fxPages = useMemo(
    () => (formulaSheet ? planFormulaPages(FORMULA_SHEETS[formulaSheet]) : []),
    [formulaSheet],
  );

  /* page budget mirrors the engine: cover (unless coverless) + content +
   * extra working pages + formula sheet */
  const noCover = settings.coverStyle === "none";
  const computedTotal = mode === "qp"
    ? qpPages
      ? (noCover ? 0 : 1) + qpPages.length + settings.extraPages + (formulaSheet ? planFormulaPages(FORMULA_SHEETS[formulaSheet]).length : 0)
      : 0
    : msFlowPages && msTablePages ? 1 + msFlowPages.length + msTablePages.length : 0;
  useEffect(() => {
    if (computedTotal) setTotalPages(computedTotal);
  }, [computedTotal]);

  /* CSS 1pt = 4/3px (96dpi): the page box is styled in pt, so "fit" must
   * divide the container's px width by the page's CSS-px width */
  const scale = useMemo(
    () => (zoom === "fit" ? Math.max(0.3, containerW / (PAGE_W * (4 / 3))) : zoom),
    [zoom, containerW],
  );

  const url = useMemo(() => {
    if (!idsKey) return null;
    const qs = new URLSearchParams({ ids: idsKey, mode });
    if (org) qs.set("org", org);
    if (wm) qs.set("wm", wm);
    qs.set("ps", settingsKey);
    return `/api/export?${qs.toString()}`;
  }, [idsKey, mode, org, wm, settingsKey]);

  const ready = mode === "qp" ? !!qpPages : !!(msFlowPages && msTablePages);

  /* Keep the LAST GOOD pages on screen while a re-compose runs (a question
   * was picked, a setting changed): the paper never collapses to a spinner,
   * so the scroll host never clamps — picking a question used to fling the
   * reader back to the front page. A quiet "updating" chip covers the gap. */
  const lastQpRef = useRef<YBlock[][] | null>(null);
  const lastMsRef = useRef<{ flow: Array<Array<{ item: FlowItem; h: number }>>; table: Array<Array<MsRow & { h: number }>> } | null>(null);
  useEffect(() => {
    if (qpPages) lastQpRef.current = qpPages;
  }, [qpPages]);
  useEffect(() => {
    if (msFlowPages && msTablePages) lastMsRef.current = { flow: msFlowPages, table: msTablePages };
  }, [msFlowPages, msTablePages]);
  const qpShown = qpPages ?? lastQpRef.current;
  const msShown = msFlowPages && msTablePages ? { flow: msFlowPages, table: msTablePages } : lastMsRef.current;
  const updating = !!questions.length && !ready && (mode === "qp" ? !!qpShown : !!msShown);

  /* ---------------------------------------------------------------- render */

  if (subView === "pdf") {
    return (
      <div className="flex flex-col min-h-0">
          {!subViewProp && (
          <div className="px-1 py-2.5 flex items-center gap-2 flex-wrap">
            <div className="flex items-center rounded-lg border border-q-line bg-q-panel p-0.5 q-shadow-sm">
              {(["live", "pdf"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setSubView(k)}
                  aria-pressed={subView === k}
                  className={`px-3 py-1.5 rounded-md text-[12px] font-medium transition-all ${
                    subView === k ? "q-on" : "text-q-muted hover:text-q-ink"
                  }`}
                >
                  {k === "live" ? "Live paper" : "True PDF"}
                </button>
              ))}
            </div>
            <span className="q-tag text-q-faint">the exported PDF, rendered by the engine</span>
          </div>
          )}
        <PdfPreview ids={ids} mode={mode} onModeChange={onModeChange} active={active} org={org} wm={wm} settingsKey={settingsKey} />
      </div>
    );
  }

  return (
    <BodyFaceCtx.Provider value={settings.fontFace}>
    <div ref={attachContainer} className="flex flex-col min-h-0">
      {/* the measuring layer — one hidden layout pass per paper change */}
      {mode === "qp" && qpPlan && qpPlan.items.length > 0 && qpMeasured?.key !== planKey && (
        <MeasureLayer items={qpPlan.items} onHeights={onQpHeights} />
      )}
      {mode === "ms" && msPlan && flowMeasured?.key !== planKey && (
        <MeasureLayer
          items={msPlan.flowItems.map((item, i) => ({
            key: `f-${i}`,
            node: <div style={{ width: "523pt" }}><FlowItemView item={item} /></div>,
          }))}
          onHeights={(hs: number[]) => setFlowMeasured({ key: planKey, hs })}
        />
      )}
      {mode === "ms" && msPlan && flowMeasured?.key === planKey && rowMeasured?.key !== planKey && (
        <MeasureLayer
          items={msPlan.rows.map((r, i) => ({
            key: `r-${i}`,
            node: <div style={{ width: `${MS_W.x1 - MS_W.x0}pt` }}><MsRowView row={r} /></div>,
          }))}
          onHeights={(hs: number[]) => setRowMeasured({ key: planKey, hs })}
        />
      )}

      {/* toolbar — the classic reader chrome: document tabs, the page pill,
          and the zoom row. Sticky with the soft blur band it always had. */}
      <div className="sticky top-0 z-10 bg-q-bg/90 backdrop-blur-md border-b border-q-line/70 -mx-1 px-1">
        <div className="py-2.5 flex items-center gap-2 flex-wrap">
          <div className="flex items-center rounded-lg border border-q-line bg-q-panel p-0.5 q-shadow-sm">
            {(["qp", "ms"] as const).map((m) => (
              <button
                key={m}
                onClick={() => onModeChange(m)}
                aria-pressed={mode === m}
                className={`px-3 py-1.5 rounded-md text-[12px] font-medium transition-all ${
                  mode === m ? "bg-q-accent text-q-accentfg shadow-sm" : "text-q-muted hover:text-q-ink"
                }`}
              >
                {m === "qp" ? "Question paper" : "Mark scheme"}
              </button>
            ))}
          </div>

          {!subViewProp && (
            <div className="flex items-center rounded-lg border border-q-line bg-q-panel p-0.5 q-shadow-sm">
              {(["live", "pdf"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setSubView(k)}
                  title={k === "live" ? "The paper, rendered instantly from your draft" : "The exported PDF, byte-for-byte"}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-medium transition-all ${
                    subView === k ? "bg-q-accent text-q-accentfg shadow-sm" : "text-q-muted hover:text-q-ink"
                  }`}
                >
                  {k === "live" ? <Eye size={12} /> : <FileText size={12} />}
                  {k === "live" ? "Live" : "PDF"}
                </button>
              ))}
            </div>
          )}

          <div className="flex-1" />

          {updating && (
            <span className="q-tag flex items-center gap-1.5 text-q-accent">
              <Loader2 size={11} className="animate-spin" /> updating…
            </span>
          )}
          {!updating && ready && questions.length > 0 && (
            <span className="q-tag text-q-muted border border-q-line bg-q-panel rounded-full px-2.5 py-1 tabular-nums">
              {currentPage} <span className="text-q-faint">/ {totalPages || 1} pages</span>
            </span>
          )}
          {!updating && !ready && questions.length > 0 && (
            <span className="q-tag flex items-center gap-1.5 text-q-accent">
              <Loader2 size={11} className="animate-spin" /> composing…
            </span>
          )}

          <div className="flex items-center rounded-lg border border-q-line bg-q-panel p-0.5">
            {ZOOMS.map((z) => (
              <button
                key={String(z.key)}
                onClick={() => setZoom(z.key)}
                aria-pressed={zoom === z.key}
                title={z.key === "fit" ? "Fit the page to the column" : "Printed size"}
                className={`px-2.5 py-1.5 rounded-md text-[12px] font-medium transition-all ${
                  zoom === z.key ? "bg-q-accentsoft text-q-accent" : "text-q-muted hover:text-q-ink"
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>

          {url && (
            <button
              onClick={() => window.open(url, "_blank")}
              title="Open the exported PDF in a new tab"
              className="p-2 rounded-lg border border-q-line bg-q-panel text-q-muted hover:text-q-ink transition-colors"
            >
              <Maximize2 size={13} />
            </button>
          )}
        </div>
      </div>

      {/* pages */}
      <div className="flex-1 min-h-0 pt-4 pb-10 flex justify-center overflow-y-auto q-scroll">
        {!questions.length ? (
          <div className="q-panel rounded-xl px-6 py-12 text-center mt-4 self-start q-shadow-sm q-fade-in w-full max-w-[420px]">
            <div className="mx-auto w-11 h-11 rounded-full bg-q-accentsoft border border-q-accent/20 flex items-center justify-center mb-3.5">
              <Eye size={18} className="text-q-accent" />
            </div>
            <div className="text-[15px] font-medium text-q-ink">Nothing to preview yet</div>
            <div className="q-tag text-q-faint mt-2 leading-relaxed">
              Pick questions in the workbench — they appear here instantly.
            </div>
          </div>
        ) : !(mode === "qp" ? !!qpShown : !!msShown) ? (
          <div className="q-tag text-q-faint flex items-center gap-2 pt-8">
            <Loader2 size={12} className="animate-spin text-q-muted" /> composing the paper…
          </div>
        ) : (
          <div className={zoom === "fit" ? "flex flex-col items-center gap-5" : "flex flex-col items-start gap-5 q-scroll px-1"}>
            {mode === "qp" && qpShown && (
              <QpLivePages
                questions={questions}
                org={org}
                wm={wm}
                settings={settings}
                pages={qpShown}
                formulaSheetId={formulaSheetId}
                scale={scale}
                onVisible={setCurrentPage}
              />
            )}
            {mode === "ms" && msShown && msPlan && (
              <MsLivePages
                questions={questions}
                org={org}
                wm={wm}
                settings={settings}
                flowPages={msShown.flow}
                tablePages={msShown.table}
                scale={scale}
                onVisible={setCurrentPage}
              />
            )}
          </div>
        )}
      </div>
    </div>
    </BodyFaceCtx.Provider>
  );
}

/* ------------------------------------------------------ live page renderers */

function QpLivePages({
  questions,
  org,
  wm,
  settings,
  pages,
  formulaSheetId,
  scale,
  onVisible,
}: {
  questions: Question[];
  org: string;
  wm: string;
  settings: PaperSettings;
  pages: YBlock[][];
  formulaSheetId: string | null;
  scale: number;
  onVisible: (n: number) => void;
}) {
  const meta = useMemo(() => activePaperMeta(questions.map((q) => q.paperCode).filter(Boolean) as string[]), [questions]);
  const pub = pubCodeOf(meta.paperCode);
  const formulaSheet = settings.formulaSheet ? formulaSheetId : null;
  const fxPages = useMemo(
    () => (formulaSheet ? planFormulaPages(FORMULA_SHEETS[formulaSheet]) : []),
    [formulaSheet],
  );
  const totalMarks = useMemo(() => questions.reduce((a, q) => a + q.totalMarks, 0), [questions]);
  const noCover = settings.coverStyle === "none";
  const chrome = settings.examChrome;
  const firstContentPage = noCover ? 1 : 2;   // printed page number of content page 0
  const totalPages = (noCover ? 0 : 1) + pages.length + settings.extraPages + fxPages.length;

  return (
    <>
      {!noCover && (
        <PageShell pageNum={1} scale={scale} onVisible={onVisible} bodyFamily={settings.fontFace}>
          {settings.coverStyle === "clean" ? (
            <CleanCoverQP meta={meta} totalMarks={totalMarks} orgName={org} settings={settings} />
          ) : (
            <CoverQP meta={meta} totalMarks={totalMarks} orgName={org} settings={settings} formulaSheetId={formulaSheetId} />
          )}
          <Watermark text={wm} />
        </PageShell>
      )}
      {pages.map((page, pi) => {
        /* scanner bars ride every MCQ option baseline on THIS page (engine
         * decorateQPPage): option k of an opts block at __y+19+k·OPT_PITCH,
         * figure-option rows via the probed fracs of the crop */
        const optRows: number[] = [];
        for (const b of page) {
          if (b.kind === "opts") {
            for (let k = 0; k < b.options.length; k++) optRows.push(b.__y + 19 + k * OPT_PITCH);
          } else if (b.kind === "optsFig") {
            for (const fr of b.optFracs ?? []) optRows.push(b.__y + 5 + fr * b.dh + 0.3);
          }
        }
        const pn = firstContentPage + pi;
        return (
          <PageShell key={`qp-${pi}`} pageNum={pn} scale={scale} onVisible={onVisible} bodyFamily={settings.fontFace}>
            <QPPageChrome pageNum={pn} totalPages={totalPages} isFormula={false} optRows={optRows} chrome={chrome} pub={pub} />
            {page.map((b, bi) => {
              const geom = blockGeom(b as Block);
              return (
                <div key={bi} style={{ position: "absolute", left: `${geom.left}pt`, top: `${b.__y}pt`, width: `${geom.width}pt` }}>
                  <BlockContent b={b as Block} />
                </div>
              );
            })}
            <Watermark text={wm} />
          </PageShell>
        );
      })}
      {/* Paper studio: additional working pages — before the formula sheet */}
      {Array.from({ length: settings.extraPages }, (_, k) => {
        const pn = firstContentPage + pages.length + k;
        return (
          <PageShell key={`extra-${k}`} pageNum={pn} scale={scale} onVisible={onVisible} bodyFamily={settings.fontFace}>
            <QPPageChrome pageNum={pn} totalPages={totalPages} isFormula={false} chrome={chrome} pub={pub} />
            <div
              style={{
                ...PP_CAR, position: "absolute", left: 0, right: 0, top: `${70.5 - 8.5 * 0.36}pt`,
                fontSize: "8.5pt", lineHeight: 0, fontWeight: 700, letterSpacing: "1.8pt", color: STRIP_C, textAlign: "center",
              }}
            >
              ADDITIONAL SPACE FOR WORKING
            </div>
            <Watermark text={wm} />
          </PageShell>
        );
      })}
      {fxPages.map((idxs, pi) => {
        const pn = firstContentPage + pages.length + settings.extraPages + pi;
        return (
          <PageShell key={`fx-${pi}`} pageNum={pn} scale={scale} onVisible={onVisible} bodyFamily={settings.fontFace}>
            <QPPageChrome pageNum={pn} totalPages={totalPages} isFormula chrome={chrome} pub={pub} />
            <FormulaPageContent rows={FORMULA_SHEETS[formulaSheet!]} idxs={idxs} isFirst={pi === 0} />
            <Watermark text={wm} />
          </PageShell>
        );
      })}
    </>
  );
}

function MsLivePages({
  questions,
  org,
  wm,
  settings,
  flowPages,
  tablePages,
  scale,
  onVisible,
}: {
  questions: Question[];
  org: string;
  wm: string;
  settings: PaperSettings;
  flowPages: Array<Array<{ item: FlowItem; h: number }>>;
  tablePages: Array<Array<MsRow & { h: number }>>;
  scale: number;
  onVisible: (n: number) => void;
}) {
  const meta = useMemo(() => activePaperMeta(questions.map((q) => q.paperCode).filter(Boolean) as string[]), [questions]);
  const dateLabel = useMemo(
    () => new Date().toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "Asia/Dhaka" }),
    [],
  );

  return (
    <>
      <PageShell pageNum={1} scale={scale} onVisible={onVisible} bodyFamily={settings.fontFace}>
        <CoverMS meta={meta} dateLabel={dateLabel} orgName={org} settings={settings} />
        <Watermark text={wm} />
      </PageShell>
      {flowPages.map((items, pi) => (
        <PageShell key={`msf-${pi}`} pageNum={2 + pi} scale={scale} onVisible={onVisible} bodyFamily={settings.fontFace}>
          <div style={{ position: "absolute", left: "36pt", top: "75pt", width: "523pt" }}>
            {items.map(({ item }, i) => <FlowItemView key={i} item={item} />)}
          </div>
          <Watermark text={wm} />
        </PageShell>
      ))}
      {tablePages.map((page, pi) => (
        <PageShell key={`mst-${pi}`} pageNum={2 + flowPages.length + pi} scale={scale} onVisible={onVisible} bodyFamily={settings.fontFace}>
          <div style={{ position: "absolute", left: `${MS_W.x0}pt`, top: `${MS_W.top}pt`, width: `${MS_W.x1 - MS_W.x0}pt` }}>
            {page.map((r, ri) => (
              <div key={ri}>
                <MsRowView row={r} />
              </div>
            ))}
          </div>
          <Watermark text={wm} />
        </PageShell>
      ))}
    </>
  );
}
