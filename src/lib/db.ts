import { existsSync } from "fs";
import { isAbsolute, join } from "path";
import { PrismaClient } from '@prisma/client'

/**
 * SQLite is read-only at runtime (seeded at build time), so the client only
 * needs a path that EXISTS in the deployment. Resolution order:
 *   1. DATABASE_URL when it points at a file that actually exists
 *   2. <project root>/db/custom.db — traced into the Vercel bundle via
 *      outputFileTracingIncludes (db.ts + api routes)
 */
function resolveDatabaseUrl(): string {
  const env = process.env.DATABASE_URL;
  if (env?.startsWith("file:")) {
    const p = env.slice("file:".length);
    const abs = isAbsolute(p) ? p : join(process.cwd(), p);
    if (existsSync(abs)) return env;
  }
  return `file:${join(process.cwd(), "db", "custom.db")}`;
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: resolveDatabaseUrl(),
    log: process.env.NODE_ENV === 'production' ? [] : ['query'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
