const fs = require("fs");
const qs = JSON.parse(fs.readFileSync("tool-results/questions.json", "utf8"));
const arr = Array.isArray(qs) ? qs : qs.questions ?? qs.data;

// 1. Do any lines start with list markers / labels that must NOT be joined?
const LISTY = /^([•–—]|\(?[A-E]\)|[A-E]\s|(\d+)(\.|\))\s)/;
let listy = 0; const listySamples = [];
let empty = 0;
let colonEnd = 0; const colonSamples = [];
// 2. figures anchored mid-paragraph?
let figAnchors = 0, figMidPara = 0, figAtParaStart = 0; const midSamples = [];
// 3. trailing/leading spaces
let lead = 0, trail = 0;

const collect = (owner, kind, q, paraBreaks) => {
  const lines = owner.lines ?? [];
  const breaks = new Set(paraBreaks ?? []);
  lines.forEach((l, i) => {
    if (typeof l !== "string") return;
    if (LISTY.test(l)) { listy++; if (listySamples.length < 8) listySamples.push([q.session, q.number, kind, i, l.slice(0, 70)]); }
    if (l.trim() === "") { empty++; }
    if (/:\s*$/.test(l.trim())) { colonEnd++; if (colonSamples.length < 6) colonSamples.push([q.session, q.number, kind, i, l.slice(0, 70)]); }
    if (/^\s/.test(l)) lead++;
    if (/\s$/.test(l)) trail++;
  });
  for (const f of owner.figures ?? []) {
    if (f.afterLine == null) continue;
    figAnchors++;
    // mid-paragraph = not a paragraph start (i>0 not in breaks) — i.e. joining would swallow the anchor
    if (f.afterLine !== 0 && !breaks.has(f.afterLine)) {
      figMidPara++;
      if (midSamples.length < 8) midSamples.push([q.session, q.number, kind, f.afterLine, lines.length, JSON.stringify(paraBreaks ?? [])]);
    } else figAtParaStart++;
  }
};

for (const q of arr) {
  if (q.stem) collect(q.stem, "stem", q, q.stem.paraBreaks);
  for (const p of q.parts ?? []) {
    collect(p, "part", q, p.paraBreaks);
    for (const sp of p.subparts ?? []) collect(sp, "subpart", q, sp.paraBreaks);
  }
}
console.log("list-marker lines:", listy, JSON.stringify(listySamples, null, 1));
console.log("empty lines:", empty, "| leading-space:", lead, "| trailing-space:", trail);
console.log("colon-ending lines:", colonEnd, JSON.stringify(colonSamples.map(s=>s.join(" ")), null, 1));
console.log("anchored figs:", figAnchors, "| at para start:", figAtParaStart, "| MID-paragraph:", figMidPara, JSON.stringify(midSamples.map(s=>s.join(" ")), null, 1));

// 4. how wide are the longest stored lines vs the column? (chars as a proxy)
let over = 0; const longs = [];
for (const q of arr) {
  for (const p of q.parts ?? []) {
    for (const l of p.lines ?? []) {
      if (l.length > 88) { over++; if (longs.length < 5) longs.push([q.session, q.number, l.length, l.slice(0, 100)]); }
    }
  }
}
console.log("part lines longer than 88 chars:", over, JSON.stringify(longs.map(s=>s.join(" | ")), null, 1));
