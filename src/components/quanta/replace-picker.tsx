"use client";

/**
 * ReplacePicker — the workstation's "put the question I actually want here"
 * control. Opens over the draft, scoped to one slot: topic chips (defaulting
 * to the slot question's own topic, one click to jump to any other topic),
 * a search field, and the full question card for every candidate. Picking a
 * card swaps it into the slot IN PLACE — position, neighbours and undo tape
 * all stay intact (setSlotQuestion is one commitSlots step).
 */

import { useMemo, useState } from "react";
import { useQuanta, matches } from "@/lib/store";
import type { Question } from "@/lib/types";
import { QuestionBody } from "@/components/quanta/slot-card";
import { Check, Library, ListChecks, PenLine, Search, X } from "lucide-react";
import { shortSession } from "@/components/quanta/bank";

const DIFF_DOT: Record<string, string> = {
  easy: "bg-q-green",
  medium: "bg-q-amber",
  hard: "bg-q-rose",
};
const DIFF_LABEL: Record<string, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };

const QWC_MARKER = /^\*\d{1,2}\s+/;
function questionIsQwc(q: Question): boolean {
  if (q.parts.some((p) => p.qwc)) return true;
  const first = q.stem?.lines?.[0] ?? q.parts[0]?.lines?.[0] ?? "";
  return QWC_MARKER.test(first);
}

export function ReplacePicker({
  idx,
  current,
  onPick,
  onClose,
}: {
  /** slot index being replaced (for the header copy) */
  idx: number;
  /** the question currently in the slot (null = empty slot) */
  current: Question | null;
  onPick: (qid: string) => void;
  onClose: () => void;
}) {
  const { questions, filters, slots } = useQuanta();
  const [topic, setTopic] = useState<string>(current?.topic ?? "__all");
  const [query, setQuery] = useState("");

  /** Candidates: the current filter pool, minus everything already placed in
   *  the paper (a question can't sit in two slots) and minus the question
   *  being replaced. */
  const usedElsewhere = useMemo(() => {
    const s = new Set<string>();
    slots.forEach((slot, i) => {
      if (i !== idx && slot.qid) s.add(slot.qid);
    });
    return s;
  }, [slots, idx]);

  const pool = useMemo(
    () =>
      questions.filter(
        (q) => matches(q, filters) && !usedElsewhere.has(q.questionId) && q.questionId !== current?.questionId,
      ),
    [questions, filters, usedElsewhere, current],
  );

  /** Topic chips only list topics that actually have candidates. The slot's
   *  own topic leads — it is the default and the most likely intent. */
  const topics = useMemo(() => {
    const m = new Map<string, number>();
    for (const q of pool) m.set(q.topic, (m.get(q.topic) ?? 0) + 1);
    const rest = [...m.entries()]
      .filter(([t]) => t !== current?.topic)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return current?.topic && m.has(current.topic)
      ? [[current.topic, m.get(current.topic)!] as [string, number], ...rest]
      : rest;
  }, [pool, current]);

  const needle = query.trim().toLowerCase();
  const list = useMemo(() => {
    const byTopic = topic === "__all" ? pool : pool.filter((q) => q.topic === topic);
    if (!needle) return byTopic;
    return byTopic.filter(
      (q) =>
        q.topic.toLowerCase().includes(needle) ||
        q.session.toLowerCase().includes(needle) ||
        String(q.number).includes(needle) ||
        String(q.totalMarks).includes(needle),
    );
  }, [pool, topic, needle]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 sm:p-6">
      <div className="absolute inset-0 bg-q-ink/45 q-fade-in" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Replace slot ${idx + 1}`}
        className="relative w-full max-w-[680px] max-h-[86vh] rounded-2xl border border-q-line bg-q-panel q-shadow-lg flex flex-col q-fade-in overflow-hidden"
      >
        {/* header */}
        <div className="shrink-0 px-5 pt-4 pb-3.5 border-b border-q-line">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[14.5px] font-semibold tracking-[-0.02em] text-q-ink">
                Replace question · slot {idx + 1}
              </div>
              <div className="q-tag text-q-faint mt-1 truncate">
                {current
                  ? `Currently ${current.session} · Q${current.number} · ${current.topic}`
                  : "This slot is empty — pick any question"}
              </div>
            </div>
            <button
              onClick={onClose}
              title="Close"
              className="p-2 rounded-md text-q-faint hover:text-q-ink hover:bg-q-panel2 transition-colors"
            >
              <X size={15} />
            </button>
          </div>

          {/* topic chips — the slot's own topic first, every other topic one click away */}
          <div className="flex flex-wrap gap-1.5 mt-3">
            <button
              onClick={() => setTopic("__all")}
              aria-pressed={topic === "__all"}
              className={`px-2.5 py-1 rounded-md border text-[11.5px] font-medium transition-colors ${
                topic === "__all"
                  ? "bg-q-accent text-q-accentfg border-q-accent"
                  : "border-q-line bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong"
              }`}
            >
              All topics
            </button>
            {topics.map(([t, n]) => (
              <button
                key={t}
                onClick={() => setTopic(t)}
                aria-pressed={topic === t}
                className={`px-2.5 py-1 rounded-md border text-[11.5px] font-medium transition-colors max-w-[220px] truncate ${
                  topic === t
                    ? "bg-q-accent text-q-accentfg border-q-accent"
                    : "border-q-line bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong"
                }`}
              >
                {t} · {n}
              </button>
            ))}
          </div>
        </div>

        {/* search */}
        <div className="shrink-0 px-5 py-2.5 border-b border-q-line/70">
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-q-faint" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search topic, session, number…"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-q-line bg-q-panel text-[12.5px] text-q-ink placeholder:text-q-faint/80 focus:outline-none focus:border-q-accent/50 transition-colors"
            />
          </div>
        </div>

        {/* candidates */}
        <div className="flex-1 min-h-0 overflow-y-auto q-scroll px-4 py-3" style={{ overscrollBehaviorY: "contain" }}>
          {list.length === 0 ? (
            <div className="q-tag text-q-faint text-center py-10">
              No candidates here — try “All topics” or clear the search
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {list.map((q) => (
                <button
                  key={q.questionId}
                  onClick={() => onPick(q.questionId)}
                  title={`Place in slot ${idx + 1}`}
                  className="group relative w-full text-left pl-4 pr-3 py-3 rounded-md border border-q-line bg-q-panel hover:border-q-linestrong hover:q-shadow-sm transition-colors duration-150"
                >
                  <span
                    aria-hidden
                    className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-q-accent opacity-0 group-hover:opacity-100 transition-opacity"
                  />
                  <div className="flex items-center gap-2">
                    <span className="q-tag px-1.5 py-0.5 rounded-md shrink-0 font-semibold tabular-nums bg-q-panel2 border border-q-line text-q-muted">
                      Q{q.number}
                    </span>
                    {questionIsQwc(q) && (
                      <span className="q-tag shrink-0 text-q-accent border border-q-accent/30 rounded-md px-1.5 py-0.5" title="Asterisk question — quality of written communication">
                        QWC
                      </span>
                    )}
                    <span className="q-tag shrink-0 text-q-muted flex items-center gap-1" title={q.type === "mcq" ? "Multiple choice" : "Written answer"}>
                      {q.type === "mcq" ? <ListChecks size={11} className="text-q-faint" /> : <PenLine size={11} className="text-q-faint" />}
                      {q.type === "mcq" ? "MCQ" : "Written"}
                    </span>
                    <span className="text-[11.5px] truncate text-q-muted" title={q.topic}>{q.topic}</span>
                    <span className="flex-1" />
                    <span className="q-tag text-q-faint shrink-0">{shortSession(q.session)}</span>
                    <span className={`q-dot shrink-0 ${DIFF_DOT[q.difficulty] ?? "bg-q-faint"}`} title={DIFF_LABEL[q.difficulty] ?? "Difficulty"} />
                    <span className="q-tag text-q-muted shrink-0 tabular-nums">{q.totalMarks} mark{q.totalMarks > 1 ? "s" : ""}</span>
                  </div>
                  <div className="mt-2 pt-2 border-t border-q-line/50">
                    <QuestionBody q={q} alt={`Question ${q.number}, ${q.session}`} compact />
                  </div>
                  <div className="mt-2.5 flex items-center justify-end">
                    <span className="q-tag flex items-center gap-1 text-q-faint/0 group-hover:text-q-faint transition-colors">
                      <Check size={11} /> Place here
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* footer hint */}
        <div className="shrink-0 px-5 py-2.5 border-t border-q-line/70 flex items-center gap-2">
          <Library size={12} className="text-q-faint shrink-0" />
          <span className="q-tag text-q-faint">
            Picking a card swaps it into slot {idx + 1} in place — ⌘Z takes it back
          </span>
        </div>
      </div>
    </div>
  );
}
