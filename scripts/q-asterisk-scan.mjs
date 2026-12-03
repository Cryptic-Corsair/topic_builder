// scan all questions for leading asterisk-number markers in first lines
import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const all = await p.question.findMany();
let count = 0;
for (const q of all) {
  const payload = typeof q.payload === 'string' ? JSON.parse(q.payload) : q.payload;
  const first = payload?.parts?.[0]?.lines?.[0] ?? payload?.stem?.lines?.[0] ?? '';
  const m = /^(\*)(\d+)\s+/.exec(first);
  if (m) {
    count++;
    console.log(q.id, '| number:', q.number, '| first line:', first.slice(0, 70));
  }
}
console.log('total with leading *N marker:', count, '/', all.length);
await p.$disconnect();
