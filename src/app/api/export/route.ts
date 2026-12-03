import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { buildPaper } from "@/lib/pdf";
import { profileForQuestions } from "@/lib/pdf";
import type { Question } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";   // pdf-lib + sharp + fs — never edge
export const maxDuration = 60;

/**
 * One engine, one endpoint.
 *
 *   POST /api/export  { ids, mode, org?, wm? }  → attachment download
 *   GET  /api/export?ids=a,b&mode=qp|ms&org=&wm= → inline PDF (site preview + open-in-tab)
 *
 * Both verbs run through the exact same loadQuestions → buildPaper path, so the
 * on-screen preview is byte-for-byte the paper the download button produces —
 * there is no second layout implementation anywhere.
 *
 * org / wm are the user's paper customisation: institution name on the covers
 * (blank = nothing prints) and a diagonal watermark on every page.
 */

const cleanParam = (v: string | null | undefined, max: number): string =>
  (v ?? "").toString().trim().slice(0, max);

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

/** Rendered papers are deterministic given ids+mode — cache the bytes so the
 *  site preview (and repeat exports) don't pay the full layout cost every
 *  time. Small LRU; `fresh=1` bypasses it for the preview's rebuild button. */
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

async function getOrBuild(ids: string[], mode: "qp" | "ms", org: string, wm: string, fresh: boolean) {
  const key = `${mode}:${ids.join(",")}:${org}:${wm}`;
  if (!fresh) {
    const hit = cacheGet(key);
    if (hit) return hit;
    const pending = inflight.get(key);
    if (pending) return pending;
  }
  const build = (async () => {
    const ordered = await loadQuestions(ids);
    const bytes = await buildPaper(ordered, mode, { orgName: org, watermark: wm });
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

async function buildResponse(ids: string[], mode: "qp" | "ms", inline: boolean, fresh = false, org = "", wm: string = ""): Promise<NextResponse> {
  if (!ids.length) {
    return NextResponse.json({ error: "no questions selected" }, { status: 400 });
  }
  const { bytes, label } = await getOrBuild(ids, mode, org, wm, fresh);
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
    return await buildResponse(ids, mode, false, false, org, wm);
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
    return await buildResponse(ids, mode, true, fresh, org, wm);
  } catch (e: any) {
    console.error("export error:", e);
    return NextResponse.json({ error: e?.message ?? "export failed" }, { status: 500 });
  }
}
