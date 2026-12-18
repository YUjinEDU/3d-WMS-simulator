#!/usr/bin/env bash
# Recorded study-1 pipeline on one frozen commit (all steps sequential; at most 5 sim processes at a time).
set -euo pipefail
cd "$(dirname "$0")/.."
export NODE_OPTIONS=--openssl-legacy-provider
echo "commit $(git rev-parse --short HEAD) $(date -Is)"
step() { echo; echo "=== $1  $(date -Is)"; shift; "$@"; }
step "fit controls (static table, donor bank)" node scripts/research/fit_controls.js --jobs 5
step "M3 label store (fit role)" node scripts/research/m3_data.js --jobs 5
step "M1/M2 tuning (tune role)" node scripts/research/tune.js --jobs 5 --write-tracked
step "M3 tuning (tune role)" node scripts/research/tune_m3.js --jobs 5 --write-tracked
step "M3 checks with the selected model" node scripts/test_m3.js
step "constructed cases with the selected model" node scripts/test_study_cases.js
step "dev pilot (all arms incl. M3-L1)" node scripts/research/pilot.js --jobs 5 --skip-fork
echo "=== done $(date -Is)"
