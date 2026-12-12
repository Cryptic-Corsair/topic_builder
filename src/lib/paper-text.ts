/**
 * paper-text.ts — client-safe text pipeline for the live HTML paper.
 *
 * Ported 1:1 from src/lib/pdf.ts's string functions (sanitize, script
 * parsing, bold + italic tokenization, MS math-italics, MCQ blob
 * splitting) so the paper on screen typesets the SAME character stream the
 * export engine draws. Font-width measurement stays in pdf.ts (Node-only);
 * everything here is pure string logic and safe for the browser bundle.
 *
 * The render side (components/quanta/paper/rich.tsx) consumes Run[].
 */

/* ------------------------------------------------------------ script chars */
const SUP_CHARS = "\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079\u207b\u207a\u207f";
const SUP_OF: Record<string, string> = {
  "\u2070": "0", "\u00b9": "1", "\u00b2": "2", "\u00b3": "3", "\u2074": "4",
  "\u2075": "5", "\u2076": "6", "\u2077": "7", "\u2078": "8", "\u2079": "9",
  "\u207b": "-", "\u207a": "+", "\u207f": "n",
};
const SUB_OF: Record<string, string> = {
  "\u2080": "0", "\u2081": "1", "\u2082": "2", "\u2083": "3", "\u2084": "4",
  "\u2085": "5", "\u2086": "6", "\u2087": "7", "\u2088": "8", "\u2089": "9",
  "\u208b": "-", "\u208a": "+",
};

function remapScripts(s: string): string {
  let out = "";
  let i = 0;
  const n = s.length;
  while (i < n) {
    const ch = s[i];
    if (SUP_OF[ch]) {
      let run = "";
      while (i < n && SUP_OF[s[i]]) { run += SUP_OF[s[i]]; i++; }
      out += `^{${run}}`;
    } else if (SUB_OF[ch]) {
      let run = "";
      while (i < n && SUB_OF[s[i]]) { run += SUB_OF[s[i]]; i++; }
      out += `_{${run}}`;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

function normalizeScriptTokens(s: string): string {
  return s
    .replace(/_\{([−–-]\s*\d+)\}/g, (_m, c: string) => `^{${c}}`)
    .replace(/([\^_])\{([^}]*)\}/g, (_m, k: string, body: string) => `${k}{${body.replace(/[−–]/g, "-")}}`);
}

/** C3 — stem scrub: source-session cross-references become topic-neutral. */
const XREF_RE = /\bQuestions?\s+\d+(?:\s*(?:and|to|[\u2013-])\s*\d+)?\s+refers?\s+to\s+the\s+information\s+below\.?/g;
export function scrubStem(s: string): string {
  return s.replace(XREF_RE, "The information below is for use in this question.");
}

export function sanitize(s: string): string {
  const demoted = remapScripts(s);
  return normalizeScriptTokens(remapScripts(
    demoted
      .normalize("NFKC")
      .replace(/[\u2009\u200a\u202f\u00a0\u2007\u2008]/g, " ")
      .replace(/\u2212/g, "-")
      .replace(/\u2011/g, "-")
      .replace(/\u20d7/g, "")
      .replace(/\u0da5/g, "\u221a")
      .replace(/\u0d6b/g, "(")
      .replace(/\u0d6f/g, ")")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\u0d00-\u0dff]/g, "")
      .replace(/\^\{([^{}]*)\^\{([^{}]*)\}\}/g, "^{$1$2}")
      .replace(/_\{([^{}]*)_\{([^{}]*)\}\}/g, "_{$1$2}"),
  ));
}

export interface Seg { text: string; sup: boolean; sub: boolean }

function parseSegments(text: string): Seg[] {
  const segs: Seg[] = [];
  const flat = text.replace(/\^\{([^{}]*)\}\s*\/\s*_\{([^{}]*)\}/g, "$1/$2")
    .replace(/_\{([^{}]*)\}\s*\/\s*\^\{([^{}]*)\}/g, "$1/$2");
  const re = /(\^\{([^}]*)\})|(_\{([^}]*)\})/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(flat))) {
    if (m.index > last) segs.push({ text: sanitize(flat.slice(last, m.index)), sup: false, sub: false });
    if (m[2] !== undefined) segs.push({ text: sanitize(m[2]), sup: !m[2].includes("/"), sub: false });
    else if (m[4] !== undefined) segs.push({ text: sanitize(m[4]), sup: false, sub: !m[4].includes("/") });
    last = m.index + m[0].length;
  }
  if (last < flat.length) segs.push({ text: sanitize(flat.slice(last)), sup: false, sub: false });
  return segs.filter((s) => s.text.length > 0);
}

/** one styled span-word of paper text (fb is unused in HTML — the browser has every glyph) */
export interface Run { text: string; sup: boolean; sub: boolean; b?: boolean; i?: boolean; box?: boolean }

/* --------------------------------------------- math-variable italics (phase 5) */
const MATH_GREEK = new Set("\u03b8\u03b5\u03b7\u03c1\u03c0\u03bb\u03c9\u03b2\u03b3\u03c7\u03be\u03c6\u03c8\u0398\u03a9".split(""));
const UNIT_LETTERS = new Set(["N", "J", "K", "V", "A", "F", "C", "T", "s", "m", "g", "h", "L", "a", "W"]);
const MULTI_UNITS = new Set(["Pa", "kg", "Hz", "eV", "MeV", "MJ", "kJ", "kW", "MW", "kPa", "MPa", "nm", "mm", "cm", "km", "min", "ms", "mol", "rad", "rev"]);
const KNOWN_PRODUCTS = new Set(["mg", "mgh", "mv", "ut", "vt", "ma", "Fx", "Ek", "Ep", "Eg"]);
const MS_OPS = new Set(["=", "+", "\u2212", "-", "\u00d7", "\u00f7", "/", "\u00b1"]);
const MS_SCRIPT_TOK = /(\^\{[^{}]*\}|_\{[^{}]*\})/g;
const isNumTok = (s: string): boolean => /^[\d.]+$/.test(s);
type TokKind = "op" | "num" | "unit" | "letter" | "math" | "word" | "empty";

function tokenKind(base: string): TokKind {
  if (!base) return "empty";
  if (MS_OPS.has(base)) return "op";
  if (isNumTok(base) || base === "\u00bd") return "num";
  if (MULTI_UNITS.has(base)) return "unit";
  let letters = "";
  for (const ch of base) if (/[A-Za-z]/.test(ch) || MATH_GREEK.has(ch)) letters += ch;
  if (!letters) return "num";
  const c0 = base[0];
  if (MATH_GREEK.has(c0) && c0 !== "\u0394" && c0 !== "\u03a3") return "math";
  if (letters === base) {
    if (base.length === 1) return "letter";
    if (KNOWN_PRODUCTS.has(base)) return "math";
    return "word";
  }
  if (/[()]/.test(base) || base.includes(".")) return "word";
  if (/[-\u2013]/.test(base.slice(1))) return "word";
  return letters.length <= 4 ? "math" : "word";
}

/** wrap math tokens of one plain-text segment in *…* italic markers */
function markMathItalics(text: string): string {
  const guarded = text.replace(/([\^_])\{([^{}]*)\}/g, (_m, k: string, body: string) =>
    `${k}{${body.replace(/\s/g, "\u0000")}}`);
  const toks = guarded.replace(/\*+/g, "").split(/(\s+)/);
  const stripEnds = (s: string) => s.replace(/^[\s.,;:()\[\]'\u2018\u2019\u201c\u201d]+|[\s.,;:()\[\]'\u2018\u2019\u201c\u201d]+$/g, "");
  const cores = toks.map((t) => stripEnds(t));
  const bases = cores.map((c) => c.replace(MS_SCRIPT_TOK, ""));
  const kinds = bases.map((b) => tokenKind(b));
  const n = toks.length;
  const nb = (i: number, step: number): TokKind | "start" | "end" => {
    let j = i + step;
    while (j >= 0 && j < n && kinds[j] === "empty") j += step;
    if (j < 0) return "start";
    if (j >= n) return "end";
    return kinds[j];
  };
  const unitCtx = (i: number): boolean => {
    for (const step of [-1, 1]) {
      let j = i + step;
      while (j >= 0 && j < n && !bases[j]) j += step;
      if (j >= 0 && j < n) {
        const b = bases[j];
        if (isNumTok(b) || MULTI_UNITS.has(b) || (b.length === 1 && UNIT_LETTERS.has(b))) return true;
      }
    }
    return false;
  };
  return toks.map((t, i) => {
    const k = kinds[i];
    let it = k === "math";
    if (k === "letter") {
      const ch = bases[i];
      if ("ABCDEIO".includes(ch)) {
        const nk = nb(i, 1);
        it = nk === "op" || nk === "math" || nk === "letter";
      } else if (ch === "\u0394" || ch === "\u03a3") {
        it = false;
      } else if (ch === "a") {
        it = nb(i, 1) === "op" || nb(i, 1) === "math";
      } else if (UNIT_LETTERS.has(ch)) {
        it = !unitCtx(i) && (nb(i, 1) === "op" || nb(i, 1) === "math" || nb(i, -1) === "op" || nb(i, -1) === "math");
      } else {
        it = true;
      }
    }
    return it && t.trim() ? `*${t}*` : t;
  }).join("").replace(/\u0000/g, " ");
}

/* ----------------------------------------------------------- tokenizers */

/** tokenize with optional **bold** markers → words (pdf.ts tokenizeBold) */
export function tokenizeBold(text: string, allowBold: boolean): Run[][] {
  const words: Run[][] = [];
  let cur: Run[] = [];
  const flushWord = () => { if (cur.length) { words.push(cur); cur = []; } };
  const flushSpace = () => { flushWord(); words.push([{ text: " ", sup: false, sub: false }]); };
  const segsRaw: Array<{ t: string; b: boolean }> = [];
  if (allowBold) {
    const parts = text.split("**");
    for (let i = 0; i < parts.length; i++) if (parts[i]) segsRaw.push({ t: parts[i], b: i % 2 === 1 });
  } else {
    segsRaw.push({ t: text, b: false });
  }
  for (const s of segsRaw) {
    for (const seg of parseSegments(s.t)) {
      const pieces = seg.text.split(/(\s+)/);
      for (const p of pieces) {
        if (!p) continue;
        if (/^\s+$/.test(p)) flushSpace();
        else cur.push({ text: p, sup: seg.sup, sub: seg.sub, b: s.b });
      }
    }
  }
  flushWord();
  return words;
}

/** like tokenizeBold but "☐" becomes an inline checkbox run */
export function tokenizeWithBoxes(text: string, allowBold = false): Run[][] {
  const words: Run[][] = [];
  const chunks = text.split("\u2610");
  chunks.forEach((chunk, i) => {
    if (chunk) words.push(...tokenizeBold(chunk, allowBold));
    if (i < chunks.length - 1) words.push([{ text: "", sup: false, sub: false, box: true }]);
  });
  return words;
}

/** cover tokenizer: **bold** AND *italic* runs over the shared script pipeline */
export function coverRuns(text: string): Run[][] {
  const ESC = "\uE000";
  const src = text.replace(/\\\*/g, ESC);
  const segsRaw: Array<{ t: string; b: boolean; i: boolean }> = [];
  const boldParts = src.split("**");
  boldParts.forEach((p, i) => {
    if (!p) return;
    if (i % 2 === 1) segsRaw.push({ t: p.replace(ESC, "*"), b: true, i: false });
    else {
      const itParts = p.split("*");
      itParts.forEach((q, j) => { if (q) segsRaw.push({ t: q.replace(ESC, "*"), b: false, i: j % 2 === 1 }); });
    }
  });
  const words: Run[][] = [];
  let cur: Run[] = [];
  const flushWord = () => { if (cur.length) { words.push(cur); cur = []; } };
  const flushSpace = () => { flushWord(); words.push([{ text: " ", sup: false, sub: false }]); };
  for (const s of segsRaw) {
    for (const seg of parseSegments(s.t)) {
      for (const p of seg.text.split(/(\s+)/)) {
        if (!p) continue;
        if (/^\s+$/.test(p)) flushSpace();
        else cur.push({ text: p, sup: seg.sup, sub: seg.sub, b: s.b, i: s.i });
      }
    }
  }
  flushWord();
  return words;
}

/** MS tokenizer: **bold** + *math-italic* markers over the shared script pipeline */
export function msTokenize(text: string, allowBold = true): Run[][] {
  const words: Run[][] = [];
  let cur: Run[] = [];
  const flushWord = () => { if (cur.length) { words.push(cur); cur = []; } };
  const flushSpace = () => { flushWord(); words.push([{ text: " ", sup: false, sub: false }]); };
  const segsRaw: Array<{ t: string; b: boolean; i: boolean }> = [];
  const boldParts = allowBold ? text.split("**") : [text];
  boldParts.forEach((p, bi) => {
    if (!p) return;
    const bold = allowBold && bi % 2 === 1;
    markMathItalics(p).split("*").forEach((q, ji) => {
      if (q) segsRaw.push({ t: q, b: bold, i: ji % 2 === 1 });
    });
  });
  for (const s of segsRaw) {
    for (const seg of parseSegments(s.t)) {
      for (const p of seg.text.split(/(\s+)/)) {
        if (!p) continue;
        if (/^\s+$/.test(p)) flushSpace();
        else cur.push({ text: p, sup: seg.sup, sub: seg.sub, b: s.b, i: s.i });
      }
    }
  }
  flushWord();
  return words;
}

/* --------------------------------------------------------- MS text helpers */

/** strip inline "(1)"-style mark artifacts and table-header debris (pdf.ts) */
export function cleanMsText(t: string): string {
  return sanitize(t)
    .replace(/\s*Answer\s*\|\s*Mark\s*$/i, "")
    .replace(/\s*\|\s*/g, " ")
    .replace(/\s*Answer\s+Mark\s*$/i, "")
    .replace(/\((\d)\)/g, " ")
    .replace(/^[\s\u2212-]+/, "")
    .replace(/\s+Example\s*$/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** rebuild flattened fraction notes in MCQ distractor blobs (pdf.ts) */
function repairMcqFractionNote(t: string): string {
  return t.replace(
    /\(\s*\^\{([^{}]+)\}\s*\)\s+((?:(?!\b(?:because|incorrect|correct|wrong)\b).)+?)\s+(?=\b[A-D]\s+is\s+(?:not\s+the\s+correct|not\s+correct|incorrect|the\s+correct|wrong))/,
    (_m, num: string, den: string) => {
      const d = den.trim();
      const wrapped = /[×/+\-]/.test(d) ? `(${d})` : d;
      return `( ^{${num}}/_{${wrapped}} ) `;
    },
  );
}

/** split an MCQ marking-point blob into correct answer + distractor lines */
export function splitMcqBlob(text: string): { correct: string; note: string; distractors: string[] } {
  const t = repairMcqFractionNote(cleanMsText(text).replace(/\s+/g, " "));
  const m = t.match(/^(?:The\s+(?:only\s+)?correct\s+answer\s+is\s+([A-D])|([A-D])\s+is\s+the\s+(?:only\s+)?correct\s+answer)\s*/i);
  if (m) {
    const correct = `${m[1] ?? m[2]} is the correct answer`;
    const rest = t.slice(m[0].length).trim();
    const parts = rest
      .split(/(?=\b[A-D]\s+is\s+(?:not\s+the\s+correct|not\s+correct|incorrect|the\s+correct|wrong))/g)
      .map((s) => s.trim())
      .filter(Boolean);
    const note = parts.length > 1 ? parts.shift()! : "";
    return { correct, note, distractors: parts };
  }
  return { correct: "", note: "", distractors: [t] };
}

/** targeted repairs for fraction markup flattened by extraction in QWC blobs */
const QWC_TEXT_FIXES: Array<[RegExp, string]> = [
  [/Calculate stress using \^\{force\}and calculate strain using area \^\{extension\} \(allow symbol equations if terms defined\) original length/,
    "Calculate stress using ^{force}/_{area} and calculate strain using ^{extension}/_{original length} (allow symbol equations if terms defined)"],
  [/Calculate Young Modulus using \^\{stress\} \(allow symbol equations strain if terms defined\)/,
    "Calculate Young Modulus using ^{stress}/_{strain} (allow symbol equations if terms defined)"],
];

/** parse a QWC blob: intro + boilerplate tables + IC list (heights measured later in DOM) */
export function planQwcHtml(text: string): { intro: string; ics: Array<{ num: string; main: string; ors: string[] }> } {
  const fixed = QWC_TEXT_FIXES.reduce((acc, [re, rep]) => acc.replace(re, rep), text);
  const t = cleanMsText(fixed).replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();
  const icIdx = t.search(/Indicative content\b/i);
  const head = icIdx >= 0 ? t.slice(0, icIdx).trim() : t;
  const btIdx = head.search(/The following table shows how the marks should be awarded/i);
  const intro = (btIdx >= 0 ? head.slice(0, btIdx) : head).trim();
  const icPart = icIdx >= 0 ? t.slice(icIdx).replace(/^Indicative content[:\s]*/i, "")
    .replace(/^The following table[^.]*\.\s*/i, "").trim() : "";
  const segs = icPart.split(/(?=IC\d+\s)/g).map((x) => x.trim()).filter((x) => /^IC\d+/.test(x));
  const ics = segs.map((seg) => {
    const m = seg.match(/^(IC\d+)\s*([\s\S]*)$/);
    const num = m ? m[1] : "IC";
    const body = (m ? m[2] : seg).trim();
    const sentences = body.split(/(?<=\.)\s+(?=Or\s)/g).map((x) => x.trim()).filter(Boolean);
    return { num, main: sentences[0] ?? body, ors: sentences.slice(1) };
  });
  return { intro, ics };
}

/** answer-row label detection ("F =", "R1 =", "θ = N", "Viscosity = Pa s",
 *  "vM/vE =" — the 2023-jun Q11 stacked-fraction fold, "e.m.f. =" — the D18
 *  dotted-abbreviation admission) — pdf.ts isLabelLine.
 *  The label part admits '/' so a folded fraction label matches and '.' so
 *  dotted abbreviations ("e.m.f.", "p.d.") match; the unit group admits ONE
 *  internal space so compound units ("Pa s", "kg m") match; digits still
 *  exclude value lines ("L = 1.60 m"), keeping detection tight. A label may
 *  end in a letter/digit/')'/Greek OR be a pure letter-dot abbreviation
 *  (wph12-2024-jan Q14(c)(i) prints 'e.m.f. =' + 'Internal resistance =' as
 *  two dotted rows; corpus scan scripts/scan_islabel_dots.py: exactly one
 *  leaf changes). D19: '_{}'/'^{}' subscript markup is admitted (and a label
 *  may end in '}') so 'v_{p} =', 'θ_{2} =' match (wph12-2022-jun Q14(i),
 *  wph12-2022-oct Q18(a)). */
export function isLabelLine(s: string): { label: string; unit: string; left?: boolean } | null {
  const m = s.trim().match(/^([A-Za-z0-9 .()/\u03b1-\u03c9\u0391-\u03a9_^{}]{1,42}?)\s*=\s*([A-Za-z°/%]{1,6}(?: [A-Za-z°/%]{1,4})?)?\s*$/);
  if (!m) {
    // D12: bare capitalized word tails ('Advantage', 'Disadvantage' —
    // wph01-2018-jan Q13(b)(ii)) are answer-area WORD labels in the real
    // booklet: the word sits LEFT at the answer gutter with the dotted row
    // beside it (measured 2026-12-12: 'Advantage' x0=42.4 — D20 makes that
    // geometry explicit with `left`). Single word, no punctuation, no '=',
    // never a sentence (sentences end in a period).
    const w = s.trim().match(/^[A-Z][a-z]{2,20}$/);
    if (w) return { label: w[0], unit: "", left: true };
    // D20: 'Position A' / 'Position B' (wph12-2021-jan Q12) — two-token word
    // labels, same left-anchored geometry ('Position A' x0=42.5, dots after).
    // Second token is a single capital letter so figure captions ('Diagram 2')
    // can never match.
    const w2 = s.trim().match(/^[A-Z][a-z]{2,20} [A-Z]$/);
    if (w2) return { label: w2[0], unit: "", left: true };
    return null;
  }
  const label = m[1].trim();
  if (!label || (!/[A-Za-z0-9)\u03b1-\u03c9\u0391-\u03a9]$/.test(label)
      && !/\}$/.test(label)
      && !/^[A-Za-z](?:\.[A-Za-z]){1,5}\.?$/.test(label))) return null;
  return { label: `${label} =`, unit: m[2] ?? "" };
}

/** D14 (2026-12-10): the part asks the student to DRAW (a scaled vector
 *  diagram, a scale drawing) — the real booklet gives such parts a BLANK
 *  drawing space (no dotted rows; a ruler and protractor need clean paper)
 *  with the result label ("Tension = …") still at the foot. Measured against
 *  the source booklets: WPH11 June 2022 P70968A p18 (kite Q16(a) — the whole
 *  remaining page is blank), and the six other Unit-1 parts matching this
 *  pattern (2021-jun Q10, 2023-oct Q14, 2024-jun Q19, 2024-oct Q11,
 *  2025-jan Q18, 2019-jan Q15). Parts whose answer space carries an
 *  answerArea FIGURE already print blank via the aaFigs branch — this rule
 *  covers the figure-less drawing parts. */
export function isDrawingSpace(lines: string[]): boolean {
  return /scaled vector diagram|scale drawing|scaled diagram/i.test(lines.join(" "));
}
