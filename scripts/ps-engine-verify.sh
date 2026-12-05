#!/bin/bash
# Paper-studio engine verification: build PDFs with each setting exercised
# through the real /api/export route, check page counts, rasterize key ones.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then echo "up after ${i}s"; break; fi
  sleep 1
done

IDS="wph11-2025-jun-Q1,wph11-2025-jun-Q2,wph11-2025-jun-Q6,wph11-2025-jun-Q10"
mkdir -p tool-results/ps

build () { # name mode ids org wm settings-json
  local name="$1" mode="$2" org="$3" wm="$4" settings="$5"
  local body="{\"ids\":$(echo "$IDS" | awk '{split($0,a,","); printf "["; for(i=1;i<=4;i++){printf "\"%s\"", a[i]; if(i<4) printf ","} printf "]"}'),\"mode\":\"$mode\",\"org\":\"$org\",\"wm\":\"$wm\""
  if [ -n "$settings" ]; then body="$body,\"settings\":$settings"; fi
  body="$body}"
  local code=$(curl -s -o "tool-results/ps/$name.pdf" -w "%{http_code}" -X POST http://localhost:3000/api/export \
    -H "Content-Type: application/json" -d "$body")
  local pages=""
  if [ "$code" = "200" ]; then
    pages=$(python3 -c "
import re
data = open('tool-results/ps/$name.pdf','rb').read()
print(len(re.findall(rb'/Type\s*/Page[^s]', data)))")
  fi
  echo "$name: http=$code pages=$pages size=$(stat -c%s tool-results/ps/$name.pdf 2>/dev/null)"
}

echo "--- engine matrix ---"
build default-qp qp "Grammar School" "" ""
build nochrome-qp qp "" "" '{"examChrome":false}'
build clean-qp    qp "Grammar School" "" '{"coverStyle":"clean","coverTitle":"Physics Mock Examination","coverDate":"Mock · March 2026","orgSub":"Department of Physics"}'
build nocover-qp  qp "" "" '{"coverStyle":"none"}'
build noformula-qp qp "" "" '{"formulaSheet":false}'
build nototals-qp qp "" "" '{"sectionTotals":false}'
build extra2-qp   qp "" "" '{"extraPages":2}'
build accent-qp   qp "Grammar School" "MOCK" '{"accent":"burgundy","orgSub":"Department of Physics","coverDate":"Mock · March 2026"}'
build sans-qp     qp "" "" '{"fontFace":"sans"}'
build carlito-qp  qp "" "" '{"fontFace":"carlito"}'
build default-ms  ms "Grammar School" "" ""
build accent-ms   ms "Grammar School" "" '{"accent":"forest","orgSub":"Department of Physics"}'

echo "--- rasterize key covers/pages ---"
rm -rf /tmp/psr && mkdir -p /tmp/psr
pdftoppm -r 55 -png -f 1 -l 1 tool-results/ps/default-qp.pdf /tmp/psr/default
pdftoppm -r 55 -png -f 1 -l 1 tool-results/ps/nochrome-qp.pdf /tmp/psr/nochrome
pdftoppm -r 55 -png -f 1 -l 1 tool-results/ps/clean-qp.pdf /tmp/psr/clean
pdftoppm -r 55 -png -f 1 -l 2 tool-results/ps/nocover-qp.pdf /tmp/psr/nocover
pdftoppm -r 55 -png -f 1 -l 1 tool-results/ps/accent-qp.pdf /tmp/psr/accent
pdftoppm -r 55 -png -f 2 -l 2 tool-results/ps/nochrome-qp.pdf /tmp/psr/nochrome-p2
ls tool-results/ps/ | head -20
echo "--- dev.log errors ---"
rg -i "error" dev.log | rg -v "Warning|warn" | head -5
echo DONE
