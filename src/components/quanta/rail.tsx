"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuanta, matches } from "@/lib/store";
import { allPapers, paperMetaOf, TOPIC_ORDER, SUBTOPIC_ORDER, QKINDS, type PaperMeta } from "@/lib/paper-meta";
import type { Difficulty, QType } from "@/lib/types";
import {
  STRATEGIES,
  SPREADS,
  RAMP_SHAPES,
  type Strategy,
} from "@/lib/assemble";
import { Shuffle, PanelLeftClose, PanelLeftOpen, UnfoldHorizontal, FoldHorizontal, Layers3, Filter, Wand2, Paintbrush } from "lucide-react";
import { shortSession } from "@/components/quanta/bank";
import { useBranding, DEFAULT_PAPER_SETTINGS, PAPER_ACCENTS, type PaperSettings, type PaperFontFace, type CoverStyle, type PaperAccent } from "@/lib/branding-store";
import { useShallow } from "zustand/react/shallow";
import { lockGuards } from "@/lib/lock";
import { PaperTargetSection } from "@/components/quanta/paper-target";

const DIFFS: { key: Difficulty; label: string; dot: string }[] = [
  { key: "easy", label: "Easy", dot: "bg-q-green" },
  { key: "medium", label: "Medium", dot: "bg-q-amber" },
  { key: "hard", label: "Hard", dot: "bg-q-rose" },
];

const TYPES: { key: QType; label: string }[] = [
  { key: "mcq", label: "MCQ" },
  { key: "written", label: "Written" },
];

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

/** Top-level section header: a quiet icon chip, the mono caps label and an
 *  optional right slot. Sub-groups inside a section keep the plain label. */
function SectionHead({
  icon: Icon,
  children,
  right,
}: {
  icon: React.ComponentType<{ size?: number | string }>;
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 mb-2.5">
      <div className="flex items-center gap-2 min-w-0">
        <span className="grid place-items-center w-[22px] h-[22px] rounded-md bg-q-accentsoft text-q-accent shrink-0">
          <Icon size={12} />
        </span>
        <span className="q-label">{children}</span>
      </div>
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
 *  quiet accent wash when selected (never a solid black block). */
function cellState(on: boolean): string {
  return on ? "q-on" : "bg-q-panel text-q-muted hover:bg-q-panel2 hover:text-q-ink";
}

/* ── Paper studio primitives — compact, dense, consistent with the rail ── */

function StudioLabel({ children }: { children: React.ReactNode }) {
  return <div className="q-label mb-2">{children}</div>;
}

/** three-way segmented control used by typography / front page / end matter */
function Seg3({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { key: string; label: string; hint?: string }[];
}) {
  return (
    <div className="grid grid-cols-3 rounded-md border border-q-line overflow-hidden">
      {options.map((o, i) => (
        <button
          key={o.key}
          onClick={() => onChange(o.key)}
          aria-pressed={value === o.key}
          title={o.hint}
          className={
            "h-[32px] text-[11px] font-medium transition-colors " +
            cellBorders(i, 3, options.length) +
            " border-q-line " +
            cellState(value === o.key)
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function StudioInput({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <div className="q-tag text-q-muted mb-1.5">{label}</div>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full h-9 px-3 rounded-md border border-q-line bg-q-panel text-[12px] text-q-ink placeholder:text-q-faint/80 focus:outline-none focus:border-q-accent/50 transition-colors"
      />
    </div>
  );
}

/** module switch — one row, mini pill on the right */
function StudioToggle({
  label,
  hint,
  on,
  onChange,
}: {
  label: string;
  hint: string;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      onClick={() => onChange(!on)}
      role="switch"
      aria-checked={on}
      className="w-full flex items-center justify-between gap-2 py-2 text-left group"
      title={hint}
    >
      <span className="min-w-0">
        <span className={`block text-[12px] font-medium transition-colors ${on ? "text-q-ink" : "text-q-muted group-hover:text-q-ink"}`}>{label}</span>
        <span className="block q-tag text-q-faint mt-0.5 leading-snug">{hint}</span>
      </span>
      <span
        aria-hidden
        className={`shrink-0 w-8 h-[18px] rounded-full border transition-colors relative ${
          on ? "bg-q-accent border-q-accent" : "bg-q-panel2 border-q-line"
        }`}
      >
        <span
          className={`absolute top-[2px] w-[12px] h-[12px] rounded-full bg-white shadow-sm transition-all ${
            on ? "left-[17px]" : "left-[2px]"
          }`}
        />
      </span>
    </button>
  );
}

export function FilterRail({ onCollapse, wide = false, onToggleWide, locked = false }: { onCollapse?: () => void; /** widened for the paper studio's roomier controls */ wide?: boolean; onToggleWide?: () => void; locked?: boolean }) {
  const {
    questions,
    papers,
    switching,
    filters,
    setPaper,
    toggleTopic,
    toggleSubtopic,
    toggleKind,
    toggleDifficulty,
    toggleSession,
    clearSessions,
    clearTopics,
    clearKinds,
    setTypes,
    clearTypes,
    setYearRange,
    resetFilters,
    strategy,
    setStrategy,
    ramp,
    setRamp,
    spread,
    setSpread,
    shuffle,
  } = useQuanta();

  /** Customize your paper — the Paper studio's full surface: typography,
   *  front page, modules, institution details, end matter, accent. Every
   *  value flows straight into the live paper AND the exported PDF. */
  const orgName = useBranding((s) => s.orgName);
  const watermark = useBranding((s) => s.watermark);
  const setOrgName = useBranding((s) => s.setOrgName);
  const setWatermark = useBranding((s) => s.setWatermark);
  const paper = useBranding(
    useShallow((s) => ({
      fontFace: s.fontFace,
      coverStyle: s.coverStyle,
      coverTitle: s.coverTitle,
      coverDate: s.coverDate,
      orgSub: s.orgSub,
      formulaSheet: s.formulaSheet,
      examChrome: s.examChrome,
      sectionTotals: s.sectionTotals,
      extraPages: s.extraPages,
      accent: s.accent,
    })),
  );
  const setSetting = useBranding((s) => s.setSetting);
  const resetPaperSettings = useBranding((s) => s.resetPaperSettings);
  const ps = paper as PaperSettings;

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

  /** Sub-topic counts — computed with the sub-topic pick cleared but the
   *  topic pick intact, so a selected topic's children show what is inside
   *  it under the current filters. */
  const subtopicCounts = useMemo(() => {
    const active = { ...filters, subtopics: [] as string[] };
    const m = new Map<string, number>();
    for (const q of paperQuestions) {
      if (q.subtopic && matches(q, active)) m.set(q.subtopic, (m.get(q.subtopic) ?? 0) + 1);
    }
    return m;
  }, [paperQuestions, filters]);

  /** Question-kind counts — the independent dimension (kind pick cleared). */
  const kindCounts = useMemo(() => {
    const active = { ...filters, kinds: [] as string[] };
    const m = new Map<string, number>();
    for (const q of paperQuestions) {
      if (!matches(q, active)) continue;
      for (const k of q.kinds ?? []) m.set(k, (m.get(k) ?? 0) + 1);
    }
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

  /** bank-derived parent map (a sub-topic row must live under its own topic,
   *  including sub-topics the curated list does not know yet) */
  const qSubtopicTopic = useMemo(() => {
    const m = new Map<string, string>();
    for (const q of paperQuestions) {
      if (q.subtopic && !m.has(q.subtopic)) m.set(q.subtopic, q.topic);
    }
    return m;
  }, [paperQuestions]);

  /** Sub-topic chips per topic — curated order first, then any bank sub-topic
   *  the curated list does not know yet (mirrors the topics derivation). */
  const subtopicsByTopic = useMemo(() => {
    const perTopic = SUBTOPIC_ORDER[activePaper.subject] ?? {};
    const out = new Map<string, string[]>();
    const seen = new Set<string>();
    for (const t of topics) {
      const curated = (perTopic[t] ?? []).filter((s) => (subtopicCounts.get(s) ?? 0) > 0);
      for (const s of curated) seen.add(s);
      const extra = [...subtopicCounts.keys()]
        .filter((s) => !seen.has(s) && !curated.includes(s) && qSubtopicTopic.get(s) === t)
        .sort();
      out.set(t, [...curated, ...extra]);
    }
    return out;
  }, [topics, subtopicCounts, qSubtopicTopic, activePaper]);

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
  const subtopicsActive = filters.subtopics.length > 0;
  const kindsActive = filters.kinds.length > 0;
  const anyActive = sessionActive || diffActive || typeActive || topicsActive || subtopicsActive || kindsActive;
  const activeFilterCount =
    filters.sessions.length + filters.topics.length + filters.subtopics.length +
    filters.difficulty.length + filters.types.length + filters.kinds.length;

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
      className={`${wide ? "w-[420px]" : "w-[304px]"} shrink-0 h-full min-h-0 overflow-y-auto q-scroll border-r border-q-line bg-q-panel transition-[width] duration-200`}
    >
      <div className="min-h-full flex flex-col">
        <div className="sticky top-0 z-20 px-4 py-3 border-b border-q-line bg-q-panel">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-semibold tracking-[-0.025em] text-q-ink">Paper builder</div>
              <div className="q-tag text-q-faint mt-1 truncate">{activePaper.fileLabel}</div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {anyActive && (
                <span className="q-tag text-q-accent bg-q-accentsoft rounded-full px-2 py-1">
                  {activeFilterCount} on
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
              {onToggleWide && (
                <button
                  onClick={onToggleWide}
                  title={wide ? "Narrow sidebar" : "Widen sidebar — room for the paper studio"}
                  aria-label={wide ? "Narrow sidebar" : "Widen sidebar"}
                  className="p-2 rounded-lg text-q-faint hover:text-q-ink hover:bg-q-panel transition-colors"
                >
                  {wide ? <FoldHorizontal size={15} /> : <UnfoldHorizontal size={15} />}
                </button>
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
          <section className="py-3.5 border-b border-q-line" aria-label="Paper source">
            {(() => {
              const sourceMeta = papers.map((code) => paperMetaOf(code));
              const unique = (values: string[]) => [...new Set(values)];
              const quals = unique(sourceMeta.map((p) => p.qual));
              const subjects = unique(sourceMeta.filter((p) => p.qual === activePaper.qual).map((p) => p.subject));
              const units = unique(sourceMeta.filter((p) => p.qual === activePaper.qual && p.subject === activePaper.subject).map((p) => p.unitLabel));
              const sources = sourceMeta.filter((p) => p.qual === activePaper.qual && p.subject === activePaper.subject && p.unitLabel === activePaper.unitLabel);
              const selectClass = "w-full min-w-0 h-9 rounded-md border border-q-line bg-q-panel px-2.5 text-[11.5px] text-q-ink focus:outline-none focus:border-q-accent/50 disabled:opacity-50";
              const choose = (predicate: (p: PaperMeta) => boolean) => {
                const next = sourceMeta.find(predicate);
                if (next && next.paperCode !== activePaper.paperCode) setPaper(next.paperCode);
              };
              return (
                <div className="grid grid-cols-2 gap-2" aria-busy={switching}>
                  <select aria-label="Qualification" className={selectClass} value={activePaper.qual} disabled={switching || quals.length < 2} onChange={(e) => choose((p) => p.qual === e.target.value)}>
                    {quals.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                  <select aria-label="Subject" className={selectClass} value={activePaper.subject} disabled={switching || subjects.length < 2} onChange={(e) => choose((p) => p.qual === activePaper.qual && p.subject === e.target.value)}>
                    {subjects.map((v) => <option key={v} value={v}>{sourceMeta.find((p) => p.subject === v)?.subjectDisplay ?? v}</option>)}
                  </select>
                  <select aria-label="Unit" className={selectClass} value={activePaper.unitLabel} disabled={switching || units.length < 2} onChange={(e) => choose((p) => p.qual === activePaper.qual && p.subject === activePaper.subject && p.unitLabel === e.target.value)}>
                    {units.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                  <select aria-label="Source paper" className={selectClass} value={activePaper.paperCode} disabled={switching || sources.length < 2} onChange={(e) => setPaper(e.target.value)}>
                    {sources.map((p) => <option key={p.paperCode} value={p.paperCode}>{p.fileLabel}</option>)}
                  </select>
                </div>
              );
            })()}
          </section>

          {/* ── Paper target — SECOND: after choosing the source paper,
              set the exact question / marks pair before refining the pool. */}
          <div className="my-4">
            <PaperTargetSection />
          </div>

          <section className="py-3.5 border-b border-q-line">
            <SectionHead
              icon={Filter}
              right={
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
              }
            >
              Question pool
            </SectionHead>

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
                      <span className={"q-tag tabular-nums " + (!sessionActive ? "text-q-accent/70" : "text-q-faint")}>{shownTotal}</span>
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
                          <span className={"q-tag tabular-nums " + (on ? "text-q-accent/70" : "text-q-faint")}>{s.n}</span>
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
                right={(topicsActive || subtopicsActive) ? <span className="q-tag text-q-accent">{filters.topics.length + filters.subtopics.length} selected</span> : undefined}
              >
                Topics
              </SectionLabel>
              <button
                onClick={clearTopics}
                aria-pressed={!topicsActive && !subtopicsActive}
                className={"w-full flex items-center justify-between gap-1.5 px-2.5 h-[28px] rounded-md border text-[11.5px] font-medium transition-colors mb-1.5 border-q-line " + cellState(!topicsActive && !subtopicsActive)}
              >
                <span>All topics</span>
                <span className={"q-tag tabular-nums " + (!topicsActive && !subtopicsActive ? "text-q-accent/70" : "text-q-faint")}>{allTopicsTotal}</span>
              </button>
              <div className="flex flex-col">
                {topics.map((t) => {
                  const on = filters.topics.includes(t);
                  const n = topicCounts.get(t) ?? 0;
                  const subs = subtopicsByTopic.get(t) ?? [];
                  const subsOn = subs.filter((s) => filters.subtopics.includes(s));
                  return (
                    <div key={t}>
                      <button
                        onClick={() => toggleTopic(t)}
                        aria-pressed={on}
                        aria-expanded={on && subs.length > 0}
                        className={"group flex items-center justify-between gap-3 px-2 py-[5px] rounded-md text-left transition-colors w-full " + (
                          on ? "bg-q-accentsoft text-q-ink" : "text-q-muted hover:text-q-ink hover:bg-q-panel2"
                        )}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className={"w-[15px] h-[15px] shrink-0 rounded-[4px] border flex items-center justify-center transition-colors " + (
                            on ? "bg-q-accent border-q-accent text-q-accentfg" : "border-q-line-strong bg-q-panel group-hover:border-q-muted"
                          )}>
                            {on && (
                              <svg className="q-check-pop" width="8" height="8" viewBox="0 0 8 8" fill="none">
                                <path d="M1.5 4.2L3.2 5.9L6.6 2.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                              </svg>
                            )}
                          </span>
                          <span className="text-[12px] truncate transition-transform duration-150 group-hover:translate-x-[1px]">{t}</span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {subsOn.length > 0 && (
                            <span className="q-tag text-q-accent">{subsOn.length}</span>
                          )}
                          <span className={"q-tag tabular-nums shrink-0 " + (on ? "text-q-ink" : "text-q-faint")}>{n}</span>
                        </span>
                      </button>
                      {/* drill-down: sub-topics of a selected topic — the tree
                          children inherit the rail's indent so the hierarchy
                          reads at a glance */}
                      {on && subs.length > 0 && (
                        <div className="ml-[22px] pl-2.5 border-l border-q-line/80 flex flex-col pb-0.5">
                          {subs.map((s) => {
                            const sOn = filters.subtopics.includes(s);
                            const sn = subtopicCounts.get(s) ?? 0;
                            return (
                              <button
                                key={s}
                                onClick={() => toggleSubtopic(s)}
                                aria-pressed={sOn}
                                title={s}
                                className={"flex items-center justify-between gap-3 px-2 py-[4px] rounded-md text-left transition-colors " + (
                                  sOn ? "bg-q-accentsoft text-q-ink" : "text-q-faint hover:text-q-ink hover:bg-q-panel2"
                                )}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span className={"w-[12px] h-[12px] shrink-0 rounded-[3px] border flex items-center justify-center transition-colors " + (
                                    sOn ? "bg-q-accent border-q-accent text-q-accentfg" : "border-q-line-strong bg-q-panel"
                                  )}>
                                    {sOn && (
                                      <svg className="q-check-pop" width="7" height="7" viewBox="0 0 8 8" fill="none">
                                        <path d="M1.5 4.2L3.2 5.9L6.6 2.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                                      </svg>
                                    )}
                                  </span>
                                  <span className="text-[11.5px] truncate">{s}</span>
                                </span>
                                <span className={"q-tag tabular-nums shrink-0 " + (sOn ? "text-q-ink" : "text-q-faint")}>{sn}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mb-4">
              <SectionLabel right={diffActive ? <span className="q-tag text-q-accent">filtered</span> : undefined}>
                Difficulty
              </SectionLabel>
              <div className="grid grid-cols-2 rounded-md border border-q-line overflow-hidden">
                <button
                  onClick={() => filters.difficulty.forEach(toggleDifficulty)}
                  aria-pressed={!diffActive}
                  className={"min-h-[42px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors " +
                    cellBorders(0, 2, 4) + " border-q-line " + cellState(!diffActive)}
                >
                  <span>ALL</span>
                  <span className={"q-tag font-normal " + (!diffActive ? "text-q-accent/70" : "text-q-faint")}>{(diffCounts.get("easy") ?? 0) + (diffCounts.get("medium") ?? 0) + (diffCounts.get("hard") ?? 0)}</span>
                </button>
                {DIFFS.map((d, i) => {
                  const on = filters.difficulty.includes(d.key);
                  return (
                    <button
                      key={d.key}
                      onClick={() => toggleDifficulty(d.key)}
                      aria-pressed={on}
                      className={"min-h-[42px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors " +
                        cellBorders(i + 1, 2, 4) + " border-q-line " + cellState(on)}
                      title={`${d.label} — ${diffCounts.get(d.key) ?? 0} questions`}
                    >
                      <span>{d.label.toUpperCase()}</span>
                      <span className={"q-tag font-normal " + (on ? "text-q-accent/70" : "text-q-faint")}>{diffCounts.get(d.key) ?? 0}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <SectionLabel right={typeActive ? <span className="q-tag text-q-accent">filtered</span> : undefined}>
                Question type
              </SectionLabel>
              <div className="grid grid-cols-3 rounded-md border border-q-line overflow-hidden">
                {[
                  { key: "both", label: "Both", count: (typeCounts.get("mcq") ?? 0) + (typeCounts.get("written") ?? 0) },
                  { key: "mcq", label: "MCQ", count: typeCounts.get("mcq") ?? 0 },
                  { key: "written", label: "Written", count: typeCounts.get("written") ?? 0 },
                ].map((option, i) => {
                  const on = option.key === "both" ? !typeActive : filters.types.length === 1 && filters.types[0] === option.key;
                  return (
                    <button
                      key={option.key}
                      onClick={() => option.key === "both" ? clearTypes() : setTypes([option.key as QType])}
                      aria-pressed={on}
                      className={"h-[38px] flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium transition-colors " +
                        cellBorders(i, 3, 3) + " border-q-line " + cellState(on)}
                    >
                      <span>{option.label}</span>
                      <span className={"q-tag font-normal " + (on ? "text-q-accent/70" : "text-q-faint")}>{option.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Question KIND — an independent dimension (what the question asks
                the student to do), deliberately separate from the topic /
                sub-topic tree. Multi-label: one question can be several kinds,
                so counts overlap and a picked kind matches any question that
                carries it. */}
            <div className="mt-4">
              <SectionLabel right={kindsActive ? <span className="q-tag text-q-accent">{filters.kinds.length} on</span> : undefined}>
                Question kind
              </SectionLabel>
              <div className="grid grid-cols-2 rounded-md border border-q-line overflow-hidden">
                <button
                  onClick={clearKinds}
                  aria-pressed={!kindsActive}
                  className={"col-span-2 flex items-center justify-between gap-1.5 px-2.5 h-[30px] text-[11.5px] font-medium transition-colors border-b border-q-line " + cellState(!kindsActive)}
                >
                  <span>Any</span>
                  <span className={"q-tag font-normal " + (!kindsActive ? "text-q-accent/70" : "text-q-faint")}>
                    {QKINDS.reduce((total, k) => total + (kindCounts.get(k.key) ?? 0), 0)}
                  </span>
                </button>
                {QKINDS.map((k, i) => {
                  const on = filters.kinds.includes(k.key);
                  return (
                    <button
                      key={k.key}
                      onClick={() => toggleKind(k.key)}
                      aria-pressed={on}
                      title={k.hint}
                      className={"flex items-center justify-between gap-1.5 px-2.5 h-[30px] text-[11.5px] transition-colors " +
                        cellBorders(i, 2, QKINDS.length) + " border-q-line " + cellState(on)}
                    >
                      <span className="truncate">{k.label}</span>
                      <span className={"q-tag font-normal shrink-0 " + (on ? "text-q-accent/70" : "text-q-faint")}>{kindCounts.get(k.key) ?? 0}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Compose — the shuffle engine's controls. Collapsed by default:
              the paper target above carries the size, the summary carries the
              strategy so the rail stays calm, and the settings open only when
              the user wants them. */}
          <details className="group py-3.5 border-b border-q-line">
            <summary className="cursor-pointer list-none -mx-2 px-2 py-1.5 rounded-xl flex items-center justify-between gap-3 hover:bg-q-panel2/70 transition-colors">
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-[12.5px] font-semibold text-q-ink">
                  <span className="grid place-items-center w-[22px] h-[22px] rounded-md bg-q-accentsoft text-q-accent shrink-0">
                    <Wand2 size={12} />
                  </span>
                  Compose the paper
                </span>
                <span className="block q-tag text-q-faint mt-1 ml-[30px]">{STRATEGIES.find((s) => s.key === strategy)?.label}</span>
              </span>
              <span className="grid place-items-center w-6 h-6 rounded-full border border-q-line text-q-muted text-[14px] leading-none transition-all duration-200 group-open:rotate-45 group-open:bg-q-accent group-open:text-q-accentfg group-open:border-transparent shrink-0">+</span>
            </summary>
            <div className="pt-3">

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
            </div>
          </details>

          {/* ── Paper studio — the paper itself, extensively: typography,
              front page, modules, institution, end matter, accent. Lives in
              a collapsible group so the builder stays calm by default; the
              Customize action opens AND reveals it. ── */}
          <details id="paper-studio" className="group py-3.5 border-b border-q-line">
            <summary className="cursor-pointer list-none -mx-2 px-2 py-1.5 rounded-xl flex items-center justify-between gap-3 hover:bg-q-panel2/70 transition-colors">
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-[12.5px] font-semibold text-q-ink">
                  <span className="grid place-items-center w-[22px] h-[22px] rounded-md bg-q-accentsoft text-q-accent shrink-0">
                    <Paintbrush size={12} />
                  </span>
                  Paper studio
                </span>
                <span className="block q-tag text-q-faint mt-1 ml-[30px]">Fonts, front page, modules, accents</span>
              </span>
              <span className="grid place-items-center w-6 h-6 rounded-full border border-q-line text-q-muted text-[14px] leading-none transition-all duration-200 group-open:rotate-45 group-open:bg-q-accent group-open:text-q-accentfg group-open:border-transparent shrink-0">+</span>
            </summary>
            <div className="pt-3 flex flex-col gap-4">
              {/* typography */}
              <div>
                <StudioLabel>Typography</StudioLabel>
                <Seg3
                  value={ps.fontFace}
                  onChange={(v) => setSetting("fontFace", v as PaperFontFace)}
                  options={[
                    { key: "serif", label: "Serif", hint: "Times-style — the authentic exam face" },
                    { key: "sans", label: "Sans", hint: "Arial-style — plain and contemporary" },
                    { key: "carlito", label: "Modern", hint: "Calibri-style — soft modern face" },
                  ]}
                />
                <div className="q-tag text-q-faint mt-1.5">Body text of the question paper.</div>
              </div>

              {/* front page */}
              <div>
                <StudioLabel>Front page</StudioLabel>
                <Seg3
                  value={ps.coverStyle}
                  onChange={(v) => setSetting("coverStyle", v as CoverStyle)}
                  options={[
                    { key: "replica", label: "Exam style", hint: "The full Edexcel-style cover with candidate boxes" },
                    { key: "clean", label: "Clean", hint: "A minimal title page — institution, title, meta" },
                    { key: "none", label: "None", hint: "Open straight on question 1" },
                  ]}
                />
                {ps.coverStyle !== "none" && (
                  <div className="mt-2.5 flex flex-col gap-2.5">
                    <StudioInput
                      label="Cover title override"
                      value={ps.coverTitle}
                      placeholder="Blank = the paper's own title"
                      onChange={(v) => setSetting("coverTitle", v)}
                    />
                    <StudioInput
                      label="Date line"
                      value={ps.coverDate}
                      placeholder="e.g. Mock examination · March 2026"
                      onChange={(v) => setSetting("coverDate", v)}
                    />
                  </div>
                )}
              </div>

              {/* modules */}
              <div>
                <StudioLabel>Paper modules</StudioLabel>
                <StudioToggle
                  label="Formula sheet"
                  hint="List of data, formulae and relationships at the end"
                  on={ps.formulaSheet}
                  onChange={(v) => setSetting("formulaSheet", v)}
                />
                <StudioToggle
                  label="Exam furniture"
                  hint="Barcodes, scanner strips, crop marks, publication codes"
                  on={ps.examChrome}
                  onChange={(v) => setSetting("examChrome", v)}
                />
                <StudioToggle
                  label="Section totals"
                  hint="“TOTAL FOR SECTION / PAPER” closure rows"
                  on={ps.sectionTotals}
                  onChange={(v) => setSetting("sectionTotals", v)}
                />
              </div>

              {/* institution */}
              <div>
                <StudioLabel>Institution</StudioLabel>
                <div className="flex flex-col gap-2.5">
                  <StudioInput
                    label="Name"
                    value={orgName}
                    placeholder="Blank = nothing prints"
                    onChange={(v) => setOrgName(v)}
                  />
                  <StudioInput
                    label="Sub-line"
                    value={ps.orgSub}
                    placeholder="e.g. Department of Physics · mock exams"
                    onChange={(v) => setSetting("orgSub", v)}
                  />
                  <StudioInput
                    label="Watermark"
                    value={watermark}
                    placeholder="Stamped diagonally on every page"
                    onChange={(v) => setWatermark(v)}
                  />
                </div>
              </div>

              {/* end matter */}
              <div>
                <StudioLabel>End matter</StudioLabel>
                <Seg3
                  value={String(ps.extraPages)}
                  onChange={(v) => setSetting("extraPages", (Number(v) || 0) as 0 | 1 | 2)}
                  options={[
                    { key: "0", label: "None", hint: "No extra pages" },
                    { key: "1", label: "1 page", hint: "One extra working page at the end" },
                    { key: "2", label: "2 pages", hint: "Two extra working pages at the end" },
                  ]}
                />
                <div className="q-tag text-q-faint mt-1.5">Additional space for working, before the formula sheet.</div>
              </div>

              {/* accent */}
              <div>
                <StudioLabel>Accent</StudioLabel>
                <div className="flex items-center gap-2">
                  {(Object.keys(PAPER_ACCENTS) as PaperAccent[]).map((key) => {
                    const a = PAPER_ACCENTS[key];
                    const on = ps.accent === key;
                    return (
                      <button
                        key={key}
                        onClick={() => setSetting("accent", key)}
                        title={a.label}
                        aria-pressed={on}
                        aria-label={a.label}
                        className={`w-7 h-7 rounded-full border-2 transition-all ${
                          on ? "border-q-ink scale-110" : "border-transparent hover:scale-105"
                        }`}
                        style={{ background: a.hex, boxShadow: on ? "0 0 0 2px var(--panel, #fff), 0 0 0 3.5px " + a.hex : undefined }}
                      />
                    );
                  })}
                  <span className="q-tag text-q-faint ml-1">{PAPER_ACCENTS[ps.accent].label}</span>
                </div>
                <div className="q-tag text-q-faint mt-1.5">Cover rules, chips and headings — body text stays black.</div>
              </div>

              {/* reset */}
              <div className="flex items-center justify-between pt-1">
                <span className="q-tag text-q-faint">Everything applies to the live paper and the export.</span>
                <button
                  onClick={resetPaperSettings}
                  disabled={JSON.stringify(ps) === JSON.stringify(DEFAULT_PAPER_SETTINGS)}
                  title="Back to the authentic exam paper"
                  className="q-tag text-q-muted hover:text-q-ink disabled:opacity-35 disabled:pointer-events-none transition-colors shrink-0"
                >
                  Reset
                </button>
              </div>
            </div>
          </details>
        </div>

        <div className="sticky bottom-0 z-20 mt-auto px-3.5 pt-3 pb-3.5 border-t border-q-line bg-q-panel/95 backdrop-blur-sm">
          <button
            onClick={shuffle}
            disabled={!pool.length}
            className="q-cta group relative w-full flex items-center justify-center gap-2 h-10 rounded-lg bg-q-accent text-q-accentfg font-semibold text-[13px] transition-all duration-200 disabled:opacity-40 disabled:cursor-default q-shadow-sm overflow-hidden active:scale-[0.98]"
          >
            <span aria-hidden className="q-shine" />
            <Shuffle size={15} className="transition-transform duration-300 group-hover:rotate-[18deg] group-hover:scale-110" />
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
  const activeCount =
    filters.topics.length + filters.subtopics.length + filters.difficulty.length +
    filters.types.length + filters.kinds.length + filters.sessions.length;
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
