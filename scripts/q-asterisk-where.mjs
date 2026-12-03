// for the 8 asterisk questions: is the marker in stem.lines or parts[0].lines?
import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const all = await p.question.findMany();
const ids = ['wph11-2020-jan-Q14','wph11-2020-oct-Q14','wph11-2021-jan-Q15','wph11-2021-jun-Q15','wph11-2021-oct-Q15','wph11-2022-jan-Q14','wph11-2022-jun-Q15','wph11-2023-jun-Q18'];
for (const id of ids) {
  const q = all.find(x => x.id === id);
  const payload = typeof q.payload === 'string' ? JSON.parse(q.payload) : q.payload;
  const stemFirst = payload?.stem?.lines?.[0] ?? '(empty stem)';
  const part0 = payload?.parts?.[0] ?? {};
  console.log(id);
  console.log('  stem[0]:', String(stemFirst).slice(0, 60));
  console.log('  parts[0].label:', JSON.stringify(part0.label), '| parts[0].lines[0]:', String(part0.lines?.[0] ?? '').slice(0, 60));
  console.log('  parts[0].qwc:', part0.qwc, '| nParts:', payload.parts.length);
}
await p.$disconnect();
