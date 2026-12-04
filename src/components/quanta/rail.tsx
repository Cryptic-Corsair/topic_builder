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
} from "@/lib/assemble";
import { Slider } from "@/components/ui/slider";
import { RotateCcw, Shuffle, PanelLeftClose, PanelLeftOpen, Pin, Trash2 } from "lucide-react";
import { shortSession } from "@/components/quanta/bank";
import { useBranding } from "@/lib/branding-store";
import { lockGuards } from "@/lib/lock";
import { useToast } from "@/hooks/use-toast";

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

/** Exam year of a session label like "January 2020". */
function sessionYear(label: string): number {
  const y = parseInt(label.trim().split(/\s+/).pop() ?? "", 10);
  return Number.isNaN(y) ? 0 : y;
}

function SectionLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-2">
      <div className="q-label">{children}</div>
      {right}
    </div>
  );
}

/** Border set for cells of a joined (gap-free) grid block: hairlines between
 *  neighbours, none on the outer edge — the block reads as one solid panel. */
function cellBorders(i: number, cols: number, total: number): string {
  const parts: string[] = [];
  const lastRowStart = total - (total % cols === 0 ? cols : total % cols);
  const isLastRow = i >= lastRowStart;
  if (i % cols !== cols - 1 && i !== total - 1) parts.push("border-r");
  if (!isLastRow) parts.push("border-b");
  return parts.join(" ");
}

/** Shared classes for every cell inside a joined block — flat by default,
 *  ink-black when selected. */
function cellState(on: boolean): string {
  return on
    ? "bg-q-accent text-q-accentfg"
    : "bg-q-panel text-q-muted hover:bg-q-panel2 hover:text-q-ink";
}

export function FilterRail({ onCollapse, locked = false }: { onCollapse?: () => void; locked?: boolean }) {
  const {
    questions,
    papers,
    filters,
    setPaper,
    toggleTopic,
    toggleDifficulty,
    toggleSession,
    clearSessions,
    clearTopics,
    setTypes,
    clearTypes,
    setYearRange,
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
    slots,
    setAllLocked,
    shuffleOrder,
    clearDraft,
  } = useQuanta();
  const { toast } = useToast();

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

  /** Year window over the active paper's sessions; nulls = open-ended. */
  const years = useMemo(
    () => [...new Set(sessions.map(([, s]) => sessionYear(s.label)))].sort((a, b) => a - b),
    [sessions],
  );
  const fromYear = filters.yearFrom ?? years[0] ?? 0;
  const toYear = filters.yearTo ?? years[years.length - 1] ?? 0;
  const shownSessions = useMemo(
    () => sessions.filter(([, s]) => {
      const y = sessionYear(s.label);
      return y >= fromYear && y <= toYear;
    }),
    [sessions, fromYear, toYear],
  );
  const shownTotal = shownSessions.reduce((a, [, s]) => a + s.n, 0);
  const allTopicsTotal = useMemo(
    () => [...topicCounts.values()].reduce((a, n) => a + n, 0),
    [topicCounts],
  );

  return (
    <aside
      {...(locked ? lockGuards() : {})}
      className="w-[304px] shrink-0 h-full min-h-0 overflow-y-auto q-scroll border-r border-q-line bg-q-panel"
    >
      <div className="min-h-full flex flex-col">
        <div className="sticky top-0 z-20 px-4 py-3 border-b border-q-line bg-q-panel/95 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-semibold tracking-[-0.025em] text-q-ink">Paper builder</div>
              <div className="q-tag text-q-faint mt-1 truncate">{activePaper.fileLabel}</div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {anyActive && (
                <span className="q-tag text-q-accent bg-q-accentsoft rounded-full px-2 py-1">
                  {filters.sessions.length + filters.topics.length + filters.difficulty.length + filters.types.length} on
                </span>
              )}
              {locked && (
                <span
                  className="q-tag text-q-muted bg-q-panel2 border border-q-line rounded-full px-2 py-1"
                  title="Preview is read-only — switch to Build to make changes"
                >
                  Read-only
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
          <section className="py-3.5 border-b border-q-line">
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
                          ? "bg-q-accent text-q-accentfg border-q-accent"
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

          <section className="py-3.5 border-b border-q-line">
            <div className="flex items-center justify-between mb-3">
              <div className="q-label">Question pool</div>
              <div className="flex items-center gap-2.5">
                <span className="q-tag text-q-faint">{pool.length} match</span>
                <button
                  onClick={resetFilters}
                  disabled={!anyActive}
                  className="text-[11px] font-medium text-q-muted hover:text-q-ink disabled:opacity-35 disabled:cursor-default transition-colors"
                >
                  Reset
                </button>
              </div>
            </div>

            <div className="mb-4">
              <SectionLabel
                right={sessionActive ? <span className="q-tag text-q-accent">{filters.sessions.length}/{sessions.length}</span> : undefined}
              >
                Exam sessions
              </SectionLabel>
              {sessions.length > 0 && (
                <>
                  <div className="grid grid-cols-2 rounded-md border border-q-line overflow-hidden">
                    {/* "All" — active while no specific session is picked; makes the
                        default (every session in the year window) evident. */}
                    <button
                      onClick={clearSessions}
                      aria-pressed={!sessionActive}
                      className={"col-span-2 flex items-center justify-between gap-1.5 px-2.5 h-[30px] text-[11.5px] font-medium transition-colors border-b border-q-line " + cellState(!sessionActive)}
                    >
                      <span>All</span>
                      <span className={"q-tag tabular-nums " + (!sessionActive ? "text-q-accentfg/70" : "text-q-faint")}>{shownTotal}</span>
                    </button>
                    {shownSessions.map(([key, s], i) => {
                      const on = filters.sessions.includes(key);
                      return (
                        <button
                          key={key}
                          onClick={() => toggleSession(key)}
                          aria-pressed={on}
                          className={"flex items-center justify-between gap-1.5 px-2.5 h-[30px] text-[11.5px] transition-colors " +
                            cellBorders(i, 2, shownSessions.length) + " border-q-line " + cellState(on)}
                        >
                          <span className="truncate">{shortSession(s.label)}</span>
                          <span className={"q-tag tabular-nums " + (on ? "text-q-accentfg/70" : "text-q-faint")}>{s.n}</span>
                        </button>
                      );
                    })}
                  </div>
                  {years.length > 1 && (
                    <div className="flex items-center gap-1.5 mt-2">
                      <span className="q-tag text-q-faint shrink-0">Years</span>
                      <select
                        value={fromYear}
                        aria-label="First exam year"
                        onChange={(e) => {
                          const from = Number(e.target.value);
                          setYearRange(from, Math.max(from, toYear));
                        }}
                        className="h-7 min-w-0 flex-1 rounded-md border border-q-line bg-q-panel px-1.5 text-[11px] text-q-ink focus:outline-none focus:border-q-accent/50 transition-colors"
                      >
                        {years.map((y) => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                      <span className="q-tag text-q-faint">–</span>
                      <select
                        value={toYear}
                        aria-label="Last exam year"
                        onChange={(e) => {
                          const to = Number(e.target.value);
                          setYearRange(Math.min(fromYear, to), to);
                        }}
                        className="h-7 min-w-0 flex-1 rounded-md border border-q-line bg-q-panel px-1.5 text-[11px] text-q-ink focus:outline-none focus:border-q-accent/50 transition-colors"
                      >
                        {years.map((y) => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="mb-4">
              <SectionLabel
                right={topicsActive ? <span className="q-tag text-q-accent">{filters.topics.length} selected</span> : undefined}
              >
                Topics
              </SectionLabel>
              <button
                onClick={clearTopics}
                aria-pressed={!topicsActive}
                className={"w-full flex items-center justify-between gap-1.5 px-2.5 h-[28px] rounded-md border text-[11.5px] font-medium transition-colors mb-1.5 border-q-line " + cellState(!topicsActive)}
              >
                <span>All topics</span>
                <span className={"q-tag tabular-nums " + (!topicsActive ? "text-q-accentfg/70" : "text-q-faint")}>{allTopicsTotal}</span>
              </button>
              <div className="flex flex-col">
                {topics.map((t) => {
                  const on = filters.topics.includes(t);
                  const n = topicCounts.get(t) ?? 0;
                  return (
                    <button
                      key={t}
                      onClick={() => toggleTopic(t)}
                      aria-pressed={on}
                      className={"group flex items-center justify-between gap-3 px-2 py-[5px] rounded-md text-left transition-colors " + (
                        on ? "bg-q-accentsoft text-q-ink" : "text-q-muted hover:text-q-ink hover:bg-q-panel2"
                      )}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className={"w-[15px] h-[15px] shrink-0 rounded-[4px] border flex items-center justify-center transition-colors " + (
                          on ? "bg-q-accent border-q-accent text-q-accentfg" : "border-q-line-strong bg-q-panel group-hover:border-q-muted"
                        )}>
                          {on && (
                            <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                              <path d="M1.5 4.2L3.2 5.9L6.6 2.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                            </svg>
                          )}
                        </span>
                        <span className="text-[12px] truncate">{t}</span>
                      </span>
                      <span className={"q-tag tabular-nums shrink-0 " + (on ? "text-q-ink" : "text-q-faint")}>{n}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mb-4">
              <SectionLabel right={diffActive ? <span className="q-tag text-q-accent">filtered</span> : undefined}>
                Difficulty
              </SectionLabel>
              <div className="grid grid-cols-3 rounded-md border border-q-line overflow-hidden">
                {DIFFS.map((d, i) => {
                  const on = filters.difficulty.includes(d.key);
                  return (
                    <button
                      key={d.key}
                      onClick={() => toggleDifficulty(d.key)}
                      aria-pressed={on}
                      className={"flex flex-col items-center justify-center gap-1 h-[44px] transition-colors " +
                        cellBorders(i, 3, DIFFS.length) + " border-q-line " + cellState(on)}
                    >
                      <span className="flex items-center gap-1.5">
                        <span className={"q-dot " + d.dot + (on ? "" : " opacity-50")} />
                        <span className="text-[11px] font-medium">{d.label}</span>
                      </span>
                      <span className={"q-tag " + (on ? "text-q-accentfg/70" : "text-q-faint")}>{diffCounts.get(d.key) ?? 0}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <SectionLabel right={typeActive ? <span className="q-tag text-q-accent">filtered</span> : undefined}>
                Question type
              </SectionLabel>
              <div className="flex rounded-md border border-q-line overflow-hidden divide-x divide-q-line">
                {TYPES.map((t) => {
                  const on = filters.types.length === 1 && filters.types[0] === t.key;
                  return (
                    <button
                      key={t.key}
                      onClick={() => (on ? clearTypes() : setTypes([t.key]))}
                      aria-pressed={on}
                      className={"flex-1 flex items-center justify-center gap-2 h-[30px] text-[11.5px] font-medium transition-colors " + cellState(on)}
                    >
                      {t.label}
                      <span className={"q-tag font-normal " + (on ? "text-q-accentfg/70" : "text-q-faint")}>{typeCounts.get(t.key) ?? 0}</span>
                    </button>
                  );
                })}
                {/* "Both" — the default (every type); mirrors the sessions "All". */}
                <button
                  onClick={clearTypes}
                  aria-pressed={!typeActive}
                  className={"flex-1 flex items-center justify-center gap-2 h-[30px] text-[11.5px] font-medium transition-colors " + cellState(!typeActive)}
                >
                  Both
                  <span className={"q-tag font-normal " + (!typeActive ? "text-q-accentfg/70" : "text-q-faint")}>
                    {(typeCounts.get("mcq") ?? 0) + (typeCounts.get("written") ?? 0)}
                  </span>
                </button>
              </div>
            </div>
          </section>

          <section className="py-3.5 border-b border-q-line">
            <div className="flex items-center justify-between mb-3">
              <div className="q-label">Paper composition</div>
              <span className="q-tag text-q-faint">{STRATEGIES.find((s) => s.key === strategy)?.label}</span>
            </div>

            <div className="grid grid-cols-2 rounded-md border border-q-line overflow-hidden">
              {STRATEGIES.map((s: { key: Strategy; label: string; hint: string }, i) => {
                const on = strategy === s.key;
                return (
                  <button
                    key={s.key}
                    onClick={() => setStrategy(s.key)}
                    aria-pressed={on}
                    className={"min-h-[40px] flex items-center text-left px-2.5 py-2 transition-colors " +
                      cellBorders(i, 2, STRATEGIES.length) + " border-q-line " + cellState(on)}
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
                <div className="q-label">Paper target</div>
                <div className="text-[13px] font-semibold tabular-nums text-q-ink">
                  {targetValue} <span className="text-[10.5px] font-normal text-q-muted">{range.unit}</span>
                </div>
              </div>
              <div className="flex rounded-md border border-q-line overflow-hidden divide-x divide-q-line mb-3">
                {TARGET_MODES.map((m) => (
                  <button
                    key={m.key}
                    onClick={() => setTargetMode(m.key)}
                    aria-pressed={targetMode === m.key}
                    className={"flex-1 h-[28px] text-[11px] font-medium transition-colors " + cellState(targetMode === m.key)}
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
                  <div className="grid grid-cols-3 rounded-md border border-q-line overflow-hidden">
                    {RAMP_SHAPES.map((r, i) => {
                      const on = ramp === r.key;
                      return (
                        <button
                          key={r.key}
                          onClick={() => setRamp(r.key)}
                          aria-pressed={on}
                          className={"h-[32px] text-[11px] font-medium transition-colors " +
                            cellBorders(i, 3, RAMP_SHAPES.length) + " border-q-line " + cellState(on)}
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
                  <div className="grid grid-cols-3 rounded-md border border-q-line overflow-hidden">
                    {SPREADS.map((s, i) => {
                      const on = spread === s.key;
                      return (
                        <button
                          key={s.key}
                          onClick={() => setSpread(s.key)}
                          aria-pressed={on}
                          className={"min-h-[36px] flex items-center justify-center px-1 text-[10.5px] font-medium leading-tight transition-colors " +
                            cellBorders(i, 3, SPREADS.length) + " border-q-line " + cellState(on)}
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

          <details className="group py-3.5 border-b border-q-line">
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

          {/* draft tools — direct manipulation over what is already in the
              paper: pin everything, shuffle the order, start over. Each is
              one undo step, so experimenting is safe. */}
          <section className="py-3.5 border-b border-q-line">
            <div className="flex items-center justify-between mb-2.5">
              <div className="q-label">Draft tools</div>
              <span className="q-tag text-q-faint tabular-nums">
                {slots.filter((s) => s.qid).length}/{slots.length}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                onClick={() => setAllLocked(true)}
                disabled={!slots.some((s) => s.qid && !s.locked)}
                title="Pin every question — re-drafts keep them all in place"
                className="flex flex-col items-center justify-center gap-1 h-[46px] rounded-md border border-q-line text-[10.5px] font-medium transition-colors text-q-muted hover:text-q-ink hover:bg-q-panel2 disabled:opacity-35 disabled:pointer-events-none"
              >
                <Pin size={12} />
                Pin all
              </button>
              <button
                onClick={shuffleOrder}
                disabled={slots.filter((s) => s.qid).length < 2}
                title="Shuffle the current order — same questions, new sequence"
                className="flex flex-col items-center justify-center gap-1 h-[46px] rounded-md border border-q-line text-[10.5px] font-medium transition-colors text-q-muted hover:text-q-ink hover:bg-q-panel2 disabled:opacity-35 disabled:pointer-events-none"
              >
                <Shuffle size={12} />
                Order
              </button>
              <button
                onClick={() => {
                  clearDraft();
                  toast({ title: "Draft cleared", description: "Undo with ⌘Z brings every question back." });
                }}
                disabled={slots.length === 0}
                title="Remove every question from the draft (⌘Z restores)"
                className="flex flex-col items-center justify-center gap-1 h-[46px] rounded-md border border-q-line text-[10.5px] font-medium transition-colors text-q-muted hover:text-q-rose hover:bg-q-panel2 disabled:opacity-35 disabled:pointer-events-none"
              >
                <Trash2 size={12} />
                Clear
              </button>
            </div>
            <div className="q-tag text-q-faint leading-relaxed mt-2">
              Pinned questions hold their position through “Shuffle &amp; build”.
            </div>
          </section>
        </div>

        <div className="sticky bottom-0 z-20 mt-auto px-3.5 pt-3 pb-3.5 border-t border-q-line bg-q-panel/95 backdrop-blur-sm">
          <button
            onClick={shuffle}
            disabled={!pool.length}
            className="w-full flex items-center justify-center gap-2 h-9 rounded-md bg-q-accent hover:bg-q-accentstrong text-q-accentfg font-medium text-[12.5px] transition-all duration-200 disabled:opacity-40 disabled:cursor-default q-shadow-sm"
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
export function RailMini({ onExpand, locked = false }: { onExpand: () => void; locked?: boolean }) {
  const { filters } = useQuanta();
  const activeCount = filters.topics.length + filters.difficulty.length + filters.types.length + filters.sessions.length;
  return (
    <div className="w-[46px] shrink-0 h-full border-r border-q-line bg-q-panel flex flex-col items-center pt-3 gap-1">
      <button
        onClick={locked ? undefined : onExpand}
        title={locked ? "Read-only in preview" : "Expand sidebar"}
        aria-label="Expand sidebar"
        className={"relative p-2 rounded-lg text-q-faint hover:text-q-ink hover:bg-q-panel2 transition-colors " + (locked ? "opacity-50 cursor-default hover:text-q-faint hover:bg-transparent" : "")}
      >
        <PanelLeftOpen size={16} />
        {activeCount > 0 && (
          <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-q-accent" />
        )}
      </button>
    </div>
  );
}
