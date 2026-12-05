/**
 * paper-meta.ts — client-safe paper profile lookup.
 *
 * The registry (src/lib/paper-registry.json) is the single source of truth
 * for every paper Quanta can build; the PDF engine (src/lib/pdf.ts, Node
 * runtime) imports pdf-lib and must never be pulled into a client bundle —
 * so UI components (page, rail) resolve their display metadata through this
 * light module instead. Physics, chemistry, maths, IAL and IGCSE all flow
 * through the same lookup: adding papers to the registry automatically adds
 * them to the UI, no code change.
 */
import registryJson from "@/lib/paper-registry.json";

export interface PaperMeta {
  key: string;
  qual: string;              // "IAL" | "IGCSE"
  qualLong: string;
  subject: string;           // "physics" | "chemistry" | "maths"
  subjectDisplay: string;
  unit: number;
  unitLabel: string;
  paperCode: string;         // e.g. "WPH11/01"
  fileLabel: string;         // e.g. "WPH11" — export file names derive from it
  minutesPerMark: number;
}

interface RegistryPaper {
  key: string; qual: string; subject: string; subjectDisplay: string;
  unit: number; unitLabel: string; fileLabel: string; minutesPerMark?: number;
}
interface Registry {
  version: number;
  quals: Record<string, { long: string }>;
  papers: Record<string, RegistryPaper>;
}

const REGISTRY = registryJson as unknown as Registry;

/** All papers in the registry, keyed by paperCode — UI selectors build from it. */
export function allPapers(): Record<string, PaperMeta> {
  const out: Record<string, PaperMeta> = {};
  for (const [code, p] of Object.entries(REGISTRY.papers)) {
    out[code] = {
      key: p.key,
      qual: p.qual,
      qualLong: REGISTRY.quals[p.qual]?.long ?? p.qual,
      subject: p.subject,
      subjectDisplay: p.subjectDisplay,
      unit: p.unit,
      unitLabel: p.unitLabel,
      paperCode: code,
      fileLabel: p.fileLabel,
      minutesPerMark: p.minutesPerMark ?? 1.125,
    };
  }
  return out;
}

/** Profile of one paperCode; throws with an actionable message when the code
 *  is not in the registry — the UI must never silently show a wrong header
 *  for a paper the engine cannot render. */
export function paperMetaOf(paperCode: string): PaperMeta {
  const papers = allPapers();
  const meta = papers[paperCode];
  if (!meta) {
    throw new Error(
      `[paper-meta] paperCode '${paperCode}' is not in src/lib/paper-registry.json — add the paper before seeding questions for it`,
    );
  }
  return meta;
}

/** Active paper of a draft: every question of one draft shares a single
 *  paperCode (the render guardrail enforces it; the builder keeps the pool
 *  scoped). Falls back to the first paper when the draft is empty. */
export function activePaperMeta(paperCodes: string[]): PaperMeta {
  const papers = allPapers();
  const present = [...new Set(paperCodes.filter((c) => papers[c]))];
  const code = present[0] ?? Object.keys(papers)[0];
  if (!code) {
    throw new Error("[paper-meta] registry has no papers");
  }
  return papers[code];
}

/** Curated topic display order per subject. Topics missing from the list
 *  append alphabetically after it (rail.tsx) — a new subject therefore shows
 *  all its bank topics immediately, and gains a curated order later by
 *  adding a data list here (mirrors the taxonomy file order, which is the
 *  pipeline-side source of truth). */
export const TOPIC_ORDER: Record<string, string[]> = {
  physics: [
    "Kinematics",
    "Forces & Newton's laws",
    "Moments & equilibrium",
    "Momentum",
    "Work, energy & power",
    "Materials — solids",
    "Materials — fluids",
  ],
};

/** Curated sub-topic drill-down per subject, per topic. A topic without an
 *  entry simply shows no children (rail.tsx) — future units pick up their
 *  sub-topic tree the moment one is added here. Sub-topic names are globally
 *  unique within a subject so the filter can treat them as an independent
 *  dimension. Mirrors pipeline/engine/taxonomies + topics_verified.json. */
export const SUBTOPIC_ORDER: Record<string, Record<string, string[]>> = {
  physics: {
    "Kinematics": [
      "Motion graphs",
      "Equations of motion",
      "Projectiles",
      "Free fall & measuring g",
    ],
    "Forces & Newton's laws": [
      "Newton's laws",
      "Resultants & equilibrium",
      "Vectors & scalars",
      "Weight & gravitational field",
      "Drag & terminal velocity",
    ],
    "Moments & equilibrium": [
      "Principle of moments",
      "Centre of gravity & stability",
    ],
    "Momentum": [
      "Conservation of momentum",
      "Momentum & impulse",
    ],
    "Work, energy & power": [
      "Work & energy transfer",
      "Power & efficiency",
    ],
    "Materials — solids": [
      "Springs & Hooke's law",
      "Stress, strain & Young modulus",
      "Material properties & deformation",
    ],
    "Materials — fluids": [
      "Upthrust, flotation & density",
      "Viscosity & Stokes' law",
      "Terminal velocity in fluids",
    ],
  },
};

/** topic → its sub-topic names, unioned across subjects (names are unique
 *  within a subject; cross-subject collisions are harmless — this only drives
 *  "clear a topic's children when the topic is unselected"). */
const SUBTOPIC_INDEX: Map<string, Set<string>> = (() => {
  const m = new Map<string, Set<string>>();
  for (const perSubject of Object.values(SUBTOPIC_ORDER)) {
    for (const [topic, subs] of Object.entries(perSubject)) {
      const set = m.get(topic) ?? new Set<string>();
      for (const s of subs) set.add(s);
      m.set(topic, set);
    }
  }
  return m;
})();

export function subtopicsOfTopic(topic: string): Set<string> {
  return SUBTOPIC_INDEX.get(topic) ?? new Set<string>();
}

/** Question-kind taxonomy — the independent "question kind" filter (NOT part
 *  of the topic/sub-topic tree). Multi-label: a question can be several. */
export const QKINDS: { key: string; label: string; hint: string }[] = [
  { key: "calculation", label: "Calculation", hint: "Numeric computation — calculate, determine, show that" },
  { key: "graph", label: "Graph", hint: "Reading, interpreting or sketching graphs" },
  { key: "explain", label: "Explain", hint: "Qualitative reasoning — explain, deduce, justify" },
  { key: "recall", label: "Recall", hint: "Definitions, states and single facts" },
  { key: "practical", label: "Practical", hint: "Experiments, measurements and methods" },
];
