"use client";

import { useMemo } from "react";
import { useQuanta, matches } from "@/lib/store";
import { allPapers, paperMetaOf, TOPIC_ORDER, type PaperMeta } from "@/lib/paper-meta";
import type { Difficulty, QType } from "@/lib/types";
import {
  STRATEGIES,
  SPREADS,
  RAMP_SHAPES,
  estimateDraft,
  type Strategy,
  type TargetMode,
  type RampShape,
  type Spread,
} from "@/lib/assemble";
import { Slider } from "@/components/ui/slider";
import { RotateCcw, Shuffle, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { shortSession } from "@/components/quanta/bank";
import { useBranding } from "@/lib/branding-store";

const DIFFS: { key: Difficulty; label: string; dot: string }[] = [
  { key: "easy", label: "Easy", dot: "bg-q-green" },
  { key: "medium", label: "Medium", dot: "bg-q-amber" },
  { key: "hard", label: "Hard", dot: "bg-q-rose" },
];

const TYPES: { key: QType; label: string }[] = [
  { key: "mcq", label: "MCQ" },
  { key: "written", label: "Written" },
];

const TARGET_MODES: { key: TargetMode; label: string }[] = [
  { key: "count", label: "Questions" },
  { key: "marks", label: "Marks" },
  { key: "time", label: "Time" },
];

function targetRange(mode: TargetMode): { min: number; max: number; step: number; quick: number[]; unit: string } {
  switch (mode) {
    case "count":
      return { min: 3, max: 30, step: 1, quick: [6, 10, 15, 20, 30], unit: "questions" };
    case "marks":
      return { min: 10, max: 200, step: 5, quick: [20, 40, 60, 80], unit: "marks" };
    case "time":
      return { min: 10, max: 240, step: 5, quick: [25, 45, 90, 120], unit: "min" };
  }
}

function SectionLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-2">
      <div className="q-label">{children}</div>
      {right}
    </div>
  );
}

export function FilterRail({ onCollapse }: { onCollapse?: () => void }) {
  const {
    questions,
    papers,
    filters,
    setPaper,
    toggleTopic,
    toggleDifficulty,
    toggleType,
    toggleSession,
    resetFilters,
    strategy,
    setStrategy,
    targetMode,
    setTargetMode,
    targetValue,
    setTargetValue,
    ramp,
    setRamp,
    spread,
    setSpread,
    shuffle,
  } = useQuanta();

  /** Customize your paper — institution name + watermark, both flow straight
   *  into the exported / previewed PDF. Blank by default: the paper then
   *  carries no name at all. */
  const orgName = useBranding((s) => s.orgName);
  const watermark = useBranding((s) => s.watermark);
  const setOrgName = useBranding((s) => s.setOrgName);
  const setWatermark = useBranding((s) => s.setWatermark);

  /** Active paper (the pool is scoped to one paperCode by the store). All
   *  rail metadata — source card, sessions, topic order — derives from it via
   *  the registry, so more units / subjects appear here the moment they are
   *  seeded, with zero UI changes. */
  const activePaper: PaperMeta = useMemo(
    () => paperMetaOf(filters.papers[0] ?? papers[0] ?? Object.keys(allPapers())[0]),
    [filters.papers, papers],
  );
  const paperQuestions = useMemo(
    () => questions.filter((q) => q.paperCode === activePaper.paperCode),
    [questions, activePaper],
  );

  const pool = useMemo(() => questions.filter((q) => matches(q, filters)), [questions, filters]);
  const est = useMemo(
    () => estimateDraft(pool, { strategy, targetMode, targetValue, ramp, spread }),
    [pool, strategy, targetMode, targetValue, ramp, spread],
  );
  const range = targetRange(targetMode);

  const sessions = useMemo(() => {
    const m = new Map<string, { label: string; n: number }>();
    for (const q of paperQuestions) {
      const e = m.get(q.sessionKey) ?? { label: q.session, n: 0 };
      e.n++;
      m.set(q.sessionKey, e);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [paperQuestions]);

  const topicCounts = useMemo(() => {
    const active = { ...filters, topics: [] as string[] };
    const m = new Map<string, number>();
    for (const q of paperQuestions) if (matches(q, active)) m.set(q.topic, (m.get(q.topic) ?? 0) + 1);
    return m;
  }, [paperQuestions, filters]);

  const typeCounts = useMemo(() => {
    const active = { ...filters, types: [] as QType[] };
    const m = new Map<string, number>();
    for (const q of paperQuestions) if (matches(q, active)) m.set(q.type, (m.get(q.type) ?? 0) + 1);
    return m;
  }, [paperQuestions, filters]);

  const topics = useMemo(() => {
    const order = TOPIC_ORDER[activePaper.subject] ?? [];
    const known = order.filter((t) => (topicCounts.get(t) ?? 0) > 0);
    const extra = [...topicCounts.keys()].filter((t) => !known.includes(t));
    return [...known, ...extra.sort()];
  }, [topicCounts, activePaper]);

  const diffCounts = useMemo(() => {
    const active = { ...filters, difficulty: [] as Difficulty[] };
    const m = new Map<string, number>();
    for (const q of paperQuestions) if (matches(q, active)) m.set(q.difficulty, (m.get(q.difficulty) ?? 0) + 1);
    return m;
  }, [paperQuestions, filters]);

  const sessionActive = filters.sessions.length > 0;
  const diffActive = filters.difficulty.length > 0;
  const typeActive = filters.types.length > 0;
  const topicsActive = filters.topics.length > 0;
  const anyActive = sessionActive || diffActive || typeActive || topicsActive;

  return (
    <aside className="w-[300px] shrink-0 h-full min-h-0 overflow-y-auto q-scroll border-r border-q-line bg-q-panel">
      <div className="px-4 py-5 pb-4 flex flex-col gap-6">
        {/* sidebar heading */}
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[15px] font-semibold tracking-[-0.025em] text-q-ink">Paper setup</div>
            <div className="q-tag text-q-faint mt-1">Configure your question set</div>
          </div>
          <div className="flex items-center gap-1.5">
            {anyActive && (
              <span className="q-tag rounded-full bg-q-accentsoft text-q-accent px-2.5 py-1">
                {filters.sessions.length + filters.topics.length + filters.difficulty.length + filters.types.length} active
              </span>
            )}
            {onCollapse && (
              <button
                onClick={onCollapse}
                title="Minimize sidebar"
                className="p-2 rounded-lg text-q-faint hover:text-q-ink hover:bg-q-panel2 transition-colors"
              >
                <PanelLeftClose size={15} />
              </button>
            )}
          </div>
        </div>

        {/* source */}
        <section className="flex flex-col gap-2.5">
          <SectionLabel>Source</SectionLabel>
          {papers.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {papers.map((code) => {
                const on = code === activePaper.paperCode;
                const meta = paperMetaOf(code);
                return (
                  <button
                    key={code}
                    onClick={() => setPaper(code)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                      on ? "bg-q-accent text-white border-q-accent" : "border-q-line text-q-muted hover:text-q-ink hover:border-q-linestrong bg-q-panel"
                    }`}
                    title={`${meta.qual} · ${meta.subjectDisplay} · ${meta.unitLabel}`}
                  >
                    {meta.fileLabel}
                  </button>
                );
              })}
            </div>
          )}
          <div className="rounded-xl border border-q-line bg-q-panel2/80 px-3.5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="w-1 h-8 rounded-full bg-q-accent" />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold tracking-[-0.015em] text-q-ink">
                  Edexcel {activePaper.qual} · {activePaper.subjectDisplay}
                </div>
                <div className="text-[11.5px] text-q-muted mt-1">
                  {activePaper.unitLabel}
                </div>
                <div className="q-tag text-q-faint mt-1">{activePaper.fileLabel}</div>
              </div>
            </div>
          </div>
        </section>

        {/* composition — moved above filters to establish the paper's shape first */}
        <section className="rounded-xl border border-q-line bg-q-panel2/55 p-3.5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] font-semibold text-q-ink tracking-[-0.015em]">Paper composition</div>
              <div className="q-tag text-q-faint mt-1">Choose how the paper is assembled</div>
            </div>
            <span className="q-tag text-q-muted">{STRATEGIES.find((s) => s.key === strategy)?.label.split(" ")[0]}</span>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="q-label mb-0.5">Build strategy</div>
            {STRATEGIES.map((s: { key: Strategy; label: string }) => {
              const on = strategy === s.key;
              return (
                <button
                  key={s.key}
                  onClick={() => setStrategy(s.key)}
                  aria-pressed={on}
                  className={`w-full flex items-center justify-between text-left px-3 py-2.5 rounded-lg border transition-all duration-200 ${
                    on ? "border-q-accent/35 bg-q-panel text-q-ink q-shadow-sm" : "border-transparent bg-transparent text-q-muted hover:bg-q-panel hover:border-q-line"
                  }`}
                >
                  <span className="text-[12.5px] font-medium">{s.label}</span>
                  <span className={`w-4 h-4 rounded-full border flex items-center justify-center ${on ? "border-q-accent" : "border-q-line-strong"}`}>
                    {on && <span className="w-2 h-2 rounded-full bg-q-accent" />}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="h-px bg-q-line" />

          <div>
            <div className="flex items-center justify-between mb-2.5">
              <div className="q-label">Paper target</div>
              <div className="text-[13px] font-semibold tabular-nums text-q-ink">{targetValue} <span className="text-[11px] font-normal text-q-muted">{range.unit}</span></div>
            </div>
            <div className="flex items-center rounded-lg border border-q-line bg-q-panel p-0.5 mb-3">
              {TARGET_MODES.map((m) => (
                <button
                  key={m.key}
                  onClick={() => setTargetMode(m.key)}
                  aria-pressed={targetMode === m.key}
                  className={`flex-1 py-1.5 rounded-md text-[11.5px] font-medium transition-all duration-200 ${
                    targetMode === m.key ? "bg-q-accent text-white shadow-sm" : "text-q-muted hover:text-q-ink"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="px-1 pt-1">
              <Slider
                value={[targetValue]}
                min={range.min}
                max={range.max}
                step={range.step}
                onValueChange={(v) => setTargetValue(v[0])}
                className="[&_[data-slot=slider-track]]:bg-q-line [&_[data-slot=slider-range]]:bg-q-accent [&_[data-slot=slider-thumb]]:border-q-accent [&_[data-slot=slider-thumb]]:bg-white"
              />
              <div className="flex justify-between mt-2">
                {range.quick.map((n) => (
                  <button
                    key={n}
                    onClick={() => setTargetValue(n)}
                    className={`q-tag px-1.5 py-0.5 rounded transition-colors ${
                      targetValue === n ? "text-q-accent bg-q-accentsoft" : "text-q-faint hover:text-q-muted"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <div className="mt-3 rounded-lg bg-q-panel px-2.5 py-2 flex items-center justify-between gap-2">
                <span className="q-tag text-q-faint">Estimated paper</span>
                <span className="q-tag text-q-muted tabular-nums">{est.count} questions · {est.marks} marks · {est.minutes} min</span>
              </div>
            </div>
          </div>

          <div>
            {strategy === "progressive" ? (
              <>
                <div className="q-label mb-2.5">Difficulty progression</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {RAMP_SHAPES.map((r: { key: RampShape; label: string }) => {
                    const on = ramp === r.key;
                    return (
                      <button
                        key={r.key}
                        onClick={() => setRamp(r.key)}
                        aria-pressed={on}
                        className={`py-2 rounded-lg border text-[11px] font-medium transition-colors ${
                          on ? "border-q-accent/35 bg-q-accentsoft text-q-ink" : "border-q-line bg-q-panel text-q-muted hover:border-q-linestrong"
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="q-label mb-2.5">Question distribution</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {SPREADS.map((s: { key: Spread; label: string }) => {
                    const on = spread === s.key;
                    return (
                      <button
                        key={s.key}
                        onClick={() => setSpread(s.key)}
                        aria-pressed={on}
                        className={`py-2 rounded-lg border text-[11px] font-medium transition-colors ${
                          on ? "border-q-accent/35 bg-q-accentsoft text-q-ink" : "border-q-line bg-q-panel text-q-muted hover:border-q-linestrong"
                        }`}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </section>

        {/* question pool filters */}
        <section className="flex flex-col gap-4">
          <div className="flex items-end justify-between">
            <div>
              <div className="text-[13px] font-semibold text-q-ink">Question pool</div>
              <div className="q-tag text-q-faint mt-1">Narrow down the available questions</div>
            </div>
            <span className="q-tag text-q-muted">{pool.length} available</span>
          </div>

          {/* sessions */}
          <div>
            <SectionLabel
              right={sessionActive ? <span className="q-tag text-q-accent">{filters.sessions.length}/{sessions.length}</span> : undefined}
            >
              Sessions
            </SectionLabel>
            <div className="grid grid-cols-2 gap-1.5">
              {sessions.map(([key, s]) => {
                const on = filters.sessions.includes(key);
                return (
                  <button
                    key={key}
                    onClick={() => toggleSession(key)}
                    aria-pressed={on}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-[11.5px] transition-all duration-150 ${
                      on ? "bg-q-accentsoft border-q-accent/30 text-q-ink" : "border-q-line bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong"
                    }`}
                  >
                    <span className="truncate">{shortSession(s.label)}</span>
                    <span className={`q-tag tabular-nums ${on ? "text-q-accent" : "text-q-faint"}`}>{s.n}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* topics */}
          <div>
            <SectionLabel
              right={topicsActive ? <span className="q-tag text-q-accent">{filters.topics.length} selected</span> : undefined}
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
                    aria-pressed={on}
                    className={`group flex items-center justify-between px-2.5 py-2 rounded-lg text-left transition-all duration-150 border ${
                      on ? "bg-q-accentsoft border-q-accent/25 text-q-ink" : "border-transparent text-q-muted hover:text-q-ink hover:bg-q-panel2"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-colors ${
                        on ? "bg-q-accent border-q-accent" : "border-q-line-strong group-hover:border-q-muted bg-q-panel"
                      }`}>
                        {on && (
                          <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                            <path d="M1.5 4.2L3.2 5.9L6.6 2.2" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
                          </svg>
                        )}
                      </span>
                      <span className="text-[12.5px] truncate">{t}</span>
                    </span>
                    <span className={`q-tag tabular-nums ${on ? "text-q-accent" : "text-q-faint"}`}>{n}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* difficulty */}
          <div>
            <SectionLabel right={diffActive ? <span className="q-tag text-q-accent">filtered</span> : undefined}>Difficulty</SectionLabel>
            <div className="grid grid-cols-3 gap-1.5">
              {DIFFS.map((d) => {
                const on = filters.difficulty.includes(d.key);
                return (
                  <button
                    key={d.key}
                    onClick={() => toggleDifficulty(d.key)}
                    aria-pressed={on}
                    className={`flex items-center justify-center gap-2 py-2.5 rounded-lg border transition-all duration-150 ${
                      on ? "border-q-accent/30 bg-q-accentsoft" : "border-q-line bg-q-panel hover:border-q-linestrong"
                    }`}
                  >
                    <span className={`q-dot ${d.dot} ${on ? "" : "opacity-50"}`} />
                    <span className={`text-[11.5px] font-medium ${on ? "text-q-ink" : "text-q-muted"}`}>{d.label}</span>
                    <span className={`q-tag ${on ? "text-q-accent" : "text-q-faint"}`}>{diffCounts.get(d.key) ?? 0}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* question type */}
          <div>
            <SectionLabel right={typeActive ? <span className="q-tag text-q-accent">filtered</span> : undefined}>Question type</SectionLabel>
            <div className="grid grid-cols-2 gap-1.5">
              {TYPES.map((t) => {
                const on = filters.types.includes(t.key);
                return (
                  <button
                    key={t.key}
                    onClick={() => toggleType(t.key)}
                    aria-pressed={on}
                    className={`flex items-center justify-center gap-2 py-2.5 rounded-lg border transition-all duration-150 text-[12px] font-medium ${
                      on ? "border-q-accent/30 bg-q-accentsoft text-q-ink" : "border-q-line bg-q-panel text-q-muted hover:border-q-linestrong hover:text-q-ink"
                    }`}
                  >
                    {t.label}
                    <span className={`q-tag font-normal ${on ? "text-q-accent" : "text-q-faint"}`}>{typeCounts.get(t.key) ?? 0}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* paper personalization — secondary, collapsible */}
        <details className="group rounded-xl border border-q-line bg-q-panel2/45">
          <summary className="cursor-pointer list-none px-3.5 py-3 flex items-center justify-between gap-3">
            <span>
              <span className="block text-[12.5px] font-semibold text-q-ink">Paper appearance</span>
              <span className="block q-tag text-q-faint mt-1">Institution name and watermark</span>
            </span>
            <span className="text-q-muted text-lg leading-none transition-transform duration-200 group-open:rotate-45">+</span>
          </summary>
          <div className="px-3.5 pb-3.5 pt-1 flex flex-col gap-3">
            <div>
              <div className="q-tag text-q-muted mb-1.5">Institution name</div>
              <input
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                maxLength={80}
                className="w-full h-9 px-3 rounded-lg border border-q-line bg-q-panel text-[12.5px] text-q-ink focus:outline-none focus:border-q-accent/50 transition-colors"
              />
              <div className="q-tag text-q-faint mt-1.5 leading-relaxed">Printed on the paper. Leave blank to omit it.</div>
            </div>
            <div>
              <div className="q-tag text-q-muted mb-1.5">Watermark</div>
              <input
                value={watermark}
                onChange={(e) => setWatermark(e.target.value)}
                maxLength={60}
                className="w-full h-9 px-3 rounded-lg border border-q-line bg-q-panel text-[12.5px] text-q-ink focus:outline-none focus:border-q-accent/50 transition-colors"
              />
              <div className="q-tag text-q-faint mt-1.5 leading-relaxed">Stamped diagonally on every page.</div>
            </div>
          </div>
        </details>

        <button
          onClick={resetFilters}
          disabled={!anyActive}
          className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-q-line text-[12px] text-q-muted hover:text-q-ink hover:border-q-linestrong bg-q-panel transition-colors disabled:opacity-45 disabled:cursor-default"
        >
          <RotateCcw size={13} />
          Reset filters
        </button>

        {/* persistent build action */}
        <div className="sticky bottom-0 -mx-4 px-4 pb-1 pt-3 bg-gradient-to-t from-q-panel via-q-panel/95 to-transparent">
          <button
            onClick={shuffle}
            disabled={!pool.length}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-q-accent hover:bg-q-accentstrong q-btn-primary text-white font-semibold text-[12.5px] transition-all duration-200 disabled:opacity-40 disabled:cursor-default q-shadow-sm"
          >
            <Shuffle size={14} />
            Shuffle &amp; build
          </button>
        </div>
      </div>
    </aside>
  );
}
}

/** Minimized sidebar — one slim expand affordance (with an active-filter dot). */
export function RailMini({ onExpand }: { onExpand: () => void }) {
  const { filters } = useQuanta();
  const activeCount = filters.topics.length + filters.difficulty.length + filters.types.length + filters.sessions.length;
  return (
    <div className="w-[46px] shrink-0 h-full border-r border-q-line bg-q-panel flex flex-col items-center pt-3 gap-1">
      <button
        onClick={onExpand}
        title="Expand sidebar"
        className="relative p-2 rounded-lg text-q-faint hover:text-q-ink hover:bg-q-panel2 transition-colors"
      >
        <PanelLeftOpen size={16} />
        {activeCount > 0 && (
          <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-q-accent" />
        )}
      </button>
    </div>
  );
}
