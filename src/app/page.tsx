"use client";

import { useEffect, useMemo, useCallback, useState } from "react";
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
import { PdfPreview, warmPreviews, type PreviewMode } from "@/components/quanta/pdf-preview";
import { STRATEGIES, paperNumbering } from "@/lib/assemble";
import type { Question } from "@/lib/types";
import { Shuffle, FileDown, FileText, CircleHelp, SlidersHorizontal, X, PencilRuler, Eye, Moon, Sun, Library } from "lucide-react";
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

  /** Warm both PDFs while the user works on the Build tab — the engine has
   *  already built them by the time Preview opens, so it shows instantly. */
  const draftIdsKey = draftIds.join(",");
  useEffect(() => {
    if (view !== "build" || !draftIdsKey) return;
    const t = setTimeout(() => warmPreviews(draftIds, orgName, watermark), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, draftIdsKey, orgName, watermark]);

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
    [slots, toast, paper],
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

  const iconBtn =
    "p-2 rounded-md transition-colors text-q-faint hover:text-q-ink hover:bg-q-panel2";

  return (
    <div className="h-[100dvh] min-h-0 flex flex-col overflow-hidden bg-q-bg">
      {/* top bar */}
      <header className="q-app-header h-[76px] shrink-0 flex items-center gap-5 px-6 lg:px-8 border-b border-q-line bg-q-panel z-30">
        <Wordmark />
        <div className="hidden md:flex items-center gap-2 q-tag text-q-faint pl-4 border-l border-q-line">
          <span className="text-q-muted">Edexcel {paper.qual}</span>
          <span className="text-q-linestrong">/</span>
          <span className="text-q-muted">{paper.subjectDisplay}</span>
          <span className="text-q-linestrong">/</span>
          <span className="text-q-accent font-medium">Unit {paper.unit} · {paper.fileLabel}</span>
        </div>
        <div className="flex-1" />
        <div className="hidden xl:flex flex-col items-end leading-tight mr-2"><span className="q-label">Question workspace</span><span className="text-[11px] text-q-muted mt-1">{stats.filled} selected · {stats.marks} marks</span></div>
        <button
          onClick={() => setDark((v) => !v)}
          className={dark ? "text-q-accent bg-q-accentsoft" : iconBtn}
          title={dark ? "Switch to light theme" : "Switch to dark theme"}
        >
          {dark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <button
          onClick={() => setShowHelp((v) => !v)}
          className={showHelp ? "text-q-accent bg-q-accentsoft" : iconBtn}
          title="How drafting works"
        >
          <CircleHelp size={16} />
        </button>
        <Button
          onClick={() => doExport("ms")}
          disabled={exporting !== null || stats.filled === 0}
          variant="outline"
          className="border-q-line bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong gap-1.5 h-8 px-2.5 sm:px-3 q-shadow-sm"
        >
          <FileText size={13} />
          <span className="hidden sm:inline">{exporting === "ms" ? "Building…" : "Mark scheme"}</span>
        </Button>
        <Button
          onClick={() => doExport("qp")}
          disabled={exporting !== null || stats.filled === 0}
          className="bg-q-accent hover:bg-q-accentstrong q-btn-primary text-white font-medium gap-1.5 h-8 px-2.5 sm:px-3 q-shadow-sm"
        >
          <FileDown size={13} />
          <span className="hidden sm:inline">{exporting === "qp" ? "Building…" : "Export paper"}</span>
        </Button>
        <div className="hidden sm:flex items-center gap-2 rounded-full border border-q-line bg-q-panel2 pl-2.5 pr-3 py-[7px]">
          <span className="w-1.5 h-1.5 rounded-full bg-q-green" />
          <span className="q-tag text-q-muted">
            <span className="text-q-ink font-semibold">{questions.length}</span> in bank
          </span>
        </div>
      </header>

      {showHelp && (
        <div className="px-5 py-2.5 border-b border-q-line bg-q-accentsoft text-[12.5px] text-q-muted leading-relaxed q-fade-in">
          Pick a strategy, set a target, hover a question to swap or pin it, drag to reorder —
          <span className="text-q-accent"> Preview</span> shows the exact exported PDF.
        </div>
      )}

      {/* body */}
      <div className="flex-1 flex min-h-0">
        {/* desktop rail */}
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

        {/* question bank drawer — small screens, build mode only */}
        {view === "build" && bankDrawer && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-q-ink/30" onClick={() => setBankDrawer(false)} />
            <QuestionBank variant="drawer" onClose={() => setBankDrawer(false)} />
          </div>
        )}

        {/* question bank — build mode only */}
        {view === "build" &&
          (bankOpen ? (
            <QuestionBank onClose={() => setBankOpen(false)} />
          ) : (
            <BankStrip onOpen={() => setBankOpen(true)} />
          ))}

        <main className="q-workspace-main flex-1 min-w-0 overflow-y-auto q-scroll relative">
          {/* canvas header */}
          <div className="q-canvas-toolbar sticky top-0 z-10 bg-q-bg border-b border-q-line">
            <div className="max-w-[1120px] mx-auto px-6 2xl:px-10 py-4 flex items-center gap-4">
              <button
                onClick={() => setRailOpen(true)}
                className="lg:hidden p-2 rounded-md border border-q-line text-q-muted hover:text-q-ink bg-q-panel q-shadow-sm"
                title="Filters"
              >
                <SlidersHorizontal size={15} />
              </button>
              {view === "build" && (
                <button
                  onClick={() => setBankDrawer(true)}
                  className="lg:hidden p-2 rounded-md border border-q-line text-q-muted hover:text-q-ink bg-q-panel q-shadow-sm"
                  title="Question bank"
                >
                  <Library size={15} />
                </button>
              )}
              <div className="min-w-0 hidden sm:block">
                <h1 className="text-[16.5px] font-semibold text-q-ink tracking-tight leading-tight">Paper builder</h1>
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
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12.5px] font-medium transition-all ${
                        view === key ? "bg-q-accent text-white shadow-sm" : "text-q-muted hover:text-q-ink"
                      }`}
                    >
                      <Icon size={13} />
                      {label}
                    </button>
                  );
                })}
              </div>
              <Button
                onClick={shuffle}
                variant="outline"
                className="border-q-line bg-q-panel text-q-muted hover:text-q-ink hover:border-q-linestrong gap-1.5 h-9 q-shadow-sm"
              >
                <Shuffle size={13} />
                <span className="hidden sm:inline">Shuffle</span>
              </Button>
            </div>
          </div>

          <div className="q-draft-canvas max-w-[1440px] mx-auto w-full px-6 2xl:px-9 pt-7 pb-40">
            {/* build view — stays mounted so Preview keeps its state */}
            <div className={view === "build" ? "" : "hidden"}>
              {loading && (
                <div className="space-y-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="q-pulse rounded-lg border border-q-line bg-q-panel h-32" />
                  ))}
                </div>
              )}

              {loaded && !loading && slots.length === 0 && (
                <section className="q-empty-state mt-5 rounded-2xl px-7 py-12 sm:px-10 sm:py-16 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-q-accentsoft text-q-accent">
                    <PencilRuler size={21} strokeWidth={1.7} />
                  </div>
                  <div className="q-label mt-6">Paper workspace</div>
                  <h2 className="mt-2 text-[22px] sm:text-[25px] font-semibold tracking-tight text-q-ink">Start with a blank draft</h2>
                  <p className="mx-auto mt-2 max-w-[390px] text-[13px] leading-6 text-q-muted">
                    Choose topics and sessions, then build a paper from the questions in your bank. You can refine every question afterwards.
                  </p>
                  <button
                    onClick={shuffle}
                    disabled={!pool}
                    className="mt-6 inline-flex items-center justify-center gap-2 rounded-lg bg-q-accent px-5 py-2.5 text-[13px] font-medium text-white transition-colors hover:bg-q-accentstrong disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Shuffle size={14} />
                    Build a paper
                  </button>
                  <div className="q-tag mt-4 text-q-faint">{pool} questions available in this pool</div>
                </section>
              )}

              {loaded && !loading && slots.length > 0 && (
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                  <SortableContext items={slots.map((_, i) => `slot-${i}`)} strategy={verticalListSortingStrategy}>
                    <div className="q-draft-list space-y-4">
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

            {/* preview view — stays mounted so nothing rebuilds on tab switch */}
            <div className={view === "preview" ? "" : "hidden"}>
              <PdfPreview
                ids={draftIds}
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
      <footer className="q-statusbar border-t border-q-line bg-q-panel z-30">
        <div className="min-h-[68px] px-6 sm:px-8 py-3.5 flex flex-wrap items-center gap-x-8 gap-y-2">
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
