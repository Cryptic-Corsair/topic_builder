#!/bin/bash
# Baseline: build a small draft of prose-heavy questions, screenshot live + pdf
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
nohup npx next dev -p 3000 > tool-results/dev-baseline.log 2>&1 &
for i in $(seq 1 60); do curl -sf -o /dev/null http://localhost:3000 && break; sleep 1; done
echo up
ab() { npx --yes agent-browser "$@" 2>&1 | tail -4; }
ab set viewport 1440 900
ab open http://localhost:3000
sleep 7

# expand workbench, open the Oct 2020 folder via search (search expands all groups)
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.title||"").startsWith("Expand the workbench"));b&&b.click();return "expanded";})()'
sleep 1
ab eval '(()=>{const i=document.querySelector("input[placeholder^=\"Search topic\"]");if(!i)return "no input";const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value").set;setter.call(i,"power lines");i.dispatchEvent(new Event("input",{bubbles:true}));return "searched";})()'
sleep 2
ab eval '(()=>{const add=[...document.querySelectorAll("button[title^=\"Add to draft\"]")];if(add[0])add[0].click();return "added1:"+add.length;})()'
sleep 1
# clear search, search Q17 Jan 2022 (components of velocity)
ab eval '(()=>{const i=document.querySelector("input[placeholder^=\"Search topic\"]");const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value").set;setter.call(i,"");i.dispatchEvent(new Event("input",{bubbles:true}));return "cleared";})()'
sleep 1
ab eval '(()=>{const i=document.querySelector("input[placeholder^=\"Search topic\"]");const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value").set;setter.call(i,"January 2020");i.dispatchEvent(new Event("input",{bubbles:true}));return "search2";})()'
sleep 2
ab eval '(()=>{const cards=[...document.querySelectorAll("button[title^=\"Add to draft\"]")];cards.slice(0,6).forEach((b,i)=>b.click());return "added:"+Math.min(6,cards.length);})()'
sleep 2

# now show the paper: restore paper pane
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.title||"").startsWith("Minimize question bank"));b&&b.click();return "paper restored";})()'
sleep 2
ab screenshot tool-results/baseline-live.png

# switch to true PDF
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.title||"").includes("true PDF")||((x.textContent||"").includes("PDF")));if(b){b.click();return "pdf clicked"}return "pdf btn not found";})()'
sleep 4
ab screenshot tool-results/baseline-pdf.png
ab close
echo BASELINE DONE
