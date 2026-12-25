<div align="center">

# 3D WMS Simulator

[Run your own orders](lab/README.md) · [연구 도구 사용 예시](lab/recipes/ko.md) · [현장 동작 관찰](docs/field-ko.md) · [3D 피킹 동작 검토](docs/handling-ko.md)

**A browser-based 3D warehouse research simulator with a deterministic headless core.**

[한국어로 시작하기](docs/start-ko.md) · [업무 화면과 재현](docs/monitor-ko.md) · [개발 로드맵](docs/development-ko.md) · [에이전트 작업 지침](AGENTS.md)

[![Node](https://img.shields.io/badge/node-%E2%89%A517-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![three.js](https://img.shields.io/badge/three.js-r124-000000?logo=three.js&logoColor=white)](https://threejs.org/)
[![Code licence](https://img.shields.io/badge/code-ISC-blue)](#license)
[![Data licence](https://img.shields.io/badge/data-CC%20BY%204.0-lightgrey)](#dataset-the-data-behind-the-simulation)
[![Tests](https://img.shields.io/badge/tests-npm%20test-brightgreen)](docs/testing.md)

<img src="docs/img/intro/overview.jpg" alt="Overview of the simulated warehouse: rack block, I/O picking station, packing and consolidation, receiving and shipping docks" width="100%">

**한국어 인수인계 안내: [`docs/handoff.md`](docs/handoff.md)**

[Demo](#demo) · [Movement](#picker-movement-and-interaction) · [Quick start](#quick-start) · [Features](#features) · [How it works](#how-it-works) · [Project layout](#project-layout) · [Testing](#testing) · [New here?](#new-here-start-here) · [Docs](docs/README.md)

</div>

---

The rack layout is calibrated to the CAD drawing of a **public order-picking dataset**. Wave picking replays the real pick lines, and a synthetic inventory model drives picking, forklift replenishment, receiving, packing and shipping, dock to dock. The same simulation core runs in the browser (for watching) and headless in Node (for experiments), and gives identical results for the same seed.

> [!NOTE]
> **Data honesty.** Pick lines, waves, orders, locations and the rack layout come from the dataset.
> Stock quantities are **synthetic**: the dataset has none, and the model assumes 1 pair per shoe box and 6 per case.
> The packing/consolidation area, floor zones and props are **illustrative** additions that are not in the CAD drawing.
> See [`scripts/e2e/REPORT.md`](scripts/e2e/REPORT.md) for the full breakdown.

## Demo

<div align="center">
  <a href="docs/img/intro/demo.mp4"><img src="docs/img/intro/demo-teaser.gif" alt="16-second preview: top view with picker routes, then the follow camera behind a picker" width="90%"></a>
  <br><sub>16-second preview. <a href="docs/img/intro/demo.mp4"><b>Full 3-minute video (MP4, 720p)</b></a>: top view with routes, follow camera, packing, aisles.</sub>
</div>

## Screenshots

<table>
  <tr>
    <td width="33%"><img src="docs/img/intro/floor.jpg" alt="Floor view with forklift, trolleys and the packing area"></td>
    <td width="33%"><img src="docs/img/intro/picker-follow.jpg" alt="Follow camera behind a picker with a trolley at the staging area"></td>
    <td width="33%"><img src="docs/img/intro/aisle-inspect.jpg" alt="Inside an aisle with a location tooltip: class, pick history, synthetic stock"></td>
  </tr>
  <tr>
    <td align="center"><sub>Floor: forklifts, trolleys, I/O station, packing</sub></td>
    <td align="center"><sub>Follow camera (<kbd>V</kbd>) behind a picker</sub></td>
    <td align="center"><sub>Aisle view with a location tooltip</sub></td>
  </tr>
</table>

## Picker movement and interaction

Pickers are not dots on a graph. Each one is a person pushing a trolley through 1.47 m two-way aisles shared with other pickers and two forklifts, and the simulation decides, every 0.25 s, who moves, who waits and who steps aside.

<img src="docs/img/intro/topview-routes.jpg" alt="Top view: each picker's route drawn in its colour with numbered pick stops; P3 shows a WAIT badge at an aisle mouth; packers PK1-PK4 at the packing tables" width="100%">

<sub>Top view (<kbd>T</kbd>): every picker's issued route in its own colour, its pick stops numbered in order, and a <b>WAIT</b> badge on a picker held at an aisle mouth (P3). PK1–PK4 are the packers.</sub>

### Avoiding and waiting, step by step

Three test scenes from `scripts/movement_scenes.js`, run by the simulator's own movement code (`src/core/sim/movement`, `TrafficGrid`) on a small test floor. Each GIF shows the eye view and the top view with every agent's trail; time runs about 3× faster.

| | |
|---|---|
| <img src="docs/img/intro/move-aisle.gif" alt="Two pickers with trolleys meet at a 1.47 m aisle: one waits at the aisle end until the other has come out, then goes in"> | **Two trolleys, one aisle.** Two carts cannot pass in a 1.47 m aisle. The second picker stops in the waiting bay beside the aisle end for about 8 s until the first has come out, then enters. Closest approach 0.69 m. |
| <img src="docs/img/intro/move-lift.gif" alt="An order-picker truck slows and stops short of a person in its lane, then drives on once the person has stepped out"> | **Truck and walker.** An order-picker truck approaching a person in its lane slows down and stops about 3 m short; once the person has walked out of the lane it drives on. Closest gap 1.29 m. In the full simulation the picker is the one who gives way: a picker in a forklift's lane steps into a free aisle opening (`refuge for forklift FL1`) and returns to its route afterwards. |
| <img src="docs/img/intro/move-lanes.gif" alt="Ten walkers in two opposing groups pass each other, every encounter on the right"> | **Keep right.** Ten walkers in two opposing groups pass each other; all 25 encounters are on the right, closest 0.57 m. Each walker starts steering more than 3.4 s before a predicted contact (a test requirement). |

<table>
  <tr>
    <td width="50%"><img src="docs/img/movement/corner-encounter.png" alt="Three pickers with trolleys meeting at a corridor corner"></td>
    <td width="50%"><img src="docs/img/movement/picker-staging.png" alt="Six pickers lined up with their trolleys at the staging area before a wave"></td>
  </tr>
  <tr>
    <td align="center"><sub>Corridor encounter: pickers pass and give way around each other's trolleys</sub></td>
    <td align="center"><sub>Staging: pickers collect trolleys and totes before the wave starts</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/movement/turn-clearance.png" alt="Follow camera: a picker turning out of an aisle with the trolley clear of the racks"></td>
    <td width="50%"><img src="docs/img/movement/movement-squeeze-eye.png" alt="Test fixture: a picker squeezing past a parked trolley in a narrow aisle"></td>
  </tr>
  <tr>
    <td align="center"><sub>Aisle-mouth turn: the trolley is swung out without touching the racks</sub></td>
    <td align="center"><sub>Test fixture: passing a parked trolley with 0.097 m to spare</sub></td>
  </tr>
</table>

| Behaviour | What the simulation does |
|---|---|
| **Picker + trolley as two bodies** | The trolley is pushed 1.02 m ahead (or pulled behind). To reverse inside an aisle the picker stops, turns in place and switches from push to pull; the trolley never flips through the picker or clips a rack. |
| **Aisle queues in arrival order** | Two trolleys cannot pass in an aisle. Pickers wanting the same aisle queue at the mouth or in a rack-end pocket and enter in the order they arrived; nobody overtakes a waiter. Same-direction pickers follow in a convoy with a speed-dependent gap. |
| **Pickers yield to forklifts** | A forklift locks the aisle its body is in. A picker standing in a truck's lane steps into the nearest free aisle opening, waits for it to pass, then walks back and continues its route. |
| **Deadlocks are detected and broken** | A wait-for graph over pickers and forklifts finds cycles; the picker yields, and a cycle with a forklift that stands for 60 s is broken by the member that joined last (a forklift retreats). |
| **Checked on every tick** | The liveness watch flags gridlock, stalls, silent stops and overtakes over 528 runs; the collision gate checks that no trolley, body or rack overlaps. |

### Why is a picker waiting?

A blocked agent gets a **WAIT** badge above its head, and the follow camera (<kbd>V</kbd>) shows the reason in its status line, e.g. `… · WAIT (aisle queue (P5))`. The heat map (<kbd>M</kbd>) shows where waiting time builds up on the floor, and the panel shows the share of picker time spent waiting.

| Status text | Meaning |
|---|---|
| `aisle queue (P5)` | Waiting its turn: P5 queued for this aisle first (entry is in arrival order) |
| `aisle busy (P2)` | P2 is working in the aisle in a way that cannot be followed (opposite direction, or picking) |
| `queued behind P4` | Following P4 in single file; the cell ahead is taken |
| `forklift FL1 in aisle` | A forklift is in, or waiting for, the aisle; pickers never enter then, not even on foot |
| `refuge for forklift FL1` | Stepped into an aisle opening to let a forklift pass; returns to its route afterwards |
| `refuge of P1 in aisle mouth` | P1 is standing in this aisle mouth to let a forklift pass; wait until it steps out |
| `waiting for P2 to clear aisle` | (forklift) A picker is still in the aisle the truck needs |
| `acknowledging yield`, `yielding (backoff)` | Short pauses while two agents agree who goes first, or after a wait-for cycle was broken |

Rules, constants and their evidence: [`docs/sim/movement-behaviour.md`](docs/sim/movement-behaviour.md). The collision audit: [`docs/sim/trolley-collision-audit.md`](docs/sim/trolley-collision-audit.md).

## Quick start

```bash
git clone https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
npm ci

# The build script scopes the legacy OpenSSL provider to the webpack process.
npm run build
npm start                      # mock backend + static files on http://localhost:3001

npm test                       # fast gate: golden regression + headless tests (~90 s)
```

Everything needed to build, run and test is in the repository: the derived data in `data/` is committed, and no external dataset is required. A fresh clone passes `npm test` as is.

<details>
<summary>Run one headless simulation (no browser)</summary>

```bash
node scripts/sim_headless.js --hours 4 --pickers 6 --strategy RANDOM --seed 9173 --json
```

Prints the KPIs of a 4-hour run (lines per hour, picker wait share, short lines, shipped orders, ...).
The same seed always gives the same result.
</details>

## Features

| | |
|---|---|
| **Picking & PDA** | Wave-batch picking with routing along the aisle graph, up to 27 items per trolley, several pickers at once. Opt-in physical PDA scanning (`scanRule: physical`) gates each box with barcode verification, faults and retries, plus arm-IK hand-to-cart picking and unloading. |
| **Traffic** | 1.47 m two-way aisles that two trolleys cannot pass in; aisle locks, wait-for cycle detection, pickers step aside for forklifts. Opt-in autonomous movement (`moveRule: autonomous`) adds passing, overtaking, curved corners and per-picker styles. Liveness is checked on every tick in tests. |
| **Stock & lifts** | Demand-driven SKU replenishment by forklift (with opt-in two-stop upper-rack lifting, `liftRule: two-stop`); batched receiving trucks; a WMS record (system stock, statuses) kept separate from physical stock, so record errors are the gap between them. |
| **Packing and shipping** | Order consolidation and cartonisation at packing tables, then cages/pallets to the shipping bays. In the browser default (`packFlow: handled`), packers reserve tables, pack in steps and cart cartons to the bay, and every individual pair is traced from tote to departed truck. |
| **Rendering & operations** | Instanced rendering (~230 draw calls in the overview), top view, follow camera, walk mode, heat map, 2D floor plan, per-picker PDA window, role-scoped views, operations office (<kbd>5</kbd>), and reproducible recordings/comparisons. |
| **Research lab & harness** | Standalone local research lab (`lab/`: CLI, Python API, MCP server, 17 tools) for custom orders, comparisons and policy benchmarks, alongside the Study 1 dispatch-routing harness (see [Research](#research-study-1)). |

### Controls

| Key | Action | Key | Action |
|---|---|---|---|
| <kbd>T</kbd> | Top view (again: back to orbit) | <kbd>1</kbd>–<kbd>5</kbd> | Overview, I/O station, shipping docks, busiest aisle, operations office |
| <kbd>V</kbd> | Follow camera, cycle agents | <kbd>C</kbd> | Change follow camera |
| <kbd>F</kbd> | Walk mode (<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>, <kbd>Q</kbd>/<kbd>E</kbd>) | <kbd>M</kbd> | Congestion heat map |
| <kbd>H</kbd> | Help | <kbd>Esc</kbd> | Leave the follow camera |

## How it works

```mermaid
flowchart LR
    data[("data/<br/>footwear.json · waves.json · cad_layout.json")] --> sim
    subgraph sim["src/core/sim — deterministic core (no three.js, no DOM)"]
        direction TB
        step["step(dt = 0.25 s)"] --> sup[supervisor] --> inb[inbound] --> dis[dispatch] --> fl[forklifts] --> pk[pickers] --> pack[packing] --> out[outbound] --> guard[deadlock guard]
    end
    sim --> render["Browser: src/core/FootwearSimulator.js<br/>three.js scene, reads sim state only"]
    sim --> headless["Node: scripts/sim_headless.js<br/>tests and research runs"]
```

- **Sim vs render.** `src/core/sim/` is pure, deterministic JavaScript. The renderer only reads its state, so the browser and the headless runner run the same code.
- **Subsystems.** `WarehouseSim.js` holds the constructor, `reset()` and the tick. The step methods live in `src/core/sim/subsystems/*.js` (inbound, dispatch, forklifts, picking, scanning, packing, packers, outbound, disruptions, KPIs).
- **Two layers of truth.** Physical state (true inventory, agents, units) vs the WMS record (`InformationLayer`); all WMS access goes through `wms/WmsAdapter` (`LocalWms`).
- **Randomness.** Named, event-keyed random streams (`rngStreams.js`): changing one factor moves no unrelated draw.

Full module map: [`docs/architecture.md`](docs/architecture.md). Movement rules: [`docs/sim/movement-behaviour.md`](docs/sim/movement-behaviour.md).

## Project layout

```text
├── data/                  Derived dataset files (CC BY 4.0): layout, locations, waves
├── src/
│   ├── app.js             Browser entry
│   ├── static/            index.html, styles, font
│   └── core/
│       ├── FootwearSimulator.js   Browser app: scene, HUD, cameras
│       ├── footwear/      three.js scene parts, panels, arm IK handling, TrafficGrid, routing
│       ├── session/       Scenario contract, recordings, role views, shipment trace, findings
│       └── sim/           Deterministic simulation core
│           ├── WarehouseSim.js    Constructor, reset, tick order
│           ├── subsystems/        inbound, dispatch, forklifts, picking, scanning, packing, packers, outbound, disruptions, kpis
│           ├── movement/          two-body picker + trolley, forklift traffic, rack clearance, opt-in autonomy/corners
│           ├── planning/          route candidates, observations, predictors, study arms, swappable workRules
│           └── wms/               WmsAdapter, LocalWms (SentryWms REST: deferred)
├── lab/                   Local research lab: CLI, Python API, MCP server, custom orders & benchmarks
├── scripts/
│   ├── verify.sh          The test runner (fast and full gates)
│   ├── test_*.js          Headless tests;  golden/  recorded regression outputs
│   ├── mutation/          Mutation runner (every mutant must be killed)
│   ├── e2e/               Browser checks via Chrome DevTools Protocol
│   ├── research/          Study harness: run_arm, pilot, tune, fork oracle
│   └── convert_*.py, extract_cad.py   Rebuild data/ from the original dataset
├── research/              Study 1 recorded summaries and the occupancy pipeline sketch
├── docs/                  Design notes, reports, study design, literature
└── CLAUDE.md              Working rules for coding agents (also a good summary for humans)
```

## Testing

| Command | What it checks | Time |
|---|---|---|
| `npm test` | Golden regression (KPIs + state digest byte-identical), then build and all headless tests in reduced form | ~90 s |
| `npm run test:full` | Slow pre-merge gate: full liveness sweep (528 runs), 4 h collision gate, mutation runner, browser e2e | ~17 min |
| `npm run test:e2e` | Fast gate + browser checks (needs Chrome; set `CHROME_PATH`) | ~3 min |
| `npm run test:docs` | Every relative link and `docs/` path in the docs resolves | < 1 s |

`VERIFY_JOBS=N` sets the parallelism (default 5). What each test catches, and why it sits in the fast or the slow gate: [`docs/testing.md`](docs/testing.md).

> [!IMPORTANT]
> A behaviour-preserving change (refactor, optimisation) must keep `npm run test:golden` byte-identical. Re-record the goldens (`node scripts/test_golden.js --record`) only for an intended behaviour change, and say so in the commit.

## Research: study 1

Congestion-aware routing decided once at dispatch: when a picker is sent out, choose the pick route using what the WMS knows about the routes already issued, and never change it afterwards. Arms: F0 (shortest route), M1 (rule predictor), M2 (projection predictor); a learned arm M3 is not built yet.

- Design and frozen analysis plan: [`docs/study1/experiment-design.md`](docs/study1/experiment-design.md)
- Status and next steps: [`docs/roadmap.md`](docs/roadmap.md)
- Seed partitions: development 11001–11039, fit 13001–13024, tune 14001–14010. **Seeds 15001 and up are the reserved test partition: do not run or read them before the confirmatory run.**
- Recorded study runs are tied to a hash of `src/core` and `scripts/research`. The code was refactored after the last recorded runs (tag `study-env-2026-12-15`), so the environment check, fit and tune runs must be re-run before the experiment.

## New here? Start here

0. **Korean speakers:** read [`docs/handoff.md`](docs/handoff.md) first (한국어 인수인계 안내).
1. **Run it.** Quick start above, then open http://localhost:3001, press **Play**, and try <kbd>T</kbd>, <kbd>V</kbd> and <kbd>1</kbd>–<kbd>4</kbd>.
2. **Read in this order.** [`docs/roadmap.md`](docs/roadmap.md) (where things stand) → [`docs/architecture.md`](docs/architecture.md) (code map) → [`docs/testing.md`](docs/testing.md) (test layers) → [`CLAUDE.md`](CLAUDE.md) (project rules in one page). The full index is [`docs/README.md`](docs/README.md).
3. **Make a change safely.** Work on a branch, run `npm test` before every commit and `npm run test:full` before merging. Do not push in the same command as a test run; read the result first.
4. **Pick up the next work.** The "Order of work" and "Steps" sections of the roadmap list what is open: re-running the study environment records, then the study 1 experiment; open movement items 2.5b–2.5d; exogenous clocks (step 3) and physical hand-offs (step 4).

> [!TIP]
> If you use a coding agent (e.g. Claude Code), it reads [`CLAUDE.md`](CLAUDE.md) automatically: commands, architecture and the rules above in one place.

### Known limitations

- Stock quantities, pick and travel times are model assumptions, calibrated to literature, not to this site ([`docs/sim/calibration.md`](docs/sim/calibration.md)).
- About 15% of lines are short because the dataset's slotting table does not match its demand ([`docs/sim/dataset-findings.md`](docs/sim/dataset-findings.md)).
- Real wave timestamps are not used yet; in the headless default (`packFlow: direct`) packing is a timer, while in the browser default (`packFlow: handled`) packers are modelled as workers with tables and carts (receiving and shipping clerks remain timers, and cage/Bay C pushers do not block traffic).
- Hand/box contact and upper-rack side transfer are visual approximations; physical contact forces are not simulated.

## Sources, credits and licences

### Dataset (the data behind the simulation)
> Furlan de Assis, R. (2024). *Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company* (Version 1) [Data set]. Mendeley Data. https://doi.org/10.17632/pf2w725pw3.1 — licence **CC BY 4.0**.

Files in `data/` are **derived** from it, with changes:
- `footwear.json` and `waves.json` are built by `scripts/convert_footwear.py` (from `Storage_Location.csv`, the four `*_Storage.csv` strategies, `Support_Points_Navigation.csv` and `Product.csv`) and `scripts/convert_waves.py` (from `Picking_Wave.csv` and `Customer_Order.csv`).
- `cad_layout.json` is extracted from `Full layout.dwg` by `scripts/extract_cad.py`. The DWG is first converted to DXF with LibreDWG; LibreDWG is used as an external tool only and is not distributed.

The original dataset files are not redistributed here. Download them from the DOI above (needed only to rebuild `data/`).

### Data article (process description, rack and box dimensions)
> Furlan de Assis, R., de Paula Ferreira, W., & Ouhimmou, M. (2025). Order picking dataset from a warehouse of a footwear manufacturing company. *Data in Brief*, 61, 111837. https://doi.org/10.1016/j.dib.2025.111837 — article licence **CC BY-NC 4.0** (per Crossref), unlike the dataset (CC BY 4.0). We only cite facts from it (process description, dimensions); no article text or figures are reproduced.

### Original code base
This project started as a fork of **[confxsd/3d-warehouse-simulator](https://github.com/confxsd/3d-warehouse-simulator)** ("Visualisation for slotting in logistics warehouses", Serhat Vural).
- The upstream history is kept in this repository, and its last upstream commit is tagged `upstream-confxsd`.
- The upstream repository has no LICENSE file; its `package.json` declares `"license": "ISC"`.
- `src/static/collector_guy.obj` (a 3ds Max export used by the legacy `Simulator.js`) comes from upstream, and its origin and licence are unknown. It is not used by the footwear simulator and is planned for removal.

### Referenced software
- [three.js](https://threejs.org/) r124 — MIT. [Express](https://expressjs.com/) — MIT. webpack — MIT.
- [Sentry WMS](https://github.com/hightower-systems/sentry-wms) — Apache-2.0, © hightower-systems. Planned optional WMS backend (integration deferred). It runs as a separate service through its REST API, and none of its code is copied into this repository. Its receiving, put-away, picking, packing and shipping process is used as the reference for the simulated workflow.

### What is real, synthetic or illustrative
- **Real (dataset):** locations, slotting strategies, waves, customer orders, the navigation graph, and the CAD rack/hall geometry.
- **Synthetic (model assumptions):** on-hand quantities (seeded), pick and travel times, the replenishment and receiving rules, and congestion.
- **Illustrative (not in the CAD drawing):** the packing/consolidation area, floor zones, equipment models and props.

The detailed breakdown is in `scripts/e2e/REPORT.md`.

## License
- New code in this repository: ISC, following the original project's declaration.
- Derived data in `data/`: CC BY 4.0, with attribution as above. Changes: format conversion, CAD extraction, and the synthetic fields added by the simulator, which are marked as such.
- Third-party components keep their own licences.
