/**
 * measure_qwc.mjs — measure the REAL Edexcel booklet's QWC asterisk geometry.
 * Dumps text-item x positions for: the asterisk line "*(a)", normal "(a)"
 * labels, question numbers, and the "(6)" marks, on the given page.
 * Usage: node scripts/measure_qwc.mjs <pdf> <pageNo1Based>
 */
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const [pdfPath, pageArg] = process.argv.slice(2);
const doc = await pdfjs.getDocument({ url: pdfPath, useSystemFonts: false }).promise;
const pageNo = parseInt(pageArg, 10);
const page = await doc.getPage(pageNo);
const tc = await page.getTextContent();
console.log(`page ${pageNo} / ${doc.numPages}  (viewport height ${page.getViewport({ scale: 1 }).height})`);

for (const it of tc.items) {
  const s = it.str ?? "";
  const x = it.transform[4], y = it.transform[5];
  const t = s.trim();
  // interesting lines: asterisks, part labels, question numbers, marks, stem starts
  if (
    t.includes("*") ||
    /^\(?[a-zivx]+\)?$/i.test(t) ||
    /^\(?\d{1,2}\)?$/.test(t) ||
    /^(16|17|18)\b/.test(t) ||
    /^After an atom/.test(t) ||
    /^Explain the process/.test(t) ||
    /^Your answer should/.test(t)
  ) {
    console.log(`x=${x.toFixed(2).padStart(7)}  y=${y.toFixed(2).padStart(7)}  w=${(it.width ?? 0).toFixed(2).padStart(6)}  font=${it.fontName ?? "?"}  |${s}|`);
  }
}
