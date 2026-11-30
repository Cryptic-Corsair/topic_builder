/** Phase 1 golden probe: feed every known unit/script pattern through every
 *  text channel (stem, part lines, MCQ options, MS marking points, guidance,
 *  example calculations, answer-label rows) and export probe PDFs for the
 *  geometry gate (scripts/phase1_gate.py). */
import { writeFileSync } from "fs";
import { buildPaper } from "../src/lib/pdf";
import type { Question, Part, MsRow } from "../src/lib/types";

/* every pattern observed in the bank + the roadmap's required set */
const STEM_LINES = [
  "A rectangular field has an area of 3500 m^{2} and a volume of 620 m^{3}.",
  "The density of a material is 1.03 × 10^{3} kg m^{−3}.",
  "A ball falls with an acceleration of 9.81 m s^{–2}.",
  "The Boltzmann constant is 1.38 × 10^{-23} J K^{-1}.",
  "Permittivity of free space: ε_{0} = 8.85 × 10^{-12} F m^{−1}.",
  "The angle θ to the horizontal is 24° and the angle of resultant force to horizontal is 37°.",
  "Aunicode probe line: the speed is 10³ m s⁻¹, the area is 12 m² and k is 1.38 × 10⁻²³ J K⁻¹.",
];

const partA: Part = {
  label: "a", marks: 3, qwc: false,
  lines: [
    "Calculate the weight of an object of mass 2.3 kg, where g = 9.81 N kg^{−1}.",
    "The Young modulus of copper is 1.1 × 10^{11} Pa and the wire has cross-section 4.2 × 10^{-7} m^{2}.",
    "Magnitude of resultant force =  N",
  ],
  figures: [], subparts: [],
};
const partB: Part = {
  label: "b", marks: 2, qwc: false,
  lines: ["Determine the speed of a wave with a negative-subscript probe: the velocity was measured as 0.048 m s_{−1}.",
          "Force ="],
  figures: [], subparts: [],
};

const msRowsA: MsRow[] = [{
  label: "1(a)", marks: 3, pages: [1],
  markingPoints: [
    { text: "Use of W = mg with g = 9.81 N kg^{−1}", marks: 1, guidance: ["Or 9.8 N kg^{−1} accepted"], example: false, image: null },
    { text: "Example of calculation: mass m = 2.3 kg so W = 2.3 × 9.81 = 22.6 N with v = 0.048 m s_{−1}", marks: null, guidance: [], example: true, image: null },
  ],
}];
const msRowsB: MsRow[] = [{
  label: "1(b)", marks: 2, pages: [1],
  markingPoints: [
    { text: "Use of E = 1.1 × 10^{11} Pa and A = 4.2 × 10^{-7} m^{2}", marks: 1, guidance: ["ecf from (a)"], example: false, image: null },
  ],
}];

const written: Question = {
  questionId: "PROBE-W1", session: "probe", sessionKey: "probe", year: 2026, series: "Probe",
  paperCode: "WPH11/01", number: 1, type: "written", totalMarks: 5, topic: "Probe", specArea: "Probe",
  difficulty: "medium", correctOption: null,
  stem: { lines: STEM_LINES, figures: [] },
  options: [], optionsFigure: null,
  parts: [partA, partB],
  ms: { total: 5, correctOption: null, rows: [...msRowsA, ...msRowsB] },
};

const mcq: Question = {
  questionId: "PROBE-M1", session: "probe", sessionKey: "probe", year: 2026, series: "Probe",
  paperCode: "WPH11/01", number: 2, type: "mcq", totalMarks: 1, topic: "Probe", specArea: "Probe",
  difficulty: "easy", correctOption: "A",
  stem: { lines: ["Which of the following is a unit of pressure?"], figures: [] },
  options: [
    { letter: "A", text: "1.0 × 10^{3} kg m^{−3}" },
    { letter: "B", text: "9.81 m s^{–2}" },
    { letter: "C", text: "1.38 × 10⁻²³ J K⁻¹" },
    { letter: "D", text: "3500 m^{2}" },
  ],
  optionsFigure: null, parts: [],
  ms: { total: 1, correctOption: "A", rows: [{
    label: "2", marks: 1, pages: [1],
    markingPoints: [{
      text: "The only correct answer is A (1.0 × 10^{3} kg m^{−3}) B is not correct because 9.81 m s^{–2} is an acceleration C is not correct because 1.38 × 10⁻²³ J K⁻¹ is the Boltzmann constant D is not correct because 3500 m^{2} is an area",
      marks: 1, guidance: [], example: false, image: null,
    }],
  }] },
};

async function main() {
  // NOTE the deliberately interleaved order: numbering must come out MCQ=1, written=2
  const questions = [written, mcq];
  const qp = await buildPaper(questions, "qp");
  writeFileSync("/home/z/my-project/scripts/probe_qp.pdf", qp);
  const ms = await buildPaper(questions, "ms");
  writeFileSync("/home/z/my-project/scripts/probe_ms.pdf", ms);
  console.log("probe PDFs written (interleaved order → paper numbering must be MCQ=1, written=2)");
}

main().catch((e) => { console.error(e); process.exit(1); });
