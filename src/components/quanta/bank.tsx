"use client";

/**
 * QuestionBank — the pickable list of every question matching the current
 * filters. Build-mode only, docked between the filter rail and the draft.
 *
 * Click an unused question to drop it into the draft (first empty slot, or a
 * new slot at the end); click it again to take it out. A search box and the
 * same session/topic/marks data keep the list scannable — no fluff.
 */

import { useMemo, useState } from "react";
import { useQuanta, matches } from "@/lib/store";
import type { Question } from "@/lib/types";
import { Check, Library, ListChecks, PenLine, Search, X } from "lucide-react";

const MONTH_ABBR: Record<string, string> = {
  January: "Jan",
  February: "Feb",
  March: "Mar",
  May: "May",
  June: "Jun",
  October: "Oct",
  November: "Nov",
};

export function shortSession(session: string): string {
  const [month, year] = session.split(" ");
  return `${MONTH_ABBR[month] ?? month} ${year ?? ""}`.trim();
}

function BankRow({
  q,
  used,
  onToggle,
}: {
  q: Question;
  used: boolean;
  onToggle: (qid: string) => void;
}) {
  return (
    <button
      onClick={() => onToggle(q.questionId)}
      title={used ? "In draft — click to remove" : "Add to draft"}
      className={`group w-full text-left px-3 py-2 rounded-lg border transition-all duration-150 ${
        used
          ? "border-q-accent/25 bg-q-accentsoft"
          : "border-transparent hover:border-q-line hover:bg-q-panel2 bg-transparent"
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
      <div className={`text-[12px] mt-1 truncate ${used ? "text-q-ink" : "text-q-muted"}`}>{q.topic}</div>
    </button>
  );
}

export function QuestionBank({ onClose, variant = "docked" }: { onClose: () => void; variant?: "docked" | "drawer" }) {
  const { questions, filters, slots, addToDraft, removeQuestion } = useQuanta();
  const [query, setQuery] = useState("");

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

  const onToggle = (qid: string) => {
    if (used.has(qid)) removeQuestion(qid);
    else addToDraft(qid);
  };

  const body = (
    <>
      {/* header */}
      <div className="shrink-0 px-4 pt-4 pb-3 border-b border-q-line">
        <div className="flex items-center gap-2">
          <Library size={14} className="text-q-muted" />
          <span className="q-label">Question bank</span>
          <span className="q-tag text-q-faint">
            {used.size}/{pool.length} used
          </span>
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

      {/* list */}
      <div className="flex-1 min-h-0 overflow-y-auto q-scroll px-2.5 py-2.5">
        {list.length === 0 ? (
          <div className="q-tag text-q-faint text-center py-8">No questions match</div>
        ) : (
          <div className="flex flex-col gap-1">
            {list.map((q) => (
              <BankRow key={q.questionId} q={q} used={used.has(q.questionId)} onToggle={onToggle} />
            ))}
          </div>
        )}
      </div>
    </>
  );

  if (variant === "drawer") {
    // small screens: full-height overlay panel, rendered by the page inside a
    // backdrop — the bank must be reachable at every viewport, build mode only
    return <aside className="absolute left-0 top-0 bottom-0 w-[320px] max-w-[88vw] flex flex-col bg-q-panel shadow-2xl">{body}</aside>;
  }

  // ≥lg screens: docked panel between the sidebar and the draft
  return <aside className="hidden lg:flex flex-col w-[260px] xl:w-[300px] shrink-0 border-r border-q-line bg-q-panel">{body}</aside>;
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
