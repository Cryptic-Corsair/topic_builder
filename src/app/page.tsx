"use client";

import { useEffect, useMemo, useCallback, useRef, useState } from "react";
import { useQuanta } from "@/lib/store";
import { activePaperMeta, type PaperMeta } from "@/lib/paper-meta";
import { useShallow } from "zustand/react/shallow";
import { useBranding } from "@/lib/branding-store";
import { Wordmark } from "@/components/quanta/logo";
import { FilterRail, RailMini } from "@/components/quanta/rail";
import { QuestionBank, BankStrip } from "@/components/quanta/bank";
import { DraftPane } from "@/components/quanta/draft-pane";
import { warmPreviews, usePreviewWarmStatus, peekWarmBytes, type PreviewMode } from "@/components/quanta/pdf-preview";
import { PaperCanvas } from "@/components/quanta/paper/paper-canvas";
import type { Question } from "@/lib/types";
import { FileDown, FileText, CircleHelp, SlidersHorizontal, X, Eye, Library, Undo2, Redo2, Maximize, Minimize, PanelRightClose, PanelRightOpen, ChevronDown, Palette, Check } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";

/* Three finished themes, one voice:
 *  · Daylight — pure monochrome zinc; the accent IS black (the default)
 *  · Midnight — blue-graded dark with a periwinkle accent
 *  · Gradbound — espresso leather and antique gold, after gradbound.vercel.app */
type ThemeName = "light" | "dark" | "grad";
const THEMES: { key: ThemeName; label: string; hint: string; swatch: [string, string, string] }[] = [
  { key: "light", label: "Daylight", hint: "Pure monochrome · black accent", swatch: ["#fafafa", "#09090b", "#e4e4e7"] },
  { key: "dark", label: "Midnight", hint: "Blue-graded dark · periwinkle", swatch: ["#0d1017", "#97b1ff", "#e8ebf4"] },
  { key: "grad", label: "Gradbound", hint: "Espresso leather · antique gold", swatch: ["#393022", "#d9bf8c", "#ede8de"] },
];

export default function Page() {
  const {
    questions,
    loading,
    loaded,
    slots,
    load,
    undo,
    redo,
    past,
    future,
  } = useQuanta();
  const { toast } = useToast();
  const [exporting, setExporting] = useState<"qp" | "ms" | null>(null);
  /* Paper studio — the full paper customization surface; the SAME object
   * drives the live paper, the warm-up, the PDF preview and the export. */
  const paperSettings = useBranding(
    useShallow((s) => ({
      fontFace: s.fontFace,
      coverStyle: s.coverStyle,
      coverTitle: s.coverTitle,
      coverDate: s.coverDate,
      orgSub: s.orgSub,
      formulaSheet: s.formulaSheet,
      examChrome: s.examChrome,
      sectionTotals: s.sectionTotals,
      extraPages: s.extraPages,
      accent: s.accent,
    })),
  );
  /* The right pane is ALWAYS the paper — build moved into the workbench
   * column. subView picks live (instant HTML) vs pdf (the true export);
   * paperMin collapses the pane so the workbench takes the room. */
  const [subView, setSubView] = useState<"live" | "pdf">("live");
  const [paperMin, setPaperMin] = useState(false);
  const [previewMode, setPreviewMode] = useState<PreviewMode>("qp");
  const [showHelp, setShowHelp] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [railMin, setRailMin] = useState(false);
  /** sidebar widened (420px) — room for the Paper studio's controls */
  const [railWide, setRailWide] = useState(false);
  const [bankOpen, setBankOpen] = useState(true);
  const [bankDrawer, setBankDrawer] = useState(false);
  /** which of the three themes is active — persisted, applied on <html> */
  const [theme, setTheme] = useState<ThemeName>("light");
  const [themeMenu, setThemeMenu] = useState(false);
  const themeRef = useRef<HTMLDivElement>(null);
  const [isFs, setIsFs] = useState(false);
  /** the Export button opens ONE quiet menu: question paper or mark scheme */
  const [exportMenu, setExportMenu] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  /** main scroll host — reset when the view switches so a mid-page scroll in
   *  Live never lands the user mid-page under the PDF toolbar */
  const mainRef = useRef<HTMLElement>(null);

  const { orgName, watermark } = useBranding();

  useEffect(() => {
    load();
    // theme + paper customisation persist in localStorage; hydrate after mount
    // so the first client render matches the server markup
    const saved = localStorage.getItem("tb-theme");
    if (saved === "dark" || saved === "grad") setTheme(saved);
    useBranding.persist.rehydrate();
  }, [load]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("theme-dark", theme === "dark");
    root.classList.toggle("theme-grad", theme === "grad");
    localStorage.setItem("tb-theme", theme);
  }, [theme]);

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

  /** Full screen is a display toggle — track the OS state so the icon stays
   *  honest when the user leaves via Esc. */
  useEffect(() => {
    const fn = () => setIsFs(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", fn);
    return () => document.removeEventListener("fullscreenchange", fn);
  }, []);

  /** The export + theme menus close on outside click / Escape. */
  useEffect(() => {
    if (!exportMenu && !themeMenu) return;
    const onDoc = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) setExportMenu(false);
      if (themeRef.current && !themeRef.current.contains(e.target as Node)) setThemeMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExportMenu(false);
        setThemeMenu(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [exportMenu, themeMenu]);

  const toggleFullscreen = useCallback(() => {
    try {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      else void document.documentElement.requestFullscreen().catch(() => {});
    } catch {
      /* fullscreen can be unavailable (embedded frames) — stay silent */
    }
  }, []);

  /** Customize — surface the Paper studio: expand + widen the left sidebar
   *  on desktop, the drawer on phones; then reveal the studio group itself
   *  so the button actually LANDS on the customization surface. */
  const openStudio = useCallback(() => {
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) {
      setRailMin(false);
      setRailWide(true);
    } else {
      setRailOpen(true);
    }
    requestAnimationFrame(() => {
      const el = document.getElementById("paper-studio");
      if (!el) return;
      (el as HTMLDetailsElement).open = true;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, []);

  /** A minimized paper is a desktop arrangement: crossing below the lg
   *  breakpoint restores the pane, so no narrow viewport can strand the
   *  user with a hidden paper. */
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const fn = () => {
      if (!mq.matches) setPaperMin(false);
    };
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);

  /** Warm both PDFs while the user works — in EITHER mode now: the live
   *  paper needs no server, but the export does, and a previewing user
   *  should still land an instant download. Build mode keeps its settle
   *  debounce; preview edits re-warm on the same schedule. */
  const draftIdsKey = draftIds.join(",");
  const settingsKey = useMemo(() => JSON.stringify(paperSettings), [paperSettings]);
  useEffect(() => {
    if (!draftIdsKey) return;
    const t = setTimeout(() => warmPreviews(draftIds, orgName, watermark, settingsKey, paperSettings), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftIdsKey, orgName, watermark, settingsKey]);

  /** Live status of the background preview build — drives the quiet dot on
   *  the Preview switch so users can SEE the paper being pre-built while
   *  they stay in Build mode. */
  const previewWarm = usePreviewWarmStatus(previewMode, draftIdsKey, orgName, watermark, settingsKey);

  /** View switches start from the top: the PDF toolbar then always sits
   *  below the paper header instead of sliding over it. */
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [subView, previewMode]);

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
      const warm = peekWarmBytes(mode, draftIdsKey, orgName, watermark, settingsKey);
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
          body: JSON.stringify({ ids, mode, org: orgName, wm: watermark, settings: paperSettings }),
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
    [slots, toast, paper, draftIdsKey, orgName, watermark, settingsKey, paperSettings],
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
        <div className="relative" ref={themeRef}>
          <button
            onClick={() => setThemeMenu((v) => !v)}
            aria-expanded={themeMenu}
            aria-haspopup="menu"
            title="Theme"
            className={themeMenu ? "bg-white/10 text-white" : iconBtn}
          >
            <Palette size={16} />
          </button>
          {themeMenu && (
            <div role="menu" className="absolute right-0 top-[calc(100%+8px)] w-[236px] rounded-xl border border-q-line bg-q-panel q-shadow-md p-1.5 z-50 q-fade-in">
              {THEMES.map((t) => (
                <button
                  key={t.key}
                  role="menuitemradio"
                  aria-checked={theme === t.key}
                  onClick={() => {
                    setTheme(t.key);
                    setThemeMenu(false);
                  }}
                  className={`w-full flex items-center gap-2.5 text-left px-2.5 py-2 rounded-lg transition-colors ${
                    theme === t.key ? "bg-q-panel2" : "hover:bg-q-panel2"
                  }`}
                >
                  <span
                    className="flex items-center shrink-0 rounded-full border border-q-line overflow-hidden"
                    aria-hidden
                  >
                    {t.swatch.map((c) => (
                      <span key={c} style={{ background: c, width: 12, height: 18 }} />
                    ))}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium text-q-ink">{t.label}</span>
                    <span className="block q-tag text-q-faint mt-0.5">{t.hint}</span>
                  </span>
                  {theme === t.key && <Check size={14} className="text-q-accent shrink-0" />}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          onClick={toggleFullscreen}
          className={isFs ? "bg-white/10 text-white" : iconBtn}
          title={isFs ? "Exit full screen" : "Full screen"}
        >
          {isFs ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>
        <button
          onClick={() => setShowHelp((v) => !v)}
          className={showHelp ? "bg-white/10 text-white" : iconBtn}
          title="How drafting works"
        >
          <CircleHelp size={16} />
        </button>
        {/* one export button, two documents — the menu keeps the navbar quiet */}
        <div className="relative" ref={exportRef}>
          <Button
            onClick={() => setExportMenu((v) => !v)}
            disabled={exporting !== null || stats.filled === 0}
            aria-expanded={exportMenu}
            aria-haspopup="menu"
            className="q-export-btn font-medium gap-1 h-8 px-2.5 sm:px-3"
          >
            <FileDown size={13} />
            <span className="hidden sm:inline">{exporting ? "Building…" : "Export"}</span>
            <ChevronDown size={12} className={`transition-transform ${exportMenu ? "rotate-180" : ""}`} />
          </Button>
          {exportMenu && (
            <div role="menu" className="absolute right-0 top-[calc(100%+8px)] w-[248px] rounded-xl border border-q-line bg-q-panel q-shadow-md p-1.5 z-50 q-fade-in">
              <button
                role="menuitem"
                onClick={() => {
                  setExportMenu(false);
                  doExport("qp");
                }}
                className="w-full flex items-start gap-2.5 text-left px-2.5 py-2 rounded-lg hover:bg-q-panel2 transition-colors"
              >
                <FileDown size={14} className="mt-0.5 text-q-accent shrink-0" />
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-medium text-q-ink">Question paper</span>
                  <span className="block q-tag text-q-faint mt-0.5">The exam paper — cover, questions, formula sheet</span>
                </span>
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setExportMenu(false);
                  doExport("ms");
                }}
                className="w-full flex items-start gap-2.5 text-left px-2.5 py-2 rounded-lg hover:bg-q-panel2 transition-colors"
              >
                <FileText size={14} className="mt-0.5 text-q-accent shrink-0" />
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-medium text-q-ink">Mark scheme</span>
                  <span className="block q-tag text-q-faint mt-0.5">Answers, marking points and guidance</span>
                </span>
              </button>
            </div>
          )}
        </div>
      </header>

      {showHelp && (
        <div className="px-5 py-2.5 border-b border-q-line bg-q-accentsoft text-[12.5px] text-q-muted leading-relaxed q-fade-in">
          Minimize the paper and the workbench splits into two: the bank on the left, your draft on the right.
          Drag or nudge to reorder, Replace picks any question from any topic. The pane on the right is the{" "}
          <span className="text-q-accent">live paper</span> — flip it to <span className="text-q-accent">PDF</span> for the exact export.
          Wrong move? <span className="text-q-accent">⌘Z</span> takes the draft back.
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
            <FilterRail
              onCollapse={() => setRailMin(true)}
              wide={railWide}
              onToggleWide={() => setRailWide((v) => !v)}
            />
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

        {/* question bank drawer — small screens; the workbench tabs ride along */}
        {bankDrawer && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-q-ink/30" onClick={() => setBankDrawer(false)} />
            <QuestionBank variant="drawer" onClose={() => setBankDrawer(false)} draft={<DraftPane />} />
          </div>
        )}

        {/* workbench — the question bank AND the paper under construction in
            one column; the pane on the right is just the paper. Expand grows
            into the 50/50 workstation (bank + build, no switching); minimize
            hands the room back to the paper. */}
        {bankOpen ? (
          <QuestionBank
            onClose={() => {
              /* in the 50/50 split "minimize" means: bring the paper back
                 (the bank becomes the compact column again) — never a blank
                 middle; in the compact column it collapses to the strip */
              if (paperMin) setPaperMin(false);
              else setBankOpen(false);
            }}
            onExpand={() => {
              setBankOpen(true);
              setPaperMin(true);
            }}
            expanded={paperMin}
            draft={<DraftPane expanded={paperMin} />}
          />
        ) : (
          <BankStrip onOpen={() => setBankOpen(true)} />
        )}

        {paperMin ? (
          /* paper minimized — one slim restore strip; the workbench (and rail)
              take the room. Desktop-only: crossing below lg auto-restores. */
          <div className="hidden lg:flex flex-col w-[46px] shrink-0 border-l border-q-line bg-q-panel items-center pt-3">
            <button
              onClick={() => setPaperMin(false)}
              title="Show the paper"
              aria-label="Show the paper"
              className="p-2 rounded-lg text-q-faint hover:text-q-ink hover:bg-q-panel2 transition-colors"
            >
              <PanelRightOpen size={16} />
            </button>
            <button
              onClick={() => setPaperMin(false)}
              title="Show the paper"
              className="q-label mt-2 text-q-faint hover:text-q-muted transition-colors"
              style={{ writingMode: "vertical-rl" }}
            >
              The paper
            </button>
          </div>
        ) : (
          <main ref={mainRef} className="flex-1 min-w-0 overflow-y-auto q-scroll relative">
            {/* paper header — the workstation chrome exactly as it was: the
                title names the document being read, Live/PDF picks the
                rendering, Customize opens the Paper studio, and minimize
                hands the room to the workbench. The qp/ms tabs live in the
                toolbars below, with the page counter and zoom. */}
            <div className="sticky top-0 z-10 bg-q-bg/85 backdrop-blur-md border-b border-q-line/70">
              <div className="max-w-[880px] mx-auto px-6 py-3 flex items-center gap-4">
                {/* left cluster — drawers (mobile) and the title */}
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
                  <h1 className="text-[16.5px] font-semibold text-q-ink tracking-tight leading-tight">
                    {previewMode === "qp" ? "Question paper" : "Mark scheme"}
                  </h1>
                  <p className="q-tag text-q-faint mt-0.5 truncate">
                    {stats.filled === 0
                      ? "pick questions in the workbench — the paper builds itself here"
                      : `${stats.filled} questions · ${stats.marks} marks · ${stats.minutes} min`}
                  </p>
                </div>
                <div className="flex-1" />
                {/* live / pdf — the exact export is one click, pre-built */}
                <div className="flex items-center rounded-lg border border-q-line bg-q-panel p-0.5 q-shadow-sm">
                  {(["live", "pdf"] as const).map((key) => {
                    const [label, Icon] = key === "live" ? (["Live", Eye] as const) : (["PDF", FileText] as const);
                    return (
                      <button
                        key={key}
                        onClick={() => setSubView(key)}
                        title={
                          key === "pdf"
                            ? previewWarm === "ready"
                              ? "The true PDF is pre-built — switches instantly"
                              : previewWarm === "warming"
                                ? "Pre-building the PDF in the background…"
                                : "The exported PDF, byte-for-byte"
                            : "The paper, rendered instantly from your draft"
                        }
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12.5px] font-medium transition-all ${
                          subView === key ? "bg-q-accent text-q-accentfg shadow-sm" : "text-q-muted hover:text-q-ink"
                        }`}
                      >
                        <Icon size={13} />
                        {label}
                        {key === "pdf" && previewWarm !== "none" && (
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
                {/* Customize — the Paper studio lives in the left sidebar */}
                <button
                  onClick={openStudio}
                  title="Customize the paper — fonts, front page, modules, accent"
                  aria-label="Customize the paper"
                  className="hidden lg:inline-flex p-2 rounded-md border border-q-line text-q-muted hover:text-q-ink bg-q-panel q-shadow-sm"
                >
                  <SlidersHorizontal size={15} />
                </button>
                <button
                  onClick={() => {
                    /* the 50/50 workbench needs the bank column open — never
                       a minimized paper beside a minimized bank (blank middle) */
                    setBankOpen(true);
                    setPaperMin(true);
                  }}
                  title="Minimize the paper — the workbench takes the room"
                  aria-label="Minimize the paper"
                  className="hidden lg:inline-flex p-2 rounded-md border border-q-line text-q-muted hover:text-q-ink bg-q-panel q-shadow-sm"
                >
                  <PanelRightClose size={15} />
                </button>
              </div>
            </div>

            <div className="max-w-[880px] mx-auto px-6 pt-3 pb-40">
              <PaperCanvas
                questions={draftQuestions}
                mode={previewMode}
                onModeChange={setPreviewMode}
                subView={subView}
                onSubViewChange={setSubView}
                active
                org={orgName}
                wm={watermark}
                settings={paperSettings}
              />
            </div>
          </main>
        )}
      </div>

      {/* status bar — one quiet line: the draft, its weight, its topics */}
      <footer className="border-t border-q-line bg-q-panel z-30">
        <div className="min-h-[44px] px-4 sm:px-5 py-2.5 flex items-center gap-x-4 gap-y-1.5 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[13px] font-semibold text-q-ink tabular-nums">
              {stats.filled}
              <span className="text-q-faint font-normal">/{stats.total}</span>
            </span>
            <span className="q-tag text-q-faint">questions</span>
            <span className="text-q-faint">·</span>
            <span className="text-[13px] font-semibold text-q-accent tabular-nums">{stats.marks}</span>
            <span className="q-tag text-q-faint">marks</span>
            <span className="text-q-faint">·</span>
            <span className="text-[13px] font-semibold text-q-ink tabular-nums">{stats.minutes}</span>
            <span className="q-tag text-q-faint">min</span>
          </div>

          {/* topic balance */}
          <div className="hidden lg:flex items-center gap-1.5 flex-1 min-w-0 ml-1 overflow-hidden">
            {[...stats.topics.entries()].slice(0, 3).map(([t, n]) => (
              <span key={t} className="q-tag text-q-muted bg-q-panel2 border border-q-line rounded-full px-2.5 py-1 truncate max-w-[150px] whitespace-nowrap shrink" title={t}>
                {t} · {n}
              </span>
            ))}
            {stats.topics.size > 3 && (
              <span className="q-tag text-q-faint whitespace-nowrap shrink-0">+{stats.topics.size - 3}</span>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
