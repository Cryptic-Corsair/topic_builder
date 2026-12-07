#!/bin/bash
# Pass 2: Marks mode limits + light theme toolbar
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
nohup npx next dev -p 3000 > tool-results/dev-verify2.log 2>&1 &
for i in $(seq 1 60); do curl -sf -o /dev/null http://localhost:3000 && break; sleep 1; done
echo "server up"

ab() { npx --yes agent-browser "$@" 2>&1 | tail -5; }
ab set viewport 1440 900
ab open http://localhost:3000
sleep 8
ab eval '(()=>{localStorage.setItem("tb-theme","light");return "light set";})()'
ab reload
sleep 6

# expand workbench
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.title||"").startsWith("Expand the workbench"));if(!b)return "expand:NOT FOUND";b.click();return "expanded";})()'
sleep 1.5
# open compose
ab eval '(()=>{const s=[...document.querySelectorAll("summary")].find(x=>x.textContent.includes("Compose the paper"));if(s&&s.parentElement)s.parentElement.open=true;return "compose open";})()'
sleep 1
# switch to Marks mode
ab eval '(()=>{const btn=[...document.querySelectorAll("button")].find(x=>x.textContent.trim()==="Marks"&&x.getAttribute("aria-pressed")!==null);if(!btn)return "marks:NOT FOUND";btn.click();return "marks clicked";})()'
sleep 1.5
ab eval '(()=>{const lbl=[...document.querySelectorAll(".q-label")].find(x=>x.textContent.trim()==="Paper target");lbl.scrollIntoView({block:"center"});const inp=lbl.parentElement.querySelector("input");const spans=[...document.querySelectorAll(".q-tag")].map(s=>s.textContent.trim());const ends=spans.filter(t=>t==="10"||t==="120");return "marks input="+inp.value+" min/max labels:"+ends.join(",");})()'
sleep 0.5
ab screenshot tool-results/v6-marks-mode.png

# type 999 in marks -> clamps to 120
ab eval '(()=>{const lbl=[...document.querySelectorAll(".q-label")].find(x=>x.textContent.trim()==="Paper target");const inp=lbl.parentElement.querySelector("input");const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value").set;setter.call(inp,"999");inp.dispatchEvent(new Event("input",{bubbles:true}));return "typed999";})()'
sleep 1
ab eval '(()=>{const lbl=[...document.querySelectorAll(".q-label")].find(x=>x.textContent.trim()==="Paper target");const inp=lbl.parentElement.querySelector("input");inp.focus();inp.blur();return "typed "+inp.value;})()'
sleep 1.5
ab eval '(()=>{const lbl=[...document.querySelectorAll(".q-label")].find(x=>x.textContent.trim()==="Paper target");const inp=lbl.parentElement.querySelector("input");return "final marks value:"+inp.value;})()'
ab screenshot tool-results/v7-marks-clamped.png
ab close
echo "PASS2 DONE"
