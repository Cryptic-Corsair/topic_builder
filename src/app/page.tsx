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
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuanta, matches } from "@/lib/store";
import { QuantaWordmark, QuantaMark } from "@/components/quanta/logo";
import { FilterRail } from "@/components/quanta/rail";
import { SlotCard } from "@/components/quanta/slot-card";
import type { Question } from "@/lib/types";
import { Shuffle, FileDown, FileText, CircleHelp } from "lucide-react";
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
        opacity: isDragging ? 0.9 : 1,
        boxShadow: isDragging ? "0 18px 40px -12px rgba(0,0,0,0.7)" : undefined,
      }}
    >
      {children(handle)}
    </div>
  );
}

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
  } = useQuanta();
  const { toast } = useToast();
  const [exporting, setExporting] = useState<"qp" | "ms" | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    load();
  }, [load]);

  const byId = useMemo(() => {
    const m = new Map<string, Question>();
    for (const q of questions) m.set(q.questionId, q);
    return m;
  }, [questions]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const stats = useMemo(() => {
    const qs = slots.map((s) => (s.qid ? byId.get(s.qid) : null)).filter(Boolean) as Question[];
    const marks = qs.reduce((a, q) => a + q.totalMarks, 0);
    const minutes = Math.round(marks * (90 / 80));
    const topics = new Map<string, number>();
    for (const q of qs) topics.set(q.topic, (topics.get(q.topic) ?? 0) + 1);
    const filled = qs.length;
    return { marks, minutes, topics, filled, total: slots.length };
  }, [slots, byId]);

  const pool = useMemo(() => questions.filter((q) => matches(q, filters)).length, [questions, filters]);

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
          body: JSON.stringify({ ids, mode }),
        });
        if (!res.ok) throw new Error((await res.json()).error ?? "export failed");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = mode === "qp" ? "Quanta-WPH11-Topical-Paper.pdf" : "Quanta-WPH11-Mark-Scheme.pdf";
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
    [slots, toast],
  );

  const swapSlot = useCallback(
    (idx: number) => {
      // replace one slot with a fresh pick from the pool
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

  const maxTopic = Math.max(1, ...[...stats.topics.values()]);

  return (
    <div className="h-screen flex flex-col q-grid-bg">
      {/* header */}
      <header className="h-14 shrink-0 flex items-center gap-6 px-5 border-b border-q-line bg-q-bg/80 backdrop-blur-md z-20">
        <QuantaWordmark />
        <div className="h-6 w-px bg-q-line" />
        <div className="hidden sm:flex items-center gap-2 q-tag text-q-muted">
          <span className="text-q-ink">Edexcel IAL</span>
          <span className="text-q-faint">/</span>
          <span>Physics</span>
          <span className="text-q-faint">/</span>
          <span className="text-q-teal">Unit 1 · WPH11</span>
        </div>
        <div className="flex-1" />
        <button
          onClick={() => setShowHelp((v) => !v)}
          className={`p-2 rounded-md transition-colors ${showHelp ? "text-q-teal bg-q-teal/10" : "text-q-faint hover:text-q-ink hover:bg-white/[0.04]"}`}
          title="How drafting works"
        >
          <CircleHelp size={16} />
        </button>
        <div className="q-tag text-q-faint">
          <span className="text-q-ink">{questions.length}</span> in bank
        </div>
      </header>

      {showHelp && (
        <div className="px-5 py-3 border-b border-q-line bg-q-panel/60 text-[12.5px] text-q-muted leading-relaxed">
          <span className="text-q-ink font-medium">How it works —</span> set filters on the left; the draft on the canvas re-assembles automatically with a topic-balanced mix.
          Hover any question to <span className="text-q-teal">swap</span> it, <span className="text-q-teal">pin</span> it (survives re-drafts), peek its mark scheme, or drag to reorder.
          Export produces an exam-style PDF plus a separate mark-scheme PDF.
        </div>
      )}

      {/* body */}
      <div className="flex-1 flex min-h-0">
        <FilterRail />

        {/* canvas */}
        <main className="flex-1 min-w-0 overflow-y-auto q-scroll relative">
          <div className="max-w-[780px] mx-auto px-6 pt-8 pb-40">
            {/* canvas header */}
            <div className="flex items-end justify-between mb-5">
              <div>
                <h1
                  className="text-[22px] font-semibold text-q-ink tracking-tight"
                  style={{ fontFamily: "var(--font-sora)" }}
                >
                  Draft paper
                </h1>
                <p className="q-tag text-q-faint mt-1.5">
                  {pool} available in pool · {slots.length} slots · topic-balanced assembly
                </p>
              </div>
              <button
                onClick={shuffle}
                className="flex items-center gap-2 px-3.5 py-2 rounded-lg border border-q-line hover:border-q-teal/40 hover:text-q-teal text-q-muted text-[12.5px] transition-all"
              >
                <Shuffle size={14} />
                Shuffle draft
              </button>
            </div>

            {loading && (
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="q-pulse rounded-xl border border-q-line bg-q-panel/50 h-32" />
                ))}
              </div>
            )}

            {loaded && !loading && slots.length === 0 && (
              <div className="q-panel rounded-xl px-6 py-10 text-center">
                <QuantaMark size={34} />
                <div className="mt-3 text-q-ink font-medium" style={{ fontFamily: "var(--font-sora)" }}>
                  Your draft is empty
                </div>
                <div className="q-tag text-q-faint mt-2">Adjust the filters and hit “Shuffle draft”</div>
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
                                displayNum={i + 1}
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
        </main>
      </div>

      {/* bottom bar */}
      <footer className="fixed bottom-0 left-0 right-0 z-30 border-t border-q-line bg-q-bg/85 backdrop-blur-xl">
        <div className="h-[72px] px-5 flex items-center gap-5">
          {/* stats */}
          <div className="flex items-center gap-5">
            <div>
              <div className="q-label">Draft</div>
              <div className="text-[15px] font-semibold text-q-ink mt-0.5" style={{ fontFamily: "var(--font-sora)" }}>
                {stats.filled}/{stats.total}
                <span className="q-tag text-q-faint font-normal ml-2">questions</span>
              </div>
            </div>
            <div className="h-8 w-px bg-q-line" />
            <div>
              <div className="q-label">Total</div>
              <div className="text-[15px] font-semibold text-q-amber mt-0.5" style={{ fontFamily: "var(--font-sora)" }}>
                {stats.marks}
                <span className="q-tag text-q-faint font-normal ml-2">marks</span>
              </div>
            </div>
            <div className="h-8 w-px bg-q-line" />
            <div>
              <div className="q-label">Suggested</div>
              <div className="text-[15px] font-semibold text-q-ink mt-0.5" style={{ fontFamily: "var(--font-sora)" }}>
                {stats.minutes}
                <span className="q-tag text-q-faint font-normal ml-2">min</span>
              </div>
            </div>
          </div>

          {/* coverage */}
          <div className="hidden lg:flex items-center gap-3 flex-1 min-w-0">
            <div className="h-8 w-px bg-q-line" />
            <div className="min-w-0">
              <div className="q-label mb-1.5">Topic balance</div>
              <div className="flex items-end gap-1 h-4">
                {[...stats.topics.entries()].map(([t, n]) => (
                  <div key={t} className="flex flex-col items-center gap-1 min-w-0" title={`${t}: ${n}`}>
                    <div
                      className="w-[14px] rounded-sm bg-q-teal/70"
                      style={{ height: `${Math.max(3, (n / maxTopic) * 16)}px` }}
                    />
                  </div>
                ))}
                {stats.topics.size === 0 && <span className="q-tag text-q-faint">—</span>}
              </div>
            </div>
          </div>

          <div className="flex-1" />

          {/* exports */}
          <Button
            onClick={() => doExport("ms")}
            disabled={exporting !== null || stats.filled === 0}
            variant="outline"
            className="border-q-line bg-transparent text-q-muted hover:text-q-ink hover:border-q-linestrong hover:bg-white/[0.03] gap-2"
          >
            <FileText size={14} />
            {exporting === "ms" ? "Building…" : "Export MS"}
          </Button>
          <Button
            onClick={() => doExport("qp")}
            disabled={exporting !== null || stats.filled === 0}
            className="bg-q-teal text-[#06251e] hover:bg-q-teal/85 font-semibold gap-2"
          >
            <FileDown size={14} />
            {exporting === "qp" ? "Building…" : "Export paper"}
          </Button>
        </div>
      </footer>
    </div>
  );
}
