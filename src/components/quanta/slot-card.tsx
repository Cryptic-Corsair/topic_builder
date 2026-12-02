"use client";

import { Fragment, useState } from "react";
import type { Question, Figure, Slot, MsRow } from "@/lib/types";
import { Pin, PinOff, RefreshCw, X, Eye, EyeOff, GripVertical, Plus } from "lucide-react";

const DIFF_DOT: Record<string, string> = {
  easy: "bg-q-green",
  medium: "bg-q-amber",
  hard: "bg-q-rose",
};

const DIFF_LABEL: Record<string, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };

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

function FigureBlock({ figs, alt, compact = false }: { figs: Figure[]; alt: string; compact?: boolean }) {
  if (!figs?.length) return null;
  return (
    <>
      {figs.map((f, i) => (
        <img
          key={i}
          src={f.path}
          alt={`${alt} (figure ${i + 1})`}
          className={`q-fig ${compact ? "my-1.5 max-h-32" : "my-2.5 max-h-48"} mx-auto w-auto max-w-full rounded-[3px]`}
          loading="lazy"
        />
      ))}
    </>
  );
}

/** Full question content — stem with figures interleaved at their anchored
 *  positions, parts with subparts, MCQ options. Shared verbatim by the draft
 *  slots and the question bank (compact) so both show the question exactly
 *  as it reads, diagrams included. No outer padding — callers own that. */
export function QuestionBody({ q, alt, compact = false }: { q: Question; alt: string; compact?: boolean }) {
  const t = compact ? "text-[12px]" : "text-[13.5px]";
  const indent = compact ? "ml-4" : "ml-5";
  const serif = { fontFamily: "var(--font-source-serif)" };

  return (
    <div>
      {/* stem lines with figures interleaved at their anchored positions */}
      {q.stem.lines.map((line, i) => (
        <Fragment key={`sl${i}`}>
          <FigureBlock figs={q.stem.figures?.filter((f) => f.afterLine === i)} alt={alt} compact={compact} />
          <p className={`${t} leading-relaxed text-q-ink mb-0.5`} style={serif}>
            <RichText text={line} />
          </p>
        </Fragment>
      ))}
      <FigureBlock figs={q.stem.figures?.filter((f) => f.afterLine == null)} alt={alt} compact={compact} />

      {/* parts */}
      {q.parts.map((p, i) => (
        <div key={i} className={p.label ? "mt-2.5" : ""}>
          {p.label && (
            <div className="flex items-baseline gap-2">
              <span className={`${t} font-semibold text-q-ink`} style={serif}>
                ({p.label}){p.qwc && "*"}
                {p.marks != null && (
                  <span className="text-q-faint font-normal text-[11px] ml-1.5">{p.marks}</span>
                )}
              </span>
            </div>
          )}
          {p.figures?.filter((f) => f.position === "before"
            && (f.afterLine == null || f.afterLine === 0)).length ? (
            <FigureBlock figs={p.figures.filter((f) => f.position === "before"
              && (f.afterLine == null || f.afterLine === 0))} alt={alt} compact={compact} />
          ) : null}
          {p.lines.map((line, j) => (
            <Fragment key={`pl${i}-${j}`}>
              <FigureBlock figs={p.figures?.filter((f) => f.afterLine === j && j > 0)} alt={alt} compact={compact} />
              {line.includes(" | ") && !/[.?]$/.test(line.trim()) ? (
                <div className={`flex flex-wrap gap-x-8 mb-1 ${indent}`}>
                  {line.split(" | ").map((cell, ci) => (
                    <span key={ci} className={`${t} text-q-ink`} style={serif}>
                      <RichText text={cell.trim()} />
                    </span>
                  ))}
                </div>
              ) : (
                <p className={`${t} leading-relaxed text-q-ink mb-0.5 ${indent}`} style={serif}>
                  <RichText text={line} />
                </p>
              )}
            </Fragment>
          ))}
          {p.figures?.filter((f) => f.position !== "before" && f.afterLine == null).length ? (
            <FigureBlock figs={p.figures.filter((f) => f.position !== "before" && f.afterLine == null)} alt={alt} compact={compact} />
          ) : null}
          {p.subparts.map((sp, j) => (
            <div key={j} className={indent}>
              <div className="flex items-baseline gap-2 mt-1">
                <span className={`${t} text-q-ink/90`} style={serif}>
                  ({sp.label})
                  {sp.marks != null && (
                    <span className="text-q-faint text-[11px] ml-1.5">{sp.marks}</span>
                  )}
                </span>
              </div>
              <FigureBlock figs={sp.figures?.filter((f) => f.afterLine == null || f.afterLine === 0)} alt={alt} compact={compact} />
              {sp.lines.map((line, k2) => (
                <Fragment key={`sp${i}-${j}-${k2}`}>
                  <FigureBlock figs={sp.figures?.filter((f) => f.afterLine === k2 && k2 > 0)} alt={alt} compact={compact} />
                  <p className={`${t} leading-relaxed text-q-ink mb-0.5 ${indent}`} style={serif}>
                    <RichText text={line} />
                  </p>
                </Fragment>
              ))}
            </div>
          ))}
        </div>
      ))}

      {/* MCQ options */}
      {q.type === "mcq" && q.options.length === 4 && (
        <div className={`mt-3 grid ${compact ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"} gap-x-8 gap-y-1.5`}>
          {q.options.map((o) => (
            <div
              key={o.letter}
              className={`flex items-baseline gap-2.5 rounded-md px-2 py-1 -mx-2 ${
                q.ms.correctOption === o.letter ? "bg-q-accentsoft" : ""
              }`}
            >
              <span className="q-numchip !min-w-[22px] !h-[20px] !text-[10.5px] border border-q-line bg-q-panel2 text-q-muted shrink-0">{o.letter}</span>
              <span className={`${t} text-q-ink`} style={serif}>
                <RichText text={o.text} />
              </span>
              {q.ms.correctOption === o.letter && (
                <span className="q-tag text-q-green ml-auto shrink-0" title="Mark-scheme answer">✓</span>
              )}
            </div>
          ))}
        </div>
      )}
      {q.type === "mcq" && q.optionsFigure && (
        <img src={q.optionsFigure.path} alt={`Options for question ${q.number}, ${q.session}`} className={`q-fig mt-2.5 mx-auto ${compact ? "max-h-32" : "max-h-48"} w-auto max-w-full rounded-[3px]`} loading="lazy" />
      )}
    </div>
  );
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

function MsReveal({ q }: { q: Question }) {
  const rows: MsRow[] = q.ms.rows ?? [];
  return (
    <div className="mx-4 mb-4 rounded-lg border border-q-amberline bg-q-ambersoft px-4 py-3.5 q-fade-in">
      <div className="q-label text-q-amber mb-2.5">
        Mark scheme{q.ms.total != null ? ` · ${q.ms.total} marks` : ""}
      </div>
      {q.ms.correctOption && (
        <div className="text-[12.5px] text-q-ink mb-2">
          Correct answer: <span className="text-q-green font-semibold">{q.ms.correctOption}</span>
        </div>
      )}
      {rows.map((row, i) => (
        <div key={i} className="py-2 border-t border-q-amberline/70 first:border-0 first:pt-0">
          {row.label !== String(q.number) && (
            <div className="q-tag text-q-amber mb-1.5">{row.label}{row.marks != null ? ` · ${row.marks} marks` : ""}</div>
          )}
          {row.markingPoints.map((mp, j) => (
            <div key={j} className="flex gap-2.5 py-1">
              <span className="q-tag text-q-faint shrink-0 pt-0.5 w-7 text-right">
                {mp.marks != null ? `(${mp.marks})` : ""}
              </span>
              <div className="flex-1 min-w-0">
                {mp.image ? (
                  <img src={mp.image} alt="worked example" className="q-fig my-1 max-h-40 w-auto max-w-full rounded" loading="lazy" />
                ) : (
                  <span className={`text-[12px] leading-relaxed ${mp.example ? "text-q-muted italic" : "text-q-ink"}`}>
                    <RichText text={mp.text} />
                  </span>
                )}
                {!mp.image && mp.guidance?.map((g, gi) => (
                  <div key={gi} className="text-[11px] text-q-amber italic mt-1">
                    <RichText text={g} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
      {rows.length === 0 && <div className="q-tag text-q-faint">no mark scheme linked</div>}
    </div>
  );
}

export function SlotCard({ displayNum, q, slot, swappable, onSwap, onLock, onRemove, onFill, dragHandle }: SlotCardProps) {
  const [showMs, setShowMs] = useState(false);

  if (!q) {
    return (
      <div className="q-swap-in rounded-xl border border-dashed border-q-line-strong bg-q-panel/60 px-5 py-5 flex items-center justify-between">
        <div className="flex items-center gap-3 text-q-faint">
          <span className="q-numchip border border-q-line bg-q-panel2 text-q-muted">{displayNum}</span>
          <span className="text-[12.5px]">Empty slot — pick a replacement</span>
        </div>
        {swappable && (
          <button onClick={onFill} className="flex items-center gap-1.5 q-tag text-q-accent hover:text-q-accentstrong transition-colors">
            <Plus size={12} /> fill
          </button>
        )}
      </div>
    );
  }

  const marks = q.totalMarks;
  const alt = `Question ${q.number}, ${q.session}`;

  return (
    <div className="q-slot-card q-swap-in group relative rounded-xl bg-q-panel border border-q-line hover:border-q-linestrong q-shadow-sm q-lift transition-colors">
      {/* header row */}
      <div className="q-slot-heading flex items-center gap-2 sm:gap-2.5 flex-wrap px-5 pt-3.5 pb-3 border-b border-q-line">
        {dragHandle && (
          <div className="text-q-faint/70 hover:text-q-muted cursor-grab active:cursor-grabbing touch-none" {...((dragHandle as any).props ?? {})}>
            <GripVertical size={14} />
          </div>
        )}
        <span
          className="q-numchip bg-q-accent text-white"
          title="Position in the paper"
        >
          {displayNum}
        </span>
        <span className="q-tag text-q-muted">{q.session}</span>
        <span className="q-tag text-q-faint">·</span>
        <span className="q-tag text-q-muted">Q{q.number}</span>
        <span className={`q-dot ${DIFF_DOT[q.difficulty]} ml-0.5`} title={`${DIFF_LABEL[q.difficulty]}${q.difficultyNote ? ` — ${q.difficultyNote}` : ""}`} />
        <span className="q-tag text-q-faint hidden md:inline truncate max-w-[220px]">{q.topic}</span>
        <div className="flex-1" />
        <span
          className="q-tag text-q-muted border border-q-line bg-q-panel2 rounded-full px-2.5 py-1"
          title={`${marks} mark${marks > 1 ? "s" : ""}`}
        >
          {marks} mk{marks > 1 ? "s" : ""}
        </span>
        {/* controls */}
        <div className="q-hover-controls flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          {swappable && (
            <button onClick={onSwap} title="Swap this question" className="p-2.5 sm:p-1.5 rounded-md text-q-faint hover:text-q-accent hover:bg-q-accentsoft transition-colors">
              <RefreshCw size={13.5} />
            </button>
          )}
          <button onClick={onLock} title={slot.locked ? "Unlock (allow re-draft)" : "Lock (keep on re-draft)"} className={`p-2.5 sm:p-1.5 rounded-md transition-colors ${slot.locked ? "text-q-accent bg-q-accentsoft" : "text-q-faint hover:text-q-ink hover:bg-q-panel2"}`}>
            {slot.locked ? <Pin size={13.5} /> : <PinOff size={13.5} />}
          </button>
          <button onClick={() => setShowMs((v) => !v)} title={showMs ? "Hide mark scheme" : "Show mark scheme"} className={`p-2.5 sm:p-1.5 rounded-md transition-colors ${showMs ? "text-q-amber bg-q-ambersoft" : "text-q-faint hover:text-q-ink hover:bg-q-panel2"}`}>
            {showMs ? <Eye size={13.5} /> : <EyeOff size={13.5} />}
          </button>
          <button onClick={onRemove} title="Empty this slot" className="p-2.5 sm:p-1.5 rounded-md text-q-faint hover:text-q-rose hover:bg-q-panel2 transition-colors">
            <X size={13.5} />
          </button>
        </div>
        {slot.locked && (
          <span className="q-tag text-q-accent flex items-center gap-1" title="Locked — survives re-drafts">
            <Pin size={10} /> locked
          </span>
        )}
      </div>

      {/* question body */}
      <div className="q-slot-body px-7 py-6">
        <QuestionBody q={q} alt={alt} />
      </div>

      {/* mark scheme reveal */}
      {showMs && <MsReveal q={q} />}
    </div>
  );
}
