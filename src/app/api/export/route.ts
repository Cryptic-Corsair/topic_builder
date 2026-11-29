import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { buildPaper } from "@/lib/pdf";
import type { Question } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ids: string[] = body.ids ?? [];
    const mode: "qp" | "ms" = body.mode === "ms" ? "ms" : "qp";
    if (!ids.length) {
      return NextResponse.json({ error: "no questions selected" }, { status: 400 });
    }
    const rows = await db.question.findMany({ where: { id: { in: ids } } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const ordered = ids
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
          topicTags: JSON.parse(r!.topicTags),
          specArea: r!.specArea,
          difficulty: r!.difficulty,
          correctOption: r!.correctOption,
        } as Question;
      });

    const bytes = await buildPaper(ordered, mode);
    const label = mode === "qp" ? "Quanta-WPH11-Topical-Paper.pdf" : "Quanta-WPH11-Mark-Scheme.pdf";
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${label}"`,
      },
    });
  } catch (e: any) {
    console.error("export error:", e);
    return NextResponse.json({ error: e?.message ?? "export failed" }, { status: 500 });
  }
}
