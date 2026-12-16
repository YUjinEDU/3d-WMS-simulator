# Architecture

How the code is organised today, the known structural debts, and the target layout we move to once
the in-flight branches (Phase 6C, movement) are merged. Keep this file current when modules move.

## Layers

```
 dataset (Mendeley, read-only)          CAD (Full layout.dwg)
   │ scripts/convert_*.py                 │ scripts/extract_cad.py
   ▼                                      ▼
 data/footwear.json, waves.json        data/cad_layout.json
   │                                      │
   └──────────── mock-server.js (/api) ───┘          ← also serves dist/ on :3001
                     │
 ┌───────────────────┼──────────────────────────────────────────────────────────┐
 │ SIM (pure JS, no three.js, deterministic, runs headless and in the browser)  │
 │   src/core/sim/WarehouseSim.js   physical layer: agents, TRUE stock, time    │
 │   src/core/sim/subsystems/       WarehouseSim methods by subsystem           │
 │   src/core/sim/InformationLayer  WMS record: SYSTEM stock, Sentry statuses   │
 │   src/core/sim/MessageBus        events, device commands, actor messages     │
 │   src/core/sim/parameters        graded (A/B/C) process parameters           │
 │   src/core/sim/wms/              WmsAdapter → LocalWms | SentryWms (REST)    │
 │   src/core/footwear/{inventory,routing,layout,TrafficGrid}.js  (domain, see  │
 │                                  "debts": they live under footwear/ today)   │
 └───────────────────┬──────────────────────────────────────────────────────────┘
                     │ state snapshots / events
 ┌───────────────────▼──────────────────────────────────────────────────────────┐
 │ RENDER (three.js r124)                                                       │
 │   src/core/FootwearSimulator.js   scene assembly for the footwear depots     │
 │   src/core/footwear/*             building, racks, props, human, overlays,   │
 │                                   assets/, Picking/Replay/PackingStation     │
 │   src/core/Simulator.js           upstream generic depot scene (base class)  │
 └───────────────────┬──────────────────────────────────────────────────────────┘
                     │
 UI: src/app.js → src/core/Manager.js (depot selection, panels) ; src/static/
```

Rule for new code: **sim never imports three.js or touches the DOM.** Render reads sim state; it never
changes stock or statuses itself. The WMS is reached only through `WmsAdapter`.

## Module map

| Area | Files | Notes |
|---|---|---|
| Entry / UI | `src/app.js`, `src/core/Manager.js`, `src/static/` | Manager is upstream code, extended for the footwear depots |
| Legacy upstream depot | `src/core/Simulator.js`, `src/core/DataController.js`, `src/maps/`, `src/util/` | Generic A-J grid depots (DEPO-1 e2e). `FootwearSimulator` extends `Simulator` |
| Sim core | `src/core/sim/*` | `WarehouseSim`, `InformationLayer`, `MessageBus`, `constants`, `parameters` |
| Sim subsystems | `src/core/sim/subsystems/*` | `WarehouseSim` methods by subsystem (see below) |
| WMS seam | `src/core/sim/wms/*` | `WmsAdapter` contract; `LocalWms` (in-memory Sentry rules); `SentryWms` (HTTP) |
| Movement (in flight) | `src/core/sim/movement/*` | Pedestrian/vehicle behaviour model, owned by the movement branch |
| Domain helpers | `src/core/footwear/{inventory,routing,layout,TrafficGrid}.js` | Pure; used by `WarehouseSim` |
| Browser behaviour | `src/core/footwear/{Replay,Picking,PackingStation}.js` | Still run their own logic in the browser (see debts) |
| Rendering | `src/core/footwear/{building,racks,props,human,zones,StockRacks,PickNumbers,AgentMarkers,CongestionOverlay,NavigationControls,textures,util3d,Workspace}.js`, `assets/*` | Instanced; ~230 draw calls in the overview |
| Data pipeline | `scripts/convert_footwear.py`, `convert_waves.py`, `extract_cad.py`, `audit_footwear.py`, `validate_dataset.js` | Dataset folder is read-only. `waves.json` also carries the real location and operator per line; see `docs/sim/dataset-findings.md` |
| Tests | `scripts/test_*.js` (incl. `test_golden.js`, goldens in `scripts/golden/`), `scripts/sim_headless.js`, `scripts/e2e/*`, `scripts/mutation/*`, `scripts/sentry/*` | `bash scripts/verify.sh [--full] [--e2e]` runs them (fast gate; `--full` the slow pre-merge gate); `docs/testing.md` |

### WarehouseSim by subsystem

Roadmap step 5.5 (2026-12-15) split `WarehouseSim.js` (3,323 lines) by subsystem, as pure moves: each method moved
verbatim, with its comments, into a class in `src/core/sim/subsystems/` whose methods `attachMethods`
(`subsystems/shared.js`) copies onto `WarehouseSim.prototype` with their descriptors, as if written in the class
body. The classes are never instantiated: `this` is the simulator, and every field lives on it as before (state
shape, `reset()` order and random draw order unchanged; no object on the sim closes over it). A subsystem file
never requires `WarehouseSim.js`; a constant used by more than one file lives in `subsystems/shared.js`.

| File | Lines | Methods |
|---|---|---|
| `WarehouseSim.js` | 762 | constructor, `computeAnchors`, `rng`, channel helpers, `makePlanning`, `dispatchFlags`, staffing and realism setters, `reset`, `aboardAdd`, `hold`, `advance`, `step`, `stepSupervisor`, `activePickerCount` |
| `subsystems/inbound.js` | 242 | face reservations, replenishment queue, `checkBetweenWaveReceipt`, `startInboundTruck`, `allocateStagingSlot`, `stepInbound` |
| `subsystems/dispatch.js` | 393 | `releaseNextWave`, corridor and aisle helpers, `aisleContentionScore`, `stepDispatch` (and `policyDraw`) |
| `subsystems/picking.js` | 701 | `makeStop`, `returnCellFor`, `cancelPickTrip`, `finishWaveTrip`, `resequenceNextAisle`, `noteMotionStop`, `stepPickers` |
| `subsystems/forklifts.js` | 657 | aisle locks, routes, back-off and retreat, `driveForklift`, `stepForklifts`, battery, putaway assignment |
| `subsystems/packing.js` | 210 | pack station types, consolidation hand-back, packing queue, `stepPacking` |
| `subsystems/outbound.js` | 273 | `sampleWrapTime`, containers and cartons, sortation, Bay C overflow, trucks, `stepOutbound` |
| `subsystems/kpis.js` | 154 | `getKpis` |
| `subsystems/shared.js` | 20 | `WALK_SPEED`, `BREAK_SECONDS`, `attachMethods` |

Tools that name sim files: `run_arm.js` and `fork_oracle.js` `codeHash()` include `subsystems/`;
`test_rng_isolation.js` attributes draws to frames in `subsystems/` as well; mutation targets name the subsystem
file (`scripts/mutation/run_mutations.js` checks every target before a run: not found or not unique is an error).
`node scripts/test_golden.js` (11 runs, about 75 s CPU) compares the full KPI JSON and the strict state digest at
30, 90 and 240 min with goldens recorded before the split; run it after any change meant to keep behaviour.

## Performance

A 4 h headless run (RANDOM, 6 pickers, realism on, seed 9173) takes about 3.2 s of process CPU (3.9 s before the
object-shape work of 2026-12-16), of which about 1.7 s is the step loop on the main thread and most of the rest is V8
compiling the large per-tick functions (`stepPickers`, `WarehouseSim.step`, `movement/index.js` `step`, `routeStep`)
off the main thread. Objects the per-tick code reads keep one hidden class each: motion states, pickers, forklifts,
outbound trucks, the pallet jack, wait states, agent stats, kernel peers (`snapshot(peers, true)` with `simPeer()`
inputs), kernel agents (`routeStep.js` `stepAgent`) and kernel results declare every field up front, a field not set
yet being `undefined` (it reads, tests and digests as absent: `scripts/research/sim_clone.js` `stateDigest` sorts keys
and skips undefined properties). A new field on one of these objects belongs in its literal or factory, not added
later; `delete` is not used on them. The remaining recompilation comes from branches first reached late in a run
("insufficient type feedback"), not from object shapes; `node --no-turbofan` is not used.

Rules for speed work that must not change results: keep the floating-point operations that feed state in the same
order, the iteration order over agents and the random draw order; keep caches off the sim graph (a module-level
`WeakMap` keyed by the owning object, as `InformationLayer.cellId` does), or list them in `sim_clone.js`
`DERIVED_KEYS` (and remember `test_golden.js` digests in strict mode, which includes them); do not change which
aisle codes reach `TrafficGrid.aisleIdOf`. Gate with `node scripts/test_golden.js`. In the study harness,
`scripts/research/sim_clone.js` (digest and clone) and the per-tick probes of `run_arm.js` / `log_entries.js` /
`scripts/lib/movementWatch.js` were costs of the same order as the sim itself; they are gated by identical digests
and identical run records.

## Known structural debts

1. **Two simulation paths.** The browser still replays picking with `Replay.js` / `Picking.js` /
   `PackingStation.js`, while headless runs `WarehouseSim`. Phase 6C moves the browser onto
   `WarehouseSim` so both produce the same trajectories for a seed.
2. **Two implementations of the Sentry rules.** `InformationLayer` (used by the sim) and
   `wms/LocalWms` (used by the adapter tests) both encode Sentry v1.37 statuses and guards.
   Target: `InformationLayer` uses `WmsAdapter` (LocalWms by default, SentryWms optionally) and keeps
   only the parts Sentry lacks (phantom stock bookkeeping, device channels, exceptions). Until then a
   rule change must be made in both places; `scripts/test_wms_adapter.js` and
   `scripts/test_inventory.js` cover each side.
3. **Domain code under `footwear/`.** `inventory`, `routing`, `layout` and `TrafficGrid` are pure
   simulation code but sit next to three.js files.
4. **Upstream naming.** `package.json` name was `gradproj`; `Simulator`/`Manager` mix generic-depot and
   footwear concerns.

## KPI definitions

- **Inventory record accuracy (IRA)**: `recordAccuracyPct` = share of SKU-location records (cells) whose system qty equals the physical qty, the industry/literature definition. `locationAccuracyPct` rolls ~18 cells up into one rack bay and reads ~90% at ~99.4% record IRA, so do not compare it with published IRA figures.

## Unit ledger (dock-to-dock pair conservation)

`src/core/sim/unitLedger.js` (`getKpis().unitLedger`) answers "where is every pair?" at any tick:
`initialStock + received + sources == sum(stages)`; `closure` is the difference and must be 0. Every stage is
read from physical state (no rng, nothing reads the ledger back). There are no sinks: no path deletes a pair.

- **Stages:** `racks` (rack levels) → `pickerTrolleys` (tote boxes, all 8 pickers) → `packQueue`
  (consolidation records) → `packStations` (`activeJob.count`) → cartons in `bayA_openCage` → `bayA_readyCages` /
  `bayB_openPallet` (incl. while wrapping) → `bayB_readyPallets` → `bayB_shuttle` / `bayC_overflow` →
  `truck{A,B,C}_loaded` (the truck's load record) → `shipped` (manifests of departed trucks). Inbound:
  `received` → `receivingStaging` → `racks` (forklift putaway). Named exception stages (`sim.holds`, each entry
  logged as a `units.held` event, never drained by the sim): `cancelReturnHold` (batch-cancelled pairs whose SKU
  had no rack room), `exceptionHold` (pack-queue records whose order resolved with no recorded pick, and cartons
  whose pack-verify was refused), `receivingHold` (putaway excess that did not fit its cell).
- **Sources:** `initialStock`, `received` (gross, at staging unload), `phantomPickOnEmptyCell` (a box placed
  although `pick()` found an empty cell; asserted 0 in the test).
- **Handling units:** tote box `{orderId, pickedAt, cell, taskId}`; consolidation record per order; carton
  `{id, orderId, channel, units, packedAt, station}`; container `{id, kind: CAGE|PALLET|LOT, cartons[],
  enteredAt}`; truck load `{truckId, trip, containers[]}`; manifest `{truckId, bay, trip, departedAt,
  containers}`. The old outbound counters (`parcelsInCage`, `cagesReady`, `waitingBoxes`, …) are getters over
  these entities, so render and KPI code read the same fields as before.

### Order lifecycle (follows the physical units)

1. `releaseNextWave` registers an order once, the first time it appears, with its generated line count across
   every wave (`sim.orderLines`, from `expandWaveOrders`; the dataset quantities in `orderTotalLines` differ for
   4,246 orders and are used only for channel classification), and pins its channel (`sim.orderChannel`).
2. OPEN → PICKED when every line is picked or short (`InformationLayer._maybePicked`, called from complete-batch,
   short report and wave-level short). 3,996 of 32,492 orders span more than one wave (p50 1, p99 14, max 99 wave
   indices apart); their pairs wait in consolidation until the last wave's lines resolve.
3. Packing starts only when the order is PICKED and none of its pairs is aboard a trolley (`sim.orderAboard`).
   Ecom orders go into 3-pair parcels, b2b into 6-pair cartons; several stations may cartonise one order. The
   final carton (nothing left in consolidation or at another station) moves the SO to PACKED. A refused
   pack-verify sends the carton to `exceptionHold`.
4. PACKED → SHIPPED in `departTruck`, per order, when its last carton has left on a departed truck
   (`sim.orderCartonsOpen`). Carrier cut-offs per bay are a fixed timetable, first pickup + k × interval
   (`releaseTruck`): an early departure (full cage, wrapped pallet) keeps the next cut-off, and a departure at
   or after it moves to the next slot after now. They are still internal to the sim, not an exogenous
   carrier schedule.
5. A batch cancel clears the totes at once (pairs to their cell, another cell of the SKU, or
   `cancelReturnHold`), reverses the batch in the WMS (`cmdCancelBatch`), and re-queues every line as a new
   pending batch for the same wave tracker; a line with no face stock left becomes a wave-level short.
6. A pack station closed while busy hands its unfinished carton back to consolidation. A channel with no
   station (after a mid-run `orderProfile` switch) is drained by any idle station.

`scripts/test_unit_conservation.js` asserts on every tick closure, non-negative stages, monotone `shipped` and
three identities; every 10 s carton identity, the lifecycle (no pair waits for a PACKED/SHIPPED order, a
SHIPPED order's manifest pairs equal its `packedQty`, no refused pack-verify, wave trackers balance); and at
each snapshot no orphaned OPEN order, no phantom pair and `lines[].qtyPicked == pickedQty`. Dwell (F3) and
4 h → 8 h growth (F4) are fatal with `--strict` unless explained by a named buffer: consolidation of an order
that is still OPEN or has pairs aboard (bound: the order's last line), or an exception hold. G1 reports movement
gridlocks (no picker or forklift made route progress for 10 min while one is in a motion phase) and G1b single
picker stalls (one picker without route progress for 10 min); owner: movement layer, fatal only with
`--strict-movement`. They are the only excuses: on a G1 run F3/F4 excuse only pickerTrolleys, consolidation and
receiving staging pairs already there when movement stopped, and G1b only the stalled picker's own trolley
pairs, both net of the stall time. Every excused pair is printed in an audit table. Closure, the identities
and F1/F1b/F2/F5/F6 stay hard on such runs. A stress group covers batch cancels, Bay C overflow, staffing
changes with busy stations closed, an `orderProfile` switch, `reset()`, and S6: a synthetic freeze that
triggers G1 and G1b, then an order marked SHIPPED with pairs on a stalled trolley, which must still fail F1.

## Target layout (after 6C and movement are merged)

```
src/
  app/        app.js, Manager.js, static/            UI shell
  sim/        WarehouseSim, InformationLayer, MessageBus, constants, parameters,
              domain/{inventory,routing,layout,TrafficGrid}, movement/, wms/
  render/     FootwearSimulator, building, racks, props, human, zones, overlays/, assets/, util3d, textures
  legacy/     Simulator (generic depot base), DataController, maps/, util/
```

Migration order (one PR each, `git mv` only plus import fixes, `verify.sh --e2e` green after each):
1. `footwear/{inventory,routing,layout,TrafficGrid}` → `sim/domain/`.
2. Render files → `render/`; overlays grouped.
3. Upstream generic depot → `legacy/`.
4. Collapse the two Sentry rule implementations (debt 2), behind tests.

Do not start a move while a branch that edits the same files is open; git follows renames, but large
concurrent edits plus renames make reviews unreadable.

## Merge order for in-flight work

| Order | Branch | Touches | Status |
|---|---|---|---|
| 1 | Phase 6B WMS adapter | new `src/core/sim/wms/`, `scripts/sentry/` | merged (65c784b) |
| 2 | Phase 6C (put-away, packing stations, outbound, browser on WarehouseSim) | `WarehouseSim`, `sim/*`, browser files | in progress |
| 3 | Movement realism | new `sim/movement/`, motion parts of `WarehouseSim`/`TrafficGrid`/`Picking` | in progress; rebases on 6C |

Baseline before movement (main 65c784b, `test_congestion.js`, 4 h, 2 forklifts):

| Pickers | lines/h | wait % | blocks | headless |
|---|---|---|---|---|
| 1 | 115.9 | 0.0 | 0 | 4 sim-hours in ~2 s wall (~7,000× realtime) |
| 3 | 102.2 | 3.4 | 37 | |
| 6 | 85.2 | 11.5 | 191 | |
| 8 | 79.0 | 14.0 | 357 | |
