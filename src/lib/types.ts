export type Difficulty = "easy" | "medium" | "hard";
export type QType = "mcq" | "written";

export interface Figure {
  path: string;
  page: number;
  rect: number[];
  position?: "before" | "after";
  /** Line index within the owner's lines array; figure renders immediately
   *  before this line (exact original reading order). */
  afterLine?: number;
  /** Photo credit printed as a text line under the figure, exactly as the
   *  source booklet typesets it — captured from the source page by the
   *  pipeline (never baked into the crop pixels). */
  credit?: string;
  /** asset fingerprint captured at extraction (bank schema v3): the seed,
   *  renderer and E2E gate can all prove the served file is byte-identical
   *  to the one the pipeline extracted. */
  sha256?: string;
  /** the figure IS the part's answer space ("sketch on the axes below",
   *  "complete the free-body diagram") — real papers print it after the
   *  (N) marks line INSTEAD of dotted answer rows. */
  answerArea?: boolean;
}

export interface MarkingPoint {
  text: string;
  marks: number | null;
  guidance: string[];
  example: boolean;
  image?: string | null;
}

export interface MsRow {
  label: string;
  marks: number | null;
  markingPoints: MarkingPoint[];
  pages: number[];
  qwc?: boolean;
}

export interface Ms {
  total: number | null;
  correctOption: string | null;
  rows: MsRow[];
}

export interface SubPart {
  label: string;
  marks: number | null;
  lines: string[];
  /** Line indices that start a new paragraph (the source booklet sets
   *  sentence groups 24pt baseline-to-baseline instead of 14pt). */
  paraBreaks?: number[];
  figures: Figure[];
}

export interface Part {
  label: string | null;
  marks: number | null;
  qwc: boolean;
  lines: string[];
  paraBreaks?: number[];
  figures: Figure[];
  subparts: SubPart[];
  msLabels?: string[];
}

export interface Option {
  letter: string;
  text: string;
}

export interface Question {
  questionId: string;
  session: string;
  sessionKey: string;
  /** bank schema v3 identity dimensions — every record carries them; the
   *  renderer resolves its paper profile from paperCode (see paper-registry). */
  qual?: string;          // "IAL" | "IGCSE"
  subject?: string;        // "physics" | "chemistry" | "maths"
  unit?: number;
  paperCode: string;       // e.g. "WPH11/01"
  year: number;
  series: string;
  number: number;
  type: QType;
  totalMarks: number;
  topic: string;
  topicMachine?: string;
  topicSource?: "verified" | "machine";
  /** verified sub-topic within the topic — optional so a legacy cached
   *  payload (pre-labels deployment) still renders; the API maps it from the
   *  row column when present */
  subtopic?: string;
  /** multi-label question kinds: calculation | graph | explain | recall |
   *  practical — independent of the topic/sub-topic tree */
  kinds?: string[];
  specArea: string;
  difficulty: Difficulty;
  difficultyNote?: string;
  correctOption: string | null;
  stem: { lines: string[]; paraBreaks?: number[]; figures: Figure[] };
  options: Option[];
  optionsFigure: Figure | null;
  parts: Part[];
  ms: Ms;
  provenance?: {
    qpPages: number[];
    msPages: number[];
    sourceFiles: { qp: string; ms: string };
  };
}

export interface Filters {
  topics: string[];        // empty = all
  /** drill-down within topics — empty = all; names are globally unique */
  subtopics: string[];
  difficulty: Difficulty[]; // empty = all
  types: QType[];          // empty = all
  /** question KINDS (calculation / graph / …) — a separate dimension from
   *  topics & sub-topics, multi-label per question */
  kinds: string[];
  sessions: string[];      // empty = all
  papers: string[];        // paperCodes in the pool — MUST be exactly one
                            // paper for a draft to be exportable as one PDF
                            // (the render guardrail enforces the same rule)
  /** Inclusive exam-year window (nulls = open-ended). Narrows the build
   *  pool on its own, independent of the session checkboxes. */
  yearFrom: number | null;
  yearTo: number | null;
  count: number;
}

export interface Slot {
  qid: string | null;
  locked: boolean;
}
