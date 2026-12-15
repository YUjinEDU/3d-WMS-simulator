# RNG streams plan (roadmap step 5)

> Status (2026-12-15): stages 1 and 2 are done and merged (roadmap step 5); the stage 2 result is in `docs/reports/rng-stage2-report.md`. The text below was written before stage 2, so "the simulator still draws from one stream" is no longer true.

Stage 1 (this document, `src/core/sim/rngStreams.js`, `scripts/test_rng_streams.js`, `scripts/test_rng_isolation.js`) is groundwork only: the simulator still draws from one stream. Stage 2 rewires the call sites listed here.

**Line numbers are pinned to commit `5f8e82d`.** `WarehouseSim.js`, `InformationLayer.js`, `movement/` and `TrafficGrid.js` were being changed by another worker at the time, so match rows by function and snippet, not by line.

## Today

- One stream: `this.rng = makePrng(this.config.seed)` in `WarehouseSim.reset()` (`WarehouseSim.js:292`). LCG `s = s*1664525 + 1013904223 mod 2^32`, start state `(seed >>> 0) || 1`. It is passed by reference to `InformationLayer` (`:306`), so the WMS layer draws from the same stream.
- Initial stock: `createInventory(..., this.config.seed, ...)` (`:298`) runs its **own copy of the same LCG with the same seed** (`inventory.js:9`). So the stock-fill draws are numerically the first N values of the run stream. Stock and run randomness are correlated, not merely co-seeded. `inventory.js` also lacks the `>>> 0` / `|| 1` normalisation (seed 0, negative or fractional seeds behave differently from `makePrng`).
- Consequence: any change that adds, removes or reorders one draw shifts every later draw in every subsystem. The isolation test baseline at the end of this document makes this measurable.

## Call-site inventory

Columns: **site**; **function**; **what it decides**; **entity**; **draws** (per call; "cond" = the draw happens only when the guard holds, so the draw count depends on state); **proposed stream** (`name` or `name#entity` in `rngStreams` key form).

### `src/core/sim/WarehouseSim.js` (20 consuming sites + 2 indirect)

| # | site | function | decides | entity | draws | proposed stream |
|---|---|---|---|---|---|---|
| 1 | :292 | `reset` | creates the single stream (`makePrng(config.seed)`) | - | 0 | replaced by `this.streams = createStreams(seed, {mode})` |
| 2 | :298 | `reset` | passes the run seed as the initial stock seed | - | 0 | `config.stockSeed ?? config.seed` (see Initial stock) |
| 3 | :306 | `reset` | hands `this.rng` to `InformationLayer` | - | 0 | hand `this.streams` (or one stream) instead |
| 4 | :323 | `reset` (picker loop) | picker speed factor, `sampleNormalClipped(1.0, pickerSpeedSd, 0.80, 1.20)` | picker `P1..P8` | 2 (Box-Muller); cond: `humanVariance` and not a new picker (`includeNewPicker` skips P4, P8) | `picker.speed#Pn` |
| 5 | :206 | `sampleWrapTime(fill)` | stretch-wrap time, `sampleTriangular(0.5w, w, 1.5w)` | bay (only B today) | 1 | `outbound.wrap#B` (helper takes the stream or the bay) |
| 6 | :2478 | `sortToOutbound` -> `sampleWrapTime(1)` | wrap time of a full Bay B pallet (pack-driven) | bay B | 1 (via #5); cond: pallet full and not already wrapping | `outbound.wrap#B` |
| 7 | :2595 | `stepOutbound` -> `sampleWrapTime(cartons/8)` | wrap time of a partial pallet at carrier cut-off (timetable-driven) | bay B | 1 (via #5); cond: due, cartons > 0, nothing ready | `outbound.wrap#B` |
| 8 | :883 | `releaseNextWave` | wave-level short reported only verbally (`verbalReportOnlyProb`) | supervisor / SKU line | 1; cond: `enabled` and a face cell exists | `wave.verbalShort` |
| 9 | :1093 | `startInboundTruck` | inbound truck late (`truckLateProb`) | inbound truck `IN-A` | 1; cond: `enabled` | `inbound.truckLate` |
| 10 | :1095 | `startInboundTruck` | ASN variance short by 1 (`asnMismatchProb`) | inbound PO | 1; cond: `enabled` | `inbound.asnMismatch` |
| 11 | :1150 | `stepInbound` | QC/LPN time per pallet, `sampleTriangular(10, 18, 32)` | pallet | 1; cond: not face-only (face-only is a fixed 6.0 s) | `inbound.qc` |
| 12 | :1317 | `stepDispatch` | route deviation, a swapped stop pair (`routeDeviationProb`) | picker | 1; cond: `enabled` and >= 3 stops | `dispatch.routeDeviation#Pn` |
| 13 | :1338 | `stepDispatch` | paper-list fallback for the trip (`paperFallbackProb`) | picker | 1; cond: `enabled` | `dispatch.paperFallback#Pn` |
| 14 | :1364 | `stepDispatch` | trolley setup time, `sampleTriangular(60, waveSetupTime, 150)` | picker | 1 | `dispatch.waveSetup#Pn` |
| 15 | :1976 | `stepPickers` | wrong-item scan with retry delay (`wrongScanProb`) | picker | 1; cond: `enabled`, no retry pending, not on paper list | `pick.wrongScan#Pn` |
| 16 | :2001 | `stepPickers` | physical move without RF scan (`unrecordedMoveProb`) | picker | 1; cond: `enabled` | `pick.unrecordedMove#Pn` |
| 17 | :2017 | `stepPickers` | delayed batch confirmation (`batchConfirmProb`) | picker | 1; cond: `enabled`, scanned path taken, not on paper list (short-circuit) | `pick.batchConfirm#Pn` |
| 18 | :2021 | `stepPickers` | damage adjustment (`damageProb`) | picker | 1; cond: `enabled` | `pick.damage#Pn` |
| 19 | :2024 | `stepPickers` | mis-pick, later caught at pack (`misPickProb`) | picker (consequence at pack) | 1; cond: `enabled` | `pick.misPick#Pn` |
| 20 | :2051 | `stepPickers` | mid-wave batch cancel (`batchCancelProb`) | picker | 1; cond: `enabled`, at stop 2, > 4 stops | `pick.batchCancel#Pn` |
| 21 | :2279 | `stepPickers` -> `samplePickComponents` | search, touch, scan and interruption time at a stop | picker | 3, 4 or 6 (see helpers) | `pick.time#Pn` + `pick.interruption#Pn` (decision D1) |
| 22 | :2350 | `pullNextPackingJob` | rework pack time, `sampleTriangular(120, packTimeRework, 180)` | pack station (caller's `st`) | 1; cond: order mis-picked | `pack.time#PKn` |
| 23 | :2352 | `pullNextPackingJob` | e-com pack time, `sampleTriangular(45, packTimeSimple, 90)` | pack station | 1; cond: ecom, not rework | `pack.time#PKn` |
| 24 | :2353 | `pullNextPackingJob` | B2B pack time, `sampleTriangular(40, 58, 82) + take*4.5` | pack station | 1; cond: b2b, not rework | `pack.time#PKn` |
| 25 | :2494 | `callTruck` | outbound truck "late" flag, `rng() < 0.15` (affects only the on-time KPI, :2539; no timing effect) | truck `OUT-A/B/C` | 1; cond: `enabled` | `outbound.truckLate#OUT-x` |

Rows 22-24 are one decision (pack duration) with three distributions; exactly one draw per job either way. The station is not known inside `pullNextPackingJob`; stage 2 passes it in.

### `src/core/sim/InformationLayer.js` (1 site)

| # | site | function | decides | entity | draws | proposed stream |
|---|---|---|---|---|---|---|
| 26 | :77 | `constructor` | phantom +1 system unit on a pick-face bin (`phantomInitialRate`) | cell | 1 per eligible cell; cond: `enabled`, rate > 0, level <= 2, `qty < max`, so **the count depends on the initial stock** | `wms.phantomInitial` (decision D3) |

### `src/core/sim/parameters.js` (helpers; they consume whatever stream they are given)

| site | helper | draws | note |
|---|---|---|---|
| :617 | `sampleUniform` | 1 | exported, no caller in the sim |
| :621 | `sampleTriangular` | 1 | |
| :629 | `sampleNormalClipped` | 2 | Box-Muller, cos branch only, the sin twin is discarded |
| :637 | `sampleLognormalClipped` | 2 | as above |
| :660 | `samplePickComponents` | 3 + (1 if `enabled` and `interruptionProb > 0`) + (2 if interrupted) | **variable length**: an interruption consumes 2 extra draws, and `interruptionProb = 0` skips the uniform entirely, so changing either moves every later pick-time draw of that stream |

### `src/core/footwear/inventory.js` (1 site)

| # | site | function | decides | entity | draws | proposed stream |
|---|---|---|---|---|---|---|
| 27 | :9, :36 | `createInventory` (its own LCG) | initial fill of every cell | cell | 1 per cell, in `locs` order | stays the function's own generator, seeded by `stockSeed` |

### `src/core/footwear/routing.js`, `src/core/footwear/layout.js`

No random draws, no `Math.random`, no clock. Checked by grep, not a line-by-line read: no match for `rng|rand|seed|Date|now(|crypto|performance`, and the only `Math.*` calls are `abs`, `ceil`, `floor`, `hypot`, `max`, `min` and `sign`. Across `src/core/sim` the only clock read is `Date.now` in `SentryWms.js`; there is no `new Date`.

### Not streams, but deterministic variation or clock reads (listed so nobody mistakes them for draws)

| site | what | note |
|---|---|---|
| `movement/index.js:58-72` | per-agent gait phase = FNV-style hash of `(seed, id)` | `TrafficGrid` builds `new Movement()` with the **default 9173**, never the run seed, so gait phase is identical across run seeds. Already isolated per id. Leave it, or feed `deriveSeed(runSeed, "motion.phase")` in stage 2 (decision D5). |
| `TrafficGrid.js:31` `laneBiasFor` | lane bias from the agent id's digits | no randomness |
| `WarehouseSim.js:367` | first break at `breakInterval/2 + i*260` | deterministic stagger by picker index |
| `wms/SentryWms.js:30` | `Date.now()` default clock | live Sentry adapter only (deferred), never on the headless path |
| `wms/mapping.js:117` | `buildSeed` stock seed defaults to 9173 regardless of the run seed | WMS seeding can disagree with the sim's stock when the run seed differs; see the README note there |
| `src/core/FootwearSimulator.js:256` | browser replay `createInventory(..., 9173)` | fixed seed, outside the sim core |
| `src/core/Simulator.js` | `Math.random` | legacy browser simulator, not part of `src/core/sim` |
| `scripts/sim_headless.js` | `Date.now()` | wall time printout only, not in `--json` KPIs |

**Counts:** `WarehouseSim.js` has 20 consuming sites plus 2 indirect (via `sampleWrapTime`) and 3 plumbing rows. `InformationLayer.js` has 1. `inventory.js` has 1. `parameters.js` has 5 helpers. `routing.js` and `layout.js` have 0. Draws per consumer in a 4 h base run (seed 9173, 6P/4PK/2FL, realism on, from the isolation test): wms.phantomInitial 22841, pick.time 3573, pick.interruption 1393, pick.unrecordedMove/damage/misPick 1190 each, pick.wrongScan 1158, pick.batchConfirm 1150, pack.time 296, dispatch.* ~70 each, pick.batchCancel 66, outbound.truckLate 26, outbound.wrap 23, picker.speed 12, wave.verbalShort 10, inbound.truckLate/asnMismatch 3 each, inbound.qc 1.

## Proposed streams

Key convention: `subsystem.decision`, with `#entity` where adding or removing an entity must not move the others. One line each on what **should** and **should not** move the stream.

| stream | moved by | must NOT be moved by |
|---|---|---|
| `stockSeed` (separate seed, not a stream) | `stockSeed` only | run seed (once decoupled), every sim factor |
| `wms.phantomInitial` | run seed, initial stock (eligible cells), `phantomInitialRate` > 0 vs 0 | anything that happens after t = 0 |
| `picker.speed#Pn` | run seed, `humanVariance`, that picker being a new picker | picker count, other pickers, every other subsystem |
| `dispatch.routeDeviation#Pn` | that picker's trips (count, stops >= 3) | other pickers, pack, inbound, outbound, forklifts |
| `dispatch.paperFallback#Pn` | that picker's trips | as above |
| `dispatch.waveSetup#Pn` | that picker's trips | as above |
| `pick.time#Pn` | that picker's stops (3 draws each) | other pickers, exception probabilities, interruption parameters |
| `pick.interruption#Pn` | that picker's stops, `interruptionProb` (draw count only if D1 keeps the conditional draw) | other pickers, search/touch/scan draws |
| `pick.wrongScan#Pn` | that picker's stops, retry state, paper-list state | other pickers, other exception streams |
| `pick.unrecordedMove#Pn`, `pick.batchConfirm#Pn`, `pick.damage#Pn`, `pick.misPick#Pn`, `pick.batchCancel#Pn` | that picker's stops (and their guards) | other pickers, each other, pack/outbound |
| `wave.verbalShort` | wave releases with short lines | pick, pack, outbound timing |
| `inbound.truckLate`, `inbound.asnMismatch` | inbound truck count | pick, pack, outbound |
| `inbound.qc` | pallets received (non-face-only) | pick, pack, outbound |
| `pack.time#PKn` | jobs that station packs | picker count, carrier timetable, other stations |
| `outbound.wrap#B` | pallets wrapped (full or cut-off) | pack station count (as a stream; the fill fraction still changes), pick |
| `outbound.truckLate#OUT-A/B/C` | that carrier's trips | other carriers, pick, pack |

Exception-probability draws use common random numbers by construction (`u < p` with the same `u`), so changing a probability moves outcomes but not the stream, as long as the draw is unconditional on `p`. Today that holds for every `rng() < (x || 0)` site, and fails only for `interruptionProb` (D1) and `phantomInitialRate` = 0 (whose `rate > 0` guard skips the draw). Every exception draw is also guarded by `config.enabled` (realism on/off), and `samplePickComponents` by `params.enabled !== false`, so realism on vs off is a different draw pattern by design.

## Decisions needed

- **D1, interruption draws inside the pick stream.** `samplePickComponents` skips the uniform when `interruptionProb = 0` and takes 2 more draws when an interruption happens. Proposal: give interruptions their own stream (`pick.interruption#Pn`) and always draw the uniform. In legacy mode that changes results whenever the draw is skipped today: `interruptionProb = 0` (non-default) and realism off (`enabled = false`, a common setting). So either make the change only in isolated mode, or accept a one-off re-baseline of realism-off runs. Byte-identity holds at the defaults (realism on, `interruptionProb` > 0). Alternative: keep them in `pick.time` and accept that interruption parameters move search/touch/scan draws.
- **D2, wrap time has two callers in two subsystems.** The pack-driven wrap of a full pallet (:2478) and the timetable-driven wrap of a partial pallet at cut-off (:2595) share `sampleWrapTime`. Proposal: one `outbound.wrap#B` stream, since it is the same physical activity at the same bay. Note: this is exactly the draw that, on the single stream, moved when the carrier timetable changed and took forklift gridlock from 1 in 99 to 6 in 99. With its own stream it can no longer reshuffle other subsystems, but the carrier timetable will still change which pallets get which wrap time.
- **D3, is phantom stock part of the initial stock or of the run?** The draw count depends on the initial stock. If it lives under the run seed, a `stockSeed` change shifts nothing else but still changes which bins get phantoms. If it lives under `stockSeed`, comparing two run seeds on the same stock also gives the same record errors. Proposal: run seed, keyed per cell (`get("wms.phantomInitial", cellId)`, one draw each), so stock changes do not move other cells' draws. Needs a call, because "same initial stock" for policy comparisons may be meant to include the WMS record errors.
- **D4, per-picker vs pooled exception streams.** Per-picker keys (proposed) keep pickers that exist in both runs identical when picker count changes. The cost is about 10 streams x 8 pickers, which is negligible. Pooling would make the picker-count factor fail by design.
- **D5, gait phase seed.** `Movement` uses the default 9173, never the run seed. It is fine for isolation; whether gait should vary with the run seed is a modelling choice.
- **D6, mis-pick couples pick and pack by design.** The draw belongs to the picker (`pick.misPick#Pn`); its consequence is that pack draws from the rework distribution instead of the simple one, still 1 draw. No stream coupling, listed so nobody "fixes" it.
- **D7, `pack.time` entity.** Per station needs the station passed into `pullNextPackingJob`. A single `pack.time` stream already isolates pack from everything else. Per station additionally keeps station k's sequence when the station count changes.

## Stage 2 recipe

1. `reset()`: `this.streams = createStreams(this.config.seed, { mode: this.config.rngMode || "legacy" })`, with `this.rng = this.streams.get("legacy")` kept for unconverted sites. Pass `this.streams` to `InformationLayer`.
2. Switch call sites one subsystem at a time to `this.streams.get(name, entity)`. In legacy mode every name is a view of the one LCG, so `node scripts/sim_headless.js --json` for seeds 9173 and 1 must stay byte-identical after each step (`counts()` then gives the per-subsystem draw audit for free).
3. Replace `makePrng` in `WarehouseSim.js` with `makeLegacyPrng` from `rngStreams.js`. `scripts/test_rng_streams.js` holds a literal copy of `makePrng` and pins the equality, because `makePrng` is not exported.
4. Flip the default to `isolated` (results change once, deliberately), wire `scripts/test_rng_isolation.js` into `verify.sh`, and re-baseline anything that pins KPIs.
5. The isolation test classifies draws by the consuming call site's source text (for example a line containing `damageProb` means `pick.damage`). Keep those parameter names on the line of the draw, or update `CONSUMERS` in the test.

## Initial stock seed

Proposal: `config.stockSeed`, defaulting to `config.seed`, passed by `reset()` to `createInventory` instead of `config.seed`. The default keeps today's stock and results byte-identical. Experiments then hold `stockSeed` fixed while varying the run seed (or the reverse). Once isolated streams are on, also stop the stock fill from reusing the run stream's first N values: either keep `createInventory`'s own LCG on `stockSeed` (still the same numbers when `stockSeed === seed`), or seed it with `deriveSeed(stockSeed, "stock.initial")` in isolated mode only.

**Not implemented in stage 1.** `createInventory` already takes its seed as a parameter. The only missing piece is `reset()` passing `config.stockSeed ?? config.seed`, which is a line in `WarehouseSim.js`, so it belongs to stage 2. Adding an unused option to `inventory.js` now would be dead code. Also for stage 2: add `stockSeed: undefined` handling in `buildDefaultParams` / the UI, give `inventory.js` the same `(seed >>> 0) || 1` normalisation (a deliberate change for seed 0 only), and make `mapping.buildSeed` default to the sim's `stockSeed` rather than 9173.

## Hard-coded model constants (not moved yet)

Numeric literals in `WarehouseSim.js` and `InformationLayer.js` that are model parameters but bypass `parameters.js`. **Method:** greps for decimals, numbers of two or more digits, and comparison or arithmetic against literals. Lines dominated by coordinates (`.x`, `.z`, `east`, `south`), `> 0`, `+/- 1` and `toFixed` were filtered out, and the regions around each hit were then read. Lines 1-600 were read for setup values. This is thorough but **not a line-by-line read of 2826 lines**: stage 2 should treat the table as a strong starting list, not as exhaustive. Placeholder initial values that are overwritten before use (`pickDuration: 12.0`, `pickComponents`, `unloadDuration: 10.0` at :360-362, forklift `duration: 4.0` at :420) are excluded. One caveat: `pickDuration` 12.0 can be read by the aisle-yield check (:2181) before a picker's first pick. Also excluded: geometry and anchor offsets, render-only values (lift heights, `0.12`), tick and housekeeping values (`FIXED_DT`, history caps, the `stagingPallets > 16` prune), loop guards, and unit conversions. Grades follow `parameters.js`: A = peer-reviewed, B = industry or empirical, B- = small-sample observation, C = rule of thumb or simulator assumption. Everything below is C unless the source comment says otherwise.

| # | site | value | meaning | proposed key | unit | grade |
|---|---|---|---|---|---|---|
| 1 | WS:54 (used raw at :2078) | 1.15 | `WALK_SPEED`: fallback walk speed; **used directly** for the walk to the pack drop at :2078, bypassing `walkSpeedTrolley` (1.02) | use `walkSpeedTrolley` (bug-shaped) | m/s | B (comment) |
| 2 | WS:55 | 26 | trailer pallet floor slots (53 ft van) | `trailerPalletSlots` | pallets | B |
| 3 | WS:56 | 900 | rest-break length | `breakDuration` | s | C |
| 4 | WS:57 | 8 | cartons per B2B store pallet (2 x 4) | `cartonsPerPallet` | cartons | C |
| 5 | WS:58 | 6 | pairs per B2B master carton | `pairsPerB2bCarton` | pairs | C |
| 6 | WS:2341 | 3 | pairs per e-com parcel carton | `pairsPerEcomCarton` | pairs | C |
| 7 | WS:85-86 (constructor defaults) | 36 / 28 | pick-face and reserve capacity | already CAD-derived (`layout.js`) | boxes | B |
| 8 | WS:319 | i = 3, 7 | which pickers are new | `newPickerIndices` | index | C |
| 9 | WS:323 | 1.0 / 0.80 / 1.20 | picker speed mean and clip bounds | `pickerSpeedClip` | x | C |
| 10 | WS:367 | 260 | first-break stagger per picker | `breakStagger` | s | C |
| 11 | WS:514 | 12 | initial film rolls | `supplyFilmInit` | rolls | C |
| 12 | WS:531/546/567 | 1200 / 1500 / 2100 | first carrier pickup A/B/C | `carrierFirstPickup{A,B,C}` | s | C |
| 13 | WS:532/547/568 | 2400 / 2700 / 3000 | carrier pickup interval A/B/C | `carrierPickupInterval{A,B,C}` | s | C |
| 14 | WS:636 | 0.65 / 1.75 | slot height by level (drives touch-time band) | `slotHeightL1/L2` | m | B (CAD) |
| 15 | WS:968 | 12.0 | supervisor tick interval | `supervisorTickSec` | s | C |
| 16 | WS:972 | 5.0 | supervisor message ack delay | `supervisorAckDelay` | s | C |
| 17 | WS:992 | 2 | cycle counts per supervisor tick | `cycleCountsPerTick` | counts | C |
| 18 | WS:999 | 3 | adjustments approved per supervisor tick | `approvalsPerTick` | adj | C |
| 19 | WS:1009/1017 | 4, 15 | pack station reassignment: other queue >= 4, idle >= 15 s | `packReassignQueue`, `packReassignIdle` | orders, s | C |
| 20 | WS:1080 | 36 | pairs per inbound pallet (split threshold) | `inboundPalletPairs` | pairs | C |
| 21 | WS:1130 | 10 | late inbound truck delay | `inboundLateDelay` | s | C |
| 22 | WS:1130/2501 | 2.4 | truck docking speed | `truckDockSpeed` | m/s | C |
| 23 | WS:1175/2581/2655/2678 | 14/6, 16/10, 18/12 | truck departure distance and speed | `truckDepartSpeed` | m/s | C |
| 24 | WS:1150 | 6.0 | QC time, face-only pallet | `qcTimeFaceOnly` | s | C |
| 25 | WS:1150 | 10 / 18 / 32 | QC time triangular (min/mode/max) | `qcTime` + range | s | C |
| 26 | WS:1265 | 8 | trolley pool fallback (`|| 8`, equals spec) | drop fallback | carts | C |
| 27 | WS:1317 | 3 | min stops for a route deviation | `routeDeviationMinStops` | stops | C |
| 28 | WS:1363 | 0.4, 18 | setup scaling by trip size (floor, full-size stops) | `waveSetupScale` | -, stops | C |
| 29 | WS:1364 | 60 / 150 | setup triangular bounds around `waveSetupTime` (110). Spec range [60, 180] allows a mode above the max of 150, which breaks the triangle | `waveSetupMin/Max` | s | A (mode) / C (bounds) |
| 30 | WS:1364 | `|| 80` | setup fallback; **disagrees** with spec 110 (dead unless 0) | drop fallback | s | - |
| 31 | WS:1376 | 14 / 9 | staging departure gap, same vs different first aisle | `departGapSameAisle/Other` | s | C |
| 32 | WS:1384 | 165 | max setup after staggering | `waveSetupStaggerCap` | s | C |
| 33 | WS:1387 | `|| 7.5`, `|| 3.5`, `|| 2.8` | ETA fallbacks for search/touch/scan; **disagree** with specs 6.2 / 4.0 / 3.0 | drop fallbacks | s | - |
| 34 | WS:1389/2096/2116 | 8, 6.0, 8.0, `|| 6.5` | unload estimate floor, unload floor, unload default, per-tote fallback | `unloadMin` | s | C |
| 35 | WS:1492-1493 | 95 | charge target | `vehicleChargeTargetPct` | % | C |
| 36 | WS:1704 | 5 | battery floor (BMS cut-off) | `vehicleBatteryFloorPct` | % | C |
| 37 | WS:423 | 100 / 74 | initial battery FL1 / FL2 | `vehicleBatteryInit` | % | C |
| 38 | WS:1698 | 5.5 + 1.8/extra case | replenishment handling time | `replenishBase`, `replenishPerCase` | s | C |
| 39 | WS:1669 | `fl.index === 1` | which forklift takes put-away while replenishment is urgent | policy, not a parameter | - | - |
| 40 | WS:2051 | 2, 4 | batch cancel only at stop 2 of > 4 stops | `batchCancelAtStop`, `batchCancelMinStops` | stops | C |
| 41 | WS:2181/2195-2196 | 15, 2.5, 0.70 | aisle-mouth yield: other picker's remaining time; slow-down radius and floor | `aisleYield*` | s, m, x | C |
| 42 | WS:2350 | 120 / 180 | rework pack triangular bounds | `packTimeRework` range | s | C |
| 43 | WS:2352 | 45 / 90 | e-com pack triangular bounds | `packTimeSimple` range | s | B |
| 44 | WS:2353 | 40 / 58 / 82, + 4.5 per pair | B2B pack time and per-pair add | `packTimeB2b`, `packTimeB2bPerPair` | s | C |
| 45 | WS:2367-2369 | +100 / +16 / +8 | supply refill quantities (cartons, pallets, film) | `supplyRefill{Cartons,Pallets,Film}` | units | C |
| 46 | WS:2381 | 20 / 4 / 2 | supply reorder points | `supplyReorder*` | units | C |
| 47 | WS:2382 | 24.0 | supply refill lead time | `supplyRefillTime` | s | C |
| 48 | WS:2455/2469 | 2 | overflow to Bay C when >= 2 cages or wrapped pallets are waiting | `overflowReadyLimit` | units | C |
| 49 | WS:2494 | 0.15 | outbound truck late probability (inbound has `truckLateProb` 0.3) | `outboundTruckLateProb` | prob | C |
| 50 | WS:2561 | 12.0 | cage load time per cage (Bay A) | `cageLoadTime` | s | C |
| 51 | WS:2605 | 0.15 | film used per wrapped pallet | `filmPerPallet` | rolls | C |
| 52 | WS:2628 | 1.3 | pallet jack speed (Bay B shuttle) | `palletJackSpeed` | m/s | C |
| 53 | WS:2650 | 2.0 | Bay B trailer release delay after the last pallet | `trailerReleaseDelay` | s | C |
| 54 | WS:2670 | 10.0 | Bay C load time | `bayCLoadTime` | s | C |
| 55 | WS:2663 (Bay C) | 8 | Bay C early pickup when >= 8 items wait | `bayCEarlyPickupItems` | cartons | C |
| 56 | IL:313 | 2.4 | wrong-scan retry delay | `wrongScanRetryDelay` | s | C |
| 56a | WS:843 | 2 | wave lookahead for demand-ahead receipts (`skuDemandAhead(..., 2)`) | `receiptLookaheadWaves` | waves | C |
| 56b | WS:1240 | 2 | aisle contention score weight per picker in the aisle | `aisleContentionWeight` | - | C |
| 57 | parameters.js:666-668 | 3.0/15.0, 0.82/1.22, 2.0/4.0 | pick component triangular bounds (outside the two files, but literals in the draw path) | `searchTime`/`touch*`/`scanConfirmTime` ranges | s, x | C |
| 58 | parameters.js:671-675 | `|| 44`, `|| 0.76`, 15.0, `|| 260` | interruption fallbacks (equal to specs) and a 15 s floor | `interruptionMin` | s | C |
| 59 | parameters.js:593-604 | `supervisorReleaseLimit` 8, `orderSlaSeconds` 1800, `batchCancelProb` 0.003, `verbalReportOnlyProb` 0.25, `shiftStartHour` 8.5 | `buildDefaultParams` keys with **no spec, unit, range or grade** | add specs | - | C |

That is 58 entries for the two named files (rows 1-56b) plus 3 related rows in `parameters.js`. Rows 1, 29, 30 and 33 are more than bookkeeping: one bypasses a parameter, one can produce an invalid triangle, and two silently disagree with the specs if ever reached.

## Isolation test baseline (stage 1, single stream)

`node scripts/test_rng_isolation.js` (4 h, seed 9173, CLASS-BASED, 6P/4PK/2FL, realism on). It is not in `verify.sh` until stage 2 makes it pass. Summary:

```
draw source: legacy single stream (sim.rng)
factor: pack station count 4 -> 3                            24 moved, 10 same
factor: forklift count 2 -> 1                                24 moved, 10 same
factor: carrier pickup intervals A/B/C                       24 moved, 10 same
factor: realism exception probabilities x2 (12 keys)         24 moved, 10 same
factor: picker count 6 -> 5                                  12 moved, 9 same, 1 unexercised, 12 n/a
RESULT: FAIL, 108 consumer sequences moved
```

The 10 "same" consumers are `wms.phantomInitial` and `picker.speed` (drawn in `reset()` before anything diverges) and the 8 `fp:picker.speed#Pn` fingerprints. With 90 minutes instead of 4 h the forklift factor moves nothing, because replenishment has barely started by then. Keep the full horizon. Coverage is thin for some consumers even at 4 h: `inbound.qc` gets 1 draw, `inbound.truckLate` and `inbound.asnMismatch` get 3 each, and `wave.verbalShort` gets 10. The test lists consumers that stay "same" on fewer than 5 common draws, so a pass there is visibly weak. Two more rules close loopholes for stage 2. A consumer the classifier cannot name (`?file:function:text`) counts as a failure. The picker-count `n/a` exemption applies only to the legacy source, so with the draw tap a per-picker consumer left on a pooled stream is compared, and fails.

## Decisions taken (coordinator, 2026-12-15)

- **D1** Interruptions get their own per-picker stream and the uniform is always drawn, in isolated mode
  only. Legacy mode keeps today's draw pattern so the byte-identity check during conversion stays valid.
- **D2** One `outbound.wrap#B` stream for both wrap callers.
- **D3** Phantom stock belongs to the stock seed, keyed per cell. "Same initial conditions" for a policy
  comparison includes the WMS record errors present at the start.
- **D4** Per-picker exception streams.
- **D5** Gait phase is derived from the run seed per picker in isolated mode, so replications differ in
  gait as they do in everything else.
- **D6** Mis-pick stays a picker draw whose consequence is seen at packing. Not a coupling to remove.
- **D7** `pack.time` is per station.
- Research need (see `docs/study1/experiment-design.md`, section 7): pick-time and setup draws are keyed by
  entity AND event (picker and task, picker and trip), not only by picker, so that a forked run that
  issues a different route gives the same pick time to the same task. Stage 2 must provide
  `get(name, entity, eventKey)` or an equivalent counter-free derivation for those streams.

## Stage 2 result (2026-12-15)

Implemented as above, with these specifics:

- `rngMode` defaults to `isolated`; `rngMode: "legacy"` reproduces the pre-stage-2 single stream byte for byte (`sim_headless.js --rng legacy`).
- Stream state is plain data on `sim.streams` (class with prototype methods, `Uint32Array` words per key, the legacy LCG word in an object). `sim.rng` is a prototype getter over the `legacy` stream; no sim code draws from it. `scripts/research/sim_clone.js` checks that a clone and its original both reach a straight run.
- Event-keyed draws: `streams.event(name, entity, eventKey)` (run seed) and `streams.stockEvent(...)` (stock seed), state = hash of (seed, name, entity, eventKey). Keys: pick time and `pick.interruption` per picker and `taskKey` (`W<wave>.L<line>`, `/r` per re-issue after a batch cancel); `dispatch.waveSetup`, `dispatch.routeDeviation`, `dispatch.paperFallback` per picker and `tripKey` (`W<wave>.B<batch>`, `/r` per re-issue); `wms.phantomInitial` per cell under the stock seed (D3). Test: `scripts/test_rng_event_keys.js`.
- D1 (isolated only): `samplePickComponents` takes the interruption generator and always draws its uniform.
- D5: in isolated mode `reset()` sets `traffic.motion.seed = deriveSeed(seed, "motion.phase")` right after `TrafficGrid.reset()` builds the Movement. `movement/` and `TrafficGrid.js` are unchanged.
- `config.stockSeed` (unset: the run seed) seeds `createInventory` and phantom stock; `mapping.buildSeed` follows the same rule. `createInventory` normalises its seed with `(seed >>> 0) || 1`.
- `scripts/test_rng_isolation.js` (in `verify.sh`) compares event-keyed consumers by event key, and checks that every draw comes from the stream named after its consumer (with a picker entity where required).

### Re-baseline after the default flip

No test bound or pinned KPI was changed. Test changes that are not bounds: `test_calibration.js` pins the wrap sampler through `sim.streams.get` instead of `sim.rng` (same assertion); `test_rng_isolation.js` as above.

One bound fails on the new default and is left failing, by instruction not loosened:

| test | bound | legacy (seed 9173) | isolated (seed 9173) |
|---|---|---|---|
| `test_congestion.js` (8P, 4 h, CLASS-BASED) | `linesPerHourPerPicker` in [60, 120] | 67.4 | 59.1 |

The 8P mean sits at the bound under either stream. Over seeds 9173 and 1-9 (CLASS-BASED, 8P/4PK/2FL, 4 h): legacy mean 60.3 (sd 3.8, 5 of 10 seeds below 60), isolated 57.6 (sd 3.0, 8 of 10 below). Paired by seed, isolated minus legacy is -2.7 (se 1.7). Seed 9173 under the legacy stream (67.4) was that stream's best of the ten. The single-seed check passed on main by seed choice, not by margin. Every other assertion in `test_congestion.js` passes on the new default.

Pre-existing failures. They reproduce on main (commit 0213573) and in legacy mode; isolated mode has a few more, within seed noise:
- `test_unit_conservation.js --strict --strict-movement`: 27 fatal findings on main (G1 1, G1b 26), 25 on isolated without D5, 28 on the isolated default.
- `test_liveness.js` reduced sweep: 26 of 61 runs fail on main, 31 on isolated without D5, 35 on the isolated default. All failures are single-picker G1b stalls of 600 s or more (plus one G1f), mostly at 8P. G1, W, L and V are 0 in every mode; main's rule-D commit records its sweep result as "G1 0". Over seeds 1-50 (200 runs), 91 fail under legacy and 100 under isolated. Paired by seed, 34 runs fail only under legacy and 43 only under isolated (sign test p = 0.36). For CLASS-BASED 8P alone the split is 4 vs 10.
