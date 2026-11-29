"use client";

import { useState } from "react";
import type { Question, Slot } from "@/lib/types";
import { Pin, PinOff, RefreshCw, X, Eye, EyeOff, GripVertical, Plus } from "lucide-react";

const DIFF_DOT: Record<string, string> = {
  easy: "bg-q-green",
  medium: "bg-q-amber",
  hard: "bg-q-rose",
};

/** Renders extracted text with ^{sup} and _{sub} markers. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const parts: React.ReactNode[] = [];
  const re = /(\^\{([^}]*)\})|(_\{([^}]*)\})/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(<span key={k++}>{text.slice(last, m.index)}</span>);
    if (m[2] !== undefined) parts.push(<sup key={k++} className="text-[0.68em]">{m[2]}</sup>);
    else if (m[4] !== undefined) parts.push(<sub key={k++} className="text-[0.68em]">{m[4]}</sub>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(<span key={k++}>{text.slice(last)}</span>);
  return <span className={className}>{parts}</span>;
}

interface SlotCardProps {
  displayNum: number;
  q: Question | null;
  slot: Slot;
  swappable: boolean;
  onSwap: () => void;
  onLock: () => void;
  onRemove: () => void;
  onFill: () => void;
  dragHandle?: React.ReactNode;
}

export function SlotCard({ displayNum, q, slot, swappable, onSwap, onLock, onRemove, onFill, dragHandle }: SlotCardProps) {
  const [showMs, setShowMs] = useState(false);

  if (!q) {
    return (
      <div className="q-swap-in rounded-xl border border-dashed border-q-line-strong/70 bg-white/[0.015] px-5 py-6 flex items-center justify-between">
        <div className="flex items-center gap-3 text-q-faint">
          <span className="q-tag border border-q-line rounded px-1.5 py-0.5">{displayNum}</span>
          <span className="text-[12.5px]">Empty slot — pick a replacement</span>
        </div>
        {swappable && (
          <button onClick={onFill} className="flex items-center gap-1.5 q-tag text-q-teal hover:text-q-ink transition-colors">
            <Plus size={12} /> fill
          </button>
        )}
      </div>
    );
  }

  const marks = q.totalMarks;

  return (
    <div className="q-swap-in group relative rounded-xl bg-q-panel/80 border border-q-line hover:border-q-linestrong transition-colors">
      {/* header row */}
      <div className="flex items-center gap-2 px-4 pt-3 pb-2.5 border-b border-q-line/70">
        {dragHandle && (
          <div className="text-q-faint/70 hover:text-q-muted cursor-grab active:cursor-grabbing touch-none" {...(dragHandle.props ?? {})}>
            <GripVertical size={15} />
          </div>
        )}
        <span
          className="q-tag border border-q-line-strong rounded px-1.5 py-0.5 text-q-ink bg-white/[0.03]"
          style={{ fontFamily: "var(--font-jbmono)" }}
        >
          {displayNum}
        </span>
        <span className="q-tag text-q-faint">{q.session}</span>
        <span className="q-tag text-q-faint">·</span>
        <span className="q-tag text-q-faint">Q{q.number}</span>
        <span className={`q-dot ${DIFF_DOT[q.difficulty]} ml-1`} title={q.difficulty} />
        <span className="q-tag text-q-muted/80 hidden md:inline">{q.topic}</span>
        <div className="flex-1" />
        <span
          className="q-tag text-q-amber border border-q-amber/25 bg-q-amber/[0.07] rounded px-1.5 py-0.5"
          title={`${marks} mark${marks > 1 ? "s" : ""}`}
        >
          {marks} mk{marks > 1 ? "s" : ""}
        </span>
        {/* controls */}
        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
          {swappable && (
            <button onClick={onSwap} title="Swap this question" className="p-1.5 rounded-md text-q-faint hover:text-q-teal hover:bg-white/[0.05] transition-colors">
              <RefreshCw size={13.5} />
            </button>
          )}
          <button onClick={onLock} title={slot.locked ? "Unlock (allow re-draft)" : "Lock (keep on re-draft)"} className={`p-1.5 rounded-md transition-colors ${slot.locked ? "text-q-teal bg-q-teal/10" : "text-q-faint hover:text-q-ink hover:bg-white/[0.05]"}`}>
            {slot.locked ? <Pin size={13.5} /> : <PinOff size={13.5} />}
          </button>
          <button onClick={() => setShowMs((v) => !v)} title={showMs ? "Hide mark scheme" : "Show mark scheme"} className={`p-1.5 rounded-md transition-colors ${showMs ? "text-q-amber bg-q-amber/10" : "text-q-faint hover:text-q-ink hover:bg-white/[0.05]"}`}>
            {showMs ? <Eye size={13.5} /> : <EyeOff size={13.5} />}
          </button>
          <button onClick={onRemove} title="Empty this slot" className="p-1.5 rounded-md text-q-faint hover:text-q-rose hover:bg-white/[0.05] transition-colors">
            <X size={13.5} />
          </button>
        </div>
        {slot.locked && (
          <span className="q-tag text-q-teal/90 flex items-center gap-1" title="Locked — survives re-drafts">
            <Pin size={10} /> locked
          </span>
        )}
      </div>

      {/* question body */}
      <div className="px-5 py-4">
        {q.stem.map((line, i) => (
          <p key={i} className="text-[13.5px] leading-relaxed text-q-ink/90 mb-1" style={{ fontFamily: "var(--font-source-serif)" }}>
            <RichText text={line} />
          </p>
        ))}

        {q.figures.map((f, i) => (
           
          <img key={i} src={f.path} alt={`Figure for question ${q.number}, ${q.session}`} className="q-fig my-3 max-h-64 w-auto max-w-full" />
        ))}

        {/* parts */}
        {q.parts.map((p, i) => (
          <div key={i} className={p.label ? "mt-2.5" : ""}>
            {p.label && (
              <div className="flex items-baseline gap-2">
                <span className="text-[13.5px] font-semibold text-q-ink/90" style={{ fontFamily: "var(--font-source-serif)" }}>
                  ({p.label}){p.qwc && "*"}
                </span>
              </div>
            )}
            {p.lines.map((line, j) => (
              <p key={j} className="text-[13.5px] leading-relaxed text-q-ink/90 mb-1 ml-5" style={{ fontFamily: "var(--font-source-serif)" }}>
                <RichText text={line} />
              </p>
            ))}
            {p.subparts.map((sp, j) => (
              <div key={j} className="ml-5">
                <div className="flex items-baseline gap-2 mt-1.5">
                  <span className="text-[13px] text-q-ink/80" style={{ fontFamily: "var(--font-source-serif)" }}>
                    ({sp.label})
                  </span>
                </div>
                {sp.lines.map((line, k2) => (
                  <p key={k2} className="text-[13.5px] leading-relaxed text-q-ink/90 mb-1 ml-5" style={{ fontFamily: "var(--font-source-serif)" }}>
                    <RichText text={line} />
                  </p>
                ))}
              </div>
            ))}
          </div>
        ))}

        {/* MCQ options */}
        {q.type === "mcq" && q.options.length === 4 && (
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1.5">
            {q.options.map((o) => (
              <div key={o.letter} className="flex items-baseline gap-2.5">
                <span className="q-tag text-q-faint border border-q-line rounded-[4px] px-1 py-px">{o.letter}</span>
                <span className="text-[13.5px] text-q-ink/90" style={{ fontFamily: "var(--font-source-serif)" }}>
                  <RichText text={o.text} />
                </span>
                {q.correctOption === o.letter && (
                  <span className="q-tag text-q-green/90 ml-auto" title="Mark-scheme answer">✓</span>
                )}
              </div>
            ))}
          </div>
        )}
        {q.type === "mcq" && q.optionsFigure && (
           
          <img src={q.optionsFigure.path} alt={`Options for question ${q.number}, ${q.session}`} className="q-fig mt-3 max-h-56 w-auto max-w-full" />
        )}
      </div>

      {/* mark scheme reveal */}
      {showMs && (
        <div className="mx-4 mb-4 rounded-lg border border-q-amber/20 bg-q-amber/[0.045] px-4 py-3">
          <div className="q-label text-q-amber/80 mb-2">Mark scheme{q.ms.total != null ? ` · ${q.ms.total} marks` : ""}</div>
          {q.ms.correctOption && (
            <div className="text-[12.5px] text-q-ink/90 mb-1.5">
              Correct answer: <span className="text-q-green font-semibold">{q.ms.correctOption}</span>
            </div>
          )}
          {q.ms.lines.map((l, i) => (
            <div key={i} className="flex gap-2.5 py-1 border-t border-q-amber/10 first:border-0">
              {l.part && l.part !== String(q.number) && (
                <span className="q-tag text-q-amber/70 shrink-0 pt-0.5">{l.part}</span>
              )}
              <span className="text-[12px] leading-relaxed text-q-ink/75 flex-1">
                <RichText text={l.answer} />
              </span>
              {l.mark != null && <span className="q-tag text-q-faint shrink-0 pt-0.5">({l.mark})</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
