/**
 * Quick sanity check of assemble.ts sorting/spread logic against the live bank.
 * (The full randomized invariant probe is scripts/phase6_assemble_probe.ts.)
 */
import { assembleDraft, seededRng, type Spread, type Strategy } from "../src/lib/assemble";
import type { Question } from "../src/lib/types";

async function main() {
  const res = await fetch("http://localhost:3000/api/questions");
  const { questions } = (await res.json()) as { questions: Question[] };
  console.log("bank:", questions.length);

  const rank: Record<string, number> = { easy: 0, medium: 1, hard: 2 };
  const spec = {
    strategy: "quick" as Strategy,
    targetMode: "marks" as const,
    targetValue: 50,
    ramp: "steady" as const,
    spread: "hardest-first" as Spread,
  };
  for (const seed of [1, 2, 3]) {
    const ids = assembleDraft(questions, spec, [], seededRng(seed));
    const qs = ids.map((id) => questions.find((q) => q.questionId === id)!);
    const ranks = qs.map((q) => rank[q.difficulty]);
    // hardest-first applies within each section (Section A MCQs come first,
    // mirroring the printed paper), so check monotonic desc per section
    const sections: number[][] = [[], []];
    for (const q of qs) sections[q.type === "mcq" ? 0 : 1].push(rank[q.difficulty]);
    const sorted = sections.every((sec) => sec.every((r, i) => i === 0 || sec[i - 1] >= r));
    const marks = qs.reduce((a, q) => a + q.totalMarks, 0);
    const mcqFirst = qs.every((q, i) => q.type !== "written" || qs.slice(i).every((x) => x.type === "written"));
    console.log(
      `seed ${seed}: ${ids.length}q, ${marks} marks, per-section-desc=${sorted}, mcqFirst=${mcqFirst}, seq=${ranks.join("")}`,
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
