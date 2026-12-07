"use client";

/**
 * ReplacePicker — the workstation's "put the question I actually want here"
 * control, rebuilt round how teachers actually hunt:
 *
 *  • It takes over the workbench pane IN PLACE (never a floating modal that
 *    covers the paper) — the live paper keeps updating on the right while
 *    you browse, and Esc hands the pane straight back.
 *  • Candidates are compact rows (meta + one-line snippet) built for fast
 *    scanning; clicking a row opens that ONE question's full preview inline
 *    with an explicit "Place here" button — no more accidental swaps.
 *  • Search reaches INTO the question text (stems, parts, options), not just
 *    topic/session metadata.
 *  • Topic, marks and sort controls default to the slot's own profile: the
 *    slot's topic leads, "same marks" is one click, and best-match ordering
 *    puts look-alikes first.
 *  • Keyboard: Esc closes, ↑/↓ walk the rows, Enter places the selected row.
 *
 * Picking swaps into the slot IN PLACE — position, neighbours and the undo
 * tape all stay intact (setSlotQuestion is one commitSlots step).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuanta, matches } from "@/lib/store";
import type { Question } from "@/lib/types";
import { QuestionBody } from "@/components/quanta/slot-card";
import {
  Check, ChevronDown, ListChecks, PenLine, Search, X,
} from "lucide-react";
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

/** first meaningful line of the question — the scanning snippet */
function firstLine(q: Question): string {
  const l =
    q.stem?.lines?.find((s) => s.trim()) ??
    q.parts?.find((p) => p.lines?.some((s) => s.trim()))?.lines?.find((s) => s.trim()) ??
    "";
  return l.replace(QWC_MARKER, "").trim();
}

/** full searchable text of a question — stems, parts, subparts and options */
function questionText(q: Question): string {
  const bits: string[] = [q.topic, q.session, String(q.number), String(q.totalMarks), q.specArea];
  bits.push(...(q.stem?.lines ?? []));
  for (const p of q.parts ?? []) {
    bits.push(...(p.lines ?? []));
    for (const sp of p.subparts ?? []) bits.push(...(sp.lines ?? []));
  }
  for (const o of q.options ?? []) bits.push(o.text);
  return bits.join(" ").toLowerCase();
}

const MONTH_ORDER: Record<string, number> = {
  January: 1, February: 2, March: 3, May: 5, June: 6, October: 10, November: 11,
};

type MarksFilter = "any" | "eq" | "le" | "ge";
type SortKey = "match" | "new" | "marksUp" | "marksDown";

const selectCls =
  "h-9 min-w-0 rounded-lg border border-q-line bg-q-panel text-[12px] text-q-ink px-2 focus:outline-none focus:border-q-accent/50 transition-colors cursor-pointer";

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
  const [marks, setMarks] = useState<MarksFilter>("any");
  const [sort, setSort] = useState<SortKey>("match");
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());

  /* Text search DOMINATES the topic filter: typing widens the topic to "All
   * topics" automatically (a silent zero-result trap otherwise — the words
   * the user types usually name another topic). Clearing the search restores
   * the topic they were browsing, unless they picked one while searching. */
  const preSearchTopic = useRef<string | null>(null);
  const needleLive = query.trim().toLowerCase();
  useEffect(() => {
    if (needleLive) {
      if (preSearchTopic.current === null) preSearchTopic.current = topic;
      setTopic("__all");
    } else if (preSearchTopic.current !== null) {
      if (topic === "__all") setTopic(preSearchTopic.current);
      preSearchTopic.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needleLive]);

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

  /* searchable text per candidate — computed once per pool change */
  const textOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const q of pool) m.set(q.questionId, questionText(q));
    return m;
  }, [pool]);

  /** Topic options — the slot's own topic leads when it has candidates. */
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

  const needle = needleLive;

  /* The slot's topic leads the filter — but only while it still has
   * candidates. A slot whose topic names zero pool questions (its only
   * question is the one being replaced; or the draft survived a paper
   * switch) must fall back to "All topics": a select value outside its own
   * option list would filter to an empty list while DISPLAYING "All
   * topics" — a silent zero-result trap with a misleading hint. The
   * "Best match" ordering still puts same-topic candidates first. */
  const effTopic = topic === "__all" || topics.some(([t]) => t === topic) ? topic : "__all";

  const list = useMemo(() => {
    let out = pool;
    if (effTopic !== "__all") out = out.filter((q) => q.topic === effTopic);
    if (marks !== "any" && current) {
      out = out.filter((q) =>
        marks === "eq" ? q.totalMarks === current.totalMarks
        : marks === "le" ? q.totalMarks <= current.totalMarks
        : q.totalMarks >= current.totalMarks,
      );
    }
    if (needle) {
      out = out.filter((q) => (textOf.get(q.questionId) ?? "").includes(needle));
    }
    const month = (q: Question) => MONTH_ORDER[q.session.split(" ")[0]] ?? 0;
    const sorted = [...out];
    switch (sort) {
      case "match":
        sorted.sort((a, b) => {
          const ta = a.topic === current?.topic ? 0 : 1;
          const tb = b.topic === current?.topic ? 0 : 1;
          if (ta !== tb) return ta - tb;
          const ma = current ? Math.abs(a.totalMarks - current.totalMarks) : 0;
          const mb = current ? Math.abs(b.totalMarks - current.totalMarks) : 0;
          if (ma !== mb) return ma - mb;
          return b.year - a.year || month(b) - month(a);
        });
        break;
      case "new":
        sorted.sort((a, b) => b.year - a.year || month(b) - month(a));
        break;
      case "marksUp":
        sorted.sort((a, b) => a.totalMarks - b.totalMarks || b.year - a.year);
        break;
      case "marksDown":
        sorted.sort((a, b) => b.totalMarks - a.totalMarks || b.year - a.year);
        break;
    }
    return sorted;
  }, [pool, effTopic, marks, needle, sort, current, textOf]);

  /* keyboard: Esc closes, arrows walk, Enter places the selected row */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!list.length) return;
        const at = sel ? list.findIndex((q) => q.questionId === sel) : -1;
        const next =
          e.key === "ArrowDown"
            ? Math.min(list.length - 1, at < 0 ? 0 : at + 1)
            : Math.max(0, at < 0 ? 0 : at - 1);
        const id = list[next]?.questionId ?? null;
        setSel(id);
        if (id) rowRefs.current.get(id)?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (e.key === "Enter" && sel) {
        e.preventDefault();
        onPick(sel);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [list, sel, onPick, onClose]);

  /* a selected row that falls out of the filter is no longer selectable */
  useEffect(() => {
    if (sel && !list.some((q) => q.questionId === sel)) setSel(null);
  }, [list, sel]);

  const marksOptions: Array<{ key: MarksFilter; label: string }> = current
    ? [
        { key: "any", label: "Any marks" },
        { key: "eq", label: `Same (${current.totalMarks})` },
        { key: "le", label: `≤ ${current.totalMarks}` },
        { key: "ge", label: `≥ ${current.totalMarks}` },
      ]
    : [{ key: "any", label: "Any marks" }];

  const sortOptions: Array<{ key: SortKey; label: string }> = [
    { key: "match", label: "Best match" },
    { key: "new", label: "Newest first" },
    { key: "marksUp", label: "Marks ↑" },
    { key: "marksDown", label: "Marks ↓" },
  ];

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={`Replace slot ${idx + 1}`}
      className="absolute inset-0 z-20 flex flex-col bg-q-panel q-fade-in"
    >
      {/* header — what is being swapped out, one Esc away from the draft */}
      <div className="shrink-0 px-4 pt-3.5 pb-3 border-b border-q-line">
        <div className="flex items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold tracking-[-0.02em] text-q-ink">
              Replace question · slot {idx + 1}
            </div>
            <div className="q-tag text-q-faint mt-0.5 truncate">
              {current
                ? `Now: ${shortSession(current.session)} · Q${current.number} · ${current.topic} · ${current.totalMarks} mark${current.totalMarks > 1 ? "s" : ""}`
                : "This slot is empty — pick any question"}
            </div>
          </div>
          <button
            onClick={onClose}
            title="Back to the draft (Esc)"
            className="p-2 rounded-md text-q-faint hover:text-q-ink hover:bg-q-panel2 transition-colors shrink-0"
          >
            <X size={15} />
          </button>
        </div>

        {/* search — reaches into the question text itself */}
        <div className="relative mt-3">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-q-faint" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the question text — “upthrust”, “resultant”, any topic…"
            className="w-full h-10 pl-9 pr-3 rounded-xl border border-q-line bg-q-panel text-[12.5px] text-q-ink placeholder:text-q-faint/80 focus:outline-none focus:border-q-accent/50 transition-colors"
          />
        </div>

        {/* topic / marks / sort — one compact row, defaults serve the slot */}
        <div className="flex gap-1.5 mt-2">
          <select
            value={effTopic}
            onChange={(e) => setTopic(e.target.value)}
            aria-label="Topic"
            className={`${selectCls} flex-[2] truncate`}
          >
            <option value="__all">All topics</option>
            {topics.map(([t, n]) => (
              <option key={t} value={t}>
                {t === current?.topic ? `${t} · ${n} (this topic)` : `${t} · ${n}`}
              </option>
            ))}
          </select>
          <select
            value={marks}
            onChange={(e) => setMarks(e.target.value as MarksFilter)}
            aria-label="Marks"
            className={`${selectCls} flex-1`}
          >
            {marksOptions.map((o) => (
              <option key={o.key} value={o.key}>{o.label}</option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            aria-label="Sort"
            className={`${selectCls} flex-1`}
          >
            {sortOptions.map((o) => (
              <option key={o.key} value={o.key}>{o.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* candidates — compact rows; one opens its full preview at a time */}
      <div className="flex-1 min-h-0 overflow-y-auto q-scroll px-3 py-2.5" style={{ overscrollBehaviorY: "contain" }}>
        {list.length === 0 ? (
          <div className="q-tag text-q-faint text-center py-10 leading-relaxed">
            Nothing matches here.
            <br />
            Try “All topics”, a looser marks filter, or clear the search.
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {list.map((q) => {
              const open = sel === q.questionId;
              return (
                <div
                  key={q.questionId}
                  ref={(el) => {
                    if (el) rowRefs.current.set(q.questionId, el);
                    else rowRefs.current.delete(q.questionId);
                  }}
                  className={`rounded-lg border transition-colors duration-150 ${
                    open
                      ? "border-q-accent/45 bg-q-accentsoft/50 q-shadow-sm"
                      : "border-q-line bg-q-panel hover:border-q-linestrong"
                  }`}
                >
                  <button
                    onClick={() => setSel(open ? null : q.questionId)}
                    title={open ? "Collapse preview" : `Preview — ${q.topic}, ${q.session} Q${q.number}`}
                    className="w-full text-left px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="q-tag px-1.5 py-0.5 rounded-md shrink-0 font-semibold tabular-nums bg-q-panel2 border border-q-line text-q-muted">
                        Q{q.number}
                      </span>
                      {questionIsQwc(q) && (
                        <span
                          className="q-tag shrink-0 text-q-accent border border-q-accent/30 rounded-md px-1.5 py-0.5"
                          title="Asterisk question — quality of written communication"
                        >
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
                      <ChevronDown size={13} className={`shrink-0 text-q-faint transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
                    </div>
                    <div className={`mt-1.5 text-[12px] leading-snug truncate ${open ? "text-q-ink" : "text-q-muted"}`}>
                      {firstLine(q) || "(figure question — open the preview)"}
                    </div>
                  </button>

                  {open && (
                    <div className="px-3 pb-3">
                      <div className="border-t border-q-line/60 pt-2.5">
                        <div className="max-h-[46vh] overflow-y-auto q-scroll rounded-md bg-q-panel px-1 py-1">
                          <QuestionBody q={q} alt={`Question ${q.number}, ${q.session}`} />
                        </div>
                        <button
                          onClick={() => onPick(q.questionId)}
                          title={`Swap slot ${idx + 1} to ${q.session} Q${q.number} (⌘Z takes it back)`}
                          className="mt-2.5 w-full h-9 flex items-center justify-center gap-1.5 rounded-md bg-q-accent hover:bg-q-accentstrong text-q-accentfg text-[12.5px] font-medium transition-colors"
                        >
                          <Check size={14} />
                          Place here — slot {idx + 1}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

    </div>
  );
}
