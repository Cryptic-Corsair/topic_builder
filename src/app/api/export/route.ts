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
 *   POST /api/export  { ids, mode }         → attachment download
 *   GET  /api/export?ids=a,b&mode=qp|ms     → inline PDF (site preview + open-in-tab)
 *
 * Both verbs run through the exact same loadQuestions → buildPaper path, so the
 * on-screen preview is byte-for-byte the paper the download button produces —
 * there is no second layout implementation anywhere.
 */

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

async function buildResponse(ids: string[], mode: "qp" | "ms", inline: boolean): Promise<NextResponse> {
  if (!ids.length) {
    return NextResponse.json({ error: "no questions selected" }, { status: 400 });
  }
  const ordered = await loadQuestions(ids);
  const bytes = await buildPaper(ordered, mode);
  // filename derives from the paper's registry profile (fileLabel), never a
  // hardcoded unit — physics/chemistry/maths each export under their own label
  const fileLabel = profileForQuestions(ordered).fileLabel;
  const label = mode === "qp" ? `Quanta-${fileLabel}-Topical-Paper.pdf` : `Quanta-${fileLabel}-Mark-Scheme.pdf`;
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
    return await buildResponse(ids, mode, false);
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
    return await buildResponse(ids, mode, true);
  } catch (e: any) {
    console.error("export error:", e);
    return NextResponse.json({ error: e?.message ?? "export failed" }, { status: 500 });
  }
}
