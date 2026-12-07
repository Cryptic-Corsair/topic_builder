/**
 * Paper settings — the shared shape of everything a teacher can tailor about
 * the printed papers. Imported by BOTH engines (the live HTML renderer and
 * the pdf.ts export engine) and by the client store, so the two renderers can
 * never drift apart. Pure types + data: no React, no "use client".
 */

/** Body-text face of the question paper. serif = the authentic Times-style
 *  original; sans = Liberation Sans; carlito = Calibri-style modern face. */
export type PaperFontFace = "serif" | "sans" | "carlito";

/** Front-page treatment of the question paper:
 *  replica  — the full Edexcel-style cover (candidate boxes, instructions,
 *             reference chips, barcode furniture governed by examChrome)
 *  clean    — a minimal title page: institution, title, meta row
 *  none     — no cover at all; the paper opens straight on question 1 */
export type CoverStyle = "replica" | "clean" | "none";

/** Accent colour of the paper's furniture: cover rules/chips, section
 *  headings, totals rows. Body text and answer furniture stay ink-black. */
export type PaperAccent = "quanta" | "navy" | "burgundy" | "forest" | "slate" | "ink";

export interface PaperSettings {
  /** QP body text face (default serif = authentic) */
  fontFace: PaperFontFace;
  /** QP front-page style (default replica) */
  coverStyle: CoverStyle;
  /** Optional override for the big cover title (blank = registry title) */
  coverTitle: string;
  /** Optional date line printed on the cover (blank = nothing) */
  coverDate: string;
  /** Optional sub-line under the institution name (blank = nothing) */
  orgSub: string;
  /** Append the registry formula sheet at the end (default true) */
  formulaSheet: boolean;
  /** Exam furniture: barcodes, scanner strips, binding bars, crop marks,
   *  publication codes. Off = a clean school-mock paper (default true). */
  examChrome: boolean;
  /** TOTAL FOR SECTION / PAPER closure rows (default true) */
  sectionTotals: boolean;
  /** Additional working pages at the end of the QP (0–2, default 0) */
  extraPages: 0 | 1 | 2;
  /** Accent colour (default quanta = the classic deep blue) */
  accent: PaperAccent;
}

export const DEFAULT_PAPER_SETTINGS: PaperSettings = {
  fontFace: "serif",
  coverStyle: "replica",
  coverTitle: "",
  coverDate: "",
  orgSub: "",
  formulaSheet: true,
  examChrome: true,
  sectionTotals: true,
  extraPages: 0,
  accent: "quanta",
};

/** The accent palette — hex for CSS, the RGB triplet pdf-lib needs. Shared
 *  by BOTH engines so the live paper and the export can never drift. */
export const PAPER_ACCENTS: Record<
  PaperAccent,
  { label: string; hex: string; soft: string; rgb: [number, number, number]; softRgb: [number, number, number] }
> = {
  quanta: { label: "Quanta blue", hex: "#1D3A5F", soft: "#EDF1F6", rgb: [0.114, 0.227, 0.373], softRgb: [0.929, 0.945, 0.965] },
  navy: { label: "Navy", hex: "#1F2D4D", soft: "#EAEDF5", rgb: [0.122, 0.176, 0.302], softRgb: [0.918, 0.929, 0.961] },
  burgundy: { label: "Burgundy", hex: "#6B2135", soft: "#F6EDF0", rgb: [0.42, 0.129, 0.208], softRgb: [0.965, 0.929, 0.941] },
  forest: { label: "Forest", hex: "#1E4D3B", soft: "#EBF2EF", rgb: [0.118, 0.302, 0.231], softRgb: [0.922, 0.949, 0.937] },
  slate: { label: "Slate", hex: "#3E4C59", soft: "#EEF1F3", rgb: [0.243, 0.298, 0.349], softRgb: [0.933, 0.945, 0.953] },
  ink: { label: "Ink", hex: "#241F22", soft: "#EFEDEF", rgb: [0.141, 0.122, 0.133], softRgb: [0.937, 0.929, 0.933] },
};

/** Server-side normalizer: unknown/absent fields fall back to defaults so a
 *  hand-crafted API request can never crash the engine. */
export function normalizePaperSettings(raw: unknown): PaperSettings {
  const r = (raw ?? {}) as Partial<PaperSettings>;
  const pick = <K extends keyof PaperSettings>(key: K, allowed: readonly PaperSettings[K][]): PaperSettings[K] =>
    (allowed as readonly unknown[]).includes(r[key] as unknown) ? (r[key] as PaperSettings[K]) : DEFAULT_PAPER_SETTINGS[key];
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  return {
    fontFace: pick("fontFace", ["serif", "sans", "carlito"] as const),
    coverStyle: pick("coverStyle", ["replica", "clean", "none"] as const),
    coverTitle: str(r.coverTitle, 90),
    coverDate: str(r.coverDate, 60),
    orgSub: str(r.orgSub, 90),
    formulaSheet: typeof r.formulaSheet === "boolean" ? r.formulaSheet : true,
    examChrome: typeof r.examChrome === "boolean" ? r.examChrome : true,
    sectionTotals: typeof r.sectionTotals === "boolean" ? r.sectionTotals : true,
    extraPages: (r.extraPages === 1 || r.extraPages === 2 ? r.extraPages : 0) as 0 | 1 | 2,
    accent: pick("accent", ["quanta", "navy", "burgundy", "forest", "slate", "ink"] as const),
  };
}
