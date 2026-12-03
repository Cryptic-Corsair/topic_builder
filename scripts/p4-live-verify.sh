#!/bin/bash
# Phase 4 live verification — one Bash invocation (platform kills bg servers)
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 60); do sleep 2; if curl -s -o /dev/null -w "%{http_code}" http://localhost:3000 2>/dev/null | rg -q "200|307"; then break; fi; done
echo "server ready"

agent-browser open http://localhost:3000
sleep 3
agent-browser set viewport 1440 900

# 1. select January 2020 session
agent-browser eval '(()=>{ const f=[...document.querySelectorAll("button")].find(b=>b.innerText.trim().startsWith("Jan 2020")); if(f){f.click(); return "selected Jan 2020";} return "NF"; })()'
sleep 2

# 2. add Q11 to draft (re-query DOM fresh)
agent-browser eval '(()=>{ const c=[...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(b=>b.innerText.includes("Q11") && b.innerText.includes("Jan 2020")); if(c){c.click(); return "Q11 added";} return "Q11 NF"; })()'
sleep 1.5
# 3. add Q16 to draft (fresh query — titles may have flipped)
agent-browser eval '(()=>{ const c=[...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(b=>b.innerText.includes("Q16") && b.innerText.includes("Jan 2020")); if(c){c.click(); return "Q16 added";} return "Q16 NF"; })()'
sleep 1.5
agent-browser eval '(()=>{ return "draft stat: "+(document.body.innerText.match(/(\d+)\s*\/\s*(\d+)/)||["?"])[0]; })()'

# 4. switch to Preview
agent-browser eval '(()=>{ const btn=[...document.querySelectorAll("button")].find(b=>b.innerText.trim().startsWith("Preview")); if(btn){btn.click(); return "preview clicked";} return "no preview btn"; })()'
sleep 4
agent-browser screenshot tool-results/p4-07-preview-top.png

# 5. verify live paper content: figure placement + marks
agent-browser eval '(()=>{ const figs=[...document.querySelectorAll("img")].map(i=>({src:i.getAttribute("src"),w:i.style.width,ml:i.style.marginLeft})).filter(i=>i.src&&i.src.includes("/figures/")); const texts=[...document.querySelectorAll("p,div,span")].map(e=>e.textContent.trim()).filter(t=>t.includes("Popcorn kernels")||t.includes("acceleration of free-fall")||t.includes("Explain how the measurements")); const marks=[...document.querySelectorAll("*")].filter(e=>e.children.length===0&&/^\((\d+)\)$/.test(e.textContent.trim())).map(e=>e.textContent.trim()); return JSON.stringify({figs, marks, hasStemText: texts.length>0}); })()'

# 6. scroll to the Q16 band page and screenshot
agent-browser eval '(()=>{ const el=[...document.querySelectorAll("img")].find(i=>(i.getAttribute("src")||"").includes("Q16_f19")); if(el){el.scrollIntoView({block:"center"}); return "scrolled to band";} return "band NF"; })()'
sleep 1
agent-browser screenshot tool-results/p4-08-preview-band.png

# 7. scroll to Q11 apparatus
agent-browser eval '(()=>{ const el=[...document.querySelectorAll("img")].find(i=>(i.getAttribute("src")||"").includes("Q11_f10")); if(el){el.scrollIntoView({block:"center"}); return "scrolled to apparatus";} return "apparatus NF"; })()'
sleep 1
agent-browser screenshot tool-results/p4-09-preview-q11.png

# 8. check the order of Q11 blocks in the live paper (text -> fig -> text -> marks -> axes)
agent-browser eval '(()=>{ const root=document.querySelector("[class*=paper-canvas], [data-paper]")||document.body; const walk=[...document.querySelectorAll("img,p,span,div")]; const seq=[]; for(const e of walk){ if(e.tagName==="IMG"&&e.src&&e.src.includes("/figures/")){seq.push("FIG:"+(e.src.split("/").pop()||"")); } else if(e.children.length===0){ const t=e.textContent.trim(); if(t.startsWith("Explain how the measurements")) seq.push("TXT:Explain"); if(/^\((\d+)\)$/.test(t)) seq.push("MARKS:"+t); if(t.includes("A student carried out")) seq.push("TXT:student"); if(t.includes("A ball bearing was released")) seq.push("TXT:ball"); } } return seq.join(" > "); })()'

echo "=== export PDF (same engine as download) ==="
curl -s "http://localhost:3000/api/export?ids=wph11-2020-jan-Q11,wph11-2020-jan-Q16&mode=qp" -o /tmp/p4-export.pdf -w "EXPORT HTTP %{http_code} %{size_download}B\n"
kill %1 2>/dev/null
echo done
