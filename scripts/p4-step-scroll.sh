#!/bin/bash
# Step-scroll the paper column to the band page, then verify + screenshot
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

# step-scroll the preview column and probe for the band each step
for frac in 0.20 0.32 0.45 0.58 0.72; do
  agent-browser eval "(()=>{ const col=[...document.querySelectorAll('div')].filter(d=>d.scrollHeight>d.clientHeight+400).sort((a,b)=>b.scrollHeight-a.scrollHeight)[0]; if(col){col.scrollTop=col.scrollHeight*$frac; return 'scrolled '+$frac;} return 'no col'; })()"
  sleep 2.5
  R=$(agent-browser eval '(()=>{ const vis=[...document.querySelectorAll("img")].filter(i=>!i.closest(".q-offscreen")); const band=vis.find(i=>(i.getAttribute("src")||"").includes("Q16_f19")); if(band && band.complete && band.naturalWidth>0){ const r=band.getBoundingClientRect(); return "FOUND w="+r.width.toFixed(1)+" h="+r.height.toFixed(1)+" ratio="+(r.width/r.height).toFixed(3)+" nat="+(band.naturalWidth/band.naturalHeight).toFixed(3);} return "pending"; })()')
  echo "frac=$frac -> $R"
done

# scroll to Q11 apparatus too
agent-browser eval '(()=>{ const vis=[...document.querySelectorAll("img")].filter(i=>!i.closest(".q-offscreen")); const band=vis.find(i=>(i.getAttribute("src")||"").includes("Q16_f19")); if(band && band.complete){ band.scrollIntoView({block:"center"}); return "centered band"; } return "band not loaded"; })()'
sleep 2.5
agent-browser screenshot tool-results/p4-16-band-page.png
kill %1 2>/dev/null
echo done
