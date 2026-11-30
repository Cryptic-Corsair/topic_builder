"use client";

import { useMemo } from "react";
import { useQuanta, ALL_TOPICS, matches } from "@/lib/store";
import type { Difficulty, QType } from "@/lib/types";
import { Slider } from "@/components/ui/slider";
import { RotateCcw } from "lucide-react";

const DIFFS: { key: Difficulty; label: string; dot: string }[] = [
  { key: "easy", label: "Easy", dot: "bg-q-green" },
  { key: "medium", label: "Medium", dot: "bg-q-amber" },
  { key: "hard", label: "Hard", dot: "bg-q-rose" },
];

const TYPES: { key: QType; label: string; hint: string }[] = [
  { key: "mcq", label: "MCQ", hint: "Section A style" },
  { key: "written", label: "Written", hint: "Section B style" },
];

function SectionLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-2">
      <div className="q-label">{children}</div>
      {right}
    </div>
  );
}

export function FilterRail() {
  const { questions, filters, toggleTopic, toggleDifficulty, toggleType, toggleSession, setCount, resetFilters } = useQuanta();

  const sessions = useMemo(() => {
    const m = new Map<string, { label: string; n: number }>();
    for (const q of questions) {
      const e = m.get(q.sessionKey) ?? { label: q.session, n: 0 };
      e.n++;
      m.set(q.sessionKey, e);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [questions]);

  const topicCounts = useMemo(() => {
    const active = { ...filters, topics: [] as string[] };
    const m = new Map<string, number>();
    for (const q of questions) if (matches(q, active)) m.set(q.topic, (m.get(q.topic) ?? 0) + 1);
    return m;
  }, [questions, filters]);

  const pool = useMemo(() => questions.filter((q) => matches(q, filters)).length, [questions, filters]);
  const typeCounts = useMemo(() => {
    const active = { ...filters, types: [] as QType[] };
    const m = new Map<string, number>();
    for (const q of questions) if (matches(q, active)) m.set(q.type, (m.get(q.type) ?? 0) + 1);
    return m;
  }, [questions, filters]);

  const topics = useMemo(() => {
    const ordered = ALL_TOPICS.filter((t) => (topicCounts.get(t) ?? 0) > 0);
    const extra = [...topicCounts.keys()].filter((t) => !ordered.includes(t));
    return [...ordered, ...extra].sort();
  }, [topicCounts]);

  const diffCounts = useMemo(() => {
    const active = { ...filters, difficulty: [] as Difficulty[] };
    const m = new Map<string, number>();
    for (const q of questions) if (matches(q, active)) m.set(q.difficulty, (m.get(q.difficulty) ?? 0) + 1);
    return m;
  }, [questions, filters]);

  const sessionActive = filters.sessions.length > 0;
  const diffActive = filters.difficulty.length > 0;
  const typeActive = filters.types.length > 0;
  const topicsActive = filters.topics.length > 0;
  const anyActive = sessionActive || diffActive || typeActive || topicsActive;

  return (
    <aside className="w-[290px] shrink-0 h-full overflow-y-auto q-scroll border-r border-q-line bg-q-panel">
      <div className="px-5 py-5 flex flex-col gap-6">
        {/* source */}
        <div>
          <SectionLabel>Source</SectionLabel>
          <div className="rounded-lg px-3.5 py-3 bg-q-panel2 border border-q-line">
            <div className="text-[13px] font-medium text-q-ink">
              Edexcel IAL · Physics
            </div>
            <div className="q-tag text-q-muted mt-1">Unit 1 — Mechanics & Materials · WPH11</div>
            <div className="q-tag text-q-faint mt-2">5 sessions · {questions.length} verified questions</div>
          </div>
        </div>

        {/* topics */}
        <div>
          <SectionLabel
            right={
              topicsActive ? (
                <span className="q-tag text-q-accent">{filters.topics.length} selected</span>
              ) : undefined
            }
          >
            Topics
          </SectionLabel>
          <div className="flex flex-col gap-0.5">
            {topics.map((t) => {
              const on = filters.topics.includes(t);
              const n = topicCounts.get(t) ?? 0;
              return (
                <button
                  key={t}
                  onClick={() => toggleTopic(t)}
                  className={`group flex items-center justify-between px-3 py-[7px] rounded-md text-left transition-all duration-150 border ${
                    on
                      ? "bg-q-accentsoft border-q-accent/25 text-q-ink"
                      : "border-transparent text-q-muted hover:text-q-ink hover:bg-q-panel2"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-[13px] h-[13px] rounded-[4px] border flex items-center justify-center transition-colors ${
                        on ? "bg-q-accent border-q-accent" : "border-q-line-strong group-hover:border-q-muted bg-white"
                      }`}
                    >
                      {on && (
                        <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                          <path d="M1.5 4.2L3.2 5.9L6.6 2.2" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                      )}
                    </span>
                    <span className="text-[12.5px] truncate">{t}</span>
                  </span>
                  <span className={`q-tag ${on ? "text-q-accent" : "text-q-faint"}`}>{n}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* difficulty */}
        <div>
          <SectionLabel right={diffActive ? <span className="q-tag text-q-accent">filtered</span> : undefined}>
            Difficulty
          </SectionLabel>
          <div className="grid grid-cols-3 gap-1.5">
            {DIFFS.map((d) => {
              const on = filters.difficulty.includes(d.key);
              return (
                <button
                  key={d.key}
                  onClick={() => toggleDifficulty(d.key)}
                  className={`flex flex-col items-center gap-1.5 py-2.5 rounded-lg border transition-all duration-150 ${
                    on ? "border-q-accent/30 bg-q-accentsoft" : "border-q-line bg-white hover:border-q-linestrong"
                  }`}
                >
                  <span className={`q-dot ${d.dot} ${on ? "" : "opacity-40"}`} />
                  <span className={`text-[11px] ${on ? "text-q-ink" : "text-q-muted"}`}>{d.label}</span>
                  <span className={`q-tag ${on ? "text-q-accent" : "text-q-faint"}`}>{diffCounts.get(d.key) ?? 0}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* question type */}
        <div>
          <SectionLabel right={typeActive ? <span className="q-tag text-q-accent">filtered</span> : undefined}>
            Question type
          </SectionLabel>
          <div className="grid grid-cols-2 gap-1.5">
            {TYPES.map((t) => {
              const on = filters.types.includes(t.key);
              return (
                <button
                  key={t.key}
                  onClick={() => toggleType(t.key)}
                  className={`py-2.5 rounded-lg border transition-all duration-150 text-left px-3 ${
                    on ? "border-q-accent/30 bg-q-accentsoft" : "border-q-line bg-white hover:border-q-linestrong"
                  }`}
                >
                  <div className={`text-[12.5px] font-medium ${on ? "text-q-ink" : "text-q-muted"}`}>{t.label}</div>
                  <div className="q-tag text-q-faint mt-0.5">{typeCounts.get(t.key) ?? 0} in bank</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* sessions */}
        <div>
          <SectionLabel right={sessionActive ? <span className="q-tag text-q-accent">{filters.sessions.length} of {sessions.length}</span> : undefined}>
            Sessions
          </SectionLabel>
          <div className="flex flex-col gap-0.5">
            {sessions.map(([key, s]) => {
              const on = filters.sessions.includes(key);
              return (
                <button
                  key={key}
                  onClick={() => toggleSession(key)}
                  className={`group flex items-center justify-between px-3 py-[7px] rounded-md text-left transition-all duration-150 border ${
                    on ? "bg-q-accentsoft border-q-accent/25" : "border-transparent hover:bg-q-panel2"
                  }`}
                >
                  <span className={`text-[12.5px] ${on ? "text-q-ink" : "text-q-muted group-hover:text-q-ink"}`}>{s.label}</span>
                  <span className={`q-tag ${on ? "text-q-accent" : "text-q-faint"}`}>{s.n}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* length */}
        <div>
          <SectionLabel right={<span className="q-tag text-q-ink">{filters.count} questions</span>}>
            Paper length
          </SectionLabel>
          <div className="px-1 pt-1">
            <Slider
              value={[filters.count]}
              min={3}
              max={30}
              step={1}
              onValueChange={(v) => setCount(v[0])}
              className="[&_[data-slot=slider-track]]:bg-q-line [&_[data-slot=slider-range]]:bg-q-accent [&_[data-slot=slider-thumb]]:border-q-accent [&_[data-slot=slider-thumb]]:bg-white"
            />
            <div className="flex justify-between mt-2">
              {[6, 10, 15, 20, 30].map((n) => (
                <button
                  key={n}
                  onClick={() => setCount(n)}
                  className={`q-tag px-1.5 py-0.5 rounded transition-colors ${
                    filters.count === n ? "text-q-accent bg-q-accentsoft" : "text-q-faint hover:text-q-muted"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          onClick={resetFilters}
          className={`flex items-center justify-center gap-2 py-2.5 rounded-lg border text-[12px] transition-all ${
            anyActive
              ? "border-q-line text-q-muted hover:text-q-ink hover:border-q-linestrong bg-white"
              : "border-q-line/60 text-q-faint/70 cursor-default"
          }`}
        >
          <RotateCcw size={13} />
          Reset filters
        </button>
      </div>
    </aside>
  );
}
