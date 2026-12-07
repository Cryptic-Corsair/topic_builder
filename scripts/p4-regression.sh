#!/bin/bash
# Phase 4 full-site regression — live paper, dark mode, undo/redo, MS export
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 60); do sleep 2; if curl -s -o /dev/null -w "%{http_code}" http://localhost:3000 2>/dev/null | rg -q "200|307"; then break; fi; done
echo "server ready"

agent-browser open http://localhost:3000
sleep 3
agent-browser set viewport 1440 900

# add Q11 + Q16 to draft
agent-browser eval '(()=>{ const f=[...document.querySelectorAll("button")].find(b=>b.innerText.trim().startsWith("Jan 2020")); if(f)f.click(); return "sess"; })()'
sleep 2
agent-browser eval '(()=>{ const c=[...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(b=>b.innerText.includes("Q11") && b.innerText.includes("Jan 2020")); if(c){c.click(); return "Q11";} return "NF11"; })()'
sleep 1.5
agent-browser eval '(()=>{ const c=[...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(b=>b.innerText.includes("Q16") && b.innerText.includes("Jan 2020")); if(c){c.click(); return "Q16";} return "NF16"; })()'
sleep 1.5

# undo round-trip: remove via undo then redo
agent-browser press Control+z
sleep 1
agent-browser eval '(()=>{ const slots=[...document.querySelectorAll("span[aria-roledescription=\"sortable\"]")]; return "after undo: "+slots.length+" slots"; })()'
agent-browser press Control+Shift+z
sleep 1
agent-browser eval '(()=>{ const slots=[...document.querySelectorAll("span[aria-roledescription=\"sortable\"]")]; return "after redo: "+slots.length+" slots"; })()'

# switch to preview (live paper)
agent-browser eval '(()=>{ const btn=[...document.querySelectorAll("button")].find(b=>b.innerText.trim().startsWith("Preview")); if(btn){btn.click(); return "preview";} return "NFpreview"; })()'
sleep 5
# wait for paper images to decode
agent-browser eval '(()=>{ return new Promise(res=>{ const imgs=[...document.querySelectorAll("img")].filter(i=>(i.src||"").includes("/figures/wph11-2020-jan/")); let n=0; imgs.forEach(i=>{ if(i.complete) n++; else i.addEventListener("load",()=>{n++; if(n===imgs.length) res("all "+n+" loaded");}); }); if(n===imgs.length) res("all "+n+" loaded immediately"); setTimeout(()=>res("timeout: "+n+"/"+imgs.length), 8000); }); })()'
sleep 1

# scroll to Q11 block in the paper and screenshot
agent-browser eval '(()=>{ const el=[...document.querySelectorAll("img")].find(i=>(i.getAttribute("src")||"").includes("Q11_f10")); if(el){el.scrollIntoView({block:"center"}); return "q11"; } return "NF"; })()'
sleep 2.5
agent-browser screenshot tool-results/p4-12-paper-q11.png
# scroll to the band
agent-browser eval '(()=>{ const el=[...document.querySelectorAll("img")].find(i=>(i.getAttribute("src")||"").includes("Q16_f19")); if(el){el.scrollIntoView({block:"center"}); return "band";} return "NF"; })()'
sleep 2.5
agent-browser screenshot tool-results/p4-13-paper-band.png

# verify paper figure geometry (live paper uses pt units in a scaled page box)
agent-browser eval '(()=>{ const figs=[...document.querySelectorAll("img")].filter(i=>(i.getAttribute("src")||"").includes("/figures/wph11-2020-jan/")); return JSON.stringify(figs.map(i=>{const r=i.getBoundingClientRect(); const sc=(r.width/(i.closest("[style]")?.style?.width||"")).toString(); return {src:i.getAttribute("src").split("/").pop(), w:Math.round(r.width), h:Math.round(r.height), x:Math.round(r.left), ratio:(r.width/r.height).toFixed(3)};})); })()'

# dark mode toggle + screenshot
agent-browser eval '(()=>{ const btn=document.querySelector("button[title^=\"Switch to dark\"]"); if(btn){btn.click(); return "dark on";} return "already dark"; })()'
sleep 1.5
agent-browser eval '(()=>{ const el=[...document.querySelectorAll("img")].find(i=>(i.getAttribute("src")||"").includes("Q16_f19")); if(el)el.scrollIntoView({block:"center"}); return "ok"; })()'
sleep 1.5
agent-browser screenshot tool-results/p4-14-paper-dark.png
agent-browser eval '(()=>{ const btn=document.querySelector("button[title^=\"Switch to light\"]"); if(btn){btn.click(); return "light back";} return "NF"; })()'
sleep 1

# MS export check (mark scheme mode)
echo "=== MS export ==="
curl -s "http://localhost:3000/api/export?ids=wph11-2020-jan-Q11,wph11-2020-jan-Q16&mode=ms" -o /tmp/p4-ms.pdf -w "MS: HTTP %{http_code} %{size_download}B\n"
curl -s "http://localhost:3000/api/questions" -o /dev/null -w "questions API: %{http_code} %{time_total}s\n"
kill %1 2>/dev/null
echo done
