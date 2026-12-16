# Study 1 harness, part 2A: matched information contrasts, observation seam, clock, detectors, endpoints

Branch `YUjinEDU/harness-h2a`, based on main `2b633aa`. Answers the Codex review of the pilot
(the independent pilot review of 2026-12-15 (kept outside the repository)): finding 2 (information contrasts, observation seam,
clock), the detector half of finding 1, and finding 8 (endpoints). Design: `docs/study1/experiment-design.md` v2.2
(sections 4 and 10 updated here).

> **Scope cut during this task (owner decision, 2026-12-15).** Study 1 now runs at L1 only: the confirmatory
> set is F0, M1, M2 and later M3, all at L1. Item 1 (matched information contrasts) was dropped after it was
> built. Its code, tests and the M2f runs that had finished stay as recorded below, out of the confirmatory arm
> list (`docs/study1/experiment-design.md` v2.2, section 4). Items 2–4 were done in that order. Item 5 is reported only
> as shorts by reason and work in progress by stage at both window boundaries, with paired differences. The
> probes record more (cohorts, lead times); those fields exist but are not analysed here.

> **Development numbers only.** All runs are DEVELOPMENT seeds 1001–1020 on training tapes, plus F0 on FIT
> seeds 3001–3020 (training tapes) to fit the clock offset, plus one tuning seed (4001, validation tape) for an
> equivalence replay. Nothing read or ran the test partition. The simulator is the one on main at `2b633aa`,
> before the picker/trolley motion rewrite, so every number here moves when movement changes; they make no
> claim about the research question.

## 1. Commits

| Commit | Item |
|---|---|
| `156210b` | (1, 2) Levels L1E and L1S, capability-gated predictors, matched arms `M1f-*` / `M2f-*`, `predictorParams`, `predictorView`, Proxy removed, runner-path leak test, matched arms in the constructed cases |
| `f8bb9ff` | (4, 5) Research probes in `run_arm.js`: wave release cohorts, trips and replenishment with censoring, two stall detectors with blockers, clock join; selftest check that they are passive |
| `5fcb478` | (3) Executed-clock correction; `tuned_matched.json`; `run_arm --report`; design v2.2 |
| `9cca92a` | report (this doc); design v2.2 scope note; `--report` WIP by stage |
| `6da42e0` | detector reconciliation (`stalls.watchOccupancy`), seam pinning in the leak test, wording after review |

Default simulator output is unchanged: `test_dispatch_policy.js` passes with the pinned hashes after every
commit. The eight pilot arms reproduce bit for bit through the refactor in `156210b`: decision logs and KPIs of
all eight on dev seeds 1001, 1007 and 1018 (1.5 h) hash identically before and after (24/24).
`src/core/sim/WarehouseSim.js`, `movement/`, `TrafficGrid.js`, `scripts/lib/movementWatch.js` and the movement
tests were not edited.

## 2. Arms: what each sees, which coefficients

Levels (`observe.js`, `predictors.js` `LEVEL_INFO`). A field a level does not carry is never copied into the
observation, and every predictor step that uses it is gated on the level's capability, not on the level name.

| Level | Peer plans | Scans (WMS pick confirmations) | Ends (WMS trip completion / cancellation) |
|---|---|---|---|
| L1 | yes | – | – |
| L1E | yes | – | yes |
| L1S | yes | yes | – |
| L2 | yes | yes | yes |

What uses each input. Scans: M1's lag of a peer behind its plan, M2's anchor on the last scan, and M2's floor at
now (`floorAtNow`, "no scan yet means not done"). Ends: the ended-peer filter. In the pilot all three scan steps and
the end filter were keyed on `level === "L2"`, and the stale-plan filter was replaced by the end filter at L2.

After the scope cut the confirmatory set is **F0, M1-L1, M2-L1** (and later M3-L1). In the code `M1-L1` and
`M2-L1` are run as `M1f-L1` / `M2f-L1` (same arm, section 7). Everything at L1E, L1S and L2 below is postponed
and kept only so the code and records exist.

| Arm | Level | Coefficients | Peer filter | Estimand |
|---|---|---|---|---|
| `M1f-L1`, `M1f-L1E`, `M1f-L1S`, `M1f-L2` | as named | ONE set: M1-L1's selection (c14 `{kernelSec 30.91, sameDirWeight 0.1223, secPerUnit 21.45, capSec 236.1}`) | fixed: stale (> 600 s past planned end) dropped at every level, ended dropped where ends are observed | confirmatory at L1; other levels postponed |
| `M2f-L1`, `M2f-L1E`, `M2f-L1S`, `M2f-L2` | as named | ONE set: M2-L1's selection (c20 `{waitScale 1.521, setupSd 57.05, speedSd 0.156}`) with `floorAtNow` pinned to its default `true` | fixed, as above | confirmatory at L1; other levels postponed |
| `M1-L1`, `M1-L2`, `M2-L1`, `M2-L2` | L1 / L2 | separately tuned per level (`tuned.json`: c14 / c14 / c20 / c0) | by level: ended replaces stale at L2 | "best tuned package per level" (secondary) |
| `F0`, `random-tie`, `static`, `shuffled` | unchanged | unchanged | unchanged | controls |

How the matched set is chosen: tuned once at L1 and frozen for all four levels. Tuning on the lowest level
gives the added information no coefficient advantage, so the information contrasts are conservative. At L1 a
matched arm is the same predictor as the L1 package (its fixed filter is the stale rule when ends are not
observed; `floorAtNow` acts only with scans), so the existing L1 tuning evaluations ARE its evaluations and no
new tuning run was needed. `floorAtNow` cannot be selected at L1, so it is pinned to its default. `tune.js` now
writes `tuned_matched.json` after every tuning, and `tune.js --derive-matched` derives it from an existing
`tuned.json`. Both replay one tuning seed to check that `M*f-L1` and `M*-L1` with the matched set make identical
decisions: 19/19 dispatches, seed 4001, for M1 and M2. The tuning itself (`tuned.json`, from the pilot) predates
the forklift follow-up and this clock correction. It must be rerun on the final simulator; one `tune.js`
invocation regenerates both files.

Contrasts reported (`run_arm --report`): completion only `L1E − L1`, scans only `L1S − L1`, scans given
completion `L2 − L1E`, completion given scans `L2 − L1S`, both `L2 − L1`, and the interaction
`L2 − L1E − L1S + L1`, for M1f and M2f; and the package contrasts `M2-L2 − M2-L1`, `M1-L2 − M1-L1`. These are
postponed with L2. After the scope cut, design v2.2 section 10 names two primary contrasts, `M3-L1 − M2-L1` and
`M3-L1 − M1-L1`, replacing the pilot's three (the pilot's sample size assumed α/3; that sizing has to be redone
for two).

Logic choice, stated: in the matched arms the stale filter stays on at every level. So `M2f-L2` differs from the
package `M2-L2` in coefficients AND filter, and `M2f-L1` equals `M2-L1` in decisions whenever the same
coefficients are used.

## 3. Observation seam

- **No live config.** The `Proxy` over `sim.config` in `run_arm.js` is gone. `buildArmPolicy` builds the
  parameter object once, before the sim exists: `predictorParams(buildDefaultParams({enabled, seed, ...realism}))`,
  a frozen copy of the 11 keys the predictors and the nominal clock read (`PARAM_KEYS`: search, touch, scan,
  interruption parameters, `enabled`, `pickerSpeedSd`). After the build `runArm` asserts it equals
  `predictorParams(sim.config)`. `nominalPlanning` (the planning helpers handed to every policy) also holds a
  frozen copy instead of a closure over the live config.
- **No identity.** Predictor code receives `predictorView(observation)`: a deep-frozen copy with `self`, peer
  `pickerId`, `tripSeq`, `candidateId`, `totalDistance` and the stops' location and order ids removed, keeping
  only what the predictors read. The policy's `picker` input is never read by an arm. Peers stay in the
  observation's order (by picker index), which is the one remaining ordering trace.
- **Leak test through the runner** (`test_observation_leak.js`, section 5). For every arm (16, including the
  matched ones) `runArm` runs 1.25 h on dev seed 1003; at every third dispatch with at least two candidates (6
  per arm) a probe policy built by the runner's own `buildArmPolicy` decides on the runner's input, then on a
  clone of the sim at that instant with all forbidden state randomised jointly: true positions and heading, the
  other pickers' waypoints, step, stop cursor, phase, setup and pick timers and factors, aisle locks and queues,
  the wait graph and cell owners, forklift state, true stock, the wave cursor and future waves, and every random
  stream advanced. Result: 96 sampled dispatches, every decision record identical. Positive controls on the same
  dispatches: a new WMS confirmation for every peer changed the record of exactly the six arms with scans
  (M1-L2, M2-L2, M1f-L1S, M1f-L2, M2f-L1S, M2f-L2; 5 of 6 dispatches each) and of no other arm; every peer's
  trip marked ended changed exactly the seven arms with ends (the same L2 arms, M1f-L1E, M2f-L1E, and shuffled,
  whose donor context counts open trips). An injected leak (each peer's true x added to its dispatch time before
  the arm sees the observation) was caught at 52 dispatches. The earlier sections now cover all four levels.

What this does not establish: the security of arbitrary learned feature code (M3), which will read the same
view and must be added to the same test.

## 4. Clock audit: nominal versus executed

The issued plans and the shared engine run on a nominal clock: dispatch, nominal setup (the triangular mean,
no draw, no picker factor), then the walk from the I/O point at the nominal speed (1.02 m/s). The simulator draws
the setup, adds the departure stagger, and walks the trolley from its staging slot to the I/O point first
(`WarehouseSim.js` 1434–1439, `stagingApproachWaypoints`), which no plan contains. The probes join every aisle
entry attempt (entry logger) to the visit of the picker's issued plan it belongs to (same trip, same aisle, in
order) and record the planned arrival, the time the picker reached the mouth (`wantT`), and the picker's waits
booked since dispatch before that attempt. "Net" removes those waits, so it is the clock error the predictors
should not have to explain. The unload leg is left out. Position = index of the visit in the trip.

**Before (fitting data): F0 on fit seeds 3001–3020** (`research/study1/out/h2a/fit_pre`, not committed):

| Position | n | raw bias s | raw SD | net bias s | net SD | net median |
|---|---|---|---|---|---|---|
| 0 | 1633 | 27.6 | 26.9 | **25.8** | 26.1 | 21.8 |
| 1 | 1480 | 78.4 | 192.9 | 35.3 | 63.5 | 22.0 |
| 2 | 1330 | 86.9 | 173.4 | 41.6 | 74.9 | 21.2 |
| 3–4 | 2282 | 107.8 | 162.4 | 53.7 | 100.6 | 25.7 |
| 5+ | 3222 | 146.7 | 188.9 | 64.1 | 130.9 | 32.4 |

At the first aisle the picker arrives 25.8 s late net of waits. Decomposition: the drawn setup (with stagger) is
5.6 s longer than the nominal one (SD 21.8, the hidden draw), and the remaining 20.2 s (SD 7.6) is the staging
approach, a mean of 15.9 m (13.2–17.7 m by slot), i.e. 15.6 s at the nominal speed, plus about 4.6 s of turning
and acceleration at the I/O point. That part is structural: every trip has it, the plan never does.

Later positions: the net MEDIAN stays at 21–26 s up to the fifth visit (32 s from the sixth), while the net MEAN grows to
64 s. The growth is a right tail (pick interruptions, motion slow-downs booked outside the wait ledger), not a
uniform slowdown. So the systematic part is the constant offset.

**The offset is level-dependent in effect, which is what made it a confound.** Without scans, the focal candidate
and every peer's plan are on the same nominal clock, so a common offset cancels (only the 600 s stale cutoff
moves). With scans (L1S, L2) a scanned peer is re-anchored on the real clock while the focal candidate stays
nominal, so the focal picker is placed about 26 s early relative to the scanned peers, and M2's floor at now
mixes the two clocks. This is a mechanism by which the pilot's `M2-L2 − M2-L1` could contain a
clock-consistency difference; the data below do not establish its size. The raw
offset itself does not depend on the arm: first-visit raw bias on the dev seeds is 25.5–27.4 s in all eight pilot
arms (n 1618–1751 each).

**Correction.** `CLOCK_OFFSET_SEC = 25.8` (the fit-seed first-visit net mean) in `studyArms.js`, applied by every
arm identically. The focal candidate starts at now + nominal setup + 25.8 s, and every peer's nominal timetable
(planned setup, visit times, planned end) moves by 25.8 s in `predictorView`. Dispatch times, scans and trip
ends are WMS times and never move. It is one constant with no picker identity: the per-slot approach spread is
a residual SD of 7.6 s. F0 and random-tie do not depend on it (zero predicted wait): their 4 h runs on dev
seeds 1001–1010 are identical with and without it, record and decision log, 10/10. `opts.clockOffsetSec = 0`
(`run_arm --clock-offset 0`) restores the pilot clock.

**After, at L1 (the confirmatory level).** Dev seeds 1001–1020, 4 h. With the correction, `M1-L1` and `M2-L1`
choose the same route at every one of their 1,722 and 1,730 dispatches as without it; primary endpoint, picks
and detector counts are identical. Only cost values move: at L1 the focal plan and the peers' plans shift
together, and the 25.8 s shift of the stale cutoff flipped no decision. So for the L1-only study the
offset was not a confound on these seeds. It is still corrected, so that a future L1S/L2 arm or an M3 trained on
real arrival times sees one consistent clock. First-visit bias against the clock each arm now scores with
(net of waits): F0 −4.0 s, M1-L1 −1.0 s, M2-L1 −0.6 s (n 1685–1721). Since the L1 runs are the same before and
after, these are the before-biases minus 25.8 s on the same runs, not an independent validation; F0's −4.0 is
the dev-seed versus fit-seed difference. Later positions keep the mean drift:
+7 to +9 s at the second visit, +15 to +17 at the third, +25 to +27 at the fourth and fifth, +45 to +50 from the sixth.
That drift is the right tail described above and is not corrected (section 9).

(For the record, at L2, where the offset does not cancel: on the same seeds the separately tuned package
contrast `M2-L2 − M2-L1` is +0.85 [0.25, 1.48] lines per picker-hour without the correction and +0.23
[−0.75, 1.24] with it. M2-L1 is unchanged by the correction, so the paired change is M2-L2's own:
post − pre −0.62 [−1.62, 0.39], 20 seeds, seed bootstrap. The interval contains zero, so this does not show
that the pilot's contrast was a clock artefact; it shows only that the correction moves M2-L2.)

## 5. Stall detectors

Both detectors now run on every run, on the same ticks (`run_arm.js` `installProbes`):

- **xy** (the pilot's): an active picker in travel, queue_unload or to_staging whose position does not change
  for 600 s.
- **watch**: `scripts/lib/movementWatch.js`, unedited, at gridlockSec 600. Route progress is the clock;
  long-occupancy waits behind a working picker are exempt from stall time; G1 is global gridlock.

Each episode records its start, its end (null = censored at the run end), its blocker (the traffic layer's
`waitState.blockedBy` at detection) and whether the blocker made route progress during the episode
(`progressKey`).

L1 arms (confirmatory set), dev seeds 1001–1020, 4 h:

| Arm | Detector | Episodes | Seeds with one | Pickers (sum over seeds) | Time at risk s | Max s | Recovered / censored | Blocker picker / forklift / none | Blocker progressed | G1 |
|---|---|---|---|---|---|---|---|---|---|---|
| F0 | xy | 31 | 7 | 25 | 27,712 | 2,258 | 31 / 0 | 23 / 8 / 0 | 24 | – |
| F0 | watch | 1 | 1 | 1 | 802 | 802 | 1 / 0 | 1 / 0 / 0 | 0 | none |
| M1-L1 | xy | 35 | 9 | 26 | 26,008 | 1,266 | 35 / 0 | 26 / 9 / 0 | 28 | – |
| M1-L1 | watch | 0 | 0 | 0 | 0 | 0 | – | – | – | none |
| M2-L1 | xy | 30 | 9 | 24 | 21,638 | 1,371 | 30 / 0 | 21 / 9 / 0 | 26 | – |
| M2-L1 | watch | 0 | 0 | 0 | 0 | 0 | – | – | – | none |

Per seed (xy episodes, time at risk s): F0 1008 (8, 10,161), 1009 (9, 6,778), 1011 (5, 4,285), 1010 (4, 2,830),
1013 (3, 2,012), 1012, 1020 (1 each); M1-L1 1010 (7), 1009 (7), 1008 (6), 1011 (5), 1012 (5), 1003 (2), 1004,
1013, 1020 (1); M2-L1 1009 (9), 1012 (6), 1003 (4), 1008 (3), 1010 (3), 1019 (2), 1004, 1005, 1013 (1). The
records hold every episode.

Why the two disagree. The xy episodes are consistent with long waits, not lost liveness. 21–25 per arm are "give way at aisle
end" (a picker held at the aisle mouth by an occupant) and 8–9 "clear vehicle approach". Every one recovered,
and in 24–28 of them the blocker made route progress during the wait ("progressed" is weak: the blocker's
progress key changed at least once during the episode). movementWatch lists 75 long-occupancy episodes per L1
arm (not stalls) over the same runs. It finds one real picker stall in F0 (seed 1008, P5 "yield to P2", 802 s,
recovered) and none in M1-L1 or M2-L1.

Reconciliation, episode by episode, on F0 seeds 1008 and 1009 (17 of F0's 31 xy episodes; rerun with the
records now storing movementWatch's long-occupancy episodes as `stalls.watchOccupancy`, results identical
otherwise): 16 of the 17 xy episodes lie at least 90% inside a long-occupancy episode of the same picker
(1008: 7 of 8; 1009: 9 of 9), none partially. The remaining one is F0/1008 P5 from 9,680 s, 760 s, "yield to
P2", which is the single movementWatch stall (802 s; the watch counts from its own last progress). So on these
seeds the two detectors partition the episodes exactly: exempt long waits, and the one stall that both see.
The other 14 F0 episodes and the M1-L1 / M2-L1 episodes were not matched episode by episode (their records
predate the field); for them the statement rests on the totals above. F0/1008 also has five pickers motionless
for 690–2,258 s behind P4 from about 8,370 s, all inside long-occupancy episodes. Not a failure under the rule
below, but a repro for the movement worker: `node scripts/research/run_arm.js --arm F0 --seed 1008 --tape train`.
The one unrecovered failure on the dev seeds is outside the L1 set (section 8).

**Failure rule to freeze** (written into `docs/study1/experiment-design.md` section 10): both detectors run on every
confirmatory run and both are reported per arm and seed. A run with an unrecovered movementWatch G1, or a picker
stall censored at the run end, is a failed run. It stays in the analysis with its measured throughput, never
dropped and never imputed. Failure counts per arm are reported next to the primary result with a paired
comparison against F0. An arm-specific collapse is a result. Proposed, not frozen: xy episodes are reported as
long waits, not failures (supported episode by episode on two F0 seeds only).

## 6. Endpoints by cohort, and the M2-L2 shorts flag

Recorded per run by the probes, reported for the L1 arms as paired differences against F0 with seed-bootstrap
95% intervals (B = 10,000, shared resamples). Window (1200 s, 14400 s].

Shorts by reason (all shorts happen at wave release on this simulator: `shortsNotAtRelease` is 0 in every run):

| Shorts in the window | F0 mean | M1-L1 − F0 | M2-L1 − F0 |
|---|---|---|---|
| lines released (attempted) | 1552.3 | +41.5 [10.7, 75.3] | +38.1 [4.7, 72.5] |
| all shorts | 406.3 | +5.5 [1.4, 10.6] | +2.4 [−2.2, 7.0] |
| unslotted SKU | 179.2 | +1.6 [−0.9, 4.2] | +0.9 [−2.1, 3.9] |
| waiting replenishment | 39.4 | +3.0 [0.5, 6.4] | +0.9 [−1.8, 4.0] |
| stockout | 184.6 | +0.9 [0.1, 1.9] | +0.5 [0.1, 0.9] |
| no pick face | 3.1 | +0.1 [0.0, 0.25] | +0.1 [0.0, 0.25] |
| shorts on waves both runs released | – | +2.3 [0.1, 4.8] | +0.3 [−1.8, 2.5] |
| shorts on waves only one run released | – | +2.6 [−0.6, 6.0] | +3.0 [−2.0, 7.7] |

Work in progress by stage, start (t = 1200 s) and end (t = 14400 s) of the window. Lines: waiting for a picker,
on a trip. Units: by unit-ledger stage. Stages that are zero in every run are left out.

| Stage | F0 mean | M1-L1 − F0 | M2-L1 − F0 |
|---|---|---|---|
| start: lines pending | 0.7 | −0.7 [−1.8, 0.0] | +0.1 [−1.4, 1.5] |
| start: lines on trip | 66.8 | −6.5 [−14.6, 0.8] | +0.9 [−8.6, 11.0] |
| start: units on trolleys | 46.1 | +3.8 [−2.1, 9.5] | −0.7 [−10.1, 7.2] |
| start: units in pack queue | 28.2 | −3.3 [−11.6, 5.4] | −1.3 [−10.3, 8.1] |
| start: units at pack stations | 6.0 | −0.4 [−3.2, 2.3] | +1.6 [−1.7, 4.7] |
| start: units in bay A open cage | 5.7 | −0.8 [−3.8, 1.9] | +2.2 [0.8, 4.0] |
| start: units in bay B open pallet | 13.9 | +3.8 [0.3, 7.5] | +2.2 [−1.3, 6.8] |
| end: lines pending | 6.6 | +1.1 [−5.4, 7.3] | +0.9 [−3.9, 5.7] |
| end: lines on trip | 51.4 | +10.7 [0.1, 22.2] | −0.8 [−13.1, 12.4] |
| end: units on trolleys | 50.0 | −7.8 [−20.4, 4.3] | +2.1 [−10.3, 14.0] |
| end: units in pack queue | 21.2 | −5.2 [−28.3, 11.4] | −7.3 [−30.3, 10.1] |
| end: units at pack stations | 2.9 | +1.9 [−1.7, 5.8] | +1.6 [−1.4, 5.0] |
| end: units in bay B open pallet | 19.1 | +5.1 [−3.8, 13.3] | −1.9 [−12.1, 7.9] |
| end: units on bay B shuttle | 1.9 | +0.8 [−5.7, 8.3] | +6.1 [−2.5, 16.2] |

Smaller stages (exception hold, bay A ready cages, trucks) are in `run_arm --report` and stay within ±1.3 units.
Against the 2% guardrail: window shorts rise by 1.37% (M1-L1) and 0.59% (M2-L1) of F0's 406.3, so neither arm
flags. Attempted demand (lines released) rises by 2.67% and 2.45%. M1-L1's shorts also rise on the waves both
runs released (+2.3 [0.1, 4.8]), mostly waiting-for-replenishment, so part of its increase is on the same
demand. M2-L1's does not (+0.3 [−1.8, 2.5]).

**The pilot's M2-L2 shorts flag (+10.7%).** Answered with the pilot's own M2-L2 definition (separately tuned
package, no clock correction) on the current simulator, dev seeds 1001–1020. The window shorts difference is
+4.0 [−0.9, 8.5] (+1.0%), not +10.7%. The simulator changed after the pilot: six `src/` commits lie between
the pilot (`42217e4`) and this branch's base `2b633aa` (`7f061ae` picking continues during inbound, `7a1ec83`
priority-D fallback, `2646a9e`, `6929615`, `d9af826`, `cebdba3` forklift; `cebdba3` re-pinned the
dispatch-policy hashes). Checked directly: F0 run with the pilot commit's own code gives 57.136, 57.000, 52.136
on seeds 1001–1003, against 56.909, 56.591, 52.136 here. So the +10.7% cannot be reproduced on this simulator. By cohort, M2-L2 released 3.65 more waves per run than F0 (F0 released 0.2 waves that M2-L2 did
not), carrying +77 lines of attempted demand. On the 82.9 waves both released, shorts differ by −1.1
[−3.3, 0.8]. Unslotted shorts there differ by exactly 0, since the same lines are unslotted in both arms. On
the extra waves, shorts are +5.5 [2.0, 9.1]: unslotted +3.25, waiting replenishment +2.15, stockout 0. So the
extra shorts come from more demand attempted, the same unslotted and replenishment shares on new waves, not from
worse picking on the same demand. The pilot's flag compared different cohorts, as the review said. The guardrail
should compare shorts on common waves, with the extra-wave shorts reported beside them.

## 7. Results on the development seeds

Primary endpoint, lines per picker shift-hour over the window, dev seeds 1001–1020, corrected clock:

| Arm | Mean | vs F0 [95% CI] | SD of diff |
|---|---|---|---|
| F0 | 52.52 | – | – |
| M1-L1 | 53.30 | +0.78 [−0.10, 1.76] | 2.16 |
| M2-L1 | 54.19 | +1.67 [0.55, 2.78] | 2.61 |

M1-L1 and M2-L1 here are the `M1f-L1` / `M2f-L1` runs. With the frozen set they are the same arm, and the 4 h
records of `M1-L1` and `M1f-L1`, and of `M2-L1` and `M2f-L1`, are identical on seeds 1001–1003 (6/6, full
record and decision log). F0 mean 52.52 against the pilot's 51.46: the simulator changed since the pilot (section 6:
six `src/` commits; F0 differs per seed between the pilot commit and here on 2 of 3 seeds checked).

Postponed, recorded only (M2f, finished before the scope cut; 20 seeds each): completion only `L1E − L1`
−0.12 [−0.61, 0.29]; scans only `L1S − L1` +0.07 [−0.82, 0.90]; scans given completion +0.19 [−0.77, 1.14];
completion given scans 0.00 (identical runs); interaction +0.12 [−0.29, 0.61]. M1f at L1E, L1S and L2, static and
shuffled were not rerun after the correction: the matrix was stopped at the scope cut.

Raw records: `research/study1/out/h2a/` (gitignored): `fit_pre` (F0, fit seeds), `pre` (the 8 pilot arms,
uncorrected clock), `post` (corrected; F0 and random-tie copied from `pre`, see section 4), `equiv`, and the
`l1_*` / `m2f` report inputs with their `*_report.json` / `.md` outputs.

## 8. Simulator defect (reported, not fixed)

`random-tie`, dev seed 1018, 4 h, train tape (`node scripts/research/run_arm.js --arm random-tie --seed 1018 --tape train`):
P2 waits in "clear vehicle approach" from 848.25 s with no recorded blocker, FL2 waits "waiting for P2 to clear
aisle" from 813.5 s, and P5, P6, P3, P1 and P4 join behind FL2 ("clear vehicle approach", blocker FL2) until
movementWatch's global G1 fires at 2336.75 s (detected 2936.75 s) and never recovers. All seven episodes are
censored at the run end, and the run delivers 2.6 lines per picker shift-hour. A picker and a forklift each wait
for the other: a mutual wait with no breaker. Same seed and arm as the Codex replay. This branch does not touch
movement. The movement rewrite should take it as a regression case.

## 9. What is left open

- **Tuning predates this simulator and the correction.** `tuned.json` is the pilot's (before the forklift
  follow-up); `tuned_matched.json` is derived from it. No retune was run, under the 5-process CPU budget and
  because movement is being rewritten. At L1 the correction changes no decision (section 4), so the L1
  selections are unaffected by it, but not by the simulator change. One `tune.js` run on the final simulator
  regenerates both files.
- **Clock drift.** The right-tail growth of the arrival error with trip position is not corrected. Against the
  corrected clock the net mean is +45 to +50 s at the sixth visit and later. The net median is −4 to −8 s at the
  first three visits (the mean-based constant slightly over-corrects the median), −1 to −7 s at the fourth and
  fifth, and +4 to +12 s from the sixth. A correction would have
  to enter M2's in-aisle model as a time stretch, which is a predictor calibration (design: M2 is "calibrated on
  the same data as M3"), not a shared-clock fix.
- **The offset is one constant** fitted on fit seeds under F0. It was not refitted per arm, and per-slot approach
  differences (SD 7.6 s) are left in.
- **Peer order** in the predictor view is the observation's (picker index). Not shuffled, to keep the pilot arms
  bit-identical.
- **Item 5, beyond the reduced scope.** Lead times (trip, replenishment, Kaplan-Meier with censoring),
  physical versus confirmed picks, packed and shipped units are recorded and printed by `--report`, but not
  analysed here.
- **Not run:** M1f at L1E/L1S/L2, static and shuffled after the correction; no-conflict mode; the test
  partition (never). The coordinator's full verification and mutation suite (not run here; the owned tests
  were: `test_dispatch_policy`, `test_observation_leak`, `test_predictors`, `test_route_candidates`,
  `test_study_cases`, `run_arm --selftest`, all passing on `5fcb478`).
- **Not rerun at HEAD:** the default clock offset changes the static, shuffled and L1S/L2 arms; their records
  under `pre` are without it. `clockOffsetSec` and the matched tuning are not in the cache filename, so cached
  records from before `5fcb478` are reused silently by `--matrix`; delete the output directory when changing
  either. Probes are on by default for every `runArm` caller except `tune.js`, which turns them off
  (`pilot.js`, `no_conflict.js`, `fit_controls.js`, `log_entries.js`); selftest check 4 shows them passive for one arm. No caller's
  own selftest was rerun. `fork_oracle.js` does not call `runArm`.
- `test_observation_leak.js` now takes about 3 min (the runner-path section).
- `docs/study1/experiment-design.md` section 2's table still lists "Information: L1, L2". That section is outside this
  task's files; section 4 states the cut.
- `fit_controls.js` refits `static_table.json` differently on this simulator (11,629 entries against the tracked
  11,405). The tracked file was restored and not committed; the static arm still uses the pilot's table.
