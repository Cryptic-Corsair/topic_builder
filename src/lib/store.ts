"use client";

import { create } from "zustand";
import type { Filters, Question, Slot, Difficulty, QType } from "@/lib/types";
import { subtopicsOfTopic } from "@/lib/paper-meta";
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
  if (f.subtopics.length && !f.subtopics.includes(q.subtopic ?? "")) return false;
  if (f.difficulty.length && !f.difficulty.includes(q.difficulty)) return false;
  if (f.types.length && !f.types.includes(q.type)) return false;
  // question kinds are multi-label — the question carries ALL of its kinds,
  // so a selected kind matches if the question carries it at least once
  if (f.kinds.length) {
    const kinds = q.kinds ?? [];
    if (!f.kinds.some((k) => kinds.includes(k))) return false;
  }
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
  /** true while another paper's questions are being fetched (paper switch) —
   *  the UI dims the pool instead of showing a half-loaded bank. */
  switching: boolean;
  /** paperCodes present in the bank (from /api/papers — the DB is the source
   *  of truth for what is seeded). The active paper filter follows the first
   *  (or the teacher's last choice), so drafts never mix papers even when
   *  chemistry / maths / more units land in the bank later.
   *
   *  Scale contract: the store holds ONE paper's questions at a time (~400,
   *  bounded by the real exam calendar) — the bank can grow to thousands of
   *  questions with no client cost. Paper switches fetch scoped payloads and
   *  an LRU keeps the last few papers warm. */
  papers: string[];
  /** seeded question count per paperCode (from /api/papers) — drives the
   *  unit pills' counts so every paper advertises its pool size at a
   *  glance, including papers not currently loaded. */
  paperCounts: Record<string, number>;
  filters: Filters;
  slots: Slot[];
  drafting: boolean;
  /** S3 builder state */
  strategy: Strategy;
  targetMode: TargetMode;
  targetValue: number; // count | marks, per targetMode
  ramp: RampShape;
  spread: Spread;
  load: () => Promise<void>;
  setPaper: (code: string) => Promise<void>;
  setStrategy: (s: Strategy) => void;
  setTargetMode: (m: TargetMode) => void;
  setTargetValue: (v: number) => void;
  setRamp: (r: RampShape) => void;
  setSpread: (s: Spread) => void;
  toggleTopic: (t: string) => void;
  toggleSubtopic: (s: string) => void;
  toggleKind: (k: string) => void;
  toggleDifficulty: (d: Difficulty) => void;
  toggleType: (t: QType) => void;
  toggleSession: (s: string) => void;
  /** Group-level selectors behind the "Both" / "All" affordances. */
  setTypes: (ts: QType[]) => void;
  clearTypes: () => void;
  clearTopics: () => void;
  clearKinds: () => void;
  clearSessions: () => void;
  setYearRange: (from: number | null, to: number | null) => void;
  resetFilters: () => void;
  shuffle: () => void;
  redraftUnlocked: () => void;
  setSlotQuestion: (idx: number, qid: string | null) => void;
  toggleLock: (idx: number) => void;
  clearSlot: (idx: number) => void;
  moveSlot: (from: number, to: number) => void;
  /** Draft tools (rail): clear the whole draft, shuffle the existing order,
   *  pin/unpin every filled slot. All single undo steps via commitSlots. */
  clearDraft: () => void;
  shuffleOrder: () => void;
  setAllLocked: (locked: boolean) => void;
  /** Question bank picker: fill the first empty slot, else grow the draft. */
  addToDraft: (qid: string) => void;
  /** Remove every slot holding this question (used = click again in the bank). */
  removeQuestion: (qid: string) => void;
  /** Phase 2 "Memory" — draft history. Every draft mutation moves the previous
   *  slots onto `past` (one entry per user action — a drag ends once, so it
   *  counts once) and clears `future`; undo/redo walk the tape in both modes.
   *  Filters and composition knobs stay OUTSIDE history (v1 scope): undoing a
   *  rebuild restores the draft, not the strategy/target choices. */
  past: Slot[][];
  future: Slot[][];
  undo: () => void;
  redo: () => void;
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

/** Draft history keeps a bounded tape — a long working session must never
 *  grow memory without limit. */
const HISTORY_LIMIT = 100;

/** Identity comparison for the tape: edits that change nothing (re-shuffling
 *  an empty draft, clearing an already-empty slot) must not create dead undo
 *  steps — the user would have to press undo twice for one visible change. */
function sameSlots(a: Slot[], b: Slot[]): boolean {
  return a === b || (a.length === b.length && a.every((s, i) => s.qid === b[i].qid && s.locked === b[i].locked));
}

export const useQuanta = create<QuantaState>((set, get) => {
  /** The single choke point for every draft mutation. Real edits push exactly
   *  one undo step (previous slots → past, redo tail discarded); no-op edits
   *  are dropped. Actions below never `set({ slots })` directly. */
  const commitSlots = (next: Slot[]) => {
    const cur = get().slots;
    if (sameSlots(cur, next)) return;
    const past = [...get().past, cur];
    if (past.length > HISTORY_LIMIT) past.shift();
    set({ past, future: [], slots: next });
  };

  /* Paper-scoped bank: one paper's questions live in the store; recently
   * used papers stay warm here (LRU, cap 4 ≈ 5MB — instant switch-back).
   * Content is immutable per deployment, so a warm cache can never go stale
   * within a page session. */
  const paperCache = new Map<string, Question[]>();
  const PAPER_CACHE_MAX = 4;
  const cachePaper = (code: string, qs: Question[]) => {
    if (paperCache.has(code)) paperCache.delete(code);
    paperCache.set(code, qs);
    if (paperCache.size > PAPER_CACHE_MAX) paperCache.delete(paperCache.keys().next().value as string);
  };
  const PAPER_PREF_KEY = "tb-paper";
  const readPaperPref = (): string | null => {
    try {
      return localStorage.getItem(PAPER_PREF_KEY);
    } catch {
      return null;
    }
  };
  const writePaperPref = (code: string) => {
    try {
      localStorage.setItem(PAPER_PREF_KEY, code);
    } catch {
      /* private mode — persistence is best-effort */
    }
  };

  /** Drafted question ids in slot order — a paper switch carries them along
   * (`&ids=` on the fetch, mergeDraftExtras on the warm swap) so a draft
   * built on another paper keeps resolving, exactly as it did when the
   * whole bank lived client-side. */
  const draftedIds = (): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const s of get().slots) {
      if (s.qid && !seen.has(s.qid)) {
        seen.add(s.qid);
        out.push(s.qid);
      }
    }
    return out;
  };

  /** Questions from OTHER papers still held by the draft are appended to the
   * incoming paper set (they resolve in the draft pane but stay outside the
   * pool — `matches` scopes by the active paperCode). Must run BEFORE the
   * store's questions are replaced: the lookups come from the outgoing set. */
  const mergeDraftExtras = (base: Question[]): Question[] => {
    const drafted = draftedIds();
    if (!drafted.length) return base;
    const byId = new Map(base.map((q) => [q.questionId, q]));
    const extras: Question[] = [];
    for (const id of drafted) {
      if (!byId.has(id)) {
        const q = get().questions.find((x) => x.questionId === id);
        if (q) extras.push(q);
      }
    }
    return extras.length ? [...base, ...extras] : base;
  };

  return {
  questions: [],
  loading: false,
  loaded: false,
  switching: false,
  papers: [],
  paperCounts: {},
  filters: {
    topics: [],
    subtopics: [],
    difficulty: [],
    types: [],
    kinds: [],
    sessions: [],
    papers: [],
    yearFrom: null,
    yearTo: null,
    count: DEFAULT_COUNT,
  },
  slots: [],
  drafting: false,
  past: [],
  future: [],

  strategy: "coverage",
  targetMode: "count",
  targetValue: DEFAULT_COUNT,
  ramp: "steady",
  spread: "balanced",

  load: async () => {
    if (get().loading || get().loaded) return;
    set({ loading: true });
    try {
      // scale path: tiny paper summary + one paper's scoped questions
      const papersRes = await fetch("/api/papers");
      const papersBody = await papersRes.json();
      const papers: string[] = (papersBody.papers ?? []).map((p: { code: string }) => p.code);
      const paperCounts: Record<string, number> = {};
      for (const p of papersBody.papers ?? []) {
        if (p?.code && typeof p.count === "number") paperCounts[p.code] = p.count;
      }
      if (papers.length) {
        const pref = readPaperPref();
        const active = pref && papers.includes(pref) ? pref : papers[0];
        const res = await fetch(`/api/questions?paper=${encodeURIComponent(active)}`);
        if (!res.ok) throw new Error(`scoped fetch failed: ${res.status}`);
        const data = await res.json();
        cachePaper(active, data.questions);
        writePaperPref(active);
        set({ questions: data.questions, papers, paperCounts, filters: { ...get().filters, papers: [active] }, loading: false, loaded: true });
        return;
      }
      // no seeded papers yet — fall through to the legacy dump (empty bank)
    } catch {
      // /api/papers or the scoped fetch failed — fall back to the legacy
      // full-dump shape so the app still boots with a usable bank
    }
    const res = await fetch("/api/questions");
    const data = await res.json();
    const papers = [...new Set((data.questions as Question[]).map((q) => q.paperCode))].sort();
    const paperCounts: Record<string, number> = {};
    for (const q of data.questions as Question[]) {
      paperCounts[q.paperCode] = (paperCounts[q.paperCode] ?? 0) + 1;
    }
    set({ questions: data.questions, papers, paperCounts, filters: { ...get().filters, papers: papers.slice(0, 1) }, loading: false, loaded: true });
    // No paper is built by default — the draft starts empty and the user
    // builds one explicitly via "Shuffle & build" or by picking questions
    // from the question bank.
  },

  setPaper: async (code) => {
    const f = get().filters;
    if (!code || f.papers[0] === code) return;
    const previous = f.papers[0] ?? null;
    // Switching source resets the session/topic/year scope but never builds:
    // papers appear in the draft only via "Shuffle & build" or picked questions.
    set({ filters: { ...f, papers: [code], sessions: [], topics: [], subtopics: [], kinds: [], yearFrom: null, yearTo: null }, switching: true });
    const warm = paperCache.get(code);
    if (warm) {
      cachePaper(code, warm); // LRU refresh (pristine paper set)
      set({ questions: mergeDraftExtras(warm), switching: false });
      writePaperPref(code);
      return;
    }
    try {
      const ids = draftedIds();
      const url = ids.length
        ? `/api/questions?paper=${encodeURIComponent(code)}&ids=${encodeURIComponent(ids.join(","))}`
        : `/api/questions?paper=${encodeURIComponent(code)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status}`);
      const data = await res.json();
      cachePaper(code, data.questions);
      set({ questions: mergeDraftExtras(data.questions), switching: false });
      writePaperPref(code);
    } catch {
      // failed switch: restore the previous paper scope so filters stay
      // consistent with the questions actually in the store
      set({
        filters: { ...get().filters, papers: previous ? [previous] : [] },
        switching: false,
      });
    }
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
    if (m === "marks") value = Math.max(10, Math.min(120, est.marks || targetValue));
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
    if (f.topics.includes(t)) {
      // unchecking a topic also clears its sub-topics — a sub-topic chip that
      // lives under a collapsed row must never stay active invisibly
      const subsForTopic = subtopicsOfTopic(t);
      set({
        filters: {
          ...f,
          topics: f.topics.filter((x) => x !== t),
          subtopics: f.subtopics.filter((s) => !subsForTopic.has(s)),
        },
      });
    } else {
      set({ filters: { ...f, topics: [...f.topics, t] } });
    }
  },
  toggleSubtopic: (s) => {
    const f = get().filters;
    const subtopics = f.subtopics.includes(s) ? f.subtopics.filter((x) => x !== s) : [...f.subtopics, s];
    set({ filters: { ...f, subtopics } });
  },
  toggleKind: (k) => {
    const f = get().filters;
    const kinds = f.kinds.includes(k) ? f.kinds.filter((x) => x !== k) : [...f.kinds, k];
    set({ filters: { ...f, kinds } });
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
    set({ filters: { ...get().filters, topics: [], subtopics: [] } });
  },
  clearKinds: () => {
    set({ filters: { ...get().filters, kinds: [] } });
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
        subtopics: [],
        difficulty: [],
        types: [],
        kinds: [],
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
    commitSlots(picks.map((qid) => ({ qid, locked: false })));
    set({ drafting: false });
  },

  redraftUnlocked: () => {
    const { filters, questions, slots, strategy, targetMode, targetValue, ramp, spread } = get();
    // An empty draft stays empty — filters narrow the bank but never build a
    // paper on their own; the user builds explicitly via Shuffle & build.
    if (!slots.some((s) => s.qid)) return;
    const pool = questions.filter((q) => matches(q, filters));
    const lockedQids = slots.filter((s) => s.locked && s.qid).map((s) => s.qid as string);
    const picks = assembleDraft(pool, { strategy, targetMode, targetValue, ramp, spread }, lockedQids);
    commitSlots(placeAroundLocked(picks, slots, lockedQids));
  },

  setSlotQuestion: (idx, qid) => {
    const slots = [...get().slots];
    slots[idx] = { ...slots[idx], qid };
    commitSlots(slots);
  },
  toggleLock: (idx) => {
    const slots = [...get().slots];
    slots[idx] = { ...slots[idx], locked: !slots[idx].locked };
    commitSlots(slots);
  },
  clearSlot: (idx) => {
    const slots = [...get().slots];
    slots[idx] = { qid: null, locked: false };
    commitSlots(slots);
  },
  moveSlot: (from, to) => {
    if (from === to) return;
    const slots = [...get().slots];
    const [item] = slots.splice(from, 1);
    slots.splice(to, 0, item);
    // dnd-kit fires onDragEnd once per gesture, so one drag lands here once —
    // the whole reorder is a single undo step, never a trail of micro-moves.
    commitSlots(slots);
  },

  clearDraft: () => {
    commitSlots([]);
  },

  shuffleOrder: () => {
    const slots = [...get().slots];
    if (slots.length < 2) return;
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    commitSlots(slots);
  },

  setAllLocked: (locked) => {
    commitSlots(get().slots.map((s) => (s.qid ? { ...s, locked } : s)));
  },

  addToDraft: (qid) => {
    /* a question can't sit in two slots — a rapid double-click on the same
     * bank card (or a stray repeat) must never create duplicates */
    if (get().slots.some((s) => s.qid === qid)) return;
    const slots = [...get().slots];
    const i = slots.findIndex((s) => !s.qid);
    if (i >= 0) {
      slots[i] = { qid, locked: false };
    } else {
      slots.push({ qid, locked: false });
    }
    commitSlots(slots);
  },

  removeQuestion: (qid) => {
    commitSlots(get().slots.map((s) => (s.qid === qid ? { qid: null, locked: false } : s)));
  },

  undo: () => {
    const { past, future, slots } = get();
    if (!past.length) return;
    set({ slots: past[past.length - 1], past: past.slice(0, -1), future: [...future, slots] });
  },

  redo: () => {
    const { past, future, slots } = get();
    if (!future.length) return;
    set({ slots: future[future.length - 1], future: future.slice(0, -1), past: [...past, slots] });
  },
  };
});

export function poolStats(questions: Question[], f: Filters) {
  const pool = questions.filter((q) => matches(q, f));
  const topics = new Map<string, number>();
  for (const q of pool) topics.set(q.topic, (topics.get(q.topic) ?? 0) + 1);
  return { pool, topics };
}

export { assembleDraft, estimateDraft, sectionOrder };
