"use client";

import { Fragment, useState } from "react";
import type { Question, Figure, Part, SubPart, Slot, MsRow } from "@/lib/types";
import { isLabelLine } from "@/lib/paper-text";
import { Pin, PinOff, RefreshCw, X, Eye, EyeOff, GripVertical, Shuffle, ChevronUp, ChevronDown, Replace } from "lucide-react";

const DIFF_DOT: Record<string, string> = {
  easy: "bg-q-green",
  medium: "bg-q-amber",
  hard: "bg-q-rose",
};

const DIFF_LABEL: Record<string, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };

/* ── portion model ──────────────────────────────────────────────────────
 * Real Edexcel papers typeset questions as PORTIONS: sentence groups set
 * 24pt baseline-to-baseline instead of 14pt, figures interleaved between
 * them. The pipeline stores wrapped source lines + paraBreaks + figure
 * anchors; this module rebuilds the portion structure so cards render the
 * same rhythm the paper engines (pdf.ts / qp-plan.ts) do — one flowing
 * paragraph per portion, figures at their anchored reading position, and
 * the paragraph gap between portions. */

interface Portion {
  /** joined flowing text of the portion ("" for figure-only cuts) */
  text: string;
  /** source line index this portion starts at (for anchors) */
  start: number;
  /** pipe-joined figure-label row (rendered as a flex row, never joined) */
  pipe: boolean;
  /** anchored figures rendering immediately before this portion */
  figsBefore: Figure[];
}

interface PortionFlow {
  leading: Figure[];
  portions: Portion[];
  trailing: Figure[];
}

const MARKS_LINE = /^\*?\(\d+\)$/;

/** QWC gutter marker: the source cutter left "*15" riding the question's
 *  first text line (8 questions in the bank). The paper engines strip it and
 *  print the asterisk in the number column instead — cards do the same so
 *  the body never opens with a stale number from the SOURCE paper. */
const QWC_MARKER = /^\*\d{1,2}\s+/;

/** trailing "X =" lines are answer-row labels the real booklet sets as its
 *  final dotted rows — strip them from the flowing text so the card shows
 *  them the way the paper does: label + dotted rule (pdf.ts isLabelLine). */
function stripTailLabels(lines: string[] | undefined): { body: string[]; labels: Array<{ label: string; unit: string }> } {
  const ls = (lines ?? []).filter((l) => !MARKS_LINE.test(l.trim()));
  const labels: Array<{ label: string; unit: string }> = [];
  let end = ls.length;
  while (end > 1 && labels.length < 4) {
    const cand = isLabelLine(ls[end - 1]);
    if (!cand) break;
    labels.unshift(cand);
    end--;
  }
  return { body: ls.slice(0, end), labels };
}

function buildFlow(lines: string[], paraBreaks: number[] | undefined, figures: Figure[] | undefined): PortionFlow {
  let ls = (lines ?? []).filter((l) => !MARKS_LINE.test(l.trim()));
  if (ls.length && QWC_MARKER.test(ls[0])) {
    ls = [ls[0].replace(QWC_MARKER, ""), ...ls.slice(1)];
  }
  const figs = figures ?? [];
  const n = ls.length;
  const leading: Figure[] = [];
  const trailing: Figure[] = [];
  const anchors = new Map<number, Figure[]>();
  for (const f of figs) {
    const al = f.afterLine;
    if (f.position === "before" && (al == null || al === 0)) {
      leading.push(f); // introduces the container — never leaves the first line
    } else if (al == null || al >= n) {
      trailing.push(f); // after everything the container says
    } else if (al <= 0) {
      leading.push(f);
    } else {
      const bucket = anchors.get(al) ?? [];
      bucket.push(f);
      anchors.set(al, bucket);
    }
  }
  // portion starts: 0, every paraBreak, every anchor line (a mid-portion
  // anchor splits the portion — the source put a figure there)
  const starts = new Set<number>([0]);
  for (const i of paraBreaks ?? []) if (i > 0 && i < n) starts.add(i);
  for (const i of anchors.keys()) starts.add(i);
  const ordered = [...starts].sort((a, b) => a - b);
  const portions: Portion[] = [];
  for (let k = 0; k < ordered.length; k++) {
    const s = ordered[k];
    const e = k + 1 < ordered.length ? ordered[k + 1] : n;
    const slice = ls.slice(s, e);
    const pipe = slice.length === 1 && slice[0].includes(" | ") && !/[.?]$/.test(slice[0].trim());
    portions.push({
      text: pipe ? slice[0] : slice.join(" ").trim(),
      start: s,
      pipe,
      figsBefore: anchors.get(s) ?? [],
    });
  }
  return { leading, portions, trailing };
}

/* ── figure rendering — faithful mini-paper geometry ────────────────────
 * The crop's source rect is the exact placement the real booklet used:
 * width proportional to the paper's text column, left offset proportional
 * to the source x. Cards render the same composition at card scale, so a
 * composite band (two photos + labels) stays ONE figure at true scale. */

const PAPER_COLUMN_W = 510.3; // DOT_X0..DOT_X1, paper-layout contract
const PAPER_COLUMN_X0 = 42.5;

function CardFigure({ f, alt, compact }: { f: Figure; alt: string; compact?: boolean }) {
  const rect = f.rect;
  const hasRect = Array.isArray(rect) && rect.length === 4 && rect[2] > rect[0] && rect[3] > rect[1];
  const style: React.CSSProperties = { objectFit: "contain" };
  if (hasRect) {
    const dw = rect![2] - rect![0];
    const wPct = Math.min(100, (dw / PAPER_COLUMN_W) * 100);
    const lPct = Math.max(0, Math.min(100 - wPct, ((rect![0] - PAPER_COLUMN_X0) / PAPER_COLUMN_W) * 100));
    style.width = `${wPct.toFixed(2)}%`;
    if (lPct > 0.5) style.marginLeft = `${lPct.toFixed(2)}%`;
  }
  return (
    <div className={`flex flex-col ${compact ? "my-2" : "my-2.5"}`}>
      <img
        src={f.path}
        alt={alt}
        style={style}
        className={`q-fig h-auto max-w-full ${compact ? "max-h-44" : "max-h-64"} rounded-[3px] self-start`}
        loading="lazy"
      />
      {f.credit && (
        <div className="text-[10px] italic text-q-faint mt-1" style={{ fontFamily: "var(--font-source-serif)" }}>
          <RichText text={f.credit} />
        </div>
      )}
    </div>
  );
}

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

/** Portion flow rendered as faithful mini-paper text: one <p> per portion,
 * paragraph gap between portions, figures at their anchored positions. */
function FlowText({ flow, alt, compact, indent }: { flow: PortionFlow; alt: string; compact?: boolean; indent?: string }) {
  const t = compact ? "text-[12px]" : "text-[13.5px]";
  const serif = { fontFamily: "var(--font-source-serif)" };
  return (
    <>
      {flow.leading.map((f, i) => (
        <CardFigure key={`ld${i}`} f={f} alt={alt} compact={compact} />
      ))}
      {flow.portions.map((p, i) => (
        <Fragment key={`p${i}`}>
          {p.figsBefore.map((f, j) => (
            <CardFigure key={`a${i}-${j}`} f={f} alt={alt} compact={compact} />
          ))}
          {p.text && (
            p.pipe ? (
              <div className={`flex flex-wrap gap-x-6 ${i > 0 ? "mt-1.5" : ""} mb-1 ${indent ?? ""}`}>
                {p.text.split(" | ").map((cell, ci) => (
                  <span key={ci} className={`${t} text-q-ink`} style={serif}>
                    <RichText text={cell.trim()} />
                  </span>
                ))}
              </div>
            ) : (
              <p
                className={`${t} text-q-ink leading-relaxed ${i > 0 ? "mt-[0.65em]" : ""} mb-0 ${indent ?? ""}`}
                style={serif}
              >
                <RichText text={p.text} />
              </p>
            )
          )}
        </Fragment>
      ))}
      {flow.trailing.map((f, i) => (
        <CardFigure key={`tl${i}`} f={f} alt={alt} compact={compact} />
      ))}
    </>
  );
}

/** Right-aligned marks tag — the '(N)' cell the real paper sets at the right
 * margin under the question/part text it belongs to. */
function MarksTag({ n, t, serif }: { n: number; t: string; serif: React.CSSProperties }) {
  return (
    <span className={`${t} text-q-ink/80 shrink-0`} style={serif}>
      ({n})
    </span>
  );
}

/** the paper's final answer rows: "X = ...." label + dotted rule, exactly
 *  where the booklet sets them (under the part's answer space) */
function LabelRow({ labels, t, serif, compact }: { labels: Array<{ label: string; unit: string }>; t: string; serif: React.CSSProperties; compact?: boolean }) {
  if (!labels.length) return null;
  return (
    <div className={`${compact ? "mt-1" : "mt-1.5"} flex flex-col gap-1`}>
      {labels.map((l, i) => (
        <div key={i} className="flex items-baseline gap-2">
          <span className={`${t} text-q-ink whitespace-nowrap`} style={serif}>
            <RichText text={l.label} />
            {l.unit ? ` ${l.unit}` : ""}
          </span>
          <span className="flex-1 min-w-6 border-b border-dotted border-q-faint/70 -translate-y-[3px]" />
        </div>
      ))}
    </div>
  );
}

/** Full question content — portion-structured like the real paper: stem
 * portions with figures at their anchored reading positions, part label rows
 * with right-aligned marks, MCQ options grid. Shared verbatim by the draft
 * slots and the question bank (compact) so both show the question exactly
 * as it reads, diagrams included. No outer padding — callers own that. */
export function QuestionBody({ q, alt, compact = false }: { q: Question; alt: string; compact?: boolean }) {
  const t = compact ? "text-[12px]" : "text-[13.5px]";
  const indent = compact ? "ml-4" : "ml-5";
  const serif = { fontFamily: "var(--font-source-serif)" };

  // merged unlabeled questions (2020-jan Q11 class): the single part IS the
  // stem — its flow renders at stem position and its marks ride the end
  const first = q.parts[0];
  const merged = (q.stem?.lines ?? []).length === 0 && q.parts.length === 1 && first && !first.label;
  const mergedStrip = merged ? stripTailLabels(first.lines) : null;
  const stemFlow = merged
    ? buildFlow(mergedStrip!.body, first.paraBreaks, [
        ...(q.stem?.figures ?? []),
        ...(first.figures ?? []),
      ])
    : buildFlow(q.stem?.lines, q.stem?.paraBreaks, q.stem?.figures);

  return (
    <div>
      <FlowText
        flow={merged ? { leading: stemFlow.leading, portions: stemFlow.portions, trailing: [] } : stemFlow}
        alt={alt}
        compact={compact}
      />

      {/* merged question marks — right-set like the paper's (5), which sits
       * between the last text line and the trailing answer-area figure */}
      {merged && first.marks != null && first.marks > 0 && (
        <div className="flex justify-end mt-1.5">
          <MarksTag n={first.marks} t={t} serif={serif} />
        </div>
      )}

      {/* merged trailing figures (answer-area axes/graphs) follow the marks */}
      {merged && stemFlow.trailing.map((f, i) => (
        <CardFigure key={`mt${i}`} f={f} alt={alt} compact={compact} />
      ))}

      {/* merged tail answer rows — "Weight of boat = ......." the way the
       * booklet prints them: after the answer space, before the total */}
      {merged && <LabelRow labels={mergedStrip!.labels} t={t} serif={serif} compact={compact} />}

      {/* parts (merged questions already rendered their only part as stem).
       * Leading figures render BEFORE the label row — the paper prints
       * 'photographs above' cases with the figure above the '(a)' line. */}
      {(merged ? [] : q.parts).map((p, i) => {
        const strip = stripTailLabels(p.lines);
        const flow = buildFlow(strip.body, p.paraBreaks, p.figures);
        return (
          <div key={i} className={i > 0 || p.label ? "mt-3" : ""}>
            {flow.leading.map((f, j) => (
              <CardFigure key={`pl${i}-${j}`} f={f} alt={alt} compact={compact} />
            ))}
            {p.label && (
              <div className="flex items-baseline gap-2">
                <span className={`${t} font-semibold text-q-ink`} style={serif}>
                  {p.qwc ? "*" : ""}({p.label})
                </span>
                <span className="flex-1" />
                {p.marks != null && !p.subparts.length && (
                  <MarksTag n={p.marks} t={t} serif={serif} />
                )}
              </div>
            )}
            <FlowText flow={{ leading: [], portions: flow.portions, trailing: flow.trailing }} alt={alt} compact={compact} />
            {!p.label && p.marks != null && p.marks > 0 && !p.subparts.length && (
              <div className="flex justify-end mt-1.5">
                <MarksTag n={p.marks} t={t} serif={serif} />
              </div>
            )}
            <LabelRow labels={strip.labels} t={t} serif={serif} compact={compact} />
            {p.subparts.map((sp, j) => {
              const sstrip = stripTailLabels(sp.lines);
              const sflow = buildFlow(sstrip.body, sp.paraBreaks, sp.figures);
              return (
                <div key={j} className={`${indent} ${j > 0 ? "mt-2.5" : "mt-2"}`}>
                  {sflow.leading.map((f, k) => (
                    <CardFigure key={`sl${i}-${j}-${k}`} f={f} alt={alt} compact={compact} />
                  ))}
                  <div className="flex items-baseline gap-2">
                    <span className={`${t} text-q-ink/90`} style={serif}>
                      ({sp.label})
                    </span>
                    <span className="flex-1" />
                    {sp.marks != null && <MarksTag n={sp.marks} t={t} serif={serif} />}
                  </div>
                  <FlowText flow={{ leading: [], portions: sflow.portions, trailing: sflow.trailing }} alt={alt} compact={compact} />
                  <LabelRow labels={sstrip.labels} t={t} serif={serif} compact={compact} />
                </div>
              );
            })}
          </div>
        );
      })}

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
        <div className={compact ? "my-2" : "my-2.5"}>
          <CardFigure f={q.optionsFigure} alt={`Options for question ${q.number}, ${q.session}`} compact={compact} />
        </div>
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
  /** Workstation controls: pick a specific replacement (any topic) and
   *  nudge the slot up/down the paper without dragging. */
  onReplace?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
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

export function SlotCard({ displayNum, q, slot, swappable, onSwap, onLock, onRemove, onFill, onReplace, onMoveUp, onMoveDown, canMoveUp = false, canMoveDown = false, dragHandle }: SlotCardProps) {
  const [showMs, setShowMs] = useState(false);

  if (!q) {
    return (
      <div className="q-swap-in rounded-xl border border-dashed border-q-line-strong bg-q-panel/60 px-5 py-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-q-faint">
          <span className="q-numchip border border-q-line bg-q-panel2 text-q-muted">{displayNum}</span>
          <span className="text-[12.5px]">Empty slot</span>
        </div>
        <div className="flex items-center gap-2">
          {onReplace && (
            <button
              onClick={onReplace}
              title="Pick the question for this slot — any topic, searchable"
              className="flex items-center gap-1.5 h-8 px-3 rounded-md border border-q-line bg-q-panel text-[12px] font-medium text-q-ink hover:border-q-linestrong transition-colors"
            >
              <Replace size={12} className="text-q-accent" /> Choose
            </button>
          )}
          {swappable && (
            <button
              onClick={onFill}
              title="Drop in a random unused question from the current filters"
              aria-label="Fill with a random question"
              className="w-8 h-8 flex items-center justify-center rounded-md border border-q-line text-q-muted hover:text-q-ink hover:border-q-linestrong transition-colors"
            >
              <Shuffle size={12} />
            </button>
          )}
        </div>
      </div>
    );
  }

  const marks = q.totalMarks;
  const alt = `Question ${q.number}, ${q.session}`;

  return (
    <div className="q-swap-in group relative rounded-xl bg-q-panel border border-q-line hover:border-q-linestrong q-shadow-sm q-lift transition-colors">
      {/* header row */}
      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap px-4 pt-3 pb-2.5 border-b border-q-line/80">
        {dragHandle && (
          <div className="text-q-faint/70 hover:text-q-muted cursor-grab active:cursor-grabbing touch-none" {...((dragHandle as any).props ?? {})}>
            <GripVertical size={14} />
          </div>
        )}
        <span
          className="q-numchip bg-q-accent text-q-accentfg"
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
        <span className="q-tag text-q-muted shrink-0" title={`${marks} mark${marks > 1 ? "s" : ""}`}>
          {marks} mark{marks > 1 ? "s" : ""}
        </span>
        {/* always-visible nudges — reorder must be discoverable without
            hunting for the drag grip; disabled pins at the paper's ends */}
        <div className="flex items-center rounded-md border border-q-line overflow-hidden">
          <button
            onClick={onMoveUp}
            disabled={!canMoveUp}
            title={canMoveUp ? "Move this question up" : "Already the first question"}
            className="p-1.5 text-q-faint hover:text-q-ink hover:bg-q-panel2 disabled:opacity-25 disabled:pointer-events-none transition-colors"
          >
            <ChevronUp size={13} />
          </button>
          <span className="w-px self-stretch bg-q-line" />
          <button
            onClick={onMoveDown}
            disabled={!canMoveDown}
            title={canMoveDown ? "Move this question down" : "Already the last question"}
            className="p-1.5 text-q-faint hover:text-q-ink hover:bg-q-panel2 disabled:opacity-25 disabled:pointer-events-none transition-colors"
          >
            <ChevronDown size={13} />
          </button>
        </div>
        {/* controls */}
        <div className="q-hover-controls flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          {onReplace && (
            <button onClick={onReplace} title="Replace with a question you pick — any topic" className="p-2.5 sm:p-1.5 rounded-md text-q-faint hover:text-q-accent hover:bg-q-accentsoft transition-colors">
              <Replace size={13.5} />
            </button>
          )}
          {swappable && (
            <button onClick={onSwap} title="Swap in a random unused question from the current filters" className="p-2.5 sm:p-1.5 rounded-md text-q-faint hover:text-q-accent hover:bg-q-accentsoft transition-colors">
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
      <div className="px-5 py-4">
        <QuestionBody q={q} alt={alt} />
      </div>

      {/* mark scheme reveal */}
      {showMs && <MsReveal q={q} />}
    </div>
  );
}
