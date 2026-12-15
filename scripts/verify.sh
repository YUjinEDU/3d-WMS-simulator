#!/usr/bin/env bash
# One-shot verification before merging a branch: build, unit tests, then optional browser e2e.
# Usage: [VERIFY_JOBS=N] scripts/verify.sh [--e2e] [--all]   (PORT defaults to 3041 so it never touches a running 3001)
set -u
cd "$(dirname "$0")/.."
PORT="${PORT:-3041}"
OUT="${OUT:-scripts/e2e/out/verify}"
E2E=0; ALL=""
for a in "$@"; do
  case "$a" in
    --e2e) E2E=1 ;;
    --all) ALL="--all" ;;
    *) echo "Unknown option $a" >&2; exit 2 ;;
  esac
done
mkdir -p "$OUT"
fail=0
step() {
  printf '\n== %s\n' "$1"
  shift
  if "$@"; then echo "PASS"; else echo "FAIL"; fail=1; fi
}

export NODE_OPTIONS=--openssl-legacy-provider
step "webpack build" sh -c "npx webpack > '$OUT/build.log' 2>&1 && grep -q 'compiled' '$OUT/build.log' && ! grep -q 'ERROR' '$OUT/build.log'"
# The headless checks are independent processes: they run VERIFY_JOBS at a time (default 5) and their output is
# printed in the order below once all have finished. The build above and the browser steps stay serial.
JOBS="${VERIFY_JOBS:-5}"
nsteps=0
declare -a stepname
pstep() {
  nsteps=$((nsteps+1)); stepname[$nsteps]="$1"; shift
  local i=$nsteps
  ( "$@" > "$OUT/step_$i.out" 2>&1; echo $? > "$OUT/step_$i.rc" ) &
  while [ "$(jobs -rp | wc -l)" -ge "$JOBS" ]; do wait -n; done
}
collect() {
  wait
  local i
  for i in $(seq 1 $nsteps); do
    printf '\n== %s\n' "${stepname[$i]}"
    cat "$OUT/step_$i.out"
    if [ "$(cat "$OUT/step_$i.rc" 2>/dev/null)" = 0 ]; then echo "PASS"; else echo "FAIL"; fail=1; fi
  done
}
pstep "docs: every relative link and docs/ path resolves" node scripts/check_doc_links.js
pstep "dataset invariants (findings in $OUT/dataset.log)" sh -c "node scripts/validate_dataset.js > '$OUT/dataset.log' 2>&1 || { tail -40 '$OUT/dataset.log'; exit 1; }"
pstep "rng streams unit test" node scripts/test_rng_streams.js
pstep "rng event-keyed draws (same picker and task, same draw)" node scripts/test_rng_event_keys.js
pstep "rng isolation: changing one factor leaves unrelated streams identical" node scripts/test_rng_isolation.js
pstep "sim clone: clone at 30 min leaves the original untouched; original and clone both reach a straight 60 min run (state digest)" node scripts/research/sim_clone.js
pstep "fork oracle (quick): state digest, shared inputs, function whitelist, label logger" node scripts/test_fork_oracle.js --quick
pstep "inventory tests" node scripts/test_inventory.js $ALL
pstep "route candidates and propagation" node scripts/test_route_candidates.js
pstep "waiting-time predictors M1 and M2" node scripts/test_predictors.js
pstep "dispatch policy hook: shipped identity, frozen plans, scored-zero equals F0, policy input" node scripts/test_dispatch_policy.js
pstep "observation leak test: L1 and L2 invariant to every forbidden field" node scripts/test_observation_leak.js
pstep "study-1 constructed cases: crossing and convoy ranked correctly by every predictor arm" node scripts/test_study_cases.js
pstep "movement test" node scripts/test_movement.js
pstep "audit selftest and passivity" sh -c "node scripts/audit_trolley_collisions.js --selftest > /dev/null && node scripts/audit_trolley_collisions.js --verify-passive"
pstep "collision gate: no trolley/body-rack overlap, sim pose and rendered frames (findings printed)" sh -c "node scripts/audit_trolley_collisions.js --gate > '$OUT/collision_gate.log' 2>&1; rc=\$?; cat '$OUT/collision_gate.log'; exit \$rc"
pstep "congestion test" node scripts/test_congestion.js
pstep "picking continues during inbound: no idle picker during inbound, idle < 2% (CLASS-BASED 4P, 8P)" node scripts/test_inbound_concurrent.js
# Reduced sweep: 61 runs (about 40 s on 16 cores): no gridlock, stall, silent stop, unlocked aisle,
# forklift overlap or overtake; long-occupancy waits listed. The full sweep (411 runs) is --full.
pstep "movement liveness sweep (findings in $OUT/liveness.log)" sh -c "node scripts/test_liveness.js --jobs=$JOBS > '$OUT/liveness.log' 2>&1; rc=\$?; head -8 '$OUT/liveness.log'; grep -A3 '^FAIL' '$OUT/liveness.log'; tail -1 '$OUT/liveness.log'; exit \$rc"
pstep "calibration wiring test" node scripts/test_calibration.js
pstep "unit conservation ledger (findings in $OUT/unit_conservation.log)" sh -c "node scripts/test_unit_conservation.js > '$OUT/unit_conservation.log' 2>&1 || { tail -40 '$OUT/unit_conservation.log'; exit 1; }"
[ -f scripts/test_wms_adapter.js ] && pstep "WMS adapter contract test" node scripts/test_wms_adapter.js
pstep "headless sim smoke" node scripts/sim_headless.js
collect

if [ "$E2E" = 1 ]; then
  PORT=$PORT node mock-server.js > "$OUT/server.log" 2>&1 &
  SERVER=$!
  trap 'kill $SERVER 2>/dev/null' EXIT
  sleep 2
  kill -0 "$SERVER" 2>/dev/null || { cat "$OUT/server.log" >&2; exit 1; }
  export BASE_URL="http://localhost:$PORT"
  step "movement screenshots and browser parity" node scripts/e2e/movement.js
  step "rendered trolley poses: browser vs emulation, no rack overlap" sh -c "node scripts/e2e/render_pose.js '$OUT' FOOTWEAR-RANDOM 1200 > '$OUT/render_pose.log' 2>&1; rc=\$?; cat '$OUT/render_pose.log'; exit \$rc"
  step "e2e fw2 (zero console errors)" sh -c "node scripts/e2e/fw2.js '$OUT' > '$OUT/fw2.log' 2>&1"
  step "e2e flow DEPO-1" sh -c "node scripts/e2e/flow.js '$OUT/depo1' > '$OUT/flow.log' 2>&1"
  [ -f scripts/e2e/assets.js ] && step "e2e asset gallery" sh -c "node scripts/e2e/assets.js '$OUT' > '$OUT/assets.log' 2>&1"
fi

printf '\n== RESULT: %s\n' "$([ $fail = 0 ] && echo ALL PASS || echo FAILURES)"
exit $fail
