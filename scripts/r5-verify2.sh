#!/bin/bash
# Round 2: PDF view toolbar, midnight theme sanity, mobile paper section.
cd /home/z/my-project
agent-browser set viewport 1440 900

# back to light theme
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Theme\"]"); if (!b) return "no-theme"; b.click(); return "menu"; })()' >/dev/null
sleep 0.5
agent-browser eval '(() => { const b = [...document.querySelectorAll("[role=\"menuitemradio\"]")].find(x => x.textContent.includes("Daylight")); if (!b) return "no"; b.click(); return "light"; })()' >/dev/null
sleep 1

# 1. PDF view — tabs + pages pill + zoom must render
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("PDF")); if (!b) return "no-pdf"; b.click(); return "pdf"; })()'
sleep 3
agent-browser screenshot tool-results/r5-09-pdf-view.png

# 2. midnight theme sanity (tokens untouched but verify nothing broke)
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Theme\"]"); if (!b) return "no"; b.click(); return "menu"; })()' >/dev/null
sleep 0.5
agent-browser eval '(() => { const b = [...document.querySelectorAll("[role=\"menuitemradio\"]")].find(x => x.textContent.includes("Midnight")); if (!b) return "no"; b.click(); return "dark"; })()' >/dev/null
sleep 1.2
agent-browser screenshot tool-results/r5-10-midnight.png
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Theme\"]"); b.click(); return "menu"; })()' >/dev/null
sleep 0.5
agent-browser eval '(() => { const b = [...document.querySelectorAll("[role=\"menuitemradio\"]")].find(x => x.textContent.includes("Daylight")); if (!b) return "no"; b.click(); return "light"; })()' >/dev/null
sleep 1

# 3. mobile — paper header + wrapping toolbar rows (the user's reference screenshots were mobile)
agent-browser set viewport 390 844
sleep 1.2
agent-browser screenshot tool-results/r5-11-mobile-paper.png
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Question bank\"]"); if (!b) return "no-bank-btn"; b.click(); return "drawer"; })()'
sleep 1.2
agent-browser screenshot tool-results/r5-12-mobile-bank-drawer.png
