"use client";

import { create } from "zustand";
import type { Filters, Question, Slot, Difficulty, QType } from "@/lib/types";

export const ALL_TOPICS = [
  "Kinematics",
  "Forces & Newton's laws",
  "Moments & equilibrium",
  "Momentum",
  "Work, energy & power",
  "Materials — solids",
  "Materials — fluids",
];

const DEFAULT_COUNT = 12;

interface QuantaState {
  questions: Question[];
  loading: boolean;
  loaded: boolean;
  filters: Filters;
  slots: Slot[];
  drafting: boolean;
  load: () => Promise<void>;
  setCount: (n: number) => void;
  toggleTopic: (t: string) => void;
  toggleDifficulty: (d: Difficulty) => void;
  toggleType: (t: QType) => void;
  toggleSession: (s: string) => void;
  resetFilters: () => void;
  shuffle: () => void;
  redraftUnlocked: () => void;
  setSlotQuestion: (idx: number, qid: string | null) => void;
  toggleLock: (idx: number) => void;
  clearSlot: (idx: number) => void;
  moveSlot: (from: number, to: number) => void;
}

function matches(q: Question, f: Filters): boolean {
  if (f.topics.length && !f.topics.includes(q.topic)) return false;
  if (f.difficulty.length && !f.difficulty.includes(q.difficulty)) return false;
  if (f.types.length && !f.types.includes(q.type)) return false;
  if (f.sessions.length && !f.sessions.includes(q.sessionKey)) return false;
  return true;
}

/** Topic-balanced assembly: round-robin across topics by scarcity, shuffled within. */
function assemble(pool: Question[], count: number, reserved: (string | null)[]): string[] {
  const used = new Set(reserved.filter((x): x is string => x !== null));
  const avail = pool.filter((q) => !used.has(q.questionId));
  // shuffle
  const bag = [...avail];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  // group by topic, then round-robin (scarcest topics first for even spread)
  const byTopic = new Map<string, Question[]>();
  for (const q of bag) {
    const arr = byTopic.get(q.topic) ?? [];
    arr.push(q);
    byTopic.set(q.topic, arr);
  }
  const groups = [...byTopic.entries()]
    .sort((a, b) => a[1].length - b[1].length)
    .map(([k, v]) => ({ topic: k, items: v, idx: 0 }));

  const picks: string[] = [];
  let remaining = count;
  let guard = 0;
  while (remaining > 0 && guard < 500) {
    guard++;
    let progressed = false;
    for (const g of groups) {
      if (remaining === 0) break;
      while (g.idx < g.items.length) {
        const q = g.items[g.idx++];
        if (!used.has(q.questionId)) {
          picks.push(q.questionId);
          used.add(q.questionId);
          remaining--;
          progressed = true;
          break;
        }
      }
    }
    if (!progressed) break;
  }
  return picks;
}

export const useQuanta = create<QuantaState>((set, get) => ({
  questions: [],
  loading: false,
  loaded: false,
  filters: { topics: [], difficulty: [], types: [], sessions: [], count: DEFAULT_COUNT },
  slots: [],
  drafting: false,

  load: async () => {
    if (get().loading || get().loaded) return;
    set({ loading: true });
    const res = await fetch("/api/questions");
    const data = await res.json();
    set({ questions: data.questions, loading: false, loaded: true });
    get().shuffle();
  },

  setCount: (n) => {
    const { slots, redraftUnlocked } = get();
    if (n > slots.length) {
      const added = Array.from({ length: n - slots.length }, () => ({ qid: null, locked: false }));
      set({ slots: [...slots, ...added], filters: { ...get().filters, count: n } });
      redraftUnlocked();
    } else {
      set({ slots: slots.slice(0, n), filters: { ...get().filters, count: n } });
    }
  },

  toggleTopic: (t) => {
    const f = get().filters;
    const topics = f.topics.includes(t) ? f.topics.filter((x) => x !== t) : [...f.topics, t];
    set({ filters: { ...f, topics } });
    get().redraftUnlocked();
  },
  toggleDifficulty: (d) => {
    const f = get().filters;
    const difficulty = f.difficulty.includes(d) ? f.difficulty.filter((x) => x !== d) : [...f.difficulty, d];
    set({ filters: { ...f, difficulty } });
    get().redraftUnlocked();
  },
  toggleType: (t) => {
    const f = get().filters;
    const types = f.types.includes(t) ? f.types.filter((x) => x !== t) : [...f.types, t];
    set({ filters: { ...f, types } });
    get().redraftUnlocked();
  },
  toggleSession: (s) => {
    const f = get().filters;
    const sessions = f.sessions.includes(s) ? f.sessions.filter((x) => x !== s) : [...f.sessions, s];
    set({ filters: { ...f, sessions } });
    get().redraftUnlocked();
  },
  resetFilters: () => {
    set({ filters: { topics: [], difficulty: [], types: [], sessions: [], count: get().filters.count } });
    get().redraftUnlocked();
  },

  shuffle: () => {
    const { filters, questions } = get();
    const pool = questions.filter((q) => matches(q, filters));
    const n = Math.min(filters.count, pool.length);
    const picks = assemble(pool, n, []);
    set({
      slots: Array.from({ length: n }, (_, i) => ({ qid: picks[i] ?? null, locked: false })),
      drafting: false,
    });
  },

  redraftUnlocked: () => {
    const { filters, questions, slots } = get();
    const pool = questions.filter((q) => matches(q, filters));
    const target = Math.min(filters.count, pool.length);
    const lockedQids = slots.filter((s) => s.locked && s.qid).map((s) => s.qid as string);
    const lockedCount = lockedQids.length;
    const picks = assemble(pool, Math.max(0, target - lockedCount), lockedQids);
    let pi = 0;
    const base = slots.length >= target ? slots.slice(0, target) : [...slots];
    const newSlots: Slot[] = base.map((s) =>
      s.locked && s.qid ? s : { qid: picks[pi++] ?? null, locked: false },
    );
    while (newSlots.length < target) {
      newSlots.push({ qid: picks[pi++] ?? null, locked: false });
    }
    set({ slots: newSlots });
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
}));

export function poolStats(questions: Question[], f: Filters) {
  const pool = questions.filter((q) => matches(q, f));
  const topics = new Map<string, number>();
  for (const q of pool) topics.set(q.topic, (topics.get(q.topic) ?? 0) + 1);
  return { pool, topics };
}

export { matches };
