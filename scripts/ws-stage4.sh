#!/bin/bash
# Stage 4: drag reorder, rail draft tools, shuffle build, dark mode, mobile drawer
cd /home/z/my-project

meta() {
  agent-browser eval '(()=>{const cards=[...document.querySelectorAll(".q-swap-in, div.q-panel.rounded-xl.bg-q-panel")].slice(0,10);const rows=[...document.querySelectorAll("span.q-tag.text-q-muted")].filter(e=>{const t=e.textContent?.trim()??"";/^Q\d+$/.test(t)});return ""})()' >/dev/null 2>&1
  agent-browser eval '(()=>{const out=[];document.querySelectorAll("button[title^=\"Move this question up\"]").forEach(b=>{const card=b.closest(".q-swap-in");if(!card)return;const s=card.querySelector("span.q-tag.text-q-muted");const q=card.querySelectorAll("span.q-tag.text-q-muted")[1];out.push((q??s)?.textContent?.trim())});return JSON.stringify(out)})()'
}

echo "=== rail: Shuffle & build (fills draft to target 12) ==="
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>x.textContent?.includes("Shuffle & build"));if(b){b.click();return "ok"}return "missing"})()'
sleep 2
echo "--- draft slot count:"
agent-browser eval '(()=>{const n=document.querySelectorAll("button[title^=\"Move this question up\"]").length;return "slots: "+n})()'

echo "=== rail draft tools: Order (shuffle order) ==="
before=$(agent-browser eval '(()=>{const out=[];document.querySelectorAll("button[title^=\"Move this question up\"]").forEach(b=>{const card=b.closest(".q-swap-in");const chips=card?[...card.querySelectorAll("span.q-tag.text-q-muted")]:[];out.push(chips.map(c=>c.textContent?.trim()).join(" "))});return JSON.stringify(out.slice(0,12))})()' 2>/dev/null)
echo "before: $before"
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title^=\"Shuffle the current order\"]")];if(b[0]){b[0].click();return "ok"}return "missing"})()'
sleep 1
after=$(agent-browser eval '(()=>{const out=[];document.querySelectorAll("button[title^=\"Move this question up\"]").forEach(b=>{const card=b.closest(".q-swap-in");const chips=card?[...card.querySelectorAll("span.q-tag.text-q-muted")]:[];out.push(chips.map(c=>c.textContent?.trim()).join(" "))});return JSON.stringify(out.slice(0,12))})()' 2>/dev/null)
echo "after:  $after"

echo "=== undo restores order ==="
agent-browser eval '(()=>{const u=[...document.querySelectorAll("button")].find(b=>b.title==="Undo (⌘Z)");if(u){u.click();return "ok"}return "missing"})()'
sleep 0.8
undone=$(agent-browser eval '(()=>{const out=[];document.querySelectorAll("button[title^=\"Move this question up\"]").forEach(b=>{const card=b.closest(".q-swap-in");const chips=card?[...card.querySelectorAll("span.q-tag.text-q-muted")]:[];out.push(chips.map(c=>c.textContent?.trim()).join(" "))});return JSON.stringify(out.slice(0,12))})()' 2>/dev/null)
echo "undone: $undone"

echo "=== rail: Pin all ==="
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title^=\"Pin every question\"]")];if(b[0]){b[0].click();return "ok"}return "missing"})()'
sleep 0.8
agent-browser eval '(()=>{const pins=[...document.querySelectorAll("span.q-tag")].filter(e=>e.textContent?.trim()==="locked").length;return "locked tags: "+pins})()'

echo "=== dark mode ==="
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title=\"Switch to dark theme\"]")];if(b[0]){b[0].click();return "ok"}return "missing"})()'
sleep 1
agent-browser screenshot tool-results/ws-7-dark.png
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title=\"Switch to light theme\"]")];if(b[0]){b[0].click();return "ok"}return "missing"})()'
sleep 0.6
echo "=== done ==="
