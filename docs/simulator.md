# The 3D simulator

The engine behind the answers of the [product](product.md) began as a 3D simulator of one footwear warehouse, and the 3D
view is still in the repository. This page is what the front page showed before 2026-12-27: what the view shows, how to
drive it, how pickers move and wait, and the research study it was built for. Korean guides: [start-ko.md](start-ko.md),
[field-ko.md](field-ko.md), [monitor-ko.md](monitor-ko.md).

The warehouse is a public dataset's (CC BY 4.0): pick lines, waves, orders, locations and the rack layout come from it.
Stock quantities are synthetic (1 pair per shoe box, 6 per case). The packing area, the yard, floor zones and equipment
are our own additions after published practice; they are not in the original CAD drawing
([`scripts/e2e/REPORT.md`](../scripts/e2e/REPORT.md), [`sim/packing-line.md`](sim/packing-line.md)).

<a href="img/intro/demo.mp4"><img src="img/intro/demo-teaser.gif" alt="Top view of several pickers' routes, then the follow camera behind one picker" width="100%"></a>

<sub>Top view (<kbd>T</kbd>) with several pickers' routes, then the follow camera (<kbd>V</kbd>). [Full 3-minute video (MP4, 720p)](img/intro/demo.mp4).</sub>

## Run it

```bash
npm ci
npm run build
npm start              # serves dist/ on http://localhost:3001 (the simulator is /, the people page /ask/)
```

Open <http://localhost:3001/>: the class-based warehouse, the day already running. <http://localhost:3001/?list> lists the four
slottings of the warehouse (random, class-based, dedicated, hybrid); open one and press **Play**. The page is in English first and Korean second (`?lang=ko`, or the switch on the page). The page needs no server of its own: `dist/` alone works from any static host
([`design/static-site.md`](design/static-site.md)).

Field mode (autonomous movement, physical PDA scans, two-stop lifts, pair trace): in the top bar **Experiments → New run →
Choose the floor behaviour → Reset with the new conditions**. Then open **PDA** to step through single barcode reads ([field-ko.md](field-ko.md)).

A headless run in Node, no browser: `node scripts/sim_headless.js --hours 4 --pickers 6 --strategy RANDOM --seed 9173 --json`
prints KPIs as JSON (lines per hour, picker wait share, short lines, shipped orders, unit-conservation closure).

| Key | Action | Key | Action |
|---|---|---|---|
| <kbd>T</kbd> | Top view (again: orbit) | <kbd>1</kbd>–<kbd>6</kbd> | Overview, hand-off area, shipping docks, busiest aisle, operations office, yard |
| <kbd>V</kbd> | Follow camera, next agent | <kbd>C</kbd> | Next follow angle |
| <kbd>F</kbd> | Walk (<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>, <kbd>Q</kbd>/<kbd>E</kbd>) | <kbd>M</kbd> | Congestion heat map |
| <kbd>H</kbd> | Help | <kbd>Esc</kbd> | Leave the follow camera |

## What it shows

<table>
  <tr>
    <td width="50%"><img src="img/intro/floor.jpg" alt="Packing benches, the hand-off station, racks, trolleys and a forklift"></td>
    <td width="50%"><img src="img/intro/picker-follow.jpg" alt="Follow camera behind a picker holding the trolley's push bar with both hands"></td>
  </tr>
  <tr>
    <td align="center"><sub>Packing benches, hand-off station and racks</sub></td>
    <td align="center"><sub>Follow camera (<kbd>V</kbd>): both hands on the push bar</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="img/intro/aisle-inspect.jpg" alt="A 1.47 m picking aisle with racks on both sides and an oncoming picker"></td>
    <td width="50%"><img src="img/intro/pda-pick-scan.gif" alt="A picker takes a box, scans its barcode with the PDA's red beam and puts it in the tote"></td>
  </tr>
  <tr>
    <td align="center"><sub>A 1.47 m picking aisle</sub></td>
    <td align="center"><sub>Pick, scan, tote (<a href="handling-ko.md">handling guide</a>)</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="img/intro/packing-shipping.gif" alt="Packers at their benches and cartons going to the shipping bays"></td>
    <td width="50%"><img src="img/intro/forklift-replenish.gif" alt="A forklift, the shipping bays and a pallet jack"></td>
  </tr>
  <tr>
    <td align="center"><sub>Packing and shipping</sub></td>
    <td align="center"><sub>Forklift replenishment and the bays</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="img/intro/pair-trace-order.jpg" alt="Order detail: every pair from pick task and tote to carton, bay and WMS confirmation"></td>
    <td width="50%"><img src="img/intro/operations-office.jpg" alt="The 3D operations office with a wall board of released, in-progress, packed and short orders"></td>
  </tr>
  <tr>
    <td align="center"><sub>Every pair traced from rack to truck, physical stock beside the WMS record (<a href="sim/shipment-trace-ko.md">design</a>)</sub></td>
    <td align="center"><sub>Operations office (<kbd>5</kbd>): what a supervisor's WMS screen shows</sub></td>
  </tr>
</table>

More pictures: `img/intro/` (picker close-ups, crouching at the lowest level, cornering) and `img/movement/`.

Moments that look alive, filmed for `img/film/3d-*` by `scripts/e2e/film_3d.js` (where the exact cameras are): random
slotting, seed 9173, **6 pickers** (the page starts with 3), the line packing flow of the page, light theme. The minute counts
from the start of the shift (tick 0.25 s); the page reaches it with the same run.

| Film | Minute (tick) | Camera (x, y, z in m) | What happens |
|---|---|---|---|
| `3d-arrival` | 30:25 (7300), 7 s at 1x | from (62, 16, -2) over the yard to (22.8, 2.7, 10.6) looking at (17, 1.05, 5) | trucks at doors B and C, over the east wall into the hall, down to the packers at benches 3 and 4, the belt busy |
| `3d-picker` | 1:17 (308), 8 s at 1.85x | follows P2 2.5 m behind, 1.95 m high, along aisle R:9 (z 2.26) | P2 walks to x 10.3, searches, takes a shoe box from the shelf, scans it into the tote |
| `3d-wait` | 57:44 (13855), 7 s at 2x | fixed at (28.3, 2.8, -9.4) looking at (23.3, 0.9, -9.6), fov 60 | P2 waits under WAIT at the end of aisle R:4 while P6 comes out with its trolley; then P2 goes in |
| `3d-hall` | 57:44 (13855), 8 s at 3x | 34 m high, 40 m from the middle of the hall, turning 22° round it | the whole hall from above the eaves: racks, benches, docks, the six pickers on their rounds |
| `3d-packing` | 30:25 (7300), 8 s at 2x | 4.5 m high at z 15.5, gliding from x 27 to 20, looking at the benches (z 6.8) | packers at benches 3 and 4, boxes on the take-away belt towards the build area |
| `3d-lift` | 18:36 (4463), 8 s at 1x | in aisle L:13 (z 15.7), 6.5 m east of FL1 and 2.6 m high, following it | the reach truck comes along the aisle and lifts a case to the shelf at 2.5 m (5.5 s) |
| `3d-pda` | 1:17 (308), 8 s at 2x | 2 m from P2 at hand height, in aisle R:9, following it to the shelf | P2 takes the box from the shelf, scans it with the PDA and puts it into the tote |

## How pickers move and wait

Each picker pushes or pulls a 1.20 × 0.66 m trolley through two-way aisles of 1.47 m, shared with other pickers and up to
two reach trucks. Every 0.25 s the engine decides who moves, who waits and who gives way. Three fixtures of
`scripts/movement_scenes.js`, run by the simulator's own movement code at about 3× speed:

| | |
|---|---|
| <img src="img/intro/move-aisle.gif" alt="Two pickers with trolleys meet at an aisle: one waits at the aisle end until the other is out"> | **Two trolleys, one aisle.** They cannot pass. The second picker waits beside the aisle end (about 8 s) until the first is out. Closest approach 0.69 m. |
| <img src="img/intro/move-lift.gif" alt="An order-picker truck slows and stops short of a person in its lane"> | **Truck and walker.** An order-picker truck slows and stops about 3 m short (1.29 m gap). In full runs a picker in a truck's lane steps into the nearest free aisle opening (`aside for forklift FL1`) and goes on afterwards. |
| <img src="img/intro/move-lanes.gif" alt="Ten walkers in two groups pass each other on the right"> | **Keep right.** Ten walkers in two opposing groups; all 25 encounters pass on the right (closest gap 0.57 m). |
| <img src="img/intro/corner-pivot.gif" alt="A picker turns a corner; the trolley pivots about its own axle"> | **Corners.** Outside narrow aisles the trolley steers about its own wheel axle (up to about 30°) while the picker walks round the handle. |

| Behaviour | What the simulation does |
|---|---|
| Picker and trolley | One rig: the picker holds the handle hinge (0.46 m) and the trolley steers about its axle. In a narrow aisle a picker turns in place and switches between push and pull without the cart passing through the body or a rack. |
| Aisle queues | Pickers enter a narrow aisle in arrival order and follow in single file. Opt-in `moveRule: autonomous` adds passing where the width allows, overtaking and per-picker styles ([sim/autonomous-movement-ko.md](sim/autonomous-movement-ko.md)). |
| Forklifts | A truck locks its working aisle; pickers in the corridor step aside. A wait-for cycle between pickers and trucks is detected and broken (the truck backs off when needed). |
| Checked every tick | Unit conservation (`unitLedger`, closure 0), liveness (no gridlock or stall) and no trolley, body or rack overlap, in the tests ([testing.md](testing.md)). |

What a waiting picker's badge says (follow camera and wait analysis):

| Text | Meaning |
|---|---|
| `aisle queue (P5)` | Waiting its turn: P5 asked for this aisle first |
| `aisle busy (P2)` | P2 works in the aisle in a way that cannot be followed (other direction, or picking) |
| `queued behind P4` | Following P4 in single file; the cell ahead is taken |
| `forklift FL1 in aisle` | A truck is in, or waiting for, the aisle; pickers do not enter, not even on foot |
| `aside for forklift FL1` | Stepped out of a truck's way; goes back to its route afterwards |
| `making room for P3` | Stepped aside so that P3 can pass |
| `waiting for P2 to clear aisle` | (truck) a picker is still in the aisle the truck needs |
| `acknowledging yield`, `yielding (backoff)` | Short pauses while two agents settle who goes first, or after a wait-for cycle was broken |

Rules and constants: [sim/movement-behaviour.md](sim/movement-behaviour.md). Collision audit:
[sim/trolley-collision-audit.md](sim/trolley-collision-audit.md).

## What the 3D simulation does not show

- Walking, pick and packing times are model values from the literature and two public pick logs, not measured on a site
  ([sim/calibration.md](sim/calibration.md), [data/unit-time.md](data/unit-time.md)).
- The dataset's slotting table does not match its demand everywhere, so some lines find no pick place
  ([sim/dataset-findings.md](sim/dataset-findings.md)).
- Real wave times are not replayed. Headless (`packFlow: direct`) packing is a timer; the browser default (`packFlow: line`)
  has packers and dock workers as people, a take-away line, a build area and trucks on the yard, all our own design
  ([sim/packing-line.md](sim/packing-line.md)).
- Hand and box contact and side transfer from upper levels are drawn, not simulated as forces.

## Research: study 1

Congestion-aware routing decided once at dispatch: when a picker is sent out, the route is chosen from what the WMS knows
about routes already issued, and not changed on the way. Arms: `F0` shortest route, `M1` rule predictor, `M2` projection
predictor, `M3` learned predictor ([study1/m3.md](study1/m3.md)).

The confirmatory run was done on 2026-12-19 on the engine of that date and reviewed independently on 2026-12-27 (sound
with corrections): on its ten demand blocks `M2` and `M3` picked about 3 % more than `F0`, and `M3` was not shown to beat
`M2` ([study1/results-2026-12-19.md](study1/results-2026-12-19.md)). The movement model changed on 2026-12-26, so these
numbers do not describe the current engine. Design and frozen analysis plan: [study1/experiment-design.md](study1/experiment-design.md).
Seeds: development 11001–11039, fit 13001–13024, tune 14001–14010; the test partition (15001 and up) was used once and a
rerun on it is not a new confirmatory test.
