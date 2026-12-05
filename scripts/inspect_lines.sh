#!/bin/bash
# Inspect live-preview line data + screenshot current paper state
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
nohup npx next dev -p 3000 > tool-results/dev-lines.log 2>&1 &
for i in $(seq 1 60); do curl -sf -o /dev/null http://localhost:3000 && break; sleep 1; done
echo "server up"

# 1. question data: lines + paraBreaks stats
curl -s "http://localhost:3000/api/questions" -o tool-results/questions.json
node -e '
const qs = JSON.parse(require("fs").readFileSync("tool-results/questions.json","utf8"));
const arr = Array.isArray(qs) ? qs : qs.questions ?? qs.data;
console.log("total:", arr.length);
let withPara=0, withoutPara=0, stems=0, parts=0, subparts=0, lines=0;
const multiNoPara=[];
for (const q of arr) {
  const collect=(o,kind)=>{ const L=o.lines??[]; lines+=L.length; if (L.length>1) { if ((o.paraBreaks??[]).length>0) withPara++; else { withoutPara++; multiNoPara.push([q.session,q.number,kind,L.length]); } } };
  if (q.stem) { stems++; collect(q.stem,"stem"); }
  for (const p of q.parts??[]) { parts++; collect(p,"part"); for (const sp of p.subparts??[]) { subparts++; collect(sp,"subpart"); } }
}
console.log("stems:",stems,"parts:",parts,"subparts:",subparts,"total line-arrays counted:",lines);
console.log("multi-line WITH paraBreaks:",withPara," multi-line WITHOUT:",withoutPara);
// sample: 3 multi-line parts without paraBreaks
let shown=0;
for (const q of arr) { if (shown>=3) break;
  for (const p of q.parts??[]) { if ((p.lines??[]).length>3 && !(p.paraBreaks??[]).length && shown<3) {
    console.log("\n=== "+q.session+" Q"+q.number+" part ("+(p.label??"—")+") marks="+p.marks);
    (p.lines??[]).forEach((l,i)=>console.log("  ["+i+"] "+JSON.stringify(l.slice(0,90))));
    shown++;
  } } }
// sample with paraBreaks
let s2=0;
for (const q of arr) { if (s2>=2) break;
  if ((q.stem?.lines??[]).length>3 && (q.stem?.paraBreaks??[]).length>0 && s2<2) {
    console.log("\n=== STEM "+q.session+" Q"+q.number+" paraBreaks="+JSON.stringify(q.stem.paraBreaks));
    q.stem.lines.forEach((l,i)=>console.log("  ["+i+"] "+JSON.stringify(l.slice(0,90))));
    s2++;
  } }
'
