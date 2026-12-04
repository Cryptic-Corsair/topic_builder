"use client";

/**
 * ms-render.tsx — the live HTML mark scheme.
 *
 * Mirrors pdf.ts's MS engine: the Quanta MS cover (drawMsCover), the flow
 * pages ("About this paper", General Marking Guidance + notes — same text),
 * and the three-column tables (Question Number / Answer / Mark) with the
 * measured grey header, MCQ rows, written rows (bullets, per-point marks,
 * guidance, examples, images, QWC award tables + indicative content) and
 * grey "Total for question" rows. Geometry from paper-layout.ts.
 */

import {
  PAGE_W, PAGE_H, HEADFILL, INK, ACCENT, ACCENT_SOFT, LINE_SOFT, MUTED_C, CHIP_FILL,
  MS_MCQ, MS_W, MS_PT_END, MS_BULLET_X, MS_TEXT_X, MS_ANS_X, MS_EX_X, MS_EX_HDR_X,
  MS_PT_GAP, MS_TOTAL_H, IC_GRID_H, IC_ROWS, IC_COL_W, STRUCT_TEXTS, STRUCT_HDR, STRUCT_COLS,
  ZOOM, baselineZero, baselineOffset, SANS_METRICS, SERIF_METRICS, CARLITO_METRICS,
} from "@/lib/paper-layout";
import { msTokenize, cleanMsText, splitMcqBlob, planQwcHtml, type Run } from "@/lib/paper-text";
import type { PaperMeta } from "@/lib/paper-meta";
import type { Question } from "@/lib/types";
import registryJson from "@/lib/paper-registry.json";
import { Runs } from "./rich";
import { PP_CAR, PP_SERIF, PP_SANS, accentPairOf } from "./qp-render";
import type { PaperSettings } from "@/lib/paper-settings";

const REG = registryJson as unknown as {
  papers: Record<string, { msQualLine?: string }>;
};
function msQualLine(meta: PaperMeta): string {
  return REG.papers[meta.paperCode]?.msQualLine ?? "";
}

/* -------------------------------------------------------------- front matter */

export interface FlowItem {
  kind: "h1" | "h2" | "p" | "bullet" | "num" | "gap" | "indent";
  text?: string;
  gapAfter?: number;
}

export const ABOUT_ITEMS: FlowItem[] = [
  { kind: "h1", text: "About this paper" },
  { kind: "p", text: "This topical paper is compiled from publicly available Pearson Edexcel International Advanced Level question papers and mark schemes. Questions are selected by topic so that a single paper targets one area of the specification, and every question keeps its original wording, figures and mark allocation. Every mark scheme in this publication is generated from the official Pearson Edexcel mark scheme for the source question." },
  { kind: "gap", gapAfter: 60 },
];

export const GUIDANCE_ITEMS: FlowItem[] = [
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
];

/* ------------------------------------------------------------------ planning */

export interface MsPt {
  kind: "point" | "example";
  text: string;
  guidance: string[];
  marks: number | null;
  image?: { path: string; dw: number; dh: number };
}

export type MsRow =
  | { kind: "header"; tbl: "mcq" | "w"; h: number }
  | { kind: "mcqRow"; tbl: "mcq"; label: string; correct: string; note: string; distractors: string[] }
  | { kind: "wRow"; tbl: "w"; label: string; pts: MsPt[]; total: number | null }
  | { kind: "qwcRow"; tbl: "w"; label: string; intro: string; ics: Array<{ num: string; main: string; ors: string[] }>; total: number | null }
  | { kind: "totalRow"; tbl: "w"; label: string; total: number; h: number };

/** natural MS-figure size from probed pixel dims (px / ZOOM = pt, pdf.ts) */
export function msImageSize(path: string, dims: Map<string, { w: number; h: number }>): { dw: number; dh: number } | null {
  const d = dims.get(path);
  if (!d) return null;
  const nat = { w: d.w / ZOOM, h: d.h / ZOOM };
  const scale = Math.min((MS_W.c2 - 12 - MS_ANS_X) / nat.w, 240 / nat.h, 1);
  return { dw: nat.w * scale, dh: nat.h * scale };
}

/** buildMsTables port: rows in paper numbering, source labels remapped (C2) */
export function planMsRows(
  questions: Question[],
  numById: Map<string, number>,
  figDims: Map<string, { w: number; h: number }>,
): MsRow[] {
  const rows: MsRow[] = [];
  const mcqs = questions.filter((q) => q.type === "mcq");
  const written = questions.filter((q) => q.type !== "mcq");

  if (mcqs.length) {
    rows.push({ kind: "header", tbl: "mcq", h: MS_MCQ.hdrH });
    for (const q of mcqs) {
      const num = numById.get(q.questionId) ?? 0;
      const blob = (q.ms.rows ?? []).flatMap((r) => r.markingPoints).map((p) => p.text).join(" ");
      const { correct, note, distractors } = blob
        ? splitMcqBlob(blob)
        : { correct: `${q.ms.correctOption ?? ""} is the correct answer`, note: "", distractors: [] as string[] };
      rows.push({ kind: "mcqRow", tbl: "mcq", label: String(num), correct, note, distractors });
    }
  }

  for (const q of written) {
    rows.push({ kind: "header", tbl: "w", h: MS_W.hdrH });
    const newNum = numById.get(q.questionId) ?? q.number;
    const remapLabel = (label: string | null | undefined): string => {
      const t = (label ?? "").trim();
      const m = t.match(/^(\d+)(.*)$/);
      if (m && Number(m[1]) === q.number) return `${newNum}${m[2]}`;
      return t || String(newNum);
    };
    const qrows = q.ms.rows ?? [];
    let sum = 0;
    for (const row of qrows) {
      const blob = (row.markingPoints ?? []).map((p) => p.text).join(" ");
      const isQwc = /^This question assesses/i.test(blob.trim());
      const rowTotal = row.marks ?? null;
      sum += rowTotal ?? 0;
      if (isQwc) {
        const { intro, ics } = planQwcHtml(blob);
        rows.push({ kind: "qwcRow", tbl: "w", label: remapLabel(row.label), intro, ics, total: rowTotal });
      } else {
        const pts: MsPt[] = [];
        for (const pt of row.markingPoints ?? []) {
          if (pt.image) {
            const size = msImageSize(pt.image, figDims);
            if (size) {
              pts.push({ kind: "point", text: "", guidance: [], marks: pt.marks, image: { path: pt.image, ...size } });
              continue;
            }
          }
          const cleaned = cleanMsText(pt.text);
          const exSplit = cleaned.split(/Example (?:of )?calculation[:\s]*/i);
          const pre = (exSplit[0] ?? "").replace(/\s+$/g, "");
          const exBody = exSplit.length > 1 ? exSplit.slice(1).join(" ").trim() : "";
          if (pre) {
            const guidance = (pt.guidance ?? []).map(cleanMsText).filter(Boolean);
            pts.push({ kind: "point", text: pre, guidance, marks: pt.marks });
          }
          if (exBody) {
            pts.push({ kind: "example", text: exBody, guidance: [], marks: null });
          }
        }
        rows.push({ kind: "wRow", tbl: "w", label: remapLabel(row.label), pts, total: rowTotal });
      }
    }
    rows.push({ kind: "totalRow", tbl: "w", label: `Total for question ${newNum}`, total: q.ms.total ?? sum, h: MS_TOTAL_H });
  }
  return rows;
}

/* ------------------------------------------------------------------ render */

/* engine baseline anchors inside table cells (drawMsHeaderRow / drawMsRow):
 * text is drawn with its BASELINE at yTop + offset — a CSS line box eats
 * baselineOffset(L,S) before the glyphs, so absolute cell text uses
 * lineHeight 0 with top = anchor − baselineZero (serif 11pt → 3.71pt). */
const SERIF11_Z = baselineZero(11);
const SERIF11_LH126 = baselineOffset(12.6, 11);

/* Table rules: the engine strokes 0.6pt lines CENTRED on the cell path and
 * shared edges print as ONE 0.6 line. CSS borders would fatten shared edges
 * to 1.2pt and add 1.2pt to every measured row height — so cells draw an
 * outline pulled 0.3pt inside: zero layout impact, identical ink geometry. */
const CELL_OUTLINE = { outline: `0.6pt solid ${INK}`, outlineOffset: "-0.3pt" } as const;

function MsHeaderRow({ tbl }: { tbl: "mcq" | "w" }) {
  const g = tbl === "mcq" ? MS_MCQ : MS_W;
  return (
    <div style={{ position: "relative", height: `${g.hdrH}pt`, background: HEADFILL, ...CELL_OUTLINE, ...PP_SERIF }}>
      <div style={{ position: "absolute", left: `${g.c1 - g.x0 - 0.3}pt`, top: 0, bottom: 0, width: 0, borderLeft: `0.6pt solid ${INK}` }} />
      <div style={{ position: "absolute", left: `${g.c2 - g.x0 - 0.3}pt`, top: 0, bottom: 0, width: 0, borderLeft: `0.6pt solid ${INK}` }} />
      {/* engine: Question/Answer/Mark baseline +10.4; Number +24.0 (mcq) / +32.1 (written) */}
      <div style={{ position: "absolute", left: "5.6pt", top: `${10.4 - SERIF11_Z}pt`, fontSize: "11pt", lineHeight: 0 }}>Question</div>
      <div style={{ position: "absolute", left: "5.6pt", top: `${(tbl === "mcq" ? 24.0 : 32.1) - SERIF11_Z}pt`, fontSize: "11pt", lineHeight: 0 }}>Number</div>
      <div style={{ position: "absolute", left: `${(tbl === "mcq" ? 95.4 : 96.6) - g.x0}pt`, top: `${10.4 - SERIF11_Z}pt`, fontSize: "11pt", lineHeight: 0 }}>Answer</div>
      <div style={{ position: "absolute", left: `${g.c2 - g.x0 + 5.5}pt`, top: `${10.4 - SERIF11_Z}pt`, fontSize: "11pt", lineHeight: 0 }}>Mark</div>
    </div>
  );
}

function MarkCell({ value, bold = true, bottom = 12 }: { value: string; bold?: boolean; bottom?: number }) {
  const g = value === "(1)" ? MS_MCQ : MS_W;
  return (
    <div style={{ position: "absolute", left: `${g.c2 - g.x0}pt`, right: 0, top: 0, bottom: 0 }}>
      {/* engine: mark baseline at rowBottom − bottom; the 16.5 line box eats
       * 4.54pt below its baseline — shorten `bottom` by exactly that */}
      <div style={{ ...PP_SERIF, position: "absolute", left: 0, right: 0, bottom: `${bottom - (16.5 - baselineOffset(16.5, 11))}pt`, textAlign: "center", fontSize: "11pt", fontWeight: bold ? 700 : 400 }}>
        {value}
      </div>
    </div>
  );
}

function PointMark({ marks }: { marks: number }) {
  return (
    <span style={{ position: "absolute", right: "-1.4pt", top: `${SERIF11_LH126 - SERIF11_Z}pt`, lineHeight: 0, ...PP_SERIF, fontSize: "11pt" }}>
      ({marks})
    </span>
  );
}

function MsWrittenRow({ row }: { row: Extract<MsRow, { kind: "wRow" }> }) {
  const g = MS_W;
  const answerW = g.c2 - MS_TEXT_X - 8;
  return (
    <div style={{ position: "relative", ...CELL_OUTLINE, ...PP_SERIF }}>
      <div style={{ position: "absolute", left: `${g.c1 - g.x0 - 0.3}pt`, top: 0, bottom: 0, width: 0, borderLeft: `0.6pt solid ${INK}` }} />
      <div style={{ position: "absolute", left: `${g.c2 - g.x0 - 0.3}pt`, top: 0, bottom: 0, width: 0, borderLeft: `0.6pt solid ${INK}` }} />
      {/* engine: label baseline yTop+10.8; first content baseline yTop+11.2;
       * h = 11.2 + Σ(lines·12.6 + 13.5) − 1.3 → paddings pin both the
       * baselines and the measured height to the engine's */}
      <div style={{ ...PP_SERIF, position: "absolute", left: "5.6pt", top: `${10.8 - SERIF11_Z}pt`, fontSize: "11pt", lineHeight: 0, fontWeight: 700, width: `${g.c1 - g.x0 - 8}pt` }}>
        {row.label}
      </div>
      <div style={{ marginLeft: `${MS_ANS_X - g.x0}pt`, marginRight: `${g.x1 - g.c2}pt`, paddingTop: `${11.2 - SERIF11_LH126}pt`, paddingBottom: `${9.9 - (11.2 - SERIF11_LH126)}pt`, position: "relative" }}>
        {row.pts.map((pt, i) => {
          if (pt.image) {
            return (
              // engine: image top = point start + 2; mark baseline AT the point
              // start; h = 2 + dh + 12.6 + 13.5 (the 12.6 is the mark line)
              <div key={i} style={{ position: "relative", marginTop: "2pt", marginBottom: `${MS_PT_GAP}pt`, paddingBottom: "12.6pt" }}>
                <img src={pt.image.path} alt="" style={{ display: "block", width: `${pt.image.dw}pt`, height: `${pt.image.dh}pt` }} draggable={false} />
                {pt.marks != null && (
                  <span style={{ position: "absolute", right: "-1.4pt", top: `${-2 - baselineZero(11)}pt`, lineHeight: 0, ...PP_SERIF, fontSize: "11pt" }}>
                    ({pt.marks})
                  </span>
                )}
              </div>
            );
          }
          if (pt.kind === "example") {
            return (
              <div key={i} style={{ position: "relative", marginBottom: `${MS_PT_GAP}pt`, paddingBottom: "12.3pt" }}>
                {/* engine: header baseline at point start, underline +1.4, lines
                 * at +13.8 pitch; the example point plans 12.3pt MORE than it
                 * draws (measured booklet gap) — pad the container with it */}
                <div style={{ position: "relative", height: "13.8pt", width: `${g.c2 - MS_EX_HDR_X - 8}pt`, marginLeft: `${MS_EX_HDR_X - MS_ANS_X}pt` }}>
                  <span style={{ ...PP_SERIF, fontSize: "12pt", lineHeight: 0, position: "absolute", left: 0, top: `${-baselineZero(12)}pt`, textDecoration: "underline", textUnderlineOffset: "1.4pt", textDecorationThickness: "0.6pt" }}>
                    Example of calculation
                  </span>
                </div>
                <div style={{ fontSize: "11pt", lineHeight: "13.8pt", position: "relative", width: `${g.c2 - MS_EX_X - 8}pt`, marginLeft: `${MS_EX_X - MS_ANS_X}pt`, whiteSpace: "break-spaces", transform: `translateY(${-baselineOffset(13.8, 11)}pt)` }}>
                  <Runs words={msTokenize(pt.text, false)} />
                </div>
              </div>
            );
          }
          return (
            <div key={i} style={{ position: "relative", marginBottom: `${MS_PT_GAP}pt` }}>
              <div style={{ position: "relative", fontSize: "11pt", lineHeight: "12.6pt", width: `${answerW}pt`, marginLeft: `${MS_TEXT_X - MS_ANS_X}pt`, whiteSpace: "break-spaces" }}>
                <span style={{ position: "absolute", left: `${MS_BULLET_X - MS_TEXT_X}pt`, top: 0 }}>{"\u2022"}</span>
                <Runs words={msTokenize(pt.text, false)} />
                {pt.marks != null && <PointMark marks={pt.marks} />}
              </div>
              {pt.guidance.map((gd, gi) => (
                <div key={gi} style={{ position: "relative", fontSize: "11pt", lineHeight: "12.6pt", width: `${answerW}pt`, marginLeft: `${MS_TEXT_X - MS_ANS_X}pt`, whiteSpace: "break-spaces" }}>
                  <Runs words={/^or\b/i.test(gd) ? msTokenize(`**${gd.slice(0, 2)}**${gd.slice(2)}`, true) : msTokenize(gd, false)} />
                </div>
              ))}
            </div>
          );
        })}
        {row.total != null && row.total > 0 && <MarkCell value={`(${row.total})`} bottom={12} />}
      </div>
    </div>
  );
}

/** QWC boilerplate: IC award grid + structure table (fixed content, measured) */
function IcGrid() {
  const hdrs: Array<[string, string]> = [["IC points", ""], ["IC mark", ""], ["Max linkage", "mark available"], ["Max final", "mark"]];
  return (
    <div style={{ position: "relative", width: `${IC_COL_W.reduce((a, b) => a + b, 0)}pt`, height: `${IC_GRID_H}pt`, ...CELL_OUTLINE, ...PP_SERIF }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: "36.1pt", height: 0, borderTop: `0.6pt solid ${INK}` }} />
      {IC_COL_W.map((w, c) => c > 0 ? (
        <div key={c} style={{ position: "absolute", left: `${IC_COL_W.slice(0, c).reduce((a, b) => a + b, 0) - 0.3}pt`, top: 0, bottom: 0, width: 0, borderLeft: `0.6pt solid ${INK}` }} />
      ) : null)}
      {/* engine: first header baseline yTop+10.4, second +22.7 */}
      {hdrs.map(([l1, l2], c) => {
        const left = IC_COL_W.slice(0, c).reduce((a, b) => a + b, 0);
        return (
          <div key={c} style={{ position: "absolute", left: `${left}pt`, top: 0, width: `${IC_COL_W[c]}pt`, textAlign: "center" }}>
            <div style={{ fontSize: "10pt", lineHeight: 0, marginTop: `${10.4 - baselineZero(10)}pt` }}>{l1}</div>
            {l2 ? <div style={{ fontSize: "10pt", lineHeight: 0, marginTop: `${22.7 - baselineZero(10)}pt` }}>{l2}</div> : null}
          </div>
        );
      })}
      {IC_ROWS.map((r, ri) => {
        const top = 36.4 + ri * 18.4;
        return (
          <div key={ri}>
            {ri > 0 ? <div style={{ position: "absolute", left: 0, right: 0, top: `${top - 0.3}pt`, height: 0, borderTop: `0.6pt solid ${INK}` }} /> : null}
            {/* engine: value baseline ry+11.6 */}
            {r.map((v, c) => (
              <div key={c} style={{ position: "absolute", left: `${IC_COL_W.slice(0, c).reduce((a, b) => a + b, 0)}pt`, top: `${top + 11.6 - baselineZero(8)}pt`, width: `${IC_COL_W[c]}pt`, textAlign: "center", fontSize: "8pt", lineHeight: 0, fontWeight: c === 0 || c === 3 ? 700 : 400 }}>
                {v}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function StructureTable() {
  /* engine: header text baseline yTop+10.4 (+12.1 per wrap line), rows +10.2;
   * header row height 13 + lines·12.1, data rows 5 + lines·12.1 — paddings
   * pin both the baselines and the measured heights to the engine's */
  const z9 = baselineZero(9);
  const o121 = baselineOffset(12.1, 9);
  return (
    <div style={{ width: `${STRUCT_COLS[0] + STRUCT_COLS[1]}pt`, ...PP_SERIF }}>
      <div style={{ display: "flex", border: `0.6pt solid ${INK}`, position: "relative" }}>
        <div style={{ width: `${STRUCT_COLS[0]}pt`, borderRight: `0.6pt solid ${INK}` }} />
        <div style={{ width: `${STRUCT_COLS[1]}pt`, fontSize: "9pt", lineHeight: "12.1pt", padding: `${10.4 - o121}pt 5.5pt ${(13 - (10.4 - o121))}pt 5.5pt` }}>
          <Runs words={msTokenize(STRUCT_HDR, false)} />
        </div>
      </div>
      {STRUCT_TEXTS.map((t, r) => (
        <div key={r} style={{ display: "flex", border: `0.6pt solid ${INK}`, borderTop: 0, position: "relative" }}>
          <div style={{ width: `${STRUCT_COLS[0]}pt`, borderRight: `0.6pt solid ${INK}`, fontSize: "9pt", lineHeight: "12.1pt", padding: `${10.2 - o121}pt 5.5pt ${(5 - (10.2 - o121))}pt 5.5pt` }}>
            <Runs words={msTokenize(t, false)} />
          </div>
          <div style={{ width: `${STRUCT_COLS[1]}pt`, textAlign: "center", fontSize: "9pt", lineHeight: 0, paddingTop: `${10.2 - z9}pt` }}>{String(2 - r)}</div>
        </div>
      ))}
    </div>
  );
}

function MsQwcRow({ row }: { row: Extract<MsRow, { kind: "qwcRow" }> }) {
  const g = MS_W;
  return (
    <div style={{ position: "relative", border: `0.6pt solid ${INK}`, ...PP_SERIF }}>
      <div style={{ position: "absolute", left: `${g.c1 - g.x0}pt`, top: 0, bottom: 0, width: 0, borderLeft: `0.6pt solid ${INK}` }} />
      <div style={{ position: "absolute", left: `${g.c2 - g.x0}pt`, top: 0, bottom: 0, width: 0, borderLeft: `0.6pt solid ${INK}` }} />
      <div style={{ ...PP_SERIF, position: "absolute", left: "5.6pt", top: `${10.8 - SERIF11_Z}pt`, fontSize: "11pt", lineHeight: 0, fontWeight: 700, width: `${g.c1 - g.x0 - 8}pt` }}>
        {row.label}
      </div>
      {/* engine: intro baselines from yTop+11.2 at 13.65; h = 11.2 + qwc.h − 1.3 */}
      <div style={{ marginLeft: `${MS_ANS_X - g.x0}pt`, marginRight: `${g.x1 - g.c2}pt`, paddingTop: `${11.2 - baselineOffset(13.65, 11)}pt`, paddingBottom: `${9.9 - (11.2 - baselineOffset(13.65, 11))}pt`, position: "relative" }}>
        <div style={{ fontSize: "11pt", lineHeight: "13.65pt", width: `${g.c2 - MS_ANS_X - 8}pt` }}>
          <Runs words={msTokenize(row.intro, false)} />
        </div>
        <div style={{ height: "13pt" }} />
        <IcGrid />
        <div style={{ height: "12.1pt" }} />
        <StructureTable />
        {/* engine: +32.4 to the "Indicative content" BASELINE, +26.1 to the
         * first IC item baseline — the 16.5 line box eats 11.96 above and
         * 4.54 below its baseline, so the spacers absorb exactly that */}
        <div style={{ height: `${32.4 - (16.5 - baselineOffset(16.5, 11))}pt` }} />
        <div style={{ fontSize: "11pt", fontWeight: 700 }}>Indicative content</div>
        <div style={{ height: `${26.1 - (16.5 - baselineOffset(16.5, 11))}pt` }} />
        {row.ics.map((ic, i) => (
          <div key={i} style={{ marginBottom: "3.2pt" }}>
            <div style={{ position: "relative", fontSize: "11pt", lineHeight: "12.6pt", width: `${g.c2 - 124 - 8}pt`, marginLeft: "27.2pt" }}>
              <span style={{ position: "absolute", left: "-27.2pt", top: `${SERIF11_LH126 - SERIF11_Z}pt`, lineHeight: 0 }}>{ic.num}</span>
              <Runs words={msTokenize(ic.main, false)} />
            </div>
            {ic.ors.map((o, oi) => (
              <div key={oi} style={{ fontSize: "11pt", lineHeight: "12.6pt", width: `${g.c2 - MS_TEXT_X - 8}pt`, marginLeft: `${MS_TEXT_X - MS_ANS_X}pt`, marginTop: "1.6pt" }}>
                <Runs words={msTokenize(o, false)} />
              </div>
            ))}
          </div>
        ))}
        {row.total != null && row.total > 0 && <MarkCell value={`(${row.total})`} bottom={12} />}
      </div>
    </div>
  );
}

function MsMcqRow({ row }: { row: Extract<MsRow, { kind: "mcqRow" }> }) {
  const g = MS_MCQ;
  const width = g.c2 - MS_ANS_X - 10;
  return (
    <div style={{ position: "relative", border: `0.6pt solid ${INK}`, ...PP_SERIF }}>
      <div style={{ position: "absolute", left: `${g.c1 - g.x0}pt`, top: 0, bottom: 0, width: 0, borderLeft: `0.6pt solid ${INK}` }} />
      <div style={{ position: "absolute", left: `${g.c2 - g.x0}pt`, top: 0, bottom: 0, width: 0, borderLeft: `0.6pt solid ${INK}` }} />
      {/* engine: label baseline +10.4; first answer line +10.4 at 12.7 pitch;
       * h = 10.4 + (nLines−1)·12.7 + 4.2 */}
      <div style={{ ...PP_SERIF, position: "absolute", left: "5.6pt", top: `${10.4 - SERIF11_Z}pt`, fontSize: "11pt", lineHeight: 0, fontWeight: 700, width: `${g.c1 - g.x0 - 8}pt` }}>
        {row.label}
      </div>
      <div style={{ marginLeft: `${MS_ANS_X - g.x0}pt`, marginRight: `${g.x1 - g.c2}pt`, paddingTop: `${10.4 - baselineOffset(12.7, 11)}pt`, paddingBottom: `${1.9 - (10.4 - baselineOffset(12.7, 11))}pt`, position: "relative" }}>
        {row.correct && (
          <div style={{ fontSize: "11pt", lineHeight: "12.7pt", width: `${width}pt`, whiteSpace: "break-spaces" }}>
            <Runs words={msTokenize(row.note ? `**${row.correct}** ${row.note}` : `**${row.correct}**`, true)} />
          </div>
        )}
        <div style={{ height: "12.7pt" }} />
        {row.distractors.map((d, i) => (
          <div key={i} style={{ fontSize: "11pt", lineHeight: "12.7pt", width: `${width}pt` }}>
            <Runs words={msTokenize(d, false)} />
          </div>
        ))}
        <MarkCell value="(1)" bottom={11.4} />
      </div>
    </div>
  );
}

function MsTotalRow({ row }: { row: Extract<MsRow, { kind: "totalRow" }> }) {
  const g = MS_W;
  return (
    <div style={{ position: "relative", height: `${row.h}pt`, background: HEADFILL, border: `0.6pt solid ${INK}`, ...PP_SERIF }}>
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${g.c1 - g.x0}pt`, borderRight: `0.6pt solid ${INK}`, background: HEADFILL }} />
      {/* engine: label and value baselines at yTop+10.5 */}
      <div style={{ ...PP_SERIF, position: "absolute", left: `${MS_ANS_X - g.x0}pt`, top: `${10.5 - SERIF11_Z}pt`, fontSize: "11pt", lineHeight: 0, fontWeight: 700 }}>
        {row.label}
      </div>
      <div style={{ ...PP_SERIF, position: "absolute", left: `${g.c2 - g.x0}pt`, right: 0, top: `${10.5 - SERIF11_Z}pt`, textAlign: "center", fontSize: "11pt", lineHeight: 0, fontWeight: 700 }}>
        {row.total}
      </div>
    </div>
  );
}

export function MsRowView({ row }: { row: MsRow }) {
  switch (row.kind) {
    case "header": return <MsHeaderRow tbl={row.tbl} />;
    case "mcqRow": return <MsMcqRow row={row} />;
    case "wRow": return <MsWrittenRow row={row} />;
    case "qwcRow": return <MsQwcRow row={row} />;
    case "totalRow": return <MsTotalRow row={row} />;
  }
}

/* --------------------------------------------------------------- MS cover */

export function CoverMS({ meta, dateLabel, orgName, settings }: { meta: PaperMeta; dateLabel: string; orgName: string; settings?: PaperSettings }) {
  /* engine drawMsCover draws at BASELINES — every top here is the baseline
   * minus the Liberation Sans/Serif lineHeight-0 offset. Paper studio:
   * accent recolours the furniture; orgSub rides under the institution. */
  const accent = settings ? accentPairOf(settings).accent : ACCENT;
  const accentSoft = settings ? accentPairOf(settings).accentSoft : ACCENT_SOFT;
  const zs = (s: number) => baselineZero(s, SANS_METRICS); // Liberation Sans
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      {orgName ? (
        <div style={{ ...PP_SANS, position: "absolute", left: "42.5pt", top: `${52.5 - zs(16)}pt`, fontSize: "16pt", lineHeight: 0, fontWeight: 700, color: INK, letterSpacing: "2.6pt", maxWidth: "340pt", overflow: "hidden", whiteSpace: "nowrap" }}>
          {orgName}
        </div>
      ) : null}
      {orgName && settings?.orgSub ? (
        <div style={{ ...PP_SANS, position: "absolute", left: "42.5pt", top: `${64.5 - zs(7.5)}pt`, fontSize: "7.5pt", lineHeight: 0, letterSpacing: "1.2pt", color: MUTED_C, maxWidth: "340pt", overflow: "hidden", whiteSpace: "nowrap" }}>
          {settings.orgSub}
        </div>
      ) : null}
      <div style={{ ...PP_SANS, position: "absolute", right: "43.4pt", top: `${39.5 - zs(7.5)}pt`, fontSize: "7.5pt", lineHeight: 0, fontWeight: 700, letterSpacing: "1.6pt", color: MUTED_C }}>MARK SCHEME</div>
      <div style={{ position: "absolute", left: "42.5pt", top: "74pt", width: "108pt", height: "2.6pt", background: accent }} />
      <div style={{ position: "absolute", left: "154.5pt", top: "75.7pt", right: "42.5pt", height: "0.7pt", background: LINE_SOFT }} />

      <div style={{ position: "absolute", left: "42.5pt", top: "224pt", width: "30pt", height: "4pt", background: accent }} />
      <div style={{ ...PP_SANS, position: "absolute", left: "42.5pt", top: `${262 - zs(32)}pt`, fontSize: "32pt", lineHeight: 0, fontWeight: 700, color: INK }}>Mark Scheme</div>
      <div style={{ ...PP_SANS, position: "absolute", left: "42.5pt", top: `${284 - zs(12.5)}pt`, fontSize: "12.5pt", lineHeight: 0, color: MUTED_C }}>Guidance for marking the accompanying topical question paper</div>
      <div style={{ ...PP_SERIF, position: "absolute", left: "42.5pt", top: `${310 - baselineZero(16)}pt`, fontSize: "16pt", lineHeight: 0 }}>{dateLabel}</div>

      <div style={{ position: "absolute", left: "42.5pt", top: "326pt", width: "150pt", height: "54pt", borderRadius: "8pt", background: accent }}>
        <div style={{ ...PP_SANS, position: "absolute", left: "12pt", top: `${342 - zs(7.5)}pt`, fontSize: "7.5pt", lineHeight: 0, fontWeight: 700, letterSpacing: "1.5pt", color: accentSoft }}>PAPER REFERENCE</div>
        <div style={{ ...PP_SANS, position: "absolute", left: "12pt", top: `${366 - zs(19)}pt`, fontSize: "19pt", lineHeight: 0, fontWeight: 700, color: "#fff" }}>{meta.paperCode}</div>
      </div>
      <div style={{ position: "absolute", left: "202.5pt", top: "326pt", width: "175pt", height: "54pt", borderRadius: "8pt", border: `1.1pt solid ${LINE_SOFT}`, background: CHIP_FILL }}>
        <div style={{ ...PP_SANS, position: "absolute", left: "12pt", top: `${342 - zs(7.5)}pt`, fontSize: "7.5pt", lineHeight: 0, fontWeight: 700, letterSpacing: "1.5pt", color: MUTED_C }}>SUBJECT</div>
        <div style={{ ...PP_SANS, position: "absolute", left: "12pt", top: `${364 - zs(13.5)}pt`, fontSize: "13.5pt", lineHeight: 0, fontWeight: 700, color: INK }}>{meta.subjectDisplay} — Unit {meta.unit}</div>
      </div>
      <div style={{ position: "absolute", left: "387.5pt", top: "326pt", right: "42.5pt", height: "54pt", borderRadius: "8pt", border: `1.1pt solid ${LINE_SOFT}`, background: CHIP_FILL }}>
        <div style={{ ...PP_SANS, position: "absolute", left: "12pt", top: `${342 - zs(7.5)}pt`, fontSize: "7.5pt", lineHeight: 0, fontWeight: 700, letterSpacing: "1.5pt", color: MUTED_C }}>TOPIC</div>
        <div style={{ ...PP_SANS, position: "absolute", left: "12pt", top: `${364 - zs(11.5)}pt`, fontSize: "11.5pt", lineHeight: 0, fontWeight: 700, color: INK }}>{meta.unitLabel.replace(/^Unit \d+ \u00b7 /, "")}</div>
      </div>

      <div style={{ ...PP_SANS, position: "absolute", left: "42.5pt", top: `${424 - zs(12)}pt`, fontSize: "12pt", lineHeight: 0, color: MUTED_C, width: "500pt" }}>
        {msQualLine(meta)}
      </div>
      <div style={{ ...PP_SANS, position: "absolute", left: "42.5pt", top: `${446 - zs(12)}pt`, fontSize: "12pt", lineHeight: 0, color: MUTED_C }}>
        Topical Paper: {meta.unitLabel.replace(/^Unit \d+ \u00b7 /, "")}
      </div>
      <div style={{ ...PP_SANS, position: "absolute", left: "42.5pt", top: `${472 - baselineOffset(17, 10.5, SANS_METRICS)}pt`, fontSize: "10.5pt", color: MUTED_C, lineHeight: "17pt" }}>
        Every mark scheme in this publication is generated from the official Pearson Edexcel<br />
        mark scheme for the source question.
      </div>
    </div>
  );
}

/* --------------------------------------------------------- flow page render */

export function FlowItemView({ item }: { item: FlowItem }) {
  if (item.kind === "gap") return <div style={{ height: `${item.gapAfter ?? 10}pt` }} />;
  const size = item.kind === "h1" ? 11.5 : item.kind === "h2" ? 10.8 : 10.6;
  const lh = item.kind === "h1" ? 16 : item.kind === "h2" ? 14 : 12.9;
  const indent = item.kind === "bullet" ? 14 : item.kind === "num" ? 24 : item.kind === "indent" ? 24 : 0;
  const bold = item.kind === "h1" || item.kind === "h2";
  const words: Run[][] = msTokenize(item.text ?? "", item.kind !== "num");
  /* engine msFlow puts the first BASELINE at the item's y — pull the line box
   * up by its half-leading+ascent; the marker spans sit on the same baseline */
  const up = baselineOffset(lh, size, CARLITO_METRICS);
  return (
    <div style={{ ...PP_CAR, position: "relative", paddingLeft: `${indent}pt`, fontSize: `${size}pt`, lineHeight: `${lh}pt`, fontWeight: bold ? 700 : 400, color: INK, marginBottom: "2pt", transform: `translateY(${-up}pt)` }}>
      {item.kind === "bullet" && <span style={{ position: "absolute", left: 0, top: `${up - baselineZero(size, CARLITO_METRICS)}pt`, lineHeight: 0 }}>{"\u2022"}</span>}
      {item.kind === "indent" && <span style={{ position: "absolute", left: "10pt", fontSize: "9.5pt", lineHeight: 0, top: `${up - baselineZero(9.5, CARLITO_METRICS)}pt` }}>{"\u2022"}</span>}
      {item.kind === "num" && <span style={{ position: "absolute", left: 0, top: `${up - baselineZero(size, CARLITO_METRICS)}pt`, lineHeight: 0, fontWeight: 700 }}>{(item.text ?? "").split(" ")[0]}</span>}
      <Runs words={item.kind === "num" ? words.map((w) => w.filter((r) => r.text !== (item.text ?? "").split(" ")[0])) : words} />
    </div>
  );
}
