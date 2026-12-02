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
      <div className="text-[11.5px] font-semibold tracking-[0.01em] text-q-muted">{children}</div>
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
    <aside className="w-[304px] shrink-0 h-full min-h-0 overflow-y-auto q-scroll border-r border-q-line bg-q-panel2">
      <div className="min-h-full flex flex-col">
        <div className="sticky top-0 z-20 px-4 pt-4 pb-3 border-b border-q-line/80 bg-q-panel2/95 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[15px] font-semibold tracking-[-0.025em] text-q-ink">Paper builder</div>
              <div className="q-tag text-q-faint mt-1 truncate">{activePaper.fileLabel} · {pool.length} available</div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {anyActive && (
                <span className="q-tag text-q-accent bg-q-accentsoft rounded-full px-2 py-1">
                  {filters.sessions.length + filters.topics.length + filters.difficulty.length + filters.types.length} on
                </span>
              )}
              {onCollapse && (
                <button
                  onClick={onCollapse}
                  title="Minimize sidebar"
                  aria-label="Minimize sidebar"
                  className="p-2 -mr-1 rounded-lg text-q-faint hover:text-q-ink hover:bg-q-panel transition-colors"
                >
                  <PanelLeftClose size={15} />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex-1 px-4">
          <section className="py-4 border-b border-q-line/80">
            <SectionLabel>Paper source</SectionLabel>
            {papers.length > 1 && (
              <div className="flex flex-wrap gap-1.5 mb-3">
                {papers.map((code) => {
                  const on = code === activePaper.paperCode;
                  const meta = paperMetaOf(code);
                  return (
                    <button
                      key={code}
                      onClick={() => setPaper(code)}
                      aria-pressed={on}
                      className={"px-2.5 py-1.5 rounded-md border text-[11px] font-medium transition-colors " + (
                        on
                          ? "bg-q-accent text-white border-q-accent"
                          : "border-q-line bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong"
                      )}
                      title={meta.qual + " · " + meta.subjectDisplay + " · " + meta.unitLabel}
                    >
                      {meta.fileLabel}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="pl-3 border-l-2 border-q-accent">
              <div className="text-[12.5px] font-semibold tracking-[-0.015em] text-q-ink">
                Edexcel {activePaper.qual} · {activePaper.subjectDisplay}
              </div>
              <div className="text-[11.5px] text-q-muted mt-1">{activePaper.unitLabel}</div>
              <div className="q-tag text-q-faint mt-1">{activePaper.fileLabel}</div>
            </div>
          </section>

          <section className="py-4 border-b border-q-line/80">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="text-[13px] font-semibold tracking-[-0.015em] text-q-ink">Question pool</div>
                <div className="q-tag text-q-faint mt-0.5">{pool.length} questions match</div>
              </div>
              <button
                onClick={resetFilters}
                disabled={!anyActive}
                className="text-[11px] font-medium text-q-muted hover:text-q-ink disabled:opacity-35 disabled:cursor-default transition-colors"
              >
                Reset
              </button>
            </div>

            <div className="mb-4">
              <SectionLabel
                right={sessionActive ? <span className="q-tag text-q-accent">{filters.sessions.length}/{sessions.length}</span> : undefined}
              >
                Exam sessions
              </SectionLabel>
              <div className="grid grid-cols-2 gap-1.5">
                {sessions.map(([key, s]) => {
                  const on = filters.sessions.includes(key);
                  return (
                    <button
                      key={key}
                      onClick={() => toggleSession(key)}
                      aria-pressed={on}
                      className={"flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border text-[11.5px] transition-colors " + (
                        on
                          ? "bg-q-accentsoft border-q-accent/30 text-q-ink"
                          : "border-q-line bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong"
                      )}
                    >
                      <span className="truncate">{shortSession(s.label)}</span>
                      <span className={"q-tag tabular-nums " + (on ? "text-q-accent" : "text-q-faint")}>{s.n}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mb-4">
              <SectionLabel
                right={topicsActive ? <span className="q-tag text-q-accent">{filters.topics.length} selected</span> : undefined}
              >
                Topics
              </SectionLabel>
              <div className="flex flex-col gap-px">
                {topics.map((t) => {
                  const on = filters.topics.includes(t);
                  const n = topicCounts.get(t) ?? 0;
                  return (
                    <button
                      key={t}
                      onClick={() => toggleTopic(t)}
                      aria-pressed={on}
                      className={"group flex items-center justify-between gap-3 px-2 py-1.5 rounded-md text-left transition-colors " + (
                        on ? "bg-q-accentsoft/80 text-q-ink" : "text-q-muted hover:text-q-ink hover:bg-q-panel"
                      )}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className={"w-[15px] h-[15px] shrink-0 rounded-[4px] border flex items-center justify-center transition-colors " + (
                          on ? "bg-q-accent border-q-accent" : "border-q-line-strong bg-q-panel group-hover:border-q-muted"
                        )}>
                          {on && (
                            <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                              <path d="M1.5 4.2L3.2 5.9L6.6 2.2" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
                            </svg>
                          )}
                        </span>
                        <span className="text-[12px] truncate">{t}</span>
                      </span>
                      <span className={"q-tag tabular-nums shrink-0 " + (on ? "text-q-accent" : "text-q-faint")}>{n}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mb-4">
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
                      aria-pressed={on}
                      className={"flex flex-col items-center justify-center gap-1 py-2 rounded-md border transition-colors " + (
                        on ? "border-q-accent/30 bg-q-accentsoft" : "border-q-line bg-q-panel hover:border-q-linestrong"
                      )}
                    >
                      <span className="flex items-center gap-1.5">
                        <span className={"q-dot " + d.dot + (on ? "" : " opacity-50")} />
                        <span className={"text-[11px] font-medium " + (on ? "text-q-ink" : "text-q-muted")}>{d.label}</span>
                      </span>
                      <span className={"q-tag " + (on ? "text-q-accent" : "text-q-faint")}>{diffCounts.get(d.key) ?? 0}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <SectionLabel right={typeActive ? <span className="q-tag text-q-accent">filtered</span> : undefined}>
                Question type
              </SectionLabel>
              <div className="flex rounded-md border border-q-line bg-q-panel p-1 gap-1">
                {TYPES.map((t) => {
                  const on = filters.types.includes(t.key);
                  return (
                    <button
                      key={t.key}
                      onClick={() => toggleType(t.key)}
                      aria-pressed={on}
                      className={"flex-1 flex items-center justify-center gap-2 py-1.5 rounded text-[11.5px] font-medium transition-colors " + (
                        on ? "bg-q-accentsoft text-q-ink" : "text-q-muted hover:text-q-ink hover:bg-q-panel2"
                      )}
                    >
                      {t.label}
                      <span className={"q-tag font-normal " + (on ? "text-q-accent" : "text-q-faint")}>{typeCounts.get(t.key) ?? 0}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="py-4 border-b border-q-line/80">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="text-[13px] font-semibold tracking-[-0.015em] text-q-ink">Paper composition</div>
                <div className="q-tag text-q-faint mt-0.5">How questions are selected</div>
              </div>
              <span className="q-tag text-q-muted">{STRATEGIES.find((s) => s.key === strategy)?.label}</span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {STRATEGIES.map((s: { key: Strategy; label: string; hint: string }) => {
                const on = strategy === s.key;
                return (
                  <button
                    key={s.key}
                    onClick={() => setStrategy(s.key)}
                    aria-pressed={on}
                    className={"min-h-[46px] flex items-center text-left px-2.5 py-2 rounded-md border transition-colors " + (
                      on
                        ? "border-q-accent/35 bg-q-panel text-q-ink q-shadow-sm"
                        : "border-q-line bg-q-panel/55 text-q-muted hover:border-q-linestrong hover:bg-q-panel"
                    )}
                  >
                    <span className="text-[11px] leading-[1.3] font-medium">{s.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="q-tag text-q-faint leading-relaxed mt-2">
              {STRATEGIES.find((s) => s.key === strategy)?.hint}
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between mb-2.5">
                <div className="text-[11.5px] font-semibold text-q-muted">Paper target</div>
                <div className="text-[13px] font-semibold tabular-nums text-q-ink">
                  {targetValue} <span className="text-[10.5px] font-normal text-q-muted">{range.unit}</span>
                </div>
              </div>
              <div className="flex rounded-md border border-q-line bg-q-panel p-1 gap-1 mb-3">
                {TARGET_MODES.map((m) => (
                  <button
                    key={m.key}
                    onClick={() => setTargetMode(m.key)}
                    aria-pressed={targetMode === m.key}
                    className={"flex-1 py-1.5 rounded text-[11px] font-medium transition-colors " + (
                      targetMode === m.key ? "bg-q-accent text-white shadow-sm" : "text-q-muted hover:text-q-ink hover:bg-q-panel2"
                    )}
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
                      className={"q-tag px-1.5 py-0.5 rounded transition-colors " + (
                        targetValue === n ? "text-q-accent bg-q-accentsoft" : "text-q-faint hover:text-q-muted"
                      )}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-q-line/70">
                <span className="q-tag text-q-faint">Estimated paper</span>
                <span className="q-tag text-q-muted tabular-nums text-right">
                  {est.count} questions · {est.marks} marks · {est.minutes} min
                </span>
              </div>
            </div>

            <div className="mt-4">
              {strategy === "progressive" ? (
                <>
                  <SectionLabel>Difficulty progression</SectionLabel>
                  <div className="grid grid-cols-3 gap-1.5">
                    {RAMP_SHAPES.map((r: { key: RampShape; label: string }) => {
                      const on = ramp === r.key;
                      return (
                        <button
                          key={r.key}
                          onClick={() => setRamp(r.key)}
                          aria-pressed={on}
                          className={"py-2 rounded-md border text-[11px] font-medium transition-colors " + (
                            on ? "border-q-accent/35 bg-q-accentsoft text-q-ink" : "border-q-line bg-q-panel text-q-muted hover:border-q-linestrong"
                          )}
                        >
                          {r.label}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <SectionLabel>Question distribution</SectionLabel>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SPREADS.map((s: { key: Spread; label: string }) => {
                      const on = spread === s.key;
                      return (
                        <button
                          key={s.key}
                          onClick={() => setSpread(s.key)}
                          aria-pressed={on}
                          className={"py-2 rounded-md border text-[10.5px] font-medium leading-tight transition-colors " + (
                            on ? "border-q-accent/35 bg-q-accentsoft text-q-ink" : "border-q-line bg-q-panel text-q-muted hover:border-q-linestrong"
                          )}
                          title={s.hint}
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

          <details className="group py-3.5 border-b border-q-line/80">
            <summary className="cursor-pointer list-none flex items-center justify-between gap-3">
              <span>
                <span className="block text-[12.5px] font-semibold text-q-ink">Paper appearance</span>
                <span className="block q-tag text-q-faint mt-0.5">Institution name and watermark</span>
              </span>
              <span className="text-q-muted text-lg leading-none transition-transform duration-200 group-open:rotate-45">+</span>
            </summary>
            <div className="pt-3 flex flex-col gap-3">
              <div>
                <div className="q-tag text-q-muted mb-1.5">Institution name</div>
                <input
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  maxLength={80}
                  className="w-full h-9 px-3 rounded-md border border-q-line bg-q-panel text-[12px] text-q-ink focus:outline-none focus:border-q-accent/50 transition-colors"
                />
                <div className="q-tag text-q-faint mt-1.5 leading-relaxed">Printed on the paper. Leave blank to omit it.</div>
              </div>
              <div>
                <div className="q-tag text-q-muted mb-1.5">Watermark</div>
                <input
                  value={watermark}
                  onChange={(e) => setWatermark(e.target.value)}
                  maxLength={60}
                  className="w-full h-9 px-3 rounded-md border border-q-line bg-q-panel text-[12px] text-q-ink focus:outline-none focus:border-q-accent/50 transition-colors"
                />
                <div className="q-tag text-q-faint mt-1.5 leading-relaxed">Stamped diagonally on every page.</div>
              </div>
            </div>
          </details>
        </div>

        <div className="sticky bottom-0 z-20 mt-auto px-4 pt-3 pb-4 border-t border-q-line bg-q-panel2/95 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <span className="q-tag text-q-faint">{pool.length} available</span>
            <span className="q-tag text-q-muted tabular-nums">{est.count} questions · {est.marks} marks</span>
          </div>
          <button
            onClick={shuffle}
            disabled={!pool.length}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-lg bg-q-accent hover:bg-q-accentstrong q-btn-primary text-white font-semibold text-[12.5px] transition-all duration-200 disabled:opacity-40 disabled:cursor-default q-shadow-sm"
          >
            <Shuffle size={14} />
            Shuffle &amp; build
          </button>
        </div>
      </div>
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
