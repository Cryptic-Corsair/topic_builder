#!/bin/bash
# Stage 3: replacement pick, order verify, minimize/restore, pdf, fullscreen
cd /home/z/my-project

order() {
  agent-browser eval '(()=>{const els=[...document.querySelectorAll("span.q-tag.text-q-muted")].filter(e=>/Q\d+$/.test(e.textContent?.trim()??""));return JSON.stringify(els.map(e=>e.textContent?.trim()))})()'
}

echo "=== current draft order ==="
order

echo "=== pick first candidate in replace picker (Moments topic) ==="
agent-browser eval '(()=>{const c=[...document.querySelectorAll("[role=dialog] button[title^=\"Place in slot\"]")];if(c[0]){c[0].click();return c[0].querySelector("span")?.textContent}return "missing"})()'
sleep 1.2
order
echo "=== slot 2 header now ==="
agent-browser eval '(()=>{const d=[...document.querySelectorAll("span.q-tag")].map(e=>e.textContent).filter(t=>t&&/^\w+ \d{4}$/.test(t));return JSON.stringify(d.slice(0,6))})()'

echo "=== undo: replacement reverts ==="
agent-browser eval '(()=>{const u=[...document.querySelectorAll("button")].find(b=>b.title==="Undo (⌘Z)");if(u){u.click();return "ok"}return "missing"})()'
sleep 0.8
order

echo "=== minimize paper pane ==="
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title^=\"Minimize the paper\"]")];if(b[0]){b[0].click();return "ok"}return "missing"})()'
sleep 1
agent-browser screenshot tool-results/ws-4-paper-min.png
echo "---min shot---"
agent-browser eval '(()=>{const strip=[...document.querySelectorAll("button[title=\"Show the paper\"]")].length;const main=document.querySelector("main");return JSON.stringify({strip,mainGone:!main})})()'

echo "=== restore paper ==="
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title=\"Show the paper\"]")];if(b[0]){b[0].click();return "ok"}return "missing"})()'
sleep 1.5
agent-browser eval '(()=>{const main=!!document.querySelector("main");const live=[...document.querySelectorAll("button")].some(b=>b.textContent?.trim()==="Live");return JSON.stringify({main,liveBtn:live})})()'

echo "=== switch to PDF view ==="
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>x.textContent?.trim()==="PDF");if(b){b.click();return "ok"}return "missing"})()'
sleep 2.5
agent-browser screenshot tool-results/ws-5-pdf-view.png
echo "---pdf shot---"
echo "=== back to Live ==="
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>x.textContent?.trim()==="Live");if(b){b.click();return "ok"}return "missing"})()'
sleep 1

echo "=== fullscreen button (headless — must not crash) ==="
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title=\"Full screen\"]")];if(b[0]){b[0].click();return "clicked"}return "missing"})()'
sleep 1
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>x.title==="Exit full screen"||x.title==="Full screen");return JSON.stringify({fsElement:!!document.fullscreenElement,title:b?.title})})()'
agent-browser eval '(()=>{if(document.fullscreenElement){document.exitFullscreen().catch(()=>{})}return "reset"})()'
sleep 0.5
echo "=== bank minimize/restore strip ==="
agent-browser eval '(()=>{const x=[...document.querySelectorAll("button[title=\"Minimize question bank\"]")];if(x[0]){x[0].click();return "ok"}return "missing"})()'
sleep 1
agent-browser screenshot tool-results/ws-6-bank-min.png
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title=\"Open question bank\"]")];if(b[0]){b[0].click();return "ok"}return "missing"})()'
sleep 1
echo "=== done ==="
