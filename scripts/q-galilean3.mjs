// dump the stem and parts of the Galilean question to see portion structure
import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const all = await p.question.findMany();
const q = all.find(x => x.id === 'wph11-2022-jun-Q15');
const payload = typeof q.payload === 'string' ? JSON.parse(q.payload) : q.payload;
console.log('=== stem ===');
console.log(JSON.stringify(payload.stem, null, 1).slice(0, 1500));
console.log('=== parts ===');
console.log(JSON.stringify(payload.parts, null, 1).slice(0, 2000));
await p.$disconnect();
