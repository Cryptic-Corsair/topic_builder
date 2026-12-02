"use client";

/**
 * QuestionBank — the pickable list of every question matching the current
 * filters. Questions are grouped by exam session so the bank stays scannable.
 * The question renderer and draft-selection handlers remain shared with the
 * existing workspace.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuanta, matches } from "@/lib/store";
import type { Question } from "@/lib/types";
import { QuestionBody } from "@/components/quanta/slot-card";
import { Check, Library, ListChecks, PenLine, Search, X, ChevronDown, ChevronRight, Folder } from "lucide-react";

const MONTH_ABBR: Record<string, string> = {
  January: "Jan",
  February: "Feb",
  March: "Mar",
  May: "May",
  June: "Jun",
  October: "Oct",
  November: "Nov",
};

const MONTH_ORDER: Record<string, number> = {
  January: 1,
  February: 2,
  March: 3,
  May: 5,
  June: 6,
  October: 10,
  November: 11,
};

/** How many questions to reveal within an expanded session at a time. */
const BANK_PAGE = 25;

export function shortSession(session: string): string {
  const [month, year] = session.split(" ");
  return `${MONTH_ABBR[month] ?? month} ${year ?? ""}`.trim();
}

function BankCard({
  q,
  used,
  onToggle,
}: {
  q: Question;
  used: boolean;
  onToggle: (qid: string) => void;
}) {
  const alt = `Question ${q.number}, ${q.session}`;
  return (
    <button
      onClick={() => onToggle(q.questionId)}
      title={used ? "In draft — click to remove" : "Add to draft"}
      className={`group w-full text-left px-3 py-2.5 rounded-xl border transition-all duration-150 ${
        used
          ? "border-q-accent/30 bg-q-accentsoft"
          : "border-q-line bg-q-panel hover:border-q-linestrong hover:q-shadow-sm"
      }`}
    >
      <div className="flex items-center gap-2">
        <span
          className={`q-tag px-1.5 py-0.5 rounded-md shrink-0 ${
            used ? "bg-q-accent text-white" : "bg-q-panel2 border border-q-line text-q-muted"
          }`}
        >
          Q{q.number}
        </span>
        <span className="q-tag text-q-faint truncate">{shortSession(q.session)}</span>
        <span className="flex-1" />
        <span className="q-tag text-q-muted shrink-0">{q.totalMarks} mk</span>
        {used ? (
          <span className="shrink-0 w-4 h-4 rounded-full bg-q-accent flex items-center justify-center">
            <Check size={10} className="text-white" />
          </span>
        ) : (
          <span className="shrink-0 text-q-faint/0 group-hover:text-q-faint transition-colors">
            {q.type === "mcq" ? <ListChecks size={12} /> : <PenLine size={12} />}
          </span>
        )}
      </div>
      <div className={`q-tag mt-1 truncate ${used ? "text-q-ink" : "text-q-muted"}`}>{q.topic}</div>
      <div className="mt-2 pt-2 border-t border-q-line/70">
        <QuestionBody q={q} alt={alt} compact />
      </div>
    </button>
  );
}

type SessionGroup = {
  key: string;
  label: string;
  year: number;
  monthOrder: number;
  questions: Question[];
};

function sessionGroups(questions: Question[]): SessionGroup[] {
  const groups = new Map<string, SessionGroup>();
  for (const q of questions) {
    const key = q.sessionKey || q.session;
    const existing = groups.get(key);
    if (existing) {
      existing.questions.push(q);
    } else {
      const month = q.session.split(" ")[0];
      groups.set(key, {
        key,
        label: q.session,
        year: q.year,
        monthOrder: MONTH_ORDER[month] ?? 0,
        questions: [q],
      });
    }
  }
  return [...groups.values()].sort(
    (a, b) => b.year - a.year || b.monthOrder - a.monthOrder || b.label.localeCompare(a.label),
  );
}

export function QuestionBank({ onClose, variant = "docked" }: { onClose: () => void; variant?: "docked" | "drawer" }) {
  const { questions, filters, slots, addToDraft, removeQuestion } = useQuanta();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [pinnedGroupKey, setPinnedGroupKey] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const pool = useMemo(() => questions.filter((q) => matches(q, filters)), [questions, filters]);
  const used = useMemo(() => new Set(slots.map((s) => s.qid).filter(Boolean) as string[]), [slots]);

  const list = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return pool;
    return pool.filter(
      (q) =>
        q.topic.toLowerCase().includes(needle) ||
        q.session.toLowerCase().includes(needle) ||
        String(q.number).includes(needle) ||
        String(q.totalMarks).includes(needle),
    );
  }, [pool, query]);

  const groups = useMemo(() => sessionGroups(list), [list]);

  // Search results should be immediately visible. Clearing the search returns
  // the bank to its compact, all-collapsed session overview.
  useEffect(() => {
    if (query.trim()) setExpanded(new Set(groups.map((group) => group.key)));
    else setExpanded(new Set());
    setLimits({});
  }, [query, pool, groups]);

  const onToggle = (qid: string) => {
    if (used.has(qid)) removeQuestion(qid);
    else addToDraft(qid);
  };

  const toggleGroup = (key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Track the session whose section currently crosses the top of the bank
  // viewport. A single pinned header avoids sticky elements being trapped
  // inside each individual session card.
  const updatePinnedGroup = () => {
    const root = scrollRef.current;
    if (!root) return;
    const rootTop = root.getBoundingClientRect().top;
    const sections = Array.from(root.querySelectorAll<HTMLElement>("[data-session-key]"));
    const active = sections.find((section) => {
      const rect = section.getBoundingClientRect();
      return rect.top < rootTop + 1 && rect.bottom > rootTop + 1;
    });
    setPinnedGroupKey(active?.dataset.sessionKey ?? null);
  };

  const body = (
    <>
      <div className="shrink-0 px-4 pt-4 pb-3 border-b border-q-line">
        <div className="flex items-center gap-2">
          <Library size={14} className="text-q-muted" />
          <span className="q-label">Question bank</span>
          <span className="q-tag text-q-faint">{used.size}/{pool.length} used</span>
          <span className="flex-1" />
          <button
            onClick={onClose}
            title="Close question bank"
            className="p-1.5 rounded-md text-q-faint hover:text-q-ink hover:bg-q-panel2 transition-colors"
          >
            <X size={14} />
          </button>
        </div>
        <div className="relative mt-2.5">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-q-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search topic, session, number…"
            className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-q-line bg-q-panel2 text-[12.5px] text-q-ink placeholder:text-q-faint/80 focus:outline-none focus:border-q-accent/50 transition-colors"
          />
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={updatePinnedGroup}
        className="relative flex-1 min-h-0 overflow-y-auto q-scroll px-3 py-3"
        style={{ overscrollBehavior: "contain", overflowAnchor: "none" }}
      >
        <div className="sticky top-0 z-40 h-0" aria-live="polite">
          {pinnedGroupKey && (() => {
            const pinned = groups.find((group) => group.key === pinnedGroupKey);
            if (!pinned) return null;
            const isExpanded = expanded.has(pinned.key);
            return (
              <div className="absolute inset-x-0 top-0 -mx-0.5">
                <button
                  type="button"
                  onClick={() => toggleGroup(pinned.key)}
                  aria-expanded={isExpanded}
                  className="w-full min-h-[58px] flex items-center gap-3 px-3.5 sm:px-4 text-left rounded-xl bg-q-panel border border-q-line q-shadow-sm"
                >
                  {isExpanded ? <ChevronDown size={18} className="shrink-0 text-q-muted" /> : <ChevronRight size={18} className="shrink-0 text-q-muted" />}
                  <Folder size={22} className="shrink-0 text-q-muted" fill="currentColor" strokeWidth={1.5} />
                  <span className="min-w-0 flex-1 text-[14px] font-semibold text-q-ink">{pinned.label}</span>
                  <span className="q-tag text-q-muted">{pinned.questions.length} questions</span>
                </button>
              </div>
            );
          })()}
        </div>
        {groups.length === 0 ? (
          <div className="q-tag text-q-faint text-center py-8">No questions match</div>
        ) : (
          <div className="flex flex-col">
            {groups.map((group) => {
              const isExpanded = expanded.has(group.key);
              const visibleLimit = limits[group.key] ?? BANK_PAGE;
              const visibleQuestions = group.questions.slice(0, visibleLimit);
              const sectionId = `session-${group.key.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
              return (
                <section
                  key={group.key}
                  data-session-key={group.key}
                  className="relative mb-2.5 rounded-xl border border-q-line bg-q-panel"
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.key)}
                    aria-expanded={isExpanded}
                    aria-controls={sectionId}
                    className="w-full min-h-[68px] flex items-center gap-3 px-3.5 sm:px-4 text-left rounded-xl bg-q-panel hover:bg-q-panel2/70 transition-colors duration-200 ease-out"
                  >
                    {isExpanded ? (
                      <ChevronDown size={18} className="shrink-0 text-q-muted transition-transform duration-300 ease-out" />
                    ) : (
                      <ChevronRight size={18} className="shrink-0 text-q-muted transition-transform duration-300 ease-out" />
                    )}
                    <Folder
                      size={23}
                      className="shrink-0 text-q-muted"
                      fill="currentColor"
                      strokeWidth={1.5}
                    />
                    <span className="min-w-0 flex-1 text-[14px] sm:text-[15px] font-semibold tracking-[0.025em] text-q-ink">
                      {group.label}
                    </span>
                    <span className="shrink-0 rounded-full border border-q-line bg-q-panel2 px-3 py-1.5 q-tag text-q-muted">
                      {group.questions.length} {group.questions.length === 1 ? "QUESTION" : "QUESTIONS"}
                    </span>
                  </button>

                  <div
                    id={sectionId}
                    aria-hidden={!isExpanded}
                    className="grid"
                    style={{
                      gridTemplateRows: isExpanded ? "1fr" : "0fr",
                      opacity: isExpanded ? 1 : 0,
                      transition: "grid-template-rows 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease",
                    }}
                  >
                    <div className="min-h-0 overflow-hidden">
                      <div className="bg-q-bg/35 p-2.5 flex flex-col gap-2">
                        {visibleQuestions.map((q) => (
                          <BankCard key={q.questionId} q={q} used={used.has(q.questionId)} onToggle={onToggle} />
                        ))}
                        {group.questions.length > visibleLimit && (
                          <button
                            onClick={() => setLimits((current) => ({ ...current, [group.key]: visibleLimit + BANK_PAGE }))}
                            className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg border border-dashed border-q-line text-q-muted hover:text-q-ink hover:border-q-linestrong text-[12px] transition-colors"
                          >
                            <ChevronDown size={13} />
                            Show {Math.min(BANK_PAGE, group.questions.length - visibleLimit)} more · {group.questions.length - visibleLimit} left
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </>
  );

  if (variant === "drawer") {
    return <aside className="absolute left-0 top-0 bottom-0 w-[360px] max-w-[92vw] flex flex-col bg-q-panel shadow-2xl">{body}</aside>;
  }

  return <aside className="hidden lg:flex flex-col w-[360px] xl:w-[440px] shrink-0 border-r border-q-line bg-q-panel">{body}</aside>;
}

/** Slim strip shown in place of the bank when it is closed. */
export function BankStrip({ onOpen }: { onOpen: () => void }) {
  const { questions, filters } = useQuanta();
  const pool = useMemo(() => questions.filter((q) => matches(q, filters)).length, [questions, filters]);
  return (
    <div className="hidden lg:flex flex-col w-[46px] shrink-0 border-r border-q-line bg-q-panel items-center pt-3">
      <button
        onClick={onOpen}
        title="Open question bank"
        className="p-2 rounded-lg text-q-faint hover:text-q-ink hover:bg-q-panel2 transition-colors"
      >
        <Library size={16} />
      </button>
      <button
        onClick={onOpen}
        title="Open question bank"
        className="q-label mt-2 text-q-faint hover:text-q-muted transition-colors"
        style={{ writingMode: "vertical-rl" }}
      >
        {pool} questions
      </button>
    </div>
  );
}
