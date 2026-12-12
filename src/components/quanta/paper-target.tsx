"use client";

/**
 * paper-target.tsx — the paper target, rebuilt (D22).
 *
 * Sits FIRST in the left rail: the paper's size is the first decision, the
 * filters below choose the material. The target is a PAIR — exactly
 * `count` questions · `marks` marks (14 Q · 57 M) — and everything on
 * screen is feasibility-driven from the live pool:
 *
 *   - both steppers are linked to the subset-sum reachability of the pool
 *     (the marks stepper only steps onto achievable totals);
 *   - the marks ribbon shows WHICH totals exist at the chosen question
 *     count (dense bands, hatched gaps);
 *   - the constellation map plots every achievable paper the pool can make
 *     (questions × marks) — aim anywhere, click to set both values;
 *   - presets are measured from the real sessions in the pool (every real
 *     paper is 80 marks — the pipeline's ground truth), then snapped.
 *
 * The engine (assemble.ts) lands the pair exactly when achievable and
 * snaps to the nearest achievable pair otherwise; this UI computes the same
 * math live so the user never aims at a target that can't be built — and
 * when they do (typing a wild number), it says exactly what will happen.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuanta, matches } from "@/lib/store";
import {
  MINUTES_PER_MARK,
  nearestMarks,
  nextReachable,
  reachability,
  reachableAt,
  snapForPool,
  snapTarget,
  totalMarks,
  type Feasibility,
  type PaperTarget,
} from "@/lib/assemble";
import { Target, Hash, Sigma, Minus, Plus, Timer, Gauge, Database } from "lucide-react";

/* ------------------------------------------------------------ local bits */

function hasBit(row: Uint32Array, s: number): boolean {
  return s >= 0 && s < row.length * 32 && (row[s >> 5] & (1 << (s & 31))) !== 0;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Runs of consecutive reachable sums — the ribbon's visible bands. */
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

function SectionHead({
  icon: Icon,
  children,
  right,
}: {
  icon: React.ComponentType<{ size?: number | string }>;
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 mb-2.5">
      <div className="flex items-center gap-2 min-w-0">
        <span className="grid place-items-center w-[22px] h-[22px] rounded-md bg-q-accentsoft text-q-accent shrink-0">
          <Icon size={12} />
        </span>
        <span className="q-label">{children}</span>
      </div>
      {right}
    </div>
  );
}

/** Exact ✓ / snapped ⚠ / empty pool — the target's health, at a glance. */
function FitBadge({ state, snapped }: { state: "exact" | "snap" | "empty"; snapped: PaperTarget | null }) {
  if (state === "empty") return <span className="q-tag text-q-faint">no pool</span>;
  if (state === "exact")
    return (
      <span className="q-tag text-q-green bg-q-green/10 rounded-full px-2 py-1 inline-flex items-center gap-1.5">
        <span className="w-1.5 h-1.5 rounded-full bg-q-green" />
        exact
      </span>
    );
  return (
    <span className="q-tag text-q-amber bg-q-ambersoft rounded-full px-2 py-1 inline-flex items-center gap-1.5">
      <span className="w-1.5 h-1.5 rounded-full bg-q-amber" />
      {snapped ? `builds ${snapped.count}·${snapped.marks}` : "snaps"}
    </span>
  );
}

/* ------------------------------------------------------------- steppers */

/** One target dimension — a tactile value well (− value ＋) with a label,
 *  icon and caption. `stepTo` lets the marks well step only onto
 *  ACHIEVAILABLE totals (the stepper visibly skips impossible numbers). */
function TargetStepper({
  icon: Icon,
  label,
  caption,
  value,
  min,
  max,
  onCommit,
  stepTo,
}: {
  icon: React.ComponentType<{ size?: number | string }>;
  label: string;
  caption: string;
  value: number;
  min: number;
  max: number;
  onCommit: (n: number) => void;
  /** custom stepping (marks: next reachable); default ±1 */
  stepTo?: (from: number, dir: 1 | -1) => number | null;
}) {
  const [text, setText] = useState(String(value));
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setText(String(value));
  }
  const disabled = max < min || max <= 0;
  const clampCommit = () => {
    const n = parseInt(text, 10);
    if (Number.isNaN(n)) {
      setText(String(value));
      return;
    }
    onCommit(clamp(n, min, max));
  };
  const step = (d: 1 | -1) => {
    if (disabled) return;
    const to = stepTo ? stepTo(value, d) : value + d;
    if (to === null) return;
    onCommit(clamp(to, min, max));
  };
  const stepper =
    "grid place-items-center w-7 h-7 rounded-lg border border-q-line bg-q-panel text-q-muted " +
    "hover:text-q-ink hover:border-q-linestrong active:scale-90 transition-all q-shadow-sm disabled:opacity-30 disabled:pointer-events-none";
  return (
    <div className="rounded-xl border border-q-line bg-q-panel2/40 p-2.5">
      <div className="flex items-center gap-1.5 mb-2">
        <span className="grid place-items-center w-[18px] h-[18px] rounded bg-q-accentsoft text-q-accent shrink-0">
          <Icon size={10} />
        </span>
        <span className="q-tag text-q-muted">{label}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <button onClick={() => step(-1)} disabled={disabled || value <= min} aria-label={`Fewer ${label}`} className={stepper}>
          <Minus size={13} />
        </button>
        <input
          value={text}
          inputMode="numeric"
          disabled={disabled}
          aria-label={`${label} target`}
          onChange={(e) => {
            const t = e.target.value.replace(/[^0-9]/g, "").slice(0, 4);
            setText(t);
            const n = parseInt(t, 10);
            if (t && Number.isFinite(n) && n >= min && n <= max) onCommit(n);
          }}
          onBlur={clampCommit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              step(e.key === "ArrowUp" ? 1 : -1);
            }
          }}
          className="h-9 w-full min-w-0 text-center rounded-lg border border-q-line bg-q-panel2/60 text-[16px] font-semibold tabular-nums text-q-ink focus:outline-none focus:border-q-accent/60 focus:bg-q-panel transition-colors q-shadow-sm disabled:opacity-40"
        />
        <button onClick={() => step(1)} disabled={disabled || value >= max} aria-label={`More ${label}`} className={stepper}>
          <Plus size={13} />
        </button>
      </div>
      <div className="q-tag text-q-faint mt-1.5 text-center truncate" title={caption}>
        {caption}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- ribbon */

/** The marks ribbon for the current question count: every reachable total
 *  is a lit band, gaps stay dark — you SEE why 57 is impossible at 13
 *  questions. Dragging snaps the thumb onto reachable totals. */
function MarksRibbon({
  row,
  maxM,
  count,
  value,
  snappedValue,
  realMarks,
  onSnap,
}: {
  row: Uint32Array | null;
  maxM: number;
  count: number;
  value: number;
  snappedValue: number | null;
  realMarks: number | null;
  onSnap: (n: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const runs = useMemo(() => (row ? runsOf(row, maxM) : []), [row, maxM]);
  const dMin = runs.length ? runs[0].a : 0;
  const dMax = runs.length ? runs[runs.length - 1].b : 1;
  const pct = (n: number) => `${clamp(((n - dMin) / Math.max(1, dMax - dMin)) * 100, 0, 100)}%`;
  const valueOn = value >= dMin && value <= dMax;
  const snapOn = snappedValue !== null && (snappedValue !== value || !valueOn);

  const valueFromPointer = (e: React.PointerEvent): number | null => {
    const el = trackRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const f = clamp((e.clientX - r.left) / r.width, 0, 1);
    return Math.round(dMin + f * (dMax - dMin));
  };
  const snapFromPointer = (e: React.PointerEvent) => {
    if (!row) return;
    const s = valueFromPointer(e);
    if (s === null) return;
    const near = nearestMarks({ rows: [row], maxN: 0, maxM }, 0, s);
    if (near !== null) onSnap(near);
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="q-tag text-q-faint">Marks at {count} question{count === 1 ? "" : "s"}</span>
        <span className="q-tag text-q-faint tabular-nums">
          {runs.length ? `${dMin}–${dMax} reachable` : "nothing reachable"}
        </span>
      </div>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={row ? 0 : -1}
        aria-label={`Total marks at ${count} questions`}
        aria-valuemin={dMin}
        aria-valuemax={dMax}
        aria-valuenow={snappedValue ?? value}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          snapFromPointer(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) snapFromPointer(e);
        }}
        onKeyDown={(e) => {
          if (!row) return;
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            const to = nextReachable({ rows: [row], maxN: 0, maxM }, 0, value, e.key === "ArrowRight" ? 1 : -1);
            if (to !== null) onSnap(to);
          }
        }}
        className={"relative h-7 rounded-lg border border-q-line bg-q-bg2/70 select-none touch-none " + (row ? "cursor-pointer" : "opacity-50")}
      >
        {/* reachable bands */}
        {runs.map((r) => (
          <span
            key={r.a}
            aria-hidden
            className="absolute top-1/2 -translate-y-1/2 h-[7px] rounded-full bg-gradient-to-r from-q-accent/80 to-q-accentstrong/80 shadow-[0_0_8px_var(--q-accent-ring)]"
            style={{ left: pct(r.a), width: `calc(${(clamp((r.b - r.a) / Math.max(1, dMax - dMin), 0, 1)) * 100}% + 2px)` }}
          />
        ))}
        {/* real-paper marker (measured: every real session is 80 marks) */}
        {realMarks !== null && realMarks >= dMin && realMarks <= dMax && (
          <span
            aria-hidden
            title={`real papers are ${realMarks} marks`}
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[2px] h-[13px] rounded-full bg-q-amber/80"
            style={{ left: pct(realMarks) }}
          />
        )}
        {/* the snapped total — a solid dot */}
        {snapOn && snappedValue !== null && (
          <span
            aria-hidden
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[9px] h-[9px] rounded-full bg-q-accent ring-2 ring-q-panel q-shadow-sm"
            style={{ left: pct(snappedValue) }}
          />
        )}
        {/* the raw aim — solid when reachable, hollow when it can't land */}
        <span
          aria-hidden
          className={
            "absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full transition-[left] duration-100 " +
            (valueOn && !snapOn
              ? "w-[15px] h-[15px] bg-q-accent border-[3px] border-q-panel shadow-[0_1px_4px_rgba(0,0,0,0.22),0_0_0_4px_var(--q-accent-ring)]"
              : "w-[11px] h-[11px] border-2 border-dashed border-q-amber bg-q-panel")
          }
          style={{ left: pct(valueOn ? value : clamp(value, dMin, dMax)) }}
        />
      </div>
      <div className="flex justify-between mt-1.5">
        <span className="q-tag text-q-faint tabular-nums">{runs.length ? dMin : "–"}</span>
        <span className="q-tag text-q-faint tabular-nums">{runs.length ? dMax : "–"}</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------ constellation map */

/** Every achievable paper the pool can make, as a dot cloud (marks ×
 *  questions). The current target is the ring; the star is the measured
 *  real-paper shape. Click anywhere — the nearest achievable pair becomes
 *  the target. */
function TargetMap({
  feas,
  target,
  snapped,
  realPaper,
  onPick,
}: {
  feas: Feasibility;
  target: PaperTarget;
  snapped: PaperTarget;
  realPaper: PaperTarget | null;
  onPick: (t: PaperTarget) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(0);
  const H = 128;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const pad = { l: 22, r: 8, t: 8, b: 15 };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !w) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${H}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, H);

    const css = getComputedStyle(canvas);
    const cAccent = css.getPropertyValue("--q-accent").trim() || "#97b1ff";
    const cLine = css.getPropertyValue("--q-line").trim() || "#272f44";
    const cFaint = css.getPropertyValue("--q-faint").trim() || "#6e7893";
    const cAmber = css.getPropertyValue("--q-amber").trim() || "#d9a45c";
    const cPanel = css.getPropertyValue("--q-panel").trim() || "#141926";

    const { maxM, maxN } = feas;
    const iw = w - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const X = (m: number) => pad.l + (m / maxM) * iw;
    const Y = (n: number) => pad.t + ih - (n / maxN) * ih;

    // axis + gridline step adapts to the canvas width — labels never collide
    const steps = [10, 20, 40, 50, 80, 100, 160, 200, 400, 800];
    const maxLabels = Math.max(2, Math.floor(iw / 30));
    const step = steps.find((s) => maxM / s <= maxLabels) ?? 800;

    // grid — vertical marks guides (heavier at 80, the real-paper line),
    // horizontal question guides every 5
    ctx.lineWidth = 1;
    for (let m = step; m <= maxM; m += step) {
      ctx.strokeStyle = m === 80 ? cAmber : cLine;
      ctx.globalAlpha = m === 80 ? 0.5 : 0.55;
      ctx.beginPath();
      ctx.moveTo(X(m) + 0.5, pad.t);
      ctx.lineTo(X(m) + 0.5, pad.t + ih);
      ctx.stroke();
    }
    if (maxM > 80 && 80 % step !== 0 && 80 > maxM - step) {
      // the 80-mark line still earns its amber guide when it is the last one
      ctx.strokeStyle = cAmber;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(X(80) + 0.5, pad.t);
      ctx.lineTo(X(80) + 0.5, pad.t + ih);
      ctx.stroke();
    }
    for (let n = 5; n <= maxN; n += 5) {
      ctx.strokeStyle = cLine;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.moveTo(pad.l, Y(n) + 0.5);
      ctx.lineTo(pad.l + iw, Y(n) + 0.5);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // the achievable constellation — one dot per (questions, marks) pair
    ctx.fillStyle = cAccent;
    ctx.globalAlpha = 0.55;
    for (let n = 1; n <= maxN; n++) {
      const row = feas.rows[n];
      for (let word = 0; word < row.length; word++) {
        const bits = row[word];
        if (!bits) continue;
        for (let b = 0; b < 32; b++) {
          if (bits & (1 << b)) {
            const s = word * 32 + b;
            if (s === 0 || s > maxM) continue;
            ctx.fillRect(X(s) - 0.8, Y(n) - 0.8, 1.8, 1.8);
          }
        }
      }
    }
    ctx.globalAlpha = 1;

    // axis labels
    ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = cFaint;
    ctx.textAlign = "right";
    for (let n = 5; n <= maxN; n += 5) ctx.fillText(String(n), pad.l - 4, Y(n) + 3);
    ctx.textAlign = "center";
    for (let m = step; m <= maxM; m += step) ctx.fillText(String(m), X(m), H - 4);

    // the real paper — a 4-point star at the measured session shape
    if (realPaper && realPaper.marks <= maxM && realPaper.count <= maxN) {
      const cx = X(realPaper.marks);
      const cy = Y(realPaper.count);
      ctx.fillStyle = cAmber;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const r = i % 2 === 0 ? 5 : 2;
        const a = (Math.PI / 4) * i - Math.PI / 2;
        const px = cx + r * Math.cos(a);
        const py = cy + r * Math.sin(a);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }

    // the raw aim (dashed crosshair) when it differs from the snap
    const aim = clamp(target.marks, 0, maxM);
    const aimN = clamp(target.count, 0, maxN);
    if (aim !== snapped.marks || aimN !== snapped.count) {
      ctx.strokeStyle = cAmber;
      ctx.globalAlpha = 0.75;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(X(aim), pad.t);
      ctx.lineTo(X(aim), pad.t + ih);
      ctx.moveTo(pad.l, Y(aimN));
      ctx.lineTo(pad.l + iw, Y(aimN));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = cAmber;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(X(aim), Y(aimN), 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // the target ring — where the paper will actually land
    ctx.strokeStyle = cAccent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(X(snapped.marks), Y(snapped.count), 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = cPanel;
    ctx.beginPath();
    ctx.arc(X(snapped.marks), Y(snapped.count), 2.5, 0, Math.PI * 2);
    ctx.fill();
  }, [feas, w, target, snapped, realPaper]);

  useEffect(() => {
    draw();
  }, [draw]);

  const pick = (e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const r = canvas.getBoundingClientRect();
    const iw = w - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const m = Math.round(((e.clientX - r.left - pad.l) / iw) * feas.maxM);
    const n = Math.round(((pad.t + ih - (e.clientY - r.top)) / ih) * feas.maxN);
    onPick(snapTarget(feas, n, m));
  };

  return (
    <div ref={wrapRef} className="w-full">
      <div className="flex items-center justify-between mb-1.5">
        <span className="q-tag text-q-faint">Achievable papers — marks × questions</span>
        <span className="q-tag text-q-faint shrink-0">click to aim</span>
      </div>
      <canvas
        ref={canvasRef}
        onClick={pick}
        tabIndex={0}
        role="application"
        aria-label={`Map of achievable papers: marks on the horizontal axis, questions on the vertical. Current target ${snapped.count} questions, ${snapped.marks} marks. Click or press Enter to pick the nearest achievable pair.`}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onPick(snapTarget(feas, target.count, target.marks));
          }
        }}
        className="block w-full rounded-xl border border-q-line bg-q-bg2/60 cursor-crosshair"
        style={{ height: H }}
      />
      <div className="flex items-center gap-3 mt-1.5">
        <span className="q-tag text-q-faint inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-[1px] bg-q-accent" /> achievable
        </span>
        {realPaper && (
          <span className="q-tag text-q-faint inline-flex items-center gap-1">
            <span className="w-1.5 h-1.5 rotate-45 bg-q-amber" /> real paper {realPaper.count} Q · {realPaper.marks} M
          </span>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ the section */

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
  const feas = useMemo(
    () => (pool.length ? reachability(pool, maxN, maxM) : { rows: [new Uint32Array(2)], maxN: 0, maxM: 1 }),
    [pool, maxN, maxM],
  );

  const countRow = clamp(target.count, 0, feas.maxN);
  const row = countRow >= 0 ? feas.rows[countRow] : null;
  const rowHas = row && row.some((w) => w !== 0);
  const exact = pool.length > 0 && reachableAt(feas, target.count, target.marks);
  const snapped = useMemo(() => snapTarget(feas, target.count, target.marks), [feas, target]);
  const nearest = useMemo(
    () => (pool.length ? nearestMarks(feas, Math.min(target.count, feas.maxN), target.marks) : null),
    [feas, target, pool.length],
  );
  const nearDown = nearest !== null && nearest < target.marks ? nearest : null;
  const nearUp = useMemo(() => {
    if (!pool.length || !rowHas) return null;
    // smallest reachable total above the aim
    for (let s = target.marks + 1; s <= feas.maxM; s++) if (hasBit(row!, s)) return s;
    return null;
  }, [pool.length, rowHas, row, target.marks, feas.maxM]);

  /** Real-session calibration — the median (count, marks) shape of the
   *  sessions actually in the pool (measured: every real IAL paper is
   *  80 marks; MCQs are 1 mark each). */
  const realPaper = useMemo(() => {
    if (!pool.length) return null;
    const bySession = new Map<string, { count: number; marks: number }>();
    for (const q of pool) {
      const e = bySession.get(q.sessionKey) ?? { count: 0, marks: 0 };
      e.count++;
      e.marks += q.totalMarks;
      bySession.set(q.sessionKey, e);
    }
    const arr = [...bySession.values()].sort((a, b) => a.marks - b.marks || a.count - b.count);
    const mid = arr[Math.floor((arr.length - 1) / 2)];
    return mid;
  }, [pool]);

  const avgMarks = pool.length ? poolTotal / pool.length : 0;

  /** Presets measured from the pool, snapped so every chip is buildable. */
  const presets = useMemo(() => {
    if (!pool.length || !realPaper) return [] as { key: string; label: string; t: PaperTarget }[];
    const medC = realPaper.count;
    const medM = realPaper.marks;
    return [
      { key: "full", label: "Full paper", t: snapForPool(pool, medC, medM) },
      { key: "half", label: "Half paper", t: snapForPool(pool, Math.max(3, Math.round(medC / 2)), Math.round(medM / 2)) },
      { key: "quiz", label: "Quiz", t: snapForPool(pool, 6, Math.round(6 * avgMarks)) },
      { key: "drill", label: "Drill", t: snapForPool(pool, 4, Math.round(4 * avgMarks)) },
    ];
  }, [pool, realPaper, avgMarks]);

  const setCount = (n: number) => setTarget({ count: n, marks: target.marks });
  const setMarks = (m: number) => setTarget({ count: target.count, marks: m });

  const rowRuns = useMemo(() => (row && rowHas ? runsOf(row, feas.maxM) : []), [row, rowHas, feas.maxM]);
  const rowMin = rowRuns.length ? rowRuns[0].a : 0;
  const rowMax = rowRuns.length ? rowRuns[rowRuns.length - 1].b : 0;

  /** Cover TIME convention (pdf.ts minutesLabel): nearest 5 minutes, floor
   *  10 — the rail stat and the printed paper never disagree. */
  const minutes = Math.max(10, Math.round((snapped.marks * MINUTES_PER_MARK) / 5) * 5);
  const mPerQ = snapped.count > 0 ? snapped.marks / snapped.count : 0;

  const empty = pool.length === 0;

  return (
    <section className="py-3.5 border-b border-q-line">
      <SectionHead
        icon={Target}
        right={<FitBadge state={empty ? "empty" : exact ? "exact" : "snap"} snapped={snapped} />}
      >
        Paper target
      </SectionHead>

      <div className="grid grid-cols-2 gap-2">
        <TargetStepper
          icon={Hash}
          label="Questions"
          caption={empty ? "no pool yet" : `1–${feas.maxN} available`}
          value={target.count}
          min={1}
          max={Math.max(1, feas.maxN)}
          onCommit={setCount}
        />
        <TargetStepper
          icon={Sigma}
          label="Marks"
          caption={exact ? "achievable only" : empty ? "no pool yet" : "aim freely, it snaps"}
          value={target.marks}
          min={1}
          max={Math.max(1, feas.maxM)}
          onCommit={setMarks}
          stepTo={rowHas ? (from, dir) => nextReachable(feas, countRow, from, dir) : undefined}
        />
      </div>

      {/* derived shape of the paper that WILL be built */}
      <div className="grid grid-cols-3 gap-2 mt-2.5">
        <MiniStat icon={Timer} label="Time" value={`${minutes} min`} title="The cover's TIME card — 90 minutes per 80 marks, rounded to the nearest 5" />
        <MiniStat icon={Gauge} label="Marks / Q" value={mPerQ ? mPerQ.toFixed(1) : "–"} title={`Real papers average ${(realPaper ? realPaper.marks / realPaper.count : avgMarks).toFixed(1)}`} />
        <MiniStat icon={Database} label="Pool" value={empty ? "0" : `${pool.length} Q`} title={`${pool.length} questions · ${poolTotal} marks match the filters below`} />
      </div>

      {/* the fit line — what Shuffle & build will actually deliver */}
      <div className="mt-2.5 rounded-lg border border-q-line/70 bg-q-panel2/40 px-3 py-2">
        {empty ? (
          <div className="q-tag text-q-faint">
            No questions match the filters below — the target applies once the pool has material.
          </div>
        ) : exact ? (
          <div className="q-tag text-q-green">
            Exactly {target.count} questions · {target.marks} marks — achievable from your pool.
          </div>
        ) : target.count > feas.maxN ? (
          <div className="q-tag text-q-amber">
            Your pool holds {feas.maxN} questions — the paper builds as {snapped.count} Q · {snapped.marks} M.
          </div>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="q-tag text-q-amber shrink min-w-0">
              {target.marks} M isn&apos;t reachable at {target.count} Q — nearest:
            </span>
            {nearDown !== null && (
              <button onClick={() => setMarks(nearDown)} className="snap-chip shrink-0" aria-label={`Set ${nearDown} marks`}>
                {nearDown}
              </button>
            )}
            {nearUp !== null && (
              <button onClick={() => setMarks(nearUp)} className="snap-chip shrink-0" aria-label={`Set ${nearUp} marks`}>
                {nearUp}
              </button>
            )}
          </div>
        )}
      </div>

      {!empty && rowHas && (
        <div className="mt-3">
          <MarksRibbon
            row={row}
            maxM={feas.maxM}
            count={countRow}
            value={target.marks}
            snappedValue={exact ? null : nearest}
            realMarks={realPaper?.marks ?? null}
            onSnap={setMarks}
          />
        </div>
      )}

      {!empty && feas.maxN >= 2 && (
        <div className="mt-3">
          <TargetMap feas={feas} target={target} snapped={snapped} realPaper={realPaper} onPick={setTarget} />
        </div>
      )}

      {!empty && presets.length > 0 && (
        <div className="flex gap-1.5 mt-3 flex-wrap">
          {presets.map((p) => {
            const on = target.count === p.t.count && target.marks === p.t.marks;
            return (
              <button
                key={p.key}
                onClick={() => setTarget(p.t)}
                aria-pressed={on}
                title={`${p.label} — ${p.t.count} questions, ${p.t.marks} marks`}
                className={
                  "flex-1 min-w-[68px] h-[30px] rounded-full border text-[11px] font-medium tabular-nums transition-all duration-150 active:scale-95 " +
                  (on
                    ? "q-on border-transparent q-shadow-sm"
                    : "border-q-line bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong hover:-translate-y-px")
                }
              >
                {p.label} {p.t.count}·{p.t.marks}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function MiniStat({
  icon: Icon,
  label,
  value,
  title,
}: {
  icon: React.ComponentType<{ size?: number | string }>;
  label: string;
  value: string;
  title?: string;
}) {
  return (
    <div className="rounded-lg border border-q-line bg-q-panel2/40 px-2.5 py-1.5" title={title}>
      <div className="q-tag text-q-faint flex items-center gap-1">
        <Icon size={9} />
        {label}
      </div>
      <div key={value} className="q-pop mt-0.5 text-[13.5px] leading-none font-semibold tabular-nums text-q-ink">
        {value}
      </div>
    </div>
  );
}
