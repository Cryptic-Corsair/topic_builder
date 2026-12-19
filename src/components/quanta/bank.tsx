"use client";

/**
 * QuestionBank — the pickable list of every question matching the current
 * filters. Questions are grouped by exam session so the bank stays scannable.
 * The question renderer and draft-selection handlers remain shared with the
 * existing workspace.
 */

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuanta, matches } from "@/lib/store";
import type { Filters, Question } from "@/lib/types";
import { QuestionBody } from "@/components/quanta/slot-card";
import { DraftClearButton } from "@/components/quanta/draft-pane";
import { Check, Library, ListChecks, Maximize2, PanelLeftClose, PanelLeftOpen, PenLine, PencilRuler, Search, ChevronDown, ChevronRight } from "lucide-react";
import { lockGuards } from "@/lib/lock";
import { paperMetaOf } from "@/lib/paper-meta";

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

/** QWC questions: the gutter marker ("*15") rides the first source line and
 *  the engines promote it to the number column — surface it in the card so
 *  teachers see why the printed paper shows an asterisk. */
const QWC_MARKER = /^\*\d{1,2}\s+/;
function questionIsQwc(q: Question): boolean {
  if (q.parts.some((p) => p.qwc)) return true;
  const first = q.stem?.lines?.[0] ?? q.parts[0]?.lines?.[0] ?? "";
  return QWC_MARKER.test(first);
}

/** difficulty chips — same colours the draft slot header uses */
const DIFF_DOT: Record<string, string> = {
  easy: "bg-q-green",
  medium: "bg-q-amber",
  hard: "bg-q-rose",
};
const DIFF_LABEL: Record<string, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };

/** How many questions to reveal within an expanded session at a time. */
const BANK_PAGE = 25;

export function shortSession(session: string): string {
  const [month, year] = session.split(" ");
  return `${MONTH_ABBR[month] ?? month} ${year ?? ""}`.trim();
}

const BankCard = memo(function BankCard({
  q,
  used,
  onToggle,
  showSession = false,
}: {
  q: Question;
  used: boolean;
  onToggle: (qid: string) => void;
  showSession?: boolean;
}) {
  const alt = `Question ${q.number}, ${q.session}`;
  const qwc = questionIsQwc(q);
  return (
    <button
      onClick={() => onToggle(q.questionId)}
      title={used ? "In draft — click to remove" : "Add to draft"}
      aria-pressed={used}
      className={`group relative w-full text-left pl-4 pr-3 py-3 rounded-md border transition-colors duration-150 ${
        used
          ? "border-q-accent/40 bg-q-accentsoft"
          : "border-q-line bg-q-panel hover:border-q-linestrong hover:q-shadow-sm"
      }`}
    >
      {/* selection rail — the card's state reads at a glance even when the
          list is scrolled fast */}
      <span
        aria-hidden
        className={`absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-q-accent transition-opacity duration-150 ${
          used ? "opacity-100" : "opacity-0"
        }`}
      />
      <div className="flex items-center gap-2">
        <span
          className={`q-tag px-1.5 py-0.5 rounded-md shrink-0 font-semibold tabular-nums ${
            used ? "bg-q-accent text-q-accentfg" : "bg-q-panel2 border border-q-line text-q-muted"
          }`}
        >
          Q{q.number}
        </span>
        {qwc && (
          <span
            className="q-tag shrink-0 text-q-accent border border-q-accent/30 rounded-md px-1.5 py-0.5"
            title="Asterisk question — marks quality of written communication (logical structure and sustained reasoning)"
          >
            QWC
          </span>
        )}
        <span
          className="q-tag shrink-0 text-q-muted flex items-center gap-1"
          title={q.type === "mcq" ? "Multiple choice" : "Written answer"}
        >
          {q.type === "mcq" ? <ListChecks size={11} className="text-q-faint" /> : <PenLine size={11} className="text-q-faint" />}
        </span>
        <span
          className={`text-[11.5px] truncate ${used ? "text-q-ink" : "text-q-muted"}`}
          title={q.subtopic ? `${q.topic} — ${q.subtopic}` : q.topic}
        >
          {q.subtopic ? (
            <>
              {q.topic}
              <span className="text-q-faint"> · {q.subtopic}</span>
            </>
          ) : (
            q.topic
          )}
        </span>
        <span className="flex-1" />
        {showSession && <span className="q-tag text-q-faint shrink-0">{shortSession(q.session)}</span>}
        <span
          className={`q-dot shrink-0 ${DIFF_DOT[q.difficulty] ?? "bg-q-faint"}`}
          title={`${DIFF_LABEL[q.difficulty] ?? "Difficulty"}${q.difficultyNote ? ` — ${q.difficultyNote}` : ""}`}
        />
        <span className="q-tag text-q-muted shrink-0 tabular-nums">{q.totalMarks} mark{q.totalMarks > 1 ? "s" : ""}</span>
        {used && (
          <span className="shrink-0 w-4 h-4 rounded-full bg-q-accent flex items-center justify-center">
            <Check size={10} className="text-q-accentfg" />
          </span>
        )}
      </div>
      <div className="mt-2 pt-2 border-t border-q-line/50">
        <QuestionBody q={q} alt={alt} compact />
      </div>
      {/* used cards carry the one-line affordance; unused cards stay lean —
          the whole card is the button, hover ring + title carry the hint */}
      {used && (
        <div className="mt-2.5 flex items-center justify-end">
          <span className="q-tag flex items-center gap-1 text-q-accent">
            <Check size={11} /> In draft — click to remove
          </span>
        </div>
      )}
    </button>
  );
});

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

/** Paper source — lives with the pool it scopes. A Mac-style dropdown:
 *  current source + count on the button, checkmark menu with counts,
 *  Escape / outside-click to close. Switching flows through the same
 *  store setPaper the rail pills used — logic unchanged. */
function PaperSourceMenu({ compact = false }: { compact?: boolean }) {
  const { papers, filters, setPaper, paperCounts, switching } = useQuanta();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const activeCode = filters.papers[0] ?? papers[0];
  const activeMeta = activeCode ? paperMetaOf(activeCode) : null;

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!activeMeta || papers.length === 0) return null;
  const activeCount = paperCounts[activeMeta.paperCode];

  return (
    <div ref={rootRef} className={`relative ${compact ? "w-[208px] xl:w-[232px] shrink-0" : "flex-1 min-w-0"}`}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-busy={switching}
        title={`${activeMeta.qual} · ${activeMeta.subjectDisplay} · ${activeMeta.unitLabel}`}
        className={`w-full ${compact ? "h-8" : "h-10"} px-3 rounded-lg border flex items-center gap-2 text-left transition-colors ${
          open
            ? "border-q-linestrong bg-q-panel2"
            : "border-q-line/70 bg-q-panel hover:border-q-linestrong"
        }`}
      >
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-q-ink">
          {activeMeta.fileLabel}
          <span className="text-q-faint font-normal"> · {activeMeta.unitLabel}</span>
        </span>
        {typeof activeCount === "number" && (
          <span className="shrink-0 text-[11.5px] text-q-faint tabular-nums">{activeCount}</span>
        )}
        <ChevronDown
          size={14}
          className={`shrink-0 text-q-faint transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Paper source"
          className="q-fade-in absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-xl border border-q-line bg-q-panel q-shadow-md p-1.5"
        >
          {papers.map((code) => {
            const meta = paperMetaOf(code);
            const on = code === activeMeta.paperCode;
            const count = paperCounts[code];
            return (
              <button
                key={code}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                disabled={switching}
                onClick={() => {
                  setOpen(false);
                  void setPaper(code);
                }}
                title={`${meta.qual} · ${meta.subjectDisplay} · ${meta.unitLabel}`}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors disabled:opacity-50 ${
                  on ? "bg-q-accentsoft" : "hover:bg-q-panel2"
                }`}
              >
                <span className="w-4 shrink-0 flex items-center justify-center">
                  {on && <Check size={13} className="text-q-accent" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[12.5px] ${on ? "font-semibold text-q-ink" : "font-medium text-q-ink"}`}>
                    {meta.fileLabel}
                    <span className="text-q-faint font-normal"> · {meta.unitLabel}</span>
                  </span>
                  <span className="block truncate text-[11px] text-q-faint">
                    Edexcel {meta.qual} · {meta.subjectDisplay}
                  </span>
                </span>
                {typeof count === "number" && (
                  <span className="shrink-0 text-[11.5px] text-q-faint tabular-nums">{count}</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function QuestionBank({
  onClose,
  onExpand,
  variant = "docked",
  locked = false,
  expanded = false,
  draft,
}: {
  onClose: () => void;
  /** grow into the 50/50 workstation — the paper steps aside and the bank
   *  + build split the column with NO tab switching */
  onExpand?: () => void;
  variant?: "docked" | "drawer";
  locked?: boolean;
  /** workbench widened (paper pane minimized) — grow past the fixed column */
  expanded?: boolean;
  /** the "Your paper" tab content (DraftPane) — the build editor lives here */
  draft?: React.ReactNode;
}) {
  const { questions, filters, slots, addToDraft, removeQuestion } = useQuanta();
  const [tab, setTab] = useState<"bank" | "draft">("bank");
  const [query, setQuery] = useState("");
  const [sessionsOpen, setSessionsOpen] = useState(true);
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set());
  const [limits, setLimits] = useState<Record<string, number>>({});

  /** the build half's weight — row 1 states the selection count */
  const draftCount = useMemo(() => slots.reduce((n, s) => (s.qid ? n + 1 : n), 0), [slots]);

  const pool = useMemo(() => questions.filter((q) => matches(q, filters)), [questions, filters]);
  const used = useMemo(() => new Set(slots.map((s) => s.qid).filter(Boolean) as string[]), [slots]);

  /** Folder scope — what the user can browse: every filter dimension EXCEPT
   *  the session pick and the year window. Folders stay available no matter
   *  which sessions are selected; the topic filter still applies inside them. */
  const folderPool = useMemo(() => {
    const browse: Filters = { ...filters, sessions: [], yearFrom: null, yearTo: null };
    return questions.filter((q) => matches(q, browse));
  }, [questions, filters]);

  const needle = query.trim().toLowerCase();
  const searchHit = useCallback(
    (q: Question) =>
      !needle ||
      q.topic.toLowerCase().includes(needle) ||
      (q.subtopic ?? "").toLowerCase().includes(needle) ||
      q.session.toLowerCase().includes(needle) ||
      String(q.number).includes(needle) ||
      String(q.totalMarks).includes(needle),
    [needle],
  );

  const folderList = useMemo(() => folderPool.filter(searchHit), [folderPool, searchHit]);
  const flatList = useMemo(() => pool.filter(searchHit), [pool, searchHit]);

  const groups = useMemo(() => sessionGroups(folderList), [folderList]);

  /** Flat results shown under the Sessions folder once the user narrows the
   *  exam sessions or picks topics — this mirrors exactly what Build draws from. */
  const showFlat = filters.sessions.length > 0 || filters.topics.length > 0;
  const flatLimit = limits["__flat"] ?? BANK_PAGE;
  const flatVisible = flatList.slice(0, flatLimit);

  // Search drives expansion: typing reveals every matching group; clearing the
  // search re-collapses. Plain filter changes keep the user's expansion state.
  // Render-time state adjustment (React's prop-change pattern) — no effect,
  // no cascading render between paint and the reset.
  const [syncedQuery, setSyncedQuery] = useState(query);
  const [syncedLists, setSyncedLists] = useState<[Question[], Question[]]>([folderList, flatList]);
  if (syncedQuery !== query || syncedLists[0] !== folderList || syncedLists[1] !== flatList) {
    setSyncedQuery(query);
    setSyncedLists([folderList, flatList]);
    if (query.trim()) {
      setSessionsOpen(true);
      setOpenGroups(new Set(groups.map((group) => group.key)));
    } else {
      setOpenGroups(new Set());
    }
    setLimits({});
  }

  /* stable identity for BankCard's memo: the used-set is read through a
   * ref so toggling one card re-renders only that card, not the whole bank.
   * The ref syncs in a layout effect — before paint, so a click can never
   * read a stale set (and refs are never touched during render). */
  const usedRef = useRef(used);
  useLayoutEffect(() => {
    usedRef.current = used;
  }, [used]);
  const onToggle = useCallback(
    (qid: string) => {
      if (usedRef.current.has(qid)) removeQuestion(qid);
      else addToDraft(qid);
    },
    [removeQuestion, addToDraft],
  );

  const toggleGroup = (key: string) => {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const guards = locked ? lockGuards() : {};

  /* The bank list body — shared between the compact tabbed workbench and the
   * expanded 50/50 split so both stay one code path. */
  const bankList = (
    <div
      className="flex-1 min-h-0 overflow-y-auto q-scroll px-1 pb-4"
      style={{ overscrollBehaviorY: "contain" }}
    >
      <div className={expanded ? "max-w-[720px] mx-auto w-full" : ""}>
        {groups.length === 0 && !showFlat ? (
          <div className="q-tag text-q-faint text-center py-8">No questions match</div>
        ) : (
          <div className="flex flex-col py-2">
            {/* ── parent "Sessions" folder: every exam-session folder lives here ── */}
            <section className="relative w-full px-2">
              <button
                type="button"
                onClick={() => setSessionsOpen((v) => !v)}
                aria-expanded={sessionsOpen}
                aria-controls="bank-sessions-folder"
                className="sticky top-0 z-30 self-start w-full h-11 flex items-center gap-2.5 px-3 text-left rounded-lg bg-q-panel hover:bg-q-panel2 transition-colors duration-150"
              >
                {sessionsOpen ? (
                  <ChevronDown size={15} className="shrink-0 text-q-faint transition-transform duration-300 ease-out" />
                ) : (
                  <ChevronRight size={15} className="shrink-0 text-q-faint transition-transform duration-300 ease-out" />
                )}
                <span className="min-w-0 flex-1 text-[13px] font-semibold tracking-[-0.01em] text-q-ink truncate">
                  Sessions
                </span>
                <span className="shrink-0 q-tag tabular-nums text-q-faint">
                  {groups.length} sessions · {folderList.length} questions
                </span>
              </button>

              <div
                id="bank-sessions-folder"
                aria-hidden={!sessionsOpen}
                className="grid"
                style={{
                  gridTemplateRows: sessionsOpen ? "1fr" : "0fr",
                  opacity: sessionsOpen ? 1 : 0,
                  transition: "grid-template-rows 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease",
                }}
              >
                <div className="min-h-0 overflow-hidden">
                  {/* tree guide line: folders are children of "Sessions" */}
                  <div className="ml-4 pl-1 border-l border-q-line/80 flex flex-col">
                    {groups.map((group) => {
                      const isExpanded = openGroups.has(group.key);
                      const visibleLimit = limits[group.key] ?? BANK_PAGE;
                      const visibleQuestions = group.questions.slice(0, visibleLimit);
                      const sectionId = `session-${group.key.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
                      return (
                        <section
                          key={group.key}
                          className="relative w-full px-2"
                        >
                          <button
                            type="button"
                            onClick={() => toggleGroup(group.key)}
                            aria-expanded={isExpanded}
                            aria-controls={sectionId}
                            className="sticky top-0 z-20 self-start w-full h-11 flex items-center gap-2.5 px-3 text-left rounded-lg bg-q-panel hover:bg-q-panel2 transition-colors duration-150"
                          >
                            {isExpanded ? (
                              <ChevronDown size={15} className="shrink-0 text-q-faint transition-transform duration-300 ease-out" />
                            ) : (
                              <ChevronRight size={15} className="shrink-0 text-q-faint transition-transform duration-300 ease-out" />
                            )}
                            <span className="min-w-0 flex-1 text-[13px] font-semibold tracking-[-0.01em] text-q-ink truncate">
                              {group.label}
                            </span>
                            <span className="shrink-0 q-tag tabular-nums text-q-faint">
                              {group.questions.length} questions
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
                              <div className="bg-q-panel2/45 rounded-xl mx-1 px-3 py-3 flex flex-col gap-3">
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
                </div>
              </div>
            </section>

            {/* ── flat results: the questions the current session/topic selection
                points at — exactly the pool "Shuffle & build" draws from ── */}
            {showFlat && (
              <section className="relative w-full px-2 mt-1 pt-3 border-t border-q-line/70">
                <div className="flex items-center justify-between px-1 pb-2">
                  <span className="q-label">Your selection</span>
                  <span className="q-tag text-q-faint">{flatList.length} questions</span>
                </div>
                {flatList.length === 0 ? (
                  <div className="q-tag text-q-faint text-center py-6">No questions match the selected sessions / topics</div>
                ) : (
                  <div className="bg-q-panel2/45 rounded-xl mx-1 px-3 py-3 flex flex-col gap-3">
                    {flatVisible.map((q) => (
                      <BankCard key={q.questionId} q={q} used={used.has(q.questionId)} onToggle={onToggle} showSession />
                    ))}
                    {flatList.length > flatLimit && (
                      <button
                        onClick={() => setLimits((current) => ({ ...current, ["__flat"]: flatLimit + BANK_PAGE }))}
                        className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg border border-dashed border-q-line text-q-muted hover:text-q-ink hover:border-q-linestrong text-[12px] transition-colors"
                      >
                        <ChevronDown size={13} />
                        Show {Math.min(BANK_PAGE, flatList.length - flatLimit)} more · {flatList.length - flatLimit} left
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );

  /* ── EXPANDED: the paper pane is minimized, so the workbench becomes a
   *  true two-up workstation — bank on the left, build on the right, 50/50,
   *  NO tab switching. The build section reads as TWO navbar rows: row 1
   *  (the shared toolbar) states the draft's weight — how many questions
   *  are selected — and one delete icon, nothing else; row 2 (inside the
   *  build half) is the "Your paper" folder row, same proportions as the
   *  Sessions folder header, holding the shuffle. ── */
  if (expanded) {
    return (
      <aside
        {...guards}
        className="hidden lg:flex h-full min-h-0 flex-col flex-1 min-w-0 border-r border-q-line bg-q-panel"
      >
        {/* uniform toolbar — one row across the whole expanded workbench */}
        <div className="shrink-0 h-12 flex items-center gap-2.5 px-3 border-b border-q-line bg-q-panel">
          {/* bank cluster */}
          <div className="flex items-center gap-2 shrink-0">
            <Library size={14} className="text-q-faint" />
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-q-ink">Question bank</span>
            <span className="q-tag text-q-faint tabular-nums">{pool.length}</span>
          </div>
          <PaperSourceMenu compact />
          <div className="relative w-[170px] xl:w-[220px] shrink-0">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-q-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search topic, session, number…"
              className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-q-line bg-q-panel text-[12px] text-q-ink placeholder:text-q-faint/80 focus:outline-none focus:border-q-accent/50 transition-colors"
            />
          </div>
          <span aria-hidden className="w-px h-5 bg-q-line shrink-0" />
          {/* build cluster, row 1 — the draft's weight and one destructive
              icon, NOTHING else: the count states what is selected, the
              icon clears it (⌘Z restores). The section itself is named by
              the "Your paper" folder row below the toolbar. */}
          <div className="flex items-center gap-1.5 min-w-0 flex-1 justify-end">
            <span className="q-tag text-q-muted whitespace-nowrap shrink-0">
              <span
                key={draftCount}
                className="q-pop inline-block text-[13px] font-semibold text-q-ink"
              >
                {draftCount}
              </span>{" "}
              question{draftCount === 1 ? "" : "s"} selected
            </span>
            <DraftClearButton />
          </div>
          <span aria-hidden className="w-px h-5 bg-q-line shrink-0" />
          <button
            onClick={onClose}
            title="Minimize question bank — the paper takes the room"
            aria-label="Minimize question bank"
            className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-q-line bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong transition-colors shrink-0"
          >
            <PanelLeftClose size={15} />
          </button>
        </div>
        <div className="flex min-h-0 flex-1">
          {/* bank half */}
          <div className="flex flex-col min-h-0 min-w-0 flex-1 border-r border-q-line/70">{bankList}</div>
          {/* build half — visually its own place: an accent-tinted ground and
              an accent divider so the paper under construction is never
              mistaken for the bank beside it */}
          <div className="flex flex-col min-h-0 min-w-0 flex-1 bg-q-accentsoft/40 border-l-2 border-q-accent/25">{draft}</div>
        </div>
      </aside>
    );
  }

  /* ── COMPACT: bank column beside the paper — the build editor shares the
   *  column through the tab bar (there is no room for two-up here) ── */
  const body = (
    <>
      <div className="shrink-0 px-4 pt-4 pb-3.5 border-b border-q-line/60">
        {/* paper source — the pool's own dropdown, above the tabs */}
        <div className="flex items-center gap-1.5 mb-2.5">
          <PaperSourceMenu />
          {onExpand && (
            <button
              onClick={onExpand}
              title="Expand the workbench — the bank and your paper share the room 50/50"
              aria-label="Expand the workbench"
              className="h-10 w-10 inline-flex items-center justify-center rounded-lg border border-q-line/70 bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong transition-colors shrink-0"
            >
              <Maximize2 size={15} />
            </button>
          )}
          <button
            onClick={onClose}
            title="Minimize question bank — the paper takes the room"
            aria-label="Minimize question bank"
            className="h-10 w-10 inline-flex items-center justify-center rounded-lg border border-q-line/70 bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong transition-colors shrink-0"
          >
            <PanelLeftClose size={15} />
          </button>
        </div>
          {/* workstation — boxed compact grid: the bank and the paper-under-
              construction are two crisp boxes */}
        <div className="flex items-center gap-1.5">
          <div className="grid grid-cols-2 gap-1.5 flex-1 min-w-0">
            <button
              onClick={() => setTab("bank")}
              aria-pressed={tab === "bank"}
              title="Browse the question bank"
              className={`flex items-center justify-center gap-1.5 h-9 rounded-lg border text-[12.5px] font-medium transition-all min-w-0 ${
                tab === "bank" ? "q-on" : "border-q-line bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong"
              }`}
            >
              <Library size={13} className="shrink-0" />
              <span className="truncate">Bank</span>
              <span className={`q-tag shrink-0 tabular-nums ${tab === "bank" ? "text-q-accent/70" : "text-q-faint"}`}>{pool.length}</span>
            </button>
            <button
              onClick={() => setTab("draft")}
              aria-pressed={tab === "draft"}
              title="The paper under construction — reorder, replace, lock"
              className={`flex items-center justify-center gap-1.5 h-9 rounded-lg border text-[12.5px] font-medium transition-all min-w-0 ${
                tab === "draft" ? "q-on" : "border-q-line bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong"
              }`}
            >
              <PencilRuler size={13} className="shrink-0" />
              <span className="truncate">Your paper</span>
              <span
                className={`q-tag shrink-0 tabular-nums px-1.5 rounded-full ${
                  tab === "draft" ? "text-q-accent/70" : used.size > 0 ? "text-q-accent bg-q-accentsoft" : "text-q-faint"
                }`}
              >
                {used.size}
              </span>
            </button>
          </div>
        </div>
        {tab === "bank" && (
          <div className="relative mt-3.5">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-q-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search topic, session, number…"
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-q-line bg-q-panel text-[13px] text-q-ink placeholder:text-q-faint/80 focus:outline-none focus:border-q-accent/50 transition-colors"
            />
          </div>
        )}
      </div>

      {tab === "draft" && draft}

      {tab === "bank" && bankList}
    </>
  );

  if (variant === "drawer") {
    return <aside {...guards} className="absolute left-0 top-0 bottom-0 w-[400px] max-w-[94vw] min-h-0 flex flex-col bg-q-panel shadow-2xl">{body}</aside>;
  }

  /* compact docked column — the expanded 50/50 split returns earlier */
  return (
    <aside
      {...guards}
      className="hidden lg:flex h-full min-h-0 flex-col w-[340px] xl:w-[400px] 2xl:w-[440px] shrink-0 border-r border-q-line/70 bg-q-panel"
    >
      {body}
    </aside>
  );
}

/** Slim strip shown in place of the bank when it is minimized. */
export function BankStrip({ onOpen, locked = false }: { onOpen: () => void; locked?: boolean }) {
  const { questions, filters } = useQuanta();
  const pool = useMemo(() => questions.filter((q) => matches(q, filters)).length, [questions, filters]);
  const idle = locked ? "opacity-50 cursor-default" : "";
  return (
    <div className="hidden lg:flex flex-col w-[46px] shrink-0 border-r border-q-line bg-q-panel items-center pt-3">
      <button
        onClick={locked ? undefined : onOpen}
        title={locked ? "Read-only in preview" : "Expand question bank"}
        className={`p-2 rounded-lg text-q-faint hover:text-q-ink hover:bg-q-panel2 transition-colors ${idle} ${locked ? "hover:text-q-faint hover:bg-transparent" : ""}`}
      >
        <PanelLeftOpen size={16} />
      </button>
      <button
        onClick={locked ? undefined : onOpen}
        title={locked ? "Read-only in preview" : "Expand question bank"}
        className={`q-label mt-2 text-q-faint hover:text-q-muted transition-colors ${idle} ${locked ? "hover:text-q-faint" : ""}`}
        style={{ writingMode: "vertical-rl" }}
      >
        {pool} questions
      </button>
    </div>
  );
}
