import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { buildPaper } from "@/lib/pdf";
import { profileForQuestions } from "@/lib/pdf";
import { normalizePaperSettings, DEFAULT_PAPER_SETTINGS } from "@/lib/paper-settings";
import type { Question } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";   // pdf-lib + sharp + fs — never edge
export const maxDuration = 60;

/**
 * One engine, one endpoint.
 *
 *   POST /api/export  { ids, mode, org?, wm?, settings? }  → attachment download
 *   GET  /api/export?ids=a,b&mode=qp|ms&org=&wm=&ps={json}  → inline PDF (site preview + open-in-tab)
 *
 * Both verbs run through the exact same loadQuestions → buildPaper path, so the
 * on-screen preview is byte-for-byte the paper the download button produces —
 * there is no second layout implementation anywhere.
 *
 * org / wm / settings are the user's paper customization: institution name on
 * the covers (blank = nothing prints), a diagonal watermark on every page, and
 * the Paper studio's settings (fonts, front page, modules, accents) — every
 * unknown field falls back to the authentic default via normalizePaperSettings.
 */

const cleanParam = (v: string | null | undefined, max: number): string =>
  (v ?? "").toString().trim().slice(0, max);

/** settings arrive as a JSON object (POST) or a JSON query param (GET) —
 *  anything unreadable becomes the default paper */
function settingsFrom(raw: unknown) {
  if (!raw) return DEFAULT_PAPER_SETTINGS;
  try {
    const obj = typeof raw === "string" ? JSON.parse(raw) : raw;
    return normalizePaperSettings(obj);
  } catch {
    return DEFAULT_PAPER_SETTINGS;
  }
}

async function loadQuestions(ids: string[]): Promise<Question[]> {
  const rows = await db.question.findMany({ where: { id: { in: ids } } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((r) => {
      const p = JSON.parse(r!.payload);
      return {
        ...p,
        questionId: r!.id,
        session: r!.session,
        sessionKey: r!.sessionKey,
        year: r!.year,
        series: r!.series,
        paperCode: r!.paperCode,
        number: r!.number,
        type: r!.type,
        totalMarks: r!.totalMarks,
        topic: r!.topic,
        specArea: r!.specArea,
        difficulty: r!.difficulty,
        correctOption: r!.correctOption,
      } as Question;
    });
}

/** Rendered papers are deterministic given ids+mode+settings — cache the bytes
 *  so the site preview (and repeat exports) don't pay the full layout cost
 *  every time. Small LRU; `fresh=1` bypasses it for the preview's rebuild. */
const pdfCache = new Map<string, { bytes: Uint8Array<ArrayBuffer>; label: string }>();
const PDF_CACHE_MAX = 24;
function cacheGet(key: string) {
  const hit = pdfCache.get(key);
  if (!hit) return undefined;
  pdfCache.delete(key);
  pdfCache.set(key, hit); // LRU refresh
  return hit;
}
function cacheSet(key: string, value: { bytes: Uint8Array<ArrayBuffer>; label: string }) {
  if (pdfCache.has(key)) pdfCache.delete(key);
  pdfCache.set(key, value);
  if (pdfCache.size > PDF_CACHE_MAX) {
    const oldest = pdfCache.keys().next().value;
    if (oldest !== undefined) pdfCache.delete(oldest);
  }
}

/** Identical concurrent requests share ONE build: the Build tab's warm-up and
 *  the Preview tab's own fetch both land here, and without dedup a quick
 *  Build→Preview switch would lay the same paper out twice. fresh=1 bypasses
 *  cache and dedup (the preview's explicit rebuild button). */
const inflight = new Map<string, Promise<{ bytes: Uint8Array<ArrayBuffer>; label: string }>>();

async function getOrBuild(ids: string[], mode: "qp" | "ms", org: string, wm: string, settings: ReturnType<typeof normalizePaperSettings>, fresh: boolean, figureOrigin: string) {
  // stable cache identity: the normalized settings (only non-defaults matter,
  // but hashing the whole object is simpler and always correct)
  const sKey = JSON.stringify(settings);
  const key = `${mode}:${ids.join(",")}:${org}:${wm}:${sKey}`;
  if (!fresh) {
    const hit = cacheGet(key);
    if (hit) return hit;
    const pending = inflight.get(key);
    if (pending) return pending;
  }
  const build = (async () => {
    const ordered = await loadQuestions(ids);
    const bytes = await buildPaper(ordered, mode, { orgName: org, watermark: wm, settings }, { figureOrigin });
    // filename derives from the paper's registry profile (fileLabel), never a
    // hardcoded unit — physics/chemistry/maths each export under their own label
    const fileLabel = profileForQuestions(ordered).fileLabel;
    const label = mode === "qp" ? `${fileLabel}-Topical-Paper.pdf` : `${fileLabel}-Mark-Scheme.pdf`;
    const value = { bytes: new Uint8Array(bytes), label };
    cacheSet(key, value);
    return value;
  })();
  if (!fresh) {
    inflight.set(key, build);
    build.finally(() => inflight.delete(key)).catch(() => {});
  }
  return build;
}

async function buildResponse(ids: string[], mode: "qp" | "ms", inline: boolean, fresh = false, org = "", wm: string = "", rawSettings?: unknown, figureOrigin = ""): Promise<NextResponse> {
  if (!ids.length) {
    return NextResponse.json({ error: "no questions selected" }, { status: 400 });
  }
  const { bytes, label } = await getOrBuild(ids, mode, org, wm, settingsFrom(rawSettings), fresh, figureOrigin);
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${label}"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ids: string[] = body.ids ?? [];
    const mode: "qp" | "ms" = body.mode === "ms" ? "ms" : "qp";
    const org = cleanParam(body.org, 80);
    const wm = cleanParam(body.wm, 60);
    return await buildResponse(ids, mode, false, body.fresh === true, org, wm, body.settings, req.nextUrl.origin);
  } catch (e: any) {
    console.error("export error:", e);
    return NextResponse.json({ error: e?.message ?? "export failed" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const ids = (searchParams.get("ids") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const mode: "qp" | "ms" = searchParams.get("mode") === "ms" ? "ms" : "qp";
    const fresh = searchParams.get("fresh") === "1";
    const org = cleanParam(searchParams.get("org"), 80);
    const wm = cleanParam(searchParams.get("wm"), 60);
    return await buildResponse(ids, mode, true, fresh, org, wm, searchParams.get("ps"), req.nextUrl.origin);
  } catch (e: any) {
    console.error("export error:", e);
    return NextResponse.json({ error: e?.message ?? "export failed" }, { status: 500 });
  }
}
