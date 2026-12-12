"use client";

/**
 * qp-render.tsx — renders the QP of the live HTML paper.
 *
 * Structure mirrors src/lib/pdf.ts draw-for-draw: block content components
 * (the same Block sequence qp-plan produces), the page furniture
 * (decorateQPPage: frame, "DO NOT WRITE" strip, binding bars, crop marks,
 * Code 39 footer), the Quanta cover (drawCoverQp) and the formula sheet
 * (drawFormulaPages). All geometry comes from paper-layout.ts so the HTML
 * paper and the exported PDF sit on identical coordinates.
 */

import { memo, createContext, useContext } from "react";
import {
  PAGE_W, PAGE_H, FRAME, NUM_X, RIGHT, TEXT_RIGHT, STEM_TEXT_X, DOT_X0, DOT_X1,
  LH, BODY, OPT_LETTER_X, OPT_TEXT_X, OPT_BOX_X, OPT_PITCH, ROW, TOP_FIRST, LIMIT,
  STRIP_BAND, BAR_H, BAR_Y, RULE_X0, RULE_X1, CREDIT_RISE, CREDIT_RIGHT,
  BARS_Y, BARS_H, BARS_DIGIT_BASE, BARS_DIGIT_SIZE, COVER_BARS_Y, COVER_BARS_H,
  COVER_DIGIT_BASE, COVER_DIGIT_SIZE, PUB_CODE, c39Runs,
  INK, FRAME_C, STRIP_C, RULE_C, BOXFILL, BLACK, LATTICE_C,
  ACCENT, ACCENT_SOFT, CHIP_FILL, LINE_SOFT, MUTED_C,
  COVER_INSTR, COVER_ADVICE, coverInfoRows, minutesLabel,
  FX_CONST, FX_UNIT1, NOTE_X,
  DOT_ADV, BODY_BASELINE, baselineOffset, baselineZero,
  CARLITO_METRICS,
} from "@/lib/paper-layout";
import { pubCodeOf, pageCodeOf } from "@/lib/paper-meta";
import { coverRuns, sanitize, tokenizeBold, type Run } from "@/lib/paper-text";
import type { PaperMeta } from "@/lib/paper-meta";
import { PAPER_ACCENTS, type PaperFontFace, type PaperSettings } from "@/lib/paper-settings";
import { FORMULA_SHEETS, fRowHeight, type FPart, type FRow } from "@/lib/formulae-data";
import { Runs } from "./rich";
import type { Block } from "./paper-blocks";

export const PP_SERIF = { color: INK } as const;
export const PP_CAR = { fontFamily: '"Carlito",Calibri,"Liberation Sans",Arial,sans-serif' } as const;
export const PP_SANS = { fontFamily: '"Liberation Sans",Arial,Helvetica,sans-serif' } as const;

/* Paper studio — the body face. PP_SERIF carries only the ink; the FACE
 * comes from BodyFaceCtx (provided by PaperCanvas around every page and the
 * measuring layer) so the live paper re-faces exactly like the export:
 * pdf.ts remaps its serif font keys, here CSS inheritance re-faces every
 * spread of PP_SERIF. Cover labels keep their own Carlito/Sans identity
 * in BOTH engines regardless of the face. */
export const BodyFaceCtx = createContext<PaperFontFace>("serif");

export function bodyFamily(face: PaperFontFace): string {
  switch (face) {
    case "sans": return '"Liberation Sans",Arial,Helvetica,sans-serif';
    case "carlito": return '"Carlito",Calibri,"Liberation Sans",Arial,sans-serif';
    default: return '"Liberation Serif","Times New Roman",Times,serif';
  }
}

/** the serif css string at a given size — used by canvas textWidth probes */
export function serifFontCss(face: PaperFontFace, size: number, weight = "", italic = false): string {
  const fam = face === "sans" ? '"Liberation Sans"' : face === "carlito" ? '"Carlito"' : '"Liberation Serif"';
  return `${italic ? "italic " : ""}${weight ? weight + " " : ""}${size}pt ${fam}`;
}

/** accent hex pair for the current Paper studio accent */
export function accentPairOf(settings: PaperSettings) {
  const a = PAPER_ACCENTS[settings.accent];
  return { accent: a.hex, accentSoft: a.soft };
}

/* ---------------------------------------------------------------- geometry */

/** page-coordinate box of a block — shared by the measure pass and the render */
export function blockGeom(b: Block): { left: number; width: number } {
  switch (b.kind) {
    case "secHead":
    case "instr":
    case "intro":
      return { left: 0, width: PAGE_W };
    case "qstem":
      return { left: NUM_X, width: TEXT_RIGHT - NUM_X };
    case "partFirst":
      return { left: b.labelX, width: TEXT_RIGHT - b.labelX };
    case "para":
      return { left: b.x, width: b.w };
    case "fig":
    case "optsFig":
      return { left: b.x, width: b.dw };
    case "opts":
      return { left: 0, width: TEXT_RIGHT };
    case "marks":
    case "qtotal":
    case "secTotal":
      return { left: 0, width: RIGHT };
    case "answer":
      return { left: DOT_X0, width: DOT_X1 - DOT_X0 };
    default:
      return { left: 0, width: PAGE_W };
  }
}

/* ------------------------------------------------------------ block bodies */

function FigImg({ path, dw, dh, credit, vec }: { path: string; dw: number; dh: number; credit?: string; vec?: boolean }) {
  if (vec) {
    // scaled-drawing lattice redrawn as vector hairlines (pdf.ts vecgrid)
    return <VecGrid path={path} />;
  }
  return (
    <>
      {/* figs are 2.6px/pt crops — drawn at their rect-faithful pt size */}
      <img src={path} alt="" style={{ display: "block", width: `${dw}pt`, height: `${dh}pt` }} draggable={false} />
      {credit && (
        // engine: baseline CREDIT_RISE − 2 below the image bottom; the line box
        // eats baselineOffset(15,10) before the glyphs — pad exactly that much
        <div
          style={{
            ...PP_SERIF, fontSize: "10pt", lineHeight: "15pt", textAlign: "right",
            width: `${CREDIT_RIGHT - DOT_X0}pt`, marginTop: `${CREDIT_RISE - 2 - baselineOffset(15, 10)}pt`,
            maxWidth: "none",
          }}
        >
          {credit}
        </div>
      )}
    </>
  );
}

function VecGrid({ path }: { path: string }) {
  // only the 2024-oct Q11 lattice exists in the engine; hard spec mirrors it
  const cols = 50, rows = 70, pitch = 5.67;
  const lines: Array<{ x1: number; y1: number; x2: number; y2: number; w: number }> = [];
  for (let c = 0; c <= cols; c++) {
    const w = c === 0 || c === cols ? 1.5 : c % 5 === 0 ? 1.0 : 0.5;
    lines.push({ x1: c * pitch, y1: 0, x2: c * pitch, y2: rows * pitch, w });
  }
  for (let r = 0; r <= rows; r++) {
    const w = r === 0 || r === rows ? 1.5 : r % 5 === 0 ? 1.0 : 0.5;
    lines.push({ x1: 0, y1: r * pitch, x2: cols * pitch, y2: r * pitch, w });
  }
  return (
    <svg width={`${cols * pitch}pt`} height={`${rows * pitch}pt`} viewBox={`0 0 ${cols * pitch} ${rows * pitch}`} aria-hidden data-path={path}>
      {lines.map((l, i) => (
        <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} strokeWidth={l.w} stroke="#bdbdbe" />
      ))}
    </svg>
  );
}

/** text width via canvas (the engine's widthOfTextAtSize twin — same TTF, same advances) */
const textWidthCache = new Map<string, number>();
export function textWidth(text: string, cssFont: string): number {
  const key = `${cssFont}|${text}`;
  let w = textWidthCache.get(key);
  if (w == null) {
    w = 0;
    try {
      const c = document.createElement("canvas").getContext("2d");
      if (c) {
        c.font = cssFont;
        w = c.measureText(text).width * 0.75;
      }
    } catch { /* non-browser */ }
    textWidthCache.set(key, w);
  }
  return w;
}

/** unit width at BODY size — the engine uses pdf-lib widthOfTextAtSize; the
 *  browser measures the same TTF via canvas (identical advances). Face-aware
 *  (Paper studio): the cache keys carry the face. */
const unitWidthCache = new Map<string, number>();
function unitWidth(u: string, face: PaperFontFace = "serif"): number {
  const key = `${face}|${u}`;
  let w = unitWidthCache.get(key);
  if (w == null) {
    w = textWidth(u, serifFontCss(face, BODY));
    unitWidthCache.set(key, w);
  }
  return w;
}

/** the period glyph's real advance at the dot size (5.4pt serif), measured
 *  per body face — the engine draws the dots with its serif keys, so the
 *  Paper studio's face choice re-faces the rows identically here. */
const dotAdvCache = new Map<PaperFontFace, number>();
function dotGlyphAdvance(face: PaperFontFace = "serif"): number {
  let adv = dotAdvCache.get(face);
  if (adv == null) {
    adv = textWidth(".", serifFontCss(face, 5.4)) || (230 / 2048) * 5.4;
    dotAdvCache.set(face, adv);
  }
  return adv;
}

/* the first canvas measurement can run before the @font-face faces finish
 * loading (the fallback serif is metric-compatible, so the numbers barely
 * move — but remeasure anyway once the real fonts are in). */
if (typeof document !== "undefined" && typeof (document as any).fonts?.ready?.then === "function") {
  (document as any).fonts.ready.then(() => {
    textWidthCache.clear();
    dotAdvCache.clear();
    unitWidthCache.clear();
  });
}

/** answer-space rows, rebuilt glyph-exact from pdf.ts drawDots + case "answer":
 *  bare rows carry floor((DOT_X1−DOT_X0)/2.1) period glyphs at a 2.1pt pitch;
 *  label rows put label + unit ON the row baseline with dots only BETWEEN them
 *  (engine: drawDots(lx+lw+2.6, …)) — the line never runs through the text.
 *  Both labels are right-anchored at RIGHT−60.9 (the real booklets end every
 *  result label at 449.3), which equals the engine's lx+lw for every label in
 *  the bank (the max(b.x+16,…) branch never wins). */
function AnswerRows({ labels, extra, padTop, blank }: { labels: Array<{ label: string; unit: string; left?: boolean }>; extra: number; padTop: number; blank?: boolean }) {
  const face = useContext(BodyFaceCtx);
  const total = labels.length + extra;
  const rows: Array<{ label?: { label: string; unit: string; left?: boolean } }> = [];
  for (let i = 0; i < total; i++) rows.push(i >= extra ? { label: labels[i - extra] } : {});
  const bareDots = Math.floor((DOT_X1 - DOT_X0) / DOT_ADV);
  /* the engine spaces dots with a REAL Tc on the measured glyph advance;
   * the old hardcoded DOT_GLYPH_ADV drifted from the browser's actual
   * advance, and 243 dots × the error pushed the row PAST the frame. Measure
   * the advance the same way the text engine does, and clip the row so it
   * can never cross the right edge again. */
  const dotLS = DOT_ADV - dotGlyphAdvance(face);
  const dotsStyle = {
    position: "absolute", whiteSpace: "nowrap", lineHeight: 0,
    fontSize: "5.4pt", letterSpacing: `${dotLS}pt`, overflow: "hidden",
    /* the clip needs a real window: the span's line box is 0 tall
     * (lineHeight 0), so without an explicit height overflow:hidden would
     * clip the glyphs themselves away — 8px covers the 5.4pt ink */
    height: "8px", ...PP_SERIF,
  } as const;
  return (
    <div style={{ paddingTop: `${padTop}pt` }}>
      {rows.map((r, i) => {
        if (r.label) {
          if (r.label.left) {
            // D20 WORD labels ('Position A', 'Advantage'): LEFT-anchored at the
            // answer gutter (DOT_X0), dots from the label end to the right edge
            // (measured: 'Position A' x0=42.5 wph12-2021-jan p8, 'Advantage'
            // x0=42.4 wph01-2018-jan p11)
            const lw = textWidth(
              r.label.label.replace(/[_^]\{([^{}]*)\}/g, "$1"),
              serifFontCss(face, BODY),
            );
            const dots = Math.floor((DOT_X1 - (DOT_X0 + lw + 2.6)) / DOT_ADV);
            return (
              <div key={i} style={{ position: "relative", height: `${ROW}pt` }}>
                <div
                  style={{
                    ...PP_SERIF, position: "absolute", left: 0,
                    top: `${-baselineZero(BODY)}pt`, fontSize: `${BODY}pt`, lineHeight: 0, whiteSpace: "nowrap",
                  }}
                >
                  <Runs words={tokenizeBold(r.label.label, false)} />
                </div>
                <span
                  style={{
                    ...dotsStyle, left: `${lw + 2.6}pt`, right: 0,
                    top: `${-baselineZero(5.4)}pt`,
                  }}
                >
                  {".".repeat(Math.max(0, dots))}
                </span>
              </div>
            );
          }
          const uw = r.label.unit ? unitWidth(r.label.unit, face) : 0;
          const dots = Math.floor((DOT_X1 - (r.label.unit ? uw + 5 : 0) - (RIGHT - 60.9 + 2.6)) / DOT_ADV);
          return (
            <div key={i} style={{ position: "relative", height: `${ROW}pt` }}>
              <div
                style={{
                  ...PP_SERIF, position: "absolute", right: `${DOT_X1 - (RIGHT - 60.9)}pt`,
                  top: `${-baselineZero(BODY)}pt`, fontSize: `${BODY}pt`, lineHeight: 0, whiteSpace: "nowrap",
                }}
              >
                <Runs words={tokenizeBold(r.label.label, false)} />
              </div>
              <span
                style={{
                  ...dotsStyle, left: `${RIGHT - 60.9 + 2.6 - DOT_X0}pt`,
                  right: r.label.unit ? `${uw + 5}pt` : 0, top: `${-baselineZero(5.4)}pt`,
                }}
              >
                {".".repeat(dots)}
              </span>
              {r.label.unit && (
                <div style={{ ...PP_SERIF, position: "absolute", right: 0, top: `${-baselineZero(BODY)}pt`, fontSize: `${BODY}pt`, lineHeight: 0 }}>
                  {r.label.unit}
                </div>
              )}
            </div>
          );
        }
        return (
          <div key={i} style={{ position: "relative", height: `${ROW}pt` }}>
            {!blank && (
              <span style={{ ...dotsStyle, left: 0, right: 0, top: `${2.1 - baselineZero(5.4)}pt` }}>
                {".".repeat(bareDots)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** one block's content, un-positioned (the wrapper owns x/y) — used by the
 *  measuring pass AND the final page render so the two never diverge */
export function BlockContent({ b }: { b: Block }) {
  switch (b.kind) {
    case "secHead":
      // engine baselines: title at block top, sub +24 — pull each line box up
      // by its own half-leading+ascent so the glyphs land on those baselines
      return (
        <div style={PP_SERIF}>
          <div style={{ fontSize: "12pt", fontWeight: 700, textAlign: "center", lineHeight: `${24}pt`, transform: `translateY(${-baselineOffset(24, BODY)}pt)` }}>{b.title}</div>
          <div style={{ fontSize: "12pt", fontWeight: 700, textAlign: "center", lineHeight: `${20}pt`, transform: `translateY(${-baselineOffset(20, BODY)}pt)` }}>{b.sub}</div>
        </div>
      );
    case "instr":
      // engine: h = 4 (pad above) + lines*14 + 14.2 (tail to the next baseline,
      // the measured 28.2pt rhythm into Q1) — the pad-bottom carries that tail so
      // the measured height (the live paper paginates on measured heights)
      // equals the engine's planned h exactly. Real block: LEFT at 44.8, bold.
      return (
        <div style={{ ...PP_SERIF, fontSize: "12pt", fontWeight: 700 }}>
          <div style={{ marginLeft: "44.8pt", width: "508pt", lineHeight: "14pt", paddingTop: "4pt", paddingBottom: "14.2pt", transform: `translateY(${-BODY_BASELINE}pt)` }}>
            <Runs words={b.words} />
          </div>
        </div>
      );
    case "intro":
      return (
        <div style={{ ...PP_SERIF, fontSize: "12pt", fontWeight: 700, textAlign: "center" }}>
          <div style={{ maxWidth: `${TEXT_RIGHT - NUM_X}pt`, margin: "0 auto", lineHeight: "14pt", transform: `translateY(${-BODY_BASELINE}pt)` }}>
            <Runs words={b.words} />
          </div>
        </div>
      );
    case "qstem":
      return (
        <div style={{ ...PP_SERIF, position: "relative", fontSize: "12pt", lineHeight: "14pt", minHeight: "14pt", transform: `translateY(${-BODY_BASELINE}pt)` }}>
          <span style={{ position: "absolute", left: 0, top: 0, fontWeight: b.numBold ? 700 : 400 }}>{b.num}</span>
          <div style={{ marginLeft: `${b.x - NUM_X}pt`, paddingRight: `${TEXT_RIGHT - b.x - b.w}pt`, minHeight: "14pt" }}>
            <Runs words={b.words} />
          </div>
        </div>
      );
    case "partFirst":
      return (
        <div style={{ ...PP_SERIF, position: "relative", fontSize: "12pt", lineHeight: "14pt", paddingTop: `${b.padTop ?? 0}pt`, minHeight: "14pt", transform: `translateY(${-BODY_BASELINE}pt)` }}>
          <span style={{ position: "absolute", left: 0, top: `${b.padTop ?? 0}pt` }}>
            {/* QWC mark hangs in the gutter, right edge on the label tab —
                the booklet glues "*​(a)" with "(a)" still on the tab */}
            {b.qwcMark && (
              <span style={{ position: "absolute", right: "100%", top: 0 }}>*</span>
            )}
            {b.label}
          </span>
          <div style={{ marginLeft: `${b.x - b.labelX}pt`, width: `${b.w}pt`, minHeight: "14pt" }}>
            <Runs words={b.words} />
          </div>
        </div>
      );
    case "para":
      return (
        <div
          style={{
            ...PP_SERIF, fontSize: `${b.size}pt`, lineHeight: `${b.lh}pt`,
            fontStyle: b.font === "serifItalic" ? "italic" : "normal",
            paddingTop: `${b.paraPad ?? 0}pt`, minHeight: `${b.lh}pt`, width: "100%",
            textAlign: b.centered ? "center" : undefined,
            transform: `translateY(${-baselineOffset(b.lh, b.size)}pt)`,
          }}
        >
          <Runs words={b.words} />
        </div>
      );
    case "cells":
      // D12: borderless two-column property rows — each cell at the source
      // paper's own x position, 12pt serif on the measured row pitch; cells
      // carry ^{sup} markers so they render through the Runs pipeline
      return (
        <div style={{ ...PP_SERIF, fontSize: "12pt", width: "100%" }}>
          {b.table.rows.map((row, ri) => (
            <div key={ri} style={{ position: "relative", height: `${b.table.rowPitch || 18}pt`, lineHeight: `${b.table.rowPitch || 18}pt` }}>
              {row.map((cell, ci) => (
                <span key={ci} style={{ position: "absolute", left: `${cell.x - b.x}pt`, top: `${baselineZero(BODY)}pt`, lineHeight: 0, whiteSpace: "pre" }}>
                  <Runs words={optsWords(cell.text)} />
                </span>
              ))}
            </div>
          ))}
        </div>
      );
    case "fig":
      return (
        <div style={{ paddingTop: "13pt" }}>
          <FigImg path={b.path} dw={b.dw} dh={b.dh} credit={b.credit} vec={b.vec === true} />
        </div>
      );
    case "opts":
      // engine: option k baseline at blockTop+17+k·OPT_PITCH (stem +31, real
      // median); box [yy−9.1, yy−0.3]
      return (
        <div style={{ ...PP_SERIF, fontSize: "12pt", paddingTop: "17pt" }}>
          {b.options.map((o, i) => (
            <div key={i} style={{ position: "relative", lineHeight: `${OPT_PITCH}pt`, minHeight: `${OPT_PITCH}pt` }}>
              <span
                style={{
                  position: "absolute", left: `${OPT_BOX_X}pt`, top: "-9.1pt",
                  width: "8.8pt", height: "8.8pt", background: BOXFILL, border: `0.5pt solid ${BLACK}`,
                }}
              />
              <span style={{ position: "absolute", left: `${OPT_LETTER_X}pt`, top: `${-baselineZero(BODY)}pt`, lineHeight: 0, fontWeight: 700 }}>{o.letter}</span>
              <div style={{ marginLeft: `${OPT_TEXT_X}pt`, width: `${TEXT_RIGHT - OPT_TEXT_X}pt`, transform: `translateY(${-baselineOffset(OPT_PITCH, BODY)}pt)` }}>
                <Runs words={optsWords(o.text)} />
              </div>
            </div>
          ))}
        </div>
      );
    case "optsFig":
      return <img src={b.path} alt="" style={{ display: "block", width: `${b.dw}pt`, height: `${b.dh}pt`, marginTop: "5pt" }} draggable={false} />;
    case "marks":
      return (
        <div style={{ ...PP_SERIF, fontSize: "12pt", fontWeight: 700, textAlign: "right", lineHeight: "14pt", minHeight: "14pt", transform: `translateY(${-BODY_BASELINE}pt)` }}>
          ({b.n})
        </div>
      );
    case "answer":
      return <AnswerRows labels={b.labels} extra={b.extra} padTop={b.padTop ?? 12} blank={b.blank} />;
    case "qtotal":
      // engine: text baseline at block top; closure rule at blockTop+3.3
      return (
        <div style={{ ...PP_SERIF, position: "relative", fontSize: "12pt", lineHeight: "14pt", minHeight: "14pt" }}>
          <div style={{ fontWeight: 700, textAlign: "right", transform: `translateY(${-BODY_BASELINE}pt)` }}>{b.text}</div>
          {b.rule && (
            <div style={{ position: "absolute", left: `${RULE_X0}pt`, top: "3.3pt", width: `${RULE_X1 - RULE_X0}pt`, borderTop: `0.9pt solid ${RULE_C}` }} />
          )}
        </div>
      );
    case "secTotal":
      return (
        <div style={{ ...PP_SERIF, fontSize: "12pt", fontWeight: 700, textAlign: "right", lineHeight: "14pt", minHeight: "14pt", transform: `translateY(${-BODY_BASELINE}pt)` }}>
          {b.text}
        </div>
      );
    default:
      return null;
  }
}

/** options tokenize exactly as the engine: sanitize + strip leading space */
const optsWords = (text: string): Run[][] => tokenizeBold(sanitize(text).replace(/^\s+/, ""), false);

/* ----------------------------------------------------------------- chrome */

/** Code 39 barcode + spread digits (pdf.ts drawCode39) */
export const Code39 = memo(function Code39({ code, xc, barsYTop, barsH, digitBase, digitSize }: {
  code: string; xc: number; barsYTop: number; barsH: number; digitBase: number; digitSize: number;
}) {
  const { runs, total } = c39Runs(code);
  const x0 = xc - total / 2;
  const bars: Array<{ x: number; w: number }> = [];
  let x = x0;
  for (let i = 0; i < runs.length; i += 2) {
    const w = runs[i];
    if (x + w > xc + total / 2 + 0.01) break;
    bars.push({ x, w });
    x += w + runs[i + 1];
  }
  const chars = [...code];
  const pitch = total / (chars.length + 2);
  return (
    <>
      {bars.map((b, i) => (
        <div key={i} style={{ position: "absolute", left: `${b.x}pt`, top: `${barsYTop}pt`, width: `${b.w}pt`, height: `${barsH}pt`, background: INK }} />
      ))}
      {chars.map((ch, i) => (
        <div key={i} style={{ ...PP_CAR, position: "absolute", left: 0, top: 0, width: `${pitch}pt`, textAlign: "center", fontSize: `${digitSize}pt`, lineHeight: 0, color: INK, transform: `translate(${x0 + (i + 1.05) * pitch}pt, ${digitBase - baselineZero(digitSize, CARLITO_METRICS)}pt)` }}>
          {ch}
        </div>
      ))}
    </>
  );
});

/** simplified crop mark: hairline cross at a page corner */
function CropMark({ side }: { side: "left" | "right" }) {
  const ex = side === "right" ? PAGE_W : 0;
  const dir = side === "right" ? -1 : 1;
  return (
    <>
      <div style={{ position: "absolute", left: `${ex + dir * 1.2}pt`, top: "0.2pt", width: `${14.2}pt`, height: 0, borderTop: "0.5pt solid " + BLACK }} />
      <div style={{ position: "absolute", left: `${ex + dir * 1.2}pt`, bottom: "0.29pt", width: `${14.2}pt`, height: 0, borderTop: "0.5pt solid " + BLACK }} />
      <div style={{ position: "absolute", left: `${ex - 0.28}pt`, top: "1.2pt", height: `${14.2}pt`, width: 0, borderLeft: "0.5pt solid " + BLACK }} />
      <div style={{ position: "absolute", left: `${ex - 0.28}pt`, bottom: "1.2pt", height: `${14.2}pt`, width: 0, borderLeft: "0.5pt solid " + BLACK }} />
      <div style={{ position: "absolute", left: `${ex + 0.22}pt`, top: "1.2pt", height: `${14.2}pt`, width: 0, borderLeft: "0.5pt solid " + BLACK }} />
      <div style={{ position: "absolute", left: `${ex + 0.22}pt`, bottom: "1.2pt", height: `${14.2}pt`, width: 0, borderLeft: "0.5pt solid " + BLACK }} />
    </>
  );
}

/** strip furniture — diamond-lattice band + grey "DO NOT WRITE IN THIS AREA"
 *  captions as ONE svg, coordinates identical to pdf.ts drawStripBand and
 *  decorateQPPage. rotate(−90°) = the engine's 90° CCW drawText: text reads
 *  bottom-to-top with glyph tops facing left, baseline on stripX. */
const STRIP_SEGS = new Map<string, string>();
function stripSegments(even: boolean): string {
  const key = even ? "e" : "o";
  let segs = STRIP_SEGS.get(key);
  if (segs == null) {
    const { y0, y1, pitch, phase } = STRIP_BAND;
    const { x0, x1 } = even ? STRIP_BAND.even : STRIP_BAND.odd;
    const w = x1 - x0;
    const parts: string[] = [];
    const clip = (xa: number, ya: number, xb: number, yb: number): string | null => {
      const dy = yb - ya, dx = xb - xa;
      let t0 = 0, t1 = 1;
      if (dy !== 0) {
        let ta = (y0 - ya) / dy, tb = (y1 - ya) / dy;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      }
      if (t0 > t1) return null;
      return `M ${(xa + dx * t0).toFixed(2)} ${(ya + dy * t0).toFixed(2)} L ${(xa + dx * t1).toFixed(2)} ${(ya + dy * t1).toFixed(2)}`;
    };
    for (let y = y0 - w; y < y1 + w; y += pitch) { const c = clip(x0, y, x1, y + w); if (c) parts.push(c); }
    for (let y = y0 - w + phase; y < y1 + w; y += pitch) { const c = clip(x0, y + w, x1, y); if (c) parts.push(c); }
    segs = parts.join(" ");
    STRIP_SEGS.set(key, segs);
  }
  return segs;
}

function StripFurniture({ even }: { even: boolean }) {
  const segs = stripSegments(even);
  const stripX = even ? 582.4 : 21.2;
  const segH = (737 - 92 - 40) / 3;
  return (
    <svg
      aria-hidden
      style={{ position: "absolute", left: 0, top: 0, width: `${PAGE_W}pt`, height: `${PAGE_H}pt`, pointerEvents: "none" }}
      viewBox={`0 0 ${PAGE_W} ${PAGE_H}`}
    >
      <path d={segs} stroke={LATTICE_C} strokeWidth={0.25} fill="none" />
      {[0, 1, 2].map((k) => (
        <text
          key={k}
          transform={`rotate(-90 ${stripX} ${723 - k * segH})`}
          x={stripX}
          y={723 - k * segH}
          fontFamily='"Carlito",Calibri,"Liberation Sans",Arial,sans-serif'
          fontWeight={700}
          fontSize={12.8}
          fill={STRIP_C}
        >
          DO NOT WRITE IN THIS AREA
        </text>
      ))}
    </svg>
  );
}

/** full booklet furniture on one question page (decorateQPPage). chrome=false
 *  (Paper studio) strips the scanner furniture — a clean page keeps only the
 *  frame, the page number and Turn over, matching the engine. */
export function QPPageChrome({ pageNum, totalPages, isFormula, optRows, chrome = true, pub = PUB_CODE }: { pageNum: number; totalPages: number; isFormula: boolean; optRows?: number[]; chrome?: boolean; pub?: string }) {
  const even = pageNum % 2 === 0;
  const turnOver = pageNum % 2 === 1 && pageNum !== totalPages && !isFormula;
  const barSide = even ? "left" : "right";
  return (
    <>
      <div
        style={{
          position: "absolute", left: `${FRAME.x0}pt`, top: `${FRAME.y0}pt`,
          width: `${FRAME.x1 - FRAME.x0}pt`, height: `${FRAME.y1 - FRAME.y0}pt`,
          border: `2pt solid ${FRAME_C}`, borderRadius: `${FRAME.r}pt`,
        }}
      />
      {chrome && <StripFurniture even={even} />}
      {chrome && BAR_Y.map((yb) => (
        <div
          key={yb}
          style={{
            position: "absolute",
            left: barSide === "left" ? 0 : `${PAGE_W - 26.5}pt`,
            top: `${yb}pt`, width: "26.5pt", height: `${BAR_H}pt`, background: BLACK,
          }}
        />
      ))}
      {/* scanner bars ride every MCQ option baseline (engine decorateQPPage) */}
      {chrome && (optRows ?? []).map((yy, i) => (
        <div
          key={`sc-${i}`}
          style={{
            position: "absolute",
            left: barSide === "left" ? "-28.3pt" : `${PAGE_W - 26.5}pt`,
            top: `${yy - 6.7}pt`, width: "54.8pt", height: `${BAR_H}pt`, background: BLACK,
          }}
        />
      ))}
      {chrome && <CropMark side={even ? "right" : "left"} />}
      {/* page number — mirrored by parity, like the booklet; baseline 808.4/808.9 */}
      <div
        style={{
          ...PP_CAR, position: "absolute", fontSize: "10pt", fontWeight: 700, color: INK, lineHeight: 0,
          left: even ? "52.1pt" : 0, right: even ? undefined : "49.3pt",
          top: `${(even ? 808.4 : 808.9) - baselineZero(10, CARLITO_METRICS)}pt`,
          textAlign: even ? "left" : "right", width: even ? undefined : "40pt",
        }}
      >
        {pageNum}
      </div>
      {chrome && <Code39 code={pageCodeOf(pub, pageNum)} xc={PAGE_W / 2} barsYTop={BARS_Y} barsH={BARS_H} digitBase={BARS_DIGIT_BASE} digitSize={BARS_DIGIT_SIZE} />}
      {turnOver && (
        <div style={{ ...PP_CAR, position: "absolute", right: "35.98pt", top: `${827.9 - baselineZero(12, CARLITO_METRICS)}pt`, fontSize: "12pt", fontWeight: 700, fontStyle: "italic", lineHeight: 0, color: INK, whiteSpace: "nowrap" }}>
          Turn over
          <span style={{ display: "inline-block", marginLeft: "1.5pt", verticalAlign: "-0.3pt", width: 0, height: 0, borderTop: "4.05pt solid transparent", borderBottom: "4.05pt solid transparent", borderLeft: `7pt solid ${FRAME_C}` }} />
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------- cover */

function CoverBullet({ text, accent }: { text: string; accent: string }) {
  // engine coverBullets: first line BASELINE at the bullet's y, dot centred at
  // (49, baseline − 3.4) — the line's optical middle — 13.6 leading, advance
  // lines·13.6 + 5
  const up = baselineOffset(13.6, 12, CARLITO_METRICS);
  return (
    <div style={{ position: "relative", paddingLeft: "15.5pt", marginBottom: "5pt", lineHeight: "13.6pt", fontSize: "12pt", whiteSpace: "break-spaces", ...PP_CAR, color: INK, transform: `translateY(${-up}pt)` }}>
      <span style={{ position: "absolute", left: "3.2pt", top: `${-3.4 + up - 3.3}pt`, width: "6.6pt", height: "6.6pt", borderRadius: "50%", background: accent }} />
      <Runs words={coverRuns(text)} />
    </div>
  );
}

/* start the column where the engine starts it: "Instructions" baseline 400pt */
const COVER_COL_TOP = 400;

/** section header inside the cover column: engine coverSection — title
 *  BASELINE at the flow point, hairline at baseline − 4.2 from title width
 *  + 10 to the right edge. Height 0: the flow position IS the baseline. */
function CoverSection({ title, accent }: { title: string; accent: string }) {
  const z = baselineZero(12.5, CARLITO_METRICS);
  const w = textWidth(title, `bold 12.5pt "Carlito"`);
  return (
    <div style={{ position: "relative", height: 0 }}>
      <span style={{ ...PP_CAR, fontSize: "12.5pt", lineHeight: 0, position: "absolute", left: 0, top: `${-z}pt`, fontWeight: 700, color: accent }}>{title}</span>
      <div style={{ position: "absolute", left: `${w + 10}pt`, right: 0, top: "-4.55pt", height: 0, borderTop: `0.7pt solid ${LINE_SOFT}` }} />
    </div>
  );
}

/** the Quanta QP cover — a draw-for-draw HTML twin of drawCoverQp.
 *  Paper studio: examChrome gates the scanner furniture, accent recolours
 *  the furniture, orgSub / coverTitle / coverDate are the institution's
 *  lines, formulaSheetId keeps the Information bullets honest. */
export function CoverQP({ meta, totalMarks, orgName, settings, formulaSheetId }: { meta: PaperMeta; totalMarks: number; orgName: string; settings: PaperSettings; formulaSheetId: string | null }) {
  const { accent, accentSoft } = accentPairOf(settings);
  const pub = pubCodeOf(meta.paperCode);
  const titleText = settings.coverTitle || meta.subjectDisplay;
  /* engine drawCoverQp shrinks the title to fit one line — same here, by
   * measurement (overflow:hidden would CLIP the lineHeight-0 glyph ink) */
  let titleFs = 32;
  while (titleFs > 18 && textWidth(titleText, `bold ${titleFs}pt "Carlito"`) > 470) titleFs -= 1;
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      {settings.examChrome && <CropMark side="left" />}
      {settings.examChrome && BAR_Y.map((yb) => (
        <div key={yb} style={{ position: "absolute", left: `${PAGE_W - 26.5}pt`, top: `${yb}pt`, width: "26.5pt", height: `${BAR_H}pt`, background: BLACK }} />
      ))}

      {/* header band — engine baselines: label 39.5, code 53.5; pdf-lib's
       * characterSpacing is inert, so no letter-spacing here either */}
      {orgName ? (
        <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", top: `${52.5 - baselineZero(16, CARLITO_METRICS)}pt`, fontSize: "16pt", lineHeight: 0, fontWeight: 700, color: INK, maxWidth: "340pt", overflow: "hidden", whiteSpace: "nowrap" }}>
          {orgName}
        </div>
      ) : null}
      {orgName && settings.orgSub ? (
        <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", top: `${64.5 - baselineZero(7.5, CARLITO_METRICS)}pt`, fontSize: "7.5pt", lineHeight: 0, color: MUTED_C, maxWidth: "340pt", overflow: "hidden", whiteSpace: "nowrap" }}>
          {settings.orgSub}
        </div>
      ) : null}
      <div style={{ ...PP_CAR, position: "absolute", right: "40.98pt", top: `${39.5 - baselineZero(7.5, CARLITO_METRICS)}pt`, fontSize: "7.5pt", lineHeight: 0, fontWeight: 700, color: MUTED_C }}>TOPICAL PRACTICE PAPER</div>
      {settings.examChrome && <div style={{ ...PP_CAR, position: "absolute", right: "42.48pt", top: `${53.5 - baselineZero(11, CARLITO_METRICS)}pt`, fontSize: "11pt", lineHeight: 0, color: MUTED_C }}>{pub}</div>}
      <div style={{ position: "absolute", left: "42.5pt", top: "76.6pt", width: "108pt", height: "2.6pt", background: accent }} />
      <div style={{ position: "absolute", left: "154.5pt", top: "76.1pt", right: "42.5pt", height: "0.7pt", background: LINE_SOFT }} />

      {/* candidate details panel — engine baselines 104/126/170 inside */}
      <div style={{ position: "absolute", left: "42.5pt", top: "86pt", width: `${552.8 - 42.5}pt`, height: "122pt", border: "1.3pt solid #6e6e70", borderRadius: "10pt", background: "#fff" }}>
        <div style={{ ...PP_CAR, position: "absolute", left: "15.5pt", top: `${18 - baselineZero(7.5, CARLITO_METRICS)}pt`, fontSize: "7.5pt", lineHeight: 0, fontWeight: 700, color: MUTED_C }}>CANDIDATE DETAILS</div>
        <div style={{ ...PP_CAR, position: "absolute", left: "15.5pt", top: `${40 - baselineZero(9, CARLITO_METRICS)}pt`, fontSize: "9pt", lineHeight: 0, color: MUTED_C }}>Surname</div>
        <div style={{ position: "absolute", left: "15.5pt", top: "63.55pt", width: "242pt", height: 0, borderTop: "0.9pt solid " + LINE_SOFT }} />
        <div style={{ ...PP_CAR, position: "absolute", left: "325.5pt", top: `${40 - baselineZero(9, CARLITO_METRICS)}pt`, fontSize: "9pt", lineHeight: 0, color: MUTED_C }}>Centre number</div>
        <div style={{ position: "absolute", left: "325.5pt", top: "44pt", display: "flex", gap: "8pt" }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{ width: "34pt", height: "30pt", border: "1.1pt solid #6e6e70", borderRadius: "5pt", background: "#fff" }} />
          ))}
        </div>
        <div style={{ ...PP_CAR, position: "absolute", left: "15.5pt", top: `${84 - baselineZero(9, CARLITO_METRICS)}pt`, fontSize: "9pt", lineHeight: 0, color: MUTED_C }}>Other names</div>
        <div style={{ position: "absolute", left: "15.5pt", top: "107.55pt", width: "242pt", height: 0, borderTop: "0.9pt solid " + LINE_SOFT }} />
        <div style={{ ...PP_CAR, position: "absolute", left: "325.5pt", top: `${84 - baselineZero(9, CARLITO_METRICS)}pt`, fontSize: "9pt", lineHeight: 0, color: MUTED_C }}>Candidate number</div>
        <div style={{ position: "absolute", left: "325.5pt", top: "88pt", display: "flex", gap: "8pt" }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{ width: "34pt", height: "30pt", border: "1.1pt solid #6e6e70", borderRadius: "5pt", background: "#fff" }} />
          ))}
        </div>
      </div>

      {/* title block — engine baselines 262 / 284 / 310; the studio's cover
       * title override shrinks to fit, the date line rides the baseline */}
      <div style={{ position: "absolute", left: "42.5pt", top: "228pt", width: "30pt", height: "4pt", background: accent }} />
      <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", top: `${262 - baselineZero(titleFs, CARLITO_METRICS)}pt`, fontSize: `${titleFs}pt`, lineHeight: 0, fontWeight: 700, color: INK, whiteSpace: "nowrap" }}>{titleText}</div>
      <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", top: `${284 - baselineZero(12.5, CARLITO_METRICS)}pt`, fontSize: "12.5pt", lineHeight: 0, color: MUTED_C }}>{meta.qualLong}</div>
      <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", top: `${310 - baselineZero(16, CARLITO_METRICS)}pt`, fontSize: "16pt", lineHeight: 0, fontWeight: 700, color: accent }}>{meta.unitLabel}</div>
      {settings.coverDate ? (
        <div style={{ ...PP_CAR, position: "absolute", right: "42.5pt", top: `${310 - baselineZero(8.5, CARLITO_METRICS)}pt`, fontSize: "8.5pt", lineHeight: 0, color: MUTED_C }}>{settings.coverDate}</div>
      ) : null}

      {/* meta chips — engine label baseline 342, values 364/366 */}
      <div style={{ position: "absolute", left: "42.5pt", top: "326pt", width: "150pt", height: "54pt", borderRadius: "8pt", background: accent }}>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: `${16 - baselineZero(7.5, CARLITO_METRICS)}pt`, fontSize: "7.5pt", lineHeight: 0, fontWeight: 700, color: accentSoft }}>PAPER REFERENCE</div>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: `${40 - baselineZero(19, CARLITO_METRICS)}pt`, fontSize: "19pt", lineHeight: 0, fontWeight: 700, color: "#fff" }}>{meta.paperCode}</div>
      </div>
      <div style={{ position: "absolute", left: "202.5pt", top: "326pt", width: "175pt", height: "54pt", borderRadius: "8pt", border: `1.1pt solid ${LINE_SOFT}`, background: CHIP_FILL }}>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: `${16 - baselineZero(7.5, CARLITO_METRICS)}pt`, fontSize: "7.5pt", lineHeight: 0, fontWeight: 700, color: MUTED_C }}>TIME</div>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: `${38 - baselineZero(13.5, CARLITO_METRICS)}pt`, fontSize: "13.5pt", lineHeight: 0, fontWeight: 700, color: INK }}>{minutesLabel(totalMarks, meta.minutesPerMark)}</div>
      </div>
      <div style={{ position: "absolute", left: "387.5pt", top: "326pt", right: "42.5pt", height: "54pt", borderRadius: "8pt", border: `1.1pt solid ${LINE_SOFT}`, background: CHIP_FILL }}>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: `${16 - baselineZero(7.5, CARLITO_METRICS)}pt`, fontSize: "7.5pt", lineHeight: 0, fontWeight: 700, color: MUTED_C }}>TOTAL MARKS</div>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: `${38 - baselineZero(13.5, CARLITO_METRICS)}pt`, fontSize: "13.5pt", lineHeight: 0, fontWeight: 700, color: INK }}>{totalMarks}</div>
      </div>

      {/* instructions / information / advice — flow column whose flow point IS
       * the baseline, with the engine's exact advances (title +18 → bullets;
       * last bullet baseline +13.6 +5 +14 → next title) */}
      <div style={{ position: "absolute", left: "42.5pt", top: `${COVER_COL_TOP}pt`, width: `${DOT_X1 - 42.5}pt` }}>
        <CoverSection title="Instructions" accent={accent} />
        <div style={{ height: "18pt" }} />
        {COVER_INSTR.map((b, i) => <CoverBullet key={i} text={b} accent={accent} />)}
        <div style={{ height: "14pt" }} />
        <CoverSection title="Information" accent={accent} />
        <div style={{ height: "18pt" }} />
        {coverInfoRows(totalMarks, settings.formulaSheet ? formulaSheetId : null).map((b, i) => <CoverBullet key={i} text={b} accent={accent} />)}
        <div style={{ height: "14pt" }} />
        <CoverSection title="Advice" accent={accent} />
        <div style={{ height: "18pt" }} />
        {COVER_ADVICE.map((b, i) => <CoverBullet key={i} text={b} accent={accent} />)}
      </div>

      {/* footer: publication box, barcode, turn over — engine baselines
       * 784 / 793.8 / 800.2 / 806.4; turn over 741.4 */}
      {settings.examChrome ? (
        <>
          <div style={{ position: "absolute", left: "28.8pt", top: "762.8pt", width: "94.4pt", height: "49.2pt", border: "1pt solid " + BLACK }}>
            <div style={{ position: "absolute", inset: "1.6pt", border: "0.7pt dashed " + BLACK }} />
            <div style={{ ...PP_CAR, position: "absolute", left: "7.2pt", top: `${21.2 - baselineZero(20, CARLITO_METRICS)}pt`, fontSize: "20pt", lineHeight: 0, color: INK }}>{pub}</div>
            <div style={{ ...PP_CAR, position: "absolute", left: "7.2pt", top: `${31 - baselineZero(5.5, CARLITO_METRICS)}pt`, fontSize: "5.5pt", lineHeight: 0, color: INK }}>Questions © Pearson Education Ltd</div>
            {orgName ? (
              <div style={{ ...PP_CAR, position: "absolute", left: "7.2pt", top: `${37.4 - baselineZero(5.5, CARLITO_METRICS)}pt`, fontSize: "5.5pt", lineHeight: 0, color: INK }}>© {new Date().getFullYear()} {orgName}</div>
            ) : null}
            <div style={{ ...PP_CAR, position: "absolute", left: "7.2pt", top: `${43.6 - baselineZero(7, CARLITO_METRICS)}pt`, fontSize: "7pt", lineHeight: 0, color: INK }}>1/1/1/1/</div>
          </div>
          <Code39 code={pageCodeOf(pub, 1)} xc={PAGE_W / 2} barsYTop={COVER_BARS_Y} barsH={COVER_BARS_H} digitBase={COVER_DIGIT_BASE} digitSize={COVER_DIGIT_SIZE} />
        </>
      ) : orgName ? (
        <div style={{ ...PP_CAR, position: "absolute", left: "36pt", top: `${806.4 - baselineZero(7, CARLITO_METRICS)}pt`, fontSize: "7pt", lineHeight: 0, color: INK }}>© {new Date().getFullYear()} {orgName}</div>
      ) : null}
      <div style={{ ...PP_CAR, position: "absolute", right: "41.28pt", top: `${741.4 - baselineZero(12, CARLITO_METRICS)}pt`, fontSize: "12pt", fontWeight: 700, fontStyle: "italic", lineHeight: 0, color: INK, whiteSpace: "nowrap" }}>
        Turn over
        <span style={{ display: "inline-block", marginLeft: "1.5pt", verticalAlign: "-0.45pt", width: 0, height: 0, borderTop: "4.1pt solid transparent", borderBottom: "4.1pt solid transparent", borderLeft: `7pt solid ${FRAME_C}` }} />
      </div>
    </div>
  );
}

/** clean front page (Paper studio coverStyle "clean") — HTML twin of
 *  drawCleanCoverQp: institution, centred title, meta row, essentials. */
export function CleanCoverQP({ meta, totalMarks, orgName, settings }: { meta: PaperMeta; totalMarks: number; orgName: string; settings: PaperSettings }) {
  const { accent } = accentPairOf(settings);
  const titleText = settings.coverTitle || meta.subjectDisplay;
  let titleFs = 40;
  while (titleFs > 22 && textWidth(titleText, `bold ${titleFs}pt "Carlito"`) > 470) titleFs -= 1;
  const cols: Array<[string, string]> = [
    ["PAPER REFERENCE", meta.paperCode],
    ["TIME", minutesLabel(totalMarks, meta.minutesPerMark)],
    ["TOTAL MARKS", String(totalMarks)],
  ];
  const colW = 150, gap = 22;
  const rowW = cols.length * colW + (cols.length - 1) * gap;
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      {orgName ? (
        <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", top: `${52.5 - baselineZero(16, CARLITO_METRICS)}pt`, fontSize: "16pt", lineHeight: 0, fontWeight: 700, color: INK, maxWidth: "340pt", overflow: "hidden", whiteSpace: "nowrap" }}>
          {orgName}
        </div>
      ) : null}
      {orgName && settings.orgSub ? (
        <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", top: `${64.5 - baselineZero(7.5, CARLITO_METRICS)}pt`, fontSize: "7.5pt", lineHeight: 0, color: MUTED_C, maxWidth: "340pt", overflow: "hidden", whiteSpace: "nowrap" }}>
          {settings.orgSub}
        </div>
      ) : null}
      <div style={{ ...PP_CAR, position: "absolute", right: "40.98pt", top: `${39.5 - baselineZero(7.5, CARLITO_METRICS)}pt`, fontSize: "7.5pt", lineHeight: 0, fontWeight: 700, color: MUTED_C }}>TOPICAL PRACTICE PAPER</div>
      <div style={{ position: "absolute", left: "42.5pt", top: "76.6pt", width: "108pt", height: "2.6pt", background: accent }} />
      <div style={{ position: "absolute", left: "154.5pt", top: "76.1pt", right: "42.5pt", height: "0.7pt", background: LINE_SOFT }} />

      {/* centred title block — engine baselines 340 / 366 / 398 / 424 */}
      <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", right: "42.5pt", textAlign: "center", top: `${340 - baselineZero(titleFs, CARLITO_METRICS)}pt`, fontSize: `${titleFs}pt`, lineHeight: 0, fontWeight: 700, color: INK, whiteSpace: "nowrap" }}>{titleText}</div>
      <div style={{ ...PP_CAR, position: "absolute", left: 0, right: 0, textAlign: "center", top: `${366 - baselineZero(12.5, CARLITO_METRICS)}pt`, fontSize: "12.5pt", lineHeight: 0, color: MUTED_C }}>{meta.qualLong}</div>
      <div style={{ ...PP_CAR, position: "absolute", left: 0, right: 0, textAlign: "center", top: `${398 - baselineZero(17, CARLITO_METRICS)}pt`, fontSize: "17pt", lineHeight: 0, fontWeight: 700, color: accent }}>{meta.unitLabel}</div>
      {settings.coverDate ? (
        <div style={{ ...PP_CAR, position: "absolute", left: 0, right: 0, textAlign: "center", top: `${424 - baselineZero(10, CARLITO_METRICS)}pt`, fontSize: "10pt", lineHeight: 0, color: MUTED_C }}>{settings.coverDate}</div>
      ) : null}

      {/* meta row — hairline above three quiet centred columns */}
      <div style={{ position: "absolute", left: `${(PAGE_W - rowW) / 2}pt`, top: "476pt", width: `${rowW}pt`, height: 0, borderTop: `0.7pt solid ${LINE_SOFT}` }} />
      <div style={{ position: "absolute", left: `${(PAGE_W - rowW) / 2}pt`, top: "488pt", width: `${rowW}pt`, display: "flex" }}>
        {cols.map(([k, v], i) => (
          <div key={k} style={{ width: `${colW}pt`, marginLeft: i > 0 ? `${gap}pt` : undefined }}>
            <div style={{ ...PP_CAR, fontSize: "7.5pt", lineHeight: 0, fontWeight: 700, letterSpacing: "1.5pt", color: MUTED_C, textAlign: "center", height: "18pt" }}>{k}</div>
            <div style={{ ...PP_CAR, fontSize: "14pt", lineHeight: "18pt", fontWeight: 700, color: INK, textAlign: "center" }}>{v}</div>
          </div>
        ))}
      </div>

      {/* centred instructions — the essentials only (engine baselines 540/560/578) */}
      <div style={{ ...PP_CAR, position: "absolute", left: 0, right: 0, textAlign: "center", top: `${540 - baselineZero(11, CARLITO_METRICS)}pt`, fontSize: "11pt", lineHeight: 0, color: INK }}>Answer ALL questions.</div>
      <div style={{ ...PP_CAR, position: "absolute", left: 0, right: 0, textAlign: "center", top: `${560 - baselineZero(10, CARLITO_METRICS)}pt`, fontSize: "10pt", lineHeight: 0, color: MUTED_C }}>Answer the questions in the spaces provided.</div>
      <div style={{ ...PP_CAR, position: "absolute", left: 0, right: 0, textAlign: "center", top: `${578 - baselineZero(10, CARLITO_METRICS)}pt`, fontSize: "10pt", lineHeight: 0, color: MUTED_C }}>Show all your working in calculations and include units where appropriate.</div>

      {/* quiet copyright at the foot */}
      {orgName ? (
        <div style={{ ...PP_CAR, position: "absolute", left: 0, right: 0, textAlign: "center", top: `${800 - baselineZero(6.5, CARLITO_METRICS)}pt`, fontSize: "6.5pt", lineHeight: 0, color: MUTED_C }}>© {new Date().getFullYear()} {orgName}</div>
      ) : null}
    </div>
  );
}

/* ----------------------------------------------------------- formula sheet */

function Frac({ p }: { p: FPart }) {
  /* engine geometry (drawFormulaRow), math-axis centred: the row baseline is
   * 0 — the BAR sits at −2.7 (the midline of the neighbouring "="), the
   * numerator baseline −6.2 (3.5 above the bar) and the denominator baseline
   * +8.1 inline (11pt) / +8.7 big (12pt) — 3.5 below the bar to its cap.
   * The frac item opts OUT of baseline alignment (alignSelf flex-start → its
   * top = the parts line top, which sits baselineZero(12) above the row
   * baseline), so every internal is the engine offset + that constant. */
  const face = useContext(BodyFaceCtx);
  const [a, b] = p.frac!;
  const fs = p.big ? 12 : 11;
  const z12 = baselineZero(12);
  const zs = baselineZero(fs);
  const numY = -6.2;                    // engine numerator baseline
  const barY = -2.7;                    // engine bar path (math axis)
  const denY = p.big ? 8.7 : 8.1;       // engine denominator baseline
  const fontStyle: React.CSSProperties = p.it ? { fontStyle: "italic" } : {};
  const fam = face === "sans" ? '"Liberation Sans"' : face === "carlito" ? '"Carlito"' : '"Liberation Serif"';
  const f = `${p.it ? "italic " : ""}${fs}pt ${fam}`;
  const w = Math.max(textWidth(a, f), textWidth(b, f)) + 4;
  return (
    <span style={{ position: "relative", alignSelf: "flex-start", width: `${w}pt`, height: 0, display: "inline-block", marginRight: "3pt" }}>
      <span style={{ position: "absolute", left: 0, right: 0, top: `${numY + z12 - zs}pt`, fontSize: `${fs}pt`, lineHeight: 0, textAlign: "center", ...fontStyle, fontFamily: fam }}>{a}</span>
      <span style={{ position: "absolute", left: 0, right: 0, top: `${barY + z12 - 0.35}pt`, height: 0, borderTop: `0.7pt solid ${INK}` }} />
      <span style={{ position: "absolute", left: 0, right: 0, top: `${denY + z12 - zs}pt`, fontSize: `${fs}pt`, lineHeight: 0, textAlign: "center", ...fontStyle, fontFamily: fam }}>{b}</span>
    </span>
  );
}

function FPartSpan({ p, afterFrac }: { p: FPart; afterFrac?: boolean }) {
  if (p.frac) return <Frac p={p} />;
  const txt = p.sup ?? p.sub ?? p.t ?? "";
  const style: React.CSSProperties = {};
  /* engine: script size 12·0.58, sup rises 12·0.325, sub drops 12·0.225 —
   * flex baseline alignment puts every item's baseline ON the row baseline,
   * so sup/sub shift by the engine's dy via relative top. A script glyph
   * right after an INLINE fraction rides the DENOMINATOR's baseline (the
   * "0" of 4πε₀ at +8.1), tucked 1.8pt closer than a normal advance. */
  if (p.it || p.subIt) style.fontStyle = "italic";
  if (p.sup) { style.fontSize = "7pt"; style.position = "relative"; style.top = "-3.9pt"; }
  else if (p.sub) { style.fontSize = "7pt"; style.position = "relative"; style.top = afterFrac ? "8.1pt" : "2.7pt"; }
  else style.fontSize = "12pt";
  if (afterFrac && (p.sup || p.sub)) style.marginLeft = "-1.8pt";
  /* parts carry leading/trailing spaces in their tokens — flex items would
   * strip them under normal white-space, shifting every following part */
  style.whiteSpace = "pre";
  return <span style={style}>{txt}</span>;
}

function FormulaRow({ row }: { row: FRow }) {
  /* engine drawFormulaRow: every text BASELINE sits at the row's y (+fixed
   * offsets for group/subgroup); parts align on that baseline. Rows carry
   * their engine heights (fRowHeight) and the parts container is pinned so
   * its flex baseline lands on the row's. */
  const face = useContext(BodyFaceCtx);
  if (row.group) {
    const w = textWidth(row.group, serifFontCss(face, 12.5, "bold"));
    return (
      <div style={{ position: "relative", height: "34pt", ...PP_SERIF }}>
        <span style={{ position: "absolute", left: "42.5pt", top: `${10 - baselineZero(12.5)}pt`, fontSize: "12.5pt", lineHeight: 0, fontWeight: 700 }}>{row.group}</span>
        <div style={{ position: "absolute", left: `${42.5 + w + 10}pt`, right: 0, top: `${6.2 - 0.3}pt`, height: 0, borderTop: `0.6pt solid ${RULE_C}` }} />
      </div>
    );
  }
  if (row.subgroup) {
    return (
      <div style={{ ...PP_SERIF, height: "28pt" }}>
        <span style={{ position: "absolute" as const, left: "42.5pt", top: `${8 - baselineZero(12)}pt`, fontSize: "12pt", lineHeight: 0, fontStyle: "italic", display: "block", paddingLeft: 0 }}>{row.subgroup}</span>
      </div>
    );
  }
  const inUnit1 = !!row.indent;
  return (
    <div style={{ position: "relative", height: `${fRowHeight(row)}pt`, ...PP_SERIF, fontSize: "12pt" }}>
      {row.name && (
        <span style={{ position: "absolute", left: inUnit1 ? "66.5pt" : "42.5pt", top: `${-baselineZero(12)}pt`, fontSize: "12pt", lineHeight: 0 }}>
          {row.name}
        </span>
      )}
      <div style={{ position: "absolute", left: `${inUnit1 ? FX_UNIT1 : FX_CONST}pt`, top: `${-baselineZero(12)}pt`, display: "flex", alignItems: "baseline", whiteSpace: "nowrap", lineHeight: 0 }}>
        {row.parts?.map((p, i) => <FPartSpan key={i} p={p} afterFrac={!p.big && i > 0 && !!row.parts![i - 1].frac} />)}
      </div>
      {row.note && <span style={{ position: "absolute", left: `${NOTE_X}pt`, top: `${-baselineZero(12)}pt`, fontSize: "12pt", lineHeight: 0 }}>{row.note}</span>}
    </div>
  );
}

/** plan the formula pages (pure indices — mirrors drawFormulaPages' flow).
 *  Budget: first page spends 34pt on the title+rule; every page starts at
 *  TOP_FIRST; rows must end above LIMIT-8, group headers keep 62pt of room,
 *  and a named row keeps its unnamed followers with it. */
export function planFormulaPages(rows: FRow[]): number[][] {
  const pages: number[][] = [];
  let idx = 0;
  let first = true;
  while (idx < rows.length || first) {
    const cur: number[] = [];
    pages.push(cur);
    let used = first ? 34 + 6 : 6; // content already consumed on this page
    first = false;
    while (idx < rows.length) {
      const row = rows[idx];
      const isHead = !!(row.group || row.subgroup);
      const h = fRowHeight(row);
      if (used + h + (isHead ? 62 : 0) > LIMIT - TOP_FIRST - 8) break;
      if (row.name && idx + 1 < rows.length && !rows[idx + 1].name) {
        let follow = 0;
        for (let k = idx + 1; k < rows.length && !rows[k].name; k++) follow += fRowHeight(rows[k]);
        if (used + h + follow > LIMIT - TOP_FIRST - 8) break;
      }
      cur.push(idx);
      used += h;
      idx++;
    }
    if (idx >= rows.length) break;
  }
  return pages;
}

/** one formula-sheet page's content (title+rule on the first) — the page
 *  shell, chrome and pagination live in PaperCanvas */
export function FormulaPageContent({ rows, idxs, isFirst }: { rows: FRow[]; idxs: number[]; isFirst: boolean }) {
  const TITLE = "List of data, formulae and relationships";
  return (
    <>
      {isFirst && (
        <>
          {/* engine: title baseline at TOP_FIRST, rule at TOP_FIRST + 9 */}
          <div style={{ ...PP_SERIF, position: "absolute", left: 0, top: `${TOP_FIRST - baselineZero(13)}pt`, width: `${PAGE_W}pt`, textAlign: "center", fontSize: "13pt", lineHeight: 0, fontWeight: 700 }}>{TITLE}</div>
          <div style={{ position: "absolute", left: `${NUM_X}pt`, top: `${TOP_FIRST + 9 - 0.35}pt`, width: `${DOT_X1 - NUM_X}pt`, height: 0, borderTop: `0.7pt solid ${RULE_C}` }} />
        </>
      )}
      <div style={{ position: "absolute", left: 0, top: `${TOP_FIRST + (isFirst ? 34 : 6)}pt`, width: `${DOT_X1}pt` }}>
        {idxs.map((ri) => <FormulaRow key={ri} row={rows[ri]} />)}
      </div>
    </>
  );
}
