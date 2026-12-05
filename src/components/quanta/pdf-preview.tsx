"use client";

/**
 * PdfPreview — the site preview of the paper.
 *
 * S1/S2 of the roadmap: there is exactly ONE layout engine (src/lib/pdf.ts).
 * This component does not lay anything out — it fetches the PDF that
 * /api/export builds for the current draft and rasterizes it with pdf.js.
 * What you see on screen is therefore the exported paper itself, not a
 * re-implementation of it.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Eye, Loader2, Maximize2, RefreshCw } from "lucide-react";

export type PreviewMode = "qp" | "ms";

type Zoom = "fit" | 1 | 1.5 | 2;

const ZOOMS: { key: Zoom; label: string }[] = [
  { key: "fit", label: "Fit" },
  { key: 1, label: "100%" },
  { key: 1.5, label: "150%" },
  { key: 2, label: "200%" },
];

type PdfjsModule = typeof import("pdfjs-dist");
type PdfDoc = Awaited<ReturnType<PdfjsModule["getDocument"]>["promise"]>;

let pdfjsPromise: Promise<PdfjsModule> | null = null;
async function getPdfjs(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((m) => {
      m.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return m;
    });
  }
  return pdfjsPromise;
}

const PT_W = 595.28;
const PT_H = 841.89;

/** Rendered PDF bytes (+ the server's download filename), cached per
 *  ids+mode+branding. Switching Build→Preview (or leaving and coming back)
 *  reuses these bytes instantly instead of making the server rebuild the whole
 *  paper — the cache only misses when the draft itself changes. Small LRU so
 *  long sessions don't accumulate memory. The export button also downloads
 *  straight from here when the exact paper is warm (phase 3). */
interface WarmBytes { buf: ArrayBuffer; filename?: string }
const bytesCache = new Map<string, WarmBytes>();
const BYTES_CACHE_MAX = 8;

/** Cache-change listeners — power the usePreviewWarmStatus hook so the Build
 *  tab can show the "preview ready" dot the moment background bytes land. */
const cacheListeners = new Set<() => void>();
function notifyCacheChanged() {
  for (const l of cacheListeners) l();
}

function cacheBytes(key: string, buf: ArrayBuffer, filename?: string) {
  if (bytesCache.has(key)) bytesCache.delete(key);
  bytesCache.set(key, { buf, filename });
  if (bytesCache.size > BYTES_CACHE_MAX) {
    const oldest = bytesCache.keys().next().value;
    if (oldest !== undefined) bytesCache.delete(oldest);
  }
  notifyCacheChanged();
}

interface PdfPageProps {
  doc: PdfDoc;
  pageNum: number;
  scale: number; // css px per pt
  dpr: number;
  eager: boolean;
  onVisible: (n: number) => void;
}

function PdfPage({ doc, pageNum, scale, dpr, eager, onVisible }: PdfPageProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(eager);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            setVisible(true);
            if (e.intersectionRatio > 0.5) onVisible(pageNum);
          }
        }
      },
      { root: null, rootMargin: "800px 0px", threshold: [0, 0.5] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [pageNum, onVisible]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    (async () => {
      try {
        const page = await doc.getPage(pageNum);
        if (cancelled || !canvasRef.current) return;
        const viewport = page.getViewport({ scale: scale * dpr });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        renderTaskRef.current?.cancel();
        const task = page.render({ canvas, viewport });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err: any) {
        if (err?.name !== "RenderingCancelledException" && !cancelled) {
          console.error(`page ${pageNum} render error:`, err?.message ?? err);
        }
      }
    })();
    return () => {
      cancelled = true;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        /* noop */
      }
    };
  }, [doc, pageNum, scale, dpr, visible]);

  const cssW = PT_W * scale;
  const cssH = PT_H * scale;

  return (
    <div
      ref={wrapRef}
      data-page={pageNum}
      className="relative bg-white shrink-0"
      style={{
        width: cssW,
        height: cssH,
        boxShadow: "0 0 0 1px rgba(19,26,36,0.10), 0 6px 22px -10px rgba(19,26,36,0.30)",
      }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: cssW, height: cssH, display: "block" }}
        aria-label={`Page ${pageNum}`}
      />
      {!visible && (
        <div className="absolute inset-0 flex items-center justify-center bg-q-panel2/60">
          <Loader2 size={18} className="animate-spin text-q-faint" />
        </div>
      )}
      <span className="absolute -top-0.5 right-1 q-tag text-q-faint/80 bg-q-bg/70 px-1 rounded-b">{pageNum}</span>
    </div>
  );
}

interface PdfPreviewProps {
  ids: string[];
  mode: PreviewMode;
  /** the QP/MS switch lives in this toolbar — standalone hosts must pass it */
  onModeChange?: (m: PreviewMode) => void;
  /** true while the preview tab is visible — fetches only run then, and the
   *  component keeps its loaded doc otherwise (no rebuild on tab switch). */
  active: boolean;
  /** Customize your paper values — part of the cache identity, sent to the
   *  engine so the preview shows the exact customized paper. */
  org: string;
  wm: string;
  /** Paper studio settings, serialized — part of the cache identity and of
   *  every fetch (the engine normalizes it server-side). */
  settingsKey: string;
}

const brandingKey = (mode: string, idsKey: string, org: string, wm: string, settingsKey = "") =>
  `${mode}:${idsKey}:${org}:${wm}:${settingsKey}`;

/** Fetch-and-cache a preview's PDF bytes without rendering anything. Called
 *  from the Build tab the moment the draft settles — by the time the user
 *  opens Preview the bytes are already local, so it appears instantly. QP is
 *  warmed first (the primary document), MS right after; both are best-effort
 *  and deduplicated per key. Warm fetches for an OLDER draft are aborted the
 *  moment a newer draft settles, so the server never finishes obsolete
 *  papers on our behalf. */
const inflightWarm = new Map<string, Promise<void>>();
let warmAbort: AbortController | null = null;
let lastWarmRound = "";
export function warmPreviews(ids: string[], org: string, wm: string, settingsKey = "", settings?: unknown): void {
  if (!ids.length) return;
  const idsKey = ids.join(",");
  const round = `${idsKey}:${org}:${wm}:${settingsKey}`;
  if (round !== lastWarmRound) {
    warmAbort?.abort();
    warmAbort = new AbortController();
    lastWarmRound = round;
  }
  const signal = warmAbort!.signal;
  let started = false;
  for (const mode of ["qp", "ms"] as const) {
    const key = brandingKey(mode, idsKey, org, wm, settingsKey);
    if (bytesCache.has(key) || inflightWarm.has(key)) continue;
    const p = (async () => {
      try {
        const qs = new URLSearchParams({ ids: idsKey, mode });
        if (org) qs.set("org", org);
        if (wm) qs.set("wm", wm);
        if (settingsKey && settingsKey !== "{}") qs.set("ps", settingsKey);
        const res = await fetch(`/api/export?${qs.toString()}`, { signal });
        if (!res.ok) return;
        const cd = res.headers.get("content-disposition") ?? "";
        cacheBytes(key, await res.arrayBuffer(), cd.match(/filename="([^"]+)"/)?.[1]);
      } catch {
        /* aborted or failed — best-effort; the real fetch retries when Preview opens */
      } finally {
        inflightWarm.delete(key);
      }
    })();
    inflightWarm.set(key, p);
    started = true;
  }
  // announce the warm start so the "warming" dot appears immediately
  // (it ends when the bytes land — cacheBytes notifies again)
  if (started) notifyCacheChanged();
}

export type PreviewWarmStatus = "none" | "warming" | "ready";

/** Phase 3 "Service": the export button downloads straight from the warm
 *  cache when this exact paper (mode + ids + branding) is already built —
 *  zero network, zero wait, byte-for-byte the same PDF the server would
 *  return. Returns a COPY of the master bytes so the cache stays usable. */
export function peekWarmBytes(mode: PreviewMode, idsKey: string, org: string, wm: string, settingsKey = ""): WarmBytes | null {
  const hit = bytesCache.get(brandingKey(mode, idsKey, org, wm, settingsKey));
  if (!hit) return null;
  return { buf: hit.buf.slice(0), filename: hit.filename };
}

/** Live warm-up status for one preview identity — lets the Build tab show a
 *  quiet dot on the Preview switch: amber while the paper is being built in
 *  the background, green once the bytes are local and the switch is instant. */
export function usePreviewWarmStatus(
  mode: PreviewMode,
  idsKey: string,
  org: string,
  wm: string,
  settingsKey = "",
): PreviewWarmStatus {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    cacheListeners.add(l);
    return () => {
      cacheListeners.delete(l);
    };
  }, []);
  if (!idsKey) return "none";
  const key = brandingKey(mode, idsKey, org, wm, settingsKey);
  if (bytesCache.has(key)) return "ready";
  if (inflightWarm.has(key)) return "warming";
  return "none";
}

export function PdfPreview({ ids, mode, onModeChange, active, org, wm, settingsKey = "" }: PdfPreviewProps) {
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [status, setStatus] = useState<"idle" | "fetching" | "ready" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [containerW, setContainerW] = useState(0);
  /* defaults to Fit like the live view — the page fills the column */
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [currentPage, setCurrentPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [docKey, setDocKey] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  /** current PDFDocumentLoadingTask — pdf.js v6: destroy() lives here, not on the doc */
  const taskRef = useRef<{ destroy: () => Promise<void> } | null>(null);
  /** set by the rebuild button — next load skips both client and server caches */
  const freshRef = useRef(false);

  const idsKey = useMemo(() => ids.join(","), [ids]);
  const url = useMemo(() => {
    if (!idsKey) return null;
    const qs = new URLSearchParams({ ids: idsKey, mode });
    if (org) qs.set("org", org);
    if (wm) qs.set("wm", wm);
    if (settingsKey && settingsKey !== "{}") qs.set("ps", settingsKey);
    return `/api/export?${qs.toString()}`;
  }, [idsKey, mode, org, wm, settingsKey]);

  /* The fit scale must track the real container on EVERY mount (the preview
   * mounts/unmounts on each Live⇄PDF flip), so measure through a ref callback
   * — a mount effect would observe a detached node after the first flip and
   * the pages would freeze at a stale width. */
  const roRef = useRef<ResizeObserver | null>(null);
  const attachContainer = useCallback((el: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    roRef.current = null;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) setContainerW(e.contentRect.width);
    });
    ro.observe(el);
    roRef.current = ro;
    setContainerW(el.getBoundingClientRect().width);
  }, []);

  /* fetch + load the PDF (debounced, abortable, stale doc kept until replaced).
   * Runs only while the preview is the active view; bytes are served from the
   * client cache when this exact paper was already built. */
  useEffect(() => {
    if (!url || !active) return;
    let cancelled = false;
    const ac = new AbortController();
    const fresh = freshRef.current;
    freshRef.current = false;
    const timer = setTimeout(async () => {
      setStatus("fetching");
      try {
        /* pdf.js TRANSFERS the buffer to its worker, detaching it — always
         * hand it a fresh copy and keep the cached master bytes alive. */
        const cacheKey = brandingKey(mode, idsKey, org, wm, settingsKey);
        const master0 = fresh ? undefined : bytesCache.get(cacheKey);
        let buf = master0 ? master0.buf.slice(0) : undefined;
        if (!buf && !fresh) {
          /* A warm-up for this exact paper may still be running (it started
           * on the Build tab) — await it instead of racing it with a second
           * request; the server dedups regardless, this saves the round trip. */
          const warm = inflightWarm.get(cacheKey);
          if (warm) {
            try {
              await warm;
            } catch {
              /* fall through to a direct fetch */
            }
          }
          if (cancelled) return;
          const master = bytesCache.get(cacheKey);
          buf = master ? master.buf.slice(0) : undefined;
        }
        if (!buf) {
          const res = await fetch(fresh ? `${url}&fresh=1` : url, { signal: ac.signal });
          if (!res.ok) throw new Error(`server returned ${res.status}`);
          const cd = res.headers.get("content-disposition") ?? "";
          buf = await res.arrayBuffer();
          cacheBytes(cacheKey, buf, cd.match(/filename="([^"]+)"/)?.[1]);
        }
        if (cancelled) return;
        const pdfjs = await getPdfjs();
        const task = pdfjs.getDocument({
          data: new Uint8Array(buf.slice(0)),
        });
        const loaded = await task.promise;
        if (cancelled) {
          task.destroy().catch(() => {});
          return;
        }
        taskRef.current?.destroy().catch(() => {});
        taskRef.current = task;
        setDoc(loaded);
        setDocKey((k) => k + 1);
        setNumPages(loaded.numPages);
        setCurrentPage(1);
        setStatus("ready");
        setError(null);
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
      } catch (err: any) {
        if (cancelled || err?.name === "AbortError") return;
        console.error("preview load error:", err);
        setStatus("error");
        setError(err?.message ?? "preview failed");
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      ac.abort();
    };
  }, [url, idsKey, mode, active, org, wm, settingsKey, reloadKey]);

  /* teardown the worker when the preview unmounts */
  useEffect(
    () => () => {
      taskRef.current?.destroy().catch(() => {});
    },
    [],
  );

  /* the fit scale — or the reader's chosen printed size */
  const scale = useMemo(() => {
    if (zoom === "fit") return Math.max(0.3, containerW / PT_W);
    return zoom;
  }, [zoom, containerW]);

  const dpr = useMemo(() => {
    if (typeof window === "undefined") return 1;
    return Math.min(2, window.devicePixelRatio || 1);
  }, []);

  const onVisible = useCallback((n: number) => setCurrentPage(n), []);

  return (
    <div ref={attachContainer} className="flex flex-col min-h-0">
      {/* toolbar — the classic reader chrome: document tabs, the page pill,
          the zoom row and the quiet boxed actions on the right */}
      <div className="sticky top-0 z-10 bg-q-bg/90 backdrop-blur-md border-b border-q-line/70 -mx-1 px-1">
        <div className="py-2.5 flex items-center gap-2 flex-wrap">
          {onModeChange && (
            <div className="flex items-center rounded-lg border border-q-line bg-q-panel p-0.5 q-shadow-sm">
              {(["qp", "ms"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => onModeChange(m)}
                  aria-pressed={mode === m}
                  className={`px-3 py-1.5 rounded-md text-[12px] font-medium transition-all ${
                    mode === m ? "bg-q-accent text-q-accentfg shadow-sm" : "text-q-muted hover:text-q-ink"
                  }`}
                >
                  {m === "qp" ? "Question paper" : "Mark scheme"}
                </button>
              ))}
            </div>
          )}

          <div className="flex-1" />

          {/* status / page count */}
          {status === "fetching" && (
            <span className="q-tag flex items-center gap-1.5 text-q-accent">
              <Loader2 size={12} className="animate-spin" /> building paper…
            </span>
          )}
          {status === "ready" && (
            <span className="q-tag text-q-muted border border-q-line bg-q-panel rounded-full px-2.5 py-1 tabular-nums">
              {currentPage} <span className="text-q-faint">/ {numPages} pages</span>
            </span>
          )}
          {status === "error" && <span className="q-tag text-q-rose">error: {error}</span>}

          {/* zoom */}
          <div className="flex items-center rounded-lg border border-q-line bg-q-panel p-0.5">
            {ZOOMS.map((z) => (
              <button
                key={String(z.key)}
                onClick={() => setZoom(z.key)}
                aria-pressed={zoom === z.key}
                title={z.key === "fit" ? "Fit the page to the column" : "Printed size"}
                className={`px-2.5 py-1.5 rounded-md text-[12px] font-medium transition-all ${
                  zoom === z.key ? "bg-q-accentsoft text-q-accent" : "text-q-muted hover:text-q-ink"
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => {
              freshRef.current = true;
              setReloadKey((k) => k + 1);
            }}
            title="Rebuild this preview"
            className="p-2 rounded-lg border border-q-line bg-q-panel text-q-muted hover:text-q-ink transition-colors"
          >
            <RefreshCw size={13} className={status === "fetching" ? "animate-spin" : ""} />
          </button>
          {url && (
            <button
              onClick={() => window.open(url, "_blank")}
              title="Open the PDF in a new tab"
              className="p-2 rounded-lg border border-q-line bg-q-panel text-q-muted hover:text-q-ink transition-colors"
            >
              <Maximize2 size={13} />
            </button>
          )}
        </div>
      </div>

      {/* pages */}
      <div ref={scrollRef} className="flex-1 min-h-0 pt-4 pb-10 flex justify-center">
        {status === "fetching" && !doc ? (
          /* page-shaped shimmer while the engine builds — reads as "the paper
             is coming", not as a stalled spinner */
          <div className="flex flex-col items-center gap-6 pt-2 w-full">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="q-skeleton rounded-[4px] border border-q-line/60 shrink-0"
                style={{ width: "min(100%, 620px)", aspectRatio: "595.28 / 841.89" }}
              />
            ))}
            <div className="q-tag text-q-faint flex items-center gap-2 -mt-3">
              <Loader2 size={12} className="animate-spin text-q-muted" />
              building paper — rendered once, then cached
            </div>
          </div>
        ) : status === "idle" || !doc ? (
          <div className="q-panel rounded-xl px-6 py-12 text-center mt-4 self-start q-shadow-sm q-fade-in w-full max-w-[420px]">
            <div className="mx-auto w-11 h-11 rounded-full bg-q-accentsoft border border-q-accent/20 flex items-center justify-center mb-3.5">
              <Eye size={18} className="text-q-accent" />
            </div>
            <div className="text-[15px] font-medium text-q-ink">
              {status === "error" ? "Preview failed" : "Nothing to preview yet"}
            </div>
            <div className="q-tag text-q-faint mt-2 leading-relaxed">
              {status === "error"
                ? error
                : "Fill the draft in the workbench, then come back —\nthe preview is pre-built while you work"}
            </div>
          </div>
        ) : (
          <div
            className={
              zoom === "fit"
                ? "flex flex-col items-center gap-5"
                : "flex flex-col items-start gap-5 overflow-x-auto q-scroll px-1"
            }
          >
            {Array.from({ length: numPages }, (_, i) => (
              <PdfPage
                key={`${docKey}-${i + 1}`}
                doc={doc}
                pageNum={i + 1}
                scale={scale}
                dpr={dpr}
                eager={i < 2}
                onVisible={onVisible}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
