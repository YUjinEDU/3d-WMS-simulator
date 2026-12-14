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
| WMS seam | `src/core/sim/wms/*` | `WmsAdapter` contract; `LocalWms` (in-memory Sentry rules); `SentryWms` (HTTP) |
| Movement (in flight) | `src/core/sim/movement/*` | Pedestrian/vehicle behaviour model, owned by the movement branch |
| Domain helpers | `src/core/footwear/{inventory,routing,layout,TrafficGrid}.js` | Pure; used by `WarehouseSim` |
| Browser behaviour | `src/core/footwear/{Replay,Picking,PackingStation}.js` | Still run their own logic in the browser (see debts) |
| Rendering | `src/core/footwear/{building,racks,props,human,zones,StockRacks,PickNumbers,AgentMarkers,CongestionOverlay,NavigationControls,textures,util3d,Workspace}.js`, `assets/*` | Instanced; ~230 draw calls in the overview |
| Data pipeline | `scripts/convert_footwear.py`, `convert_waves.py`, `extract_cad.py`, `audit_footwear.py`, `validate_dataset.js` | Dataset folder is read-only. `waves.json` also carries the real location and operator per line; see `docs/dataset-findings.md` |
| Tests | `scripts/test_*.js`, `scripts/sim_headless.js`, `scripts/e2e/*`, `scripts/mutation/*`, `scripts/sentry/*` | `bash scripts/verify.sh [--e2e]` runs them all |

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
`initialStock + received + sources == sum(stages) + sum(sinks)`; `closure` is the difference and must be 0.
Stages are read from physical state; sources/sinks and the outbound unit slots live in `sim.unitFlow`
(observation only, no rng, nothing reads it back). One tote box, queue box and job count is one pair.

- **Stages:** `racks` (rack levels) → `pickerTrolleys` (stepPickers pick, all 8 pickers) → `packQueue`
  (unload; `rec.count`) → `packStations` (`activeJob.count`) → `bayA_openCage` → `bayA_readyCages` /
  `bayB_openPallet` (incl. while wrapping) → `bayB_readyPallets` → `bayB_shuttle` / `bayC_overflow` →
  `truck{A,B,C}_loaded` (docked or departing; the WMS already says SHIPPED) → `shipped` (truck reached
  "away"). Inbound: `received` → `receivingStaging` → `racks` (forklift putaway). Batch cancel moves pairs
  trolley → racks.
- **Sources:** `initialStock`, `received` (gross, at staging unload), `phantomPickOnEmptyCell` (a box is
  placed even when `pick()` found an empty cell), `stagingClampCreated` (the `Math.max(0, …)` clamp on
  `stagingUnits`).
- **Sinks:** `putawayExcessDiscarded` (pairs that do not fit the target cell), `packQueueExceptionDropped`
  (queue records deleted when the SO has `pickedQty === 0`), `cancelledTrolleyCleared` (pairs still aboard
  after a batch cancel, wiped by the next `assignBatch`).
- `scripts/test_unit_conservation.js` asserts closure, non-negative stages and monotone `shipped`/sinks on
  every tick and prints findings (stranded, shipped vs packedQty, dwell, 4 h → 8 h growth); `--strict`
  makes findings fatal. A stress group (batch cancels, Bay C overflow, staffing changes, `reset()`)
  runs the same assertions on the edge paths.
- Stranded pack-queue pairs (F1) all belong to orders that span more than one wave: `releaseNextWave`
  registers `expectedLines` wave by wave, so wave 1's lines alone take the SO to PICKED → PACKED →
  SHIPPED, and a later wave's lines join a SHIPPED SO that the `status === OPEN` guard in
  `cmdCompleteBatch` never reopens. The 3/6-boxes-per-job limit in `pullNextPackingJob` is a second
  path through the same gate (PACKED after the first job, then shipped by order id). After a batch
  cancel, queued pairs can also sit behind an OPEN SO with no work left (F1b).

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
