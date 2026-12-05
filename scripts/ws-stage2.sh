#!/bin/bash
# Stage 2: reorder, replace picker, minimize, pdf, fullscreen
cd /home/z/my-project

echo "=== move slot 1 down ==="
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title=\"Move this question down\"]")];if(b[0]){b[0].click();return "clicked "+b.length}return "missing"})()'
sleep 1
agent-browser eval '(()=>{const chips=[...document.querySelectorAll("span.q-numchip.bg-q-accent")].map(e=>e.textContent);return JSON.stringify(chips)})()'
echo "=== undo (navbar) restores order ==="
agent-browser eval '(()=>{const u=[...document.querySelectorAll("button")].find(b=>b.title==="Undo (⌘Z)");if(u){u.click();return "ok"}return "missing"})()'
sleep 0.6
agent-browser eval '(()=>{const chips=[...document.querySelectorAll("span.q-numchip.bg-q-accent")].map(e=>e.textContent);return JSON.stringify(chips)})()'

echo "=== open replace picker on slot 2 ==="
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title^=\"Replace with a question you pick\"]")];if(b[1]){b[1].click();return "ok"}return "missing"})()'
sleep 1.2
agent-browser screenshot tool-results/ws-3-replace-picker.png
echo "---picker shot---"
# count topic chips + candidate cards
agent-browser eval '(()=>{const chips=[...document.querySelectorAll("[role=dialog] button")].filter(b=>b.getAttribute("aria-pressed")!==null).length;const cards=[...document.querySelectorAll("[role=dialog] button[title^=\"Place in slot\"]")].length;return JSON.stringify({chips,cards})})()'
echo "=== switch topic chip to All topics and count ==="
agent-browser eval '(()=>{const b=[...document.querySelectorAll("[role=dialog] button")].find(x=>x.textContent?.trim()==="All topics");if(b){b.click();return "ok"}return "missing"})()'
sleep 0.8
agent-browser eval '(()=>{const cards=[...document.querySelectorAll("[role=dialog] button[title^=\"Place in slot\"]")].length;return "candidates: "+cards})()'
