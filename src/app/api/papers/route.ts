import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { allPapers } from "@/lib/paper-meta";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 15;

/**
 * GET /api/papers — the scale-safe bank summary.
 *
 * The question bank grows by PAPER (registry entry + sessions); a single
 * paper's question set is naturally bounded (~2 sessions/year × 10 years ×
 * ~19 questions ≈ 400), so the client never needs the full bank in memory —
 * it needs the paper list (this endpoint, ~1KB at hundreds of papers) and
 * then one paper's questions via /api/questions?paper=…
 *
 * Order follows the registry (spec order: subject → unit), not the DB, so
 * the paper selector has a stable, curated sequence. Only papers with
 * seeded questions are listed — a registry paper with no rows is not yet
 * buildable and must not appear as an empty selector.
 *
 * The SQLite file is read-only at runtime and immutable per deployment, so
 * the summary is computed once per process and cached for the CDN.
 */
let memo: { papers: Array<{ code: string; count: number }>; etag: string } | null = null;

async function summary() {
  if (memo) return memo;
  const grouped = await db.question.groupBy({
    by: ["paperCode"],
    _count: { _all: true },
  });
  const counts = new Map(grouped.map((g) => [g.paperCode, g._count._all]));
  const registry = allPapers();
  const papers = Object.keys(registry)
    .filter((code) => counts.has(code))
    .map((code) => ({ code, count: counts.get(code) ?? 0 }));
  // papers seeded but missing from the registry must never be silently
  // dropped — the rail would lose a paper the bank actually contains
  for (const g of grouped) {
    if (!registry[g.paperCode]) {
      papers.push({ code: g.paperCode, count: g._count._all });
    }
  }
  const etag = `"papers-${papers.map((p) => `${p.code}:${p.count}`).join("|")}"`;
  memo = { papers, etag };
  return memo;
}

export async function GET(req: Request) {
  const { papers, etag } = await summary();
  if (req.headers.get("if-none-match") === etag) {
    return new NextResponse(null, { status: 304, headers: { ETag: etag } });
  }
  return NextResponse.json(
    { papers },
    {
      headers: {
        ETag: etag,
        // content is immutable per deployment; Vercel purges the CDN on
        // deploy, so this is safe to cache hard
        "Cache-Control": "public, max-age=60, s-maxage=86400",
      },
    },
  );
}
