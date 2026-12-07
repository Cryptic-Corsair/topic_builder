#!/bin/bash
# After reflow: same draft, screenshot live + pdf, check for ragged pairs
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
nohup npx next dev -p 3000 > tool-results/dev-reflow.log 2>&1 &
for i in $(seq 1 60); do curl -sf -o /dev/null http://localhost:3000 && break; sleep 1; done
ab() { npx --yes agent-browser "$@" 2>&1 | tail -4; }
ab set viewport 1440 900
ab open http://localhost:3000
sleep 7
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.title||"").startsWith("Expand the workbench"));b&&b.click();return "expanded";})()'
sleep 1
ab eval '(()=>{const i=document.querySelector("input[placeholder^=\"Search topic\"]");const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value").set;setter.call(i,"January 2020");i.dispatchEvent(new Event("input",{bubbles:true}));return "s";})()'
sleep 2
ab eval '(()=>{const cards=[...document.querySelectorAll("button[title^=\"Add to draft\"]")];cards.slice(0,8).forEach((b)=>b.click());return "added:"+Math.min(8,cards.length);})()'
sleep 2
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.title||"").startsWith("Minimize question bank"));b&&b.click();return "restored";})()'
sleep 2.5
ab eval '(()=>{const m=document.querySelector("main");m.scrollTop=m.scrollHeight*0.18;return "scrolled "+Math.round(m.scrollTop);})()'
sleep 2.5
ab screenshot tool-results/reflow-live-q.png
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>((x.textContent||"").includes("PDF")));if(b){b.click();return "pdf"}return "nf";})()'
sleep 6
ab eval '(()=>{const m=document.querySelector("main");m.scrollTop=m.scrollHeight*0.18;return "scrolled "+Math.round(m.scrollTop)+" of "+Math.round(m.scrollHeight);})()'
sleep 2
ab screenshot tool-results/reflow-pdf-q.png
# scroll a bit further for more questions in both views
ab eval '(()=>{const m=document.querySelector("main");m.scrollTop=m.scrollHeight*0.30;return "s2";})()'
sleep 2
ab screenshot tool-results/reflow-pdf-q2.png
# check for page errors (guardrails throwing on vanished figures etc.)
ab errors 2>&1 | tail -12
ab close
echo DONE
