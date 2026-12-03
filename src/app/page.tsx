"use client";

import { useEffect, useMemo, useCallback, useRef, useState } from "react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuanta, matches } from "@/lib/store";
import { activePaperMeta, type PaperMeta } from "@/lib/paper-meta";
import { useBranding } from "@/lib/branding-store";
import { Wordmark } from "@/components/quanta/logo";
import { FilterRail, RailMini } from "@/components/quanta/rail";
import { QuestionBank, BankStrip } from "@/components/quanta/bank";
import { SlotCard } from "@/components/quanta/slot-card";
import { warmPreviews, usePreviewWarmStatus, peekWarmBytes, type PreviewMode } from "@/components/quanta/pdf-preview";
import { PaperCanvas } from "@/components/quanta/paper/paper-canvas";
import { STRATEGIES, paperNumbering } from "@/lib/assemble";
import type { Question } from "@/lib/types";
import { FileDown, FileText, CircleHelp, SlidersHorizontal, X, PencilRuler, Eye, Moon, Sun, Library, Undo2, Redo2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";

function SortableSlot({
  id,
  index,
  children,
}: {
  id: string;
  index: number;
  children: (handle: React.ReactNode) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const handle = (
    <span
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className="inline-flex"
      style={{ touchAction: "none" }}
    />
  );
  return (
    <div
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 30 : undefined,
        opacity: isDragging ? 0.92 : 1,
        boxShadow: isDragging ? "0 16px 36px -14px rgba(19,26,36,0.35)" : undefined,
      }}
    >
      {children(handle)}
    </div>
  );
}

type View = "build" | "preview";

export default function Page() {
  const {
    questions,
    loading,
    loaded,
    slots,
    filters,
    load,
    shuffle,
    redraftUnlocked,
    setSlotQuestion,
    toggleLock,
    clearSlot,
    moveSlot,
    undo,
    redo,
    past,
    future,
    strategy,
    ramp,
  } = useQuanta();
  const { toast } = useToast();
  const [exporting, setExporting] = useState<"qp" | "ms" | null>(null);
  const [view, setView] = useState<View>("build");
  const [previewMode, setPreviewMode] = useState<PreviewMode>("qp");
  const [showHelp, setShowHelp] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [railMin, setRailMin] = useState(false);
  const [bankOpen, setBankOpen] = useState(true);
  const [bankDrawer, setBankDrawer] = useState(false);
  const [dark, setDark] = useState(false);
  /** main scroll host — reset when the view switches so a mid-page scroll in
   *  Build never lands the user mid-page under the Preview toolbar */
  const mainRef = useRef<HTMLElement>(null);

  const { orgName, watermark } = useBranding();

  useEffect(() => {
    load();
    // theme + paper customisation persist in localStorage; hydrate after mount
    // so the first client render matches the server markup
    setDark(localStorage.getItem("tb-theme") === "dark");
    useBranding.persist.rehydrate();
  }, [load]);

  useEffect(() => {
    document.documentElement.classList.toggle("theme-dark", dark);
    localStorage.setItem("tb-theme", dark ? "dark" : "light");
  }, [dark]);

  const byId = useMemo(() => {
    const m = new Map<string, Question>();
    for (const q of questions) m.set(q.questionId, q);
    return m;
  }, [questions]);

  const draftQuestions = useMemo(
    () => slots.map((s) => (s.qid ? byId.get(s.qid) : null)).filter(Boolean) as Question[],
    [slots, byId],
  );

  const draftIds = useMemo(
    () => slots.map((s) => s.qid).filter(Boolean) as string[],
    [slots],
  );

  /** Warm both PDFs while the user works — in EITHER mode now: the live
   *  paper needs no server, but the export does, and a previewing user
   *  should still land an instant download. Build mode keeps its settle
   *  debounce; preview edits re-warm on the same schedule. */
  const draftIdsKey = draftIds.join(",");
  useEffect(() => {
    if (!draftIdsKey) return;
    const t = setTimeout(() => warmPreviews(draftIds, orgName, watermark), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftIdsKey, orgName, watermark]);

  /** Live status of the background preview build — drives the quiet dot on
   *  the Preview switch so users can SEE the paper being pre-built while
   *  they stay in Build mode. */
  const previewWarm = usePreviewWarmStatus(previewMode, draftIdsKey, orgName, watermark);

  /** View switches start from the top: the Preview toolbar then always sits
   *  below the canvas header instead of sliding over it, and returning to
   *  Build opens at the top of the draft. */
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [view]);

  const canUndo = past.length > 0;
  const canRedo = future.length > 0;

  /** Phase 2 "Memory": ⌘Z / ⌘⇧Z walk the draft tape (Ctrl on Windows/Linux,
   *  Ctrl+Y as the classic redo). Typing targets keep the browser's native
   *  text undo — the shortcut only owns the draft. Works in BOTH modes: the
   *  live paper in Preview re-renders the instant the tape moves. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  /** Paper numbering exactly as buildPaper computes it — Section A (MCQ) first. */
  const numbering = useMemo(() => paperNumbering(draftQuestions), [draftQuestions]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  /** Active paper profile — derived from the draft's questions via the
   *  registry, never hardcoded: chemistry / maths / more units appear the
   *  moment their banks are seeded. */
  const paper: PaperMeta = useMemo(
    () => activePaperMeta(draftQuestions.map((q) => q.paperCode).filter(Boolean) as string[]),
    [draftQuestions],
  );

  const stats = useMemo(() => {
    const marks = draftQuestions.reduce((a, q) => a + q.totalMarks, 0);
    const minutes = Math.round(marks * paper.minutesPerMark);
    const topics = new Map<string, number>();
    for (const q of draftQuestions) topics.set(q.topic, (topics.get(q.topic) ?? 0) + 1);
    return { marks, minutes, topics, filled: draftQuestions.length, total: slots.length };
  }, [draftQuestions, slots, paper]);

  const pool = useMemo(() => questions.filter((q) => matches(q, filters)).length, [questions, filters]);

  const strategyLabel = useMemo(
    () => STRATEGIES.find((s) => s.key === strategy)?.label ?? "",
    [strategy],
  );

  const onDragEnd = useCallback(
    (e: DragEndEvent) => {
      const { active, over } = e;
      if (!over || active.id === over.id) return;
      const from = parseInt(String(active.id).split("-")[1], 10);
      const to = parseInt(String(over.id).split("-")[1], 10);
      if (Number.isNaN(from) || Number.isNaN(to)) return;
      moveSlot(from, to);
    },
    [moveSlot],
  );

  /** Filename from the server's Content-Disposition, which the export route
   *  derives from the paper's registry profile — physics, chemistry, maths all
   *  download under their own fileLabel. Fallback keeps a sane name if a
   *  proxy strips the header. */
  const filenameFrom = (res: Response, mode: "qp" | "ms"): string => {
    const cd = res.headers.get("content-disposition") ?? "";
    const m = cd.match(/filename="([^"]+)"/);
    if (m) return m[1];
    const label = mode === "qp" ? "Topical-Paper" : "Mark-Scheme";
    return `${paper.fileLabel}-${label}.pdf`;
  };

  const doExport = useCallback(
    async (mode: "qp" | "ms") => {
      const ids = slots.map((s) => s.qid).filter(Boolean) as string[];
      if (!ids.length) {
        toast({ title: "Nothing to export", description: "Add questions to the draft first." });
        return;
      }
      /* Phase 3 "Service": this exact paper is usually already warm (the
       * background pre-build runs in BOTH modes) — download straight from
       * the local bytes, no round trip, no wait. Cold papers fall through
       * to the server, whose LRU + inflight dedup make the build cheap. */
      const warm = peekWarmBytes(mode, draftIdsKey, orgName, watermark);
      if (warm) {
        const blob = new Blob([warm.buf], { type: "application/pdf" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = warm.filename ?? `${paper.fileLabel}-${mode === "qp" ? "Topical-Paper" : "Mark-Scheme"}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
        toast({
          title: mode === "qp" ? "Question paper exported" : "Mark scheme exported",
          description: `${ids.length} questions · PDF downloaded instantly (pre-built).`,
        });
        return;
      }
      setExporting(mode);
      try {
        const res = await fetch("/api/export", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids, mode, org: orgName, wm: watermark }),
        });
        if (!res.ok) throw new Error((await res.json()).error ?? "export failed");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filenameFrom(res, mode);
        a.click();
        URL.revokeObjectURL(url);
        toast({
          title: mode === "qp" ? "Question paper exported" : "Mark scheme exported",
          description: `${ids.length} questions · PDF downloaded.`,
        });
      } catch (err: any) {
        toast({ title: "Export failed", description: err?.message ?? "Unknown error" });
      } finally {
        setExporting(null);
      }
    },
    [slots, toast, paper, draftIdsKey, orgName, watermark],
  );

  const swapSlot = useCallback(
    (idx: number) => {
      const used = new Set(slots.map((s) => s.qid).filter(Boolean) as string[]);
      const cands = questions.filter((q) => matches(q, filters) && !used.has(q.questionId));
      if (!cands.length) {
        toast({ title: "Pool exhausted", description: "No unused questions match the current filters." });
        return;
      }
      const q = cands[Math.floor(Math.random() * cands.length)];
      setSlotQuestion(idx, q.questionId);
    },
    [slots, questions, filters, setSlotQuestion, toast],
  );

  const fillSlot = useCallback(
    (idx: number) => {
      const used = new Set(slots.map((s) => s.qid).filter(Boolean) as string[]);
      const cands = questions.filter((q) => matches(q, filters) && !used.has(q.questionId));
      if (!cands.length) return;
      const q = cands[Math.floor(Math.random() * cands.length)];
      setSlotQuestion(idx, q.questionId);
    },
    [slots, questions, filters, setSlotQuestion],
  );

  /* The top navbar is black in both themes (Vercel-console style), so its
     controls use fixed light-on-dark classes rather than theme tokens. */
  const iconBtn =
    "p-2 rounded-md transition-colors text-zinc-400 hover:text-white hover:bg-white/10";

  return (
    <div className="h-screen flex flex-col">
      {/* top bar — black in both themes; content below stays on theme tokens */}
      <header className="h-14 shrink-0 flex items-center gap-3 px-4 sm:px-5 border-b border-white/10 q-navbar z-30">
        <Wordmark />
        <div className="hidden md:flex items-center gap-2 q-tag pl-4 border-l border-white/15">
          <span className="text-zinc-400">Edexcel {paper.qual}</span>
          <span className="text-zinc-600">/</span>
          <span className="text-zinc-400">{paper.subjectDisplay}</span>
          <span className="text-zinc-600">/</span>
          <span className="text-white font-medium">Unit {paper.unit} · {paper.fileLabel}</span>
        </div>
        <div className="flex-1" />
        {/* draft memory — undo/redo from any mode; dimmed when the tape is empty */}
        <div className="flex items-center rounded-md border border-white/10 overflow-hidden">
          <button
            onClick={undo}
            disabled={!canUndo}
            title={canUndo ? "Undo (⌘Z)" : "Nothing to undo"}
            className="p-2 transition-colors text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none"
          >
            <Undo2 size={15} />
          </button>
          <span className="w-px h-4 bg-white/10" />
          <button
            onClick={redo}
            disabled={!canRedo}
            title={canRedo ? "Redo (⇧⌘Z)" : "Nothing to redo"}
            className="p-2 transition-colors text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none"
          >
            <Redo2 size={15} />
          </button>
        </div>
        <button
          onClick={() => setDark((v) => !v)}
          className={dark ? "bg-white/10 text-white" : iconBtn}
          title={dark ? "Switch to light theme" : "Switch to dark theme"}
        >
          {dark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <button
          onClick={() => setShowHelp((v) => !v)}
          className={showHelp ? "bg-white/10 text-white" : iconBtn}
          title="How drafting works"
        >
          <CircleHelp size={16} />
        </button>
        <Button
          onClick={() => doExport("ms")}
          disabled={exporting !== null || stats.filled === 0}
          variant="outline"
          className="border-white/20 bg-transparent text-zinc-300 hover:text-white hover:bg-white/5 hover:border-white/30 gap-1.5 h-8 px-2.5 sm:px-3"
        >
          <FileText size={13} />
          <span className="hidden sm:inline">{exporting === "ms" ? "Building…" : "Mark scheme"}</span>
        </Button>
        <Button
          onClick={() => doExport("qp")}
          disabled={exporting !== null || stats.filled === 0}
          className="bg-white hover:bg-zinc-200 text-[#09090b] font-medium gap-1.5 h-8 px-2.5 sm:px-3"
        >
          <FileDown size={13} />
          <span className="hidden sm:inline">{exporting === "qp" ? "Building…" : "Export paper"}</span>
        </Button>
        <div className="hidden sm:flex items-center gap-2 rounded-full border border-white/15 bg-white/5 pl-2.5 pr-3 py-[7px]">
          <span className="w-1.5 h-1.5 rounded-full bg-q-green" />
          <span className="q-tag text-zinc-400">
            <span className="text-white font-semibold">{questions.length}</span> in bank
          </span>
        </div>
      </header>

      {showHelp && (
        <div className="px-5 py-2.5 border-b border-q-line bg-q-accentsoft text-[12.5px] text-q-muted leading-relaxed q-fade-in">
          Pick a strategy, set a target, hover a question to swap or pin it, drag to reorder —
          <span className="text-q-accent"> Preview</span> shows the exact exported PDF. Wrong move? <span className="text-q-accent">⌘Z</span> takes the draft back.
        </div>
      )}

      {/* body */}
      <div className="flex-1 flex min-h-0">
        {/* desktop rail — interactive in BOTH modes: the live paper updates
            instantly, so preview is no longer read-only (phase 1) */}
        <div className="hidden lg:flex h-full">
          {railMin ? (
            <RailMini onExpand={() => setRailMin(false)} />
          ) : (
            <FilterRail onCollapse={() => setRailMin(true)} />
          )}
        </div>
        {/* mobile/tablet rail drawer */}
        {railOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-q-ink/30" onClick={() => setRailOpen(false)} />
            <div className="absolute left-0 top-0 bottom-0 w-[300px] max-w-[85vw] bg-q-panel shadow-2xl overflow-y-auto q-scroll">
              <div className="flex items-center justify-between px-4 h-12 border-b border-q-line">
                <span className="q-label">Filters</span>
                <button onClick={() => setRailOpen(false)} className="p-1.5 text-q-faint hover:text-q-ink rounded">
                  <X size={16} />
                </button>
              </div>
              <FilterRail />
            </div>
          </div>
        )}

        {/* question bank drawer — small screens, both modes */}
        {bankDrawer && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-q-ink/30" onClick={() => setBankDrawer(false)} />
            <QuestionBank variant="drawer" onClose={() => setBankDrawer(false)} />
          </div>
        )}

        {/* question bank — interactive in both modes */}
        {bankOpen ? (
          <QuestionBank onClose={() => setBankOpen(false)} />
        ) : (
          <BankStrip onOpen={() => setBankOpen(true)} />
        )}

        <main ref={mainRef} className="flex-1 min-w-0 overflow-y-auto q-scroll relative">
          {/* canvas header */}
          <div className="sticky top-0 z-10 bg-q-bg/85 backdrop-blur-md border-b border-q-line/70">
            <div className="max-w-[880px] mx-auto px-6 py-3 flex items-center gap-4">
              <button
                onClick={() => setRailOpen(true)}
                className="lg:hidden p-2 rounded-md border border-q-line text-q-muted hover:text-q-ink bg-q-panel q-shadow-sm"
                title="Filters"
              >
                <SlidersHorizontal size={15} />
              </button>
              <button
                onClick={() => setBankDrawer(true)}
                className="lg:hidden p-2 rounded-md border border-q-line text-q-muted hover:text-q-ink bg-q-panel q-shadow-sm"
                title="Question bank"
              >
                <Library size={15} />
              </button>
              <div className="min-w-0 hidden sm:block">
                <h1 className="text-[16.5px] font-semibold text-q-ink tracking-tight leading-tight">Draft paper</h1>
                <p className="q-tag text-q-faint mt-0.5 truncate">
                  {pool} in pool · {slots.length} slots · {strategyLabel}
                  {strategy === "progressive" ? ` · ${ramp}` : ""}
                </p>
              </div>
              <div className="flex-1" />
              {/* view switcher */}
              <div className="flex items-center rounded-lg border border-q-line bg-q-panel p-0.5 q-shadow-sm">
                {(["build", "preview"] as const).map((key) => {
                  const meta = { build: ["Build", PencilRuler], preview: ["Preview", Eye] } as const;
                  const [label, Icon] = meta[key];
                  return (
                    <button
                      key={key}
                      onClick={() => setView(key)}
                      title={
                        key === "preview"
                          ? previewWarm === "ready"
                            ? "Preview is pre-built — switches instantly"
                            : previewWarm === "warming"
                              ? "Pre-building the preview in the background…"
                              : undefined
                          : undefined
                      }
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12.5px] font-medium transition-all ${
                        view === key ? "bg-q-accent text-q-accentfg shadow-sm" : "text-q-muted hover:text-q-ink"
                      }`}
                    >
                      <Icon size={13} />
                      {label}
                      {key === "preview" && previewWarm !== "none" && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            previewWarm === "ready"
                              ? "bg-q-green"
                              : "bg-q-amber q-warm-pulse"
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="max-w-[880px] mx-auto px-6 pt-5 pb-40">
            {/* build view — stays mounted so Preview keeps its state. The inactive
                view is laid out OFF-SCREEN rather than display:none: the live
                paper's measuring layer reads real geometry from whichever view is
                hidden, and display:none zeroes every measurement. */}
            <div className={view === "build" ? "relative" : "q-offscreen"}>
              {loading && (
                <div className="space-y-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="q-pulse rounded-lg border border-q-line bg-q-panel h-32" />
                  ))}
                </div>
              )}

              {loaded && !loading && slots.length === 0 && (
                <div className="q-panel rounded-xl px-6 py-12 text-center mt-4 q-shadow-sm q-fade-in">
                  <div className="mx-auto w-11 h-11 rounded-full bg-q-accentsoft border border-q-accent/20 flex items-center justify-center mb-3.5">
                    <PencilRuler size={18} className="text-q-accent" />
                  </div>
                  <div className="text-[15px] font-medium text-q-ink">Your draft is empty</div>
                  <div className="q-tag text-q-faint mt-2 leading-relaxed">
                    Choose your filters, then select “Shuffle &amp; build” in the sidebar
                    <br />
                    — or pick questions from the bank
                  </div>
                </div>
              )}

              {loaded && !loading && slots.length > 0 && (
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                  <SortableContext items={slots.map((_, i) => `slot-${i}`)} strategy={verticalListSortingStrategy}>
                    <div className="space-y-3">
                      {slots.map((slot, i) => {
                        const q = slot.qid ? byId.get(slot.qid) ?? null : null;
                        return (
                          <SortableSlot key={`slot-${i}`} id={`slot-${i}`} index={i}>
                            {(handle) => (
                              <div className="relative">
                                <div className="absolute -left-1 top-3 z-10">{handle}</div>
                                <SlotCard
                                  displayNum={q ? numbering.get(q.questionId) ?? i + 1 : i + 1}
                                  q={q}
                                  slot={slot}
                                  swappable={pool > stats.filled}
                                  onSwap={() => swapSlot(i)}
                                  onLock={() => toggleLock(i)}
                                  onRemove={() => clearSlot(i)}
                                  onFill={() => fillSlot(i)}
                                />
                              </div>
                            )}
                          </SortableSlot>
                        );
                      })}
                    </div>
                  </SortableContext>
                </DndContext>
              )}
            </div>

            {/* preview view — the LIVE paper: rendered from the draft in the
                same frame, no server round trip. The true PDF stays one click
                away inside the canvas ("PDF" view, still pre-built in the
                background). Inactive = off-screen, still laid out (see above). */}
            <div className={view === "preview" ? "relative" : "q-offscreen"}>
              <PaperCanvas
                questions={draftQuestions}
                mode={previewMode}
                onModeChange={setPreviewMode}
                active={view === "preview"}
                org={orgName}
                wm={watermark}
              />
            </div>
          </div>
        </main>
      </div>

      {/* status bar */}
      <footer className="border-t border-q-line bg-q-panel/95 backdrop-blur z-30">
        <div className="min-h-[52px] px-4 sm:px-5 py-2.5 flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-6">
            <div>
              <div className="q-label">Draft</div>
              <div className="text-[15px] font-semibold text-q-ink mt-0.5">
                {stats.filled}/{stats.total}
                <span className="q-tag text-q-faint font-normal ml-1.5">questions</span>
              </div>
            </div>
            <div className="h-9 w-px bg-q-line" />
            <div>
              <div className="q-label">Marks</div>
              <div className="text-[15px] font-semibold text-q-accent mt-0.5">
                {stats.marks}
                <span className="q-tag text-q-faint font-normal ml-1.5">total</span>
              </div>
            </div>
            <div className="h-9 w-px bg-q-line" />
            <div>
              <div className="q-label">Time</div>
              <div className="text-[15px] font-semibold text-q-ink mt-0.5">
                {stats.minutes}
                <span className="q-tag text-q-faint font-normal ml-1.5">min</span>
              </div>
            </div>
          </div>

          {/* topic balance */}
          <div className="hidden lg:flex items-center gap-3 flex-1 min-w-0 ml-1 overflow-hidden">
            <div className="h-9 w-px bg-q-line shrink-0" />
            <div className="min-w-0 flex items-center gap-1.5 flex-nowrap overflow-hidden">
              <span className="q-label mr-1 shrink-0">Topics</span>
              {[...stats.topics.entries()].slice(0, 3).map(([t, n]) => (
                <span key={t} className="q-tag text-q-muted bg-q-panel2 border border-q-line rounded-full px-2.5 py-1 truncate max-w-[150px] whitespace-nowrap shrink" title={t}>
                  {t} · {n}
                </span>
              ))}
              {stats.topics.size > 3 && (
                <span className="q-tag text-q-faint whitespace-nowrap shrink-0">+{stats.topics.size - 3}</span>
              )}
              {stats.topics.size === 0 && <span className="q-tag text-q-faint">—</span>}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
