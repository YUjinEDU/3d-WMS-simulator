# Architecture

How the code is organised today (verified against the codebase on 2026-12-25), the remaining structural debts, and the
target layout. Keep this file current when modules move.

## Layers

```
 dataset (Mendeley, read-only)          CAD (Full layout.dwg)
   │ scripts/convert_*.py                 │ scripts/extract_cad.py
   ▼                                      ▼
 data/footwear.json, waves.json        data/cad_layout.json
   │                                      │
   └──── webpack copies them to dist/ ────┘          ← serve.js serves dist/ on :3001; any static host does
                     │
 ┌───────────────────┼──────────────────────────────────────────────────────────┐
 │ SIM (pure JS, no three.js, deterministic, runs headless and in the browser)  │
 │   src/core/sim/WarehouseSim.js   physical layer: agents, TRUE stock, time    │
 │   src/core/sim/subsystems/       WarehouseSim methods by subsystem (13)      │
 │   src/core/sim/movement/         two-body picker+trolley, forklifts, opt-in  │
 │                                  autonomous passing                          │
 │   src/core/sim/planning/         dispatch routing, observations, predictors, │
 │                                  swappable workRules                         │
 │   src/core/sim/InformationLayer  WMS record: SYSTEM stock, Sentry statuses   │
 │   src/core/sim/MessageBus        events, device commands, actor messages     │
 │   src/core/sim/unitLedger        dock-to-dock pair conservation              │
 │   src/core/sim/{pda,rackLift,shelfLayout,parameters,rngStreams}.js           │
 │   src/core/sim/wms/              WmsAdapter → LocalWms | SentryWms (REST)    │
 │   src/core/footwear/{inventory,routing,layout,TrafficGrid}.js  (domain, see  │
 │                                  "debts": they live under footwear/ today)   │
 └───────────────────┬──────────────────────────────────────────────────────────┘
                     │ state snapshots / commands / session views
 ┌───────────────────▼──────────────────────────────────────────────────────────┐
 │ SESSION & LAB (pure JS, shared by browser UI, CLI, Python and MCP)           │
 │   src/core/session/*             scenario contract, recording/replay,        │
 │                                  roleView, shipment trace, findings,         │
 │                                  orderTimeline, comparison, experiment       │
 │   lab/*                          local research lab (CLI, Python API, MCP)   │
 └───────────────────┬──────────────────────────────────────────────────────────┘
                     │ read-only state & views
 ┌───────────────────▼──────────────────────────────────────────────────────────┐
 │ RENDER (three.js r124)                                                       │
 │   src/core/FootwearSimulator.js  scene assembly for the footwear depots      │
 │   src/core/footwear/*            building, racks, props, human, handling,    │
 │                                  controlRoom, Replay/Picking/PackingStation  │
 │                                  (views over WarehouseSim), Monitor & panels │
 └───────────────────┬──────────────────────────────────────────────────────────┘
                     │
 UI: src/app.js → src/core/Page.js (list of warehouses, legend, loading) ; src/static/
```

Rule for new code: **sim and session never import three.js or touch the DOM.** Render reads sim state; it never
changes stock or statuses itself. Browser `Replay.js`, `Picking.js` and `PackingStation.js` drive and synchronise
from the same `WarehouseSim` instance as headless runs.

## Folders

(Moved here from the front page on 2026-12-27.)

```text
├── bin/cli.js             The command of the npm package: the page's server, or a tool of the lab
├── data/                  Derived dataset files (CC BY 4.0): layout, locations, waves
├── lab/                   Local lab: CLI (lab/cli.js), Python module, MCP server, the people and why answers
├── src/
│   ├── app.js             Browser entry of the 3D page
│   ├── ask/               My orders (/ask/, a function of the simulator): drop a file, read the answer; its engine runs the lab in the browser
│   ├── static/            index.html, styles, font
│   └── core/
│       ├── FootwearSimulator.js, Page.js, footwearLayout.js   3D scene, list of warehouses, layout loader
│       ├── footwear/      Human rig, arm IK, racks, trolleys, building, panels, TrafficGrid
│       ├── session/       Scenario contract, recordings, role views, shipment trace, findings
│       └── sim/           Deterministic core: WarehouseSim, subsystems/, movement/, planning/, wms/
├── scripts/               Tests (test_*.js, golden/, mutation/, e2e/), verify.sh, research/, modelcheck/, data converters
├── research/              Study 1 recorded summaries
├── docs/                  Product goal, design notes, model references, study 1 (index: docs/README.md)
└── serve.js               Small static server for dist/ (npm start)
```

## Module map

| Area | Files | Notes |
|---|---|---|
| Entry / UI | `src/app.js`, `src/core/Page.js`, `src/core/footwearLayout.js`, `src/static/` | `Page` lists the warehouses and opens one from the files next to the page; `footwearLayout` is the one reshaping of the dataset files (`design/static-site.md`) |
| Sim core | `src/core/sim/*` | `WarehouseSim`, `InformationLayer`, `MessageBus`, `unitLedger`, `rngStreams`, `constants`, `parameters`, `pda`, `pdaGeometry`, `rackLift`, `shelfLayout`, `layoutData` |
| Sim subsystems | `src/core/sim/subsystems/*` | 13 `WarehouseSim` subsystem modules + `shared.js` (see below) |
| Movement | `src/core/sim/movement/*` | Picker and trolley as one rig (`cart`), walking and making room (`routeStep`, `aside`, `gaps`, `following`), what is solid (`rackClearance`), trucks (`forkliftTraffic`, `vehicles`) and opt-in autonomous movement (`autonomy`, `space`, `styles`) |
| Planning & rules | `src/core/sim/planning/*` | Route candidates (`propagate`), observation seam (`observe`), wait predictors (`predictors`), study arms (`dispatchPolicies`, `studyArms`), swappable operational rules (`workRules`, `faceSelection`) |
| WMS seam | `src/core/sim/wms/*` | `WmsAdapter` contract; `LocalWms` (in-memory Sentry rules); `SentryWms` (HTTP, deferred) |
| Session & observation | `src/core/session/*` | Scenario normalization (`scenario`), reproducible recordings (`recording`), role-scoped views (`roleView`), pick-to-ship trace (`shipment`, `packingView`, `orderTimeline`), anomaly detection (`findings`), comparison/experiment/runLog/congestion |
| Local research lab | `lab/*` | Standalone local CLI (`lab/cli.js`), Python wrapper (`lab/python/warehouse_lab.py`), MCP server (`lab/mcp.js`), 20 tools driving the same `WarehouseSim` core |
| Domain helpers | `src/core/footwear/{inventory,routing,layout,TrafficGrid}.js` | Pure simulation code; used by `WarehouseSim` |
| Browser sim views | `src/core/footwear/{Replay,Picking,PackingStation,PackingGoods}.js` | Bind `WarehouseSim` into the browser workspace and synchronise 3D actors/goods from sim state |
| Browser panels & HUD | `src/core/footwear/{Monitor,FloorView,Operations,ComparisonPanel,RepeatPanel,SessionPanel,RolePanel,TerminalWindow,CongestionMap,PickerBoard,Workspace}.js` | Operational dashboards, 2D floor plan, role views, per-picker PDA window, comparison & experiment tables |
| 3D scene & animation | `src/core/footwear/{building,racks,props,human,handling,unloading,sideTransfer,controlRoom,zones,StockRacks,PickNumbers,AgentMarkers,CongestionOverlay,NavigationControls,textures,util3d}.js`, `assets/*` | Instanced rendering (~230 draw calls in overview), arm IK hand-to-cart picking/unloading, operations office |
| Data pipeline | `scripts/convert_footwear.py`, `convert_waves.py`, `extract_cad.py`, `audit_footwear.py`, `validate_dataset.js` | Dataset folder is read-only. `waves.json` also carries the real location and operator per line; see `docs/sim/dataset-findings.md` |
| Tests | `scripts/test_*.js` (incl. `test_golden.js`, goldens in `scripts/golden/`), `scripts/sim_headless.js`, `scripts/e2e/*`, `scripts/mutation/*`, `scripts/sentry/*`, `lab/test/test_lab.js` | `npm run check`, `npm test`, `npm run test:session`, `npm run test:lab`, `bash scripts/verify.sh [--full] [--e2e]`; `docs/testing.md` |

### WarehouseSim by subsystem

Roadmap step 5.5 (2026-12-15) split `WarehouseSim.js` (3,323 lines) by subsystem, as pure moves: each method moved
verbatim, with its comments, into a class in `src/core/sim/subsystems/` whose methods `attachMethods`
(`subsystems/shared.js`) copies onto `WarehouseSim.prototype` with their descriptors, as if written in the class
body. Subsequent phases added `packers.js`, `scanning.js` and `disruptions.js` using the same pattern. The classes
are never instantiated: `this` is the simulator, and every field lives on it as before. A subsystem file never
requires `WarehouseSim.js`; a constant used by more than one file lives in `subsystems/shared.js`.

| File | Lines | Methods / responsibility |
|---|---|---|
| `WarehouseSim.js` | 834 | constructor, `computeAnchors`, `rng`, channel helpers, `makePlanning`, `dispatchFlags`, staffing/realism setters, `reset`, `aboardAdd`, `hold`, `advance`, `step`, `stepSupervisor`, `activePickerCount` |
| `subsystems/inbound.js` | 243 | face reservations, replenishment queue, `checkBetweenWaveReceipt`, `startInboundTruck`, `allocateStagingSlot`, `stepInbound` |
| `subsystems/dispatch.js` | 426 | `releaseNextWave`, corridor/aisle helpers, `aisleContentionScore`, `stepDispatch` (and `policyDraw`) |
| `subsystems/picking.js` | 735 | `makeStop`, `returnCellFor`, `cancelPickTrip`, `finishWaveTrip`, `resequenceNextAisle`, `noteMotionStop`, `stepPickers` |
| `subsystems/scanning.js` | 199 | opt-in physical PDA scan loop (`scanRule: physical`): `startScanning`, `scanPick`, `grabBox`, `readLabel`, `putBack`, `placeHeld` |
| `subsystems/forklifts.js` | 784 | aisle locks, routes, back-off/retreat, `driveForklift`, `stepForklifts`, battery, putaway, opt-in two-stop rack lift (`rackLift.js`) |
| `subsystems/packing.js` | 246 | pack station types, consolidation hand-back, packing queue, `stepPacking` |
| `subsystems/packers.js` | 514 | handled packing flow (`packFlow: handled`): reserved tables, pair-by-pair shelf unload, step packing, carton carting to bays |
| `subsystems/outbound.js` | 410 | `sampleWrapTime`, containers and cartons, sortation, Bay C overflow, trucks, manifests, `stepOutbound` |
| `subsystems/line.js` | 223 | flow `line` (`packFlow`, browser default): `setupLine`, `stepBelt`, `stepLinePackers`, right of way behind the benches, `putOnLine`, `lineKpis` |
| `subsystems/dockWork.js` | 556 | flow `line`: build area, lanes, dock workers and the jobs they choose, cage and pallet jack as rigs |
| `subsystems/yardTrucks.js` | 166 | flow `line`: trucks that drive over the yard (`yard/site.js`), timetable, one manoeuvre at a time |
| `subsystems/disruptions.js` | 311 | scheduled/reversible operational disruptions (aisle closure, picker exit, forklift fault, pack halt, stock drift, order surge, WMS outage/lag) |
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

Since the movement rebuild of 2026-12-26 the same run takes about 5.2 s of process CPU, twice the time before it (2.6 s
on the same idle PC): picker and trolley are tried as one body at every step. It was 6.4 s until the geometry skipped
racks that are plainly out of reach (`movement/rackClearance.js`, before the exact test and with the same arithmetic),
`TrafficGrid` built its cell names only when somebody asks, and `rerouteVisits` computed each visit's depth once. All
three leave every golden digest as it was, and so do 25 runs of 4 h under the settings the goldens do not cover
(`line`, `handled`, two-stop lift, both field modes), compared every 30 min with the engine before.

Rules for speed work that must not change results: keep the floating-point operations that feed state in the same
order, the iteration order over agents and the random draw order; keep caches off the sim graph (a module-level
`WeakMap` keyed by the owning object, as `InformationLayer.cellId` does), or list them in `sim_clone.js`
`DERIVED_KEYS` (and remember `test_golden.js` digests in strict mode, which includes them); do not change which
aisle codes reach `TrafficGrid.aisleIdOf`. Gate with `node scripts/test_golden.js`. In the study harness,
`scripts/research/sim_clone.js` (digest and clone) and the per-tick probes of `run_arm.js` / `log_entries.js` /
`scripts/lib/movementWatch.js` were costs of the same order as the sim itself; they are gated by identical digests
and identical run records.

## Known structural debts

1. **Partial WMS rule duplication (transition guards unified).** Sentry v1.37 status guards and
   transitions now live in a single canonical module (`src/core/sim/wms/rules.js`) imported by both
   `InformationLayer` and `wms/LocalWms`. Full delegation of `InformationLayer` through `WmsAdapter`
   (keeping only phantom stock, device channels and exceptions on top) remains the final step.
2. **Domain code under `footwear/`.** `inventory`, `routing`, `layout` and `TrafficGrid` are pure
   simulation code but sit next to three.js files.
3. **Static type-check coverage.** `npm run check:types` now checks `src/core/session/scenario.js`
   in `--strict` mode plus all 20 session modules and `src/core/sim/wms/rules.js` via
   `tsconfig.session.json`; expanding `checkJs` across `src/core/sim/` remains open.

*(Resolved: **Single simulation path.** The browser now drives and synchronises strictly from
`WarehouseSim` via `Replay.js`, `Picking.js` and `PackingStation.js`; browser and headless produce
identical state for the same scenario and seed.)*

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

## Target layout

```
src/
  app/        app.js, Page.js, static/               UI shell
  sim/        WarehouseSim, InformationLayer, MessageBus, constants, parameters,
              domain/{inventory,routing,layout,TrafficGrid}, subsystems/, movement/, planning/, wms/
  session/    scenario, recording, roleView, shipment, findings, comparison, ...
  render/     FootwearSimulator, building, racks, props, human, handling, controlRoom,
              zones, overlays/, panels/, assets/, util3d, textures
```

Migration order (one PR each, `git mv` only plus import fixes, `npm test` + browser e2e green after each):
1. `footwear/{inventory,routing,layout,TrafficGrid}` → `sim/domain/`.
2. Render files & panels → `render/`.
3. Collapse the two Sentry rule implementations (debt 1), behind tests.

Do not start a file-move PR while another branch is actively editing `movement/` or `footwear/`; git follows
renames, but large concurrent edits plus renames make reviews and merges conflict-prone.

## Completed foundational merges

| Order | Milestone | Touches | Status |
|---|---|---|---|
| 1 | Phase 6B WMS adapter | `src/core/sim/wms/`, `scripts/sentry/` | merged (`65c784b`) |
| 2 | Phase 6C browser on `WarehouseSim` + packing/outbound | `WarehouseSim`, `subsystems/*`, `Replay`/`Picking`/`PackingStation` | merged |
| 3 | Movement realism (two-body, forklift yield, liveness) | `src/core/sim/movement/`, `TrafficGrid` | merged |
| 4 | Phases 5–9 ops monitor, roles, disruptions, workRules, findings | `src/core/session/*`, `subsystems/disruptions.js`, `planning/workRules.js` | merged |
| 5 | Research lab (`lab/`), autonomous movement, physical PDA, rack lifts, pick-to-ship trace, operations office | `lab/*`, `movement/{autonomy,space,styles}.js`, `subsystems/{scanning,packers}.js`, `pda.js`, `rackLift.js`, `TerminalWindow.js`, `controlRoom.js`, `handling.js` | merged (`8e50a2a`, `fcf2015`, `96b7499`) |

Baseline before movement (main 65c784b, `test_congestion.js`, 4 h, 2 forklifts):

| Pickers | lines/h | wait % | blocks | headless |
|---|---|---|---|---|
| 1 | 115.9 | 0.0 | 0 | 4 sim-hours in ~2 s wall (~7,000× realtime) |
| 3 | 102.2 | 3.4 | 37 | |
| 6 | 85.2 | 11.5 | 191 | |
| 8 | 79.0 | 14.0 | 357 | |
