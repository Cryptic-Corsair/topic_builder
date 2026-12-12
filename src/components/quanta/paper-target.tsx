"use client";

/**
 * paper-target.tsx — the Control-Center pill (D23).
 *
 * The D22 rebuild proved the math (exact (questions, marks) pairs from a
 * live subset-sum reachability of the pool); this revision strips the prose
 * and keeps only the instrument: TWO liquid-glass sliders, each with real
 * ruler markings, and the feasibility engine folded into the track itself —
 *
 *   - the questions slider spans 1..maxN, decade-marked;
 *   - the marks slider spans exactly the reachable band at the chosen
 *     question count (its lit segments ARE the achievable totals); dragging
 *     snaps across the gaps onto reachable sums, so the thumb can never
 *     rest on an impossible number — 57 lands, 4-questions-100-marks is
 *     physically unreachable by construction;
 *   - the amber ruler notch is the measured real-paper line (80 marks);
 *   - committing a question count re-snaps marks to the nearest reachable
 *     total at that count, so the pair is always buildable;
 *   - one status dot: green = exact pair, amber = will snap, faint = no pool.
 *
 * All numbers stay tabular; all explanation lives in aria labels and
 * title tooltips, not on the glass.
 */

import { useCallback, useMemo, useRef, useState } from "react";
import { useQuanta, matches } from "@/lib/store";
import {
  nearestMarks,
  nextReachable,
  reachability,
  reachableAt,
  snapTarget,
  totalMarks,
  type Feasibility,
} from "@/lib/assemble";

/* ------------------------------------------------------------ local bits */

function hasBit(row: Uint32Array, s: number): boolean {
  return s >= 0 && s < row.length * 32 && (row[s >> 5] & (1 << (s & 31))) !== 0;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Runs of consecutive reachable sums — the marks slider's lit segments. */
function runsOf(row: Uint32Array, maxM: number): { a: number; b: number }[] {
  const runs: { a: number; b: number }[] = [];
  let start = -1;
  for (let s = 0; s <= maxM; s++) {
    const on = hasBit(row, s);
    if (on && start < 0) start = s;
    if (!on && start >= 0) {
      runs.push({ a: start, b: s - 1 });
      start = -1;
    }
  }
  if (start >= 0) runs.push({ a: start, b: maxM });
  return runs;
}

/** Ruler ticks for a slider: a step that fits the span, labels capped at
 *  roughly one per eighth of the track so they never collide. Ticks sit on
 *  round multiples of the step; the endpoints are always labeled (they are
 *  the usable range) unless a labeled tick already sits close by. */
function rulerTicks(min: number, max: number): { at: number; label: string | null }[] {
  const span = Math.max(0, max - min);
  const step = span <= 14 ? 1 : span <= 30 ? 2 : span <= 60 ? 5 : span <= 160 ? 10 : 20;
  const labelStep = Math.max(step, Math.ceil(span / 8 / step) * step);
  const ticks: { at: number; label: string | null }[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) {
    ticks.push({ at: v, label: v % labelStep === 0 ? String(v) : null });
  }
  const close = (at: number) => ticks.some((t) => Math.abs(t.at - at) < step * 0.6);
  if (!close(min)) ticks.push({ at: min, label: String(min) });
  if (!close(max)) ticks.push({ at: max, label: String(max) });
  ticks.sort((a, b) => a.at - b.at);
  // endpoints win their slot: mute any round-tick label that crowds them
  for (const t of ticks) {
    if (t.at === min || t.at === max) continue;
    if (t.label !== null && (Math.abs(t.at - min) < labelStep * 0.75 || Math.abs(t.at - max) < labelStep * 0.75)) {
      t.label = null;
    }
  }
  return ticks;
}

/* ---------------------------------------------------------- glass slider */

type Tick = { at: number; label: string | null; tone?: "amber" };

/**
 * One liquid-glass slider. The track is a 34px hit area holding: a groove,
 * lit feasibility bands (marks only), a ruler of ticks with numeric labels,
 * the amber real-paper notch, and a glass thumb that grows and floats a
 * value bubble while you drag. Pointer drags snap through `snapTo` (marks:
 * nearest reachable total); keyboard steps through `stepFrom` (marks: next
 * reachable, so arrows visibly skip impossible numbers).
 */
function GlassSlider({
  value,
  min,
  max,
  bands,
  ticks,
  ariaLabel,
  disabled,
  onChange,
  snapTo,
  stepFrom,
}: {
  value: number;
  min: number;
  max: number;
  /** lit reachable segments, in the same domain as min..max */
  bands?: { a: number; b: number }[];
  ticks: Tick[];
  ariaLabel: string;
  disabled?: boolean;
  onChange: (n: number) => void;
  /** pointer drags land here (marks: nearest reachable); null = keep aim */
  snapTo?: (aim: number) => number | null;
  /** keyboard steps (marks: next reachable); null = no move */
  stepFrom?: (from: number, dir: 1 | -1) => number | null;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const span = Math.max(1, max - min);
  const pct = (n: number) => `${clamp(((n - min) / span) * 100, 0, 100)}%`;
  const bubblePct = (n: number) => `${clamp(((n - min) / span) * 100, 7, 93)}%`;

  const valueFromPointer = (e: React.PointerEvent): number | null => {
    const el = trackRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const f = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
    return Math.round(min + f * span);
  };

  const commitFromPointer = (e: React.PointerEvent) => {
    const aim = valueFromPointer(e);
    if (aim === null) return;
    const n = snapTo ? (snapTo(aim) ?? aim) : aim;
    onChange(clamp(n, min, max));
  };

  const step = (dir: 1 | -1) => {
    if (disabled) return;
    const to = stepFrom ? stepFrom(value, dir) : value + dir;
    if (to === null) return;
    onChange(clamp(to, min, max));
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      data-dragging={dragging ? "1" : "0"}
      data-disabled={disabled ? "1" : "0"}
      onPointerDown={(e) => {
        if (disabled) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setDragging(true);
        commitFromPointer(e);
      }}
      onPointerMove={(e) => {
        if (disabled || e.buttons !== 1) return;
        commitFromPointer(e);
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onBlur={() => setDragging(false)}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === "ArrowRight" || e.key === "ArrowUp") {
          e.preventDefault();
          step(1);
        } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
          e.preventDefault();
          step(-1);
        } else if (e.key === "Home") {
          e.preventDefault();
          const n = snapTo ? snapTo(min) : min;
          if (n !== null) onChange(n);
        } else if (e.key === "End") {
          e.preventDefault();
          const n = snapTo ? snapTo(max) : max;
          if (n !== null) onChange(n);
        }
      }}
      className="pt-track"
    >
      {/* groove */}
      <span aria-hidden className="pt-rail" />
      {/* lit reachable bands (marks slider) */}
      {bands?.map((b) => (
        <span
          key={b.a}
          aria-hidden
          className="pt-band"
          style={{ left: pct(b.a), width: `calc(${((b.b - b.a) / span) * 100}% + 2px)` }}
        />
      ))}
      {/* ruler */}
      <span aria-hidden className="pt-ticks">
        {ticks.map((t, i) => (
          <span key={i}>
            <span className="pt-tick" data-tone={t.tone} style={{ left: pct(t.at) }} />
            {t.label !== null && (
              <span className="pt-ticklabel" data-tone={t.tone} style={{ left: pct(t.at) }}>
                {t.label}
              </span>
            )}
          </span>
        ))}
      </span>
      {/* thumb + drag bubble */}
      <span aria-hidden className="pt-thumb" style={{ left: pct(value) }} />
      <span aria-hidden className="pt-bubble" style={{ left: bubblePct(value) }}>
        {value}
      </span>
    </div>
  );
}

/* ------------------------------------------------------ the control pill */

export function PaperTargetSection() {
  const questions = useQuanta((s) => s.questions);
  const filters = useQuanta((s) => s.filters);
  const target = useQuanta((s) => s.target);
  const setTarget = useQuanta((s) => s.setTarget);

  const pool = useMemo(() => questions.filter((q) => matches(q, filters)), [questions, filters]);
  const poolTotal = useMemo(() => totalMarks(pool), [pool]);
  const maxN = Math.min(pool.length, 40);
  const maxMark = useMemo(() => pool.reduce((a, q) => Math.max(a, q.totalMarks), 0), [pool]);
  const maxM = maxN > 0 ? Math.min(poolTotal, maxN * Math.max(1, maxMark)) : 1;
  const feas = useMemo<Feasibility>(
    () => (pool.length ? reachability(pool, maxN, maxM) : { rows: [new Uint32Array(2)], maxN: 0, maxM: 1 }),
    [pool, maxN, maxM],
  );

  const empty = pool.length === 0;
  const countRow = clamp(target.count, 0, feas.maxN);
  const row = countRow > 0 ? feas.rows[countRow] : null;
  const rowHas = !!row && row.some((w) => w !== 0);
  const exact = pool.length > 0 && reachableAt(feas, target.count, target.marks);

  /** Reachable domain at the chosen question count — the marks slider's
   *  whole world. Outside it, nothing can be built. */
  const rowRuns = useMemo(() => (row && rowHas ? runsOf(row, feas.maxM) : []), [row, rowHas, feas.maxM]);
  const dMin = rowRuns.length ? rowRuns[0].a : 0;
  const dMax = rowRuns.length ? rowRuns[rowRuns.length - 1].b : 1;

  const marksSnap = useCallback(
    (aim: number) => (rowHas ? nearestMarks(feas, Math.min(target.count, feas.maxN), aim) : null),
    [feas, rowHas, target.count],
  );
  const marksStep = useCallback(
    (from: number, dir: 1 | -1) => (rowHas ? nextReachable(feas, countRow, from, dir) : null),
    [feas, rowHas, countRow],
  );

  /** Committing a question count re-snaps marks to the nearest reachable
   *  total at that count — the pair the pill shows is always buildable. */
  const setCount = (n: number) => setTarget(snapTarget(feas, n, target.marks));
  const setMarks = (m: number) => setTarget({ count: target.count, marks: m });

  /* rulers — questions: 1..maxN; marks: the reachable band at this count,
     with the measured real-paper notch (every real IAL paper is 80 marks)
     carved into the ruler in amber. */
  const qTicks = useMemo(() => rulerTicks(1, Math.max(1, feas.maxN)), [feas.maxN]);
  const mTicks = useMemo<Tick[]>(() => {
    const ticks: Tick[] = rulerTicks(dMin, dMax).map((t) => ({
      ...t,
      label: t.label !== null && Math.abs(t.at - 80) < 12 && t.at !== 80 ? null : t.label,
    }));
    if (dMin <= 80 && 80 <= dMax) {
      ticks.push({ at: 80, label: "80", tone: "amber" });
    }
    return ticks;
  }, [dMin, dMax]);

  const dot = empty
    ? { bg: "var(--q-faint)", title: "no pool — adjust the filters below" }
    : exact
      ? { bg: "var(--q-green)", title: `exact: ${target.count} questions · ${target.marks} marks are achievable` }
      : { bg: "var(--q-amber)", title: `will snap to ${snapTarget(feas, target.count, target.marks).count} Q · ${snapTarget(feas, target.count, target.marks).marks} M` };

  return (
    <section className="pt-glass p-3.5 mb-1" aria-label="Paper target">
      <div className="pt-row">
        <div className="pt-val" title="questions in the paper">
          <b>{empty ? "–" : target.count}</b>
          <i>q</i>
        </div>
        <GlassSlider
          value={clamp(target.count, 1, Math.max(1, feas.maxN))}
          min={1}
          max={Math.max(1, feas.maxN)}
          ticks={qTicks}
          ariaLabel="Questions in the paper"
          disabled={empty}
          onChange={setCount}
        />
      </div>

      <div className="pt-row">
        <div className="pt-val" title="total marks">
          <b>{empty ? "–" : target.marks}</b>
          <i>mk</i>
          <span
            className="pt-dot"
            data-beat={!empty && !exact ? "1" : "0"}
            style={{ background: dot.bg }}
            title={dot.title}
          />
        </div>
        <GlassSlider
          value={clamp(target.marks, dMin, Math.max(dMin, dMax))}
          min={dMin}
          max={Math.max(dMin, dMax)}
          bands={rowRuns}
          ticks={mTicks}
          ariaLabel={`Total marks at ${target.count} questions — only reachable totals can be picked`}
          disabled={empty || !rowHas}
          onChange={setMarks}
          snapTo={marksSnap}
          stepFrom={marksStep}
        />
      </div>
    </section>
  );
}
