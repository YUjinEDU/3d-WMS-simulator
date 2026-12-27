# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**Goal (owner, 2026-12-27): `docs/product.md`.** Drop in an order file and see what happens before hiring people or moving
shelves: a simulator, into which you can put your orders. Work that does not serve it waits; study 1 is finished.

A 3D (three.js) simulator of a footwear order-picking warehouse, driven by a public dataset (pick lines, waves, CAD rack
layout; stock is synthetic), plus a deterministic headless core used for research on congestion-aware routing at
dispatch. Where the project stands and what comes next: `docs/roadmap.md`. Docs index: `docs/README.md`.

## Commands

Node 20, 22 or 24 (`engines`); webpack needs no OpenSSL flag.

```bash
npm run build                 # webpack -> dist/
npm start                     # serve.js: dist/ on http://localhost:3001 (the simulator is `/`, "My orders" is `ask/`; no server needed, see docs/design/static-site.md)
npm run check                 # fast Windows-safe check: check:types, doc links, clearance, 2 goldens, build
npm test                      # fast gate: test:golden, then verify (build + headless tests in reduced form, ~3 min)
npm run test:session          # session, recording, roleView, disruptions, workRules, findings, packing, shipment, autonomous, pda
npm run test:gates            # no bash: dispatch policy, collision gate, quick liveness, test:field (CI runs this)
npm run test:field            # field-mode settings of the browser: two-stop lift and liveness seeds 1-6
npm run test:lab              # local warehouse research lab CLI/Python/MCP suite
npm run test:full             # slow pre-merge gate: golden, verify --full --e2e (full forms, mutation runner; ~20 min)
npm run test:golden           # KPI JSON + canonical state digest byte-identical to scripts/golden/ (11 runs, ~12 s wall)
npm run test:e2e              # fast gate + browser checks (Chrome via CHROME_PATH), server on port 3041
npm run test:liveness         # full movement liveness sweep, 599 runs, 10 jobs (~9 min)
npm run test:mutation         # mutation runner, every mutant must be killed (~5 min)
npm run test:docs             # every relative link / docs/ path in the docs resolves
npm run test:words            # page words: en.js and ko.js same keys and placeholders, no Korean text under src/ outside ko.js (docs/design/languages.md)
npm run build:package          # dist-package/: the web part of the npm package (prepack runs it); docs/design/package.md
npm run test:package           # npm pack, install the tarball in a new folder outside the repo, run people and the server (~40 s)
npm run test:appearance        # CI only (Chrome + npm start): screenshots and computed style; scripts/e2e/appearance_diff.js compares two runs
npm run test:visit             # CI only (Chrome): bytes, requests and time of the first visit to the simulator (until the first moving picture) and to the people page (`ask/`), as Pages would serve it; docs/design/static-site.md
node scripts/sim_headless.js --hours 4 --pickers 6 --strategy RANDOM --seed 9173 --json   # one headless run
```

A single test is one script: `node scripts/test_<name>.js` (e.g. `test_movement.js`, `test_predictors.js`,
`test_unit_conservation.js --strict`). `VERIFY_JOBS=N` sets verify's parallelism (default: physical cores, at most 10; never
more than N sim processes at once). What each test catches and why it is in the fast or the slow gate: `docs/testing.md`.
`run_mutations.js --kill-with=<script>` runs mutants against another test. There is no linter.

Research runs: `node scripts/research/run_arm.js --arm F0 --seed 11001 ...` (one record) or `--matrix` (header of the
file lists flags); `pilot.js`, `tune.js`, `fork_oracle.js` build on it.

## Architecture

**Sim vs render.** `src/core/sim/` and `src/core/session/` are pure deterministic JS: they never import three.js
or touch the DOM, and run the same headless and in the browser. Render (`src/core/FootwearSimulator.js`,
`src/core/footwear/*` scene files, `Replay.js`/`Picking.js`/`PackingStation.js`) binds to and reads `WarehouseSim`
state without recomputing stock or task completions.

**`WarehouseSim` and subsystems.** `WarehouseSim.js` holds the constructor, `reset()` and the tick `step(dt)`
(0.25 s), which calls in fixed order: supervisor → inbound → dispatch → forklifts → pickers → packing → outbound →
deadlock guard. The step methods live in `src/core/sim/subsystems/*.js` (13 modules, three of them for the opt-in flow `line`: `inbound`, `dispatch`,
`picking`, `scanning`, `forklifts`, `packing`, `packers`, `outbound`, `disruptions`, `kpis`) as classes whose
methods `attachMethods` copies onto `WarehouseSim.prototype`; they are never instantiated and `this` is the sim.
All state lives on the sim.

**Addresses.** The simulator is the front page: `/` is the welcome (class-based warehouse, the day already running, one card), `ask/` is the people page ("My orders", one entry in the simulator's header and the link of its card; `src/ask`), and `3d/` only forwards to `/` with the query and the hash kept. All addresses are relative; the checks' addresses are in `scripts/e2e/addresses.js`. `/?depot=RANDOM` is a named warehouse standing still at the start, no card, which is how every browser check opens one (`scripts/e2e/depotUrl.js`; a check that needs the list of warehouses adds `list=1`); `?list` is the list. `docs/design/static-site.md`, first sight of the simulator.

**Words.** The page is English first, Korean second: all text is in `src/core/words/` (`en.js`, `ko.js`, `t(key, values)`); never a Korean string in code. The engine's own Korean sentences stay as they are (the model hash covers them) and are translated at the screen with `shown()`. `docs/design/languages.md`, glossary `docs/glossary.md`. Node defaults to Korean (`WMS_LANG=en`), the browser to English.

**Session & research lab.** `src/core/session/` holds the shared scenario contract (`scenario.js`), reproducible
recordings (`recording.js`), role-scoped views (`roleView.js`), pick-to-ship pair tracing (`shipment.js`),
order timelines (`orderTimeline.js`) and anomaly detection (`findings.js`). `lab/` provides a standalone local
research lab (`node lab/cli.js`, `lab/python/warehouse_lab.py`, `node lab/cli.js mcp`) over the same engine.

**Two layers of truth.** Physical state (`trueInventory`, agents, units) vs the WMS record (`InformationLayer`, system
stock and Sentry-style statuses); errors and phantom stock are the gap between them. The WMS is reached only through
`wms/WmsAdapter` (`LocalWms`; `SentryWms` REST is deferred). `unitLedger.js` accounts for every pair dock to dock.

**Movement.** `src/core/footwear/TrafficGrid.js` owns aisle access (aisle sets, locks, waiters, wait-for cycles,
yield and back-off requests). `src/core/sim/movement/` holds the motion model: picker and trolley as one rig (`cart.js`),
walking, making room and ways round (`routeStep.js`, `aside.js`), following, forklift traffic and route reservations, what
is solid (`rackClearance.js`). Aisles are 1.47 m and
two-way; two trolleys cannot pass in an aisle. Rules and open items: `docs/sim/movement-behaviour.md`.
Opt-in (`moveRule`, default `original`): passing in the one two-lane aisle, `autonomy.js`, `space.js`;
`docs/sim/autonomous-movement-ko.md`.

**Picking.** `subsystems/picking.js`. Opt-in (`scanRule: physical`, default `original`): the scan decides whether a box
enters the tote, `subsystems/scanning.js`; `docs/sim/pda-scan-ko.md`. Both settings are fixed at `reset()`.

**Planning seam (study 1).** At dispatch a picker gets a pick list + route chosen once and never changed.
`planning/propagate.js` enumerates route candidates, `observe.js` builds the observation (L1 = issued plans only),
`predictors.js` estimates aisle-entry waits (M1 rule, M2 projection), `dispatchPolicies.js`/`studyArms.js` define
the arms (F0 shortest, M1, M2, and the learned M3 in `planning/m3.js`, trained by `research/m3/train_m3.py`).
Design: `docs/study1/experiment-design.md`; M3: `docs/study1/m3.md`; decisions before the test:
`docs/study1/decisions-2026-12-19.md`; confirmatory result (reviewed 2026-12-27, sound with corrections): `docs/study1/results-2026-12-19.md`, run by
`scripts/research/confirm.js` (the only door to the test role; the test partition is now spent).

**Packing flow.** `packFlow` is fixed at `reset()`: `direct` (default; study, headless, goldens), `line` (browser
default: packers stay at the bench, take-away line, build area, dock workers, trucks over the yard; `subsystems/line.js`,
`dockWork.js`, `yardTrucks.js`, `lineLayout.js`, `yard/`; `docs/sim/packing-line.md`, `docs/sim/yard-and-dock.md`) or
`handled` (packers fetch, pack in steps and cart cartons to the bay themselves; `docs/sim/packing-flow.md`).

**Randomness.** Named, event-keyed streams (`rngStreams.js`): the same picker and task get the same draw whatever
else changed. `test_rng_isolation.js` checks that changing one factor moves no unrelated stream.

**Test layers.** Fast gate (`npm test`) and slow gate (`npm run test:full`), table in `docs/testing.md`.
`test_golden.js` (behaviour unchanged), `scripts/lib/movementWatch.js` (per-tick liveness:
gridlock G1, stalls, overlaps; used by `test_liveness.js` and the study harness), `audit_trolley_collisions.js
--gate` (no trolley/body/rack overlap), `scripts/mutation/run_mutations.js` (mutant = file + exact string; a target
that is missing or not unique is an error), `scripts/research/sim_clone.js` (clone + state digest, canonical:
keys sorted, an undefined property counts as absent; memo fields must be listed in `DERIVED_KEYS`).

## Rules

- **Behaviour-preserving changes** (refactors, optimisation) must keep `npm run test:golden` byte-identical. Do not
  re-record goldens to make a change pass; re-record only for an intended behaviour change, and say so.
- **Per-tick objects keep one hidden class**: agents, motion states, peers and records declare every field in their
  literal or factory (`undefined` until set); no fields added later, no `delete` (`docs/architecture.md` Performance).
- **Study records are tied to code.** Run manifests hash `src/core`, `scripts/research`, `scripts/lib/movementWatch.js` and `research/m3/train_m3.py`; any change there
  invalidates recorded fit/tune/env-check runs. The study environment as checked is tagged `study-env-2026-12-15`.
- **The test partition is spent** (study seeds 15001 and up, test tapes): the confirmatory run was done on 2026-12-19. Do not rerun it to tune anything; any later use of it is exploratory and must say so.
  Development seeds 11001–11039, fit 13001–13024, tune 14001–14010.
- **A run that deadlocks is a failed run and stays in the analysis** (movementWatch decides).
- **CPU is shared** (10 cores, 20 threads): at most 10 parallel sim processes in total, all agents together; measure speed in CPU time, not wall clock.
- **Modelling follows real warehouses and people**, kept simple: two-way aisles, pickers step aside for forklifts and
  keep working. Do not add realism the study does not need without asking.
- Sentry WMS REST integration is deferred; simulator correctness wins where the two conflict.
- Push only as a separate command after reading the test results; never chain push onto a test run.
- `data/` is derived from the dataset (CC BY 4.0); the original dataset folder is read-only and not redistributed.
