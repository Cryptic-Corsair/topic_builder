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

import { memo } from "react";
import {
  PAGE_W, PAGE_H, FRAME, NUM_X, RIGHT, TEXT_RIGHT, STEM_TEXT_X, DOT_X0, DOT_X1,
  LH, OPT_LETTER_X, OPT_TEXT_X, OPT_BOX_X, OPT_PITCH, ROW, TOP_FIRST, LIMIT,
  STRIP_BAND, BAR_H, BAR_Y, RULE_X0, RULE_X1, CREDIT_RISE, CREDIT_RIGHT,
  BARS_Y, BARS_H, BARS_DIGIT_BASE, BARS_DIGIT_SIZE, COVER_BARS_Y, COVER_BARS_H,
  COVER_DIGIT_BASE, COVER_DIGIT_SIZE, PUB_CODE, paperCode, c39Runs,
  INK, FRAME_C, STRIP_C, RULE_C, BOXFILL, BLACK, LATTICE_C,
  ACCENT, ACCENT_SOFT, CHIP_FILL, LINE_SOFT, MUTED_C,
  COVER_INSTR, COVER_ADVICE, coverInfoRows, minutesLabel,
  FX_CONST, FX_UNIT1, NOTE_X,
} from "@/lib/paper-layout";
import { coverRuns, sanitize, tokenizeBold, type Run } from "@/lib/paper-text";
import type { PaperMeta } from "@/lib/paper-meta";
import { FORMULA_SHEETS, fRowHeight, type FPart, type FRow } from "@/lib/formulae-data";
import { Runs } from "./rich";
import type { Block } from "./paper-blocks";

export const PP_SERIF = { fontFamily: '"Liberation Serif","Times New Roman",Times,serif', color: INK } as const;
export const PP_CAR = { fontFamily: '"Carlito",Calibri,"Liberation Sans",Arial,sans-serif' } as const;
export const PP_SANS = { fontFamily: '"Liberation Sans",Arial,Helvetica,sans-serif' } as const;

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
        <div
          style={{
            ...PP_SERIF, fontSize: "10pt", textAlign: "right",
            width: `${CREDIT_RIGHT - DOT_X0}pt`, marginTop: `${CREDIT_RISE - 16.2}pt`,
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

/** answer-space rows: dotted write-on lines, labels right-anchored, units after */
function AnswerRows({ labels, extra, padTop }: { labels: Array<{ label: string; unit: string }>; extra: number; padTop: number }) {
  const total = labels.length + extra;
  const rows: Array<{ label?: { label: string; unit: string } }> = [];
  for (let i = 0; i < total; i++) rows.push(i >= extra ? { label: labels[i - extra] } : {});
  return (
    <div style={{ paddingTop: `${padTop}pt` }}>
      {rows.map((r, i) => {
        if (r.label) {
          return (
            <div key={i} style={{ position: "relative", height: `${ROW}pt` }}>
              <div
                style={{
                  ...PP_SERIF, position: "absolute", right: "112.6pt", top: "8.9pt", fontSize: "12pt", whiteSpace: "nowrap",
                }}
              >
                {r.label.label}
              </div>
              <div style={{ position: "absolute", left: 0, right: r.label.unit ? "24pt" : 0, top: "19.9pt", borderTop: "1.5pt dotted" }} />
              {r.label.unit && (
                <div style={{ ...PP_SERIF, position: "absolute", right: 0, top: "8.9pt", fontSize: "12pt" }}>{r.label.unit}</div>
              )}
            </div>
          );
        }
        return (
          <div key={i} style={{ position: "relative", height: `${ROW}pt` }}>
            <div style={{ position: "absolute", left: 0, right: 0, top: "19.9pt", borderTop: "1.5pt dotted" }} />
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
      return (
        <div style={PP_SERIF}>
          <div style={{ fontSize: "12pt", fontWeight: 700, textAlign: "center", lineHeight: `${24}pt` }}>{b.title}</div>
          <div style={{ fontSize: "12pt", fontWeight: 700, textAlign: "center", lineHeight: `${20}pt` }}>{b.sub}</div>
        </div>
      );
    case "instr":
      return (
        <div style={{ ...PP_SERIF, fontSize: "12pt", textAlign: "center" }}>
          <div style={{ maxWidth: "508pt", margin: "0 auto", lineHeight: "14pt", paddingTop: "4pt" }}>
            <Runs words={b.words} />
          </div>
        </div>
      );
    case "intro":
      return (
        <div style={{ ...PP_SERIF, fontSize: "12pt", fontWeight: 700, textAlign: "center" }}>
          <div style={{ maxWidth: `${TEXT_RIGHT - NUM_X}pt`, margin: "0 auto", lineHeight: "14pt" }}>
            <Runs words={b.words} />
          </div>
        </div>
      );
    case "qstem":
      return (
        <div style={{ ...PP_SERIF, position: "relative", fontSize: "12pt", lineHeight: "14pt", minHeight: "14pt" }}>
          <span style={{ position: "absolute", left: 0, top: 0, fontWeight: b.numBold ? 700 : 400 }}>{b.num}</span>
          <div style={{ marginLeft: `${b.x - NUM_X}pt`, paddingRight: `${TEXT_RIGHT - b.x - b.w}pt`, minHeight: "14pt" }}>
            <Runs words={b.words} />
          </div>
        </div>
      );
    case "partFirst":
      return (
        <div style={{ ...PP_SERIF, position: "relative", fontSize: "12pt", lineHeight: "14pt", paddingTop: `${b.padTop ?? 0}pt`, minHeight: "14pt" }}>
          <span style={{ position: "absolute", left: 0, top: `${b.padTop ?? 0}pt` }}>{b.label}</span>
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
          }}
        >
          <Runs words={b.words} />
        </div>
      );
    case "fig":
      return (
        <div style={{ paddingTop: "13pt" }}>
          <FigImg path={b.path} dw={b.dw} dh={b.dh} credit={b.credit} vec={b.path.includes("Q11_f12")} />
        </div>
      );
    case "opts":
      return (
        <div style={{ ...PP_SERIF, fontSize: "12pt", paddingTop: "19pt" }}>
          {b.options.map((o, i) => (
            <div key={i} style={{ position: "relative", lineHeight: `${OPT_PITCH}pt`, minHeight: `${OPT_PITCH}pt` }}>
              <span
                style={{
                  position: "absolute", left: `${OPT_BOX_X}pt`, top: "14.7pt",
                  width: "8.8pt", height: "8.8pt", background: BOXFILL, border: `0.8pt solid ${INK}`,
                }}
              />
              <span style={{ position: "absolute", left: `${OPT_LETTER_X}pt`, top: 0, fontWeight: 700 }}>{o.letter}</span>
              <div style={{ marginLeft: `${OPT_TEXT_X}pt`, width: `${TEXT_RIGHT - OPT_TEXT_X}pt` }}>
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
        <div style={{ ...PP_SERIF, fontSize: "12pt", fontWeight: 700, textAlign: "right", lineHeight: "14pt", minHeight: "14pt" }}>
          ({b.n})
        </div>
      );
    case "answer":
      return <AnswerRows labels={b.labels} extra={b.extra} padTop={b.padTop ?? 12} />;
    case "qtotal":
      return (
        <div style={{ ...PP_SERIF, position: "relative", fontSize: "12pt", fontWeight: 700, textAlign: "right", lineHeight: "14pt", minHeight: "14pt" }}>
          {b.text}
          {b.rule && (
            <div style={{ position: "absolute", left: `${RULE_X0}pt`, width: `${RULE_X1 - RULE_X0}pt`, borderTop: `0.9pt solid ${RULE_C}`, marginTop: "2.4pt" }} />
          )}
        </div>
      );
    case "secTotal":
      return (
        <div style={{ ...PP_SERIF, fontSize: "12pt", fontWeight: 700, textAlign: "right", lineHeight: "14pt", minHeight: "14pt" }}>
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
        <div key={i} style={{ ...PP_CAR, position: "absolute", left: 0, top: 0, width: `${pitch}pt`, textAlign: "center", fontSize: `${digitSize}pt`, color: INK, transform: `translate(${x0 + (i + 1.05) * pitch}pt, ${digitBase - digitSize * 0.8}pt)` }}>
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

/** "DO NOT WRITE IN THIS AREA" lattice band (right on even pages, left on odd) */
function StripBand({ even }: { even: boolean }) {
  const band = even ? STRIP_BAND.even : STRIP_BAND.odd;
  const w = band.x1 - band.x0;
  const h = STRIP_BAND.y1 - STRIP_BAND.y0;
  const segH = (737 - 92 - 40) / 3;
  const labelTop = 737 - 14 - 10.4;
  return (
    <>
      <div
        style={{
          position: "absolute", left: `${band.x0}pt`, top: `${STRIP_BAND.y0}pt`, width: `${w}pt`, height: `${h}pt`,
          background: `repeating-linear-gradient(45deg, transparent 0, transparent ${STRIP_BAND.pitch * 0.725}pt, ${LATTICE_C} ${STRIP_BAND.pitch * 0.725}pt, ${LATTICE_C} ${STRIP_BAND.pitch * 0.725 + 0.25}pt),
                       repeating-linear-gradient(-45deg, transparent 0, transparent ${STRIP_BAND.pitch * 0.725}pt, ${LATTICE_C} ${STRIP_BAND.pitch * 0.725}pt, ${LATTICE_C} ${STRIP_BAND.pitch * 0.725 + 0.25}pt)`,
        }}
      />
      {[0, 1, 2].map((k) => (
        <div
          key={k}
          style={{
            ...PP_CAR, position: "absolute", left: `${even ? band.x1 - 8.2 : band.x0 + 0.6}pt`, top: `${labelTop - k * segH}pt`,
            writingMode: "vertical-rl", transform: "rotate(180deg)", transformOrigin: "center",
            fontSize: "12.8pt", fontWeight: 700, color: STRIP_C, whiteSpace: "nowrap", letterSpacing: 0,
          }}
        >
          DO NOT WRITE IN THIS AREA
        </div>
      ))}
    </>
  );
}

/** full booklet furniture on one question page (decorateQPPage) */
export function QPPageChrome({ pageNum, totalPages, isFormula }: { pageNum: number; totalPages: number; isFormula: boolean }) {
  const even = pageNum % 2 === 0;
  const turnOver = pageNum % 2 === 1 && pageNum !== totalPages && !isFormula;
  const barSide = even ? "left" : "right";
  return (
    <>
      <div
        style={{
          position: "absolute", left: `${FRAME.x0}pt`, top: `${FRAME.y0}pt`,
          width: `${FRAME.x1 - FRAME.x0}pt`, height: `${FRAME.y1 - FRAME.y0}pt`,
          border: `1.4pt solid ${FRAME_C}`,
        }}
      />
      <StripBand even={even} />
      {BAR_Y.map((yb) => (
        <div
          key={yb}
          style={{
            position: "absolute",
            left: barSide === "left" ? 0 : `${PAGE_W - 26.5}pt`,
            top: `${yb}pt`, width: "26.5pt", height: `${BAR_H}pt`, background: BLACK,
          }}
        />
      ))}
      <CropMark side={even ? "right" : "left"} />
      {/* page number — mirrored by parity, like the booklet */}
      <div
        style={{
          ...PP_CAR, position: "absolute", fontSize: "10pt", fontWeight: 700, color: INK,
          left: even ? "52.1pt" : 0, right: even ? undefined : "49.3pt", top: "800.4pt", textAlign: even ? "left" : "right", width: even ? undefined : "40pt",
        }}
      >
        {pageNum}
      </div>
      <Code39 code={paperCode(pageNum)} xc={PAGE_W / 2} barsYTop={BARS_Y} barsH={BARS_H} digitBase={BARS_DIGIT_BASE} digitSize={BARS_DIGIT_SIZE} />
      {turnOver && (
        <div style={{ ...PP_CAR, position: "absolute", right: "44.5pt", top: "816.5pt", fontSize: "12pt", fontWeight: 700, fontStyle: "italic", color: INK }}>
          Turn over
          <span style={{ display: "inline-block", marginLeft: "3pt", width: 0, height: 0, borderTop: "4.05pt solid transparent", borderBottom: "4.05pt solid transparent", borderLeft: `7pt solid ${FRAME_C}` }} />
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------- cover */

function CoverBullet({ text }: { text: string }) {
  return (
    <div style={{ position: "relative", paddingLeft: "15.5pt", marginBottom: "5pt", lineHeight: "13.6pt", fontSize: "12pt", ...PP_CAR, color: INK }}>
      <span style={{ position: "absolute", left: "6.5pt", top: "4.9pt", width: "6.6pt", height: "6.6pt", borderRadius: "50%", background: ACCENT }} />
      <Runs words={coverRuns(text)} />
    </div>
  );
}

/* start the column where the engine starts it: title baseline 400pt */
const COVER_COL_TOP = 391;

/** section header inside the cover's flowing column: accent title + rule.
 *  Spacing mirrors the engine (pdf.ts): the next section's title sits one
 *  inter-bullet gap + 14pt above the previous bullet's last line, so the
 *  column ends where the engine's cover ends — clear of the barcode. */
function CoverSection({ title }: { title: string }) {
  return (
    <div style={{ position: "relative", marginTop: "1pt", height: "14.5pt" }}>
      <span style={{ ...PP_CAR, fontSize: "12.5pt", fontWeight: 700, color: ACCENT, lineHeight: 1 }}>{title}</span>
      <div style={{ position: "absolute", left: 0, right: 0, top: "13.7pt", height: 0, borderTop: `0.7pt solid ${LINE_SOFT}` }} />
    </div>
  );
}

/** the Quanta QP cover — a draw-for-draw HTML twin of drawCoverQp */
export function CoverQP({ meta, totalMarks, orgName }: { meta: PaperMeta; totalMarks: number; orgName: string }) {
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <CropMark side="left" />
      {BAR_Y.map((yb) => (
        <div key={yb} style={{ position: "absolute", left: `${PAGE_W - 26.5}pt`, top: `${yb}pt`, width: "26.5pt", height: `${BAR_H}pt`, background: BLACK }} />
      ))}

      {/* header band */}
      {orgName ? (
        <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", top: "40.5pt", fontSize: "16pt", fontWeight: 700, color: INK, letterSpacing: "2.6pt", maxWidth: "340pt", overflow: "hidden", whiteSpace: "nowrap" }}>
          {orgName}
        </div>
      ) : null}
      <div style={{ ...PP_CAR, position: "absolute", right: "43.4pt", top: "30.5pt", fontSize: "7.5pt", fontWeight: 700, letterSpacing: "1.6pt", color: MUTED_C }}>TOPICAL PRACTICE PAPER</div>
      <div style={{ ...PP_CAR, position: "absolute", right: "43.4pt", top: "44.5pt", fontSize: "11pt", color: MUTED_C }}>{PUB_CODE}</div>
      <div style={{ position: "absolute", left: "42.5pt", top: "74pt", width: "108pt", height: "2.6pt", background: ACCENT }} />
      <div style={{ position: "absolute", left: "154.5pt", top: "75.7pt", right: "42.5pt", height: "0.7pt", background: LINE_SOFT }} />

      {/* candidate details panel */}
      <div style={{ position: "absolute", left: "42.5pt", top: "86pt", width: `${552.8 - 42.5}pt`, height: "122pt", border: "1.3pt solid #6e6e70", borderRadius: "10pt", background: "#fff" }}>
        <div style={{ ...PP_CAR, position: "absolute", left: "15.5pt", top: "13pt", fontSize: "7.5pt", fontWeight: 700, letterSpacing: "1.6pt", color: MUTED_C }}>CANDIDATE DETAILS</div>
        <div style={{ ...PP_CAR, position: "absolute", left: "15.5pt", top: "35pt", fontSize: "9pt", color: MUTED_C }}>Surname</div>
        <div style={{ position: "absolute", left: "15.5pt", top: "60.5pt", width: "242pt", height: 0, borderTop: "0.9pt solid " + LINE_SOFT }} />
        <div style={{ ...PP_CAR, position: "absolute", left: "325.5pt", top: "35pt", fontSize: "9pt", color: MUTED_C }}>Centre number</div>
        <div style={{ position: "absolute", left: "325.5pt", top: "44pt", display: "flex", gap: "8pt" }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{ width: "34pt", height: "30pt", border: "1.1pt solid #6e6e70", borderRadius: "5pt", background: "#fff" }} />
          ))}
        </div>
        <div style={{ ...PP_CAR, position: "absolute", left: "15.5pt", top: "79pt", fontSize: "9pt", color: MUTED_C }}>Other names</div>
        <div style={{ position: "absolute", left: "15.5pt", top: "104.5pt", width: "242pt", height: 0, borderTop: "0.9pt solid " + LINE_SOFT }} />
        <div style={{ ...PP_CAR, position: "absolute", left: "325.5pt", top: "79pt", fontSize: "9pt", color: MUTED_C }}>Candidate number</div>
        <div style={{ position: "absolute", left: "325.5pt", top: "88pt", display: "flex", gap: "8pt" }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{ width: "34pt", height: "30pt", border: "1.1pt solid #6e6e70", borderRadius: "5pt", background: "#fff" }} />
          ))}
        </div>
      </div>

      {/* title block */}
      <div style={{ position: "absolute", left: "42.5pt", top: "224pt", width: "30pt", height: "4pt", background: ACCENT }} />
      <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", top: "239pt", fontSize: "32pt", fontWeight: 700, color: INK }}>{meta.subjectDisplay}</div>
      <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", top: "273.5pt", fontSize: "12.5pt", color: MUTED_C }}>{meta.qualLong}</div>
      <div style={{ ...PP_CAR, position: "absolute", left: "42.5pt", top: "297.5pt", fontSize: "16pt", fontWeight: 700, color: ACCENT }}>{meta.unitLabel}</div>

      {/* meta chips */}
      <div style={{ position: "absolute", left: "42.5pt", top: "326pt", width: "150pt", height: "54pt", borderRadius: "8pt", background: ACCENT }}>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: "7.5pt", fontSize: "7.5pt", fontWeight: 700, letterSpacing: "1.5pt", color: ACCENT_SOFT }}>PAPER REFERENCE</div>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: "25pt", fontSize: "19pt", fontWeight: 700, color: "#fff" }}>{meta.paperCode}</div>
      </div>
      <div style={{ position: "absolute", left: "202.5pt", top: "326pt", width: "175pt", height: "54pt", borderRadius: "8pt", border: `1.1pt solid ${LINE_SOFT}`, background: CHIP_FILL }}>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: "7.5pt", fontSize: "7.5pt", fontWeight: 700, letterSpacing: "1.5pt", color: MUTED_C }}>TIME</div>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: "27pt", fontSize: "13.5pt", fontWeight: 700, color: INK }}>{minutesLabel(totalMarks, meta.minutesPerMark)}</div>
      </div>
      <div style={{ position: "absolute", left: "387.5pt", top: "326pt", right: "42.5pt", height: "54pt", borderRadius: "8pt", border: `1.1pt solid ${LINE_SOFT}`, background: CHIP_FILL }}>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: "7.5pt", fontSize: "7.5pt", fontWeight: 700, letterSpacing: "1.5pt", color: MUTED_C }}>TOTAL MARKS</div>
        <div style={{ ...PP_CAR, position: "absolute", left: "12pt", top: "27pt", fontSize: "13.5pt", fontWeight: 700, color: INK }}>{totalMarks}</div>
      </div>

      {/* instructions / information / advice — one flowing column so bullet
          wrap never overlaps a fixed-position section header */}
      <div style={{ position: "absolute", left: "42.5pt", top: `${COVER_COL_TOP}pt`, width: `${DOT_X1 - 42.5}pt` }}>
        <CoverSection title="Instructions" />
        <div style={{ marginTop: "4pt" }}>
          {COVER_INSTR.map((b, i) => <CoverBullet key={i} text={b} />)}
        </div>
        <CoverSection title="Information" />
        <div style={{ marginTop: "4pt" }}>
          {coverInfoRows(totalMarks, "physics-unit1").map((b, i) => <CoverBullet key={i} text={b} />)}
        </div>
        <CoverSection title="Advice" />
        <div style={{ marginTop: "4pt" }}>
          {COVER_ADVICE.map((b, i) => <CoverBullet key={i} text={b} />)}
        </div>
      </div>

      {/* footer: publication box, barcode, turn over */}
      <div style={{ position: "absolute", left: "28.8pt", top: "762.8pt", width: "94.4pt", height: "49.2pt", border: "1pt solid " + BLACK }}>
        <div style={{ position: "absolute", inset: "1.6pt", border: "0.7pt dashed " + BLACK }} />
        <div style={{ ...PP_CAR, position: "absolute", left: "7.2pt", top: "14pt", fontSize: "20pt", color: INK }}>{PUB_CODE}</div>
        <div style={{ ...PP_CAR, position: "absolute", left: "7.2pt", top: "25pt", fontSize: "5.5pt", color: INK }}>Questions © Pearson Education Ltd</div>
        {orgName ? (
          <div style={{ ...PP_CAR, position: "absolute", left: "7.2pt", top: "31.5pt", fontSize: "5.5pt", color: INK }}>© {new Date().getFullYear()} {orgName}</div>
        ) : null}
        <div style={{ ...PP_CAR, position: "absolute", left: "7.2pt", top: "38pt", fontSize: "7pt", color: INK }}>1/1/1/1/</div>
      </div>
      <Code39 code={paperCode(1)} xc={PAGE_W / 2} barsYTop={COVER_BARS_Y} barsH={COVER_BARS_H} digitBase={COVER_DIGIT_BASE} digitSize={COVER_DIGIT_SIZE} />
      <div style={{ ...PP_CAR, position: "absolute", right: "50.3pt", top: "730.9pt", fontSize: "12pt", fontWeight: 700, fontStyle: "italic", color: INK }}>
        Turn over
        <span style={{ display: "inline-block", marginLeft: "3pt", width: 0, height: 0, borderTop: "4.05pt solid transparent", borderBottom: "4.05pt solid transparent", borderLeft: `7pt solid ${FRAME_C}` }} />
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- formula sheet */

function Frac({ p }: { p: FPart }) {
  const [a, b] = p.frac!;
  const fs = p.big ? 12 : 11;
  const style: React.CSSProperties = p.it ? { fontStyle: "italic" } : {};
  return (
    <span
      style={{
        display: "inline-flex", flexDirection: "column", alignItems: "center", verticalAlign: "middle",
        margin: p.big ? "0 3pt" : "0 3pt", lineHeight: 1, ...style,
      }}
    >
      <span style={{ fontSize: `${fs}pt`, padding: "0 1pt" }}>{a}</span>
      <span style={{ fontSize: `${fs}pt`, padding: "0 1pt", borderTop: `0.7pt solid ${INK}`, width: "100%", textAlign: "center" }}>{b}</span>
    </span>
  );
}

function FPartSpan({ p }: { p: FPart }) {
  if (p.frac) return <Frac p={p} />;
  const txt = p.sup ?? p.sub ?? p.t ?? "";
  const style: React.CSSProperties = {};
  if (p.it || p.subIt) style.fontStyle = "italic";
  if (p.sup) { style.fontSize = "7pt"; style.verticalAlign = "0.325em"; }
  else if (p.sub) { style.fontSize = "7pt"; style.verticalAlign = "-0.225em"; }
  else style.fontSize = "12pt";
  return <span style={style}>{txt}</span>;
}

function FormulaRow({ row }: { row: FRow }) {
  if (row.group) {
    return (
      <div style={{ position: "relative", height: "34pt", ...PP_SERIF }}>
        <span style={{ position: "absolute", left: "42.5pt", top: "10pt", fontSize: "12.5pt", fontWeight: 700 }}>{row.group}</span>
        <div style={{ position: "absolute", left: 0, right: 0, top: "14.6pt", height: 0, borderTop: `0.6pt solid ${RULE_C}` }} />
      </div>
    );
  }
  if (row.subgroup) {
    return (
      <div style={{ ...PP_SERIF, height: "28pt", paddingLeft: "42.5pt", paddingTop: "8pt", fontSize: "12pt", fontStyle: "italic" }}>
        {row.subgroup}
      </div>
    );
  }
  const inUnit1 = !!row.indent;
  return (
    <div style={{ position: "relative", height: `${fRowHeight(row)}pt`, ...PP_SERIF, fontSize: "12pt" }}>
      {row.name && (
        <span style={{ position: "absolute", left: inUnit1 ? "66.5pt" : "42.5pt", top: inUnit1 ? "4pt" : 0 }}>
          {row.name}
        </span>
      )}
      <div style={{ position: "absolute", left: `${inUnit1 ? FX_UNIT1 : FX_CONST}pt`, top: `${row.parts?.some((p) => p.frac && !p.big) ? "7pt" : "2pt"}pt`, display: "flex", alignItems: "baseline", whiteSpace: "nowrap" }}>
        {row.parts?.map((p, i) => <FPartSpan key={i} p={p} />)}
      </div>
      {row.note && <span style={{ position: "absolute", left: `${NOTE_X}pt`, top: 0 }}>{row.note}</span>}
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
          <div style={{ ...PP_SERIF, position: "absolute", left: 0, top: `${TOP_FIRST - 10}pt`, width: `${PAGE_W}pt`, textAlign: "center", fontSize: "13pt", fontWeight: 700 }}>{TITLE}</div>
          <div style={{ position: "absolute", left: `${NUM_X}pt`, top: `${TOP_FIRST + 3}pt`, width: `${DOT_X1 - NUM_X}pt`, height: 0, borderTop: `0.7pt solid ${RULE_C}` }} />
        </>
      )}
      <div style={{ position: "absolute", left: 0, top: `${TOP_FIRST + (isFirst ? 34 : 6)}pt`, width: `${DOT_X1}pt` }}>
        {idxs.map((ri) => <FormulaRow key={ri} row={rows[ri]} />)}
      </div>
    </>
  );
}
