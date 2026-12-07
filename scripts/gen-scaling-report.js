/**
 * gen-scaling-report.js — Topic Builder scaling architecture assessment (docx).
 * English technical report: cover (R1 recipe, DS-1 palette) + TOC + 8 sections.
 */
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  HeadingLevel, AlignmentType, WidthType, BorderStyle, ShadingType,
  TableLayoutType, PageBreak, TableOfContents, SectionType, NumberFormat,
  Footer, PageNumber,
} = require("docx");

/* ── palette: DS-1 Deep Sea (report default) ── */
const P = {
  bg: "0B1C2C", primary: "0B1C2C", accent: "1F6E5E",
  cover: { titleColor: "FFFFFF", subtitleColor: "B0B8C0", metaColor: "90989F", footerColor: "687078" },
  table: { headerBg: "1F6E5E", headerText: "FFFFFF", accentLine: "1F6E5E", innerLine: "BECFCC", surface: "EEF3F2" },
};

const NB = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: NB, bottom: NB, left: NB, right: NB };
const allNoBorders = { top: NB, bottom: NB, left: NB, right: NB, insideHorizontal: NB, insideVertical: NB };

/* ── cover helpers (design-system.md, verbatim behaviour) ── */
function splitTitleLines(title, charsPerLine) {
  if (title.length <= charsPerLine) return [title];
  const breakAfter = new Set([...",.;:!?-", ..."_/", " ", "\t"]);
  const lines = [];
  let remaining = title;
  while (remaining.length > charsPerLine) {
    let breakAt = -1;
    for (let i = Math.min(charsPerLine, remaining.length - 1); i >= Math.max(1, Math.floor(charsPerLine * 0.6)); i--) {
      if (breakAfter.has(remaining[i - 1])) { breakAt = i; break; }
    }
    if (breakAt === -1) breakAt = charsPerLine;
    lines.push(remaining.slice(0, breakAt).trim());
    remaining = remaining.slice(breakAt).trim();
  }
  if (remaining) {
    if (remaining.length < 3 && lines.length) lines[lines.length - 1] += " " + remaining;
    else lines.push(remaining);
  }
  return lines;
}

function calcTitleLayout(title, maxWidthTwips, preferredPt = 40, minPt = 24) {
  const charsPerLine = (pt) => Math.floor(maxWidthTwips / (pt * 11)); // latin ~0.55em avg
  let titlePt = preferredPt, lines;
  while (titlePt >= minPt) {
    const cpl = charsPerLine(titlePt);
    if (cpl < 2) { titlePt -= 2; continue; }
    lines = splitTitleLines(title, cpl);
    if (lines.length <= 3) break;
    titlePt -= 2;
  }
  if (!lines || lines.length > 3) { lines = splitTitleLines(title, charsPerLine(minPt)); titlePt = minPt; }
  return { titlePt, titleLines: lines };
}

function calcCoverSpacing(params) {
  const { titleLineCount = 1, titlePt = 36, hasSubtitle = false, hasEnglishLabel = false,
    metaLineCount = 0, fixedHeight = 800, pageHeight = 16838 } = params;
  const SAFETY = 1200;
  const usableHeight = pageHeight - SAFETY;
  const titleHeight = titleLineCount * (titlePt * 23 + 200);
  const subtitleHeight = hasSubtitle ? (12 * 23 + 600) : 0;
  const englishLabelHeight = hasEnglishLabel ? (9 * 23 + 600) : 0;
  const metaHeight = metaLineCount * (10 * 23 + 100);
  const implicitParaHeight = 3 * 300;
  const contentHeight = titleHeight + subtitleHeight + englishLabelHeight + metaHeight + fixedHeight + implicitParaHeight;
  const safeRemaining = Math.max(usableHeight - contentHeight, 400);
  const FOOTER_MIN = 800;
  const rawTop = Math.floor(safeRemaining * 0.45);
  const rawBottom = Math.floor(safeRemaining * 0.45);
  const bottomSpacing = Math.max(rawBottom, FOOTER_MIN);
  const topSpacing = Math.max(rawTop - Math.max(0, FOOTER_MIN - rawBottom), 400);
  return { topSpacing, midSpacing: Math.max(safeRemaining - topSpacing - bottomSpacing, 0), bottomSpacing };
}

/* ── Cover: Recipe R1 (Pure Paragraph, left-aligned) ── */
function buildCoverR1(config) {
  const C = config.palette;
  const padL = 1200, padR = 800;
  const availableWidth = 11906 - padL - padR - 300;
  const { titlePt, titleLines } = calcTitleLayout(config.title, availableWidth, 40, 24);
  const titleSize = titlePt * 2;
  const spacing = calcCoverSpacing({
    titleLineCount: titleLines.length, titlePt,
    hasSubtitle: !!config.subtitle, hasEnglishLabel: !!config.englishLabel,
    metaLineCount: (config.metaLines || []).length, fixedHeight: 400,
  });
  const accentLeft = { style: BorderStyle.SINGLE, size: 8, color: C.accent, space: 12 };
  const children = [];
  children.push(new Paragraph({ spacing: { before: spacing.topSpacing } }));
  if (config.englishLabel) {
    children.push(new Paragraph({
      indent: { left: padL, right: padR }, spacing: { after: 500 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: C.accent, space: 8 } },
      children: [new TextRun({ text: config.englishLabel.split("").join("  "), size: 18, color: C.accent, font: { ascii: "Calibri", eastAsia: "SimHei" }, characterSpacing: 40 })],
    }));
  }
  for (let i = 0; i < titleLines.length; i++) {
    children.push(new Paragraph({
      indent: { left: padL },
      spacing: { after: i < titleLines.length - 1 ? 100 : 300, line: Math.ceil(titlePt * 23), lineRule: "atLeast" },
      children: [new TextRun({ text: titleLines[i], size: titleSize, bold: true, color: C.titleColor, font: { eastAsia: "SimHei", ascii: "Arial" } })],
    }));
  }
  if (config.subtitle) {
    children.push(new Paragraph({
      indent: { left: padL }, spacing: { after: 800 },
      children: [new TextRun({ text: config.subtitle, size: 24, color: C.subtitleColor, font: { eastAsia: "Microsoft YaHei", ascii: "Arial" } })],
    }));
  }
  for (const line of (config.metaLines || [])) {
    children.push(new Paragraph({
      indent: { left: padL + 200 }, spacing: { after: 80 },
      border: { left: accentLeft },
      children: [new TextRun({ text: line, size: 24, color: C.metaColor, font: { eastAsia: "Microsoft YaHei", ascii: "Arial" } })],
    }));
  }
  children.push(new Paragraph({ spacing: { before: spacing.bottomSpacing } }));
  children.push(new Paragraph({
    indent: { left: padL, right: padR },
    border: { top: { style: BorderStyle.SINGLE, size: 2, color: C.accent, space: 8 } },
    spacing: { before: 200 },
    children: [
      new TextRun({ text: config.footerLeft || "", size: 16, color: C.footerColor, font: { ascii: "Arial" } }),
      new TextRun({ text: "                                        " }),
      new TextRun({ text: config.footerRight || "", size: 16, color: C.footerColor, font: { ascii: "Arial" } }),
    ],
  }));
  return [new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: allNoBorders,
    rows: [new TableRow({
      height: { value: 16838, rule: "exact" },
      children: [new TableCell({ shading: { type: ShadingType.CLEAR, fill: C.bg }, borders: noBorders, children })],
    })],
  })];
}

/* ── body helpers ── */
const H = (level, text) => new Paragraph({
  heading: level,
  spacing: { before: level === HeadingLevel.HEADING_1 ? 360 : 240, after: 140 },
  children: [new TextRun({ text, bold: true, color: P.primary, font: { ascii: "Arial", eastAsia: "SimHei" },
    size: level === HeadingLevel.HEADING_1 ? 30 : level === HeadingLevel.HEADING_2 ? 26 : 24 })],
});

const body = (text, opts = {}) => new Paragraph({
  alignment: AlignmentType.JUSTIFIED,
  spacing: { after: 140, line: 312 },
  children: [new TextRun({ text, size: 22, color: "1A1A1A", font: { ascii: "Times New Roman", eastAsia: "SimSun" } })],
  ...opts,
});

const bodyRuns = (runs) => new Paragraph({
  alignment: AlignmentType.JUSTIFIED,
  spacing: { after: 140, line: 312 },
  children: runs.map(r => new TextRun({ size: 22, color: "1A1A1A", font: { ascii: "Times New Roman", eastAsia: "SimSun" }, ...r })),
});

const bullet = (text, bold0) => new Paragraph({
  alignment: AlignmentType.LEFT,
  bullet: { level: 0 },
  spacing: { after: 100, line: 312 },
  children: [
    ...(bold0 ? [new TextRun({ text: bold0, bold: true, size: 22, color: P.accent, font: { ascii: "Times New Roman", eastAsia: "SimSun" } })] : []),
    new TextRun({ text, size: 22, color: "1A1A1A", font: { ascii: "Times New Roman", eastAsia: "SimSun" } }),
  ],
});

const cellMargins = { top: 90, bottom: 90, left: 140, right: 140 };
const th = (text) => new TableCell({
  shading: { type: ShadingType.CLEAR, fill: P.table.headerBg },
  margins: cellMargins,
  children: [new Paragraph({ alignment: AlignmentType.LEFT, spacing: { line: 312 },
    children: [new TextRun({ text, bold: true, size: 20, color: P.table.headerText, font: { ascii: "Arial", eastAsia: "SimHei" } })] })],
});
const td = (text, opts = {}) => new TableCell({
  margins: cellMargins,
  shading: opts.fill ? { type: ShadingType.CLEAR, fill: opts.fill } : undefined,
  children: [new Paragraph({ alignment: AlignmentType.LEFT, spacing: { line: 312 },
    children: [new TextRun({ text, size: 20, bold: !!opts.bold, color: opts.color || "1A1A1A", font: { ascii: "Times New Roman", eastAsia: "SimSun" } })] })],
});

const table = (rows) => new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  layout: TableLayoutType.FIXED,
  borders: {
    top: { style: BorderStyle.SINGLE, size: 4, color: P.table.accentLine },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: P.table.accentLine },
    left: NB, right: NB,
    insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: P.table.innerLine },
    insideVertical: { style: BorderStyle.SINGLE, size: 2, color: P.table.innerLine },
  },
  rows,
});
const header = (cells) => new TableRow({ tableHeader: true, cantSplit: true, children: cells });
const row = (cells, i) => new TableRow({ cantSplit: true, children: cells.map((c, k) => (c instanceof TableCell ? c : td(String(c), k === 0 && i % 2 === 1 ? { bold: true } : i % 2 === 1 ? { fill: P.table.surface } : {}))) });
const caption = (text) => new Paragraph({
  spacing: { before: 60, after: 240 },
  children: [new TextRun({ text, italics: true, size: 18, color: "666666", font: { ascii: "Times New Roman", eastAsia: "SimSun" } })],
});

const pageNumFooter = () => new Footer({
  children: [new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "888888", font: { ascii: "Times New Roman" } })],
  })],
});

/* ══════════════════════════ CONTENT ══════════════════════════ */

const bodyChildren = [];

/* 1. Executive summary */
bodyChildren.push(H(HeadingLevel.HEADING_1, "1. Executive Summary"));
bodyChildren.push(body(
  "This assessment answers one question: can the Topic Builder, as built today, grow from 301 Edexcel IAL physics Unit 1 questions (2020-2025) to roughly 30,000 questions across six physics units, IAL chemistry and biology, IGCSE sciences, and fifteen years of papers - without a rewrite, and without quality or reliability decay?"
));
bodyChildren.push(bodyRuns([
  { text: "The verdict: " },
  { text: "the architecture is right at its core, and it was designed with the correct scaling seam - one paper per draft.", bold: true },
  { text: " The registry-driven ingestion pipeline, the per-session QA gates, the single rendering engine shared by the on-screen preview and the exported PDF, and the paper-scoped drafting model all scale by volume without structural change. The full-bank audit completed alongside this report (301 questions, 29 findings, 3 real defect classes, bank now clean) demonstrates that the quality machinery already works." },
]));
bodyChildren.push(body(
  "However, four components are sized for today's 301 questions and will physically break as volume grows: the questions API returns the entire bank in one response, the client holds the entire bank in memory, the SQLite database and the cropped figure images are bundled into every serverless function, and topic verification is a manual step per session. None of these requires re-architecture - each has a contained, incremental fix. The report quantifies the exact breaking thresholds, gives a three-phase roadmap (paper-scoped API now; hosted database plus object storage for figures before roughly 5,000 questions; full CI ingestion and observability before 30,000), and defines the quality and reliability practices that keep the site accurate as the bank grows one hundredfold."
));

/* 2. What exists today */
bodyChildren.push(H(HeadingLevel.HEADING_1, "2. What Exists Today"));
bodyChildren.push(H(HeadingLevel.HEADING_2, "2.1 The system as measured"));
bodyChildren.push(body(
  "All figures below are measured on the production repository, not estimated. The bank holds 301 questions across 16 WPH11 sessions (2020-2025): 19 questions per session on average, every question carrying full question-paper structure, mark scheme, figure references, provenance and asset fingerprints."
));
bodyChildren.push(table([
  header([th("Component"), th("Today (measured)"), th("Per-question average"), th("At 30,000 questions")]),
  row(["Question payload (JSON)", "820 KB for 301 questions", "2.8 KB", "~84 MB"], 0),
  row(["SQLite database file", "1.1 MB", "3.7 KB", "~110 MB"], 1),
  row(["Figure crops (PNG)", "365 files, 14 MB", "~46 KB", "~1.4 GB / 36,000 files"], 2),
  row(["Full bank API response", "820 KB single JSON", "-", "~84 MB per request"], 3),
  row(["Client memory (store)", "301 records in memory", "-", "~84 MB in the browser"], 4),
  row(["Typical paper export (12 questions)", "1.06 s, 1.5 MB PDF", "-", "unchanged (paper-scoped)"], 5),
  row(["Extreme export (301 questions)", "23 s, 17.5 MB PDF", "-", "QA-only path, capped at 30 q"], 6),
]));
bodyChildren.push(caption("Table 1 - Measured sizes and their linear projections at 30,000 questions."));
bodyChildren.push(H(HeadingLevel.HEADING_2, "2.2 The architecture, briefly"));
bodyChildren.push(bullet("Python extraction pipeline (doctor, build, verify, golden regression, seed) turns source QP/MS PDFs into bank.json per session, gated by text coverage (>= 99%), raster coverage, marks consistency and figure SHA-256 fingerprints. Adding a session means adding a registry entry plus source PDFs - never code.", "Ingestion. "));
bodyChildren.push(bullet("SQLite through Prisma, read-only at runtime, seeded at build time. The questions API is a single findMany; the export route and preview share it.", "Storage. "));
bodyChildren.push(bullet("One pdf-lib engine produces the export; the live HTML paper is a draw-for-draw twin of the same plan, so the preview is byte-consistent with the download. An LRU caches built PDFs server-side; the client pre-warms them in the background.", "Rendering. "));
bodyChildren.push(bullet("A draft is locked to exactly one paper code (WPH11/01 today); the compose engine, filters and render guardrail all enforce this. The bank browser, search, compose and export operate inside that scope.", "Application. "));
bodyChildren.push(bullet("Vercel serverless with file tracing that bundles fonts, the database and figure crops into the /api/export function (maxDuration 60 s).", "Deployment. "));

/* 3. verdict */
bodyChildren.push(H(HeadingLevel.HEADING_1, "3. Verdict: What Scales As-Is"));
bodyChildren.push(body(
  "Five design decisions are the reason a 100x growth is even discussable without a rewrite. They should be treated as invariants - protected in code review - rather than refactored away."
));
bodyChildren.push(bullet("The paper registry (src/lib/paper-registry.json) already models qualification, subject, unit and paper code. Six physics units, chemistry, biology and IGCSE are data entries, not code. The pipeline, paper profiles and rendering resolve themselves from the registry - chemistry and maths papers appear the moment their banks are seeded.", "1. Registry-driven ingestion."));
bodyChildren.push(bullet("Every session passes doctor + build + QA gates + golden regression + seed before it reaches the database. The gates caught real defects in this audit (fused answer labels, mark-scheme rows missing totals). Scaling volume means running the same gates more often, not making them stronger.", "2. Quality gates per session."));
bodyChildren.push(bullet("There is exactly one layout implementation for the exported PDF; the live preview renders the same block plan. As the bank grows, the risk is not volume but engine drift - and the parity test scripts (paper studio matrix) plus the golden bank guard against exactly that.", "3. One rendering engine."));
bodyChildren.push(bullet("A draft may only contain questions from one paper. This is the scaling seam: even at 30,000 total questions, a paper's bank is 400-500 questions (about 1.4 MB of payload). No screen ever needs to hold the whole 30,000. The constraint that once looked like a limitation is the load-bearing wall of the whole design.", "4. Paper-scoped drafting."));
bodyChildren.push(bullet("Source PDFs are fingerprinted (SHA-256), every figure crop carries its own SHA-256, and the render layer verifies served bytes against them. Any corruption anywhere in the chain is detectable - and the entire bank is rebuildable from sources at any time.", "5. Provenance and integrity."));

/* 4. what breaks */
bodyChildren.push(H(HeadingLevel.HEADING_1, "4. What Breaks At 30,000 Questions"));
bodyChildren.push(body(
  "Four bottlenecks, with the threshold at which each becomes a hard failure. The thresholds assume linear growth from today's measured numbers - conservative, because figure density per question is stable across sessions (1.2 figures per question over 301 questions)."
));
bodyChildren.push(table([
  header([th("Bottleneck"), th("Threshold"), th("Failure mode"), th("Fix (phase)")]),
  row(["Client + API load whole bank", "~2,000-3,000 questions", "Multi-second loads; ~84 MB JSON response; ~84 MB browser memory; search stalls", "Paper-scoped queries (A)"], 0),
  row(["Figures bundled into serverless function", "~5,000 questions (1.4 GB vs Vercel's 250 MB function limit)", "Deploy fails or function cold start degrades badly", "Object storage + CDN (B)"], 1),
  row(["SQLite file bundled into functions", "~10,000 questions", "Every API function carries ~110 MB of dead weight; cold starts", "Hosted Postgres (B)"], 2),
  row(["Manual topic verification per session", "~100+ sessions", "Human review becomes the ingestion bottleneck and the queue backs up", "Machine-first with sampled review (C)"], 3),
]));
bodyChildren.push(caption("Table 2 - Breaking thresholds, failure modes and the phase that fixes each."));
bodyChildren.push(H(HeadingLevel.HEADING_2, "4.1 The numbers behind the thresholds"));
bodyChildren.push(bullet("At 30,000 questions the payload is 2.8 KB x 30,000 = ~84 MB. Loading that over the network into a zustand store on a phone is not a slow page, it is a failed page. The fix is not compression (gzip still leaves ~20 MB) - it is scope.", "API and memory."));
bodyChildren.push(bullet("Vercel bundles traced files into each function with a 250 MB unzipped budget. Figures alone reach that budget near 5,000 questions (46 KB per question average). Physics 2020-2025 alone is 2,500; adding the 2010-2019 backfill (roughly 475 more per unit) pushes the six physics units to about 4,700 questions - meaning Phase B must land during the backfill, not after it.", "Function bundle."));
bodyChildren.push(bullet("The database file is traced into /api/questions and /api/export. It is small today (1.1 MB) because the payload-per-question model is efficient - 2.8 KB of JSON per question is genuinely good. The problem is only that the file rides along with every function invocation; at ~110 MB it dominates cold starts.", "Database."));
bodyChildren.push(bullet("topics_verified.json carries hand-verified topics for every question, with machine proposals kept alongside for drift detection. At 16 sessions this is fine; at 500+ sessions across eight subject-families it becomes the slowest station in the pipeline.", "Topic verification."));

/* 5. roadmap */
bodyChildren.push(H(HeadingLevel.HEADING_1, "5. The Scaling Roadmap"));
bodyChildren.push(H(HeadingLevel.HEADING_2, "5.1 Phase A - now (about one day of work)"));
bodyChildren.push(body(
  "Scope the API and the store to one paper. /api/questions?paper=WPH11/01 returns only that paper's questions; the client store loads a paper's bank on selection and keeps it cached. Everything downstream - filters, search, compose, export - already operates inside a single paper, so no other change is needed. This single change supports all six physics units (about 2,500 questions) on the current infrastructure, and it is also the natural moment to add the paper picker to the UI."
));
bodyChildren.push(H(HeadingLevel.HEADING_2, "5.2 Phase B - before ~5,000 questions (the backfill)"));
bodyChildren.push(bullet("Migrate SQLite to hosted Postgres (Vercel Postgres or Neon both work; Prisma schema is already relational - it is a migrate-and-reseed, not a redesign). Add the obvious indexes: paperCode, sessionKey, topic, difficulty.", "Database. "));
bodyChildren.push(bullet("Move figure crops from public/figures (bundled) to object storage with a CDN (Cloudflare R2 is the pragmatic choice: no egress fees for image-heavy reads). The export engine fetches figure bytes over HTTP with a small disk LRU, replacing the fs read and the outputFileTracingIncludes entry. The live preview already loads figures by URL, so it changes nothing there.", "Figures. "));
bodyChildren.push(bullet("Replace the full drop-and-reseed with per-session upserts (the natural unit of ingestion) so the production database is never rebuilt wholesale once it is live.", "Seeding. "));
bodyChildren.push(H(HeadingLevel.HEADING_2, "5.3 Phase C - before 30,000 questions"));
bodyChildren.push(bullet("Split the bank API: a list endpoint returning index fields (id, session, number, topic, marks, type, difficulty - about 200 bytes per question) and a details endpoint fetched per question when a card preview or the paper actually needs the full body. A paper's list is then ~100 KB and its full bodies are loaded lazily.", "Summary/detail split. "));
bodyChildren.push(bullet("Move search server-side: Postgres full-text (or a per-paper trigram index) behind the existing search box; the bank browser keeps its session-grouped virtualized listing.", "Server-side search. "));
bodyChildren.push(bullet("Ingestion becomes a CI pipeline: drop source PDFs into storage, a GitHub Actions job runs doctor + build + golden + audit + seed + E2E + an export smoke test, and a green run is the only path to production. This replaces the local verify:all ritual and makes scale safe with one maintainer.", "Ingestion in CI. "));
bodyChildren.push(bullet("Error tracking (Sentry), Vercel Analytics on the API routes, and an uptime check on /api/questions and /api/export. The QA gates already fail loudly; this makes production failures visible too.", "Observability. "));

/* 6. quality */
bodyChildren.push(H(HeadingLevel.HEADING_1, "6. Keeping Quality At Scale"));
bodyChildren.push(body(
  "Quality is not a feeling; it is the set of gates a question passes. The pipeline already runs five, and the audit performed for this report added a sixth. The strategy at scale is to keep every gate mechanical and per-session, so quality is independent of volume."
));
bodyChildren.push(table([
  header([th("Gate"), th("What it proves"), th("Status")]),
  row(["Doctor + build", "Sources parse, structure is sound", "In verify:all"], 0),
  row(["Text/raster coverage", "Every QP row is stored or explained; every photo captured", "In verify:all"], 1),
  row(["Golden regression", "Rebuilds are byte-stable; drift is deliberate", "In verify:all"], 2),
  row(["Marks consistency", "Part marks = question total = mark-scheme total", "In verify:all + audit"], 3),
  row(["Figure SHA-256", "Served bytes = extracted bytes, end to end", "In verify:all + audit"], 4),
  row(["Structural audit (new)", "29 checks: numbering, MCQ shape, label lines, MS rows, metadata, files on disk", "scripts/audit-questions.js - add to verify:all"], 5),
]));
bodyChildren.push(caption("Table 3 - The quality gate stack. The structural audit found all three real defect classes in the current bank; the bank now reports zero issues."));
bodyChildren.push(bodyRuns([
  { text: "Topic tagging is the one gate that scales with humans, not code. The answer is to invert the workflow: " },
  { text: "machine topics become the default, and verification effort concentrates on the drift warnings", bold: true },
  { text: " (the sessions where machine and verified disagree - currently 5 warnings per session, a reviewable number) plus a sampled spot-check of about 10% of each session. Verified status then becomes a quality tier rather than an admission requirement." },
]));
bodyChildren.push(body(
  "Visual quality needs the same mechanical treatment. The render-smoke script written for this audit (export a session's QP and MS through the real API, rasterize spot pages, compare against the bank's own text) should join the CI pipeline per session, with the agent-browser tour reserved for UI changes rather than content changes."
));

/* 7. reliability */
bodyChildren.push(H(HeadingLevel.HEADING_1, "7. Reliability, Accuracy And Monitoring"));
bodyChildren.push(H(HeadingLevel.HEADING_2, "7.1 Service objectives"));
bodyChildren.push(table([
  header([th("Path"), th("Cold"), th("Warm"), th("Notes")]),
  row(["GET /api/questions (per paper)", "p95 < 300 ms", "-", "Indexed query on hosted Postgres"], 0),
  row(["POST /api/export (<= 30 questions)", "p95 < 3 s", "< 100 ms", "LRU + client warm-up already deliver instant repeats; measured 1.06 s for 12 questions cold"], 1),
  row(["Live paper re-compose (in-browser)", "-", "< 50 ms", "DOM-measured layout, already instant"], 2),
]));
bodyChildren.push(caption("Table 4 - Service objectives after Phase B. Export cost is per-paper, so it does not grow with the bank."));
bodyChildren.push(H(HeadingLevel.HEADING_2, "7.2 Accuracy mechanisms to preserve"));
bodyChildren.push(bullet("The single-engine principle: preview and export share one layout plan. Every future feature must land in both renderers in the same commit, and the parity scripts run in CI.", "One engine. "));
bodyChildren.push(bullet("Missing figures throw at render time; vanished content is a 500, never a silent blank. Keep this class of guardrail as the bank grows.", "Loud guardrails. "));
bodyChildren.push(bullet("The one-paper rule for drafts keeps every exported document coherent (one spec, one layout profile, one front matter set) no matter how many subjects the bank holds.", "One paper per draft. "));
bodyChildren.push(bullet("The bank is a derived artifact: sources + pipeline + registry rebuild it from scratch (proven by the golden test's --update flow). Back up the source PDFs and the registry; the database itself needs no backup regime beyond that. At scale, store sources in R2 beside the figures and keep the manifest with its SHA-256s in git.", "Rebuildability. "));
bodyChildren.push(H(HeadingLevel.HEADING_2, "7.3 Failure containment"));
bodyChildren.push(body(
  "A bad session should never poison the site. Because ingestion is per-session and gated, a failing session simply does not ship; the deploy carries the previous good state. In CI, a failed gate blocks the merge rather than the deployment of everything else. The remaining single points of failure at scale are the hosted database (choose a provider with point-in-time recovery) and object storage (CDN-cached figures degrade gracefully even if origin hiccups)."
));

/* 8. recommendations */
bodyChildren.push(H(HeadingLevel.HEADING_1, "8. Near-Term Recommendations"));
bodyChildren.push(body("Ordered by return on effort; the first three are already within reach of a single short session."));
bodyChildren.push(bullet("Ship the paper-scoped questions API and store. It is small, it unblocks the six-unit physics goal entirely, and it is the prerequisite for every later phase. (Phase A)", "1. "));
bodyChildren.push(bullet("Add the structural audit (scripts/audit-questions.js) to verify:all and to CI. It found every defect class this report fixed; running it per session keeps the bank at zero issues by construction. (Now)", "2. "));
bodyChildren.push(bullet("Add a render smoke per session to CI: export QP + MS for the session through the real route, rasterize three pages, verify text coverage against the bank. Catches extraction regressions before users do. (Now)", "3. "));
bodyChildren.push(bullet("Before the 2010-2019 physics backfill starts, land Phase B (Postgres + R2 figures + incremental seeding). The bundle limit is the one hard wall on that road, and it arrives around 5,000 questions. (Next milestone)", "4. "));
bodyChildren.push(bullet("Adopt machine-first topic verification with drift review and 10% sampling; keep verified as a tier, not a gate. (With the backfill)", "5. "));
bodyChildren.push(bullet("Repository hygiene: stop committing tool-results and dev screenshots; move source PDFs to storage with the manifest as the index. Keeps the repo fast and reviewable as the bank grows. (Ongoing)", "6. "));
bodyChildren.push(body(
  "The one-sentence summary: nothing about the design needs to be undone - the scaling work is confined to scope, storage and process, and each phase is a contained change that can ship independently."
));

/* ── document assembly ── */
const doc = new Document({
  features: { updateFields: true },
  styles: {
    default: {
      document: { run: { font: { ascii: "Times New Roman", eastAsia: "SimSun" }, size: 22, color: "1A1A1A" } },
    },
  },
  sections: [
    { /* cover */
      properties: {
        page: { size: { width: 11906, height: 16838 }, margin: { top: 0, bottom: 0, left: 0, right: 0 } },
      },
      children: buildCoverR1({
        title: "Scaling the Topic Builder",
        subtitle: "An architecture assessment: from 301 questions to 30,000",
        englishLabel: "ARCHITECTURE REVIEW",
        metaLines: [
          "Scope: ingestion, storage, rendering, application, deployment",
          "Bank audited: WPH11 Unit 1 - 301 questions, 16 sessions, 2020-2025",
          "Projection: 6 physics units, IAL + IGCSE sciences, 2010-2025",
          "Date: December 2026",
        ],
        footerLeft: "Topic Builder - Cryptic-Corsair",
        footerRight: "Confidential - internal review",
        palette: { bg: P.bg, accent: P.accent, ...P.cover },
      }),
    },
    { /* front matter: TOC, roman numbering */
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
          pageNumbers: { start: 1, formatType: NumberFormat.UPPER_ROMAN },
        },
      },
      footers: { default: pageNumFooter() },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 480, after: 360 },
          children: [new TextRun({ text: "Table of Contents", bold: true, size: 32, font: { eastAsia: "SimHei", ascii: "Arial" } })],
        }),
        new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-2" }),
        new Paragraph({
          spacing: { before: 200 },
          children: [new TextRun({
            text: "Note: this Table of Contents is generated via field codes. After opening the document, right-click the TOC and choose \u201cUpdate Field\u201d to refresh page numbers.",
            italics: true, size: 18, color: "888888",
          })],
        }),
      ],
    },
    { /* body: arabic numbering from 1 */
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
          pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL },
        },
      },
      footers: { default: pageNumFooter() },
      children: bodyChildren,
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  require("fs").mkdirSync("/home/z/my-project/download", { recursive: true });
  require("fs").writeFileSync("/home/z/my-project/download/Topic_Builder_Scaling_Assessment.docx", buf);
  console.log("written:", buf.length, "bytes");
});
