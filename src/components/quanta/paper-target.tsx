"use client";

/**
 * paper-target.tsx — compact Control-Center rectangular brightness-style sliders.
 *
 * Each control keeps its label and current value in a compact header, with
 * the value repeated as text at the end of the integrated full-height fill.
 * Only the min / max markings sit below the track. Reachability, pointer
 * snapping, keyboard stepping and count-commit re-snapping remain unchanged.
 *
 * The feasibility engine is still folded into the track, quietly:
 *   - the marks trough's domain IS the reachable band at the chosen
 *     question count (dMin..dMax), so the numerals under the ends are the
 *   - the fill runs edge-to-edge from the left cap to the thumb, and the
 *     thumb only ever rests on reachable totals (drag snaps through
 *     `nearestMarks`, arrows step through `nextReachable`);
 *   - reachable totals AHEAD of the thumb glow faintly inside the trough —
 *     you can see there is room to grow, and where it ends;
 *   - committing a question count re-snaps marks via `snapTarget`, so the
 *     pair on screen is always buildable;
 *   - the amber hairline is the measured real-paper line (80 marks).
 * The status dot beside the value: green = exact, amber = will snap,
 * faint = no pool.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuanta, matches } from "@/lib/store";
import {
  nearestMarks,
  nextReachable,
  reachability,
  snapTarget,
  totalMarks,
  type Feasibility,
} from "@/lib/assemble";

/* ------------------------------------------------------------ local bits */

function hasBit(row: Uint32Array, s: number): boolean {
  return s >= 0 && s < row.length * 32 && (row[s >> 5] & (1 << (s & 31))) !== 0;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Runs of consecutive reachable sums — the glow-ahead segments. */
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

/* ------------------------------------------------ rectangular slider */

/**
 * One control-center row: label + value on top, a 26px rounded-rectangle trough with
 * a full-height fill running to the thumb, the value on the thumb, and the
 * min / max numerals under the ends. Pointer drags snap through `snapTo`
 * (marks: nearest reachable total); keyboard steps through `stepFrom`
 * (marks: next reachable, so arrows visibly skip impossible numbers).
 */
function RectSlider({
  label,
  value,
  min,
  max,
  ariaLabel,
  disabled,
  glowAhead,
  onChange,
  snapTo,
  stepFrom,
  stepper,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  ariaLabel: string;
  disabled?: boolean;
  /** faint reachable segments ahead of the thumb (marks only) */
  glowAhead?: { a: number; b: number }[];
  onChange: (n: number) => void;
  snapTo?: (aim: number) => number | null;
  stepFrom?: (from: number, dir: 1 | -1) => number | null;
  stepper?: (dir: 1 | -1) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const activePointerId = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const span = Math.max(1, max - min);
  const pct = (n: number) => clamp(((n - min) / span) * 100, 0, 100);
  const shown = clamp(value, min, max);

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
    // A null result means there is no reachable value to commit. Never fall
    // back to the raw pointer aim, which could create an impossible target.
    const next = snapTo ? snapTo(aim) : aim;
    if (next === null) return;
    onChange(clamp(next, min, max));
  };

  const step = (dir: 1 | -1, amount = 1) => {
    if (disabled) return;
    let next = value;
    for (let i = 0; i < amount; i++) {
      const candidate = stepFrom ? stepFrom(next, dir) : next + dir;
      if (candidate === null || candidate === next) break;
      next = clamp(candidate, min, max);
    }
    if (next !== value) onChange(next);
  };

  const endPointer = (pointerId: number) => {
    if (activePointerId.current !== pointerId) return;
    activePointerId.current = null;
    setDragging(false);
  };

  return (
    <div className="pt-control" data-disabled={disabled ? "1" : "0"}>
      <div className="pt-control-head">
        <div className="pt-control-name">
          <span className="pt-label">{label}</span>
        </div>
        <div className="pt-value-wrap">
          <span className="pt-value">{disabled ? "—" : value}</span>
        </div>
      </div>

      <div className="pt-slider-stage">
        <div
          ref={trackRef}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={shown}
          aria-valuetext={`${shown} ${label.toLowerCase()}`}
          aria-orientation="horizontal"
          aria-disabled={disabled}
          data-dragging={dragging ? "1" : "0"}
          data-disabled={disabled ? "1" : "0"}
          onPointerDown={(e) => {
            if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
            e.preventDefault();
            activePointerId.current = e.pointerId;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Keep the interaction usable even if capture is unavailable.
            }
            e.currentTarget.focus({ preventScroll: true });
            setDragging(true);
            commitFromPointer(e);
          }}
          onPointerMove={(e) => {
            if (disabled || activePointerId.current !== e.pointerId) return;
            commitFromPointer(e);
          }}
          onPointerUp={(e) => {
            if (activePointerId.current !== e.pointerId) return;
            commitFromPointer(e);
            endPointer(e.pointerId);
          }}
          onPointerCancel={(e) => endPointer(e.pointerId)}
          onLostPointerCapture={(e) => endPointer(e.pointerId)}
          onBlur={() => {
            activePointerId.current = null;
            setDragging(false);
          }}
          onKeyDown={(e) => {
            if (disabled) return;
            if (e.key === "ArrowRight" || e.key === "ArrowUp") {
              e.preventDefault();
              step(1);
            } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
              e.preventDefault();
              step(-1);
            } else if (e.key === "PageUp") {
              e.preventDefault();
              step(1, 5);
            } else if (e.key === "PageDown") {
              e.preventDefault();
              step(-1, 5);
            } else if (e.key === "Home" || e.key === "End") {
              e.preventDefault();
              const aim = e.key === "Home" ? min : max;
              const next = snapTo ? snapTo(aim) : aim;
              if (next !== null) onChange(clamp(next, min, max));
            }
          }}
          className="pt-track"
        >
          <span aria-hidden className="pt-trough">
            {(glowAhead ?? []).map((r) => (
              <span
                key={r.a}
                className="pt-ahead"
                style={{ left: `${pct(r.a)}%`, width: `${pct(r.b) - pct(r.a)}%` }}
              />
            ))}
          </span>
          <span aria-hidden className="pt-fill" style={{ width: `${pct(shown)}%` }} />
          <span aria-hidden className="pt-fill-value">{disabled ? "—" : value}</span>
        </div>
      </div>

      <div className="pt-slider-footer">
        {stepper && (
          <span className="pt-stepper" role="group" aria-label={`Adjust ${label.toLowerCase()}`}>
            <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} disabled={disabled || value <= min} onClick={() => stepper(-1)}>−</button>
          </span>
        )}
        <div className="pt-scale" aria-hidden>
          <span>{disabled ? "—" : min}</span>
          <span>{disabled ? "—" : max}</span>
        </div>
        {stepper && (
          <span className="pt-stepper" aria-hidden="true">
            <button type="button" aria-label={`Increase ${label.toLowerCase()}`} disabled={disabled || value >= max} onClick={() => stepper(1)}>+</button>
          </span>
        )}
      </div>

    </div>
  );
}

/* --------------------------------------------------- Paper Target section */

export function PaperTargetSection() {
  const questions = useQuanta((s) => s.questions);
  const filters = useQuanta((s) => s.filters);
  const target = useQuanta((s) => s.target);
  const setTarget = useQuanta((s) => s.setTarget);
  const [mode, setMode] = useState<"questions" | "marks" | "both">("both");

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

  // Keep the stored target aligned with the currently filtered pool. Without
  // this, a previously valid count can exceed the new slider range and the
  // displayed count and marks domain can silently disagree.
  useEffect(() => {
    if (empty || feas.maxN < 1) return;
    const next = snapTarget(feas, clamp(target.count, 1, feas.maxN), target.marks);
    if (next.count !== target.count || next.marks !== target.marks) {
      setTarget(next);
    }
  }, [empty, feas, setTarget, target.count, target.marks]);

  const row = countRow > 0 ? feas.rows[countRow] : null;
  const rowHas = !!row && row.some((w) => w !== 0);

  /** Reachable domain at the chosen question count — the marks trough's
   *  world. The end numerals ARE this band. */
  const rowRuns = useMemo(() => (row && rowHas ? runsOf(row, feas.maxM) : []), [row, rowHas, feas.maxM]);
  const dMin = rowRuns.length ? rowRuns[0].a : 0;
  const dMax = rowRuns.length ? rowRuns[rowRuns.length - 1].b : 1;
  const marksSnap = useCallback(
    (aim: number) => (rowHas ? nearestMarks(feas, countRow, aim) : null),
    [feas, rowHas, countRow],
  );
  const marksStep = useCallback(
    (from: number, dir: 1 | -1) => (rowHas ? nextReachable(feas, countRow, from, dir) : null),
    [feas, rowHas, countRow],
  );

  /** Committing a question count re-snaps marks to the nearest reachable
   *  total at that count — the pair shown by the sliders is always buildable. */
  const setCount = (n: number) => setTarget(snapTarget(feas, n, target.marks));
  const setMarks = (m: number) => setTarget({ count: countRow, marks: m });

  const stepQuestion = (dir: 1 | -1) => setCount(clamp(target.count + dir, 1, Math.max(1, feas.maxN)));
  const stepMark = (dir: 1 | -1) => {
    const next = marksStep(target.marks, dir);
    if (next !== null) setMarks(next);
  };

  return (
    <section className="pt-glass" aria-label="Paper target">
      <div className="pt-card-head">
        <h3 className="pt-title">Paper target</h3>
        <div className="pt-mode-switch" role="group" aria-label="Paper target controls">
          <button type="button" className={mode === "questions" ? "is-active" : ""} aria-pressed={mode === "questions"} onClick={() => setMode("questions")}>Questions</button>
          <button type="button" className={mode === "marks" ? "is-active" : ""} aria-pressed={mode === "marks"} onClick={() => setMode("marks")}>Marks</button>
          <button type="button" className={mode === "both" ? "is-active" : ""} aria-pressed={mode === "both"} onClick={() => setMode("both")}>Both</button>
        </div>
      </div>

      <div className="pt-controls">
        {(mode === "questions" || mode === "both") && (
          <RectSlider
            label="Questions"
            value={target.count}
            min={1}
            max={Math.max(1, feas.maxN)}
            ariaLabel="Questions in the paper"
            disabled={empty}
            onChange={setCount}
            stepper={stepQuestion}
          />
        )}
        {(mode === "marks" || mode === "both") && (
          <RectSlider
            label="Total marks"
            value={target.marks}
            min={dMin}
            max={Math.max(dMin, dMax)}
            ariaLabel={`Total marks at ${target.count} questions — only reachable totals can be picked`}
            disabled={empty || !rowHas}
            glowAhead={rowRuns}
            onChange={setMarks}
            snapTo={marksSnap}
            stepFrom={marksStep}
            stepper={stepMark}
          />
        )}
      </div>
    </section>
  );
}
