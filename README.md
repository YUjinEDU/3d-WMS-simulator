<div align="center">

# 3D WMS Simulator

**English** · [한국어 (README.ko.md)](README.ko.md)

**A browser-based 3D warehouse operations & research simulator with a deterministic headless core.**

[![Node](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![three.js](https://img.shields.io/badge/three.js-r124-000000?logo=three.js&logoColor=white)](https://threejs.org/)
[![Research Lab](https://img.shields.io/badge/lab-CLI%20%C2%B7%20Python%20%C2%B7%20MCP-0f766e)](lab/README.md)
[![Code licence](https://img.shields.io/badge/code-MIT-blue)](#license)
[![Data licence](https://img.shields.io/badge/data-CC%20BY%204.0-lightgrey)](#dataset-the-data-behind-the-simulation)
[![Tests](https://img.shields.io/badge/tests-npm%20test-brightgreen)](docs/testing.md)

[Quick Start](#quick-start) · [Live Preview](#live-preview) · [3D Visuals](#3d-visual-showcase) · [Movement & Physics](#picker-movement-and-interaction) · [Research Lab](#local-research-lab-cli--python--mcp) · [Architecture](#how-it-works) · [Docs](docs/README.md)

[한국어 시작 안내](docs/start-ko.md) · [현장 동작 관찰](docs/field-ko.md) · [업무 화면·재현](docs/monitor-ko.md) · [연구 도구 예시](lab/recipes/ko.md) · [인수인계 안내](docs/handoff.md)

<br>

<img src="docs/img/intro/overview.jpg" alt="3D WMS Simulator overview: CAD-calibrated selective pallet racks, I/O picking station, packing benches, receiving and shipping docks" width="100%">

</div>

---

## Why 3D WMS Simulator?

Most warehouse simulators either render simplified dots on a 2D grid or lock physics behind opaque, non-reproducible 3D engines. **3D WMS Simulator** combines a **pure, deterministic Node/browser simulation core** with a **CAD-calibrated PBR 3D warehouse** so operators and researchers can inspect every pair of shoes, every aisle conflict, and every WMS record discrepancy — down to the exact `0.25 s` tick.

<table>
  <tr>
    <td width="50%" valign="top">
      <b>1. Deterministic Core, Browser &amp; Headless</b><br>
      The exact same JavaScript engine drives the 3D browser view and headless Node batch runs. Same seed, byte-identical results — verified on every commit by golden state digests.
    </td>
    <td width="50%" valign="top">
      <b>2. Dock-to-Dock Pair-Level Traceability</b><br>
      Every individual pair keeps its identity from <code>Rack → PDA Scan → Tote → Hand-off Shelf → Packing Carton → Bay → Truck</code>, with physical stock strictly separated from the WMS record.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>3. Articulated 23-Bone Workers &amp; Real Cart Physics</b><br>
      The trolley turns about its own centre while the picker walks round it at the bar, hands grip the push-bar and cartons via two-link arm IK, and analytical ground-contact keeps boots planted flat on the floor.
    </td>
    <td width="50%" valign="top">
      <b>4. 1.47 m Two-Way Aisle Traffic &amp; Autonomy</b><br>
      FIFO aisle queues, forklift yielding &amp; retreat, deadlock breaking, plus opt-in autonomous movement (passing, overtaking, per-picker styles) checked on every tick.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>5. Operations Control &amp; Role-Scoped Views</b><br>
      Live 2D floor plan, wait-chain analysis, congestion heatmap, per-picker PDA terminal, 3D operations office, disruption scheduling, and reproducible side-by-side A/B comparisons.
    </td>
    <td width="50%" valign="top">
      <b>6. Local Research Lab (CLI · Python · MCP)</b><br>
      17 local tools in <code>lab/</code> with zero external cloud calls: validate your own order CSVs, benchmark custom routing policies, connect an external WMS, or drive studies from an AI agent.
    </td>
  </tr>
</table>

> [!NOTE]
> **Data honesty.** Pick lines, waves, orders, locations and the rack layout come from a **public footwear order-picking dataset** (CC BY 4.0). Stock quantities are **synthetic** (1 pair per shoe box, 6 per case), and the packing/consolidation area, floor zones and equipment props are **illustrative** additions not present in the original CAD drawing. See [`scripts/e2e/REPORT.md`](scripts/e2e/REPORT.md).

---

## Live Preview

<div align="center">
  <a href="docs/img/intro/demo.mp4">
    <img src="docs/img/intro/demo-teaser.gif" alt="Animated preview: top-view multi-picker routes transitioning to close-up follow camera behind an articulated picker" width="92%">
  </a>
  <br>
  <sub>Live capture: top-down multi-picker route tracking transitioning to the close-up follow camera (<kbd>V</kbd>). <a href="docs/img/intro/demo.mp4"><b>Full 3-minute video (MP4, 720p)</b></a>.</sub>
</div>

---

## 3D Visual Showcase

### Warehouse Environment, Racks & Operations Floor

<table>
  <tr>
    <td width="50%"><img src="docs/img/intro/floor.jpg" alt="Packing and I/O station floor view with PBR racks, packers, trolleys and forklift"></td>
    <td width="50%"><img src="docs/img/intro/picker-follow.jpg" alt="Follow camera behind a 23-bone articulated picker gripping the trolley push-bar via arm IK"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Operations Floor:</b> packing benches, I/O station, PBR racks &amp; polished concrete reflections</sub></td>
    <td align="center"><sub><b>Follow Camera (<kbd>V</kbd>):</b> 23-bone picker with dual-arm handle IK &amp; separated cart pivot</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/intro/aisle-inspect.jpg" alt="Symmetrical aisle view with powder-coated steel racks, wire decks, overhead high-bay lamps and oncoming picker"></td>
    <td width="50%"><img src="docs/img/intro/topview-routes.jpg" alt="Orthographic top view showing colour-coded picker routes, numbered stops and active packers"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>1.47 m Picking Aisle:</b> metallic uprights, steel baseplates, wire dividers &amp; high-bay lighting</sub></td>
    <td align="center"><sub><b>Top View (<kbd>T</kbd>):</b> colour-coded picker routes, numbered stops &amp; live congestion tracking</sub></td>
  </tr>
</table>

### Articulated Picking, Red-Laser PDA Scanning & Ground Contact

<table>
  <tr>
    <td width="50%"><img src="docs/img/intro/pda-pick-scan.gif" alt="Animated 3D sequence of a 23-bone picker reaching for a box, aiming the RF PDA with a red laser scan beam onto the EAN-13 barcode, and placing it into the trolley tote"></td>
    <td width="50%"><img src="docs/img/intro/picker-pda.jpg" alt="Close-up of a 23-bone picker holding a shoe box in the left hand and aiming the RF PDA scanner with a bright red laser beam"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Full Pick → Red-Laser Scan → Tote Cycle:</b> 23-bone rig with two-link arm IK &amp; rugged gun-grip RF PDA (<a href="docs/handling-ko.md">handling guide</a>)</sub></td>
    <td align="center"><sub><b>Industrial RF PDA &amp; Laser Fan:</b> backlit WMS LCD display, physical keypad, yellow trigger &amp; triangular red scan beam onto the EAN-13 label</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/intro/picker-crouch.jpg" alt="Close-up of a picker crouching to pick a Level-1 box with both steel-toe work boots planted flat on the floor"></td>
    <td width="50%"><img src="docs/img/intro/corner-pivot.gif" alt="Animated follow camera of a picker turning around a rack corner with separated cart/picker pivot and dual-arm handle IK"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Ergonomic Grounding:</b> deep Level-1 crouch with exact analytical foot grounding — zero floor clipping</sub></td>
    <td align="center"><sub><b>Cornering &amp; Separated Cart Pivot:</b> cart steers around its own axle while hands track the handle bar via IK</sub></td>
  </tr>
</table>

### Packing, Outbound Shipping & Forklift Operations

<table>
  <tr>
    <td width="50%"><img src="docs/img/intro/packing-shipping.gif" alt="Animated floor view of packers working at packing benches, transferring cartons to outbound bays and staging"></td>
    <td width="50%"><img src="docs/img/intro/forklift-replenish.gif" alt="Animated view of forklift movement, staging/shipping bays A-C, electric pallet jack and cage transport"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Packing &amp; Consolidation:</b> multi-step bench packing, carton sealing, and outbound transfer</sub></td>
    <td align="center"><sub><b>Forklift &amp; Shipping Bays A–C:</b> reach-truck replenishment, pallet jack shuttling, and cage loading</sub></td>
  </tr>
</table>

### Single-Pair End-to-End Traceability & 3D Operations Office

Every picked pair retains its individual identity (`BOX-T-*`, SKU, picker, tote, packing carton, bay, and truck) so physical quantities and WMS records can be audited side by side — from the order detail table to the 3D operations office (<kbd>5</kbd>).

<table>
  <tr>
    <td width="50%"><img src="docs/img/intro/pair-trace-order.jpg" alt="Order detail screen tracing every individual pair from pick task and tote to packing carton, bay and WMS confirmation status"></td>
    <td width="50%"><img src="docs/img/intro/operations-office.jpg" alt="3D Operations Office with live WMS wall status board showing released, in-progress, packed and short orders"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Pair-Level Traceability (<a href="docs/sim/shipment-trace-ko.md">design doc</a>):</b> Rack → PDA → Tote → Shelf → Carton → Bay → Truck with physical vs WMS reconciliation</sub></td>
    <td align="center"><sub><b>3D Operations Office (<kbd>5</kbd>):</b> live WMS wall dashboard reflecting supervisor-visible system counts every second</sub></td>
  </tr>
</table>

---

## Quick Start

Everything needed to build, run and test is committed in this repository (no external dataset download or cloud account required).

```bash
git clone https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
npm ci

npm run build          # bundles dist/ (scopes legacy OpenSSL flag automatically)
npm start              # mock backend + 3D app on http://localhost:3001 (the 3D page is at /3d/)
```

Open **http://localhost:3001/3d/**, select a warehouse strategy (`RANDOM`, `DEDICATED`, `CLASS-BASED`, `HYBRID`), and press **Play**.

<details>
<summary><b>Try the full field-operations mode (autonomous movement + physical PDA + two-stop lifts + pair trace)</b></summary>

In the browser top bar: **기록 · 실험 → 새 실행 → 현장 동작 선택 → 새 조건으로 초기화**.
Then open **PDA** to step through individual barcode reads, or press **5** to visit the 3D Operations Office. Full guide: [`docs/field-ko.md`](docs/field-ko.md).
</details>

<details>
<summary><b>Run a headless 4-hour simulation in Node (no browser)</b></summary>

```bash
node scripts/sim_headless.js --hours 4 --pickers 6 --strategy RANDOM --seed 9173 --json
```

Outputs deterministic JSON KPIs (lines/hour, picker wait share, short lines, shipped orders, unit-conservation closure).
</details>

### Controls

| Key | Action | Key | Action |
|---|---|---|---|
| <kbd>T</kbd> | Top view (press again for orbit) | <kbd>1</kbd>–<kbd>5</kbd> | Overview, I/O station, shipping docks, busiest aisle, operations office |
| <kbd>V</kbd> | Follow camera, cycle agents | <kbd>C</kbd> | Cycle follow angle (shoulder / behind / top) |
| <kbd>F</kbd> | Walk mode (<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>, <kbd>Q</kbd>/<kbd>E</kbd>) | <kbd>M</kbd> | Congestion heat map |
| <kbd>H</kbd> | Help overlay | <kbd>Esc</kbd> | Exit follow camera |

---

## Local Research Lab (CLI · Python · MCP)

The standalone [`lab/`](lab/README.md) package exposes **17 local research tools** over the exact same deterministic core — no external server or cloud upload.

```bash
# CLI: compare 4 vs 5 pickers and packing rules on synthetic orders
node lab/cli.js run lab/samples/study.json
node lab/cli.js report
```

```python
# Python API (standard library only, no pip install needed)
from warehouse_lab import Lab
answer = Lab().run(trial={"pickers": 4}, variants=[{"name": "five", "pickers": 5}])
```

```bash
# MCP server for AI coding agents
node lab/cli.js mcp
```

- Bring your own order CSVs (`check_orders`), run multi-seed comparisons (`run`, `optimize`), explain wait chains (`explain`), benchmark custom routing rules (`check_policy`, `benchmark`), test layout/slotting swaps (`layout`, `affinity`), or connect an external WMS (`wms-connect`).
- Guides: [English (`lab/README.md`)](lab/README.md) · [한국어 레시피 (`lab/recipes/ko.md`)](lab/recipes/ko.md).

---

## Picker Movement and Interaction

Pickers are not dots on a graph. Each one is an articulated person pushing or pulling a `1.20 × 0.66 m` trolley through `1.47 m` two-way aisles shared with other pickers and two reach-truck forklifts. Every `0.25 s`, the engine decides who moves, who waits, who yields, and how the cart pivots around its own wheel axle.

### Avoiding and waiting, step by step

Three fixtures from `scripts/movement_scenes.js` driven by the simulator's own movement code (`src/core/sim/movement`, `TrafficGrid`) at ~3× speed:

| | |
|---|---|
| <img src="docs/img/intro/move-aisle.gif" alt="Two pickers with trolleys meet at a 1.47 m aisle: one waits at the aisle end until the other has come out, then goes in"> | **Two trolleys, one aisle.** Two carts cannot pass in a 1.47 m aisle. The second picker stops in the waiting bay beside the aisle end (~8 s) until the first exits, then enters. Closest approach `0.69 m`. |
| <img src="docs/img/intro/move-lift.gif" alt="An order-picker truck slows and stops short of a person in its lane, then drives on once the person has stepped out"> | **Truck and walker.** An approaching order-picker truck slows and stops ~3 m short (`1.29 m` gap). In full runs, a picker in a forklift's lane steps into the nearest free aisle opening (`refuge for forklift FL1`) and resumes afterwards. |
| <img src="docs/img/intro/move-lanes.gif" alt="Ten walkers in two opposing groups pass each other, every encounter on the right"> | **Keep right.** Ten walkers in two opposing groups pass each other; all 25 encounters pass on the right (`0.57 m` closest gap), steering > 3.4 s before predicted contact. |
| <img src="docs/img/intro/corner-pivot.gif" alt="Follow camera of a picker turning a corner with separated cart/picker pivot and dual-arm handle IK"> | **Cornering &amp; separated cart pivot.** Outside narrow aisles, the cart pivots around its own wheel axle (up to ~30° articulation) while the picker walks around the handle bar and both hands track the grips via IK. |

<table>
  <tr>
    <td width="50%"><img src="docs/img/movement/corner-encounter.png" alt="Three pickers with trolleys meeting at a corridor corner"></td>
    <td width="50%"><img src="docs/img/movement/picker-staging.png" alt="Six pickers lined up with their trolleys at the staging area before a wave"></td>
  </tr>
  <tr>
    <td align="center"><sub>Corridor encounter: pickers pass and yield around each other's trolleys</sub></td>
    <td align="center"><sub>Staging: pickers collect trolleys and totes before a wave starts</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/movement/turn-clearance.png" alt="Follow camera: a picker turning out of an aisle with the trolley clear of the racks"></td>
    <td width="50%"><img src="docs/img/movement/movement-squeeze-eye.png" alt="Test fixture: a picker squeezing past a parked trolley in a narrow aisle"></td>
  </tr>
  <tr>
    <td align="center"><sub>Aisle-mouth turn: the cart articulates clear of the racks</sub></td>
    <td align="center"><sub>Test fixture: passing a parked trolley with 0.097 m clearance</sub></td>
  </tr>
</table>

| Behaviour | What the simulation does |
|---|---|
| **Separated picker &amp; trolley pivots** | Outside narrow aisles, the picker holds the handle hinge (`0.46 m`) while the trolley steers around its own wheel axle (up to ~30° articulation). In narrow aisles, reversing turns the picker in place and switches cleanly between push and pull without flipping the cart through the body or clipping a rack. |
| **FIFO aisle queues &amp; autonomy** | Pickers enter narrow aisles in arrival order and follow in convoy. Opt-in `moveRule: autonomous` adds two-lane passing where free width allows (`L:9`), overtaking, and per-picker styles ([details](docs/sim/autonomous-movement-ko.md)). |
| **Forklift yielding &amp; deadlock guard** | Forklifts lock their working aisle; corridor pickers step into an aisle refuge. A wait-for cycle detector resolves picker/forklift deadlocks (forklift retreats when needed). |
| **Per-tick physical invariants** | Unit conservation (`unitLedger`, closure 0 every tick), liveness watch, and rack/trolley collision gates are enforced in automated tests. |

<details>
<summary><b>Wait badge status meanings (shown in follow camera &amp; wait analysis)</b></summary>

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

Rules &amp; constants: [`docs/sim/movement-behaviour.md`](docs/sim/movement-behaviour.md) · Collision audit: [`docs/sim/trolley-collision-audit.md`](docs/sim/trolley-collision-audit.md).
</details>

---

## How It Works

```mermaid
flowchart LR
    data[("data/<br/>footwear.json · waves.json · cad_layout.json")] --> sim
    subgraph sim["src/core/sim — deterministic core (no three.js, no DOM)"]
        direction TB
        step["step(dt = 0.25 s)"] --> sup[supervisor] --> inb[inbound] --> dis[dispatch] --> fl[forklifts] --> pk[pickers] --> pack[packing] --> out[outbound] --> guard[deadlock guard]
    end
    sim --> render["Browser: src/core/FootwearSimulator.js<br/>three.js PBR scene, reads sim state only"]
    sim --> headless["Node: scripts/sim_headless.js &amp; lab/<br/>batch experiments, Python &amp; MCP"]
```

- **Sim vs render.** `src/core/sim/` is pure, deterministic JavaScript with zero Three.js/DOM dependencies. The renderer observes simulation state only.
- **Subsystems.** `WarehouseSim.js` orchestrates the constructor, `reset()` and tick order; domain logic lives in `src/core/sim/subsystems/*.js` (`inbound`, `dispatch`, `forklifts`, `picking`, `scanning`, `packing`, `packers`, `outbound`, `disruptions`, `kpis`).
- **Two layers of truth.** Physical state (true inventory, units, positions) is separated from the WMS record (`InformationLayer`); all WMS interactions flow through `wms/WmsAdapter` (`LocalWms`).
- **Isolated RNG streams.** Named, event-keyed random streams (`rngStreams.js`) ensure changing one factor never perturbs unrelated draws.

Full module map: [`docs/architecture.md`](docs/architecture.md).

## Project Layout

```text
├── data/                  Derived dataset files (CC BY 4.0): layout, locations, waves
├── src/
│   ├── app.js             Browser entry
│   ├── static/            index.html, styles, font
│   └── core/
│       ├── FootwearSimulator.js   Browser app: PBR scene, IBL, HUD, cameras
│       ├── footwear/      23-bone human rig, arm IK, PBR racks/trolleys/building, panels, TrafficGrid
│       ├── session/       Scenario contract, recordings, role views, shipment trace, findings
│       └── sim/           Deterministic simulation core
│           ├── WarehouseSim.js    Constructor, reset, tick order
│           ├── subsystems/        inbound, dispatch, forklifts, picking, scanning, packing, packers, outbound, disruptions, kpis
│           ├── movement/          picker and trolley as one rig, making room, forklift traffic, rack clearance, opt-in autonomy
│           ├── planning/          route candidates, observations, predictors, study arms, swappable workRules
│           └── wms/               WmsAdapter, LocalWms (SentryWms REST: deferred)
├── lab/                   Local research lab: CLI, Python API, MCP server, custom orders & benchmarks
├── scripts/
│   ├── verify.sh          Test runner (fast and full gates)
│   ├── test_*.js          Headless tests; golden/ recorded regression outputs
│   ├── mutation/          Mutation runner (every mutant must be killed)
│   ├── e2e/               Browser checks via Chrome DevTools Protocol
│   ├── research/          Study harness: run_arm, pilot, tune, fork oracle
│   └── convert_*.py, extract_cad.py   Rebuild data/ from the original dataset
├── research/              Study 1 recorded summaries and occupancy pipeline sketch
├── docs/                  Design notes, reports, study design, literature
└── CLAUDE.md              Working rules for coding agents (also a compact summary for humans)
```

---

## Testing

| Command | What it checks | Time |
|---|---|---|
| `npm run check` | Type check (`scenario.js`), doc links, camera clearance, 2 golden runs, webpack build | ~25 s |
| `npm run test:session` | Session replay, role views, disruptions, work rules, findings, packing flow, shipment trace, autonomous movement, PDA scan | ~70 s |
| `npm run test:gates` | Dispatch policy, trolley collision gate, quick liveness sweep, field-mode settings (no bash; runs in CI) | ~50 s |
| `npm test` | All 11 golden runs (KPIs + state digest byte-identical), build, and headless verification gate | ~3 min |
| `npm run test:e2e` | Fast gate + Chrome CDP browser checks (`monitor`, `operations`, `roles`, `autonomous`, `scanning`, `shipment`, `handling`) | ~6 min |
| `npm run test:full` | Slow pre-merge gate: 599-run liveness sweep, 4 h collision gate, mutation suite, browser e2e | ~20 min |
| `npm run test:docs` | Verifies every relative link and `docs/` image path resolves | < 1 s |

`VERIFY_JOBS=N` sets parallelism (default: physical cores, at most 10). Full test breakdown: [`docs/testing.md`](docs/testing.md).

> [!IMPORTANT]
> A behaviour-preserving change (refactor, optimisation) must keep `npm run test:golden` byte-identical. Re-record goldens (`node scripts/test_golden.js --record`) only for an intended model change, and note why in the commit.

## Research: Study 1

Congestion-aware routing decided once at dispatch: when a picker is sent out, choose the pick route using what the WMS knows about routes already issued, without mid-trip changes. Arms: `F0` (shortest route), `M1` (rule predictor), `M2` (projection predictor), `M3` (learned predictor, [`docs/study1/m3.md`](docs/study1/m3.md)).

The confirmatory run was done on 2026-12-19 on the engine of that date and independently reviewed on 2026-12-27 (sound with corrections): on its ten demand blocks `M2` and `M3` picked about 3% more than `F0`; `M3` was not shown to beat `M2`: [`docs/study1/results-2026-12-19.md`](docs/study1/results-2026-12-19.md). The movement model changed on 2026-12-26, so its numbers do not describe the current engine.

- Design &amp; frozen analysis plan: [`docs/study1/experiment-design.md`](docs/study1/experiment-design.md)
- Roadmap &amp; open steps: [`docs/roadmap.md`](docs/roadmap.md)
- Seed partitions: development `11001–11039`, fit `13001–13024`, tune `14001–14010`. **Seeds `15001+` are the test partition. It was used once, on 2026-12-19; a rerun on it is not a new confirmatory test.**

## New Here? Start Here

0. **Korean speakers:** start with [`docs/handoff.md`](docs/handoff.md) (한국어 인수인계 안내) or [`docs/start-ko.md`](docs/start-ko.md).
1. **Run it:** follow [Quick Start](#quick-start), open http://localhost:3001/3d/, press **Play**, and try <kbd>T</kbd>, <kbd>V</kbd> and <kbd>1</kbd>–<kbd>5</kbd>.
2. **Read in order:** [`docs/roadmap.md`](docs/roadmap.md) → [`docs/architecture.md`](docs/architecture.md) → [`docs/testing.md`](docs/testing.md) → [`CLAUDE.md`](CLAUDE.md). Full index: [`docs/README.md`](docs/README.md).
3. **Make a change safely:** work on a branch, run `npm run check` and `npm test` before committing, and `npm run test:full` before merging.

### Known Limitations

- Stock quantities, pick and travel times are model assumptions calibrated to literature, not site measurements ([`docs/sim/calibration.md`](docs/sim/calibration.md)).
- About 15% of lines are short because the dataset's slotting table does not match its demand ([`docs/sim/dataset-findings.md`](docs/sim/dataset-findings.md)).
- Real wave timestamps are not yet replayed; in the headless default (`packFlow: direct`) packing is a timer, while in the browser default (`packFlow: line`) packers and dock workers are modelled as people, with a take-away line, a build area and trucks that drive over the yard. The packing area and the yard are our own design after published practice, not a plan of a real site ([`docs/sim/packing-line.md`](docs/sim/packing-line.md)).
- Hand/box contact and upper-rack side transfer are visual approximations; physical contact forces are not simulated.

---

## Sources, Credits and Licences

### Dataset (the data behind the simulation)
> Furlan de Assis, R. (2024). *Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company* (Version 1) [Data set]. Mendeley Data. https://doi.org/10.17632/pf2w725pw3.1 — licence **CC BY 4.0**.

Files in `data/` are **derived** from it, with changes:
- `footwear.json` and `waves.json` are built by `scripts/convert_footwear.py` and `scripts/convert_waves.py`.
- `cad_layout.json` is extracted from `Full layout.dwg` by `scripts/extract_cad.py` (converted via LibreDWG externally; LibreDWG is not distributed).

The original dataset files are not redistributed here. Download them from the DOI above (needed only to rebuild `data/`).

### Data article (process description, rack and box dimensions)
> Furlan de Assis, R., de Paula Ferreira, W., &amp; Ouhimmou, M. (2025). Order picking dataset from a warehouse of a footwear manufacturing company. *Data in Brief*, 61, 111837. https://doi.org/10.1016/j.dib.2025.111837 — article licence **CC BY-NC 4.0** (per Crossref), unlike the dataset (CC BY 4.0). Only facts (process description, dimensions) are cited; no article text or figures are reproduced.

### Original code base
The idea of a 3D browser view of a warehouse comes from **[confxsd/3d-warehouse-simulator](https://github.com/confxsd/3d-warehouse-simulator)** ("Visualisation for slotting in logistics warehouses", Serhat Vural), which this repository started from as a fork. Thanks to its author. None of its code is left in the working tree (replaced by our own in December 2026; `node scripts/upstream_remains.js` shows the comparison, [`docs/design/upstream-inventory.md`](docs/design/upstream-inventory.md) explains what is left). The git history still holds the upstream files; the last upstream commit is tagged `upstream-confxsd`.

### Referenced software
- [three.js](https://threejs.org/) r124 (MIT), webpack (MIT), [Pretendard](https://github.com/orioncactus/pretendard) (SIL OFL 1.1).
- [Sentry WMS](https://github.com/hightower-systems/sentry-wms) (Apache-2.0, © hightower-systems) — workflow reference; optional REST backend deferred.

### License
- Code in this repository: **MIT**, see [`LICENSE`](LICENSE).
- Derived data in `data/`: **CC BY 4.0**, with the attribution above.
- Third-party components we ship keep their own licences: three.js (MIT), Pretendard (SIL OFL 1.1). They are listed in [`NOTICE.md`](NOTICE.md).
