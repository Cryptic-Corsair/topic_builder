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
import { PencilRuler, Trash2, Shuffle } from "lucide-react";

/* ── The build section's controls, split by row the way users read them ──
 *  Row 1 (the shared toolbar) carries the draft's WEIGHT: how many
 *  questions are selected, and one icon that clears it (⌘Z restores).
 *  Row 2 (the "Your paper" folder row) carries the ACTION: shuffle.
 *  Every control stays self-contained — it reads the draft tape from the
 *  store, so the expanded 50/50 toolbar and the compact tab strip render
 *  the exact same buttons. */

/** Row 1's delete icon — one click clears the draft, one ⌘Z brings it all
 *  back. Icon-only on purpose: the count beside it does the talking. */
export function DraftClearButton() {
  const { slots, clearDraft, loaded } = useQuanta();
  const { toast } = useToast();
  return (
    <button
      onClick={() => {
        if (loaded && slots.length === 0) return;
        clearDraft();
        toast({ title: "Draft cleared", description: "Undo with ⌘Z brings every question back." });
      }}
      disabled={loaded && slots.length === 0}
      title="Remove every question from the draft (⌘Z restores)"
      aria-label="Clear the draft"
      className="inline-flex items-center justify-center p-1.5 rounded-md text-q-muted hover:text-q-rose hover:bg-q-rose/10 active:scale-90 transition-all duration-150 disabled:opacity-30 disabled:pointer-events-none"
    >
      <Trash2 size={14} />
    </button>
  );
}

/** Row 2's shuffle — the paper's pulse. Same questions, new sequence, one
 *  undo step. The icon does a single springy revolution on click (a keyed
 *  remount replays the CSS cue; transform-only, so it never janks). */
export function DraftShuffleButton() {
  const { slots, shuffleOrder } = useQuanta();
  const filled = slots.filter((s) => s.qid).length;
  const [spinTick, setSpinTick] = useState(0);
  return (
    <button
      onClick={() => {
        if (filled < 2) return;
        shuffleOrder();
        setSpinTick((t) => t + 1);
      }}
      disabled={filled < 2}
      title="Shuffle the order — same questions, new sequence (one undo step)"
      className="group flex items-center gap-1.5 h-7 pl-2.5 pr-3 rounded-full bg-q-accent text-q-accentfg text-[12px] font-semibold tracking-[0.01em] shadow-sm hover:shadow-md hover:-translate-y-px active:translate-y-0 active:scale-[0.96] transition-all duration-150 disabled:opacity-30 disabled:pointer-events-none"
    >
      <Shuffle
        key={spinTick}
        size={12}
        className={spinTick ? "q-spin-once" : undefined}
      />
      Shuffle
    </button>
  );
}

/** Row 2 itself — the "Your paper" folder row. Same proportions as the
 *  bank's "Sessions" folder header (h-11, same padding and type), so the
 *  two halves of the workbench read as siblings: left names the source,
 *  right names the thing being built. Exactly two things live here: the
 *  name, and the shuffle. */
export function YourPaperRow() {
  return (
    <div className="h-11 flex items-center gap-2.5 px-3 rounded-lg bg-q-panel hover:bg-q-panel2 transition-colors duration-150">
      <PencilRuler size={15} className="shrink-0 text-q-accent" />
      <span className="min-w-0 flex-1 text-[13px] font-semibold tracking-[-0.01em] text-q-ink truncate">
        Your paper
      </span>
      <DraftShuffleButton />
    </div>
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
  /** expanded 50/50 workbench: row 1 (count + delete) lives in the shared
   *  toolbar above both halves, so the pane renders only row 2 — the
   *  "Your paper" folder row — above its list */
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
      {/* build navbar, row 2 — the "Your paper" folder row (same proportions
          as the bank's "Sessions" folder header). In the compact tab it
          stacks under row 1 (count + delete); in the expanded 50/50
          workbench (`bare`) row 1 lives in the shared toolbar above both
          halves, so only this row is needed here. */}
      {bare ? (
        <div className="shrink-0 px-3 pt-2">
          <YourPaperRow />
        </div>
      ) : (
        <div className="shrink-0 px-3 pt-2 pb-2.5 border-b border-q-line/70 flex flex-col gap-2">
          <div className="flex items-center gap-2 h-7">
            <span
              key={filled}
              className="text-[13px] font-semibold text-q-ink tabular-nums q-pop inline-block"
            >
              {filled}
            </span>
            <span className="q-tag text-q-faint">{filled === 1 ? "question" : "questions"}</span>
            <span className="flex-1" />
            <DraftClearButton />
          </div>
          <YourPaperRow />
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
