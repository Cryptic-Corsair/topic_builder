#!/usr/bin/env node
/** Debug: plan 2024-oct Q11 through pdf.ts's planQuestion and trace the vecgrid. */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const row = await db.question.findUnique({ where: { id: "wph11-2024-oct-Q11" } });
const q = JSON.parse(row.payload);

// dynamic import of the TS engine via tsx
const { buildPaperWithAudit } = await import("../src/lib/pdf.ts");
try {
  const { bytes, figures } = await buildPaperWithAudit([q], "qp");
  console.log("OK bytes:", bytes.length, "figures:", figures.length);
} catch (e) {
  console.error("RENDER FAILED:", e.message);
}
await db.$disconnect();
