const fs = require("fs");
const qs = JSON.parse(fs.readFileSync("tool-results/questions.json", "utf8"));
const arr = Array.isArray(qs) ? qs : qs.questions ?? qs.data;

// real list markers only (bullets, dashes, paren letters, numbered)
const LISTY = /^([•–—]|\((?:[A-E]|\d+)\)|[A-E][).]\s|\d+[).]\s)/;

const collect = (owner, kind, q) => {
  const lines = owner.lines ?? [];
  const breaks = new Set(owner.paraBreaks ?? []);
  // paragraph starts: 0 and each paraBreak
  const starts = new Set([0, ...(owner.paraBreaks ?? [])]);
  const out = { listy: [], figAtStart: 0, figTrueMid: 0, figTail: 0, midSamples: [] };
  lines.forEach((l, i) => {
    if (LISTY.test(l)) out.listy.push([q.session, q.number, kind, i, l.slice(0, 70)]);
  });
  for (const f of owner.figures ?? []) {
    if (f.afterLine == null) continue;
    if (starts.has(f.afterLine)) out.figAtStart++;
    else if (f.afterLine >= lines.length) out.figTail++;
    else {
      out.figTrueMid++;
      if (out.midSamples.length < 10) out.midSamples.push([
        q.session, q.number, kind, "afterLine=" + f.afterLine, "of " + lines.length + " lines",
        "paraBreaks=" + JSON.stringify(owner.paraBreaks ?? []),
        "| line" + f.afterLine + ": " + (lines[f.afterLine] || "").slice(0, 60),
        "| line" + (f.afterLine - 1) + ": " + (lines[f.afterLine - 1] || "").slice(0, 60),
      ]);
    }
  }
  return out;
};

let listy = [], atStart = 0, trueMid = 0, tail = 0; const midSamples = [];
for (const q of arr) {
  if (q.stem) { const r = collect(q.stem, "stem", q); listy.push(...r.listy); atStart += r.figAtStart; trueMid += r.figTrueMid; tail += r.figTail; midSamples.push(...r.midSamples); }
  for (const p of q.parts ?? []) {
    const r = collect(p, "part", q); listy.push(...r.listy); atStart += r.figAtStart; trueMid += r.figTrueMid; tail += r.figTail; midSamples.push(...r.midSamples);
    for (const sp of p.subparts ?? []) { const s = collect(sp, "subpart", q); listy.push(...s.listy); atStart += s.figAtStart; trueMid += s.figTrueMid; tail += s.figTail; midSamples.push(...s.midSamples); }
  }
}
console.log("REAL list-marker lines:", listy.length, JSON.stringify(listy, null, 1));
console.log("anchored figs: at-paragraph-start:", atStart, "| trailing (after last line):", tail, "| TRUE mid-paragraph:", trueMid);
console.log(JSON.stringify(midSamples, null, 1));
