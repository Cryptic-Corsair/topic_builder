/**
 * Quanta — Audit, Roadmap & Blueprint (docx generator)
 */
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  ImageRun, PageBreak, Header, Footer, PageNumber, NumberFormat,
  AlignmentType, HeadingLevel, WidthType, BorderStyle, ShadingType,
  TableLayoutType, SectionType, TableOfContents,
} = require("docx");
const fs = require("fs");

/* ---------------- palette (GO-1 Graphite Orange — PRD/proposal) ---------------- */
const PAL = {
  bg: "1A2330", primary: "FFFFFF", accent: "D4875A",
  cover: { titleColor: "FFFFFF", subtitleColor: "B0B8C0", metaColor: "90989F", footerColor: "687078" },
  table: { headerBg: "D4875A", headerText: "FFFFFF", accentLine: "D4875A", innerLine: "DDD0C8", surface: "F8F0EB" },
};
const BODY_COLOR = "1A1A1A";
const HEAD_COLOR = "1A2330";

const noBorders = {
  top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE },
  left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE },
};
const allNoBorders = {
  top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE },
  left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE },
  insideHorizontal: { style: BorderStyle.NONE }, insideVertical: { style: BorderStyle.NONE },
};

/* ---------------- title layout helpers (from design-system) ---------------- */
function splitTitleLines(title, charsPerLine) {
  if (title.length <= charsPerLine) return [title];
  const breakAfter = new Set([...",.;:!?", ..."-_/", " ", "\t"]);
  const lines = [];
  let remaining = title;
  while (remaining.length > charsPerLine) {
    let breakAt = -1;
    for (let i = charsPerLine; i >= Math.floor(charsPerLine * 0.6); i--) {
      if (i < remaining.length && breakAfter.has(remaining[i - 1])) { breakAt = i; break; }
    }
    if (breakAt === -1) {
      const limit = Math.min(remaining.length, Math.ceil(charsPerLine * 1.3));
      for (let i = charsPerLine + 1; i < limit; i++) {
        if (breakAfter.has(remaining[i - 1])) { breakAt = i; break; }
      }
    }
    if (breakAt === -1) breakAt = charsPerLine;
    lines.push(remaining.slice(0, breakAt).trim());
    remaining = remaining.slice(breakAt).trim();
  }
  if (remaining) lines.push(remaining);
  if (lines.length > 1 && lines[lines.length - 1].length <= 2) {
    const last = lines.pop();
    lines[lines.length - 1] += last;
  }
  return lines;
}
function calcTitleLayout(title, maxWidthTwips, preferredPt = 40, minPt = 24) {
  // English text: average char width ~= pt * 11 twips
  const charWidth = (pt) => pt * 11;
  const charsPerLine = (pt) => Math.floor(maxWidthTwips / charWidth(pt));
  let titlePt = preferredPt, lines;
  while (titlePt >= minPt) {
    const cpl = charsPerLine(titlePt);
    if (cpl < 2) { titlePt -= 2; continue; }
    lines = splitTitleLines(title, cpl);
    if (lines.length <= 3) break;
    titlePt -= 2;
  }
  if (!lines || lines.length > 3) {
    lines = splitTitleLines(title, charsPerLine(minPt));
    titlePt = minPt;
  }
  return { titlePt, titleLines: lines };
}
function calcCoverSpacing(params) {
  const {
    titleLineCount = 1, titlePt = 36, hasSubtitle = false,
    hasEnglishLabel = false, metaLineCount = 0,
    fixedHeight = 800, pageHeight = 16838, marginTop = 0, marginBottom = 0,
  } = params;
  const SAFETY = 1200;
  const usableHeight = pageHeight - marginTop - marginBottom - SAFETY;
  const titleHeight = titleLineCount * (titlePt * 23 + 200);
  const subtitleHeight = hasSubtitle ? (12 * 23 + 600) : 0;
  const englishLabelHeight = hasEnglishLabel ? (9 * 23 + 600) : 0;
  const metaHeight = metaLineCount * (10 * 23 + 100);
  const implicitParaHeight = 3 * 300;
  const contentHeight = titleHeight + subtitleHeight + englishLabelHeight + metaHeight + fixedHeight + implicitParaHeight;
  const remainingSpace = usableHeight - contentHeight;
  const safeRemaining = Math.max(remainingSpace, 400);
  const FOOTER_MIN = 800;
  const rawTop = Math.floor(safeRemaining * 0.45);
  const rawBottom = Math.floor(safeRemaining * 0.45);
  const bottomSpacing = Math.max(rawBottom, FOOTER_MIN);
  const topSpacing = Math.max(rawTop - Math.max(0, FOOTER_MIN - rawBottom), 400);
  const midSpacing = Math.max(safeRemaining - topSpacing - bottomSpacing, 0);
  return { topSpacing, midSpacing, bottomSpacing };
}

/* ---------------- cover (Recipe R1) ---------------- */
function buildCoverR1(config) {
  const P = config.palette;
  const padL = 1200, padR = 800;
  const availableWidth = 11906 - padL - padR - 300;
  const { titlePt, titleLines } = calcTitleLayout(config.title, availableWidth, 40, 24);
  const titleSize = titlePt * 2;
  const spacing = calcCoverSpacing({
    titleLineCount: titleLines.length, titlePt,
    hasSubtitle: !!config.subtitle, hasEnglishLabel: !!config.englishLabel,
    metaLineCount: (config.metaLines || []).length,
    fixedHeight: 400,
  });
  const accentLeft = { style: BorderStyle.SINGLE, size: 8, color: P.accent, space: 12 };
  const children = [];
  children.push(new Paragraph({ spacing: { before: spacing.topSpacing } }));
  if (config.englishLabel) {
    children.push(new Paragraph({
      indent: { left: padL, right: padR }, spacing: { after: 500 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: P.accent, space: 8 } },
      children: [new TextRun({
        text: config.englishLabel.split("").join(" "),
        size: 18, color: P.accent, font: { ascii: "Calibri", eastAsia: "SimHei" }, characterSpacing: 40,
      })],
    }));
  }
  for (let i = 0; i < titleLines.length; i++) {
    children.push(new Paragraph({
      indent: { left: padL },
      spacing: { after: i < titleLines.length - 1 ? 100 : 300, line: Math.ceil(titlePt * 23), lineRule: "atLeast" },
      children: [new TextRun({
        text: titleLines[i], size: titleSize, bold: true,
        color: P.cover.titleColor, font: { ascii: "Arial", eastAsia: "SimHei" },
      })],
    }));
  }
  if (config.subtitle) {
    children.push(new Paragraph({
      indent: { left: padL, right: padR }, spacing: { after: 800 },
      children: [new TextRun({
        text: config.subtitle, size: 24, color: P.cover.subtitleColor,
        font: { ascii: "Arial", eastAsia: "Microsoft YaHei" },
      })],
    }));
  }
  for (const line of (config.metaLines || [])) {
    children.push(new Paragraph({
      indent: { left: padL + 200 }, spacing: { after: 80 },
      border: { left: accentLeft },
      children: [new TextRun({
        text: line, size: 24, color: P.cover.metaColor,
        font: { ascii: "Arial", eastAsia: "Microsoft YaHei" },
      })],
    }));
  }
  children.push(new Paragraph({ spacing: { before: spacing.bottomSpacing } }));
  children.push(new Paragraph({
    indent: { left: padL, right: padR },
    border: { top: { style: BorderStyle.SINGLE, size: 2, color: P.accent, space: 8 } },
    spacing: { before: 200 },
    children: [
      new TextRun({ text: config.footerLeft || "", size: 16, color: P.cover.footerColor, font: { ascii: "Arial" } }),
      new TextRun({ text: "                                        " }),
      new TextRun({ text: config.footerRight || "", size: 16, color: P.cover.footerColor, font: { ascii: "Arial" } }),
    ],
  }));
  return [new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: allNoBorders,
    rows: [new TableRow({
      height: { value: 16838, rule: "exact" },
      children: [new TableCell({
        shading: { type: ShadingType.CLEAR, fill: P.bg }, borders: noBorders,
        children,
      })],
    })],
  })];
}

/* ---------------- body building blocks ---------------- */
function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 360, after: 160, line: 312 },
    children: [new TextRun({ text, bold: true, color: HEAD_COLOR, size: 30, font: { ascii: "Arial", eastAsia: "SimHei" } })],
  });
}
function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 260, after: 120, line: 312 },
    children: [new TextRun({ text, bold: true, color: HEAD_COLOR, size: 26, font: { ascii: "Arial", eastAsia: "SimHei" } })],
  });
}
function body(text, opts = {}) {
  const runs = Array.isArray(text) ? text : [new TextRun({ text, size: 22, color: BODY_COLOR, font: { ascii: "Times New Roman", eastAsia: "SimSun" } })];
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    spacing: { line: 312, after: opts.after !== undefined ? opts.after : 120 },
    children: runs,
  });
}
function r(text, o = {}) {
  return new TextRun({ text, size: o.size || 22, bold: o.bold, italics: o.i, color: o.color || BODY_COLOR, font: { ascii: "Times New Roman", eastAsia: "SimSun" } });
}
function bullet(text, boldLead) {
  const runs = [];
  if (boldLead) {
    runs.push(r(boldLead, { bold: true }));
    runs.push(r(" — " + text));
  } else runs.push(r(text));
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { line: 312, after: 80 },
    children: runs,
  });
}
function makeTable(headers, rows, widths, opts = {}) {
  const mkCell = (content, i, isHeader, fill) => new TableCell({
    width: { size: widths[i], type: WidthType.PERCENTAGE },
    margins: { top: 70, bottom: 70, left: 110, right: 110 },
    shading: { type: ShadingType.CLEAR, fill: fill },
    children: [new Paragraph({
      spacing: { line: 312 },
      children: [new TextRun({
        text: String(content), bold: isHeader, size: isHeader ? 20 : 19,
        color: isHeader ? PAL.table.headerText : BODY_COLOR,
        font: { ascii: "Calibri", eastAsia: "Microsoft YaHei" },
      })],
    })],
  });
  const lines = {
    top: { style: BorderStyle.SINGLE, size: 6, color: PAL.table.accentLine },
    bottom: { style: BorderStyle.SINGLE, size: 6, color: PAL.table.accentLine },
    left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE },
    insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: PAL.table.innerLine },
    insideVertical: { style: BorderStyle.NONE },
  };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: lines,
    rows: [
      new TableRow({
        tableHeader: true, cantSplit: true,
        children: headers.map((t, i) => mkCell(t, i, true, PAL.table.headerBg)),
      }),
      ...rows.map((row, ri) => new TableRow({
        cantSplit: true,
        children: row.map((t, i) => mkCell(t, i, false, ri % 2 === 1 ? PAL.table.surface : "FFFFFF")),
      })),
    ],
  });
}
function tableTitle(text) {
  return new Paragraph({
    keepNext: true, spacing: { before: 200, after: 100, line: 312 },
    children: [new TextRun({ text, bold: true, size: 21, color: HEAD_COLOR, font: { ascii: "Arial", eastAsia: "SimHei" } })],
  });
}
function img(path, widthPx, capText) {
  const buf = fs.readFileSync(path);
  const { imageSize } = require("image-size");
  const dim = imageSize(buf);
  const w = widthPx;
  const h = Math.round(w * dim.height / dim.width);
  const out = [new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 160, after: 60 },
    children: [new ImageRun({ data: buf, transformation: { width: w, height: h }, type: "jpg" })],
  })];
  if (capText) out.push(new Paragraph({
    alignment: AlignmentType.CENTER, spacing: { after: 160 },
    children: [new TextRun({ text: capText, size: 18, italics: true, color: "666666", font: { ascii: "Times New Roman" } })],
  }));
  return out;
}

/* ================================================================ content */
const bodyChildren = [];

/* ---- 1. Verdict ---- */
bodyChildren.push(h1("1. Verdict: the engine is sound, the presentation layer is not"));
bodyChildren.push(body([
  r("The intelligence of Quanta is not the problem. The bank holds 96 verified questions across 5 sessions with coordinate-based question cutting, superscript-aware text reconstruction, dual-mode MCQ extraction, mark-scheme parsing for both Pearson table styles, and per-session QA gates. That foundation was built correctly and does not need rebuilding."),
]));
bodyChildren.push(body([
  r("What failed is everything the eye touches. A page-by-page audit of the current export ("),
  r("Quanta-WPH11-Topical-Paper (3).pdf", { i: true }),
  r(", 24 pages), the mark scheme export (10 pages), and the site reveals three distinct problem classes: "),
  r("(1) content-correctness bugs", { bold: true }),
  r(" that a real examiner would spot within seconds — broken unit exponents, a mark scheme numbered against questions that do not exist in the paper, leftover wording addressed to a different paper; "),
  r("(2) flow bugs", { bold: true }),
  r(" — figures separated from their stems across page breaks, orphaned question totals, Section B pages left 30-45% empty; and "),
  r("(3) fidelity gaps", { bold: true }),
  r(" in the exam furniture — cover typography, a fake-looking barcode, missing strip texture, figures that float centered instead of sitting on the text grid."),
]));
bodyChildren.push(body([
  r("None of this is a mystery anymore. Every defect below is located to a page, traced to a specific renderer behaviour, and assigned to exactly one phase of the roadmap in Section 5. The roadmap is deliberately serial: one phase, one gate, one signed-off sample before the next phase starts. That is the direct answer to the juggling problem."),
]));

/* ---- 2. Evidence ---- */
bodyChildren.push(h1("2. Evidence: what the audit found"));
bodyChildren.push(...img("/home/z/my-project/scripts/evidence_montage.jpg", 560,
  "Figure 1 — Audit evidence: (A) unit markup corruption on p13; (B) Q8 figure separated from its stem across pp14-15; (C) mark scheme citing questions 16-18 that do not exist in a 12-question paper."));

bodyChildren.push(h2("2.1 P0 — correctness defects (must be fixed before any cosmetic work)"));
bodyChildren.push(tableTitle("Table 1 — P0 correctness defects found in the v3 export"));
bodyChildren.push(makeTable(
  ["ID", "Where", "Defect", "Why it matters"],
  [
    ["C1", "QP p13, p16, p21", "Unit exponents render as subscripts or leak as raw markup: \"3500 m^{2}\" prints as m with a lowered 2; \"1.03 × 10^{3} kg m^{–3}\" prints as \"10₃ kg m_-3\"", "Physics content is visibly corrupted; instantly destroys the \"real paper\" illusion"],
    ["C2", "MS pp5-10", "Mark scheme rows cite questions 16(b), 17(a), 18(c)(i), 19 — the paper it accompanies has questions 1-12", "Breaks the product's number-one promise: zero paper-to-mark-scheme correspondence errors"],
    ["C3", "QP p3 (Q3)", "Stem retains source-paper wording \"Questions 5 and 6 refer to the information below\"", "Cross-reference to the original session numbering survives into the topical paper"],
    ["C4", "QP pp14-15 (Q8)", "Figure block (force arrows + answer grid) printed on p14 before the stem; stem text appears on p15; summary row \"Magnitude of resultant force = N\" lost its dotted row", "The question is unusable as printed; order inversion"],
    ["C5", "QP p20 (Q11)", "\"Efficiency =\" prompt printed twice — once inside the stem, once as the closing summary row", "Real papers print the prompt once"],
    ["C6", "QP p20 (Q10)", "\"(Total for Question 10 = 9 marks)\" orphaned at the top of a page, separated from its question", "Orphan-control rule missing from the layout engine"],
    ["C7", "MS table cells", "Example calculations corrupted the same way as C1 (\"4.7 × 10₉\", \"9.81 N kg₋¹\")", "The mark scheme is least readable exactly where precision matters"],
  ],
  [8, 16, 42, 34],
));

bodyChildren.push(h2("2.2 P1 — question-block layout and flow"));
bodyChildren.push(tableTitle("Table 2 — P1 layout and flow defects"));
bodyChildren.push(makeTable(
  ["ID", "Where", "Defect", "Real-paper convention"],
  [
    ["L1", "QP pp6, 7, 9, 10, 21", "Mark label \"(N)\" placement is inconsistent: beside the first stem line (p7), on its own line below (p6, p10), beside the last line (p9, p21)", "Right-aligned, on the same baseline as the last line of the part stem"],
    ["L2", "QP pp9-11, 15, 19", "Section B pages end 30-45% empty because a whole part is pushed to the next page when it does not fit", "Content flows continuously; a part may split only after at least two answer lines have been placed"],
    ["L3", "QP pp8, 11, 13, 19", "Summary rows (\"Mass of ball =\", \"Minimum value of F =\") use solid short rules of varying length", "Dotted row after \"=\", right-aligned block, consistent indent"],
    ["L4", "QP p22 (Q12)", "\"the time takenfor\" — missing space in stem text", "Clean text hygiene"],
    ["L5", "QP p2", "Instruction glyph \"put a cross in the box\" must use the crossed-box glyph exactly as the real booklet", "Crossed-box glyphs inline in the Section A instructions"],
    ["L6", "QP all Section B", "Answer-line dot weight reads lighter than the real booklet at print size; pitch 28pt is correct", "Rows of 6pt periods, dark ink, 42.5 to 552.8"],
  ],
  [8, 18, 40, 34],
));

bodyChildren.push(h2("2.3 P2 — furniture fidelity (the feel of a real Pearson booklet)"));
bodyChildren.push(tableTitle("Table 3 — P2 furniture gaps versus the June 2021 reference"));
bodyChildren.push(makeTable(
  ["ID", "Element", "Gap in v3"],
  [
    ["F1", "Cover", "Quanta wordmark block too small and light versus the real three-line bold wordmark; the two small triangle ticks beside the paper reference are missing; cover instruction text is set in a serif font where the real booklet uses a sans face; cover footer carries two brand marks (cluttered); Total Marks box proportions off"],
    ["F2", "Barcode footer", "Random-width pseudo-bars with an invented code \"QW02WPH11\" read as fake under zoom; the real booklet prints a proper barcode with legible digits"],
    ["F3", "Edge strips", "\"DO NOT WRITE IN THIS AREA\" printed as plain grey text; the real booklet prints it over a crosshatch-textured band with correct binding-bar geometry per page side; corner crop marks are heavier than the original hairlines"],
    ["F4", "Figures", "Figures centered with variable margins and interior whitespace; real booklets left-align figures on the content margin at consistent widths and set photo credits as a small text line under the image"],
    ["F5", "Formula sheet", "Content squeezed into the left two-thirds of the frame, right third empty on p23; real sheet uses full frame width with fixed label and formula columns; exponent rendering here must be re-verified after the P0 fix"],
  ],
  [8, 20, 72],
));

bodyChildren.push(h2("2.4 P3 — site, preview and architecture"));
bodyChildren.push(bullet("src/lib/pdf.ts (1,811 lines, pdf-lib) and src/components/quanta/paper-preview.tsx (905 lines, DOM replica) are two independent implementations of the same page layout. Every template change must be made twice and drift is guaranteed. This duplication is the structural reason progress felt slow — the juggling was built into the architecture.", "S1 — Two layout engines"));
bodyChildren.push(bullet("Because the preview approximates the PDF, neither you nor a customer can trust what the screen shows. The PDF is the only truth today.", "S2 — Preview is not WYSIWYG"));
bodyChildren.push(bullet("Your screen recording of AutomatePapers shows their builder: build strategies (Quick Random Topicwise, Chapter-Weighted, Full Coverage, Progressive Difficulty), a question-count slider with marks and time estimates, spread options, and a live preview with per-question provenance chips and swap. Quanta has filters, slots and shuffle — the bones are right; the strategy and ergonomics layer is missing.", "S3 — Builder versus the benchmark"));
bodyChildren.push(bullet("Your screenshot shows the site on a phone. The current desktop-first layout needs mobile-first spacing, larger touch targets and a preview that is readable on a phone screen.", "S4 — Mobile ergonomics"));

/* ---- 3. Root causes ---- */
bodyChildren.push(h1("3. Root causes (why these defects keep coming back)"));
bodyChildren.push(bullet("pdf.ts contains separate text pipelines for stems, part labels, the mark scheme and the formula sheet, and they disagree on superscript/subscript handling. One shared rich-text run pipeline removes the whole class C1/C7 at once.", "RC1 — Many text pipelines instead of one"));
bodyChildren.push(bullet("Pagination moves whole blocks and has no keep/flow rules, so figures detach from stems and totals orphan. The fix is a typed block model per question part with explicit keep-together and flow rules.", "RC2 — No block model, only block stacking"));
bodyChildren.push(bullet("The pipeline QA gates check parsing and containment, but nothing checks the rendered paper: no test fails when markup leaks, when the MS numbers diverge from the QP, or when a total is orphaned. Paper-level invariants need automated checks.", "RC3 — No paper-level QA gate"));
bodyChildren.push(bullet("Improvements landed on several surfaces at once (site shell, preview, PDF, figures) with no single gate. The roadmap in Section 5 enforces one phase, one gate, one signed-off artifact.", "RC4 — Parallel workstreams without gates"));

/* ---- 4. Golden standard ---- */
bodyChildren.push(h1("4. The golden standard: measured conventions of a real WPH11 booklet"));
bodyChildren.push(body([
  r("The June 2021 WPH11/01 paper is the reference for every dimension below (measured from the PDF vector data and confirmed visually at 200% zoom). This table is the target the renderer is built against; each phase gate compares output to it."),
]));
bodyChildren.push(tableTitle("Table 4 — Real-booklet conventions and current status"));
bodyChildren.push(makeTable(
  ["Element", "Convention in the real booklet", "v3 status"],
  [
    ["Content frame", "Hairline rectangle, square corners, approximately x 35 to 560.3, y 36.4 to 794.1 pt on A4", "Present; weight to verify"],
    ["Edge strips", "\"DO NOT WRITE IN THIS AREA\" rotated text over a crosshatch band, with binding-bar geometry on the opposite edge", "Text present; texture missing"],
    ["Answer lines", "Rows of 6pt period glyphs, 28pt pitch, x 42.5 to 552.8, dark ink", "Present; dot weight light"],
    ["Mark labels", "\"(N)\" right-aligned on the last stem line of the part", "Inconsistent placement"],
    ["Question closure", "\"(Total for Question N = M marks)\" right-aligned under a hairline rule; never orphaned", "Orphaned on p20"],
    ["Summary rows", "\"Answer = \" followed by a dotted row, right-aligned block", "Solid rules of varying length"],
    ["MCQ block", "Answer box at x 60.6, option letter at 86.5, text at 97.5, 24pt pitch; crossed-box glyphs in instructions", "Close; glyph check needed"],
    ["Cover", "Rounded candidate block; bold wordmark block; triangle ticks by the paper reference; sans instructions; single brand mark in footer", "Several gaps (F1)"],
    ["Footer", "Real barcode with digits centred, page number bottom-left, \"Turn over\" bottom-right on continuation pages only", "Fake bars (F2)"],
    ["Figures", "Left-aligned on the content margin, consistent widths, credit line under photos", "Centered, variable (F4)"],
    ["Formula sheet", "Full-width columns at fixed x positions; italic variables; 7pt superscripts; \"BLANK PAGE\" fillers before it in real booklets (optional for topical papers)", "Narrow layout (F5)"],
    ["Mark scheme", "Three-column table to x 545 with mark column at 508.8; grey header; QWC and indicative-content blocks; \"Example of calculation\" in italics; totals rows", "Structure right; numbering and exponents wrong (C2, C7)"],
  ],
  [18, 52, 30],
));

/* ---- 5. Roadmap ---- */
bodyChildren.push(h1("5. The roadmap: one thing at a time, in this order"));
bodyChildren.push(body([
  r("Seven phases, strictly serial. Each phase ends with a gate: a regenerated sample plus a specific piece of evidence, posted for your review. Nothing from the next phase starts until the gate passes. No new sessions, units or subjects are added at any point — the bank stays exactly as it is."),
]));
bodyChildren.push(tableTitle("Table 5 — Phase overview"));
bodyChildren.push(makeTable(
  ["Phase", "Focus", "Gate evidence"],
  [
    ["1", "Correctness sprint (C1-C7)", "QA script prints zero errors; regenerated sample; zoomed crops of every fixed unit string"],
    ["2", "Question-block flow engine (L1-L2, C4-C6)", "Full sample with no orphans, no split stems, no 30% blank Section B pages; flow side-by-side"],
    ["3", "Furniture fidelity (F1-F3)", "Cover, page 2 and one Section B page side-by-side with the real booklet at 200% zoom"],
    ["4", "Figures that belong (F4)", "One sample containing every figure-bearing question; eyeball sign-off"],
    ["5", "Mark scheme replica (C2, C7, MS spec)", "Our MS side-by-side with the real January 2020 MS"],
    ["6", "Site: one engine, real preview, builder upgrade (S1-S4)", "Preview pixel-identical to export; walkthrough against the AutomatePapers recording"],
    ["7", "Robustness and readiness proof", "Ten randomized regenerations with all invariants passing; readiness report for expansion"],
  ],
  [8, 40, 52],
));

bodyChildren.push(h2("Phase 1 — Correctness sprint"));
bodyChildren.push(body([
  r("Merge all superscript/subscript rendering into one run pipeline used by stems, MCQ options, part labels, the mark scheme and the formula sheet; add golden tests that feed every known unit pattern (m^2, 10^3, kg m^-3, m s^-1, 10^-23, angles, epsilon-0) through the renderer and assert raised/lowered output with no leaked markup. Map mark-scheme rows to the topical paper numbering at assembly time and regenerate the MS table from that map. Scrub shared-stem cross-references (\"Questions X and Y refer to the information below\") into topic-neutral wording. De-duplicate answer prompts (\"Efficiency =\" once), restore the dotted row after \"Magnitude of resultant force =\", and add the orphan rule for totals as a stopgap in the current block stacker. Everything else in layout waits."),
]));
bodyChildren.push(h2("Phase 2 — Question-block flow engine"));
bodyChildren.push(body([
  r("Introduce the typed part block: stem lines, optional figure, dotted rows sized to marks, optional summary row, closure rule. Implement the real booklet's flow rules: the mark label rides the last stem line; a part may split across pages only after two answer lines; a figure never separates from its stem; a closure line never starts a page; Section B fills pages before breaking. This phase is pure layout logic — no new visual elements."),
]));
bodyChildren.push(h2("Phase 3 — Furniture fidelity"));
bodyChildren.push(body([
  r("Rebuild the cover from measurements: wordmark block weight and size, the triangle ticks, sans-serif instruction text, corrected box geometry and a single brand mark in the footer. Replace the pseudo-barcode with a properly drawn barcode and a Quanta paper code in the real format; match strip crosshatch texture, binding bars and hairline crop marks; darken answer dots to print weight. Every element verified side-by-side at 200% zoom against the reference."),
]));
bodyChildren.push(h2("Phase 4 — Figures that belong"));
bodyChildren.push(body([
  r("Figures left-align on the content margin, sized from the source rectangle with whitespace trimmed to a uniform margin, credit lines set as text under photos, the scaled-drawing grid rebuilt as a proper bordered lattice, and MCQ option-figure blocks following the real two-by-two convention with letters below. Re-trim the worst crops identified in the audit."),
]));
bodyChildren.push(h2("Phase 5 — Mark scheme replica"));
bodyChildren.push(body([
  r("Align the MS table to the measured spec (column positions, grey header, mark column, QWC and indicative-content blocks, italic example calculations, totals rows) with MS figure crops placed per the real layout. The January 2020 MS is the side-by-side reference."),
]));
bodyChildren.push(h2("Phase 6 — Site: one engine, real preview, builder upgrade"));
bodyChildren.push(body([
  r("Delete the 905-line DOM replica. The preview renders the actual exported PDF, so what you see is guaranteed to be the paper. Then close the builder gap with the benchmark: build strategies, question-count and marks/time targets, difficulty mix, per-slot swap, and mobile-first ergonomics — Quanta's own taste, no watermark, faster."),
]));
bodyChildren.push(h2("Phase 7 — Robustness and readiness proof"));
bodyChildren.push(body([
  r("Ten randomized full regenerations with automated invariants (mark sums, QP-to-MS mapping, no raw markup in extracted text, no orphans, figure containment) plus visual spot checks. When ten runs pass clean, the methodology, mechanisms, workflow and environment are proven, and expansion to more units and subjects can be considered with evidence — your original instruction stands until then."),
]));

/* ---- 6. Blueprint ---- */
bodyChildren.push(h1("6. Blueprint: the target architecture"));
bodyChildren.push(h2("6.1 Single render core"));
bodyChildren.push(body([
  r("A paper becomes an ordered list of typed blocks: cover, section header, MCQ block, stem, figure, answer rows, summary row, part closure, section totals, page furniture. One renderer (pdf.ts) turns blocks into PDF geometry. The preview embeds the generated PDF itself. There is exactly one source of layout truth, and the site displays it directly."),
]));
bodyChildren.push(h2("6.2 QA harness (the gate machine)"));
bodyChildren.push(bullet("Markup golden tests: every unit pattern renders raised or lowered correctly; extracted text contains no ^{, }_{ or stray markup tokens.", "Layer A"));
bodyChildren.push(bullet("Paper invariants: total marks per section and paper; every MS row maps to an existing QP number; no closure line starts a page; no figure without its stem on the same page; Section B pages filled.", "Layer B"));
bodyChildren.push(bullet("Visual gates: scripted page renders at 60 and 200 dpi against the convention checklist; side-by-side sheets for the phase gate evidence.", "Layer C"));
bodyChildren.push(h2("6.3 Product principle"));
bodyChildren.push(body([
  r("The PDF template is the product; the site's only job is select, assemble, show the real paper, export. AutomatePapers prints a generic clean sheet with watermarks; Quanta prints a booklet a teacher could hand to a student as revision material and nobody would question its origin — that is the differentiator, and every phase above serves it."),
]));

/* ---- 7. Definition of done ---- */
bodyChildren.push(h1("7. Definition of done for the question-paper template"));
bodyChildren.push(body([r("The template is finished when all twenty-four checks pass on a freshly generated sample — this is the acceptance list for Phases 1-4 combined:")]));
const dod = [
  "Every unit exponent renders raised (m², 10³, kg m⁻³, m s⁻¹) — zero lowered or leaked markup anywhere",
  "Extracted text of the PDF contains no ^{ or _{ tokens",
  "Mark scheme numbering matches the paper 1-to-1, including sub-parts and totals rows",
  "No cross-references to source-session question numbers remain in any stem",
  "Each figure prints on the same page as its stem, left-aligned on the content margin",
  "No \"(Total for Question N = M marks)\" line starts a page",
  "No Section B page ends with more than one unanswered part of whitespace",
  "Mark labels \"(N)\" sit right-aligned on the last stem line of their part",
  "Answer prompts print exactly once per part, followed by a dotted row",
  "Answer-line pitch 28pt, x 42.5 to 552.8, dot weight matching the real booklet at print size",
  "MCQ box/letter/text at x 60.6/86.5/97.5 with 24pt pitch; crossed-box glyphs in the Section A instructions",
  "Cover wordmark block bold and correctly sized; triangle ticks beside the paper reference",
  "Cover instruction text in the sans face, matching the real booklet",
  "Cover footer: single brand mark, paper code, Turn over",
  "Barcode drawn properly with legible code digits on every page",
  "Edge strips over crosshatch texture with correct per-side binding bars",
  "Corner crop marks hairline, as the original",
  "Formula sheet spans the full frame width with fixed columns; exponents correct",
  "Turn over printed exactly on continuation pages",
  "Total marks per question, per section and for the paper all sum correctly",
  "Section A instruction auto-adapts to the MCQ count of the assembled paper",
  "No orphaned question numbers at page bottoms",
  "Photo credits set as small text under photos, not baked into crops",
  "Side-by-side with the real booklet at arm's length: nothing reads as obviously artificial",
];
for (const d of dod) bodyChildren.push(bullet(d));

/* ---- 8. Not doing ---- */
bodyChildren.push(h1("8. What we are deliberately not doing now"));
bodyChildren.push(bullet("No new exam sessions, units or subjects — the bank stays frozen until Phase 7 passes.", "Standing instruction"));
bodyChildren.push(bullet("No pipeline re-architecture; the bank JSON schema and verified figures remain untouched.", "Data layer"));
bodyChildren.push(bullet("No site feature work outside Phase 6; no visual redesign of the shell while the paper template is unfinished.", "Scope fence"));

/* ---- Appendix ---- */
bodyChildren.push(h1("Appendix A. Where fixes land"));
bodyChildren.push(tableTitle("Table 6 — Fix locations by file"));
bodyChildren.push(makeTable(
  ["Area", "File(s)", "Change"],
  [
    ["Text pipeline", "src/lib/pdf.ts", "Single rich-text run pipeline; sup/sub golden tests"],
    ["MS numbering", "src/lib/pdf.ts + assembly code", "Renumbering map QP-to-MS applied at build time"],
    ["Block flow", "src/lib/pdf.ts", "Typed part blocks, keep/flow rules, mark label placement"],
    ["Furniture", "src/lib/pdf.ts", "Cover rebuild, real barcode, strips, dots, crop marks"],
    ["Figures", "pipeline figure assets + pdf.ts", "Left-align, uniform margins, credit as text, grid rebuild"],
    ["Preview", "src/components/quanta/paper-preview.tsx", "Deleted; preview shows the exported PDF"],
    ["Stem hygiene", "pipeline bank text scrubber", "Shared-stem cross-reference rewrite; spacing fixes"],
    ["QA", "scripts + pipeline verify", "Paper-level invariant and visual gate harness"],
  ],
  [18, 34, 48],
));
bodyChildren.push(body([
  r("Reference artifacts used for this audit: the v3 question paper export (24 pp), the mark scheme export (10 pp), the real June 2021 WPH11/01 question paper (28 pp), the real January 2020 mark scheme (18 pp), the AutomatePapers sample export and builder recording, and your phone screenshot of the live site."),
], { after: 240 }));

/* ================================================================ document */
const footerArabic = new Footer({
  children: [new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "888888", font: { ascii: "Times New Roman" } })],
  })],
});
const footerRoman = new Footer({
  children: [new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "888888", font: { ascii: "Times New Roman" } })],
  })],
});
const headerBody = new Header({
  children: [new Paragraph({
    alignment: AlignmentType.RIGHT,
    border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: PAL.table.accentLine, space: 4 } },
    children: [new TextRun({ text: "Quanta — Audit, Roadmap & Blueprint", size: 16, color: "888888", font: { ascii: "Arial" } })],
  })],
});

const doc = new Document({
  creator: "Quanta",
  title: "Quanta — Audit, Roadmap & Blueprint",
  styles: {
    default: {
      document: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimSun" }, size: 22, color: BODY_COLOR },
        paragraph: { spacing: { line: 312 } },
      },
      heading1: {
        run: { font: { ascii: "Arial", eastAsia: "SimHei" }, size: 30, bold: true, color: HEAD_COLOR },
        paragraph: { spacing: { before: 360, after: 160, line: 312 } },
      },
      heading2: {
        run: { font: { ascii: "Arial", eastAsia: "SimHei" }, size: 26, bold: true, color: HEAD_COLOR },
        paragraph: { spacing: { before: 260, after: 120, line: 312 } },
      },
    },
  },
  sections: [
    { // cover
      properties: {
        page: { size: { width: 11906, height: 16838 }, margin: { top: 0, bottom: 0, left: 0, right: 0 } },
      },
      children: buildCoverR1({
        title: "Quanta: Audit, Roadmap & Blueprint",
        subtitle: "WPH11 Topical Paper Engine — a single-track plan to a booklet indistinguishable from the real thing",
        englishLabel: "ENGINEERING REVIEW",
        metaLines: [
          "Scope: question paper template, mark scheme, figures, site and preview",
          "Golden standard: real Edexcel WPH11/01 booklets (June 2021 QP, January 2020 MS)",
          "Method: one phase at a time, evidence gate after every phase",
          "Status: audit complete — no code changed in this pass",
          "Date: 30 November 2026",
        ],
        footerLeft: "Quanta — Topical Paper Engine",
        footerRight: "Confidential working document",
        palette: PAL,
      }),
    },
    { // TOC (roman)
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
          pageNumbers: { start: 1, formatType: NumberFormat.UPPER_ROMAN },
        },
      },
      footers: { default: footerRoman },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 480, after: 360 },
          children: [new TextRun({ text: "Table of Contents", bold: true, size: 32, font: { ascii: "Arial", eastAsia: "SimHei" }, color: HEAD_COLOR })],
        }),
        new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-2" }),
        new Paragraph({
          spacing: { before: 200 },
          children: [new TextRun({
            text: "Note: this Table of Contents is generated via field codes. To refresh page numbers after editing, right-click the TOC and select \"Update Field\".",
            italics: true, size: 18, color: "888888", font: { ascii: "Times New Roman" },
          })],
        }),
      ],
    },
    { // body (arabic)
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
          pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL },
        },
      },
      headers: { default: headerBody },
      footers: { default: footerArabic },
      children: bodyChildren,
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync("/home/z/my-project/download/Quanta-Audit-Roadmap-Blueprint.docx", buf);
  console.log("written", buf.length, "bytes");
});
