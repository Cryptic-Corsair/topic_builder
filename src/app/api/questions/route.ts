import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { Question } from "@/lib/types";

export const dynamic = "force-dynamic";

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
      year: r.year,
      series: r.series,
      paperCode: r.paperCode,
      number: r.number,
      type: r.type,
      totalMarks: r.totalMarks,
      topic: r.topic,
      topicTags: JSON.parse(r.topicTags),
      specArea: r.specArea,
      difficulty: r.difficulty,
      correctOption: r.correctOption,
    } as Question;
  });
  return NextResponse.json({ questions, count: questions.length });
}
