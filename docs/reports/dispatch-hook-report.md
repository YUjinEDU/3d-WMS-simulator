# Step 7b: the dispatch policy hook

Branch `YUjinEDU/dispatch-hook`, based on `main` at `54c90d4`. Design: `docs/study1/experiment-design.md` sections 3, 4
and 8, and `docs/sim/decision-points.md` sections 1, 2 and 4.

**Gate 6 caveat first.** The hook alone (`2d5831b`) is byte-identical to `main` for seeds 9173 and 1. The
route deviation fix the task requires (`1aaab6b`) then changes `shipped` for seed 9173. From that commit
on, `shipped` means today's behaviour with the corrected deviation walk, and the test pins the new hashes.

The KPI table and the analyses below have had no independent (Codex) review.

## Commits

| Commit | What |
|---|---|
| `2d5831b` | Policy seam in `stepDispatch`, the `shipped` / `frozen-shortest` / `scored` policies, `freezePlan` and `fifoBatch` flags, the `IssuedPlan` registry, WMS confirmation times, the observation builders (`src/core/sim/planning/observe.js`, `dispatchPolicies.js`), and `sim_headless.js --policy / --freeze-plan / --fifo-batch`. Byte-identical for `shipped`. |
| `1aaab6b` | Route deviation fix: the walk follows the swapped stop order. Changes behaviour (below). |
| `e0c4015` | `scripts/test_dispatch_policy.js`, `scripts/test_observation_leak.js` (both in `verify.sh`) and three mutants. |
| `a54e9a2` | This report. |
| `2462438` | Fix: the scored policy now runs on the issued plans' clock (nominal setup), so the focal candidate and the peers share one timetable. Before, focal visits arrived 40 to 100 s early. A zero predictor cannot show the difference, so a recording predictor tests it. Also exact key-set checks on policy input, executed picks checked against the registry plan, and `privileged` refused for any policy but `shipped`. |

## The hook

In `stepDispatch`, after the batch is chosen and before the route is committed, the sim enumerates the
candidates (`enumerateRouteCandidates`; candidate 0 is `planWaveRoute`'s route) and calls
`policy.choose({ candidates, observation, picker, batch, now, planning })`. This returns the index of the
candidate to issue.

- What the policy receives:
  - `candidates` and `batch` are allow-listed copies. One `StopView` per stop is shared by the batch and
    every candidate, so `validateCandidate` works on the copies.
  - `picker` is `{ id, index }`.
  - `planning` is `{ speed, classify, handlingTime, setupSecFor }`: the nominal walk speed, static aisle
    geometry, the mean pick time at speed factor 1, and the mean setup at factor 1. Issued plans use the
    same helpers.
  - The policy never sees the real candidates, which hold live stop objects and stock cells.
- Policies:
  - `shipped`: candidate 0. Batch choice by `aisleContentionScore`, re-sequencing on. Its observation is
    `privileged`.
  - `frozen-shortest` (F0): candidate 0, FIFO batch, plan frozen. Observes L1.
  - `makeScoredPolicy({ level, waitAt(visit, observation) | predictor(observation) })`: FIFO batch, plan
    frozen, `scoreCandidates(...).bestIndex`. Candidates start at `now` plus the nominal setup, the same
    clock as the issued plans.
  - `resolvePolicy` refuses the `privileged` level for any policy except `shipped`.
- Flags (off in `shipped`):
  - `config.freezePlan` gates `resequenceNextAisle`.
  - `config.fifoBatch` bypasses `aisleContentionScore`.
  - `config.dispatchPolicy` takes a name. A policy object can be passed as the constructor's `dispatchPolicy`.
  - The effective flag is the config flag OR'ed with what the policy declares.
  - Batch cancel stays under `batchCancelProb`.
- Random draws: the policy draws nothing. The deviation, paper-fallback and setup draws are made after
  `choose` by the sim, in the same order and keyed by picker and trip as before.
- `IssuedPlan` (`sim.issuedPlans`: picker id to `[{ plan, taskIds }]`):
  - The plan is a deep-frozen copy of the chosen candidate, taken before the deviation swap. It holds the
    stops, waypoints, candidate id, rank and count, the dispatch time, and the planned visit timetable
    (`propagateCandidate`).
  - `plannedSetupSec`, `plannedDurationSec` and `plannedEndTime` are computed only from nominal values
    (config walk speed, mean pick time and mean setup at factor 1). The sampled setup, stagger and the
    walk and pick factors are hidden.
  - A test confirms this: two sims whose pickers have different factors issue identical plans.
  - `taskIds` maps each issued stop to its WMS task, matched by stop identity. This is needed because WMS
    tasks follow the executed order.
  - `p.idealDuration` and the KPIs are unchanged.
- Scan records for L2:
  - `InformationLayer._applyConfirmPick` records `confirmTimes: taskId -> simTime` the first time a
    confirmation is applied. Immediate RF confirmations get the time of the pick. Delayed and paper-list
    confirmations get their flush time. Unrecorded moves resolve as a short and never arrive.
  - `scanRecordsOf(entry, confirmTimes)` returns `[{ t, stopIndex }]` in issued-plan stop indices.
- Dispatch log (`sim.dispatchLog`, never observed): one entry per trip. It records the policy, choice,
  candidate count, issued order, executed order, the deviation pair, and each pick as walked (where the
  picker stood, which cell it picked, and when).

## Byte identity of `shipped` (gate 6)

`node scripts/sim_headless.js --json` (4 h, CLASS-BASED, 6 pickers), sha256 of the trimmed output:

| Seed | `main` 54c90d4 | after `2d5831b` (hook) | after `1aaab6b` (deviation fix) |
|---|---|---|---|
| 9173 | `b473925c…` | `cmp` identical to main | `2f173189…` (changed by the fix) |
| 1 | `70c35458…` | `cmp` identical to main | `70c35458…` (unchanged) |

- The hook alone is byte-identical. I compared the outputs with `cmp` before committing `2d5831b`.
- The deviation fix deliberately changes `shipped`, so `test_dispatch_policy.js` pins the post-fix hashes.
  It checks both seeds with the policy omitted and with `--policy shipped`. The pre-fix hash is recorded
  in the test header.
- An identity claim against the old behaviour now holds only at `2d5831b`.

## KPI: shipped, frozen-shipped, frozen-shortest

Setup: 6 pickers, RANDOM slotting, 4 h, realism on, all commits applied. `dev` counts route changes: it is
`routeDeviations`, which adds re-sequences and deviation swaps together.

| Arm | Seed | Lines / picker shift-hour | Wait % | Trips | dev |
|---|---|---|---|---|---|
| shipped | 9173 | 67.5 | 12.2 | 74 | 15 |
| shipped | 1 | 65.1 | 13.6 | 74 | 18 |
| shipped | 2 | 61.4 | 10.1 | 68 | 14 |
| frozen-shipped (shipped + `--freeze-plan`) | 9173 | 69.8 | 10.3 | 79 | 2 |
| frozen-shipped | 1 | 65.0 | 13.9 | 73 | 5 |
| frozen-shipped | 2 | 64.4 | 8.0 | 72 | 4 |
| frozen-shortest (F0) | 9173 | 69.0 | 11.1 | 76 | 4 |
| frozen-shortest | 1 | 70.1 | 10.4 | 76 | 7 |
| frozen-shortest | 2 | 61.9 | 11.3 | 71 | 6 |

Means over the three seeds:

| Arm | Lines / picker shift-hour | Wait % | Trips |
|---|---|---|---|
| shipped | 64.7 | 12.0 | 72.0 |
| frozen-shipped | 66.4 | 10.7 | 74.7 |
| frozen-shortest | 67.0 | 10.9 | 74.3 |

- **Freezing costs nothing measurable here.** Turning re-sequencing off raises the mean by 1.7 lines per
  picker-hour, but by seed it is +2.3, -0.1 and +3.0.
- **FIFO batch choice costs nothing measurable either.** Frozen-shortest against frozen-shipped differs by
  -0.8, +5.1 and -2.5.
- With three seeds both differences are within seed-to-seed noise. They do not show that live re-routing
  or the privileged batch choice help. This agrees with `docs/sim/decision-points.md` R1: batch choice rarely
  has more than one candidate.
- These are reference lines, not study arms. Study 1 also sets `batchCancelProb` to 0, which is not done
  here.

## Effect of the deviation fix

Before the fix, the swap changed `orderedStops` but not the waypoints. The picker stood at one stop's x and
picked the other stop's cell. Now the two stop waypoints exchange positions as well.

The swapped pair is now the first two consecutive stops of one aisle: same `aisleZ` and the same side of
CC. A pair that straddles the left and right sides cannot be swapped by walking. Measured over all trips
(4 h, 6 pickers, seeds 9173, 1 and 2, both slottings), the old and new pair differ in 2 to 3 trips per run,
about 3% of eligible trips. In every measured trip where the old rule found a pair, there was also a
same-aisle pair, so the swap was never lost.

Same draw, same count. Planned distance and `idealDuration` stay the issued plan's.

| Run (shipped) | Before | After |
|---|---|---|
| CLASS-BASED 6P seed 9173 | 60.1 lines/h, wait 21.6%, 57 trips, dev 11 | 60.1, 21.6%, 57, dev 10 (JSON differs) |
| CLASS-BASED 6P seed 1 | byte-identical | byte-identical |
| RANDOM 6P seed 9173 | 66.0, 12.4%, 74, dev 18 | 67.5, 12.2%, 74, dev 15 |
| RANDOM 6P seed 1 | 65.0, 13.7%, 74, dev 18 | 65.1, 13.6%, 74, dev 18 |
| RANDOM 6P seed 2 | 61.4, 10.1%, 68, dev 14 | 61.4, 10.1%, 68, dev 14 (JSON differs) |

The fix changes the KPIs only marginally, and the changes go both ways. A swapped walk adds a short
backtrack inside one aisle. After the fix:

- `test_movement`, `test_liveness` (61 runs live), `test_congestion` and
  `test_unit_conservation --strict --strict-movement` pass. The last reports 6 findings that it classifies
  itself as KNOWN OPEN, in its S3 scenario with picker count 6 to 2 to 6. Baseline on `main`: MAINBASELINE
- `test_dispatch_policy` checks every finished trip under frozen-shortest with `routeDeviationProb` 0.3:
  the picker stands at the cell it picks, and the picks follow the issued order with the logged pair
  swapped. In the run this covered 35 trips, 9 of them swapped.

## Leak test output

```
snapshot at 2400 s: 6 pickers with plans; focal P1 sees 5 peers, 43 scan records at L2
forbidden fields randomised jointly, 6 trials: 72 observations identical; candidates and M2 scores identical at L1 and L2  ok
positive control: a peer's issued dispatch time changes L1 and L2  ok
WMS confirmation: changes L2, leaves L1 unchanged  ok
observe is read-only: a clone observed 54 times runs identically to an untouched clone for 10 min  ok
observation leak test passed
```

The test randomises these fields jointly on each clone:

- Per picker: the live waypoints (moved, plus an extra point), step, stop cursor, phase, active, position
  and heading, setup duration and elapsed time, pick duration, pick components, retry and picked flags,
  walk and pick factors, live `orderedStops` (shuffled), `routeVersion`, `resequencedCount`,
  `firstAisleId`, blocked, stalled and reason fields, and the return path.
- Every aisle: pickers, entry queue, mode, direction, forklift, forklift waiters.
- Traffic wait state, agent aisle and cell owners.
- Each forklift: phase, position, path, path index, locked aisles, timers, battery.
- Every true stock quantity.
- The wave cursor, and the waves array, shuffled.
- Draws on the random streams.

As a sanity check, adding one forbidden field (a peer's `walkFactor`) to the L1 observation by hand makes
the test fail on the first trial.

## Allow-listed fields per level

- **StopView**: `locId`, `orderId`, `aisleZ`, `slot { x, y }`. Never the cell.
- **Waypoint**: `x`, `z`, `stopIndex`.
- **Visit** (planned, nominal): `index`, `aisleId`, `entryX`, `z`, `entryDir`, `entrySide`, `exitX`,
  `exitSide`, `mode`, `onUnloadLeg`, `arrivalTime`, `insideSec`, `plannedExitTime`,
  `stops [{ order, stopIndex, stop: StopView }]`.
- **L1**:
  - Top level: `level`, `now`, `walkSpeed` (config nominal), `self { id, index }`, `peers`.
  - One peer per other picker, from that picker's latest issued plan: `pickerId`, `tripSeq`,
    `dispatchTime`, `plannedSetupSec`, `plannedDurationSec`, `plannedEndTime`, `candidateId`,
    `totalDistance`, `unloadWaypointIndex`, `stops [StopView]`, `waypoints`, `visits`.
- **L2**: L1, and each peer gains `scans [{ t, stopIndex }]`. These are the WMS confirmations of that trip
  recorded by now, in issued-plan stop indices. Each peer also gains `ended: null | { t, cancelled }`, the WMS
  completion (`cmdCompleteBatch`) or cancellation (`cmdCancelBatch`) of that trip if it has happened by now
  (added on branch `YUjinEDU/study-harness`; recorded in `InformationLayer.batchEndTimes`, the registry entry
  carries the trip's `batchId`, which is not observed).
- **privileged** (`shipped` only, not a study level): L2, plus `privileged.aisles [{ id, forklift,
  forkliftWaiters, pickers, mode, dir }]` and `privileged.pickers [{ id, active, phase, firstAisleId,
  stopCursor }]`.

The observation shape is what `predictors.js` (M1, M2) already reads, so
`makeScoredPolicy({ predictor: makeProjectionPredictor(params) })` plugs in directly. The leak test scores
with M2 this way.

## Tests and mutants

| Suite | Result |
|---|---|
| `test_dispatch_policy.js` (new, about 20 s) | pass |
| `test_observation_leak.js` (new, about 22 s) | pass |
| `test_route_candidates`, `test_inventory`, `test_congestion`, `test_predictors` | pass |
| `test_unit_conservation --strict --strict-movement` | pass |
| `sim_headless`, `research/sim_clone`, `test_rng_isolation`, `test_rng_event_keys` | pass |
| `test_movement`, `test_liveness` (after the deviation fix) | pass |
| webpack build (the browser bundle now includes the planning modules) | compiles; only the existing bundle-size warnings |

Mutants, all killed:

| Suite | Mutant | Killed by |
|---|---|---|
| `test_dispatch_policy` | `freezePlan` ignored | "shipped + freezePlan: a route changed after dispatch" |
| `test_dispatch_policy` | policy handed the live waypoints | the exact key check on `picker` (before `2462438`: "a live simulator object is reachable at picker.waypoints") |
| `test_observation_leak` | L1 carries the scan records | "L1 carries scans" |

The two existing `test_inventory` mutants on `planWaveRoute`'s return still apply. The sim no longer calls
`planWaveRoute`, but `test_inventory` calls it directly and checks stop coverage and waypoint positions.

Not run (left for the coordinator at merge): the full mutation run and browser e2e.

## Notes and limits

- **L1 peer selection.** L1 shows each other picker's latest issued plan, whether or not that trip has
  finished. Completion is WMS information that L1 does not include, and old plans fall into the past in
  the planned timetable.
- **Resolved on `YUjinEDU/study-harness`:** L2 carries trip completion and cancellation (`peer.ended`), and
  both predictors drop a peer whose latest trip has ended. L1 has no trip ends, so the predictors drop an L1
  plan whose `plannedEndTime` is more than `staleSec` (600 s, a tuning parameter) before `now`. The leak test
  has a positive control: a completion or a cancellation changes L2 and leaves L1 unchanged.
- **Former open question (kept for the record).** At L2, M2's `floorAtNow` rolls a peer's
  plan forward from its last scan and floors it at `now`. For a peer whose latest trip has finished, or
  was cancelled, the stale plan is then placed at "now" and can predict phantom waits. Should L2 carry
  trip completion and cancellation (both WMS events, `cmdCompleteBatch` and `cmdCancelBatch`), or should
  the predictor drop plans whose planned end lies well in the past?
- **Shared functions in clones.** `planning.classify` and `planning.handlingTime` are closures over static
  geometry and the config. `sim_clone` lists them, with `dispatchPolicy.choose`, among the functions shared
  by reference. All of them are stateless.
- **Candidate 0 among ties.** With a zero predictor, candidate 0 wins every dispatch in the test (41 of 41
  at seed 1). This depends on `scoreCandidates`' rank tie-break and on candidate 0 being within 1e-6 m of
  the shortest.
