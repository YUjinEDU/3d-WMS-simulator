# RNG streams stage 2: report (2026-12-15)

> Status (2026-12-15): merged into main; "not pushed or merged" below describes the branch when this report was written.

Branch `YUjinEDU/rng-stage2`, based on main `0213573`. Not pushed or merged. The design record is `docs/sim/rng-streams-plan.md`, section "Stage 2 result".

## Read first

1. **The liveness sweep is not clean on main.** The task assumed it was. On main `0213573`, `node scripts/test_liveness.js` (reduced sweep) fails **26 of 61** runs, and `test_unit_conservation.js --strict --strict-movement` reports **27** fatal findings. All are single-picker G1b stalls of 600 s or more (strict ledger: 1 G1 in the S3 scenario). Legacy mode on this branch reproduces both exactly. On the isolated default the counts are 35 of 61 and 28. G1, W, L and V are 0 in the sweep in every mode, and main's rule-D commit records its result as "G1 0". The rise is within seed noise (paired sign test p = 0.36, details below).
2. **`verify.sh` is red on this branch**, at one step: `test_congestion.js`, 8P `linesPerHourPerPicker` in [60, 120]. It gets 59.1 at seed 9173 (legacy 67.4). The bound was not loosened. Over 10 seeds the 8P mean sits at the bound under both streams, so the single-seed check passed on main by seed choice. Consequence: `scripts/mutation/run_mutations.js` throws when a control run fails, so a full mutation run will stop at `test_congestion` until someone decides on this bound. Every other assertion in `test_congestion.js` passes; I checked with a scratch copy that only logs this one bound.

## Commits (main..HEAD, oldest first)

| commit | what |
|---|---|
| 0d850e1 | step 1: `reset()` builds `this.streams` (legacy default); rngStreams is a class with plain-data state; `event()`/`stockEvent()`; `sim_headless --rng` |
| 98d7c9a | step 2: picker.speed#Pn |
| ac544ff | step 2: wave.verbalShort |
| 0c04bb2 | step 2: inbound.truckLate, inbound.asnMismatch, inbound.qc |
| 83a7038 | step 2: dispatch.{routeDeviation,paperFallback,waveSetup}#Pn |
| 1f76b6d | step 2: pick.*#Pn exceptions, pick.time#Pn, pick.interruption#Pn (D1, isolated only) |
| 210ecbd | step 2: pack.time#PKn (station passed into `pullNextPackingJob`, D7) |
| d31a055 | step 2: outbound.wrap#B (D2), outbound.truckLate#OUT-x; test_calibration stub re-pointed |
| 2c9e4a9 | step 2: wms.phantomInitial; no stored rng closures (`sim.rng` is a prototype getter) |
| 0badd4d | step 3: event-keyed draws (task and trip keys), `scripts/test_rng_event_keys.js` |
| 1174c1e | step 4: `stockSeed`, phantom stock per cell under it, `mapping.buildSeed` follows it |
| d815b93 | step 5: default `isolated`, D5 gait seed, isolation test in verify.sh |
| e64f67b | clone self-check: both copies advanced, in verify.sh |
| deb4d77 | isolation test wiring check; two mutants |
| 76666f7 | step 6: re-baseline record in the plan |
| (this commit) | this report; event-key collision assertions |

## Legacy byte-identity, per subsystem

The check ran after every step-2 commit, plus steps 1, 3 and 4, and again after the flip with `--rng legacy`. `node scripts/sim_headless.js --json` was run for seed 9173, seed 1, seed 9173 with realism off, and seed 1 with 8P/3PK/1FL. Each output was compared with `cmp` against the outputs captured on `0213573` before any change. All four were identical every time. md5 prefixes: 9173 `2826aa2e1fcb`, 1 `7b29603f8126`, 9173 realism off `300507156c95`, 1 8P/3PK/1FL `46651e4bb6de`.

Draw audit in legacy mode (`counts()`, 4 h, seed 9173, 6P/4PK/2FL, CLASS-BASED). Every draw is attributed to a named stream and none to `legacy`:

| stream | draws |
|---|---|
| wms.phantomInitial | 22841 |
| picker.speed | 12 |
| dispatch.routeDeviation / paperFallback / waveSetup | 67 / 70 / 70 |
| pick.time | 4812 (includes interruptions in legacy) |
| pick.wrongScan / unrecordedMove / batchConfirm / damage / misPick / batchCancel | 1118 / 1148 / 1105 / 1148 / 1148 / 66 |
| pack.time | 286 |
| outbound.truckLate / outbound.wrap | 25 / 24 |
| wave.verbalShort | 6 |
| inbound.truckLate / asnMismatch / qc | 3 / 3 / 1 |

wms.phantomInitial and picker.speed match the plan's numbers exactly. The other streams differ slightly because the plan was pinned at an older commit.

## Isolation test (`node scripts/test_rng_isolation.js`, isolated default)

```
RNG isolation test: seed 9173, 240 min, CLASS-BASED, 6P/4PK/2FL, realism on
draw source: rngStreams draw tap
factor: pack station count 4 -> 3                                   0 moved, 97 same, 1 unexercised
factor: forklift count 2 -> 1                                       0 moved, 98 same, 0 unexercised
factor: carrier pickup intervals A 2400->1800, B 2700->2000, C 3000->2400 s
                                                                    0 moved, 98 same, 0 unexercised
factor: realism exception probabilities x2 (13 keys)                0 moved, 98 same, 0 unexercised
factor: picker count 6 -> 5 (pickers P1-P5 must keep their sequences)
                                                                    0 moved, 86 same, 12 unexercised
RESULT: PASS, no unrelated consumer moved
```

Thin comparisons (fewer than 5 common draws): inbound.qc (1), inbound.truckLate and inbound.asnMismatch (3 each), picker.speed (2 per picker), and some per-picker dispatch events. With `--rng legacy` the same test fails: 402 consumer sequences moved.

What changed in the test:
- Event-keyed consumers and the per-pick fingerprint are compared by matching event key. A keyed consumer drawn in both runs with no event in common fails (NO-COMMON).
- New wiring check: every draw must come from the stream named after its consumer, with a picker entity where one is required.
- `interruptionProb` joins the doubled probabilities (D1 fixes its draw count).

## Event-keyed draws (`node scripts/test_rng_event_keys.js`, in verify.sh)

```
pick.time                events   547, common (same picker and key)   157, issued at a different moment   157, values differ 0
pick.interruption        events   547, common (same picker and key)   157, issued at a different moment   157, values differ 0
dispatch.waveSetup       events    35, common (same picker and key)    11, issued at a different moment     6, values differ 0
dispatch.routeDeviation  events    34, common (same picker and key)    11, issued at a different moment     6, values differ 0
dispatch.paperFallback   events    35, common (same picker and key)    11, issued at a different moment     6, values differ 0
rng event keys test: PASS
```

The test compares two 2 h isolated runs (6P/4PK and 5P/3PK). The 157 tasks given to the same picker in both runs, each at a different sim time and after a different number of prior draws, got identical pick-time and interruption draws. The test also asserts:
- distinct tasks of one picker get distinct draws;
- each key holds exactly one event's draws (3 for pick time, 1 or 3 for an interruption, 1 per dispatch draw), so a key collision would fail;
- the interruption uniform is drawn on every stop (D1).

Part 1 unit-tests the derivation itself: counter-free, every key part matters, legacy ignores the key. Wave ids in `data/waves.json` are unique (9707 of 9707), so `W<wave>.L<i>` cannot collide across waves.

## Mutants (run with `--suite=` only)

| suite | mutant | result |
|---|---|---|
| test_rng_isolation | `this.streams.get("pick.damage", p.id)()` -> `this.rng()` (back on the shared stream) | KILLED (`MISWIRED pick.damage <- legacy (no entity)`, 1172 draws) |
| test_rng_event_keys | pick time from `streams.get("pick.time", p.id)` instead of `streams.event(..., stop.taskKey)` | KILLED (keyed streams drawn without an event key) |

The first mutant **survived** the original isolation test. As the shared stream's only user it gets the same values in every run, so sequence comparison cannot see it. That is why the wiring check exists.

A static check of all 59 mutation rows against the current sources found every `from` string matching as the runner requires. Three existing rows were retargeted: the two `makePrng` rows now target `createStreams(this.config.seed, {`; the interruption row targets `irng() < params.interruptionProb`, because the old substring now matched inside it; and the batch-cancel row targets the changed unshift line.

## Sim clone (`node scripts/research/sim_clone.js`, in verify.sh)

The check clones at 30 min, advances the clone and then the original to 60 min, and compares both with a straight 60 min run, in isolated and in legacy mode. Both copies are equal in both modes, and no function is reachable under `sim.streams`. As a negative control (not committed), giving the clone the original's stream records leaves the clone equal but makes the original diverge. The old one-sided check could not detect that.

## KPIs before (legacy) and after (isolated): 1/3/6/8 pickers, seeds 9173 and 1

Configuration: CLASS-BASED, 4PK/2FL, realism on, 4 h (the `sim_headless.js` defaults).

| seed | P | lines/h/picker | picked | trips | SO shipped | wait % | inv acc % |
|---|---|---|---|---|---|---|---|
| 9173 | 1 | 92.8 -> 83.8 | 317 -> 293 | 20 -> 18 | 61 -> 61 | 0 -> 0 | 90.84 -> 91.01 |
| 9173 | 3 | 82 -> 84.4 | 761 -> 784 | 43 -> 44 | 92 -> 101 | 7.2 -> 4.7 | 90.79 -> 90.92 |
| 9173 | 6 | 70.2 -> 67.7 | 1148 -> 1172 | 64 -> 67 | 148 -> 148 | 15.4 -> 14.1 | 90.4 -> 91.1 |
| 9173 | 8 | 67.4 -> 59.1 | 1409 -> 1332 | 79 -> 72 | 165 -> 157 | 17.1 -> 21.2 | 90.79 -> 90.97 |
| 1 | 1 | 66.3 -> 86.7 | 224 -> 293 | 15 -> 19 | 55 -> 60 | 0 -> 0.1 | 90.4 -> 91.8 |
| 1 | 3 | 68.4 -> 86.3 | 591 -> 706 | 34 -> 41 | 78 -> 80 | 7.3 -> 5.6 | 90.31 -> 91.88 |
| 1 | 6 | 61.3 -> 66.6 | 881 -> 995 | 49 -> 56 | 106 -> 111 | 16.8 -> 13.5 | 90.23 -> 91.8 |
| 1 | 8 | 56.1 -> 56.1 | 1033 -> 1033 | 62 -> 62 | 119 -> 142 | 20.3 -> 23.4 | 90.4 -> 91.84 |

In the seed 1 / 8P row, picked and trips are equal by coincidence: the runs differ (shipped, wait). Picked counts move in whole trips of about 17 lines, and 1 of 20 cells matched.

Spread over seeds 9173 and 1-9 (lines/h per picker, active hours, same configuration):

| P | legacy mean (sd) [min, max] | isolated mean (sd) [min, max] | isolated without D5 |
|---|---|---|---|
| 1 | 87.3 (11.2) [66.3, 99.6] | 84.8 (8.5) [70.9, 99.7] | 84.8 (8.6) |
| 3 | 78.2 (5.7) [67.8, 84.3] | 77.7 (6.1) [68.5, 86.3] | 76.9 (5.4) |
| 6 | 66.6 (3.7) [61.3, 73.2] | 65.9 (3.2) [59.0, 69.4] | 65.4 (3.2) |
| 8 | 60.3 (3.8) [55.6, 67.4], 5/10 below 60 | 57.6 (3.0) [51.6, 61.8], 8/10 below 60 | 58.0 (2.8) |

Paired by seed, isolated minus legacy is -0.73 (se 1.76) at 6P and -2.67 (se 1.66) at 8P. The per-seed changes in the table above are within seed-to-seed spread.

`scripts/measure_congestion_curve.js --pickers 1,3,6,8`, seeds 9173,1,2,3,4. Lines per picker per shift hour, mean (sd):

| strategy | P | legacy | isolated | loss vs 1P %, legacy -> isolated |
|---|---|---|---|---|
| CLASS-BASED | 1 | 76.7 (11.8) | 70.0 (6.0) | 0 -> 0 |
| CLASS-BASED | 3 | 56.4 (5.8) | 56.4 (5.8) | 25.5 -> 19.3 |
| CLASS-BASED | 6 | 41.0 (4.4) | 41.6 (4.4) | 45.6 -> 40.5 |
| CLASS-BASED | 8 | 37.7 (4.6) | 35.9 (4.5) | 50.2 -> 48.5 |
| RANDOM | 1 | 69.2 (8.8) | 69.0 (5.7) | 0 -> 0 |
| RANDOM | 3 | 66.4 (4.9) | 67.1 (5.6) | 3.5 -> 2.8 |
| RANDOM | 6 | 59.2 (2.9) | 58.1 (4.0) | 13.7 -> 15.7 |
| RANDOM | 8 | 56.9 (3.1) | 55.3 (3.1) | 17.1 -> 19.8 |

Every change is smaller than one seed-to-seed sd.

## Re-baselined bounds

None were changed. One bound fails and is reported, not loosened:

| test | bound | legacy (seed 9173) | isolated (seed 9173) |
|---|---|---|---|
| test_congestion.js, 8P | linesPerHourPerPicker in [60, 120] | 67.4 | 59.1 |

Test edits that are not bounds: `test_calibration.js` pins the wrap sampler through `sim.streams.get` instead of `sim.rng` (same assertion); `test_rng_isolation.js` changes as described above.

## Liveness

| run | failed | G1 | G1b | G1f | W | L | V |
|---|---|---|---|---|---|---|---|
| main 0213573, reduced sweep (61 runs) | 26 | 0 | 51 | 2 | 0 | 0 | 0 |
| branch legacy mode, reduced | 26 | (same as main) | | | | | |
| branch isolated without D5, reduced | 31 | | | | | | |
| branch isolated default, reduced | 35 | 0 | 79 | 1 | 0 | 0 | 0 |
| legacy, seeds 1-50 (200 runs) | 91 | 0 | 165 | 3 | 0 | 0 | 0 |
| isolated, seeds 1-50 (200 runs) | 100 | 0 | 209 | 2 | 0 | 0 | 0 |

Paired by seed over the 200 runs, 34 runs fail only under legacy and 43 only under isolated (sign test p = 0.36). Per configuration (legacy only / isolated only): RANDOM 6P 6/5, RANDOM 8P 11/17, CLASS-BASED 6P 13/11, CLASS-BASED 8P 4/10.

`test_unit_conservation.js --strict --strict-movement` gives 27 fatal findings on main, 25 on isolated without D5 and 28 on the isolated default. Without `--strict` it passes, which is the verify.sh step.

## Other verification on the isolated default

These pass: test_rng_streams, test_rng_event_keys, test_rng_isolation, sim_clone, test_inventory, test_calibration, test_route_candidates, test_movement, test_wms_adapter, sim_headless, the audit selftest and passivity check, the collision gate (8 runs), the webpack build and the dataset invariants (all via `bash scripts/verify.sh`, no e2e). The browser e2e and the full mutation suite were not run, by instruction.

## Constraint notes

- No hard-coded constants were moved.
- `src/core/sim/movement/` and `src/core/footwear/TrafficGrid.js` are unchanged. D5 is one line in `WarehouseSim.reset()`, right after `TrafficGrid.reset()` builds the fresh Movement and before any `motion.state()` call: `if (this.streams.mode === "isolated") this.traffic.motion.seed = deriveSeed(this.config.seed, "motion.phase");`. Legacy keeps Movement's default 9173.
- The local `makePrng` is gone. Legacy-mode streams run the same LCG on a data word instead of calling the `makeLegacyPrng` closure, so they can be cloned. `test_rng_streams.js` pins both against a literal copy of `makePrng`.
- `createInventory` now normalises its seed with `(seed >>> 0) || 1`, which changes seed 0 only. The stock fill keeps its own LCG seeded by `stockSeed`: it was not moved to `deriveSeed`, so default stock is unchanged.
