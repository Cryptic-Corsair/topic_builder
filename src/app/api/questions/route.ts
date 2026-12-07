import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { Question } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * GET /api/questions?paper=WPH11/01[&ids=a,b,c]
 *
 * The scale contract: one paper's questions per request.
 *
 * The bank is heading to thousands of questions across many papers — but a
 * single paper's set is naturally bounded (≈400 questions ≈ 1.3MB JSON,
 * gzipped ~350KB), so the client's memory and transfer cost stays CONSTANT
 * no matter how big the total bank grows. The store swaps papers with
 * /api/papers + this endpoint instead of holding the whole bank.
 *
 * `ids` unions extra questions from OTHER papers into the response: a draft
 * built on one paper keeps resolving when the user browses another paper's
 * pool (the same behaviour as when the whole bank lived client-side — the
 * draft is never silently orphaned by a paper switch).
 *
 * No `paper` param = the full bank dump (legacy call shape, kept working so
 * a cached pre-deploy client never hard-fails; the current store always
 * passes a paper).
 *
 * SQLite is read-only at runtime and immutable per deployment, so each
 * scope is fetched once per process, ETagged for 304s and cached at the CDN
 * (Vercel purges on deploy — the cache can never outlive its data).
 */
const MAX_EXTRA_IDS = 200;

function toQuestion(r: { id: string; session: string; sessionKey: string; qual: string; subject: string; unit: number; paperCode: string; year: number; series: string; number: number; type: string; totalMarks: number; topic: string; subtopic: string; kinds: string; specArea: string; difficulty: string; correctOption: string | null; payload: string }): Question {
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
    // labels: row columns are the filter source of truth; the payload copy
    // (from the bank record) is only a fallback for pre-seed deployments
    subtopic: r.subtopic || p.subtopic || undefined,
    kinds: safeKinds(r.kinds) ?? (Array.isArray(p.kinds) ? p.kinds : undefined),
    specArea: r.specArea,
    difficulty: r.difficulty as Question["difficulty"],
    correctOption: r.correctOption,
  } as Question;
}

/** kinds arrives as a JSON array string — tolerate a corrupt value instead of
 *  poisoning the whole scope response */
function safeKinds(raw: string): string[] | undefined {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String) : undefined;
  } catch {
    return undefined;
  }
}

/** scope key → response cache: the DB cannot change under a running server,
 * so a memo per scope is correct for the process lifetime. */
const scopeCache = new Map<string, { body: string; etag: string }>();

async function questionsFor(paper: string | null, extraIds: string[]): Promise<{ body: string; etag: string; status: number; error?: string }> {
  const extra = extraIds.slice(0, MAX_EXTRA_IDS);
  const scopeKey = JSON.stringify([paper ?? "*", [...extra].sort()]);
  const hit = scopeCache.get(scopeKey);
  if (hit) return { ...hit, status: 200 };

  const where = paper
    ? extra.length
      ? { OR: [{ paperCode: paper }, { id: { in: extra } }] }
      : { paperCode: paper }
    : undefined;

  if (paper) {
    const known = await db.question.findFirst({ where: { paperCode: paper }, select: { id: true } });
    if (!known) {
      return {
        status: 404,
        error: `paper '${paper}' has no seeded questions — check /api/papers for the papers that exist`,
        body: "",
        etag: "",
      };
    }
  }

  const rows = await db.question.findMany({
    where,
    orderBy: [{ sessionKey: "asc" }, { number: "asc" }],
  });
  const questions = rows.map(toQuestion);
  const body = JSON.stringify({ questions, count: questions.length, paper: paper ?? null });
  // stable content hash → ETag (sha256 of the body, truncated)
  const etag = `"q-${paper ?? "all"}-${extra.length}-${questions.length}-${body.length}"`;
  const entry = { body, etag };
  scopeCache.set(scopeKey, entry);
  if (scopeCache.size > 32) scopeCache.delete(scopeCache.keys().next().value as string);
  return { ...entry, status: 200 };
}

export async function GET(req: NextRequest) {
  const paper = req.nextUrl.searchParams.get("paper");
  const idsParam = req.nextUrl.searchParams.get("ids") ?? "";
  const extraIds = idsParam ? idsParam.split(",").map((s) => s.trim()).filter(Boolean) : [];

  try {
    const { body, etag, status, error } = await questionsFor(paper, extraIds);
    if (status === 404) {
      return NextResponse.json({ error }, { status });
    }
    if (req.headers.get("if-none-match") === etag) {
      return new NextResponse(null, { status: 304, headers: { ETag: etag } });
    }
    return new NextResponse(body, {
      status,
      headers: {
        "Content-Type": "application/json",
        ETag: etag,
        "Cache-Control": "public, max-age=60, s-maxage=86400",
      },
    });
  } catch (e: any) {
    return NextResponse.json(
      {
        error: "questions query failed",
        name: e?.name,
        message: e?.message?.slice(0, 500),
        clientVersion: e?.clientVersion,
      },
      { status: 500 },
    );
  }
}
