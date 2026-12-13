"use client";

/**
 * paper-target.tsx — compact Control-Center capsule sliders.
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

import { useCallback, useMemo, useRef, useState } from "react";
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

/* ---------------------------------------------------------- pill slider */

/**
 * One control-center row: label + value on top, a 26px capsule trough with
 * a full-height fill running to the thumb, the value on the thumb, and the
 * min / max numerals under the ends. Pointer drags snap through `snapTo`
 * (marks: nearest reachable total); keyboard steps through `stepFrom`
 * (marks: next reachable, so arrows visibly skip impossible numbers).
 */
function PillSlider({
  label,
  value,
  min,
  max,
  ariaLabel,
  disabled,
  glowAhead,
  notchAt,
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
  /** a hairline marker inside the trough (the real-paper 80-mark line) */
  notchAt?: number;
  onChange: (n: number) => void;
  snapTo?: (aim: number) => number | null;
  stepFrom?: (from: number, dir: 1 | -1) => number | null;
  stepper?: (dir: 1 | -1) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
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
    <div className="pt-control" data-disabled={disabled ? "1" : "0"}>
      <div className="pt-control-head">
        <div className="pt-control-name">
          <span className="pt-label">{label}</span>
        </div>
        <div className="pt-value-wrap">
          <span className="pt-value">{disabled ? "—" : value}</span>
          {stepper && (
            <span className="pt-stepper" aria-label={`Adjust ${label.toLowerCase()}`}>
              <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} disabled={disabled || value <= min} onClick={() => stepper(-1)}>−</button>
              <button type="button" aria-label={`Increase ${label.toLowerCase()}`} disabled={disabled || value >= max} onClick={() => stepper(1)}>+</button>
            </span>
          )}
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
            } else if (e.key === "Home" || e.key === "End") {
              e.preventDefault();
              const aim = e.key === "Home" ? min : max;
              const n = snapTo ? snapTo(aim) : aim;
              if (n !== null) onChange(n);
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
          {notchAt !== undefined && notchAt >= min && notchAt <= max && (
            <span aria-hidden className="pt-notch" style={{ left: `${pct(notchAt)}%` }} />
          )}
          <span aria-hidden className="pt-thumb" style={{ left: `max(42px, ${pct(shown)}%)` }}>
            {disabled ? "—" : value}
          </span>
        </div>
      </div>

      <div className="pt-scale" aria-hidden>
        <span>{disabled ? "—" : min}</span>
        <span>{disabled ? "—" : max}</span>
      </div>

    </div>
  );
}

/* ------------------------------------------------------ the control pill */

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
  const row = countRow > 0 ? feas.rows[countRow] : null;
  const rowHas = !!row && row.some((w) => w !== 0);

  /** Reachable domain at the chosen question count — the marks trough's
   *  world. The end numerals ARE this band. */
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
          <PillSlider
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
          <PillSlider
            label="Total marks"
            value={target.marks}
            min={dMin}
            max={Math.max(dMin, dMax)}
            ariaLabel={`Total marks at ${target.count} questions — only reachable totals can be picked`}
            disabled={empty || !rowHas}
            glowAhead={rowRuns}
            notchAt={80}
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
