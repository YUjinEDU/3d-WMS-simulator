#!/usr/bin/env bash
# Verification: build, headless tests, then optional browser e2e. What each step catches: docs/testing.md.
# Usage: [VERIFY_JOBS=N] scripts/verify.sh [--full] [--e2e] [--all]   (PORT defaults to 3041 so it never touches a running 3001)
#   default  the fast gate (npm test): each costly test in its reduced form, the form the mutation runner kills
#            every mutant with
#   --full   the slow pre-merge gate: the full forms instead (unit conservation matrix and stress group, observation
#            leak, liveness sweep of 599 runs, collision gate 4 h, fork oracle) and the mutation runner
#   --e2e    browser checks after the headless ones
set -u
cd "$(dirname "$0")/.."
PORT="${PORT:-3041}"
OUT="${OUT:-scripts/e2e/out/verify}"
E2E=0; ALL=""; FULL=0
for a in "$@"; do
  case "$a" in
    --e2e) E2E=1 ;;
    --all) ALL="--all" ;;
    --full) FULL=1 ;;
    *) echo "Unknown option $a" >&2; exit 2 ;;
  esac
done
mkdir -p "$OUT"
fail=0
step() {
  printf '\n== %s\n' "$1"
  shift
  local t0=$SECONDS
  if "$@"; then echo "PASS ($((SECONDS - t0)) s)"; else echo "FAIL ($((SECONDS - t0)) s)"; fail=1; fi
}

step "webpack build" sh -c "npx webpack > '$OUT/build.log' 2>&1 && grep -q 'compiled' '$OUT/build.log' && ! grep -q 'ERROR' '$OUT/build.log'"
# The headless checks are independent processes: single-process checks run VERIFY_JOBS at a time (default: a process per
# physical core, at most 10; half the threads stand for the cores) and their
# output is printed in the order below once all have finished. Checks that fork their own workers (liveness sweep,
# collision gate, dispatch policy, mutation runner) run after them one at a time with VERIFY_JOBS workers, so no more
# than VERIFY_JOBS sim processes run at once. The build above and the browser steps stay serial.
CORES=$(( $(nproc 2>/dev/null || echo 10) / 2 ))
JOBS="${VERIFY_JOBS:-$(( CORES > 10 ? 10 : CORES < 2 ? 2 : CORES ))}"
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
  printf '\n(single-process checks: %s s wall, %s at a time)\n' "$((SECONDS - POOL_T0))" "$JOBS"
  local i
  for i in $(seq 1 $nsteps); do
    printf '
== %s
' "${stepname[$i]}"
    cat "$OUT/step_$i.out"
    if [ "$(cat "$OUT/step_$i.rc" 2>/dev/null)" = 0 ]; then echo "PASS"; else echo "FAIL"; fail=1; fi
  done
}
if [ "$FULL" = 1 ]; then Q=""; else Q="--quick"; fi
POOL_T0=$SECONDS
# Longest first, so the pool's tail is short.
if [ "$FULL" = 1 ]; then
  pstep "fork oracle (6): the order in which candidates are evaluated does not change their values" node scripts/test_fork_oracle.js --part=6
  pstep "fork oracle (5): a warmed process, a fresh one and one without the optimising tiers agree" node scripts/test_fork_oracle.js --part=5
fi
pstep "unit conservation ledger${Q:+ (quick: 3 runs)} (findings in $OUT/unit_conservation.log)" sh -c "node scripts/test_unit_conservation.js $Q > '$OUT/unit_conservation.log' 2>&1 || { tail -40 '$OUT/unit_conservation.log'; exit 1; }"
pstep "packing flow \"line\": take-away line, build area, dock workers, trucks over the yard" node scripts/test_packing_line.js
pstep "observation leak test${Q:+ (quick)}: L1 and L2 invariant to every forbidden field" node scripts/test_observation_leak.js $Q
pstep "congestion test" node scripts/test_congestion.js
pstep "rng isolation: changing one factor leaves unrelated streams identical" node scripts/test_rng_isolation.js
pstep "movement test" node scripts/test_movement.js
pstep "walking with a trolley: constructed situations, both move rules; the watch reports what it is there for" sh -c "node scripts/test_walking.js && node scripts/test_movement_watch.js"
pstep "pickers and a truck put down at random round aisle mouths: everybody gets there" node scripts/fuzz_movement.js --most 7 --n $([ "$FULL" = 1 ] && echo 400 || echo 50)
pstep "drawn frames: nobody hops and no trolley is away from its picker between two ticks" node scripts/test_drawn_frames.js
pstep "docs: every relative link and docs/ path resolves" node scripts/check_doc_links.js
pstep "words: both languages have the same keys and placeholders, no Korean text outside ko.js, every t() call fits its message" node scripts/test_words.js
pstep "footwear layout: the reshaping of the dataset into the layout equals what /api sent before, in all three ways it is built" node scripts/test_footwear_layout.js
pstep "static site: every file the page asks for is in dist/, at the root and under a sub-path, no request to an API" node scripts/test_static_site.js
pstep "dataset invariants (findings in $OUT/dataset.log)" sh -c "node scripts/validate_dataset.js > '$OUT/dataset.log' 2>&1 || { tail -40 '$OUT/dataset.log'; exit 1; }"
pstep "ways of trucks over the yard: every door, in and out, nothing touched" node scripts/test_yard.js
pstep "rng streams unit test" node scripts/test_rng_streams.js
pstep "rng event-keyed draws (same picker and task, same draw)" node scripts/test_rng_event_keys.js
pstep "sim clone: clone at 30 min leaves the original untouched; original and clone both reach a straight 60 min run (state digest)" node scripts/research/sim_clone.js
pstep "fork oracle (1-4): state digest, shared inputs, function whitelist, label logger" node scripts/test_fork_oracle.js --quick
pstep "inventory tests" node scripts/test_inventory.js $ALL
pstep "route candidates and propagation" node scripts/test_route_candidates.js
pstep "waiting-time predictors M1 and M2" node scripts/test_predictors.js
pstep "study-1 constructed cases: crossing and convoy ranked correctly by every predictor arm" node scripts/test_study_cases.js
pstep "M3 learned predictor: parity with the trainer, L1 only, determinism" node scripts/test_m3.js
pstep "audit selftest and passivity" sh -c "node scripts/audit_trolley_collisions.js --selftest > /dev/null && node scripts/audit_trolley_collisions.js --verify-passive"
pstep "picking continues during inbound: no idle picker during inbound, idle < 2% (CLASS-BASED 4P, 8P)" node scripts/test_inbound_concurrent.js
pstep "calibration wiring test" node scripts/test_calibration.js
if [ "$FULL" = 1 ]; then
  pstep "the flow \"line\": unit conservation, and streams that keep to themselves" sh -c "node scripts/test_unit_conservation.js --strict --quick --flow=line > '$OUT/unit_conservation_line.log' 2>&1 && node scripts/test_rng_isolation.js --flow line --minutes 120 > '$OUT/rng_isolation_line.log' 2>&1 || { tail -40 '$OUT/unit_conservation_line.log'; tail -20 '$OUT/rng_isolation_line.log'; exit 1; }"
fi
[ -f scripts/test_wms_adapter.js ] && pstep "WMS adapter contract test" node scripts/test_wms_adapter.js
pstep "headless sim smoke" node scripts/sim_headless.js
collect

# Forking checks, one at a time, each with JOBS workers.
step "dispatch policy hook: shipped identity, frozen plans, scored-zero equals F0, policy input" node scripts/test_dispatch_policy.js
if [ "$FULL" = 1 ]; then GATE_H=4; LIVE="--full"; else GATE_H=0.5; LIVE="--quick"; fi
step "collision gate ($GATE_H h): no trolley/body-rack overlap, sim pose and rendered frames (findings printed)" sh -c "node scripts/audit_trolley_collisions.js --gate --hours $GATE_H --jobs $((JOBS > 1 ? JOBS - 1 : 1)) > '$OUT/collision_gate.log' 2>&1; rc=\$?; cat '$OUT/collision_gate.log'; exit \$rc"
# Quick: seeds 1-4 of the four 4 h configurations and five runs of their own (21, the mutation runner's form). Full: 599 runs.
step "movement liveness sweep ($LIVE) (findings in $OUT/liveness.log)" sh -c "node scripts/test_liveness.js $LIVE --jobs=$JOBS > '$OUT/liveness.log' 2>&1; rc=\$?; head -8 '$OUT/liveness.log'; grep -A3 '^FAIL' '$OUT/liveness.log'; tail -1 '$OUT/liveness.log'; exit \$rc"
# The settings the browser offers (field mode, two-stop lift) under the same watch. Seeds 3 and 5 of 8 pickers stood still
# for good before 2026-12-25; the default sweep above never turns these settings on.
step "movement liveness, field mode (seeds 1-6) (findings in $OUT/liveness_field.log)" sh -c "node scripts/test_liveness.js --seeds=1-6 --jobs=$JOBS --rule=moveRule=autonomous-styles,packFlow=handled,scanRule=physical,liftRule=two-stop > '$OUT/liveness_field.log' 2>&1; rc=\$?; head -6 '$OUT/liveness_field.log'; grep -A3 '^FAIL' '$OUT/liveness_field.log'; tail -1 '$OUT/liveness_field.log'; exit \$rc"
# The same with the flow the browser starts with (take-away line).
step "movement liveness, field mode with the line flow (seeds 1-6) (findings in $OUT/liveness_line.log)" sh -c "node scripts/test_liveness.js --seeds=1-6 --jobs=$JOBS --rule=moveRule=autonomous,packFlow=line,scanRule=physical,liftRule=two-stop > '$OUT/liveness_line.log' 2>&1; rc=\$?; head -6 '$OUT/liveness_line.log'; grep -A3 '^FAIL' '$OUT/liveness_line.log'; tail -1 '$OUT/liveness_line.log'; exit \$rc"
[ "$FULL" = 1 ] && step "mutation runner: every mutant killed, no target error" node scripts/mutation/run_mutations.js --jobs=$JOBS

if [ "$E2E" = 1 ]; then
  PORT=$PORT node serve.js > "$OUT/server.log" 2>&1 &
  SERVER=$!
  trap 'kill $SERVER 2>/dev/null' EXIT
  sleep 2
  kill -0 "$SERVER" 2>/dev/null || { cat "$OUT/server.log" >&2; exit 1; }
  export BASE_URL="http://localhost:$PORT"
  step "movement screenshots and browser parity" node scripts/e2e/movement.js
  step "rendered trolley poses: browser vs emulation, no rack overlap" sh -c "node scripts/e2e/render_pose.js '$OUT' FOOTWEAR-RANDOM 1200 > '$OUT/render_pose.log' 2>&1; rc=\$?; cat '$OUT/render_pose.log'; exit \$rc"
  step "e2e fw2 (zero console errors)" sh -c "node scripts/e2e/fw2.js '$OUT' > '$OUT/fw2.log' 2>&1"
  step "e2e line flow: cages, pallets, trucks as the engine has them, no hops, reset" node scripts/e2e/line.js
  [ -f scripts/e2e/assets.js ] && step "e2e asset gallery" sh -c "node scripts/e2e/assets.js '$OUT' > '$OUT/assets.log' 2>&1"
fi

printf '\n== RESULT: %s (%s s)\n' "$([ $fail = 0 ] && echo ALL PASS || echo FAILURES)" "$SECONDS"
exit $fail
