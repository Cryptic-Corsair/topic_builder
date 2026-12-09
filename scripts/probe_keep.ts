/* probe_keep.ts — run planPart on Q17(b) of wph11-2023-jan from the live API
 * payload and print the paragraph blocks it produces (D12 keepLines check). */
import { planQuestion } from "@/components/quanta/paper/qp-plan";
import { joinParagraphs } from "@/lib/paragraphs";

async function main() {
  const res = await fetch("http://localhost:3000/api/questions?paper=WPH11/01");
  const body = await res.json();
  const q = body.questions.find((x: any) => x.sessionKey === "wph11-2023-jan" && x.number === 17);
  if (!q) { console.log("Q17 not found"); return; }
  const pb = q.parts[1];
  console.log("keepLines:", pb.keepLines, "paraBreaks:", pb.paraBreaks);
  const paras = joinParagraphs(pb.lines, pb.paraBreaks, [], pb.keepLines ?? [], pb.centeredLines ?? []);
  for (const p of paras) {
    console.log(`[gap=${p.gap} centered=${!!p.centered}] ${JSON.stringify(p.text.slice(0, 90))}`);
  }
  const blocks = planQuestion(q, 17);
  for (const b of blocks) {
    if (b.kind === "para" || b.kind === "partFirst") {
      const txt = (b as any).words?.map((w: any) => w.map((r: any) => r.text).join("")).join(" ") ?? "";
      console.log(`BLOCK ${b.kind} centered=${(b as any).centered ?? false}: ${txt.slice(0, 96)}`);
    }
  }
}
main();
