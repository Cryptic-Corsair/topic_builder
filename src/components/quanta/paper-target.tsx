"use client";

/**
 * Paper target — React implementation of the supplied HTML module.
 * The visual system, segmented mode switch, spring-driven meniscus sliders,
 * glass step buttons, presets and summary follow the HTML reference. The
 * values remain connected to Quanta's filtered question pool and exact
 * question-count / marks feasibility solver.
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

const BEAD = 48;
const SPRING_STIFFNESS = 220;
const SPRING_DAMPING = 22;
const QUESTION_PRESETS = [5, 10, 20, 40];
const MARK_PRESETS = [15, 30, 45, 80];

type Mode = "questions" | "marks" | "both";
type Metric = "q" | "m";

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(value)));

function hasBit(row: Uint32Array, sum: number): boolean {
  return sum >= 0 && sum < row.length * 32 && (row[sum >> 5] & (1 << (sum & 31))) !== 0;
}

/** Consecutive achievable mark totals, used to derive the selected row's range. */
function reachableRuns(row: Uint32Array | null, maxMarks: number) {
  if (!row) return [];
  const runs: { start: number; end: number }[] = [];
  let start = -1;
  for (let marks = 0; marks <= maxMarks; marks++) {
    const reachable = hasBit(row, marks);
    if (reachable && start < 0) start = marks;
    if (!reachable && start >= 0) {
      runs.push({ start, end: marks - 1 });
      start = -1;
    }
  }
  if (start >= 0) runs.push({ start, end: maxMarks });
  return runs;
}

function QuestionIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="10" y1="6" x2="21" y2="6" />
      <line x1="10" y1="12" x2="21" y2="12" />
      <line x1="10" y1="18" x2="21" y2="18" />
      <path d="M4 6h1v4" />
      <path d="M4 10h2" />
      <path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />
    </svg>
  );
}

function TargetIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  );
}

function StepIcon({ plus }: { plus: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      {plus ? (
        <>
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </>
      ) : (
        <line x1="5" y1="12" x2="19" y2="12" />
      )}
    </svg>
  );
}

function AnimatedSlider({
  metric,
  label,
  value,
  min,
  max,
  disabled,
  ariaLabel,
  onChange,
  snapTo,
  stepFrom,
}: {
  metric: Metric;
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  ariaLabel: string;
  onChange: (next: number) => void;
  snapTo?: (aim: number) => number | null;
  stepFrom?: (from: number, direction: 1 | -1) => number | null;
}) {
  const sliderRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const meniscusRef = useRef<SVGPathElement>(null);
  const darkLayerRef = useRef<HTMLDivElement>(null);
  const lightLayerRef = useRef<HTMLDivElement>(null);
  const activePointerId = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const mountedRef = useRef(false);
  const lastFractionRef = useRef<number | null>(null);
  const modelRef = useRef({ value, min, max });
  const animationRef = useRef({
    fraction: 0,
    velocity: 0,
    flex: 0,
    flexVelocity: 0,
    frame: null as number | null,
    lastTime: null as number | null,
  });

  modelRef.current = { value, min, max };

  const valueToFraction = useCallback((raw: number) => {
    const model = modelRef.current;
    return Math.max(0, Math.min(1, (raw - model.min) / Math.max(1, model.max - model.min)));
  }, []);

  const fractionToValue = useCallback((fraction: number) => {
    const model = modelRef.current;
    const bounded = Math.max(0, Math.min(1, fraction));
    return clamp(model.min + bounded * (model.max - model.min), model.min, model.max);
  }, []);

  const renderFrame = useCallback((fraction: number, flexImpulse: number) => {
    const fill = fillRef.current;
    const meniscus = meniscusRef.current;
    const darkLayer = darkLayerRef.current;
    const lightLayer = lightLayerRef.current;
    if (!fill || !darkLayer || !lightLayer) return;

    const bounded = Math.max(0, Math.min(1, fraction));
    const flex = Math.max(-1, Math.min(1, flexImpulse));
    const controlX = Math.max(2, Math.min(16, 14 + flex * 5.5)).toFixed(2);
    if (meniscus) meniscus.setAttribute("d", `M 0 0 Q ${controlX} 24 0 48 Z`);

    const edge = `calc(${BEAD}px + (100% - ${BEAD}px) * ${bounded.toFixed(5)})`;
    const flexOffset = (flex * 6.5).toFixed(1);
    fill.style.width = `calc(${edge} + 10px)`;
    fill.style.transition = "none";

    darkLayer.style.clipPath =
      `polygon(0% 0%, ${edge} 0%, calc(${edge} + ${flexOffset}px) 50%, ${edge} 100%, 0% 100%)`;
    darkLayer.style.transition = "none";
    lightLayer.style.clipPath =
      `polygon(${edge} 0%, 100% 0%, 100% 100%, ${edge} 100%, calc(${edge} + ${flexOffset}px) 50%)`;
    lightLayer.style.transition = "none";
  }, []);

  const frameRef = useRef<(now: number) => void>(() => undefined);
  frameRef.current = (now: number) => {
    const animation = animationRef.current;
    if (animation.lastTime === null) animation.lastTime = now;
    const dt = Math.min(0.032, Math.max(0.001, (now - animation.lastTime) / 1000));
    animation.lastTime = now;

    const targetFraction = draggingRef.current
      ? (lastFractionRef.current ?? valueToFraction(modelRef.current.value))
      : valueToFraction(modelRef.current.value);
    const targetFlex = draggingRef.current ? animation.flex : 0;

    const forceFraction =
      (targetFraction - animation.fraction) * SPRING_STIFFNESS -
      animation.velocity * SPRING_DAMPING;
    animation.velocity += forceFraction * dt;
    animation.fraction += animation.velocity * dt;

    const forceFlex = (targetFlex - animation.flex) * 260 - animation.flexVelocity * 24;
    animation.flexVelocity += forceFlex * dt;
    animation.flex += animation.flexVelocity * dt;

    renderFrame(animation.fraction, animation.flex);

    const settledFraction =
      Math.abs(targetFraction - animation.fraction) < 0.0005 &&
      Math.abs(animation.velocity) < 0.002;
    const settledFlex =
      Math.abs(targetFlex - animation.flex) < 0.002 &&
      Math.abs(animation.flexVelocity) < 0.01;

    if (!draggingRef.current && settledFraction && settledFlex) {
      animation.fraction = targetFraction;
      animation.velocity = 0;
      animation.flex = 0;
      animation.flexVelocity = 0;
      renderFrame(animation.fraction, 0);
      animation.frame = null;
      animation.lastTime = null;
      return;
    }

    animation.frame = requestAnimationFrame((time) => frameRef.current(time));
  };

  const startSpringLoop = useCallback(() => {
    const animation = animationRef.current;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      animation.fraction = draggingRef.current
        ? (lastFractionRef.current ?? valueToFraction(modelRef.current.value))
        : valueToFraction(modelRef.current.value);
      animation.velocity = 0;
      animation.flex = 0;
      animation.flexVelocity = 0;
      renderFrame(animation.fraction, 0);
      return;
    }
    if (animation.frame === null) {
      animation.lastTime = null;
      animation.frame = requestAnimationFrame((time) => frameRef.current(time));
    }
  }, [renderFrame, valueToFraction]);

  useEffect(() => {
    const animation = animationRef.current;
    if (!mountedRef.current) {
      mountedRef.current = true;
      animation.fraction = valueToFraction(value);
      animation.velocity = 0;
      animation.flex = 0;
      animation.flexVelocity = 0;
      renderFrame(animation.fraction, 0);
      return;
    }
    startSpringLoop();
  }, [value, min, max, renderFrame, valueToFraction, startSpringLoop]);

  useEffect(() => {
    const onWindowBlur = () => {
      if (activePointerId.current === null) return;
      const pointerId = activePointerId.current;
      activePointerId.current = null;
      draggingRef.current = false;
      setIsDragging(false);
      lastFractionRef.current = null;
      try {
        if (sliderRef.current?.hasPointerCapture(pointerId)) {
          sliderRef.current.releasePointerCapture(pointerId);
        }
      } catch {
        // The browser may already have released capture.
      }
      startSpringLoop();
    };
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("blur", onWindowBlur);
      if (animationRef.current.frame !== null) {
        cancelAnimationFrame(animationRef.current.frame);
      }
    };
  }, [startSpringLoop]);

  const clientXToFraction = (clientX: number) => {
    const rect = sliderRef.current?.getBoundingClientRect();
    if (!rect?.width) return 0;
    const usableWidth = Math.max(1, rect.width - BEAD);
    return Math.max(0, Math.min(1, (clientX - rect.left - BEAD) / usableWidth));
  };

  const commitPointerValue = (clientX: number) => {
    const fraction = clientXToFraction(clientX);
    const raw = fractionToValue(fraction);
    const next = snapTo ? snapTo(raw) : raw;
    if (next !== null) onChange(clamp(next, min, max));
  };

  const releasePointer = (pointerId: number) => {
    if (activePointerId.current !== pointerId) return;
    activePointerId.current = null;
    draggingRef.current = false;
    setIsDragging(false);
    lastFractionRef.current = null;
    try {
      if (sliderRef.current?.hasPointerCapture(pointerId)) {
        sliderRef.current.releasePointerCapture(pointerId);
      }
    } catch {
      // The browser may already have released capture.
    }
    startSpringLoop();
  };

  const stepBy = (direction: 1 | -1, amount = 1) => {
    if (disabled) return;
    let next = value;
    for (let i = 0; i < amount; i++) {
      const candidate = stepFrom ? stepFrom(next, direction) : next + direction;
      if (candidate === null || candidate === next) break;
      next = clamp(candidate, min, max);
    }
    if (next !== value) onChange(next);
  };

  const setEndpoint = (endpoint: "min" | "max") => {
    const aim = endpoint === "min" ? min : max;
    const next = snapTo ? snapTo(aim) : aim;
    if (next !== null) onChange(clamp(next, min, max));
  };

  return (
    <section className="ptx-slider-block" aria-label={`Pick number of ${label.toLowerCase()}`}>
      <div className="ptx-row-head">
        <div className="ptx-row-label">
          {metric === "q" ? <QuestionIcon /> : <TargetIcon />}
          <span>{metric === "q" ? "Pick number of questions" : "Pick number of marks"}</span>
        </div>
        <div className="ptx-readout">
          <span className="ptx-readout-value">{disabled ? "—" : value}</span>
          <span className="ptx-readout-max">{disabled ? "" : `/ ${max}`}</span>
        </div>
      </div>

      <div className="ptx-slider-row">
        <button
          type="button"
          className="ptx-glass-step-btn ptx-focusable"
          aria-label={`Decrease number of ${label.toLowerCase()} by 1`}
          disabled={disabled || value <= min}
          onClick={() => stepBy(-1)}
        >
          <StepIcon plus={false} />
        </button>

        <div
          ref={sliderRef}
          className={`ptx-slider ptx-focusable${disabled ? " is-disabled" : ""}${isDragging ? " is-dragging" : ""}`}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={clamp(value, min, max)}
          aria-valuetext={`${value} ${label.toLowerCase()}`}
          aria-orientation="horizontal"
          aria-disabled={disabled}
          onPointerDown={(event) => {
            if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
            event.preventDefault();
            activePointerId.current = event.pointerId;
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              // Keep pointer interaction usable if capture is unavailable.
            }
            event.currentTarget.focus({ preventScroll: true });
            draggingRef.current = true;
            setIsDragging(true);
            const fraction = clientXToFraction(event.clientX);
            lastFractionRef.current = fraction;
            animationRef.current.flex = 0.2;
            commitPointerValue(event.clientX);
            startSpringLoop();
          }}
          onPointerMove={(event) => {
            if (activePointerId.current !== event.pointerId) return;
            const fraction = clientXToFraction(event.clientX);
            const previous = lastFractionRef.current;
            lastFractionRef.current = fraction;
            animationRef.current.flex = Math.max(-1, Math.min(1, (previous === null ? 0 : fraction - previous) * 24));
            commitPointerValue(event.clientX);
            startSpringLoop();
          }}
          onPointerUp={(event) => {
            if (activePointerId.current !== event.pointerId) return;
            commitPointerValue(event.clientX);
            releasePointer(event.pointerId);
          }}
          onPointerCancel={(event) => releasePointer(event.pointerId)}
          onLostPointerCapture={(event) => releasePointer(event.pointerId)}
          onKeyDown={(event) => {
            if (disabled) return;
            if (event.key === "ArrowRight" || event.key === "ArrowUp") {
              event.preventDefault();
              stepBy(1);
            } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
              event.preventDefault();
              stepBy(-1);
            } else if (event.key === "PageUp") {
              event.preventDefault();
              stepBy(1, 5);
            } else if (event.key === "PageDown") {
              event.preventDefault();
              stepBy(-1, 5);
            } else if (event.key === "Home") {
              event.preventDefault();
              setEndpoint("min");
            } else if (event.key === "End") {
              event.preventDefault();
              setEndpoint("max");
            }
          }}
        >
          <div ref={fillRef} className="ptx-slider-fill-wrap" aria-hidden="true">
            <div className="ptx-slider-fill-body" />
            <svg className="ptx-meniscus-cap" viewBox="0 0 18 48" preserveAspectRatio="none">
              <path ref={meniscusRef} d="M 0 0 Q 14 24 0 48 Z" fill="#f9f9f6" />
            </svg>
          </div>

          <div ref={darkLayerRef} className="ptx-num-layer ptx-num-dark" aria-hidden="true">
            <span className="ptx-num-value">{disabled ? "—" : value}</span>
          </div>
          <div ref={lightLayerRef} className="ptx-num-layer ptx-num-light" aria-hidden="true">
            <span className="ptx-num-value">{disabled ? "—" : value}</span>
          </div>
          <div className="ptx-slider-rim" aria-hidden="true" />
        </div>

        <button
          type="button"
          className="ptx-glass-step-btn ptx-focusable"
          aria-label={`Increase number of ${label.toLowerCase()} by 1`}
          disabled={disabled || value >= max}
          onClick={() => stepBy(1)}
        >
          <StepIcon plus />
        </button>
      </div>
    </section>
  );
}

function PresetButton({
  metric,
  value,
  active,
  disabled,
  onClick,
}: {
  metric: Metric;
  value: number;
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="ptx-preset-pill ptx-focusable"
      data-metric={metric}
      aria-pressed={active}
      aria-label={`Set number of ${metric === "q" ? "questions" : "marks"} to ${value}`}
      disabled={disabled}
      onClick={onClick}
    >
      {value}
    </button>
  );
}

export function PaperTargetSection() {
  const questions = useQuanta((state) => state.questions);
  const filters = useQuanta((state) => state.filters);
  const target = useQuanta((state) => state.target);
  const setTarget = useQuanta((state) => state.setTarget);
  const [mode, setMode] = useState<Mode>("questions");

  const pool = useMemo(
    () => questions.filter((question) => matches(question, filters)),
    [questions, filters],
  );
  const poolTotal = useMemo(() => totalMarks(pool), [pool]);
  const maxN = Math.min(pool.length, 40);
  const maxQuestionMarks = useMemo(
    () => pool.reduce((maximum, question) => Math.max(maximum, question.totalMarks), 0),
    [pool],
  );
  const maxM = maxN > 0 ? Math.min(poolTotal, maxN * Math.max(1, maxQuestionMarks)) : 1;
  const feasibility = useMemo<Feasibility>(
    () =>
      pool.length
        ? reachability(pool, maxN, maxM)
        : { rows: [new Uint32Array(2)], maxN: 0, maxM: 1 },
    [pool, maxN, maxM],
  );

  const empty = pool.length === 0;
  const countValue = empty ? 1 : clamp(target.count, 1, Math.max(1, maxN));

  useEffect(() => {
    if (empty || maxN < 1) return;
    const next = snapTarget(feasibility, countValue, target.marks);
    if (next.count !== target.count || next.marks !== target.marks) {
      setTarget(next);
    }
  }, [empty, maxN, feasibility, countValue, target.count, target.marks, setTarget]);

  const row = !empty && countValue > 0 ? feasibility.rows[countValue] ?? null : null;
  const rowHas = !!row && row.some((word) => word !== 0);
  const markRuns = useMemo(
    () => (rowHas ? reachableRuns(row, feasibility.maxM) : []),
    [row, rowHas, feasibility.maxM],
  );
  const minMarks = markRuns.length ? markRuns[0].start : 1;
  const maxMarks = markRuns.length ? markRuns[markRuns.length - 1].end : 1;

  const setCount = useCallback(
    (nextCount: number) => {
      if (empty) return;
      setTarget(snapTarget(feasibility, clamp(nextCount, 1, maxN), target.marks));
    },
    [empty, feasibility, maxN, setTarget, target.marks],
  );

  const setMarks = useCallback(
    (nextMarks: number) => {
      if (empty || !rowHas) return;
      const snapped = nearestMarks(feasibility, countValue, nextMarks);
      if (snapped !== null) setTarget({ count: countValue, marks: snapped });
    },
    [empty, rowHas, feasibility, countValue, setTarget],
  );

  const marksSnap = useCallback(
    (aim: number) => (rowHas ? nearestMarks(feasibility, countValue, aim) : null),
    [rowHas, feasibility, countValue],
  );
  const marksStep = useCallback(
    (from: number, direction: 1 | -1) =>
      rowHas ? nextReachable(feasibility, countValue, from, direction) : null,
    [rowHas, feasibility, countValue],
  );

  const questionPresets = useMemo(
    () =>
      [...new Set(QUESTION_PRESETS.map((preset) => clamp(preset, 1, Math.max(1, maxN))))],
    [maxN],
  );
  const markPresets = useMemo(
    () =>
      [...new Set(
        MARK_PRESETS
          .map((preset) => (rowHas ? nearestMarks(feasibility, countValue, preset) : null))
          .filter((preset): preset is number => preset !== null),
      )],
    [rowHas, feasibility, countValue],
  );

  const applyPreset = (metric: Metric, preset: number) => {
    if (metric === "q") setCount(preset);
    else setMarks(preset);
  };

  const summary =
    mode === "questions"
      ? `${target.count} / ${maxN} questions`
      : mode === "marks"
        ? `${target.marks} / ${maxMarks} marks`
        : `${target.count}/${maxN} questions · ${target.marks}/${maxMarks} marks`;

  return (
    <section className="ptx-card" aria-label="Paper target configuration">
      <header className="ptx-card-header">
        <div className="ptx-card-title">
          <TargetIcon />
          <h3>Paper target</h3>
        </div>
      </header>

      <div className="ptx-divider" />

      <div className="ptx-card-body">
        <div className="ptx-mode-track" role="group" aria-label="Target mode">
          <div
            className="ptx-mode-thumb"
            style={{ transform: `translateX(${mode === "questions" ? 0 : mode === "marks" ? 100 : 200}%)` }}
            aria-hidden="true"
          />
          {(["questions", "marks", "both"] as const).map((item) => (
            <button
              key={item}
              type="button"
              className="ptx-mode-btn ptx-focusable"
              aria-pressed={mode === item}
              onClick={() => setMode(item)}
            >
              {item === "questions" ? <><QuestionIcon /><span>Questions</span></> : item === "marks" ? <><TargetIcon /><span>Marks</span></> : <span>Both</span>}
            </button>
          ))}
        </div>

        <div className="ptx-slider-stack">
          <div className={mode === "marks" ? "ptx-hidden" : ""}>
            <AnimatedSlider
              metric="q"
              label="questions"
              value={target.count}
              min={1}
              max={Math.max(1, maxN)}
              disabled={empty}
              ariaLabel="Pick number of questions"
              onChange={setCount}
            />
          </div>

          <div className={mode === "questions" ? "ptx-hidden" : ""}>
            <AnimatedSlider
              metric="m"
              label="marks"
              value={target.marks}
              min={minMarks}
              max={Math.max(minMarks, maxMarks)}
              disabled={empty || !rowHas}
              ariaLabel={`Pick number of marks at ${countValue} questions. Only achievable totals can be selected.`}
              onChange={setMarks}
              snapTo={marksSnap}
              stepFrom={marksStep}
            />
          </div>
        </div>

        <div className="ptx-presets-group" aria-label="Quick presets">
          {mode !== "marks" && (
            <div className={mode === "both" ? "ptx-preset-subrow" : "ptx-presets-row"} role="group" aria-label="Questions presets">
              {mode === "both" && <span className="ptx-preset-sublabel">Q</span>}
              {questionPresets.map((preset) => (
                <PresetButton
                  key={preset}
                  metric="q"
                  value={preset}
                  active={target.count === preset}
                  disabled={empty}
                  onClick={() => applyPreset("q", preset)}
                />
              ))}
            </div>
          )}
          {mode !== "questions" && (
            <div className={mode === "both" ? "ptx-preset-subrow" : "ptx-presets-row"} role="group" aria-label="Marks presets">
              {mode === "both" && <span className="ptx-preset-sublabel">M</span>}
              {markPresets.map((preset) => (
                <PresetButton
                  key={preset}
                  metric="m"
                  value={preset}
                  active={target.marks === preset}
                  disabled={empty || !rowHas}
                  onClick={() => applyPreset("m", preset)}
                />
              ))}
            </div>
          )}
        </div>

        <div className="ptx-summary-bar" aria-live="polite">
          <span className="ptx-summary-value">{empty ? "No questions match the current filters" : summary}</span>
        </div>
      </div>
    </section>
  );
}
