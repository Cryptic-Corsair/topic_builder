/* Render one WPH12 paper through the real export engine and save the PDF —
   visual verification of the cover, questions and the physics-unit2 formula
   sheet outside the E2E gate. */
import { buildPaper } from "../src/lib/pdf";
import fs from "fs";

async function main() {
  const res = await fetch("http://localhost:3000/api/questions?paper=WPH12/01");
  const data = await res.json();
  const qs = (data.questions ?? data).filter((q: any) => q.sessionKey === "wph12-2022-jan").slice(0, 8);
  if (!qs.length) throw new Error("no questions");
  const bytes = await buildPaper(qs, "qp");
  fs.writeFileSync("/tmp/render/wph12_qp_sample.pdf", bytes);
  console.log("wrote", bytes.length, "bytes,", qs.length, "questions");
}
main();
