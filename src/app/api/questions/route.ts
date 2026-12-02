import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { Question } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET() {
  const rows = await db.question.findMany({
    orderBy: [{ sessionKey: "asc" }, { number: "asc" }],
  });
  const questions: Question[] = rows.map((r) => {
    const p = JSON.parse(r.payload);
    return {
      ...p,
      questionId: r.id,
      session: r.session,
      sessionKey: r.sessionKey,
      qual: r.qual,
      subject: r.subject,
      unit: r.unit,
      paperCode: r.paperCode,
      year: r.year,
      series: r.series,
      number: r.number,
      type: r.type as Question["type"],
      totalMarks: r.totalMarks,
      topic: r.topic,
      specArea: r.specArea,
      difficulty: r.difficulty as Question["difficulty"],
      correctOption: r.correctOption,
    } as Question;
  });
  return NextResponse.json({ questions, count: questions.length });
}
