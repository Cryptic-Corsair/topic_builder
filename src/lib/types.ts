export type Difficulty = "easy" | "medium" | "hard";
export type QType = "mcq" | "written";

export interface MsLine {
  part: string;
  answer: string;
  mark: number | null;
  page?: number;
}

export interface Figure {
  path: string;
  page: number;
  rect: number[];
}

export interface SubPart {
  label: string;
  marks: number | null;
  lines: string[];
}

export interface Part {
  label: string | null;
  marks: number | null;
  qwc: boolean;
  lines: string[];
  subparts: SubPart[];
}

export interface Ms {
  lines: MsLine[];
  total: number | null;
  correctOption: string | null;
}

export interface Option {
  letter: string;
  text: string;
}

export interface Question {
  questionId: string;
  session: string;
  sessionKey: string;
  year: number;
  series: string;
  paperCode: string;
  number: number;
  type: QType;
  totalMarks: number;
  topic: string;
  topicTags: string[];
  specArea: string;
  difficulty: Difficulty;
  correctOption: string | null;
  stem: string[];
  options: Option[];
  optionsFigure: Figure | null;
  figures: Figure[];
  parts: Part[];
  ms: Ms;
}

export interface Filters {
  topics: string[];        // empty = all
  difficulty: Difficulty[]; // empty = all
  types: QType[];          // empty = all
  sessions: string[];      // empty = all
  count: number;
}

export interface Slot {
  qid: string | null;
  locked: boolean;
}
