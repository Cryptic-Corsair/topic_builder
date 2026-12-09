import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
async function main() {
  const r = await db.question.findUnique({ where: { id: "wph12-2025-jun-Q13" } });
  const p = JSON.parse(r!.payload);
  console.log("stem keys:", Object.keys(p.stem));
  console.log("stem keepLines:", p.stem.keepLines, "tables:", p.stem.tables ? "yes" : null);
  console.log("part a keys:", Object.keys(p.parts[0]));
  console.log("part a keepLines:", p.parts[0].keepLines);
  console.log("stem lines[0]:", p.stem.lines[0]?.slice(0, 50));
}
main();
