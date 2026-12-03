#!/bin/bash
# Targeted scroll into the VISIBLE preview paper + screenshot band & Q11 pages
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 60); do sleep 2; if curl -s -o /dev/null -w "%{http_code}" http://localhost:3000 2>/dev/null | rg -q "200|307"; then break; fi; done

agent-browser open http://localhost:3000
sleep 3
agent-browser set viewport 1440 900
agent-browser eval '(()=>{ const f=[...document.querySelectorAll("button")].find(b=>b.innerText.trim().startsWith("Jan 2020")); if(f)f.click(); return "sess"; })()'
sleep 2
agent-browser eval '(()=>{ const c=[...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(b=>b.innerText.includes("Q11") && b.innerText.includes("Jan 2020")); if(c)c.click(); return "Q11"; })()'
sleep 1.5
agent-browser eval '(()=>{ const c=[...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(b=>b.innerText.includes("Q16") && b.innerText.includes("Jan 2020")); if(c)c.click(); return "Q16"; })()'
sleep 1.5
agent-browser eval '(()=>{ const btn=[...document.querySelectorAll("button")].find(b=>b.innerText.trim().startsWith("Preview")); if(btn){btn.click(); return "preview";} return "NF"; })()'
sleep 6

# scroll the VISIBLE paper: images not inside .q-offscreen
agent-browser eval '(()=>{ const vis=[...document.querySelectorAll("img")].filter(i=>(i.getAttribute("src")||"").includes("/figures/wph11-2020-jan/") && !i.closest(".q-offscreen")); return "visible paper figs: "+vis.length; })()'
agent-browser eval '(()=>{ const vis=[...document.querySelectorAll("img")].filter(i=>(i.getAttribute("src")||"").includes("Q16_f19") && !i.closest(".q-offscreen")); if(vis[0]){vis[0].scrollIntoView({block:"center", inline:"center"}); return "scrolled visible band";} return "NF"; })()'
sleep 3
agent-browser screenshot tool-results/p4-13b-paper-band-visible.png

# wait + verify the visible band geometry precisely
agent-browser eval '(()=>{ return new Promise(res=>{ const vis=[...document.querySelectorAll("img")].filter(i=>(i.getAttribute("src")||"").includes("/figures/wph11-2020-jan/") && !i.closest(".q-offscreen") && i.offsetWidth>0); const band=vis.find(i=>i.getAttribute("src").includes("Q16_f19")); if(!band){res("band NF visible"); return;} if(band.complete){ const r=band.getBoundingClientRect(); res(JSON.stringify({w:r.width,h:r.height,ratio:(r.width/r.height).toFixed(3), natural:(band.naturalWidth/band.naturalHeight).toFixed(3)})); } else { band.addEventListener("load",()=>{ const r=band.getBoundingClientRect(); res(JSON.stringify({w:r.width,h:r.height,ratio:(r.width/r.height).toFixed(3), natural:(band.naturalWidth/band.naturalHeight).toFixed(3)})); }); setTimeout(()=>res("timeout"), 5000);} }); })()'

# Q11 apparatus page in the visible paper
agent-browser eval '(()=>{ const vis=[...document.querySelectorAll("img")].filter(i=>(i.getAttribute("src")||"").includes("Q11_f10") && !i.closest(".q-offscreen")); if(vis[0]){vis[0].scrollIntoView({block:"center", inline:"center"}); return "scrolled apparatus";} return "NF"; })()'
sleep 3
agent-browser screenshot tool-results/p4-12b-paper-q11-visible.png
kill %1 2>/dev/null
echo done
