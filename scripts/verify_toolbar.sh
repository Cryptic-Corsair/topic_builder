#!/bin/bash
# Visual verification: uniform expanded toolbar, no Customize button, rebuilt paper target
cd /home/z/my-project
mkdir -p tool-results

pkill -f "next dev" 2>/dev/null; sleep 1
nohup npx next dev -p 3000 > tool-results/dev-verify.log 2>&1 &
echo "dev starting..."

for i in $(seq 1 60); do
  if curl -sf -o /dev/null http://localhost:3000; then echo "UP after ${i}s"; break; fi
  sleep 1
done
curl -sf -o /dev/null http://localhost:3000 || { echo "SERVER FAILED"; tail -20 tool-results/dev-verify.log; exit 1; }

ab() { npx --yes agent-browser "$@" 2>&1 | tail -5; }

ab set viewport 1440 900
ab open http://localhost:3000
sleep 6
ab wait --load networkidle 2>/dev/null
sleep 4

# 1. compact view — verify Customize button is GONE from paper header
ab eval '(()=>{const b=[...document.querySelectorAll("button")];const c=b.filter(x=>(x.title||"").includes("Customize")||(x.getAttribute("aria-label")||"")==="Customize the paper");return "customize-buttons:"+c.length;})()'
ab screenshot tool-results/v1-compact.png

# 2. expand the workbench -> uniform toolbar
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.title||"").startsWith("Expand the workbench"));if(!b)return "expand-btn:NOT FOUND";b.click();return "expand-btn:clicked";})()'
sleep 2
ab eval '(()=>{const t=[...document.querySelectorAll("div")].find(d=>d.className&&String(d.className).includes("h-12")&&d.textContent.includes("Question bank")&&d.textContent.includes("Build"));if(!t)return "toolbar:NOT FOUND";const chips=[...t.querySelectorAll("span")].map(s=>s.textContent.trim()).filter(Boolean).slice(0,8);return "toolbar:FOUND | "+chips.join(" | ");})()'
ab screenshot tool-results/v2-expanded.png

# 3. add a couple of questions to see build stats
ab eval '(()=>{const add=[...document.querySelectorAll("button[title^=\"Add to draft\"]")].slice(0,3);add.forEach(b=>b.click());return "added:"+add.length;})()'
sleep 1.5
ab screenshot tool-results/v3-expanded-filled.png

# 4. open Compose in the sidebar -> Paper target block
ab eval '(()=>{const s=[...document.querySelectorAll("summary")].find(x=>x.textContent.includes("Compose the paper"));if(!s)return "compose:NOT FOUND";if(!s.parentElement.open)s.parentElement.open=true;return "compose:open";})()'
sleep 1
ab eval '(()=>{const el=document.getElementById("paper-studio")?.parentElement;if(!el)return "x";el.scrollIntoView();return "scrolled";})()' 2>/dev/null
ab eval '(()=>{const lbl=[...document.querySelectorAll(".q-label")].find(x=>x.textContent.trim()==="Paper target");if(!lbl)return "target:NOT FOUND";lbl.scrollIntoView({block:"center"});const inp=lbl.parentElement.querySelector("input");return "target:FOUND input="+(inp?inp.value:"none");})()'
sleep 1
ab screenshot tool-results/v4-paper-target.png

# 5. numeric field: type 150 (out of marks range) -> should clamp to 120 on blur
ab eval '(()=>{const lbl=[...document.querySelectorAll(".q-label")].find(x=>x.textContent.trim()==="Paper target");const inp=lbl.parentElement.querySelector("input");const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value").set;setter.call(inp,"150");inp.dispatchEvent(new Event("input",{bubbles:true}));inp.dispatchEvent(new Event("blur"));inp.dispatchEvent(new Event("change",{bubbles:true}));return "typed150";})()'
sleep 1
ab eval '(()=>{const lbl=[...document.querySelectorAll(".q-label")].find(x=>x.textContent.trim()==="Paper target");const inp=lbl.parentElement.querySelector("input");inp.focus();inp.blur();return "value-after-blur:"+inp.value;})()'
sleep 0.5
ab screenshot tool-results/v5-target-clamped.png

ab close
echo "VERIFICATION DONE"
