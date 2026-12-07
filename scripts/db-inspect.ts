/** One-shot DB inspection: row count + column list for the Question table.
 *  Raw SQL on purpose — bypasses the generated client so it works both
 *  before and after a migration. */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const cols = (await prisma.$queryRawUnsafe(`PRAGMA table_info(Question)`)) as Array<{ name: string }>;
  console.log("cols:", cols.map((c) => c.name).join(", "));
  const n = (await prisma.$queryRawUnsafe(`SELECT COUNT(*) as c FROM Question`)) as Array<{ c: number }>;
  console.log("rows:", n[0].c);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
