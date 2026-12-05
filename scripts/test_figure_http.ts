/**
 * Scale-proof: the export engine's HTTP figure path.
 *
 * On Vercel, public/figures ships as static assets OUTSIDE the function
 * bundle (next.config.ts no longer traces it — the 250MB function ceiling
 * would otherwise cap the bank at ~15k figures). The engine therefore reads
 * figure bytes over HTTP from the deployment origin whenever the file is
 * not on disk.
 *
 * This test reproduces that exact filesystem shape:
 *   QUANTA_PROJECT_ROOT = a scratch root containing ONLY assets/fonts
 *   (like the traced bundle) and NO public/figures. Figure bytes must then
 * come from the running dev server (figureOrigin). Any failure — fs miss,
 * HTTP 404, guardrail trip — fails the test.
 *
 * Run: npx tsx scripts/test_figure_http.ts   (dev server must be up on :3000)
 */
import { mkdirSync, cpSync, rmSync } from "fs";
import { join } from "path";
import { PrismaClient } from "@prisma/client";

const DB = new PrismaClient();
const SCRATCH_ROOT = "/tmp/quanta-http-root";
const ORIGIN = process.env.QUANTA_FIGURE_ORIGIN ?? "http://localhost:3000";
const IDS = [
  "wph11-2024-oct-Q3", "wph11-2025-jun-Q2", "wph11-2024-jan-Q6",
  "wph11-2025-jan-Q5", "wph11-2024-jun-Q8", "wph11-2024-oct-Q14",
  "wph11-2025-jun-Q18", "wph11-2024-jan-Q18", "wph11-2024-oct-Q18",
  "wph11-2020-jan-Q16",
];

async function loadQuestions(ids: string[]) {
  const rows = await DB.question.findMany({ where: { id: { in: ids } } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)!).filter(Boolean).map((r) => JSON.parse((r as any).payload));
}

async function main() {
  // scratch root: bundle-shaped (fonts only, NO figures) — like the Vercel function
  rmSync(SCRATCH_ROOT, { recursive: true, force: true });
  mkdirSync(SCRATCH_ROOT, { recursive: true });
  cpSync(join(process.cwd(), "assets"), join(SCRATCH_ROOT, "assets"), { recursive: true });
  process.env.QUANTA_PROJECT_ROOT = SCRATCH_ROOT;
  // dynamic import AFTER the env is set (pdf.ts resolves PROJECT_ROOT at module load)
  const { buildPaperWithAudit: build } = await import("../src/lib/pdf");

  const qs = await loadQuestions(IDS);
  console.log(`1. scratch root prepared (fonts bundled, no public/) — ${qs.length} questions loaded`);
  console.log(`2. building with figureOrigin=${ORIGIN} — every figure byte must arrive over HTTP`);

  const { bytes, figures } = await build(qs, "qp", undefined, { figureOrigin: ORIGIN });
  const head = new TextDecoder().decode(bytes.subarray(0, 5));
  if (head !== "%PDF-") { throw new Error(`not a PDF (${bytes.length} bytes): ${head}`); }
  if (!figures.length) throw new Error("no figures drawn — HTTP path produced an empty audit");
  const httpPaths = figures.map((f) => f.path).filter((p) => p.startsWith("/figures/"));
  if (httpPaths.length !== figures.length) {
    throw new Error(`unexpected non-public figure paths: ${figures.filter((f) => !f.path.startsWith("/figures/")).map((f) => f.path).slice(0, 3)}`);
  }
  console.log(`3. PASS — ${figures.length} figures fetched over HTTP, embedded, drawn; PDF ${bytes.length.toLocaleString()} bytes`);
  console.log(`   sample: ${httpPaths.slice(0, 3).join(", ")}`);
}

main()
  .catch((e) => { console.error("FIGURE HTTP PATH FAILED:", e); process.exit(1); })
  .finally(() => DB.$disconnect());
