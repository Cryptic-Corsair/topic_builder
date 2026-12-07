#!/bin/bash
# Visible paper band geometry + fresh screenshots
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

# force-load all visible paper images, then measure
agent-browser eval '(()=>{ return new Promise(res=>{ const vis=[...document.querySelectorAll("img")].filter(i=>(i.getAttribute("src")||"").includes("/figures/") && !i.closest(".q-offscreen")); let pending=vis.length; if(!pending){res("none"); return;} vis.forEach(i=>{ const done=()=>{ if(--pending===0) res("all "+vis.length+" loaded"); }; if(i.complete && i.naturalWidth>0) done(); else { i.addEventListener("load", done, {once:true}); i.addEventListener("error", done, {once:true}); } }); setTimeout(()=>res("timeout "+(vis.length-pending)+"/"+vis.length), 10000); }); })()'

# measure band + apparatus in the visible layer after load
agent-browser eval '(()=>{ const vis=[...document.querySelectorAll("img")].filter(i=>!i.closest(".q-offscreen")); const band=vis.find(i=>(i.getAttribute("src")||"").includes("Q16_f19")); const app=vis.find(i=>(i.getAttribute("src")||"").includes("Q11_f10")); const axes=vis.find(i=>(i.getAttribute("src")||"").includes("Q11_f11")); const m=(i)=>{ if(!i) return null; const r=i.getBoundingClientRect(); return {w:+r.width.toFixed(1), h:+r.height.toFixed(1), ratio:+(r.width/r.height).toFixed(3), natRatio:+(i.naturalWidth/i.naturalHeight).toFixed(3), complete:i.complete}; }; return JSON.stringify({band:m(band), apparatus:m(app), axes:m(axes)}); })()'

# scroll band into view + screenshot
agent-browser eval '(()=>{ const vis=[...document.querySelectorAll("img")].filter(i=>!i.closest(".q-offscreen")); const band=vis.find(i=>(i.getAttribute("src")||"").includes("Q16_f19")); if(band){band.scrollIntoView({block:"center"}); return "scrolled";} return "NF"; })()'
sleep 2
agent-browser screenshot tool-results/p4-15-band-visible.png
kill %1 2>/dev/null
echo done
