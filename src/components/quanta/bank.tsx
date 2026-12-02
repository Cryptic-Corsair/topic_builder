"use client";

/**
 * QuestionBank — the pickable list of every question matching the current
 * filters. Build-mode only, docked between the filter rail and the draft.
 *
 * Each row shows the question itself — text, sub-parts, MCQ options and any
 * diagrams — rendered exactly like a draft slot (via the shared QuestionBody),
 * just compact. Click a question to drop it into the draft (first empty slot,
 * or a new slot at the end); click it again to take it out. A search box and
 * the same session/topic/marks data keep the list scannable.
 *
 * The list renders progressively (25 at a time) so a 300-question bank stays
 * smooth; images lazy-load as they scroll into view.
 */

import { useEffect, useMemo, useState } from "react";
import { useQuanta, matches } from "@/lib/store";
import type { Question } from "@/lib/types";
import { QuestionBody } from "@/components/quanta/slot-card";
import { Check, Library, ListChecks, PenLine, Search, X, ChevronDown } from "lucide-react";

const MONTH_ABBR: Record<string, string> = {
  January: "Jan",
  February: "Feb",
  March: "Mar",
  May: "May",
  June: "Jun",
  October: "Oct",
  November: "Nov",
};

/** How many bank cards render before the "show more" divider appears. */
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
      className={`q-bank-card group w-full text-left px-3 py-3 rounded-xl border transition-all duration-150 ${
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

export function QuestionBank({ onClose, variant = "docked" }: { onClose: () => void; variant?: "docked" | "drawer" }) {
  const { questions, filters, slots, addToDraft, removeQuestion } = useQuanta();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(BANK_PAGE);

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

  // a new pool / search resets the progressive window
  useEffect(() => setLimit(BANK_PAGE), [pool, query]);

  const onToggle = (qid: string) => {
    if (used.has(qid)) removeQuestion(qid);
    else addToDraft(qid);
  };

  const body = (
    <>
      {/* header */}
      <div className="q-bank-header shrink-0 px-4 pt-5 pb-4 border-b border-q-line">
        <div className="flex items-center gap-2">
          <div className="flex flex-col gap-1"><span className="q-label">Browse source material</span><span className="text-[15px] font-semibold tracking-tight text-q-ink">Question bank</span></div>
          <span className="flex-1" />
          <span className="q-bank-count q-tag text-q-muted border border-q-line rounded-full px-2.5 py-1">{used.size}/{pool.length} used</span>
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
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-q-line bg-q-bg text-[12.5px] text-q-ink placeholder:text-q-faint focus:outline-none focus:border-q-accent/60 focus:ring-2 focus:ring-q-accent/10 transition-colors"
          />
        </div>
      </div>

      {/* list */}
      <div className="q-bank-list flex-1 min-h-0 overflow-y-auto q-scroll px-3 py-3">
        {list.length === 0 ? (
          <div className="q-tag text-q-faint text-center py-8">No questions match</div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {list.slice(0, limit).map((q) => (
              <BankCard key={q.questionId} q={q} used={used.has(q.questionId)} onToggle={onToggle} />
            ))}
            {list.length > limit && (
              <button
                onClick={() => setLimit((l) => l + BANK_PAGE)}
                className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg border border-dashed border-q-line text-q-muted hover:text-q-ink hover:border-q-linestrong text-[12px] transition-colors"
              >
                <ChevronDown size={13} />
                Show {Math.min(BANK_PAGE, list.length - limit)} more · {list.length - limit} left
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );

  if (variant === "drawer") {
    // small screens: full-height overlay panel, rendered by the page inside a
    // backdrop — the bank must be reachable at every viewport, build mode only
    return <aside className="absolute left-0 top-0 bottom-0 w-[360px] max-w-[92vw] flex flex-col bg-q-panel shadow-2xl">{body}</aside>;
  }

  // ≥lg screens: docked panel between the sidebar and the draft — wide enough
  // for question text and diagrams to read comfortably
  return <aside className="q-question-bank hidden lg:flex flex-col w-[clamp(320px,28vw,430px)] shrink-0 border-r border-q-line bg-q-panel">{body}</aside>;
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
