// find the Galilean thermometer question and inspect its portion/label structure
import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();

const all = await p.question.findMany();
const q = all.find(x => JSON.stringify(x).includes('Galilean'));
if (!q) { console.log('not found'); process.exit(0); }
console.log('id:', q.id, '| session:', q.sessionId, '| qnum:', q.qnum ?? q.number ?? q.num);
console.log('--- scalar fields ---');
for (const [k, v] of Object.entries(q)) {
  if (v === null || typeof v !== 'object') console.log(k, '=', String(v).slice(0, 120));
}
console.log('--- json fields (searching for asterisk labels) ---');
for (const [k, v] of Object.entries(q)) {
  if (v && typeof v === 'object') {
    const s = JSON.stringify(v);
    const hasAst = s.includes('*');
    console.log(`[${k}] len=${s.length} hasAsterisk=${hasAst}`);
    if (hasAst) {
      // print any string containing '*'
      const strs = s.match(/"[^"]*\*[^"]*"/g) ?? [];
      for (const m of strs.slice(0, 12)) console.log('   ', m.slice(0, 100));
    }
  }
}
await p.$disconnect();
