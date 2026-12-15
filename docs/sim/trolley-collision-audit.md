# Trolley collision and same-direction queueing audit

> Status (2026-12-15): the audit predates tasks 2.5a and 2.5b-1 (both done on main). The overlap classes are still the reference list for tasks 2.5b-2 to 2.5d, which are open; re-run `scripts/audit_trolley_collisions.js` before quoting a count.

Diagnostic only. Nothing under `src/` was changed. The only new files are `scripts/audit_trolley_collisions.js` and this note.

- Branch: `YUjinEDU/move-audit`, based on `main` at `030998d` (the audit was run against that source).
- Basis: the tables and counts below were produced on `main` at `030998d`. The branch was later rebased onto `0144afb` (pack and ship lifecycle rewrite), after which the sim-pose counts differ (for example RANDOM 3P seed 9173 trolley-trolley 109 became 222 ticks); the qualitative findings and the zero trolley-rack / body-rack result did not change. Section 8 records what was fixed afterwards.
- Script: `node scripts/audit_trolley_collisions.js` (CommonJS, headless, seeded, same pattern as `scripts/sim_headless.js`).
- Labels: **[measured]** = produced by running the sim and the script. **[read]** = inferred from reading code (file:line given). **[emulated]** = a port of the renderer's interpolation run headlessly, not a browser run.

## 1. How to reproduce

```
node scripts/audit_trolley_collisions.js --strategy RANDOM --pickers 3 --seed 9173 --hours 4          # one run, text tables
node scripts/audit_trolley_collisions.js --strategy RANDOM --pickers 3 --seed 9173 --trace --trace-file trace.txt
node scripts/audit_trolley_collisions.js --matrix --jobs 4 --trace-stride 4                            # 12 runs: 2 seeds x 2 strategies x 3/6/8 pickers
node scripts/audit_trolley_collisions.js --matrix --json > audit.json                                   # machine-readable
node scripts/audit_trolley_collisions.js --selftest                                                    # geometry cross-check against rackClearance.js
node scripts/audit_trolley_collisions.js --verify-passive                                              # KPIs identical with and without the instrument
```

Instrument checks [measured]: the SAT and circle-vs-box code agrees with `rackClearance.js` on 20,000 random poses (max difference 2.5e-16); the KPIs of an instrumented 0.5 h run are identical to an un-instrumented run; `scripts/test_movement.js` still passes, and the audit reproduces its zero body-rack and zero trolley-rack counts. The script only reads fields that exist on `main` (`checkSim` / `checkMotionState` throw naming the missing field) and the only hooks are pass-through wrappers on `traffic.walk` and `traffic.tryStepPicker` that record the return value. It does not touch the pack/ship lifecycle fields.

Geometry used: body disc radius 0.28 m; trolley 1.20 x 0.66 m centred 1.02 m ahead of the picker; forklift order-picker rectangle 1.0 x 3.05 m centred 0.225 m ahead of the forklift; rack rectangles from both `buildRackFootprints(locs)` and the grid-derived `racksForGrid` (they differ by at most 5 mm; results are reported for both). Sampling is once per fixed tick (0.25 s), after `sim.step`, so a tick count times 0.25 is seconds of picker time.

## 2. Ranked defect list

Numbers are RANDOM, 3 pickers, seed 9173, 4 h (the screenshot configuration) unless a range over the 12-run matrix is quoted. All are sim-pose measurements unless marked.

| # | Defect | Where in code | Ticks / seconds | Worst case |
|---|---|---|---|---|
| 1 | **The trolley passes through its own picker whenever the picker turns back in an aisle.** The trolley centre slides along the aisle centre line while the heading rotates, so at 90 deg the centre lands on the picker. 144 of 154 in-aisle reversals do this. [measured] | `rackClearance.js:353-359` (candidate 1 = nominal x, z forced to `aisleMidZ`), reached because the rotated nominal pose overlaps a rack (`:342`); heading turns at 2.4 rad/s when the cart is slow and `narrowTurn` is set, `movement/index.js:108`; pose computed in `routeStep.js:17-32` | own-body overlap ticks inside the reversal turns: 511 in-aisle turns (128 s) plus 85 in turns that started at a mouth or corridor (21 s) = 596 of the 2,562 own-body ticks | 48.7 cm at tick sampling; 61.0 cm with 0.05 s interpolation sub-samples; matrix worst at tick sampling 56.8 cm (RANDOM 6P seed 9173), most ticks 5,568 (RANDOM 8P seed 1) |
| 2 | **Rendered frames put the trolley through rack corners even though the sim pose is clean.** Linear interpolation of position plus shortest-arc heading between two clean poses sweeps the box through a corner. Only in corridors and aisle mouths, travel phase. [emulated] | `Picking.js:439-468` (position lerp, `dh`/`dth` shortest arc, alpha from `_accum / FIXED_DT` at `:395`); the sim never checks the in-between poses | 71 / 164 / 106 picker-ticks at alpha 0.25 / 0.5 / 0.75 (corridor 61/138/92, aisle-mouth 10/26/14); 0 at alpha 1 | 46.7 cm at alpha 0.5 |
| 3 | **Same-direction pickers queue single-file even when there is room to pass.** The waits are rule-driven, not geometry-driven. [measured + read] | `following.js:44-68` (narrow aisle: convoy, never overtakes); `TrafficGrid.js:354-370` (cell reservation); `index.js:233,265` (`maxCartLane` 0.54, lateral 0 for a narrow cart) | 257.5 s = 0.70 % of active picker time (1.70 % of moving-phase time), 22 episodes; 256 s lane-blocked, of which 225.75 s in an aisle behind a picking leader; 159.5 s of it had >= 0.66 m free beside the leader: 47.25 s in ordinary two-sided aisles, 15 s in corridors, and 97 s in the one-sided outer aisles L:0 and L:16, which the grid treats as open floor on the rack-less side (L:16 to z = 37.1 m, L:0 to z = -31.7 m; props and rooms in the 3D scene were not checked, so treat the 97 s as unverified) | longest episode 77.25 s; matrix lane-blocked share 0.3 % to 3.7 %, longest 253.5 s (CLASS-BASED 6P seed 9173) |
| 4 | **The picker's body overlaps its own *parked* trolley.** Own-body overlap outside the reversal turns: 1,966 ticks (491 s), of which 1,672 ticks are with the trolley parked and the picker on foot (969 ticks standing at the pick position at an aisle mouth in `transfer`, 586 ticks walking to or from the trolley at a mouth, 117 in a corridor) and about 294 are a pushed trolley in turns under 150 deg. [measured] Mechanism for the parked case not traced: the parked pose and the pick standing position are chosen independently of each other (`parking.js`, `rackClearance.js:310-325`) and nothing keeps them apart [read, unverified]. | `rackClearance.js:310-325` (parked branch pushes clear of racks only) | 1,672 parked ticks = 418 s | 33.7 cm parked, 46.0 cm pushed outside reversals |
| 5 | **Trolley vs trolley is not modelled.** Overlaps are mostly in corridors and the packing area. [measured] | no trolley-trolley test in `computeTrolleyPose`; `TrafficGrid.js:350-371` reserves only narrow aisle cells, corridor and open cells are exempt (comment at `:352`); peers are body discs (`index.js:12`) | 109 ticks = 27 s, 25 episodes (corridor 63, packing 36, aisle-mouth 7, aisle 3); matrix up to 7,230 ticks | 91.9 cm (matrix 99.9 cm) |
| 6 | **A follower stopped behind a picking leader pokes its trolley nose into the leader's body.** The convoy stop gap is shorter than the trolley's reach. [measured + read] | `following.js:59` stop gap 1.65 m for a cart; trolley nose reach = 1.02 + 0.60 + 0.28 body radius = 1.90 m [read arithmetic] | trolley-body:other 1,155 ticks = 289 s; 943 ticks = 236 s are `follower-stop` with a transfer-phase victim | 18.9 cm for follower-stop, 56.7 cm for the other cases (moving, no block) |
| 7 | **Forklift vs picker and trolley inside an aisle.** A replenishment forklift drives to the pickup in the *source* location's aisle, but it only ever locks the *target* aisle, and only after the pickup. So the pickup aisle is never locked. [measured: 179 of 185 trolley ticks are tagged `to_pickup / in aisle, NO lock on it`; mechanism read] | `WarehouseSim.js:1515-1519` (pickup = source location), `:1537` (`fl.aisleId` = target aisle), `:1343-1351` (lock requested in `wait_aisle`, after the pickup, then `lockedAisles.add`), released at job end `:1258-1263`/`:1436`; `TrafficGrid.js:472-488` (`requestForkliftAisle`); `:316-321` blocks only picker entry | forklift-trolley 185 ticks = 46 s; forklift-body 186 ticks; four episodes of about 46 ticks each, mostly against pickers standing at a shelf (`transfer`, 164 ticks) | 101 cm vs trolley, 78 cm vs body; matrix up to 117.8 cm / 3,207 ticks |
| 8 | **Pose discontinuities.** Trolley heading jumps by more than the yaw limit in one tick; some reversals teleport the trolley; one heading overshoot of about 128 degrees at an aisle entry is visible in the D trace (one case, not counted by the script). [measured] | park/unpark transitions in `computeTrolleyPose` (`rackClearance.js:310-325`); candidate switching `:372-381` | trolley heading jumps 137 ticks (111 at park/unpark); 10 of 154 reversals have a heading teleport, 13 a position jump | 179.4 deg in one tick |
| 9 | **Person vs person is comparatively fine, but not zero.** Soft avoidance only, no hard constraint. [measured] | `movement/index.js:140-250` | 41 ticks = 10 s, 10 episodes (corridor 23, packing 18) | 52.3 cm; about 90 times fewer ticks than the trolley-involving classes together |
| 10 | **`dist/` served by `npm start` can be older than the source** (see section 5.3). [measured] | `package.json:7` (`start` = `node mock-server.js`), `mock-server.js:277-278`; `.gitignore:2` | in the main checkout `dist/app.js` was built 21:12, before the movement commits at 22:28 | not applicable |

Not found: any trolley-rack or body-rack overlap in the sim pose in any of the 12 runs (0 in every cell of A1 and in the summary table). In-aisle 180 deg reversals never sweep the trolley into a rack: 0 of 154 events have a swept overlap, with a minimum clearance of 1.7 cm (p10 4.8 cm). So the picture of a trolley swinging through the racks is not in the sim state; the likeliest sources of that picture are defect 2 (render interpolation in corridors and aisle mouths), defect 1 (the trolley sweeping through the picker, which reads as a violent swing), and a stale `dist/` (defect 10). That last link is [read], not verified in a browser.

Defect 1 in the screenshot trace (section 6): the picker stays at x = -6.96 (0.36 m of drift by the end) while the trolley centre moves from x = -5.94 to x = -8.34 (2.4 m) in 1.5 s. At t = 386.75 s the trolley centre is 0.23 m from the picker's centre, inside the 0.28 m body disc.

## 3. Reference run tables (RANDOM, 3 pickers, seed 9173, 4 h) [measured]

```
=== AUDIT RANDOM 3P 4PK 2FL seed=9173 4h realism=on ===
active picker-ticks 151159 (37789.75 s; moving-phase 14835.25 s); KPI 75.3 lines/h/picker, 41 trips
rack sets: locs=25 runs, grid-derived=25 runs, max edge diff 0.005 m, locs runs w/o grid match 0

A1. Sim-pose overlaps by location kind  (cell = overlap picker-ticks / worst depth cm)
| class              | total | episodes | worst cm |        aisle |   aisle-mouth |     corridor | open |     packing |
|:-------------------|------:|---------:|---------:|-------------:|--------------:|-------------:|-----:|------------:|
| trolley-rack:locs  |     0 |        0 |        0 |            0 |             0 |            0 |    0 |           0 |
| trolley-rack:grid  |     0 |        0 |        0 |            0 |             0 |            0 |    0 |           0 |
| body-rack:locs     |     0 |        0 |        0 |            0 |             0 |            0 |    0 |           0 |
| body-rack:grid     |     0 |        0 |        0 |            0 |             0 |            0 |    0 |           0 |
| trolley-trolley    |   109 |       25 |   91.919 |   3 / 35.731 |    7 / 77.609 |  63 / 91.919 |    0 |  36 / 85.09 |
| trolley-body:other |  1155 |       43 |   56.682 | 931 / 18.921 |     1 / 2.968 | 192 / 53.256 |    0 | 31 / 56.682 |
| trolley-body:self  |  2562 |      500 |   48.656 | 505 / 48.656 | 1625 / 45.309 | 432 / 46.016 |    0 |           0 |
| body-body          |    41 |       10 |   52.307 |            0 |             0 |  23 / 51.596 |    0 | 18 / 52.307 |
| forklift-trolley   |   185 |        4 |  100.997 | 168 / 27.851 |    6 / 76.297 | 11 / 100.997 |    0 |           0 |
| forklift-body      |   186 |        4 |   77.995 | 173 / 77.995 |    8 / 77.872 |   5 / 50.534 |    0 |           0 |

A2. Sim-pose overlaps by picker phase (ticks / worst cm), owner = first object (trolley owner)
| class              |        travel |     transfer | queue_unload |     unload |  to_staging | setup |
|:-------------------|--------------:|-------------:|-------------:|-----------:|------------:|------:|
| trolley-rack:locs  |             0 |            0 |            0 |          0 |           0 |     0 |
| trolley-rack:grid  |             0 |            0 |            0 |          0 |           0 |     0 |
| body-rack:locs     |             0 |            0 |            0 |          0 |           0 |     0 |
| body-rack:grid     |             0 |            0 |            0 |          0 |           0 |     0 |
| trolley-trolley    |   77 / 91.919 |   6 / 77.609 |   6 / 42.542 |  8 / 85.09 | 12 / 51.478 |     0 |
| trolley-body:other | 1130 / 53.256 |            0 |   6 / 42.993 | 5 / 56.682 | 14 / 47.743 |     0 |
| trolley-body:self  | 1593 / 48.656 | 969 / 32.845 |            0 |          0 |           0 |     0 |
| body-body          |   32 / 52.307 |            0 |   6 / 52.307 |          0 |  3 / 38.686 |     0 |
| forklift-trolley   |  21 / 100.997 | 164 / 27.851 |            0 |          0 |           0 |     0 |
| forklift-body      |   21 / 77.995 | 165 / 77.995 |            0 |          0 |           0 |     0 |

A3. Sim-pose overlaps by pose source (sim-fresh = recomputed this tick, sim-stale = last walk pose reused, fallback-* = renderer's no-sim-pose branches)
| class              |     sim-fresh |    sim-stale | fallback-park | fallback-nominal |
|:-------------------|--------------:|-------------:|--------------:|-----------------:|
| trolley-rack:locs  |             0 |            0 |             0 |                0 |
| trolley-rack:grid  |             0 |            0 |             0 |                0 |
| body-rack:locs     |             0 |            0 |             0 |                0 |
| body-rack:grid     |             0 |            0 |             0 |                0 |
| trolley-trolley    |   95 / 91.919 |   14 / 85.09 |             0 |                0 |
| trolley-body:other | 1150 / 53.256 |   5 / 56.682 |             0 |                0 |
| trolley-body:self  | 1593 / 48.656 | 969 / 32.845 |             0 |                0 |
| body-body          |   40 / 52.307 |   1 / 52.307 |             0 |                0 |
| forklift-trolley   |  20 / 100.997 | 165 / 27.851 |             0 |                0 |
| forklift-body      |   20 / 77.995 | 166 / 77.995 |             0 |                0 |

A4. trolley-vs-other-body overlaps split by owner's blocking mechanism and victim's phase (ticks / worst cm)
| owner mechanism | victim phase                         | ticks / worst cm |
|:-------------------------------------------------------|-----------------:|
| owner follower-stop (following.js) -> victim transfer  |     943 / 18.921 |
| owner no block (speed limit) -> victim travel          |     123 / 53.256 |
| owner no block (speed limit) -> victim transfer        |      46 / 17.408 |
| owner follower-stop (following.js) -> victim travel    |      19 / 18.921 |
| owner no block (speed limit) -> victim to_staging      |       9 / 56.682 |
| owner no block (speed limit) -> victim queue_unload    |       6 / 42.993 |
| owner no block (speed limit) -> victim unload          |       4 / 44.778 |
| owner give-way refuge (routeStep) -> victim to_staging |       4 / 28.181 |
| owner give-way refuge (routeStep) -> victim travel     |        1 / 6.406 |
  trolley-trolley by cause: no block + no block 94/91.919cm; give-way refuge + no block 8/81.843cm; no block + give-way refuge 7/77.609cm
  body-body by cause: no block + no block 35/52.307cm; give-way refuge + no block 6/32.082cm
  forklift-body by cause: to_pickup / in aisle, NO lock on it 182/77.995cm; to_drop / corridor 4/50.534cm
  forklift-trolley by cause: to_pickup / in aisle, NO lock on it 179/100.997cm; to_drop / corridor 6/91.88cm
  own trolley through own body: trolley parked (picker on foot) / travel / aisle-mouth 586 ticks / 33.725 cm; trolley parked (picker on foot) / travel / corridor 117 ticks / 30.031 cm; trolley pushed / travel / aisle 505 ticks / 48.656 cm; trolley pushed / travel / corridor 315 ticks / 46.016 cm; trolley pushed / travel / aisle-mouth 70 ticks / 45.309 cm; trolley parked (picker on foot) / transfer / aisle-mouth 969 ticks / 32.845 cm

A5. Renderer emulation (Picking.syncFromSim port; NOT a browser run)
  alpha=1 vs sim pose: 0 ticks >5 cm, 0 ticks >5 deg (max 0 m / 0 deg) of 151159
| frame               | trolley-rack(locs) ticks/worst cm | body-rack(locs) | trolley-body:self | trolley-trolley | trolley-body:other |   body-body |
|:--------------------|----------------------------------:|----------------:|------------------:|----------------:|-------------------:|------------:|
| sim (alpha=1)       |                                 0 |               0 |     2562 / 48.656 |    109 / 91.919 |      1155 / 56.682 | 41 / 52.307 |
| rendered alpha=0.25 |                        71 / 39.54 |               0 |     2839 / 60.977 |    109 / 93.253 |      1155 / 55.309 | 40 / 54.001 |
| rendered alpha=0.5  |                      164 / 46.698 |               0 |         2770 / 61 |    114 / 93.259 |      1158 / 59.224 | 35 / 52.307 |
| rendered alpha=0.75 |                       106 / 23.78 |               0 |     2742 / 52.884 |    107 / 93.264 |      1150 / 59.221 | 37 / 52.307 |
  rendered alpha=0.25 trolley-rack overlaps by kind: corridor 61/39.54cm, aisle-mouth 10/35.051cm; by phase: travel 71; by src: sim-fresh 71
  rendered alpha=0.5 trolley-rack overlaps by kind: corridor 138/46.698cm, aisle-mouth 26/42.657cm; by phase: travel 164; by src: sim-fresh 164
  rendered alpha=0.75 trolley-rack overlaps by kind: corridor 92/23.78cm, aisle-mouth 14/22.508cm; by phase: travel 106; by src: sim-fresh 106
  unparked trolley vs picker (tick instants, 142472 picker-ticks): centre distance off 1.02 m by >5 cm: 1602, by >25 cm: 671; heading differs from picker by >5 deg: 4186, >30 deg: 1994, >90 deg: 1942
    offset>5cm top (kind/phase/src): corridor/travel/sim-fresh=768, aisle/travel/sim-fresh=557, aisle-mouth/travel/sim-fresh=181, packing/travel/sim-fresh=89, open/travel/sim-fresh=7
    offset>5cm by blocking mechanism: no block=1063, aisle entry rule=539
    heading>30deg top: packing/unload/sim-stale=1742, open/unload/sim-stale=208, corridor/travel/sim-fresh=36, aisle-mouth/travel/sim-fresh=8
  trolley heading jumps > yaw limit per tick: 137 (park/unpark transitions 111, same park state 26; worst 179.433 deg; by kind corridor=96, aisle-mouth=41)
  picker heading jumps > yaw limit per tick: 70 (worst 129.352 deg; by kind packing=68, open=2; by phase to_staging=41, unload=29)

B. 180-degree reversals (net heading change >= 150 deg inside one turn)
  reversals by location kind: {"aisle":154,"packing":14,"aisle-mouth":26,"corridor":49}
| metric                                                                                            |                                                                                                                   in-aisle reversals |
|:--------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------:|
| count                                                                                             |                                                                                                                                  154 |
| duration s p50 / p90 / max                                                                        |                                                                                                                    1.5 / 3.25 / 5.25 |
| events whose swept trolley area overlaps racks                                                    |                                                                                                                                    0 |
| worst swept penetration cm                                                                        |                                                                                                                                    0 |
| total / max swept overlap area m2                                                                 |                                                                                                                                0 / 0 |
| min clearance cm (min / p10 / p50)                                                                |                                                                                                                1.736 / 4.842 / 5.179 |
| events with trolley passing through own body                                                      |                                                                                                                                  144 |
| sim-pose own-body overlap ticks inside in-aisle reversal turns / inside other-kind reversal turns |                                                                                                                             511 / 85 |
| worst own-body overlap cm                                                                         |                                                                                                                               60.995 |
| dominant rotation mode (events)                                                                   |                                                                          {"slide(centre moves, offset!=1.02)":126,"about-picker":28} |
| rotation-mode ticks                                                                               | {"about-picker":415,"about-own-centre":7,"slide(centre moves, offset!=1.02)":553,"no-rotation":180,"teleport(heading>yaw limit)":10} |
| events with heading teleport / position jump                                                      |                                                                                                                              10 / 13 |
| events with parked-trolley ticks / stale-pose ticks                                               |                                                                                                                              10 / 15 |

C. Same-direction waiting (< 0.15 m/s, leader <= 3 m ahead heading the same way; picker-seconds)
  ALL: 257.5 s = 0.70 % of active picker time, 1.70 % of moving-phase (travel/queue/return) time; overtakes {"corridor":11,"open":4,"aisle":0}
  lane-blocked (following.js / cell reservation / speed limit behind leader): 256.25 s = 0.70 % of active time;  lock/refuge (aisle or forklift lock, give-way pocket, backoff): 1.25 s = 0.00 %

C-lane-blocked. by location kind | leader activity
| location kind / leader activity | seconds |
|:--------------------------------|--------:|
| aisle / picking at shelf        |  225.75 |
| corridor / picking at shelf     |   17.25 |
| corridor / moving               |       7 |
| aisle / moving                  |       3 |
| aisle / queued itself           |    2.25 |
| corridor / queued itself        |    0.75 |
| packing / moving                |    0.25 |
| blocking mechanism (follower) | seconds |
|:------------------------------|--------:|
| follower-stop (following.js)  |   240.5 |
| no block (speed limit)        |   15.75 |
| kind     | wait s | passable: person (sim band) | person+trolley (sim band) | person (phys band) | person+trolley (phys band) |
|:---------|-------:|----------------------------:|--------------------------:|-------------------:|---------------------------:|
| corridor |     25 |                          15 |                     14.75 |              15.25 |                      14.75 |
| aisle    |    231 |                      144.25 |                    144.25 |             144.25 |                     144.25 |
| packing  |   0.25 |                        0.25 |                      0.25 |               0.25 |                       0.25 |
| kind / free lateral width beside leader+trolley (sim band) | seconds |
|:-----------------------------------------------------------|--------:|
| aisle / 0.40-0.56                                          |   86.75 |
| aisle / >=0.76                                             |   47.25 |
| aisle / one-sided outer aisle                              |      97 |
| corridor / 0.40-0.56                                       |    7.25 |
| corridor / 0.56-0.66                                       |    0.25 |
| corridor / 0.66-0.76                                       |    0.25 |
| corridor / <0.40                                           |     2.5 |
| corridor / >=0.76                                          |    0.75 |
| corridor / one-sided outer aisle                           |    12.5 |
| corridor / unbounded (open floor / crossing)               |     1.5 |
| packing / unbounded (open floor / crossing)                |    0.25 |
  free width quantiles (m): p10 0.407, p50 1.168, p90 9.99; thresholds: person 0.66 m, person+trolley 0.76 m
  episodes: n=22, mean 11.648 s, p50 0.5, p90 47.25, max 77.25; counts {"<=1s":14,"1-3s":0,"3-10s":2,"10-30s":3,">30s":3}; seconds {"<=1s":6.5,"1-3s":0,"3-10s":12.25,"10-30s":43.25,">30s":194.25}

C-lock/refuge. by location kind | leader activity
| location kind / leader activity | seconds |
|:--------------------------------|--------:|
| aisle-mouth / moving            |    0.75 |
| packing / moving                |     0.5 |
| blocking mechanism (follower)  | seconds |
|:-------------------------------|--------:|
| aisle entry rule (TrafficGrid) |    1.25 |
| kind        | wait s | passable: person (sim band) | person+trolley (sim band) | person (phys band) | person+trolley (phys band) |
|:------------|-------:|----------------------------:|--------------------------:|-------------------:|---------------------------:|
| packing     |    0.5 |                         0.5 |                       0.5 |                0.5 |                        0.5 |
| aisle-mouth |   0.75 |                           0 |                         0 |                  0 |                          0 |
| kind / free lateral width beside leader+trolley (sim band) | seconds |
|:-----------------------------------------------------------|--------:|
| aisle-mouth / 0.40-0.56                                    |    0.75 |
| packing / one-sided outer aisle                            |     0.5 |
  free width quantiles (m): p10 0.403, p50 0.413, p90 9.99; thresholds: person 0.66 m, person+trolley 0.76 m
  episodes: n=3, mean 0.417 s, p50 0.5, p90 0.5, max 0.5; counts {"<=1s":3,"1-3s":0,"3-10s":0,"10-30s":0,">30s":0}; seconds {"<=1s":1.25,"1-3s":0,"3-10s":0,"10-30s":0,">30s":0}

D. Trace anchors
  first single-file moment: P1+P3 in CC (corridor), gap 3.79 m at t=86.25s
  screenshot state (P1 wave 33168, stop 7): t=386s kind=aisle phase=travel stops=8
  first single-file moment while P1 at stop 7: P2+P3 in L:16 (aisle), gap 5.97 m at t=387s
  first same-direction wait >= 10 s: t=342.5s P3 behind P2 (corridor; leader picking at shelf; follower-stop (following.js))
```

Reading notes:
- A1 is the sim pose. `trolley-body:self` is the picker's own trolley against the picker's own body. `trolley-body:other` is a trolley against a different picker.
- A4 splits the trolley-vs-other-body ticks by the owner's blocking mechanism (read from the wrapped `walk` / `tryStepPicker` return values) and the victim's phase.
- A5 `unparked trolley vs picker` shows how often the trolley is not 1.02 m ahead of the picker: 1,602 ticks off by more than 5 cm, 671 by more than 25 cm.
- A4 own-body line: split by trolley state, picker phase and location. `trolley pushed / travel / aisle` (505 ticks) is almost the same as the 511 own-body ticks that B finds inside in-aisle reversal turns, so in aisles the own-body overlap is the reversal slide.
- B: `slide(centre moves, offset!=1.02)` is defect 1. `about-picker` is the intended pivot.
- C passability uses the free lateral width beside the leader plus its trolley: a person needs 0.66 m (0.56 m body plus 5 cm each side), a person pushing a 0.66 m trolley needs 0.76 m. `one-sided outer aisle` means aisle 0 or 16, which has a rack face on one side only, so there is no second wall to pass against.

## 4. All 12 runs, one row each [measured]

Cells are `overlap ticks / worst depth in cm`. Waiting columns are in picker-seconds and as a share of active picker time.

| strategy    | P | seed | trolley-rack (locs) | body-rack (locs) | trolley-rack (grid) | trolley-trolley | trolley-body other | trolley-body self |   body-body |   FL-trolley |     FL-body | in-aisle reversals | swept-overlap ev/worst cm | ev thru own body | ev w/ heading teleport | all wait s | all wait share | lane-blocked s | lane share |                lane episodes | lane passable s (person / +trolley) |
|:------------|--:|-----:|--------------------:|-----------------:|--------------------:|----------------:|-------------------:|------------------:|------------:|-------------:|------------:|-------------------:|--------------------------:|-----------------:|-----------------------:|-----------:|---------------:|---------------:|-----------:|-----------------------------:|------------------------------------:|
| CLASS-BASED | 3 |    1 |                   0 |                0 |                   0 |      904/75.011 |        5405/60.833 |       1487/48.116 |   53/42.354 |   144/79.045 |   19/73.448 |                 94 |                       0/0 |               81 |                      7 |     1318.5 |          4.00% |         705.75 |      2.10% |   41 (p50 0.5s, max 196.25s) |                                 4/4 |
| CLASS-BASED | 6 |    1 |                   0 |                0 |                   0 |       3641/95.4 |        8010/60.743 |       3109/50.659 |  249/55.373 | 2073/109.048 |  354/77.461 |                155 |                       0/0 |              139 |                     18 |       1570 |          2.90% |        1007.75 |      1.80% |   81 (p50 0.75s, max 224.5s) |                          173/172.75 |
| CLASS-BASED | 8 |    1 |                   0 |                0 |                   0 |     7230/91.563 |       16533/60.983 |       3624/52.404 |  786/55.016 | 3207/114.851 |     2545/78 |                167 |                       0/0 |              148 |                     23 |       4138 |          6.40% |           2314 |      3.60% | 125 (p50 0.75s, max 216.75s) |                       346.25/346.25 |
| CLASS-BASED | 3 | 9173 |                   0 |                0 |                   0 |      324/88.669 |        2432/60.326 |       1420/47.492 |   30/55.389 |  671/115.464 |   47/53.858 |                129 |                       0/0 |              115 |                     14 |      556.5 |          1.60% |            518 |      1.50% |      41 (p50 4.25s, max 65s) |                            1.75/1.5 |
| CLASS-BASED | 6 | 9173 |                   0 |                0 |                   0 |     4979/95.285 |           13826/61 |       2312/53.764 |  298/55.597 |  846/117.827 |  517/77.954 |                192 |                  1/12.227 |              180 |                     18 |       3125 |          5.20% |         2178.5 |      3.70% |     143 (p50 1s, max 253.5s) |                       323.25/321.75 |
| CLASS-BASED | 8 | 9173 |                   0 |                0 |                   0 |      6790/98.33 |       15808/60.982 |        4046/54.94 |  903/55.434 | 1865/114.344 |  337/77.983 |                254 |                       0/0 |              233 |                     28 |       3972 |          5.10% |           2303 |      3.00% |       183 (p50 1s, max 120s) |                        561.25/560.5 |
| RANDOM      | 3 |    1 |                   0 |                0 |                   0 |      605/83.573 |        1166/60.395 |       1841/47.811 |   58/50.446 |   205/103.22 |  155/77.976 |                168 |                       0/0 |              154 |                     17 |      247.5 |          0.70% |            130 |      0.30% |    30 (p50 0.5s, max 25.75s) |                               28/28 |
| RANDOM      | 6 |    1 |                   0 |                0 |                   0 |     7050/99.902 |            9752/61 |       3372/53.412 |  563/55.651 | 1437/114.154 |  547/77.984 |                268 |                       0/0 |              247 |                     25 |     2335.5 |          3.10% |         769.75 |      1.00% |   94 (p50 0.5s, max 226.75s) |                        303.5/303.25 |
| RANDOM      | 8 |    1 |                   0 |                0 |                   0 |     7039/97.977 |           12690/61 |       5568/53.822 | 1442/55.181 | 1814/115.469 |  511/77.986 |                330 |                       0/0 |              295 |                     29 |    2586.75 |          2.50% |        1494.25 |      1.50% |  170 (p50 0.5s, max 149.75s) |                        498.5/497.75 |
| RANDOM      | 3 | 9173 |                   0 |                0 |                   0 |      109/91.919 |        1155/56.682 |       2562/48.656 |   41/52.307 |  185/100.997 |  186/77.995 |                154 |                       0/0 |              144 |                     10 |      257.5 |          0.70% |         256.25 |      0.70% |    22 (p50 0.5s, max 77.25s) |                        159.5/159.25 |
| RANDOM      | 6 | 9173 |                   0 |                0 |                   0 |      2852/98.21 |            7565/61 |        4689/56.83 | 1079/55.728 |  562/113.189 |  416/77.988 |                255 |                       0/0 |              242 |                     18 |     1761.5 |          2.30% |          871.5 |      1.20% |    88 (p50 0.75s, max 97.5s) |                       377.25/377.25 |
| RANDOM      | 8 | 9173 |                   0 |                0 |                   0 |     3127/95.579 |       11970/60.943 |       5316/53.694 |    410/54.5 | 1541/116.085 | 1147/77.999 |                326 |                       0/0 |              294 |                     23 |     2824.5 |          2.80% |        2047.75 |      2.00% |    154 (p50 0.75s, max 156s) |                         747.5/747.5 |

## 5. Code-reading answers [read]

### 5.1 Which checks stop a trolley entering a rack, another trolley or a person, and where are they skipped?

| Pair | What checks it | Where it is skipped or weak |
|---|---|---|
| trolley vs rack | `computeTrolleyPose` tests the 1.20 x 0.66 m box (plus 1.5 cm margin) against every rack and tries candidate poses, then an SAT push-out: `rackClearance.js:308-401` (test `:342`, candidates `:353-381`, fallback `:384`). Called from `finalizeStep`, `routeStep.js:17-32`. Parked trolleys get the push-out only, `:310-325`. | Only the sim pose is checked. The renderer's interpolated frames are not (defect 2). The pose is computed from the proposed step (`result.nx/nz`) before `tryStepPicker` allows or denies it (`WarehouseSim.js:2060` then `:2088`), so a denied step still leaves a trolley pose built for the position the picker did not reach. |
| body vs rack | `resolveBodyRackClearance`, `routeStep.js:18`. | None found; 0 overlaps measured. |
| trolley vs trolley | Nothing in the pose code. Narrow aisle cells are reserved one owner at a time, `TrafficGrid.js:350-371` and the commit at `:372-396`. | Corridor and open cells are exempt (comment at `:352`); pickers on foot skip the reservation (`hasTrolley` false). Peers handed to `Movement.step` are body discs, so a trolley never appears as an obstacle to another picker (`routeStep.js:160` adds only the picker's own parked trolley, and only for pickers on foot). |
| trolley vs person | Nothing in the pose code. The convoy stop gap, `following.js:59` (1.65 m for a cart, 1.05 m on foot), and the body-to-body separation `SEPARATION = 2 x 0.28 + PERSONAL_SPACE`, `index.js:12`, applied at `:247` (cart gap 2.05 m when following a slower leader). | The trolley's reach is 1.90 m from the picker's centre to the nose edge and the body disc extends 0.28 m beyond the leader's centre, so a stopped follower at 1.65 m overlaps the leader by about 0.25 m (defect 6). Sideways and moving encounters have no trolley term at all. |
| person vs person | Soft lateral avoidance and speed limiting, `index.js:140-250`; the narrow-aisle convoy `following.js:44-68`. | No hard constraint; 41 overlap ticks measured. |
| forklift vs picker | `TrafficGrid.js:316-321` stops a picker entering an aisle that a forklift holds or is waiting for. `requestForkliftAisle` (`:472-488`) refuses a forklift while any picker is in the aisle. | The forklift requests the lock only in `wait_aisle` for its destination aisle (`WarehouseSim.js:1343-1351`), after the pickup, and the pickup is in the source location's aisle (`:1515-1519`). While driving to and working at the pickup it is in an aisle with no lock (defect 7). `verifyInvariants` (`TrafficGrid.js:797-800`) checks only lock-holders, so it cannot see this. |

### 5.2 What makes pickers single-file, and what would have to change to pass?

What forces single file [read]:
1. `following.js:44-68`: for a narrow-aisle cart behind any non-parked peer within 4.5 m and within 0.35 m laterally, the follower is limited to convoy speed or stops at 1.65 m. The overtake branch (`:72-121`) is only reached when `!a.narrow`.
2. `TrafficGrid.js:354-370`: one owner per 1.5 m aisle cell, so a second trolley is refused with `queued behind <id>`. `:331-338`: an aisle with pickers inside admits only a same-direction traverse follower.
3. `routeStep.js:113-140` aligns everyone to `aisleMidZ`, and `rackClearance.js:357` puts the trolley on that line too. Everybody is on the same centre line by construction.
4. `index.js:233` caps the cart's lateral offset at 0.54 m in a narrow cell and `:265` sets lateral movement to zero for a narrow cart.

Measured geometry [measured, section C]: with the leader's trolley centred, the free width on each side is about 0.41 m (the `aisle / 0.40-0.56` bucket, 86.75 s), which is less than a person (0.56 m). Only 47.25 s of aisle waiting had at least 0.76 m free beside the leader, plus 97 s in the one-sided outer aisles 0 and 16 where there is no opposite rack face (the grid treats that side as open floor; the 3D scene's props and rooms were not checked, so those 97 s are unverified).

To allow a pass in a 1.47 m aisle (clear width 1.472 m, `rackClearance.js:355-356`):
- A person walking alone (0.56 m) can pass a centred stationary trolley only if it is allowed to leave the centre line: 0.41 m each side is too narrow, so the leader's trolley would first have to park against one rack face. That frees about 0.81 m, enough for a person (0.66 m with margin) and just short of enough for a person with a trolley (0.76 m).
- Two pickers who both push trolleys leave 1.472 - 2 x 0.66 = 0.15 m in total, so a pass between two trolleys is a model decision (the passer would have to leave or turn its trolley), not a tuning one.
- Code that would have to change: the narrow branch of `following.js:44` (allow the overtake path when the leader is stopped and the free width is at least a threshold); `maxCartLane` and the zeroed lateral at `index.js:233,265`; the cell reservation at `TrafficGrid.js:354-370` (reserve per lane or per footprint, not per cell); `aisleMidZ` alignment at `routeStep.js:113-140` and candidate 1 at `rackClearance.js:357` (they re-centre the pair); and, necessarily, a trolley-vs-trolley and trolley-vs-person check, because once cell exclusion goes the only protection left is geometric.

To allow a pass in a corridor:
- The overtake branch already exists (`following.js:72-121`, lane up to 0.82 m, 1.25 m in the open) and was used 11 times in a corridor and 4 in the open in this run. Corridor waiting is small: 25 s of the 257 s, of which 15 s had room by width.
- What limits it: `!b.parked` and `!a.queue` in the guard at `:72`; the lateral clamp `corridorSafeXBounds`, `rackClearance.js:142-158` (usable half width 0.87 m minus a 0.38 m pad at rack ends), applied at `routeStep.js:168-171`, which squeezes the overtaking lane near rack ends; and the exemption of corridor cells from reservation, which means passing works but trolley-trolley overlap (defect 5) is not prevented.

### 5.3 Can `dist/` served by `npm start` be stale, and how do I tell?

Yes. `npm start` runs `node mock-server.js` (`package.json:7`), which serves `dist/` as static files (`mock-server.js:277-278`). `dist/` is ignored by git (`.gitignore:2`) and is produced only by `npm run build` (webpack, `package.json:6`, output `dist/app.js`, `webpack.config.js:7-9`) or `npm run dev` (`package.json:9`, build then start). Neither `npm start` nor a commit or checkout rebuilds it. A fresh worktree has no `dist/` at all (this one has none).

How to tell [measured in the main checkout, `C:/Users/sdlab/Drive/codebase/WMS/3d-warehouse-simulator`]:
- Compare times: `dist/app.js` was last built 2026-12-14 21:12:24, the movement commits `5f6944b` and `64ff8c5` are dated 22:28:43 and 22:28:44.
- Look for names that webpack keeps (property names are not mangled): `grep -o overtakeId dist/app.js | wc -l` and `grep -o blockedByStopped dist/app.js | wc -l` both return 0, while `src/core/sim/movement/following.js` contains them. `narrowTurn`, `aisleMidZ`, `corridorSafeXBounds` and `holdForPick` are present, so the bundle is the movement code from before the convoy and overtake commit.
- Rebuild with `npm run build` (or use `npm run dev`) and re-check.

Consequence [read]: anything the user saw in the browser from that `dist/` ran the older movement code. This audit measures the current source. If the browser was serving the older bundle, the same-direction behaviour in the screenshot is not produced by `following.js` at all.

## 6. D: the screenshot case [measured]

Configuration: RANDOM, 3 pickers, seed 9173, P1 at stop 7 of 8 of wave 33168. The state is first reached at t = 386 s (P1 in an aisle, `travel`, 8 stops). The first single-file moment while P1 is at stop 7 is P2 + P3 in aisle L:16 (gap 5.97 m) at t = 387 s. The window is 60.25 s, 241 ticks, one row per tick; runs of identical rows are collapsed to one line with a count (no data is dropped).

Columns per picker: `id phase kind | body x z heading | trolley x z heading (P = parked) | speed | stop cursor | blocked reason <mechanism when v < 0.15>`. Heading is in world degrees (0 = +x, 90 = +z). The trolley sits 1.02 m ahead of the picker when everything is normal.

What the trace shows:
- t = 357.00-368.00: P3 waits 1.73 m behind P2, who is picking in L:16 (`queued behind P2 <follower-stop (following.js)>`, speed 0). It resumes at t = 368.25, 0.5 s after P2's phase changes to `travel`. The wait is at least 11 s (it began before the window opens). This is the stop gap at `following.js:59`.
- t = 386.00-387.50: P1 turns back at stop 7 in L:13. The body stays at x = -6.96, z = 15.72 until t = 386.75 s (0.36 m of drift by t = 387.50) while the heading goes 0, -34, -69, -103, -138, -172, 180 degrees (about 35 degrees per tick = 2.4 rad/s, `index.js:108`). The trolley centre goes from x = -5.94 to -6.12, -6.59, -7.19, -7.75, -8.13, -8.34, i.e. 1.02 m ahead, then 0.84, 0.37 and 0.23 m from the picker's centre at t = 386.75 (inside the 0.28 m body disc), then 0.75 m, and 1.02 m again once the trolley has swung round behind the picker. No rack is touched; the clearance holds. This is defect 1.
- t = 388.00-390.25: P3 stops at x = -14.54 at its own stop 7, 5.0 m behind P2, who is picking at x = -9.54. This is the first-single-file moment, but P3 is picking, not waiting.
- t = 410.25-413.25: P1 enters L:16 from the corridor. Its heading goes 92, 74, 54, 33, 12, -22, -57, -91, -125 degrees, overshooting the aisle direction (about 3 degrees) by roughly 128 degrees, then comes back through -105, -70, -36, -2 to 3 by t = 413.25 while it barely moves. The trolley centre is 0.61 m (t = 411.75) and 0.34 m (t = 412.75) from the picker's centre. The cause of the overshoot was not investigated; it is a candidate for the pose-discontinuity item (defect 8).

```
# SCREENSHOT CASE: first single-file moment while P1 is at stop 7/8 of wave 33168 - P2+P3 in L:16 (aisle), gap 5.97 m  (trigger tick 1548, window 241 ticks = 60.3 s)
# per picker: id phase kind | body x z heading(deg, world, +x=0 +z=90) | trolley x z heading(deg) [P=parked] | v m/s | cursor | blockedReason / mechanism
t=357.00  P1 transf aisle | -12.12 15.72 -0 | -11.10 15.72 -0  | 0.00 | s5 | -  ||  P2 transf aisle | -18.22 24.72 -0 | -17.20 24.71 -0  | 0.00 | s6 | -  ||  P3 travel aisle | -19.95 24.69 0 | -18.92 24.70 0  | 0.00 | s6 | queued behind P2 <follower-stop (following.js)>
          ... 36 further ticks identical to the row above, through t=366.00
t=366.25  P1 travel aisle | -12.12 15.72 -0 | -11.10 15.72 -0  | 0.00 | s6 | -  ||  P2 transf aisle | -18.22 24.72 -0 | -17.20 24.71 -0  | 0.00 | s6 | -  ||  P3 travel aisle | -19.95 24.69 0 | -18.92 24.70 0  | 0.00 | s6 | queued behind P2 <follower-stop (following.js)>
t=366.50  P1 travel aisle | -12.05 15.72 -0 | -11.03 15.72 -0  | 0.31 | s6 | -  ||  P2 transf aisle | -18.22 24.72 -0 | -17.20 24.71 -0  | 0.00 | s6 | -  ||  P3 travel aisle | -19.95 24.69 0 | -18.92 24.70 0  | 0.00 | s6 | queued behind P2 <follower-stop (following.js)>
t=366.75  P1 travel aisle | -11.89 15.72 -0 | -10.87 15.72 -0  | 0.62 | s6 | -  ||  P2 transf aisle | -18.22 24.72 -0 | -17.20 24.71 -0  | 0.00 | s6 | -  ||  P3 travel aisle | -19.95 24.69 0 | -18.92 24.70 0  | 0.00 | s6 | queued behind P2 <follower-stop (following.js)>
t=367.00  P1 travel aisle | -11.66 15.72 -0 | -10.64 15.72 -0  | 0.94 | s6 | -  ||  P2 transf aisle | -18.22 24.72 -0 | -17.20 24.71 -0  | 0.00 | s6 | -  ||  P3 travel aisle | -19.95 24.69 0 | -18.92 24.70 0  | 0.00 | s6 | queued behind P2 <follower-stop (following.js)>
t=367.25  P1 travel aisle | -11.38 15.72 -0 | -10.36 15.72 -0  | 1.09 | s6 | -  ||  P2 transf aisle | -18.22 24.72 -0 | -17.20 24.71 -0  | 0.00 | s6 | -  ||  P3 travel aisle | -19.95 24.69 0 | -18.92 24.70 0  | 0.00 | s6 | queued behind P2 <follower-stop (following.js)>
t=367.50  P1 travel aisle | -11.11 15.72 -0 | -10.09 15.72 -0  | 1.09 | s6 | -  ||  P2 transf aisle | -18.22 24.72 -0 | -17.20 24.71 -0  | 0.00 | s6 | -  ||  P3 travel aisle | -19.95 24.69 0 | -18.92 24.70 0  | 0.00 | s6 | queued behind P2 <follower-stop (following.js)>
t=367.75  P1 travel aisle | -10.84 15.72 -0 | -9.82 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -18.22 24.72 -0 | -17.20 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -19.95 24.69 0 | -18.92 24.70 0  | 0.00 | s6 | queued behind P2 <follower-stop (following.js)>
t=368.00  P1 travel aisle | -10.57 15.72 -0 | -9.55 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -18.15 24.72 -0 | -17.13 24.72 -0  | 0.31 | s7 | -  ||  P3 travel aisle | -19.95 24.69 0 | -18.92 24.70 0  | 0.00 | s6 | queued behind P2 <follower-stop (following.js)>
t=368.25  P1 travel aisle | -10.30 15.72 -0 | -9.28 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -17.99 24.72 -0 | -16.97 24.72 -0  | 0.63 | s7 | -  ||  P3 travel aisle | -19.93 24.69 0 | -18.91 24.70 0  | 0.08 | s6 | -
t=368.50  P1 travel aisle | -10.02 15.72 -0 | -9.00 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -17.76 24.72 -0 | -16.74 24.72 -0  | 0.92 | s7 | -  ||  P3 travel aisle | -19.84 24.69 0 | -18.82 24.70 0  | 0.39 | s6 | -
t=368.75  P1 travel aisle | -9.75 15.72 -0 | -8.73 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -17.53 24.72 -0 | -16.51 24.72 -0  | 0.92 | s7 | -  ||  P3 travel aisle | -19.66 24.70 0 | -18.64 24.70 0  | 0.70 | s6 | -
t=369.00  P1 travel aisle | -9.48 15.72 -0 | -8.46 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -17.30 24.72 -0 | -16.28 24.72 -0  | 0.92 | s7 | -  ||  P3 travel aisle | -19.47 24.70 0 | -18.45 24.70 0  | 0.75 | s6 | -
t=369.25  P1 travel aisle | -9.21 15.72 -0 | -8.19 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -17.07 24.72 -0 | -16.05 24.72 -0  | 0.92 | s7 | -  ||  P3 travel aisle | -19.28 24.70 0 | -18.26 24.71 0  | 0.78 | s6 | -
t=369.50  P1 travel aisle | -8.94 15.72 -0 | -7.92 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -16.82 24.72 -0 | -15.80 24.72 -0  | 0.98 | s7 | -  ||  P3 travel aisle | -19.06 24.70 0 | -18.04 24.71 0  | 0.87 | s6 | -
t=369.75  P1 travel aisle | -8.66 15.72 -0 | -7.64 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -16.58 24.72 -0 | -15.56 24.72 -0  | 0.98 | s7 | -  ||  P3 travel aisle | -18.83 24.70 0 | -17.81 24.71 0  | 0.93 | s6 | -
t=370.00  P1 travel aisle | -8.39 15.72 -0 | -7.37 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -16.33 24.72 -0 | -15.31 24.72 -0  | 0.98 | s7 | -  ||  P3 travel aisle | -18.59 24.70 0 | -17.57 24.71 0  | 0.95 | s6 | -
t=370.25  P1 travel aisle | -8.12 15.72 -0 | -7.10 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -16.08 24.72 -0 | -15.06 24.72 -0  | 0.98 | s7 | -  ||  P3 travel aisle | -18.35 24.70 0 | -17.33 24.71 0  | 0.95 | s6 | -
t=370.50  P1 travel aisle | -7.85 15.72 -0 | -6.83 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -15.84 24.72 -0 | -14.82 24.72 -0  | 0.98 | s7 | -  ||  P3 travel aisle | -18.11 24.71 0 | -17.09 24.71 0  | 0.96 | s6 | -
t=370.75  P1 travel aisle | -7.58 15.72 -0 | -6.56 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -15.59 24.72 -0 | -14.57 24.72 -0  | 0.98 | s7 | -  ||  P3 travel aisle | -17.87 24.71 0 | -16.85 24.72 0  | 0.97 | s6 | -
t=371.00  P1 travel aisle | -7.30 15.72 -0 | -6.28 15.72 -0  | 1.09 | s6 | -  ||  P2 travel aisle | -15.35 24.72 -0 | -14.33 24.72 -0  | 0.98 | s7 | -  ||  P3 travel aisle | -17.63 24.71 0 | -16.61 24.72 0  | 0.97 | s6 | -
t=371.25  P1 travel aisle | -7.09 15.72 -0 | -6.07 15.72 -0  | 0.85 | s6 | -  ||  P2 travel aisle | -15.10 24.72 -0 | -14.08 24.72 -0  | 0.98 | s7 | -  ||  P3 travel aisle | -17.39 24.71 0 | -16.37 24.72 0  | 0.97 | s6 | -
t=371.50  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.54 | s6 | -  ||  P2 travel aisle | -14.85 24.72 -0 | -13.83 24.72 -0  | 0.98 | s7 | -  ||  P3 travel aisle | -17.16 24.71 0 | -16.14 24.72 0  | 0.89 | s6 | -
t=371.75  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -14.61 24.72 -0 | -13.59 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.58 | s6 | -
t=372.00  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -14.36 24.72 -0 | -13.34 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=372.25  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -14.12 24.72 -0 | -13.10 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=372.50  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -13.87 24.72 -0 | -12.85 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=372.75  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -13.63 24.72 -0 | -12.61 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=373.00  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -13.38 24.72 -0 | -12.36 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=373.25  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -13.13 24.72 -0 | -12.11 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=373.50  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -12.89 24.72 -0 | -11.87 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=373.75  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -12.64 24.72 -0 | -11.62 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=374.00  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -12.40 24.72 -0 | -11.38 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=374.25  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -12.15 24.72 -0 | -11.13 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=374.50  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -11.90 24.72 -0 | -10.88 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=374.75  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -11.66 24.72 -0 | -10.64 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=375.00  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -11.41 24.72 -0 | -10.39 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=375.25  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -11.17 24.72 -0 | -10.15 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=375.50  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -10.92 24.72 -0 | -9.90 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=375.75  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -10.68 24.72 -0 | -9.66 24.72 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=376.00  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -10.43 24.72 -0 | -9.41 24.71 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=376.25  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -10.18 24.72 -0 | -9.16 24.71 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=376.50  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -9.94 24.72 -0 | -8.92 24.71 -0  | 0.98 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=376.75  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 travel aisle | -9.70 24.72 -0 | -8.68 24.71 -0  | 0.95 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=377.00  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.64 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
t=377.25  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 transf aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s6 | -
          ... 31 further ticks identical to the row above, through t=385.00
t=385.25  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -17.02 24.71 0 | -16.00 24.72 0  | 0.00 | s7 | -
t=385.50  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -16.94 24.71 0 | -15.92 24.71 0  | 0.31 | s7 | -
t=385.75  P1 transf aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s6 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -16.78 24.71 0 | -15.76 24.71 0  | 0.63 | s7 | -
t=386.00  P1 travel aisle | -6.96 15.72 -0 | -5.94 15.72 -0  | 0.00 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -16.55 24.71 0 | -15.53 24.71 0  | 0.94 | s7 | -
t=386.25  P1 travel aisle | -6.96 15.72 -34 | -6.12 15.72 -34  | 0.00 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -16.29 24.71 0 | -15.27 24.71 0  | 1.04 | s7 | -
t=386.50  P1 travel aisle | -6.96 15.72 -69 | -6.59 15.72 -69  | 0.00 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -16.03 24.71 0 | -15.01 24.71 0  | 1.04 | s7 | -
t=386.75  P1 travel aisle | -6.96 15.72 -103 | -7.19 15.72 -103  | 0.00 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -15.77 24.71 0 | -14.75 24.71 0  | 1.04 | s7 | -
t=387.00  P1 travel aisle | -7.00 15.68 -138 | -7.75 15.72 -138  | 0.25 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -15.51 24.71 0 | -14.49 24.71 0  | 1.04 | s7 | -
t=387.25  P1 travel aisle | -7.12 15.66 -172 | -8.13 15.52 -172  | 0.48 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -15.25 24.71 0 | -14.23 24.72 0  | 1.04 | s7 | -
t=387.50  P1 travel aisle | -7.32 15.66 180 | -8.34 15.67 180  | 0.78 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -14.99 24.71 0 | -13.97 24.72 0  | 1.04 | s7 | -
t=387.75  P1 travel aisle | -7.59 15.67 180 | -8.61 15.67 180  | 1.09 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 travel aisle | -14.73 24.71 0 | -13.71 24.72 0  | 1.04 | s7 | -
t=388.00  P1 travel aisle | -7.86 15.67 180 | -8.88 15.67 180  | 1.09 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.75 | s7 | -
t=388.25  P1 travel aisle | -8.13 15.67 180 | -9.15 15.67 180  | 1.09 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=388.50  P1 travel aisle | -8.41 15.67 180 | -9.43 15.67 180  | 1.09 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=388.75  P1 travel aisle | -8.68 15.67 180 | -9.70 15.67 180  | 1.09 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=389.00  P1 travel aisle | -8.95 15.67 180 | -9.97 15.67 180  | 1.09 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=389.25  P1 travel aisle | -9.22 15.67 180 | -10.24 15.67 180  | 1.09 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=389.50  P1 travel aisle | -9.49 15.67 180 | -10.51 15.68 180  | 1.09 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=389.75  P1 travel aisle | -9.77 15.67 180 | -10.79 15.68 180  | 1.09 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=390.00  P1 travel aisle | -10.04 15.67 180 | -11.06 15.68 180  | 1.09 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=390.25  P1 travel aisle | -10.31 15.68 180 | -11.33 15.68 180  | 1.09 | s7 | -  ||  P2 transf aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s7 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=390.50  P1 travel aisle | -10.58 15.68 180 | -11.60 15.68 180  | 1.09 | s7 | -  ||  P2 travel aisle | -9.54 24.72 -0 | -8.52 24.71 -0  | 0.00 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=390.75  P1 travel aisle | -10.85 15.68 180 | -11.87 15.68 180  | 1.09 | s7 | -  ||  P2 travel aisle | -9.46 24.72 -0 | -8.44 24.72 -0  | 0.31 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=391.00  P1 travel aisle | -11.13 15.68 180 | -12.15 15.68 180  | 1.09 | s7 | -  ||  P2 travel aisle | -9.31 24.72 -0 | -8.29 24.72 -0  | 0.63 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=391.25  P1 travel aisle | -11.40 15.68 180 | -12.42 15.68 180  | 1.09 | s7 | -  ||  P2 travel aisle | -9.07 24.72 -0 | -8.05 24.72 -0  | 0.94 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=391.50  P1 travel aisle | -11.67 15.68 180 | -12.69 15.68 180  | 1.09 | s7 | -  ||  P2 travel aisle | -8.83 24.72 -0 | -7.81 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=391.75  P1 travel aisle | -11.94 15.68 180 | -12.96 15.68 180  | 1.09 | s7 | -  ||  P2 travel aisle | -8.58 24.72 -0 | -7.56 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=392.00  P1 travel aisle | -12.21 15.68 180 | -13.23 15.69 180  | 1.09 | s7 | -  ||  P2 travel aisle | -8.33 24.72 -0 | -7.31 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=392.25  P1 travel aisle | -12.49 15.68 180 | -13.51 15.69 180  | 1.09 | s7 | -  ||  P2 travel aisle | -8.09 24.72 -0 | -7.07 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=392.50  P1 travel aisle | -12.76 15.68 180 | -13.78 15.69 180  | 1.09 | s7 | -  ||  P2 travel aisle | -7.84 24.72 -0 | -6.82 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=392.75  P1 travel aisle | -13.03 15.69 180 | -14.05 15.69 180  | 1.09 | s7 | -  ||  P2 travel aisle | -7.60 24.72 -0 | -6.58 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=393.00  P1 travel aisle | -13.30 15.69 180 | -14.32 15.69 180  | 1.09 | s7 | -  ||  P2 travel aisle | -7.35 24.72 -0 | -6.33 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=393.25  P1 travel aisle | -13.57 15.69 180 | -14.59 15.69 180  | 1.09 | s7 | -  ||  P2 travel aisle | -7.11 24.72 -0 | -6.09 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=393.50  P1 travel aisle | -13.85 15.69 180 | -14.87 15.69 180  | 1.09 | s7 | -  ||  P2 travel aisle | -6.86 24.72 -0 | -5.84 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=393.75  P1 travel aisle | -14.12 15.69 180 | -15.14 15.69 180  | 1.09 | s7 | -  ||  P2 travel aisle | -6.61 24.72 -0 | -5.59 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=394.00  P1 travel aisle | -14.39 15.69 180 | -15.41 15.69 180  | 1.09 | s7 | -  ||  P2 travel aisle | -6.37 24.72 -0 | -5.35 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=394.25  P1 travel aisle | -14.66 15.69 180 | -15.68 15.69 180  | 1.09 | s7 | -  ||  P2 travel aisle | -6.12 24.72 -0 | -5.10 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=394.50  P1 travel aisle | -14.93 15.69 180 | -15.95 15.70 180  | 1.09 | s7 | -  ||  P2 travel aisle | -5.88 24.72 -0 | -4.86 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=394.75  P1 travel aisle | -15.21 15.69 180 | -16.23 15.70 180  | 1.09 | s7 | -  ||  P2 travel aisle | -5.63 24.72 -0 | -4.61 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=395.00  P1 travel aisle | -15.48 15.69 180 | -16.50 15.70 180  | 1.09 | s7 | -  ||  P2 travel aisle | -5.38 24.72 -0 | -4.36 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=395.25  P1 travel aisle | -15.75 15.69 180 | -16.77 15.70 180  | 1.09 | s7 | -  ||  P2 travel aisle | -5.14 24.72 -0 | -4.12 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=395.50  P1 travel aisle | -16.02 15.70 180 | -17.04 15.70 180  | 1.09 | s7 | -  ||  P2 travel aisle | -4.89 24.72 -0 | -3.87 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=395.75  P1 travel aisle | -16.29 15.70 180 | -17.31 15.70 180  | 1.09 | s7 | -  ||  P2 travel aisle | -4.65 24.72 -0 | -3.63 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=396.00  P1 travel aisle | -16.57 15.70 180 | -17.59 15.70 180  | 1.09 | s7 | -  ||  P2 travel aisle | -4.40 24.72 -0 | -3.38 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=396.25  P1 travel aisle | -16.84 15.70 180 | -17.86 15.70 180  | 1.09 | s7 | -  ||  P2 travel aisle | -4.16 24.72 -0 | -3.14 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=396.50  P1 travel aisle | -17.11 15.70 180 | -18.13 15.70 180  | 1.09 | s7 | -  ||  P2 travel aisle | -3.91 24.72 -0 | -2.89 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=396.75  P1 travel aisle | -17.38 15.70 180 | -18.40 15.70 180  | 1.09 | s7 | -  ||  P2 travel aisle | -3.66 24.72 -0 | -2.64 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=397.00  P1 travel aisle | -17.65 15.70 180 | -18.67 15.71 180  | 1.09 | s7 | -  ||  P2 travel aisle | -3.42 24.72 -0 | -2.40 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=397.25  P1 travel aisle | -17.93 15.70 180 | -18.95 15.71 180  | 1.09 | s7 | -  ||  P2 travel aisle | -3.17 24.72 -0 | -2.15 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=397.50  P1 travel aisle | -18.20 15.70 180 | -19.22 15.71 180  | 1.09 | s7 | -  ||  P2 travel aisle | -2.93 24.72 -0 | -1.91 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=397.75  P1 travel aisle | -18.47 15.70 180 | -19.49 15.71 180  | 1.09 | s7 | -  ||  P2 travel aisle | -2.68 24.72 -0 | -1.66 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=398.00  P1 travel aisle | -18.74 15.71 180 | -19.76 15.71 180  | 1.09 | s7 | -  ||  P2 travel aisle | -2.43 24.72 -0 | -1.41 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=398.25  P1 travel aisle | -19.01 15.71 180 | -20.03 15.71 180  | 1.09 | s7 | -  ||  P2 travel aisle | -2.19 24.72 -0 | -1.17 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=398.50  P1 travel aisle | -19.29 15.71 180 | -20.31 15.71 180  | 1.09 | s7 | -  ||  P2 travel aisle | -1.94 24.72 -0 | -0.92 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=398.75  P1 travel aisle | -19.56 15.71 180 | -20.58 15.71 180  | 1.09 | s7 | -  ||  P2 travel aisle | -1.70 24.72 -0 | -0.68 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=399.00  P1 travel aisle | -19.83 15.71 180 | -20.85 15.71 180  | 1.09 | s7 | -  ||  P2 travel aisle | -1.45 24.72 -0 | -0.43 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=399.25  P1 travel aisle | -20.10 15.71 180 | -21.12 15.71 180  | 1.09 | s7 | -  ||  P2 travel aisle | -1.21 24.72 -0 | -0.19 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=399.50  P1 travel aisle | -20.37 15.71 180 | -21.39 15.72 180  | 1.09 | s7 | -  ||  P2 travel aisle | -0.96 24.72 -0 | 0.06 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=399.75  P1 travel aisle | -20.65 15.71 180 | -21.67 15.72 180  | 1.09 | s7 | -  ||  P2 travel aisle | -0.71 24.72 -0 | 0.31 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=400.00  P1 travel aisle | -20.92 15.71 180 | -21.94 15.72 180  | 1.09 | s7 | -  ||  P2 travel aisle | -0.47 24.72 -0 | 0.55 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=400.25  P1 travel aisle | -21.19 15.71 180 | -22.21 15.72 180  | 1.09 | s7 | -  ||  P2 travel aisle | -0.22 24.72 -0 | 0.80 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=400.50  P1 travel aisle | -21.46 15.72 180 | -22.48 15.72 180  | 1.09 | s7 | -  ||  P2 travel aisle | 0.02 24.72 -0 | 1.04 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=400.75  P1 travel aisle | -21.73 15.72 180 | -22.75 15.72 180  | 1.09 | s7 | -  ||  P2 travel aisle | 0.27 24.72 -0 | 1.29 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=401.00  P1 travel aisle | -22.01 15.72 180 | -23.03 15.72 180  | 1.09 | s7 | -  ||  P2 travel aisle | 0.52 24.72 -0 | 1.54 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=401.25  P1 travel corri | -22.28 15.72 180 | -23.30 15.72 180  | 1.09 | s7 | -  ||  P2 travel corri | 0.76 24.72 -0 | 1.78 24.72 -0  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=401.50  P1 travel corri | -22.90 15.72 179 | -23.92 15.74 179  | 2.47 | s7 | -  ||  P2 travel corri | 1.01 24.72 1 | 2.03 24.74 1  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=401.75  P1 travel corri | -23.11 15.78 164 | -24.09 16.06 164  | 0.90 | s7 | -  ||  P2 travel corri | 1.20 24.67 -15 | 2.18 24.41 -15  | 0.79 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=402.00  P1 travel corri | -23.28 15.89 147 | -24.13 16.45 147  | 0.79 | s7 | -  ||  P2 travel corri | 1.34 24.57 -35 | 2.18 23.98 -35  | 0.71 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=402.25  P1 travel corri | -23.42 16.07 127 | -24.03 16.89 127  | 0.91 | s7 | -  ||  P2 travel corri | 1.46 24.40 -56 | 2.04 23.55 -56  | 0.83 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=402.50  P1 travel corri | -23.50 16.31 110 | -23.84 17.27 110  | 1.01 | s7 | -  ||  P2 travel corri | 1.52 24.17 -75 | 1.80 23.19 -75  | 0.92 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=402.75  P1 travel corri | -23.52 16.58 94 | -23.59 17.60 94  | 1.07 | s7 | -  ||  P2 travel corri | 1.53 23.93 -89 | 1.54 22.91 -89  | 0.97 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=403.00  P1 travel corri | -23.52 16.85 91 | -23.54 17.87 91  | 1.09 | s7 | -  ||  P2 travel corri | 1.53 23.68 -90 | 1.54 22.66 -90  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=403.25  P1 travel corri | -23.53 17.12 91 | -23.55 18.14 91  | 1.09 | s7 | -  ||  P2 travel corri | 1.53 23.44 -90 | 1.53 22.42 -90  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=403.50  P1 travel corri | -23.54 17.39 92 | -23.56 18.41 92  | 1.09 | s7 | -  ||  P2 travel corri | 1.53 23.19 -90 | 1.53 22.17 -90  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=403.75  P1 travel corri | -23.55 17.67 92 | -23.57 18.69 92  | 1.09 | s7 | -  ||  P2 travel corri | 1.53 22.95 -90 | 1.53 21.93 -90  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=404.00  P1 travel corri | -23.55 17.94 92 | -23.58 18.96 92  | 1.09 | s7 | -  ||  P2 travel corri | 1.53 22.70 -90 | 1.52 21.68 -90  | 0.98 | s8 | -  ||  P3 transf aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s7 | -
t=404.25  P1 travel corri | -23.56 18.21 92 | -23.59 19.23 92  | 1.09 | s7 | -  ||  P2 travel corri | 1.53 22.45 -90 | 1.52 21.43 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -14.54 24.71 0 | -13.52 24.72 0  | 0.00 | s8 | -
t=404.50  P1 travel corri | -23.57 18.48 92 | -23.60 19.50 92  | 1.09 | s7 | -  ||  P2 travel corri | 1.52 22.21 -90 | 1.52 21.19 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -14.46 24.71 0 | -13.44 24.71 0  | 0.31 | s8 | -
t=404.75  P1 travel corri | -23.58 18.75 91 | -23.60 19.77 91  | 1.09 | s7 | -  ||  P2 travel corri | 1.52 21.96 -90 | 1.52 20.94 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -14.30 24.71 0 | -13.28 24.71 0  | 0.63 | s8 | -
t=405.00  P1 travel corri | -23.58 19.03 91 | -23.61 20.04 91  | 1.09 | s7 | -  ||  P2 travel corri | 1.52 21.72 -90 | 1.52 20.70 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -14.07 24.71 0 | -13.05 24.71 0  | 0.94 | s8 | -
t=405.25  P1 travel corri | -23.59 19.30 91 | -23.61 20.32 91  | 1.09 | s7 | -  ||  P2 travel corri | 1.52 21.47 -90 | 1.52 20.45 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -13.81 24.71 0 | -12.79 24.71 0  | 1.04 | s8 | -
t=405.50  P1 travel corri | -23.59 19.57 91 | -23.61 20.59 91  | 1.09 | s7 | -  ||  P2 travel corri | 1.52 21.23 -90 | 1.52 20.21 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -13.55 24.71 0 | -12.53 24.71 0  | 1.04 | s8 | -
t=405.75  P1 travel corri | -23.59 19.84 91 | -23.60 20.86 91  | 1.09 | s7 | -  ||  P2 travel corri | 1.52 20.98 -90 | 1.53 19.96 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -13.29 24.71 0 | -12.27 24.71 0  | 1.04 | s8 | -
t=406.00  P1 travel corri | -23.60 20.11 90 | -23.60 21.13 90  | 1.09 | s7 | -  ||  P2 travel corri | 1.52 20.73 -90 | 1.53 19.71 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -13.03 24.71 0 | -12.01 24.71 0  | 1.04 | s8 | -
t=406.25  P1 travel corri | -23.60 20.39 90 | -23.59 21.41 90  | 1.09 | s7 | -  ||  P2 travel corri | 1.53 20.49 -89 | 1.54 19.47 -89  | 0.98 | s8 | -  ||  P3 travel aisle | -12.77 24.71 0 | -11.75 24.71 0  | 1.04 | s8 | -
t=406.50  P1 travel corri | -23.59 20.66 90 | -23.59 21.68 90  | 1.09 | s7 | -  ||  P2 travel corri | 1.53 20.24 -89 | 1.55 19.22 -89  | 0.98 | s8 | -  ||  P3 travel aisle | -12.51 24.71 0 | -11.49 24.71 0  | 1.04 | s8 | -
t=406.75  P1 travel corri | -23.59 20.93 89 | -23.58 21.95 89  | 1.09 | s7 | -  ||  P2 travel corri | 1.54 20.00 -89 | 1.56 18.98 -89  | 0.98 | s8 | -  ||  P3 travel aisle | -12.25 24.71 0 | -11.23 24.71 0  | 1.04 | s8 | -
t=407.00  P1 travel corri | -23.59 21.20 89 | -23.57 22.22 89  | 1.09 | s7 | -  ||  P2 travel corri | 1.54 19.75 -88 | 1.57 18.73 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -11.99 24.71 0 | -10.97 24.71 0  | 1.04 | s8 | -
t=407.25  P1 travel corri | -23.58 21.47 89 | -23.56 22.49 89  | 1.09 | s7 | -  ||  P2 travel corri | 1.55 19.50 -88 | 1.59 18.49 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -11.73 24.71 0 | -10.71 24.71 0  | 1.04 | s8 | -
t=407.50  P1 travel corri | -23.58 21.75 89 | -23.56 22.76 89  | 1.09 | s7 | -  ||  P2 travel corri | 1.56 19.26 -88 | 1.60 18.24 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -11.47 24.71 0 | -10.45 24.71 0  | 1.04 | s8 | -
t=407.75  P1 travel corri | -23.57 22.02 89 | -23.55 23.04 89  | 1.09 | s7 | -  ||  P2 travel corri | 1.57 19.01 -88 | 1.61 17.99 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -11.21 24.71 0 | -10.19 24.71 0  | 1.04 | s8 | -
t=408.00  P1 travel corri | -23.57 22.29 89 | -23.55 23.31 89  | 1.09 | s7 | -  ||  P2 travel corri | 1.58 18.77 -88 | 1.62 17.75 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -10.95 24.71 0 | -9.93 24.71 0  | 1.04 | s8 | -
t=408.25  P1 travel corri | -23.56 22.56 89 | -23.54 23.58 89  | 1.09 | s7 | -  ||  P2 travel corri | 1.59 18.52 -88 | 1.63 17.50 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -10.69 24.71 0 | -9.67 24.71 0  | 1.04 | s8 | -
t=408.50  P1 travel corri | -23.56 22.83 89 | -23.54 23.85 89  | 1.09 | s7 | -  ||  P2 travel corri | 1.60 18.28 -88 | 1.65 17.26 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -10.43 24.71 0 | -9.41 24.71 0  | 1.04 | s8 | -
t=408.75  P1 travel corri | -23.55 23.10 89 | -23.55 24.12 89  | 1.09 | s7 | -  ||  P2 travel corri | 1.61 18.03 -88 | 1.65 17.01 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -10.17 24.71 0 | -9.15 24.71 0  | 1.04 | s8 | -
t=409.00  P1 travel corri | -23.55 23.38 90 | -23.55 24.40 90  | 1.09 | s7 | -  ||  P2 travel corri | 1.62 17.79 -88 | 1.66 16.77 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -9.90 24.71 0 | -8.88 24.71 0  | 1.04 | s8 | -
t=409.25  P1 travel corri | -23.56 23.65 90 | -23.56 24.67 90  | 1.09 | s7 | -  ||  P2 travel corri | 1.63 17.54 -88 | 1.67 16.52 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -9.64 24.71 0 | -8.62 24.71 0  | 1.04 | s8 | -
t=409.50  P1 travel corri | -23.56 23.92 91 | -23.57 24.94 91  | 1.09 | s7 | -  ||  P2 travel corri | 1.64 17.29 -88 | 1.67 16.27 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -9.38 24.71 0 | -8.36 24.71 0  | 1.04 | s8 | -
t=409.75  P1 travel corri | -23.56 24.14 91 | -23.59 25.16 91  | 0.89 | s7 | -  ||  P2 travel corri | 1.65 17.05 -88 | 1.68 16.03 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -9.12 24.71 0 | -8.10 24.71 0  | 1.04 | s8 | -
t=410.00  P1 travel corri | -23.57 24.37 92 | -23.60 25.39 92  | 0.89 | s7 | -  ||  P2 travel corri | 1.65 16.80 -89 | 1.68 15.78 -89  | 0.98 | s8 | -  ||  P3 travel aisle | -8.86 24.71 0 | -7.84 24.71 0  | 1.04 | s8 | -
t=410.25  P1 travel aisle | -23.58 24.59 92 | -23.61 25.61 92  | 0.89 | s7 | -  ||  P2 travel corri | 1.66 16.56 -89 | 1.68 15.54 -89  | 0.98 | s8 | -  ||  P3 travel aisle | -8.60 24.71 0 | -7.58 24.71 0  | 1.04 | s8 | -
t=410.50  P1 travel aisle | -23.53 24.76 74 | -23.26 25.74 74  | 0.69 | s7 | -  ||  P2 travel corri | 1.66 16.31 -89 | 1.68 15.29 -89  | 0.98 | s8 | -  ||  P3 travel aisle | -8.34 24.71 0 | -7.32 24.71 0  | 1.04 | s8 | -
t=410.75  P1 travel aisle | -23.46 24.85 54 | -22.86 25.67 54  | 0.46 | s7 | -  ||  P2 travel corri | 1.66 16.06 -89 | 1.67 15.04 -89  | 0.98 | s8 | -  ||  P3 travel aisle | -8.08 24.71 0 | -7.06 24.71 0  | 1.04 | s8 | -
t=411.00  P1 travel aisle | -23.35 24.93 33 | -22.49 25.48 33  | 0.57 | s7 | -  ||  P2 travel corri | 1.66 15.82 -90 | 1.67 14.80 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -7.82 24.71 0 | -6.80 24.71 0  | 1.04 | s8 | -
t=411.25  P1 travel aisle | -23.27 24.94 12 | -22.28 25.15 12  | 0.29 | s7 | -  ||  P2 travel corri | 1.66 15.57 -90 | 1.67 14.55 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -7.56 24.71 0 | -6.54 24.71 0  | 1.04 | s8 | -
t=411.50  P1 travel aisle | -23.27 24.94 -22 | -22.33 24.55 -22  | 0.00 | s7 | -  ||  P2 travel corri | 1.66 15.33 -90 | 1.66 14.31 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -7.30 24.71 0 | -6.28 24.71 0  | 1.04 | s8 | -
t=411.75  P1 travel aisle | -23.27 24.94 -57 | -22.71 24.71 -57  | 0.00 | s7 | -  ||  P2 travel corri | 1.66 15.08 -90 | 1.66 14.06 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -7.04 24.71 0 | -6.02 24.71 0  | 1.04 | s8 | -
t=412.00  P1 travel aisle | -23.27 24.86 -91 | -23.29 23.84 -91  | 0.31 | s7 | -  ||  P2 travel corri | 1.66 14.84 -90 | 1.65 13.82 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -6.78 24.71 0 | -5.76 24.71 0  | 1.04 | s8 | -
t=412.25  P1 travel aisle | -23.35 24.76 -125 | -23.94 23.93 -125  | 0.52 | s7 | -  ||  P2 travel corri | 1.66 14.59 -90 | 1.65 13.57 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -6.52 24.71 0 | -5.50 24.71 0  | 1.04 | s8 | -
t=412.50  P1 travel aisle | -23.36 24.70 -105 | -23.62 23.72 -105  | 0.23 | s7 | -  ||  P2 travel corri | 1.66 14.34 -90 | 1.65 13.32 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -6.26 24.71 0 | -5.24 24.71 0  | 1.04 | s8 | -
t=412.75  P1 travel aisle | -23.36 24.70 -70 | -23.02 24.71 -70  | 0.00 | s7 | -  ||  P2 travel corri | 1.66 14.10 -90 | 1.65 13.08 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -6.00 24.71 0 | -4.98 24.71 0  | 1.04 | s8 | -
t=413.00  P1 travel aisle | -23.30 24.66 -36 | -22.48 24.71 -36  | 0.31 | s7 | -  ||  P2 travel corri | 1.66 13.85 -90 | 1.65 12.83 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -5.74 24.71 0 | -4.72 24.71 0  | 1.04 | s8 | -
t=413.25  P1 travel aisle | -23.17 24.65 -2 | -22.15 24.62 -2  | 0.52 | s7 | -  ||  P2 travel corri | 1.66 13.61 -90 | 1.65 12.59 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -5.48 24.71 0 | -4.46 24.71 0  | 1.04 | s8 | -
t=413.50  P1 travel aisle | -22.97 24.66 3 | -21.95 24.71 3  | 0.82 | s7 | -  ||  P2 travel corri | 1.66 13.36 -90 | 1.66 12.34 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -5.22 24.71 0 | -4.20 24.71 0  | 1.04 | s8 | -
t=413.75  P1 travel aisle | -22.69 24.68 3 | -21.68 24.73 3  | 1.09 | s7 | -  ||  P2 travel corri | 1.66 13.11 -90 | 1.67 12.09 -90  | 0.98 | s8 | -  ||  P3 travel aisle | -4.96 24.71 0 | -3.94 24.71 0  | 1.04 | s8 | -
t=414.00  P1 travel aisle | -22.42 24.69 3 | -21.40 24.74 3  | 1.09 | s7 | -  ||  P2 travel corri | 1.66 12.87 -89 | 1.67 11.85 -89  | 0.98 | s8 | -  ||  P3 travel aisle | -4.70 24.71 0 | -3.68 24.71 0  | 1.04 | s8 | -
t=414.25  P1 travel aisle | -22.17 24.70 3 | -21.16 24.75 3  | 0.99 | s7 | -  ||  P2 travel corri | 1.67 12.62 -89 | 1.68 11.60 -89  | 0.98 | s8 | -  ||  P3 travel aisle | -4.44 24.71 0 | -3.42 24.71 0  | 1.04 | s8 | -
t=414.50  P1 transf aisle | -22.01 24.71 3 | -20.99 24.76 3  | 0.68 | s7 | -  ||  P2 travel corri | 1.67 12.38 -89 | 1.69 11.36 -89  | 0.98 | s8 | -  ||  P3 travel aisle | -4.18 24.71 0 | -3.16 24.71 0  | 1.04 | s8 | -
t=414.75  P1 transf aisle | -22.01 24.71 3 | -20.99 24.76 3  | 0.00 | s7 | -  ||  P2 travel corri | 1.68 12.13 -88 | 1.71 11.11 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -3.92 24.71 0 | -2.90 24.71 0  | 1.04 | s8 | -
t=415.00  P1 transf aisle | -22.01 24.71 3 | -20.99 24.76 3  | 0.00 | s7 | -  ||  P2 travel corri | 1.69 11.89 -88 | 1.72 10.87 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -3.66 24.71 0 | -2.64 24.71 0  | 1.04 | s8 | -
t=415.25  P1 transf aisle | -22.01 24.71 3 | -20.99 24.76 3  | 0.00 | s7 | -  ||  P2 travel corri | 1.69 11.64 -88 | 1.73 10.62 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -3.40 24.71 0 | -2.38 24.71 0  | 1.04 | s8 | -
t=415.50  P1 transf aisle | -22.01 24.71 3 | -20.99 24.76 3  | 0.00 | s7 | -  ||  P2 travel corri | 1.70 11.39 -88 | 1.74 10.38 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -3.14 24.71 0 | -2.12 24.71 0  | 1.04 | s8 | -
t=415.75  P1 transf aisle | -22.01 24.71 3 | -20.99 24.76 3  | 0.00 | s7 | -  ||  P2 travel corri | 1.71 11.15 -88 | 1.76 10.13 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -2.88 24.71 0 | -1.86 24.71 0  | 1.04 | s8 | -
t=416.00  P1 transf aisle | -22.01 24.71 3 | -20.99 24.76 3  | 0.00 | s7 | -  ||  P2 travel corri | 1.72 10.90 -88 | 1.77 9.88 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -2.62 24.71 0 | -1.60 24.71 0  | 1.04 | s8 | -
t=416.25  P1 transf aisle | -22.01 24.71 3 | -20.99 24.76 3  | 0.00 | s7 | -  ||  P2 travel corri | 1.74 10.66 -88 | 1.78 9.64 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -2.36 24.71 0 | -1.34 24.71 0  | 1.04 | s8 | -
t=416.50  P1 transf aisle | -22.01 24.71 3 | -20.99 24.76 3  | 0.00 | s7 | -  ||  P2 travel corri | 1.75 10.41 -88 | 1.79 9.39 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -2.09 24.71 0 | -1.07 24.71 0  | 1.04 | s8 | -
t=416.75  P1 transf aisle | -22.01 24.71 3 | -20.99 24.76 3  | 0.00 | s7 | -  ||  P2 travel corri | 1.76 10.17 -88 | 1.80 9.15 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -1.83 24.71 0 | -0.81 24.71 0  | 1.04 | s8 | -
t=417.00  P1 transf aisle | -22.01 24.71 3 | -20.99 24.76 3  | 0.00 | s7 | -  ||  P2 travel corri | 1.76 9.92 -88 | 1.80 8.90 -88  | 0.98 | s8 | -  ||  P3 travel aisle | -1.57 24.71 0 | -0.55 24.71 0  | 1.04 | s8 | -
```

The other two trace windows (first single-file moment overall at t = 86.25 s, in the cross corridor `CC`, gap 3.79 m; first same-direction wait of 10 s or more at t = 342.5 s, P3 behind P2 in a corridor with the leader picking at the shelf) are produced by `--matrix --trace-stride 4` or `--trace`.

## 7. Method and limits

- Measured: sim state after every 0.25 s tick for 4 simulated hours, with realism on and the browser defaults (4 packers, 2 forklifts, `buildDefaultParams`). Overlap depth is the SAT minimum translation distance for rectangle pairs and the circle penetration for body discs; an episode is a run of consecutive ticks for the same pair.
- A tick may belong to several classes; totals are not additive across rows.
- Pose source: `sim-fresh` means the pose was recomputed this tick, `sim-stale` means the last pose is reused (picker not stepped this tick, or picking), `fallback-*` are the renderer's no-sim-pose branches (0 ticks).
- Location kind is goal-aware: a tick counts as `aisle-mouth` when the picker is within the mouth zone of an aisle it is entering or leaving.
- C counts only same-direction waiting under 0.15 m/s with a leader within 3 m ahead heading the same way. Opposing-direction waits and lock/refuge waits are listed separately (C lock/refuge: 1.25 s in this run) and are not part of the single-file figure. "Passable" is a geometric test (free lateral width beside the leader and its trolley); it does not say whether passing would be safe or realistic.
- [emulated]: A5 evaluates a port of `Picking.syncFromSim` at alpha 0.25, 0.5 and 0.75. It reproduces the position lerp, the shortest-arc heading and the `moving`/`parked` gating, but it is not a browser run and the actual `_accum` fraction in the browser varies with frame rate and speed multiplier. At alpha 1 it matches the sim pose exactly (0 ticks differ by more than 5 cm or 5 deg).
- Not measured: anything in a browser; the packing/shipping lifecycle (being rewritten on another branch); more than 4 h; more than two seeds.
- No fix was applied and none is proposed here beyond the pointers in 5.2.

## 8. Follow-up: renderer fix, stale-bundle guard, regression gate

Done after the audit, outside the sim core (nothing under `src/core/sim/` or `TrafficGrid.js` changed).

**Defect 2 (rendered frames through rack corners) is fixed in the renderer.** `src/core/footwear/renderPose.js` (new, used by `Picking.syncFromSim`) draws the in-between trolley pose only if it is clear of the racks; otherwise it backs off along the same interpolation to the latest alpha (1/16 steps) whose pose is clear. Alpha 0 is the previous approved pose, so there is always one. The body disc gets the same rule (a straight chord between two clear body positions clipped a rack by up to 2.8 mm). Why this option: it leaves every frame that was already clear exactly as before, it does not need to know how the sim produced the pose, and it can only hold the trolley for part of one tick, never put it somewhere the sim did not. I also tried a picker-relative interpolation (trolley offset interpolated in the picker's frame) as a second stage: it was clear in 0 of the 432 corner-cutting frames of the reference run, so I removed it.

Limit of any render-only fix: in 193 of the 197 backed-off frames at alpha 0.5 the sim itself moved the trolley more than 60 cm in that tick (a normal tick is about 27 cm). The held frame followed by a catch-up is the sim's jump (defect 8, the rigid-body task) made visible; the renderer cannot make that continuous without inventing a path.

Evidence, emulation [measured by `audit_trolley_collisions.js`]: trolley-rack overlap in rendered frames, straight lerp before vs renderer after. Reference run (RANDOM 3P seed 9173, 4 h): 94 / 194 / 122 picker-ticks at alpha 0.25 / 0.5 / 0.75 (worst 58.6 cm) before, 0 after. 12-run matrix: 7,357 picker-ticks before (worst 110 cm), 0 after, and 0 trolley-rack and 0 body-rack ticks in the sim pose and at every alpha in all 12 runs.

Evidence, real browser [measured, `scripts/e2e/render_pose.js`]: headless Chrome drives the page's own sim (depot FOOTWEAR-RANDOM, 3 pickers, 1,200 ticks), renders every moving picker at alpha 0.25 / 0.5 / 0.75 through `syncFromSim` and reads the three.js world poses of the rig and trolley (5,589 frames). The audit's emulation matches the drawn poses to 0.011 mm and 0.0005 deg. Against a bundle built from the old `Picking.js` the browser drew 13 frames through a rack (worst 25 cm), exactly the 13 the emulation of the old renderer predicted; with the fix the browser draws 0 trolley-rack and 0 body-rack frames and the renderer changed those 13 frames.

**Defect 10 (stale `dist/`).** `mock-server.js` now compares the newest mtime under `src/`, `data/` and `webpack.config.js` with `dist/app.js` on start. If the bundle is older or missing it prints a banner and rebuilds before serving; a failed rebuild refuses to serve. I chose rebuild over refuse because whoever starts the server wants the current source and a refusal only hands them the same `npm run build`; `NO_REBUILD=1` serves the stale bundle anyway with the banner and an `X-Build-Stale: 1` header. The page shows a small stamp at the bottom right (`build <commit>[+local changes] (<branch>) <UTC time>`), from a webpack `DefinePlugin` (`webpack.config.js`, `src/app.js`), also available as `window.__BUILD__`.

**Regression gate.** `node scripts/audit_trolley_collisions.js --gate` runs CLASS-BASED and RANDOM, 3 and 8 pickers, seeds 9173 and 1, 4 h each (about 17 s with 4 jobs), and exits 1 if any trolley-rack or body-rack overlap tick appears in the sim pose or in the emulated rendered frames (locs and grid rack sets), or if a run sampled too few picker-ticks to mean anything. The other overlap classes are printed per run as findings, not asserted. It is wired into `scripts/verify.sh` together with `--selftest`, `--verify-passive` and, with `--e2e`, the browser check above. Mutation check: disabling the clearance test in `renderPose.js` makes the gate fail with the old overlaps.

## 9. Step 2.5b-1: push/pull coupling (option D) [measured]

**Coupling gate (`--gate`, section E of a single run).** The gate fails if any of these happen:
- an in-aisle reversal moves the trolley by 1 cm or more, or turns it by 1 degree or more (during the reversal, and on the first tick after it, relative to the body);
- a reversal does not toggle the mode;
- a reversal begins with the bar off the aisle axis;
- the held trolley is off the 1.02 m coupling length by more than 1 cm;
- the picker's own trolley overlaps its body while the picker is inside an aisle;
- the gate sees no reversal at all.

Mutants in `run_mutations.js`, both killed:
- the reversal does not toggle the mode;
- the aisle trolley heading is tied to the body heading.

Gate at 4 h: passed in all 8 runs. Every run has 209–494 reversals, 0 cm / 0 deg change, 0 ticks off the coupling length, and 0 own-body ticks in aisles.

**Reference run** (RANDOM 3P seed 9173, 4 h), this branch / `main` cebdba3:

| Measure | This branch | `main` |
|---|---:|---:|
| trolley-rack and body-rack, sim pose and rendered frames (alpha 0.25 / 0.5 / 0.75) | 0 | 0 |
| reversals whose swept trolley area overlaps racks | 0 | 0 |
| own-body overlap ticks | 1,021 | 1,897 |
| own-body overlap ticks inside aisles | 0 | 562 |
| own-body overlap, worst | 32.9 cm | 47.4 cm |
| in-aisle reversals through the picker's own body | 7 of 170 | 150 of 172 |
| worst own-body depth during those reversals | 3.4 cm | 61.0 cm |
| KPI, lines/h/picker | 81.2 | 83.5 |

- **Defect 4 (parked own-body overlap):** rises from 868 to 1,021 ticks. All 1,021 remaining own-body ticks on this branch are with the trolley parked:
  - this branch: aisle mouth 905 (travel 359, transfer 546), corridor 116;
  - `main`: aisle mouth 757 (travel 351, transfer 406), corridor 111, plus 1,029 ticks with the trolley held (aisle 562, corridor 378, aisle mouth 89).

  The 7 'reversals through own body' and the 8 own-body ticks inside in-aisle reversal turns in section B are such parked ticks: B counts park/unpark heading changes as turns. The coupling gate counts only held trolleys. It skips `fallback-nominal` ticks, where the picker has no simulated trolley and the renderer draws the nominal 1.02 m pose.
- **Pose jumps outside aisles** (reported, not gated). Trolley heading jumps above the yaw limit:
  - this branch: 326 (corridor 148, aisle-mouth 141, packing 28, open 9; park/unpark transitions 118);
  - `main`: 172 (corridor 120, aisle-mouth 50, packing 1, open 1; park/unpark 116).

  The rise is at aisle mouths and the packing area. Hypothesis, not measured: a pulling picker turning with its trolley trailing.

**Matrix** (12 runs, 4 h), totals, this branch / `main`:

| Class | This branch | `main` |
|---|---:|---:|
| trolley-body:self | 21,966 | 40,459 |
| trolley-body:other | 62,692 | 113,296 |
| trolley-trolley | 58,425 | 51,125 |
| body-body | 3,413 | 3,608 |
| forklift-trolley | 3,969 | 3,954 |
| forklift-body | 1,592 | 1,759 |
| 180-degree turns through the picker's own body | 139 | 2,633 |
| swept rack overlap | 0 | 0 |
| rack overlap | 0 | 0 |

The trolley-trolley total rises 14 %. Hypothesis, not measured: trailing trolleys of pullers meeting in corridors.
