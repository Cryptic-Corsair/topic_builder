"use client";

import { create } from "zustand";
import type { Filters, Question, Slot, Difficulty, QType } from "@/lib/types";
import {
  assembleDraft,
  estimateDraft,
  sectionOrder,
  type BuildSpec,
  type Strategy,
  type TargetMode,
  type RampShape,
  type Spread,
} from "@/lib/assemble";

/** Curated topic order lives in paper-meta (per subject, registry-adjacent
 *  data) — the topic filter itself derives from the bank, so a new subject's
 *  topics appear automatically. */
export { TOPIC_ORDER } from "@/lib/paper-meta";

const DEFAULT_COUNT = 12;

export function matches(q: Question, f: Filters): boolean {
  if (f.topics.length && !f.topics.includes(q.topic)) return false;
  if (f.difficulty.length && !f.difficulty.includes(q.difficulty)) return false;
  if (f.types.length && !f.types.includes(q.type)) return false;
  if (f.sessions.length && !f.sessions.includes(q.sessionKey)) return false;
  // one draft = one paper: a pool spanning two papers cannot be exported
  // as a single PDF (the render guardrail throws on it) — the builder keeps
  // the pool scoped to the selected paperCode(s).
  if (f.papers.length && !f.papers.includes(q.paperCode)) return false;
  if (f.yearFrom != null && q.year < f.yearFrom) return false;
  if (f.yearTo != null && q.year > f.yearTo) return false;
  return true;
}

interface QuantaState {
  questions: Question[];
  loading: boolean;
  loaded: boolean;
  /** paperCodes present in the bank (from the DB) — the active paper filter
   *  defaults to the first, so drafts never mix papers even when chemistry /
   *  maths / more units land in the bank later. */
  papers: string[];
  filters: Filters;
  slots: Slot[];
  drafting: boolean;
  /** S3 builder state */
  strategy: Strategy;
  targetMode: TargetMode;
  targetValue: number; // count | marks | minutes per targetMode
  ramp: RampShape;
  spread: Spread;
  load: () => Promise<void>;
  setPaper: (code: string) => void;
  setStrategy: (s: Strategy) => void;
  setTargetMode: (m: TargetMode) => void;
  setTargetValue: (v: number) => void;
  setRamp: (r: RampShape) => void;
  setSpread: (s: Spread) => void;
  toggleTopic: (t: string) => void;
  toggleDifficulty: (d: Difficulty) => void;
  toggleType: (t: QType) => void;
  toggleSession: (s: string) => void;
  /** Group-level selectors behind the "Both" / "All" affordances. */
  setTypes: (ts: QType[]) => void;
  clearTypes: () => void;
  clearTopics: () => void;
  clearSessions: () => void;
  setYearRange: (from: number | null, to: number | null) => void;
  resetFilters: () => void;
  shuffle: () => void;
  redraftUnlocked: () => void;
  setSlotQuestion: (idx: number, qid: string | null) => void;
  toggleLock: (idx: number) => void;
  clearSlot: (idx: number) => void;
  moveSlot: (from: number, to: number) => void;
  /** Question bank picker: fill the first empty slot, else grow the draft. */
  addToDraft: (qid: string) => void;
  /** Remove every slot holding this question (used = click again in the bank). */
  removeQuestion: (qid: string) => void;
}

/** The spec the assembly engine consumes (kept in sync with the state). */
function specOf(s: QuantaState): BuildSpec {
  return {
    strategy: s.strategy,
    targetMode: s.targetMode,
    targetValue: s.targetValue,
    ramp: s.ramp,
    spread: s.spread,
  };
}

/** Live estimate for the current pool + spec (marks/time target display). */
function estimateOf(state: QuantaState): { count: number; marks: number; minutes: number } {
  const pool = state.questions.filter((q) => matches(q, state.filters));
  return estimateDraft(pool, specOf(state));
}

/** Place the assembled picks around locked slots; slot count follows the target. */
function placeAroundLocked(picks: string[], slots: Slot[], lockedQids: string[]): Slot[] {
  const targetLen = Math.max(lockedQids.length, picks.length + lockedQids.length);
  const newSlots: Slot[] = [];
  let pi = 0;
  for (let i = 0; i < targetLen; i++) {
    const cur = slots[i];
    if (cur?.locked && cur.qid) {
      newSlots.push({ qid: cur.qid, locked: true });
    } else {
      const qid = pi < picks.length ? picks[pi++] : null;
      newSlots.push({ qid, locked: false });
    }
  }
  return newSlots;
}

export const useQuanta = create<QuantaState>((set, get) => ({
  questions: [],
  loading: false,
  loaded: false,
  papers: [],
  filters: {
    topics: [],
    difficulty: [],
    types: [],
    sessions: [],
    papers: [],
    yearFrom: null,
    yearTo: null,
    count: DEFAULT_COUNT,
  },
  slots: [],
  drafting: false,

  strategy: "coverage",
  targetMode: "count",
  targetValue: DEFAULT_COUNT,
  ramp: "steady",
  spread: "balanced",

  load: async () => {
    if (get().loading || get().loaded) return;
    set({ loading: true });
    const res = await fetch("/api/questions");
    const data = await res.json();
    const papers = [...new Set((data.questions as Question[]).map((q) => q.paperCode))].sort();
    const filters = { ...get().filters, papers: papers.slice(0, 1) };
    set({ questions: data.questions, papers, filters, loading: false, loaded: true });
    // No paper is built by default — the draft starts empty and the user
    // builds one explicitly via "Shuffle & build" or by picking questions
    // from the question bank.
  },

  setPaper: (code: string) => {
    const f = get().filters;
    if (!code || f.papers[0] === code) return;
    // Switching source resets the session/topic/year scope but never builds:
    // papers appear in the draft only via "Shuffle & build" or picked questions.
    set({ filters: { ...f, papers: [code], sessions: [], topics: [], yearFrom: null, yearTo: null } });
  },

  setStrategy: (s) => {
    set({ strategy: s });
    // Composition inputs shape an existing draft; an empty draft stays empty
    // until the user presses "Shuffle & build".
    get().redraftUnlocked();
  },
  setTargetMode: (m) => {
    const { targetMode, targetValue, filters } = get();
    if (m === targetMode) return;
    // carry the current estimate across so the target stays in the same ballpark
    const est = estimateOf(get());
    let value = targetValue;
    if (m === "count") value = Math.max(3, Math.min(30, est.count || targetValue));
    if (m === "marks") value = Math.max(10, Math.min(200, est.marks || targetValue));
    if (m === "time") value = Math.max(10, Math.min(240, Math.round(est.minutes) || targetValue));
    set({ targetMode: m, targetValue: value, filters: { ...filters, count: m === "count" ? value : filters.count } });
    get().redraftUnlocked();
  },
  setTargetValue: (v) => {
    const { targetMode, filters } = get();
    set({
      targetValue: v,
      filters: targetMode === "count" ? { ...filters, count: v } : filters,
    });
    get().redraftUnlocked();
  },
  setRamp: (r) => {
    set({ ramp: r });
    get().redraftUnlocked();
  },
  setSpread: (s) => {
    set({ spread: s });
    get().redraftUnlocked();
  },

  toggleTopic: (t) => {
    const f = get().filters;
    const topics = f.topics.includes(t) ? f.topics.filter((x) => x !== t) : [...f.topics, t];
    // Filters only scope the pool — they never touch the draft. Questions
    // enter the draft via "Shuffle & build" or an explicit bank pick.
    set({ filters: { ...f, topics } });
  },
  toggleDifficulty: (d) => {
    const f = get().filters;
    const difficulty = f.difficulty.includes(d) ? f.difficulty.filter((x) => x !== d) : [...f.difficulty, d];
    set({ filters: { ...f, difficulty } });
  },
  toggleType: (t) => {
    const f = get().filters;
    const types = f.types.includes(t) ? f.types.filter((x) => x !== t) : [...f.types, t];
    set({ filters: { ...f, types } });
  },
  toggleSession: (s) => {
    const f = get().filters;
    const sessions = f.sessions.includes(s) ? f.sessions.filter((x) => x !== s) : [...f.sessions, s];
    set({ filters: { ...f, sessions } });
  },
  setTypes: (ts) => {
    set({ filters: { ...get().filters, types: ts } });
  },
  clearTypes: () => {
    set({ filters: { ...get().filters, types: [] } });
  },
  clearTopics: () => {
    set({ filters: { ...get().filters, topics: [] } });
  },
  clearSessions: () => {
    set({ filters: { ...get().filters, sessions: [] } });
  },
  setYearRange: (from, to) => {
    set({ filters: { ...get().filters, yearFrom: from, yearTo: to } });
  },
  resetFilters: () => {
    const f = get().filters;
    set({
      filters: {
        topics: [],
        difficulty: [],
        types: [],
        sessions: [],
        papers: f.papers,
        yearFrom: null,
        yearTo: null,
        count: f.count,
      },
    });
  },

  shuffle: () => {
    const { filters, questions, strategy, targetMode, targetValue, ramp, spread } = get();
    const pool = questions.filter((q) => matches(q, filters));
    const picks = assembleDraft(pool, { strategy, targetMode, targetValue, ramp, spread }, []);
    set({
      slots: picks.map((qid) => ({ qid, locked: false })),
      drafting: false,
    });
  },

  redraftUnlocked: () => {
    const { filters, questions, slots, strategy, targetMode, targetValue, ramp, spread } = get();
    // An empty draft stays empty — filters narrow the bank but never build a
    // paper on their own; the user builds explicitly via Shuffle & build.
    if (!slots.some((s) => s.qid)) return;
    const pool = questions.filter((q) => matches(q, filters));
    const lockedQids = slots.filter((s) => s.locked && s.qid).map((s) => s.qid as string);
    const picks = assembleDraft(pool, { strategy, targetMode, targetValue, ramp, spread }, lockedQids);
    set({ slots: placeAroundLocked(picks, slots, lockedQids) });
  },

  setSlotQuestion: (idx, qid) => {
    const slots = [...get().slots];
    slots[idx] = { ...slots[idx], qid };
    set({ slots });
  },
  toggleLock: (idx) => {
    const slots = [...get().slots];
    slots[idx] = { ...slots[idx], locked: !slots[idx].locked };
    set({ slots });
  },
  clearSlot: (idx) => {
    const slots = [...get().slots];
    slots[idx] = { qid: null, locked: false };
    set({ slots });
  },
  moveSlot: (from, to) => {
    const slots = [...get().slots];
    const [item] = slots.splice(from, 1);
    slots.splice(to, 0, item);
    set({ slots });
  },

  addToDraft: (qid) => {
    const slots = [...get().slots];
    const i = slots.findIndex((s) => !s.qid);
    if (i >= 0) {
      slots[i] = { qid, locked: false };
    } else {
      slots.push({ qid, locked: false });
    }
    set({ slots });
  },

  removeQuestion: (qid) => {
    set({ slots: get().slots.map((s) => (s.qid === qid ? { qid: null, locked: false } : s)) });
  },
}));

export function poolStats(questions: Question[], f: Filters) {
  const pool = questions.filter((q) => matches(q, f));
  const topics = new Map<string, number>();
  for (const q of pool) topics.set(q.topic, (topics.get(q.topic) ?? 0) + 1);
  return { pool, topics };
}

export { assembleDraft, estimateDraft, sectionOrder };
