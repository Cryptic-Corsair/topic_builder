/**
 * probe_answer_rows_2425.ts — end-to-end answer-space fidelity probe.
 *
 * For EVERY written leaf part of the WPH11 sessions it lists (default: the
 * five 2024/2025 sessions audited by D16; pass "2123" to probe the nine
 * 2021-2023 sessions added by the D16 extension), run the
 * LIVE planner (planQuestion — the exact function the paper canvas and the
 * export engine share via qp-plan/paper-layout) and assert that the rendered
 * answer space (plain dotted rows + label rows, with label text) equals the
 * counts measured independently from the source QPs by
 * scripts/count_dotted_lines_2425.py (stored in scripts/dotlines_<sess>.json).
 *
 * Sequence model (mirrors planPart's emission rule exactly): a leaf emits one
 * "answer" block iff marks>0 && no subparts && NOT(aaHere with no tail
 * labels), where aaHere = leaf has a trailing figure flagged answerArea.
 * Both the payload walk and the counter report leaves in bank walk order, so
 * expected entries and counter entries zip positionally.
 *
 * Run: npx tsx scripts/probe_answer_rows_2425.ts [2123]
 */
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import type { Question, Part } from "../src/lib/types";
import { planQuestion } from "../src/components/quanta/paper/qp-plan";

const DB = new PrismaClient();
const SESSIONS = process.argv[2] === "2123"
  ? ["wph11-2021-jan", "wph11-2021-jun", "wph11-2021-oct",
     "wph11-2022-jan", "wph11-2022-jun", "wph11-2022-oct",
     "wph11-2023-jan", "wph11-2023-jun", "wph11-2023-oct"]
  : process.argv[2] === "u2"
  ? ["wph12-2024-jan", "wph12-2024-jun", "wph12-2024-oct",
     "wph12-2025-jan", "wph12-2025-jun", "wph12-2025-oct"]
  : process.argv[2] === "u2223"
  ? ["wph12-2022-jan", "wph12-2022-jun", "wph12-2022-oct",
     "wph12-2023-jan", "wph12-2023-jun", "wph12-2023-oct"]
  : process.argv[2] === "u1921"
  ? ["wph12-2019-jun", "wph12-2020-jan", "wph12-2020-oct",
     "wph12-2021-jan", "wph12-2021-jun", "wph12-2021-oct"]
  : ["wph11-2024-jan", "wph11-2024-jun", "wph11-2024-oct",
     "wph11-2025-jan", "wph11-2025-jun"];

type CounterLeaf = {
  label: string; marks: number | null;
  plain: number; label_lines: string[]; src_label_texts: string[];
};

/** pdf.ts isLabelLine twin — decides which payload lines print as label rows.
 *  '/' admitted for the 2023-jun Q11 stacked-fraction fold ('vM/vE =');
 *  '.' admitted (letter-dot abbreviation) for 'e.m.f. =' (D18);
 *  '_{}'/'^{}' markup admitted (and a label may end in '}') for the engine's
 *  folded labels 'v_{p} =', 'θ_{2} =' (D19). */
function isLabelLine(s: string): { label: string; unit: string; left?: boolean } | null {
  const m = s.trim().match(/^([A-Za-z0-9 .()\/\u03b1-\u03c9\u0391-\u03a9_^{}]{1,42}?)\s*=\s*([A-Za-z°/%]{1,6}(?: [A-Za-z°/%]{1,4})?)?\s*$/);
  if (!m) {
    const w = s.trim().match(/^[A-Z][a-z]{2,20}$/);
    if (w) return { label: w[0], unit: "", left: true };
    // D20: two-token word labels ('Position A', wph12-2021-jan Q12)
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

function walk(p: Part, depth: number, out: any[]) {
  out.push({ leaf: p, depth });
  for (const sp of (p as any).subparts ?? []) walk(sp, depth + 1, out);
}

function tailLabels(part: Part): { label: string; unit: string }[] {
  const raw = (part.lines ?? []) as string[];
  const labels: { label: string; unit: string }[] = [];
  let end = raw.length;
  while (end > 1 && labels.length < 4) {
    const cand = isLabelLine(raw[end - 1]);
    if (!cand) break;
    labels.unshift(cand);
    end--;
  }
  return labels;
}

function normLabel(l: { label: string; unit?: string }): string {
  // D19: the plan folds subscripts as 'v_{p} =' while the source row text is
  // plain 'vp' — compare label identity with the script markup stripped.
  const base = l.label.replace(/\s*=\s*$/, "").trim()
    .replace(/[_^]\{([^{}]*)\}/g, "$1");
  return (base + (l.unit ? ` ${l.unit}` : "")).replace(/\s+/g, " ").trim();
}

function normDetail(d: string): string {
  return d.replace(/\[|\]/g, "").replace(/\s+/g, " ").trim();
}

async function main() {
  let checked = 0;
  let fails = 0;
  for (const sess of SESSIONS) {
    const rows = await DB.question.findMany({
      where: { sessionKey: sess, type: "written" },
      orderBy: { number: "asc" },
    });
    const report = JSON.parse(readFileSync(`scripts/dotlines_${sess}.json`, "utf8"));
    const byQ = new Map<number, CounterLeaf[]>();
    for (const q of report.questions) byQ.set(q.q, q.leaves);

    for (const row of rows) {
      const payload = JSON.parse(row.payload) as unknown as Question;
      const q = { ...payload, questionId: row.id } as Question;
      const counterLeaves = byQ.get(row.number);
      if (!counterLeaves) { console.log(`MISSING counter data for ${row.id}`); fails++; continue; }

      // bank walk order — the counter used the same order
      const walked: { leaf: Part; depth: number }[] = [];
      for (const p of (q.parts ?? []) as Part[]) walk(p, 1, walked);
      if (walked.length !== counterLeaves.length) {
        console.log(`FAIL ${row.id}: ${walked.length} payload leaves vs ${counterLeaves.length} counter leaves`);
        fails++;
        continue;
      }

      // mirror planPart's emission rule
      const expected: { lf: CounterLeaf; tail: { label: string; unit: string }[] }[] = [];
      walked.forEach(({ leaf }, i) => {
        const marks = (leaf as any).marks ?? 0;
        const subs = ((leaf as any).subparts ?? []).length;
        const aaHere = ((leaf as any).figures ?? []).some(
          (f: any, k: number) => {
            const lines = ((leaf as any).lines ?? []) as string[];
            void k; void lines;
            return f.answerArea && f.position !== "before";
          });
        const tail = tailLabels(leaf);
        const emits = marks > 0 && subs === 0 && (!aaHere || tail.length > 0);
        if (emits) expected.push({ lf: counterLeaves[i], tail });
      });

      const blocks = planQuestion(q, row.number);
      const answers = blocks.filter((b: any) => b.kind === "answer") as any[];
      if (answers.length !== expected.length) {
        console.log(`FAIL ${row.id}: ${answers.length} answer blocks vs ${expected.length} expected leaves`);
        fails++;
        continue;
      }
      answers.forEach((b, i) => {
        const exp = expected[i].lf;
        const plain = b.extra ?? 0;
        const labels = (b.labels ?? []).map(normLabel);
        const expTexts = exp.src_label_texts.map(normDetail);
        const okPlain = plain === exp.plain;
        // text equality per label row — except an EMPTY source text, which is
        // the printed STACKED-FRACTION label (2023-jun Q11 'v_M over v_E =
        // ......'): it pairs with the plan's folded '/' label positionally.
        const okLabels = labels.length === exp.label_lines.length
          && labels.every((t: string, k: number) =>
            expTexts[k] === "" ? t.includes("/") : t === expTexts[k]);
        checked++;
        if (!okPlain || !okLabels) {
          fails++;
          console.log(`FAIL ${row.id}(${exp.label}) marks=${exp.marks}: plan=${plain}+${labels.length}L[${labels.join("|")}] source=${exp.plain}+${exp.label_lines.length}L[${expTexts.join("|")}]`);
        }
      });
    }
  }
  console.log(`\nPLANNER vs SOURCE: ${checked} leaf answer spaces checked, ${fails} failures`);
  await DB.$disconnect();
  process.exit(fails ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
