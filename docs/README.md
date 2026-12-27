# Documents

[English README](../README.md) · [한국어 README](../README.ko.md)

Paths are relative to `docs/`. Pages marked **(Korean)** exist only in Korean. `npm run test:docs` checks that every link resolves.

## Start here

| Page | What you get from it |
|---|---|
| [`product.md`](product.md) | What the tool answers, for whom, what version 1 needs, the known gaps of the model, and the decisions taken |
| [`your-warehouse.md`](your-warehouse.md), [`your-warehouse.ko.md`](your-warehouse.ko.md) | Put in your own warehouse: what to measure in the order one walks through the room, three runs on a garage, a shop and a small company, what to do when the room is not one block, the packing table at an end, your own list of where products stand, what the answer does not know · 내 창고 넣기 |
| [`../lab/README.md`](../lab/README.md) | The commands: `people` and `why` on your order file, every option, the Python module and the MCP server ([recipes](../lab/recipes/en.md), [Korean recipes](../lab/recipes/ko.md)) |
| [`data/model-check.md`](data/model-check.md) | How far to trust it: the model against 2 million real picks of another warehouse, where it agrees and where it does not |
| [`simulator.md`](simulator.md) | The 3D simulator behind the answers: what it shows, how to run and drive it, how pickers move and wait, its limits |
| [`../CONTRIBUTING.md`](../CONTRIBUTING.md) | Set up, the tests and how long they take, the rules for a change; then [`architecture.md`](architecture.md) and [`testing.md`](testing.md) |

## The answers: how they are built

| Page | Summary |
|---|---|
| [`design/pace.md`](design/pace.md) | The visitor's lines an hour: the rule pickSec, the arithmetic from the count, the check against the engine |
| [`design/screen.md`](design/screen.md) | My orders, the people page: what a visitor sees, the engine that runs in the browser, what CI checks |
| [`design/why-late.md`](design/why-late.md) | Why orders are late: each order's stages, a cause tested by running its change on the same seeds |
| [`design/people-review.md`](design/people-review.md) | Outside review of the people answer, and what was measured after it: pieces per shoe box, wave size, rest |
| [`design/unpacked-orders.md`](design/unpacked-orders.md) | Orders picked and never packed: the cause, what stock "enough" means, every order packed or named |
| [`design/last-orders.md`](design/last-orders.md) | Why the day ended 55 min after the last order: the account minute by minute, the suspects tested, breakRule "due" |
| [`design/relations.md`](design/relations.md) | Wrong answers caught without the right one: order files changed in ways whose consequence is known, what holds, what breaks and whose it is · 관계 검사 |
| [`design/two-rooms.md`](design/two-rooms.md), [`design/two-rooms-review.md`](design/two-rooms-review.md) | The third answer: your room beside your room with the shelves moved, on your own orders (the count is built, the simulated half is not); and an outside review |
| [`design/what-to-ask.md`](design/what-to-ask.md) | Which facts about your warehouse change the number of people: what people carry and how fast they pick, hardly the shape of the room |
| [`design/see-your-day.md`](design/see-your-day.md) | Watch this day in 3D: what the 3D page needs from an answer, how the day travels between the pages, what assumes `waves.json`, the proof, the smallest first version · 내 하루를 3D로 보기 |
| [`design/room-in-3d.md`](design/room-in-3d.md) | The visitor's own room in 3D: the room in the payload, its sim, a player and scene of its own, the form drawing's numbers and sides, stock from the sim, people with a tote or a cart, three views, the proof · 우리 창고를 3D로 보기 |
| [`design/layout-study.md`](design/layout-study.md), [`design/layout-study-review.md`](design/layout-study-review.md) | Every layout assumption built in, how to let users describe their own warehouse, and an outside review of the plan |
| [`design/aisle-width.md`](design/aisle-width.md), [`design/aisle-width-review.md`](design/aisle-width-review.md) | When a picker waits at an occupied aisle, what sources say about passing at 0.9 to 3 m, and an outside review |

## Data

| Page | Summary |
|---|---|
| [`data/public-datasets.md`](data/public-datasets.md) | 265 public order, pick and layout datasets: which can serve as an example, a model check or a stress test; the exam of the order reader ([table](data/public-datasets.csv)) |
| [`data/unit-time.md`](data/unit-time.md) | Time per further unit in two real pick logs: a visit 25 to 30 s, a further loose piece under 1 s, a further case about 4 s |
| [`data/pick-rates.md`](data/pick-rates.md) | How fast people pick: published rates by way of picking, our picker beside them, a default and when to ask back |
| [`data/locations.md`](data/locations.md) | What location files look like in practice, and what small owners ask about where a product stands |
| [`sim/dataset-findings.md`](sim/dataset-findings.md) | The footwear dataset behind the example: what it holds and where it does not fit together |

## The simulation model (`sim/`)

| Page | Summary |
|---|---|
| [`sim/movement-behaviour.md`](sim/movement-behaviour.md) | Aisle entry, giving way to trucks, picker and trolley as one rig, breaking deadlocks |
| [`sim/calibration.md`](sim/calibration.md) | Walking, picking, packing and lift times, and the sources behind them |
| [`sim/packing-line.md`](sim/packing-line.md) | The browser's packing and shipping flow (`packFlow: line`): take-away line, build area, dock workers, trucks |
| [`sim/packing-flow.md`](sim/packing-flow.md) | Flow `handled`: packers fetch, pack in steps and take cartons to the bay |
| [`sim/yard-and-dock.md`](sim/yard-and-dock.md) | Yard, doors and road; truck sizes and times to dock and leave |
| [`sim/trolley-collision-audit.md`](sim/trolley-collision-audit.md) | Kinds of trolley, body and rack overlap, and the collision gate |
| [`sim/congestion-baseline.md`](sim/congestion-baseline.md) | Congestion loss by crew size and slotting (an older baseline) |
| [`sim/decision-points.md`](sim/decision-points.md), [`sim/rng-streams-plan.md`](sim/rng-streams-plan.md) | The operating decisions that can be swapped; one random stream per subsystem and entity |
| [`sim/wms-process-reference.md`](sim/wms-process-reference.md) | Standard warehouse processes and where the simulator differs from Sentry WMS |
| [`sim/autonomous-movement-ko.md`](sim/autonomous-movement-ko.md) **(Korean)** | Opt-in autonomous movement (`moveRule`): passing in the two-lane aisle, overtaking, personal styles |
| [`sim/pda-scan-ko.md`](sim/pda-scan-ko.md) **(Korean)** | Opt-in physical PDA scans (`scanRule: physical`): steps, wrong scans, retries |
| [`sim/shipment-trace-ko.md`](sim/shipment-trace-ko.md) **(Korean)** | One pair traced from pick to truck, beside the WMS record |
| [`sim/dc-process-research.md`](sim/dc-process-research.md) **(Korean)** | Research on distribution-centre processes behind the model |

## Using the 3D simulator (Korean guides)

| Page | Summary |
|---|---|
| [`start-ko.md`](start-ko.md) **(Korean)** | Install, run, first things to watch |
| [`field-ko.md`](field-ko.md) **(Korean)** | Field mode: autonomous movement, physical PDA, upper-level picks, operations office |
| [`monitor-ko.md`](monitor-ko.md) **(Korean)** | The work screens: 2D floor plan, wait analysis, congestion map, role views, replay and comparison |
| [`handling-ko.md`](handling-ko.md) **(Korean)** | Picking with both arms, the PDA's laser scan, the stand-alone motion viewer |
| [`shortage-ko.md`](shortage-ko.md) **(Korean)** | A shortage during picking: physical stock against the WMS record |
| [`disruptions-ko.md`](disruptions-ko.md) **(Korean)** | Eight disruptions to try: blocked aisle, absent picker, truck breakdown, stopped bench, stock error, order surge, WMS outage and delay |
| [`work-rules-ko.md`](work-rules-ko.md) **(Korean)** | Six swappable operating rules and their contract tests |
| [`findings-ko.md`](findings-ko.md) **(Korean)** | Anomalies found automatically (repeated aisle waits, SKU shortages, uneven work) and their evidence |
| [`picker-navigation-ko.md`](picker-navigation-ko.md) **(Korean)** | Cases of pickers getting stuck, and why autonomous movement was designed |

## Building, testing, publishing

| Page | Summary |
|---|---|
| [`architecture.md`](architecture.md) | Folders, module map, the boundary between engine and page, performance rules, KPIs, the unit ledger |
| [`testing.md`](testing.md) | Which command, the fast and slow gates, browser checks, mutation testing, what each test catches |
| [`glossary.md`](glossary.md), [`design/languages.md`](design/languages.md) | The words of the English and Korean page; how the language is chosen and what is not translated |
| [`design/static-site.md`](design/static-site.md) | The page without a server: files, tests, what a visitor downloads |
| [`design/package.md`](design/package.md) | The npm package (`warehouse-whatif`, not published): contents, size, where results go, how it is tested |
| [`design/three-upgrade-plan.md`](design/three-upgrade-plan.md) | The plan for leaving three.js 0.124 (not done yet) |
| [`design/upstream-inventory.md`](design/upstream-inventory.md) | What came from the project this one was forked from, and the check that none of its code is left |
| [`handoff.md`](handoff.md) **(Korean)** | Hand-over notes for a new developer: structure, running and testing, rules |
| [`../CLAUDE.md`](../CLAUDE.md), [`../AGENTS.md`](../AGENTS.md) **(Korean)** | Working rules for coding agents (CLAUDE.md in English, AGENTS.md in Korean) |

## Research and history

The project began as a research simulator. Study 1 (congestion-aware routing at dispatch) is finished; the product does not depend
on it. Summary: [`simulator.md`](simulator.md#research-study-1).

| Page | Summary |
|---|---|
| [`study1/results-2026-12-19.md`](study1/results-2026-12-19.md) | Study 1 confirmatory result (engine of 2026-12-19, independently reviewed 2026-12-27) |
| [`study1/experiment-design.md`](study1/experiment-design.md) | Study 1 design (v2.4) and the analysis plan fixed before the test (section 10a) |
| [`study1/decisions-2026-12-19.md`](study1/decisions-2026-12-19.md), [`study1/review-2026-12-18.md`](study1/review-2026-12-18.md) | Decisions before the test partition was opened; design against code and the development pilot |
| [`study1/m3.md`](study1/m3.md) | The learned predictor M3: inputs, target, training, tuning under the same budget |
| [`study1/harness-2a.md`](study1/harness-2a.md), [`study1/harness-2b.md`](study1/harness-2b.md), [`study1/harness-2c.md`](study1/harness-2c.md) | Observation boundary and clock audit, wave tapes and manifests, the fork oracle |
| [`study1/pilot.md`](study1/pilot.md) | Early pilot notes, replaced by the harness pages above |
| [`../research/study1/pilot_summary.json`](../research/study1/pilot_summary.json), [`../research/study1/env_check_summary.json`](../research/study1/env_check_summary.json) | Recorded summaries: development pilot of 2026-12-18 (780 records), environment check of 2026-12-15 |
| [`literature/01-field-orientation.md`](literature/01-field-orientation.md) to [`literature/04-implications.md`](literature/04-implications.md) **(Korean, except the log)** | Literature on picker congestion and routing, in four parts ([search log](literature/03-review-log.md)) |
| [`roadmap.md`](roadmap.md) | The research-era roadmap (steps 1 to 8, state of 2026-12-15); the product's plan is `product.md` |
| [`development-ko.md`](development-ko.md), [`plan-ko.md`](plan-ko.md) **(Korean)** | Development record of phases 0 to 9, and the plan of phases 10 to 32 |
| [`reports/phase5-9-ko.md`](reports/phase5-9-ko.md), [`reports/front-aisle-ko.md`](reports/front-aisle-ko.md) **(Korean)** | Phase 5 to 9 report; the jam in the aisle in front of packing |
| [`reports/inbound-concurrent-report.md`](reports/inbound-concurrent-report.md), [`reports/dispatch-hook-report.md`](reports/dispatch-hook-report.md), [`reports/predictors-m1-m2.md`](reports/predictors-m1-m2.md), [`reports/rng-stage2-report.md`](reports/rng-stage2-report.md) | Reports of single steps: inbound during picking, the dispatch hook, predictors M1 and M2, random streams stage 2 |
| [`archive/literature-congestion-routing.md`](archive/literature-congestion-routing.md) | First literature draft of 2026-12-14, replaced by `literature/` |

Pictures: `img/readme/` (the front page: films and pictures made in CI, clips cut from `img/intro/`), `img/intro/` and `img/movement/` (the 3D pages), `img/monitor/`.
Measurements: `measurements/` (`baseline.jsonl`, `engine.json`, `monitor.jsonl`).

Archived experiment branches, kept as tags (`git checkout -b <name> archive/<name>` restores one): `archive/harness-h2c-controls`
(strict no-conflict control, context-conditioned shuffle, censored refit of the static arm); `archive/two-body`, `archive/two-body-wip`,
`archive/two-body-b-bodykey`, `archive/two-body-parkfit` (earlier two-body trolley prototypes); `archive/two-body-d-flclaim`
(forklift route-claim retention).
