"use client";

/**
 * DraftPane — the paper under construction, living INSIDE the workbench
 * column ("Your paper" tab) so the paper pane on the right is free to be
 * just the paper: live by default, one click to the true PDF. Self-contained:
 * it reads the draft from the store, owns its DnD sensors, the swap/fill
 * helpers and the ReplacePicker chooser.
 */

import { useCallback, useMemo, useState } from "react";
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
import { paperNumbering } from "@/lib/assemble";
import type { Question } from "@/lib/types";
import { SlotCard } from "@/components/quanta/slot-card";
import { ReplacePicker } from "@/components/quanta/replace-picker";
import { useToast } from "@/hooks/use-toast";
import { PencilRuler, Trash2, Pin, Shuffle } from "lucide-react";

/** The draft-wide actions — pin everything, shuffle the order, start over.
 *  Each is one undo step. Self-contained: reads the draft tape from the
 *  store, so the strip inside the pane and the expanded workbench toolbar
 *  render the exact same three buttons. */
export function DraftActions() {
  const { slots, setAllLocked, shuffleOrder, clearDraft, loaded } = useQuanta();
  const { toast } = useToast();
  const filled = slots.filter((s) => s.qid).length;
  return (
    <>
      <button
        onClick={() => setAllLocked(true)}
        disabled={!slots.some((s) => s.qid && !s.locked)}
        title="Pin every question — re-drafts keep them all in place"
        className="flex items-center gap-1.5 q-tag text-q-muted hover:text-q-ink transition-colors disabled:opacity-30 disabled:pointer-events-none"
      >
        <Pin size={12} /> Pin all
      </button>
      <button
        onClick={shuffleOrder}
        disabled={filled < 2}
        title="Shuffle the current order — same questions, new sequence"
        className="flex items-center gap-1.5 q-tag text-q-muted hover:text-q-ink transition-colors disabled:opacity-30 disabled:pointer-events-none"
      >
        <Shuffle size={12} /> Order
      </button>
      <button
        onClick={() => {
          if (filled === 0 && slots.length === 0) return;
          clearDraft();
          toast({ title: "Draft cleared", description: "Undo with ⌘Z brings every question back." });
        }}
        disabled={loaded && slots.length === 0}
        title="Remove every question from the draft (⌘Z restores)"
        className="flex items-center gap-1.5 q-tag text-q-muted hover:text-q-rose transition-colors disabled:opacity-30 disabled:pointer-events-none"
      >
        <Trash2 size={12} /> Clear
      </button>
    </>
  );
}

function SortableSlot({
  id,
  children,
}: {
  id: string;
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

export function DraftPane({
  expanded = false,
  bare = false,
}: {
  /** workbench is expanded (paper pane minimized) — the pane is a 50/50
   *  half: the list fills the half and the copy points at the bank beside it */
  expanded?: boolean;
  /** the summary strip is owned by the uniform workbench toolbar — the pane
   *  itself stays head-less so the two halves share one toolbar line */
  bare?: boolean;
}) {
  const {
    questions,
    loading,
    loaded,
    slots,
    filters,
    setSlotQuestion,
    toggleLock,
    clearSlot,
    moveSlot,
  } = useQuanta();
  const { toast } = useToast();
  /* The replace chooser is fully owned here: it can only be opened from a
     slot card, and switching tabs unmounts the pane — the chooser closes
     with it, which is the natural behaviour. */
  const [replaceIdx, setReplaceIdx] = useState<number | null>(null);

  const byId = useMemo(() => {
    const m = new Map<string, Question>();
    for (const q of questions) m.set(q.questionId, q);
    return m;
  }, [questions]);

  const draftQuestions = useMemo(
    () => slots.map((s) => (s.qid ? byId.get(s.qid) : null)).filter(Boolean) as Question[],
    [slots, byId],
  );

  const marks = useMemo(() => draftQuestions.reduce((a, q) => a + q.totalMarks, 0), [draftQuestions]);
  const filled = draftQuestions.length;

  const pool = useMemo(() => questions.filter((q) => matches(q, filters)).length, [questions, filters]);

  /** Paper numbering exactly as buildPaper computes it — Section A (MCQ) first. */
  const numbering = useMemo(() => paperNumbering(draftQuestions), [draftQuestions]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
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

  const openReplace = useCallback((idx: number) => {
    setReplaceIdx(idx);
  }, []);

  const current = replaceIdx != null ? (slots[replaceIdx]?.qid ? byId.get(slots[replaceIdx].qid!) ?? null : null) : null;

  return (
    /* relative — the replace picker takes this pane over IN PLACE (an
       absolute takeover, never a screen-covering modal): the bank column
       and the live paper stay visible around it */
    <div className="relative flex flex-col min-h-0 flex-1">
      {/* summary strip — the draft at a glance, with the draft-wide actions:
          pin everything, shuffle the order, start over. Each is one undo step.
          In the expanded 50/50 workbench the strip is owned by the uniform
          toolbar above both halves, so the pane stays head-less (`bare`). */}
      {!bare && (
        <div className="shrink-0 px-4 py-2.5 border-b border-q-line/70 flex items-center gap-2 flex-wrap">
          <span className="q-tag text-q-muted tabular-nums">{filled} question{filled === 1 ? "" : "s"}</span>
          <span className="q-tag text-q-faint">·</span>
          <span className="q-tag text-q-accent font-semibold tabular-nums">{marks} marks</span>
          <span className="flex-1" />
          <DraftActions />
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto q-scroll" style={{ overscrollBehaviorY: "contain" }}>
        <div className={`px-3 pb-6 pt-3 ${expanded ? "w-full" : ""}`}>
          {loading && (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="q-pulse rounded-lg border border-q-line bg-q-panel h-32" />
              ))}
            </div>
          )}

          {loaded && !loading && slots.length === 0 && (
            <div className="q-panel rounded-xl px-6 py-12 text-center mt-2 q-shadow-sm q-fade-in">
              <div className="mx-auto w-11 h-11 rounded-full bg-q-accentsoft border border-q-accent/20 flex items-center justify-center mb-3.5">
                <PencilRuler size={18} className="text-q-accent" />
              </div>
              <div className="text-[15px] font-medium text-q-ink">Your draft is empty</div>
              <div className="q-tag text-q-faint mt-2 leading-relaxed">
                {expanded ? (
                  <>
                    Pick questions from the bank beside you,
                    <br />
                    or press “Shuffle &amp; build” in the sidebar
                  </>
                ) : (
                  <>
                    Pick questions from the <span className="text-q-accent">Bank</span> tab,
                    <br />
                    or press “Shuffle &amp; build” in the sidebar
                  </>
                )}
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
                      <SortableSlot key={`slot-${i}`} id={`slot-${i}`}>
                        {(handle) => (
                          <div className="relative">
                            <div className="absolute -left-1 top-3 z-10">{handle}</div>
                            <SlotCard
                              displayNum={q ? numbering.get(q.questionId) ?? i + 1 : i + 1}
                              q={q}
                              slot={slot}
                              swappable={pool > filled}
                              onSwap={() => swapSlot(i)}
                              onLock={() => toggleLock(i)}
                              onRemove={() => clearSlot(i)}
                              onFill={() => fillSlot(i)}
                              onReplace={() => openReplace(i)}
                              onMoveUp={i > 0 ? () => moveSlot(i, i - 1) : undefined}
                              onMoveDown={i < slots.length - 1 ? () => moveSlot(i, i + 1) : undefined}
                              canMoveUp={i > 0}
                              canMoveDown={i < slots.length - 1}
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
      </div>

      {/* replace chooser — one slot at a time, position preserved; takes the
          pane over in place so the bank (and the live paper) stay in view */}
      {replaceIdx != null && (
        <ReplacePicker
          idx={replaceIdx}
          current={current}
          onClose={() => setReplaceIdx(null)}
          onPick={(qid) => {
            const idx = replaceIdx;
            setReplaceIdx(null);
            if (idx == null) return;
            setSlotQuestion(idx, qid);
            const q = byId.get(qid);
            toast({
              title: "Question replaced",
              description: q ? `Slot ${idx + 1} now holds ${q.session} · Q${q.number}.` : undefined,
            });
          }}
        />
      )}
    </div>
  );
}
