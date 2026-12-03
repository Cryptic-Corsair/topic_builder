// dump the Galilean question payload: portions, labels, asterisk markers
import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const all = await p.question.findMany();
const q = all.find(x => x.id === 'wph11-2022-jun-Q15');
const payload = typeof q.payload === 'string' ? JSON.parse(q.payload) : q.payload;
console.log('payload top-level keys:', Object.keys(payload).join(', '));
const s = JSON.stringify(payload, null, 1);
// find lines containing '*'
const lines = s.split('\n');
lines.forEach((l, i) => { if (l.includes('*') && !l.includes('**')) console.log(i, l.trim().slice(0, 140)); });
await p.$disconnect();
