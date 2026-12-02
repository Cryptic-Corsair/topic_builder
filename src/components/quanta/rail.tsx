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
import { Shuffle, PanelLeftClose, PanelLeftOpen } from "lucide-react";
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

function RailSection({
  index,
  label,
  meta,
  children,
}: {
  index: string;
  label: string;
  meta?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="q-rail-step relative border-b border-q-line/75 py-3.5 pl-6">
      <span aria-hidden="true" className="q-rail-node" />
      <div className="flex items-baseline justify-between gap-2 mb-2.5">
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="q-tag text-q-faint tabular-nums">{index}</span>
          <h2 className="text-[12px] font-semibold tracking-[0.015em] text-q-ink">{label}</h2>
        </div>
        {meta}
      </div>
      {children}
    </section>
  );
}

function FilterDisclosure({
  label,
  detail,
  children,
}: {
  label: string;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <details className="q-rail-disclosure group">
      <summary className="list-none flex items-center justify-between gap-3 py-2 cursor-pointer select-none">
        <span className="text-[11.5px] text-q-muted group-hover:text-q-ink transition-colors">{label}</span>
        <span className="flex items-center gap-2">
          <span className="q-tag text-q-faint">{detail}</span>
          <span aria-hidden="true" className="q-rail-chevron" />
        </span>
      </summary>
      <div className="pb-2">{children}</div>
    </details>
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

  const orgName = useBranding((s) => s.orgName);
  const watermark = useBranding((s) => s.watermark);
  const setOrgName = useBranding((s) => s.setOrgName);
  const setWatermark = useBranding((s) => s.setWatermark);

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
      const entry = m.get(q.sessionKey) ?? { label: q.session, n: 0 };
      entry.n++;
      m.set(q.sessionKey, entry);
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
    const known = order.filter((topic) => (topicCounts.get(topic) ?? 0) > 0);
    const extra = [...topicCounts.keys()].filter((topic) => !known.includes(topic));
    return [...known, ...extra.sort()];
  }, [topicCounts, activePaper]);

  const diffCounts = useMemo(() => {
    const active = { ...filters, difficulty: [] as Difficulty[] };
    const m = new Map<string, number>();
    for (const q of paperQuestions) if (matches(q, active)) m.set(q.difficulty, (m.get(q.difficulty) ?? 0) + 1);
    return m;
  }, [paperQuestions, filters]);

  const activeCount = filters.sessions.length + filters.topics.length + filters.difficulty.length + filters.types.length;
  const rangeSelected = (count: number, total: number) => count > 0 ? `${count} selected` : `${total} available`;

  return (
    <aside className="q-rail-grid w-[304px] shrink-0 h-full min-h-0 flex flex-col border-r border-q-line bg-q-panel">
      <header className="shrink-0 h-[62px] px-4 flex items-center justify-between gap-3 border-b border-q-line">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold tracking-[-0.02em] text-q-ink">Paper builder</div>
          <div className="q-tag text-q-faint mt-0.5">{activePaper.fileLabel}</div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {activeCount > 0 && (
            <span className="q-tag tabular-nums text-q-accent">{activeCount} active</span>
          )}
          {onCollapse && (
            <button
              onClick={onCollapse}
              title="Minimize sidebar"
              aria-label="Minimize sidebar"
              className="q-rail-icon"
            >
              <PanelLeftClose size={15} />
            </button>
          )}
        </div>
      </header>

      <div className="q-rail-scroll flex-1 min-h-0 overflow-y-auto q-scroll">
        <div className="q-rail-track relative px-4">
          <RailSection index="01" label="Paper source">
            {papers.length > 1 && (
              <div className="flex flex-wrap gap-x-3 gap-y-1 mb-2">
                {papers.map((code) => {
                  const on = code === activePaper.paperCode;
                  const meta = paperMetaOf(code);
                  return (
                    <button
                      key={code}
                      onClick={() => setPaper(code)}
                      aria-pressed={on}
                      className={`q-rail-text-control ${on ? "is-active" : ""}`}
                      title={meta.qual + " · " + meta.subjectDisplay + " · " + meta.unitLabel}
                    >
                      {meta.fileLabel}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="text-[12px] font-medium text-q-ink leading-relaxed">
              Edexcel {activePaper.qual} <span className="text-q-faint">/</span> {activePaper.subjectDisplay}
            </div>
            <div className="text-[11.5px] text-q-muted mt-0.5">{activePaper.unitLabel}</div>
          </RailSection>

          <RailSection
            index="02"
            label="Question pool"
            meta={
              <div className="flex items-center gap-2">
                <span className="q-tag text-q-faint tabular-nums">{pool.length} match</span>
                <button
                  onClick={resetFilters}
                  disabled={activeCount === 0}
                  className="q-rail-reset disabled:opacity-30 disabled:cursor-default"
                >
                  Reset
                </button>
              </div>
            }
          >
            <FilterDisclosure label="Exam sessions" detail={rangeSelected(filters.sessions.length, sessions.length)}>
              <div className="grid grid-cols-2 gap-x-3">
                {sessions.map(([key, session]) => {
                  const on = filters.sessions.includes(key);
                  return (
                    <button
                      key={key}
                      onClick={() => toggleSession(key)}
                      aria-pressed={on}
                      className={`q-rail-option ${on ? "is-selected" : ""}`}
                    >
                      <span className="truncate">{shortSession(session.label)}</span>
                      <span className="q-tag text-q-faint tabular-nums">{session.n}</span>
                    </button>
                  );
                })}
              </div>
            </FilterDisclosure>

            <FilterDisclosure label="Topics" detail={rangeSelected(filters.topics.length, topics.length)}>
              <div className="grid grid-cols-2 gap-x-3">
                {topics.map((topic) => {
                  const on = filters.topics.includes(topic);
                  return (
                    <button
                      key={topic}
                      onClick={() => toggleTopic(topic)}
                      aria-pressed={on}
                      className={`q-rail-option ${on ? "is-selected" : ""}`}
                    >
                      <span className="truncate">{topic}</span>
                      <span className="q-tag text-q-faint tabular-nums">{topicCounts.get(topic) ?? 0}</span>
                    </button>
                  );
                })}
              </div>
            </FilterDisclosure>

            <div className="q-rail-inline-filter">
              <span className="q-rail-filter-label">Difficulty</span>
              <div className="flex items-center gap-1.5">
                {DIFFS.map((difficulty) => {
                  const on = filters.difficulty.includes(difficulty.key);
                  return (
                    <button
                      key={difficulty.key}
                      onClick={() => toggleDifficulty(difficulty.key)}
                      aria-pressed={on}
                      className={`q-rail-pill ${on ? "is-selected" : ""}`}
                    >
                      <span className={`q-dot ${difficulty.dot} ${on ? "" : "opacity-50"}`} />
                      {difficulty.label}
                      <span className="q-tag text-q-faint tabular-nums">{diffCounts.get(difficulty.key) ?? 0}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="q-rail-inline-filter">
              <span className="q-rail-filter-label">Question type</span>
              <div className="flex items-center gap-1.5">
                {TYPES.map((type) => {
                  const on = filters.types.includes(type.key);
                  return (
                    <button
                      key={type.key}
                      onClick={() => toggleType(type.key)}
                      aria-pressed={on}
                      className={`q-rail-pill ${on ? "is-selected" : ""}`}
                    >
                      {type.label}
                      <span className="q-tag text-q-faint tabular-nums">{typeCounts.get(type.key) ?? 0}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </RailSection>

          <RailSection
            index="03"
            label="Composition"
            meta={<span className="q-tag text-q-faint">{STRATEGIES.find((item) => item.key === strategy)?.label}</span>}
          >
            <div className="grid grid-cols-2 gap-px bg-q-line border border-q-line">
              {STRATEGIES.map((item: { key: Strategy; label: string; hint: string }) => {
                const on = strategy === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => setStrategy(item.key)}
                    aria-pressed={on}
                    title={item.hint}
                    className={`q-rail-strategy ${on ? "is-active" : ""}`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
            <div className="q-rail-target">
              <div className="flex items-baseline justify-between gap-2 mb-2">
                <span className="q-rail-filter-label">Target</span>
                <span className="text-[12px] font-semibold text-q-ink tabular-nums">
                  {targetValue} <span className="text-[10px] font-normal text-q-muted">{range.unit}</span>
                </span>
              </div>
              <div className="flex items-center gap-3 mb-3">
                {TARGET_MODES.map((mode) => (
                  <button
                    key={mode.key}
                    onClick={() => setTargetMode(mode.key)}
                    aria-pressed={targetMode === mode.key}
                    className={`q-rail-text-control ${targetMode === mode.key ? "is-active" : ""}`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
              <div className="px-1">
                <Slider
                  value={[targetValue]}
                  min={range.min}
                  max={range.max}
                  step={range.step}
                  onValueChange={(value) => setTargetValue(value[0])}
                  className="[&_[data-slot=slider-track]]:bg-q-line [&_[data-slot=slider-range]]:bg-q-accent [&_[data-slot=slider-thumb]]:border-q-accent [&_[data-slot=slider-thumb]]:bg-q-panel"
                />
                <div className="flex justify-between mt-2">
                  {range.quick.map((value) => (
                    <button
                      key={value}
                      onClick={() => setTargetValue(value)}
                      className={`q-tag px-1 py-0.5 transition-colors ${targetValue === value ? "text-q-accent" : "text-q-faint hover:text-q-muted"}`}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2.5 mt-2 border-t border-q-line/70">
                <span className="q-tag text-q-faint">Estimate</span>
                <span className="q-tag text-q-muted tabular-nums text-right">
                  {est.count} questions · {est.marks} marks · {est.minutes} min
                </span>
              </div>
            </div>

            {strategy === "progressive" ? (
              <div className="q-rail-extra">
                <span className="q-rail-filter-label">Difficulty progression</span>
                <div className="flex gap-2 mt-1.5">
                  {RAMP_SHAPES.map((item: { key: RampShape; label: string }) => (
                    <button
                      key={item.key}
                      onClick={() => setRamp(item.key)}
                      aria-pressed={ramp === item.key}
                      className={`q-rail-text-control ${ramp === item.key ? "is-active" : ""}`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="q-rail-extra">
                <span className="q-rail-filter-label">Question distribution</span>
                <div className="flex gap-2 mt-1.5">
                  {SPREADS.map((item: { key: Spread; label: string; hint: string }) => (
                    <button
                      key={item.key}
                      onClick={() => setSpread(item.key)}
                      aria-pressed={spread === item.key}
                      title={item.hint}
                      className={`q-rail-text-control ${spread === item.key ? "is-active" : ""}`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </RailSection>

          <RailSection index="04" label="Paper appearance" meta={<span className="q-tag text-q-faint">Optional</span>}>
            <details className="q-rail-appearance">
              <summary className="list-none flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[11.5px] text-q-muted">Institution name and watermark</span>
                <span aria-hidden="true" className="q-rail-chevron" />
              </summary>
              <div className="pt-3 flex flex-col gap-3">
                <label className="block">
                  <span className="q-rail-filter-label block mb-1">Institution name</span>
                  <input
                    value={orgName}
                    onChange={(event) => setOrgName(event.target.value)}
                    maxLength={80}
                    className="q-rail-input"
                  />
                </label>
                <label className="block">
                  <span className="q-rail-filter-label block mb-1">Watermark</span>
                  <input
                    value={watermark}
                    onChange={(event) => setWatermark(event.target.value)}
                    maxLength={60}
                    className="q-rail-input"
                  />
                </label>
              </div>
            </details>
          </RailSection>
        </div>
      </div>

      <footer className="shrink-0 border-t border-q-line px-4 py-3 bg-q-panel">
        <button
          onClick={shuffle}
          disabled={!pool.length}
          className="q-rail-build w-full h-10 flex items-center justify-center gap-2 text-[12px] font-semibold transition-colors disabled:opacity-35 disabled:cursor-default"
        >
          <Shuffle size={14} />
          Shuffle &amp; build
        </button>
      </footer>
    </aside>
  );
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
        aria-label="Expand sidebar"
        className="q-rail-icon relative"
      >
        <PanelLeftOpen size={16} />
        {activeCount > 0 && (
          <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-q-accent" />
        )}
      </button>
    </div>
  );
}
