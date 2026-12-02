#!/bin/bash
# Behavior verification: preview lock, All/Both/AllTopics, year range, bank tree + flat list, build flow
set -u
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null || true
sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 90); do
  if curl -s --connect-timeout 2 --max-time 5 http://localhost:3000 >/dev/null 2>&1; then break; fi
  sleep 1
done
echo "server: $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000)"

S=/home/z/my-project/tool-results/shots-behav
mkdir -p "$S"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3

echo "=== 1. defaults: All / Both / All topics active; Sessions parent folder ==="
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const all=rail.querySelector('button[aria-pressed]'); const btns=[...rail.querySelectorAll('button[aria-pressed]')]; const allB=btns.find(b=>b.textContent.trim().startsWith('All')); const bothB=btns.find(b=>b.textContent.trim().startsWith('Both')); const allT=btns.find(b=>b.textContent.trim().startsWith('All topics')); return JSON.stringify({all:allB?.getAttribute('aria-pressed'), both:bothB?.getAttribute('aria-pressed'), allTopics:allT?.getAttribute('aria-pressed')});})()"
agent-browser eval "(()=>{const bank=[...document.querySelectorAll('aside')].find(a=>a.textContent.includes('QUESTION BANK')); const parent=[...bank.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith('Sessions')); return JSON.stringify({parentRow: parent?.textContent.trim().slice(0,40), folders: bank.querySelectorAll('section section').length});})()"
agent-browser screenshot "$S/b1-defaults.png"

echo "=== 2. click one session -> flat list appears, draft untouched (0 slots) ==="
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const cell=[...rail.querySelectorAll('button')].find(b=>b.textContent.includes('Jan 2020')); cell.click(); return 'clicked Jan 2020';})()"
sleep 1
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const allB=[...rail.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.trim().startsWith('All')); const header=document.querySelector('main .q-tag')?.textContent; const bank=[...document.querySelectorAll('aside')].find(a=>a.textContent.includes('QUESTION BANK')); const flat=[...bank.querySelectorAll('span')].find(s=>s.textContent.trim()==='Your selection'); const flatCount=flat?.parentElement?.querySelector('.q-tag:last-child')?.textContent; return JSON.stringify({allActive: allB?.getAttribute('aria-pressed'), canvasHeader: header, flatSection: !!flat, flatCount});})()"
agent-browser eval "(()=>{const bank=[...document.querySelectorAll('aside')].find(a=>a.textContent.includes('QUESTION BANK')); const flat=[...bank.querySelectorAll('span')].find(s=>s.textContent.trim()==='Your selection'); const sec=flat?.closest('section'); sec.scrollIntoView(); return 'scrolled';})()"
sleep 0.8
agent-browser screenshot "$S/b2-session-selected-flat.png"

echo "=== 3. click Build -> draft fills; then topic click does NOT rebuild ==="
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const b=[...rail.querySelectorAll('button')].find(x=>x.textContent.includes('Shuffle & build')); b.click(); return 'built';})()"
sleep 2
agent-browser eval "(()=>{const f=document.querySelector('footer'); return JSON.stringify({footer: f?.textContent.replace(/\s+/g,' ').slice(0,60)});})()"
agent-browser screenshot "$S/b3-built.png"

echo "=== 4. preview mode: everything locked ==="
agent-browser eval "(()=>{const btns=[...document.querySelectorAll('header ~ * button, main button')]; const prev=[...document.querySelectorAll('main button')].find(b=>b.textContent.trim()==='Preview'); prev.click(); return 'preview';})()"
sleep 1.5
agent-browser eval "(()=>{const tags=[...document.querySelectorAll('span')].filter(s=>s.textContent.trim()==='Read-only').length; const bank=[...document.querySelectorAll('aside')].find(a=>a.textContent.includes('QUESTION BANK')); return JSON.stringify({readOnlyTags: tags, bankVisibleInPreview: !!bank});})()"
agent-browser screenshot "$S/b4-preview-locked.png"
agent-browser eval "(()=>{const before=document.querySelector('main .q-tag')?.textContent; const rail=document.querySelectorAll('aside')[0]; const cell=[...rail.querySelectorAll('button')].find(b=>b.textContent.includes('Jun 2021')); cell.click(); return JSON.stringify({clicked:true, headerBefore:before});})()"
sleep 1
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const pressedCount=[...rail.querySelectorAll('button[aria-pressed=\"true\"]')].length; const bank=[...document.querySelectorAll('aside')].find(a=>a.textContent.includes('QUESTION BANK')); const usedCount=bank.querySelector('.q-tag')?.textContent; return JSON.stringify({railPressedTrue: pressedCount, bankUsedTag: usedCount});})()"
agent-browser eval "(()=>{const bank=[...document.querySelectorAll('aside')].find(a=>a.textContent.includes('QUESTION BANK')); const card=bank.querySelector('button[title=\"In draft — click to remove\"]'); card?.click(); return 'bank card clicked (should be inert)';})()"
sleep 0.8
agent-browser eval "(()=>{const f=document.querySelector('footer'); return JSON.stringify({footerAfterPreviewClicks: f?.textContent.replace(/\s+/g,' ').slice(0,40)});})()"

echo "=== 5. back to build: All topics + year range ==="
agent-browser eval "(()=>{const b=[...document.querySelectorAll('main button')].find(x=>x.textContent.trim()==='Build'); b.click(); return 'build mode';})()"
sleep 1
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const allT=[...rail.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.trim().startsWith('All topics')); allT.click(); return 'clicked All topics';})()"
sleep 0.8
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const allT=[...rail.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.trim().startsWith('All topics')); const bank=[...document.querySelectorAll('aside')].find(a=>a.textContent.includes('QUESTION BANK')); const flat=[...bank.querySelectorAll('span')].find(s=>s.textContent.trim()==='Your selection'); return JSON.stringify({allTopicsActive: allT?.getAttribute('aria-pressed'), flatGone: !flat});})()"
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const sel=rail.querySelector('select[aria-label=\"First exam year\"]'); sel.value='2024'; sel.dispatchEvent(new Event('change',{bubbles:true})); return 'year from=2024';})()"
sleep 1
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const cells=[...rail.querySelectorAll('button')].filter(b=>/^(Jan|Jun|Oct) 20/.test(b.textContent.trim())).length; const header=document.querySelector('main .q-tag')?.textContent; return JSON.stringify({sessionCells: cells, canvasHeader: header});})()"
agent-browser screenshot "$S/b5-yearrange.png"

echo "=== 6. Both toggle ==="
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const mcq=[...rail.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.trim().startsWith('MCQ')); mcq.click(); return 'mcq';})()"
sleep 0.8
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const both=[...rail.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.trim().startsWith('Both')); const r1=both?.getAttribute('aria-pressed'); both.click(); return JSON.stringify({bothAfterMcq: r1});})()"
sleep 0.8
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const both=[...rail.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.trim().startsWith('Both')); return JSON.stringify({bothAfterBothClick: both?.getAttribute('aria-pressed')});})()"

echo "=== 7. reset + bank parent collapse ==="
agent-browser eval "(()=>{const rail=document.querySelectorAll('aside')[0]; const sel=rail.querySelector('select[aria-label=\"First exam year\"]'); sel.value='2020'; sel.dispatchEvent(new Event('change',{bubbles:true})); const reset=[...rail.querySelectorAll('button')].find(b=>b.textContent.trim()==='Reset'); reset.click(); return 'reset';})()"
sleep 1
agent-browser eval "(()=>{const bank=[...document.querySelectorAll('aside')].find(a=>a.textContent.includes('QUESTION BANK')); const parent=[...bank.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith('Sessions')); parent.click(); return 'parent collapsed';})()"
sleep 1
agent-browser screenshot "$S/b6-parent-collapsed.png"
echo done
