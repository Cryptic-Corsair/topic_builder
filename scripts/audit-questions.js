/**
 * audit-questions.js — full structural audit of the WPH11 Unit-1 bank.
 * Checks identity, marks consistency, MCQ shape, text hygiene, figures on
 * disk, paraBreaks ranges, MS shape. Prints every finding with a locator.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const j = JSON.parse(fs.readFileSync("tool-results/questions.json", "utf8"));
const arr = Array.isArray(j) ? j : j.questions ?? j.data;
const issues = [];
const loc = (q, where) => `${q.session} Q${q.number} [${q.questionId}] ${where}`;
const flag = (q, where, msg) => issues.push(`${loc(q, where)}: ${msg}`);

// ---------- 1. identity ----------
const ids = new Map();
for (const q of arr) {
  if (ids.has(q.questionId)) flag(q, "id", `duplicate questionId (first at ${ids.get(q.questionId)})`);
  ids.set(q.questionId, q.session + " Q" + q.number);
}
const bySession = new Map();
for (const q of arr) {
  if (!bySession.has(q.session)) bySession.set(q.session, []);
  bySession.get(q.session).push(q);
}
for (const [sess, qs] of bySession) {
  const nums = qs.map((q) => q.number).sort((a, b) => a - b);
  for (let i = 1; i <= nums.length; i++) {
    if (nums[i - 1] !== i) { flag(qs[0], "numbering", `${sess}: expected 1..${nums.length}, got gaps/dupes (e.g. ${nums.slice(0, 12).join(",")})`); break; }
  }
  if (q => false) {} // noop
}
console.log("sessions:", bySession.size, "| per-session counts:", [...bySession.entries()].map(([s, q]) => `${s.split(" ")[0]}${s.split(" ")[1]}:${q.length}`).join(" "));

// ---------- 2. marks consistency ----------
for (const q of arr) {
  const partMarks = q.parts.reduce((a, p) => {
    if (p.subparts && p.subparts.length) return a + p.subparts.reduce((b, sp) => b + (sp.marks ?? 0), 0);
    return a + (p.marks ?? 0);
  }, 0);
  if (partMarks > 0 && partMarks !== q.totalMarks) {
    flag(q, "marks", `part marks sum ${partMarks} != totalMarks ${q.totalMarks}`);
  }
  if (q.ms?.total != null && q.ms.total !== q.totalMarks) {
    flag(q, "marks", `ms.total ${q.ms.total} != totalMarks ${q.totalMarks}`);
  }
}

// ---------- 3. MCQ shape ----------
for (const q of arr) {
  if (q.type === "mcq") {
    if (q.correctOption == null) flag(q, "mcq", "no correctOption");
    else if (!/^[A-D]$/.test(q.correctOption)) flag(q, "mcq", `bad correctOption ${JSON.stringify(q.correctOption)}`);
    if (q.options.length === 4) {
      q.options.forEach((o, i) => {
        const want = "ABCD"[i];
        if (o.letter !== want) flag(q, "mcq", `option ${i} letter ${o.letter} != ${want}`);
        if (!o.text || !o.text.trim()) flag(q, "mcq", `option ${o.letter} empty text`);
      });
    } else if (!q.optionsFigure) {
      flag(q, "mcq", `options.length=${q.options.length} and no optionsFigure`);
    }
  } else {
    if (q.options && q.options.length) flag(q, "written", `has ${q.options.length} options but type=written`);
    if (q.correctOption != null) flag(q, "written", `correctOption ${q.correctOption} on a written question`);
  }
}

// ---------- 4. structure + text hygiene ----------
const MARKS_LINE = /^\*?\(\d+\)$/;
for (const q of arr) {
  const stemLines = q.stem?.lines ?? [];
  if (stemLines.length === 0 && !(q.parts.length === 1 && !q.parts[0].label)) {
    // merged shape is legal; flag only empty-everything
    if (q.parts.every((p) => !(p.lines ?? []).length && !p.subparts?.length)) flag(q, "stem", "no text anywhere");
  }
  const checkLines = (lines, where, pb) => {
    (lines ?? []).forEach((l, i) => {
      if (typeof l !== "string") flag(q, where, `line ${i} not a string`);
      else {
        if (MARKS_LINE.test(l.trim())) flag(q, where, `leftover marks line ${JSON.stringify(l)}`);
        if (/  +/.test(l)) flag(q, where, `double space in line ${i}: ${JSON.stringify(l.slice(0, 60))}`);
        if (/[ \t]+$/.test(l)) flag(q, where, `trailing space line ${i}`);
        if (!l.trim()) flag(q, where, `empty line ${i}`);
      }
    });
    for (const b of pb ?? []) {
      if (b < 0 || b >= (lines ?? []).length) flag(q, where, `paraBreak index ${b} out of range (lines=${(lines ?? []).length})`);
    }
  };
  checkLines(stemLines, "stem", q.stem?.paraBreaks);
  q.parts.forEach((p, pi) => {
    if (p.label == null && p.subparts?.length) flag(q, `part${pi}`, "unlabelled part with subparts");
    checkLines(p.lines, `part${pi}(${p.label ?? "-"})`, p.paraBreaks);
    (p.subparts ?? []).forEach((sp, si) => checkLines(sp.lines, `sub${pi}.${si}(${sp.label ?? "-"})`, sp.paraBreaks));
  });
  // QWC asterisk markers left in text
  const firstStem = stemLines[0] ?? "";
  if (!/^\*\d{1,2}\s/.test(firstStem) && /^\*/.test(firstStem)) flag(q, "stem", `leading asterisk oddity: ${JSON.stringify(firstStem.slice(0, 40))}`);
}

// ---------- 5. figures on disk + fingerprint ----------
const figRoot = path.join(process.cwd(), "public");
const figSeen = new Set();
let figCount = 0, missing = 0, hashMismatch = 0;
const checkFigs = (figs, q, where) => {
  for (const f of figs ?? []) {
    figCount++;
    if (!f.path) { flag(q, where, "figure without path"); continue; }
    if (figSeen.has(f.path)) continue;
    figSeen.add(f.path);
    const fp = path.join(figRoot, f.path.replace(/^\//, ""));
    if (!fs.existsSync(fp)) { missing++; flag(q, where, `figure file missing: ${f.path}`); continue; }
    if (f.sha256) {
      const h = crypto.createHash("sha256").update(fs.readFileSync(fp)).digest("hex");
      if (h !== f.sha256) { hashMismatch++; flag(q, where, `figure sha256 mismatch: ${f.path}`); }
    }
    if (f.rect && !(Array.isArray(f.rect) && f.rect.length === 4 && f.rect[2] > f.rect[0] && f.rect[3] > f.rect[1])) {
      flag(q, where, `bad rect ${JSON.stringify(f.rect)} on ${f.path}`);
    }
  }
};
for (const q of arr) {
  checkFigs(q.stem?.figures, q, "stem");
  checkFigs(q.optionsFigure ? [q.optionsFigure] : [], q, "optionsFigure");
  q.parts.forEach((p, pi) => {
    checkFigs(p.figures, q, `part${pi}`);
    (p.subparts ?? []).forEach((sp, si) => checkFigs(sp.figures, q, `sub${pi}.${si}`));
  });
}

// ---------- 6. mark scheme shape ----------
for (const q of arr) {
  const rows = q.ms?.rows ?? [];
  if (!rows.length) { flag(q, "ms", "no MS rows"); continue; }
  const sumRows = rows.reduce((a, r) => a + (r.marks ?? 0), 0);
  if (q.type === "mcq") {
    // MCQ rows are usually one 1-mark row
  } else if (sumRows > 0 && sumRows !== q.totalMarks) {
    flag(q, "ms", `MS rows sum ${sumRows} != totalMarks ${q.totalMarks}`);
  }
  rows.forEach((r, ri) => {
    if (r.marks == null && q.type !== "mcq") flag(q, `ms[${ri}]`, "row without marks");
    if (!r.markingPoints?.length) flag(q, `ms[${ri}]`, "row without marking points");
    r.markingPoints.forEach((mp, mi) => {
      if (!mp.text || !mp.text.trim()) flag(q, `ms[${ri}].mp${mi}`, "empty marking point text");
    });
  });
}

// ---------- 7. metadata ----------
const DIFF = new Set(["easy", "medium", "hard"]);
for (const q of arr) {
  if (!DIFF.has(q.difficulty)) flag(q, "meta", `bad difficulty ${q.difficulty}`);
  if (!q.topic) flag(q, "meta", "no topic");
  if (!q.specArea) flag(q, "meta", "no specArea");
  if (q.paperCode !== "WPH11/01") flag(q, "meta", `paperCode ${q.paperCode}`);
  if (!q.year || !q.series) flag(q, "meta", `year/series ${q.year}/${q.series}`);
}

console.log(`\nfigures: ${figCount} refs, ${figSeen.size} unique files | missing: ${missing} | sha mismatch: ${hashMismatch}`);
console.log(`\n===== ${issues.length} ISSUES =====`);
for (const i of issues) console.log(" · " + i);
if (!issues.length) console.log("(none — bank is clean)");
