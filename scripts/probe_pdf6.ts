import { buildPaper } from "@/lib/pdf";
import { writeFileSync } from "fs";
async function main() {
  const res = await fetch("http://localhost:3000/api/questions?paper=WPH12/01");
  const body = await res.json();
  const q = body.questions.find((x: any) => x.sessionKey === "wph12-2025-jun" && x.number === 13);
  const bytes = await buildPaper([q], "qp",
    { orgName: "", watermark: "", settings: { fontFace: "serif", coverStyle: "replica", coverTitle: "", coverDate: "", orgSub: "", formulaSheet: true, examChrome: true, sectionTotals: true, extraPages: 0, accent: "quanta" } },
    { figureOrigin: "http://localhost:3000" });
  writeFileSync("/tmp/q13_probe.pdf", bytes);
  console.log("bytes:", bytes.length);
}
main();
