#!/usr/bin/env bash
# ============================================================================
# BENCHMARK GATE — the one command that must be green before ANY push.
#
#   npm run gate          (== bash scripts/gate_benchmark.sh)
#
# Policy: GUARDRAILS.md. Chain (per pipeline/ONBOARDING.md §4):
#   tsc -> doctor -> golden -> seed -> e2e -> pagebreak -> assemble
#
# The full `bank:build` is NOT part of the benchmark gate by design: a full
# rebuild needs every source PDF on disk and the two Oct-2019 QPs are
# UNOBTAINABLE (D17), so on any recycled workspace the corpus invariant is
# `bank:golden` (byte-identity with the accepted build). Scoped builds happen
# inside work sessions, after staging sources with fetch_sources_*.py.
#
# gate:assemble (D22) pins the exact-target selection engine: the pair lands
# exactly when achievable, snaps to the nearest achievable pair when not,
# locked slots count toward the pair, strategies keep their shape, and the
# estimates never lie.
#
# Documented RED is enforced as an EXACT set — see §documented-red in
# GUARDRAILS.md. Anything beyond it fails the gate.
# ============================================================================
set -u
cd "$(dirname "$0")/.." || exit 1
LOGD=$(mktemp -d /tmp/gate.XXXXXX)
trap 'rm -rf "$LOGD"' EXIT

fail() { echo; echo "GATE FAILED — $1"; if [ -n "${2:-}" ]; then echo "--- tail of $2 ---"; tail -40 "$2"; fi; exit 1; }

# 0. keep the pre-push guardrail armed on this clone
git config core.hooksPath scripts/githooks || fail "cannot arm core.hooksPath"

# 1. typecheck — app errors only (skills/, examples/ are sandbox noise, AGENTS §1)
echo "[1/7] tsc --noEmit (app errors only; skills/, examples/ excluded)"
npx tsc --noEmit >"$LOGD/tsc.log" 2>&1
APP_ERR=$(grep -Ev '^(skills|examples)/' "$LOGD/tsc.log" | grep -c 'error TS' || true)
[ "$APP_ERR" -eq 0 ] || fail "typecheck: ${APP_ERR} app error(s) (skills/, examples/ excluded)" "$LOGD/tsc.log"
echo "      ok   0 app type errors"

# 2. doctor — allowed RED is EXACTLY the two documented unobtainable QPs (D17)
echo "[2/7] doctor (registry / sources / taxonomy)"
python3 pipeline/engine/doctor.py >"$LOGD/doctor.log" 2>&1
grep -E '^[[:space:]]+(ERROR|WARN)[[:space:]]' "$LOGD/doctor.log" | awk '{$1=$1; print}' | sort >"$LOGD/doctor.red"
cat >"$LOGD/doctor.allowed" <<'ALLOWED'
ERROR session wph11-2019-oct: srcQp file missing: pipeline/sources/IAL/physics/U1/2019-oct/qp.pdf
ERROR session wph12-2019-oct: srcQp file missing: pipeline/sources/IAL/physics/U2/2019-oct/qp.pdf
ALLOWED
diff -u "$LOGD/doctor.allowed" "$LOGD/doctor.red" >"$LOGD/doctor.diff" \
  || fail "doctor: RED set differs from the documented exception (GUARDRAILS.md §documented-red)" "$LOGD/doctor.diff"
echo "      ok   RED = exactly the 2 documented unobtainable QPs (wph11/wph12-2019-oct, D17)"

# 3. golden — byte-identity with the accepted build
echo "[3/7] golden regression (full corpus)"
python3 -m pipeline.engine.test_golden >"$LOGD/golden.log" 2>&1 \
  || fail "golden: drift vs accepted build (never --update without human review of the diff)" "$LOGD/golden.log"
grep -E 'GOLDEN OK' "$LOGD/golden.log" | sed 's/^/      ok   /'

# 4. seed — DB integrity
echo "[4/7] DB seed integrity"
npm run --silent db:seed >"$LOGD/seed.log" 2>&1 || fail "seed: integrity failure" "$LOGD/seed.log"
grep -E '^Seeded' "$LOGD/seed.log" | sed 's/^/      ok   /'

# 5. e2e — renders, figure proof, negative controls
echo "[5/7] E2E gate (renders, figure proof, negative controls)"
npm run --silent gate:e2e >"$LOGD/e2e.log" 2>&1 || fail "e2e gate red" "$LOGD/e2e.log"
grep -E 'GATE PASSED' "$LOGD/e2e.log" | sed 's/^/      ok   /'

# 6. pagebreak — D9/D10 policies + negative controls
echo "[6/7] page-break gate (D9/D10 + negative controls)"
npm run --silent gate:pagebreak >"$LOGD/pb.log" 2>&1 || fail "page-break gate red" "$LOGD/pb.log"
grep -E 'PAGE-BREAK GATE PASSED' "$LOGD/pb.log" | sed 's/^/      ok   /'

# 7. assemble — the exact-target selection engine (D22)
echo "[7/7] assemble gate (exact paper targets: feasibility, snap, locked slots, strategy shape)"
npm run --silent gate:assemble >"$LOGD/asm.log" 2>&1 || fail "assemble gate red — the target engine broke an invariant" "$LOGD/asm.log"
grep -E '^probe: ' "$LOGD/asm.log" | sed 's/^/      ok   /'

echo
echo "BENCHMARK GATE PASSED — safe to commit/push (policy: GUARDRAILS.md)"
