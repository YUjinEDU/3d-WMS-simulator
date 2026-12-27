# Testing

Which command (moved here from the front page on 2026-12-27; the full list is in `../CLAUDE.md`):

| Command | What it checks |
|---|---|
| `npm run check` | Type check of `scenario.js`, doc links, camera clearance, layouts, My orders (the people page), 2 golden runs, build, static site |
| `npm run test:session` | Replay, role views, disruptions, work rules, findings, packing flows, yard, shipment trace, autonomous movement, PDA scan, line visit, break rule, your day in 3D (`test:day`) |
| `npm run test:gates` | Dispatch policy, floor and layouts, collision gate, quick liveness, walking, movement fuzz, field-mode settings (no bash; CI runs it) |
| `npm test` | All 11 golden runs byte-identical, build, headless verification (fast gate, about 3 min) |
| `npm run test:full` | Slow gate before a merge: full liveness sweep, mutation runner, browser checks (about 20 min) |
| `npm run test:lab` | The room count (`lab/test/test_room_count.js`: hand cases, the engine's route, published formulas, planted errors; about 5 s), the pace's arithmetic (`lab/test/test_pace.js`: lines an hour to seconds a pick and back, the bounds, the walk cut as the engine cuts it, the shelves' touch; under a second), the engine's room filled with the file's own products (`lab/test/test_room_fill.js`: jobs built as `people` builds them, every pick at the count's place under the three rules and in a changed room, refusals in words; about 10 s), the rooms tool (`lab/test/test_rooms.js`: its numbers against the count, each verdict's first line in both languages, refusals and exit codes, feet, command line and MCP alike, rows and names; about 10 s), `people --room` and `why --room` (`lab/test/test_people_room.js`: the room as text and as an object the same job, carry= in the trips, refusals in words, the room's path pure, webshop.csv in its own day of work, a file of one day, Korean; about a minute), the count's trips against the engine's (`lab/test/test_room_trips.js`: single_lines equal at carry 4 to 24, webshop at most 3 under, the cart's 8 orders said; about 10 s), `people --where` (`lab/test/test_people_where.js`: three lists written there, letters in the bays, odd and even facing, products at several places, every product at the list's place in the count and in the played room; a code read by hand both ways; the refusals and the question of `rooms --where`; why; how one code was read, under the answer, checked by hand on each list, once for several days; listForm for the page's form; about 20 s), then the lab: CLI, Python, MCP, the people and why tools |
| `npm run test:docs` | Every relative link and `docs/` path in `README.md` and `docs/` resolves |
| `npm run test:day` | Watch this day in 3D (`scripts/test_your_day.js`, `docs/design/see-your-day.md`): for the example, webshop.csv, a cutoff, 6 items to a box and a file without times, one try in the lab, its payload through `readDay`, and the sim built from it played tick by tick and as the 3D page plays it (frames, speeds, pauses) to the try's last tick, checkpoint and state digest; the payload's refusals. Then the same for the visitor's own room (`scripts/test_room_day.js`, `docs/design/room-in-3d.md`): a garage of 2 aisles, the form's default, 12 aisles and the largest room (20 aisles of 30 m), each one try in the lab, played from its payload on the block floor to the try's tick, checkpoint and digest. One process, about 1.5 min CPU |
| `npm run film:race` | Makes the README's race films again (`docs/img/film/`: 1200 px and phone, dark and light, English and Korean; about 10 min, 2 sim processes; Python with Pillow): it runs the example answer's crews with its packers on its seeds and fails unless their mean, earliest and latest finish equal `src/ask/answers/example.json` on the seeds it tried, or a film is over 2 MB (phone 1.2 MB). Run it after that answer changes |
| `npm run film:page` | The film of the people page at the top of `docs/your-warehouse.md` and its Korean twin (`scripts/e2e/film_page.js`; CI job `film-page`, a commit with `[film:page]` in its message): the candle shop's file dropped, the room drawn and changed, its people, the answer and the button to 3D (`page-room-light-*`, about 15 s); 1200 px, light, English and Korean, WebP with a still. The page's waiting is shortened and `page.json` says by how much. Exit 1 on a film over its weight or length, or with pictures that do not belong between their neighbours (`film_check.py`). `page.json` gives each film the room its answer was given for (from the page's own address) and the lab command with the same first sentence; `python -I scripts/e2e/film_check.py --answers docs/img/film/page.json` runs those commands and fails when a sentence differs. `--publish <artifact folder>` copies the films and one `page.json` into `docs/img/film/` |
| `npm run film:room3d` | A visitor's own room (`scripts/e2e/film_room3d.js`; CI job `film-room3d`, `[film:room3d]`): three cuts of room `6-9.6-1.5-4-6-m`: following a picker at the shelf in 3D at 5x (the moment chosen by rule in Node: `--find`), the people page's form at 1440 px with the aisles pressed up from 3 to 6, the same room in 3D from above with the answer's crew at 60x; light, English and Korean, about 9 s, WebP and a still. The day is made in Node as the page's button makes it (people, watchDay); exit 1 when the form's room is not the 3D room or the 3D crew not the answer's |

Two gates (2026-12-16):

- **Fast gate**, `npm test`: `test_golden.js`, then `scripts/verify.sh` (build and every headless check, each costly one
  in its reduced form). About 3 min wall with 10 jobs (179 s on 2026-12-26; 245 s with 5 jobs before that day's speed
  work). Run it on every change.
- **Slow gate**, `npm run test:full`: `test_golden.js`, then `verify.sh --full --e2e`: the full forms of the costly checks,
  the full fork oracle, the mutation runner and the browser checks. About 20 min wall with 10 jobs (1149 s on 2026-12-26;
  about 41 min before that day's speed work). Run it before a merge.

Each costly check's reduced form is the form the mutation runner runs (`suiteArgs` in
`scripts/mutation/run_mutations.js`), so "every mutant killed" is a statement about the fast gate. The full forms
add coverage no mutant measures: more seeds, longer runs, the stress group, rare-event classes. That is why they
stay, in the slow gate.

**The settings the browser offers** (2026-12-25). Both gates also run the field-mode settings: `test_liveness.js --rule=...`
over seeds 1-6 with `moveRule=autonomous-styles,packFlow=handled,scanRule=physical,liftRule=two-stop`, and again with
`moveRule=autonomous,packFlow=line` (the flow the browser starts with). The default sweep
never turns these on, and seeds 3 and 5 of 8 pickers ended in a permanent gridlock without any check noticing.
`--rule=k=v,...` takes any setting `session/scenario.js` accepts and `--strategies=A,B` other slottings; `--rule` does
not go with `--full`. The same checks without bash: `npm run test:gates` (dispatch policy, collision gate 0.5 h, quick
liveness sweep, then `test:field`) and `npm run test:field` (`test_rack_lift.js` and the field-mode seeds). CI runs
`test:gates`; before, it ran only `test_rack_lift.js` of these, so `bfb32d5` reached `main` with the first two failing.

**A surviving mutant fails the runner** (2026-12-25). Until then the runner printed `SURVIVED` and still exited 0, so the
slow gate would have passed. Exit 1 now, except with `--kill-with`, where survivors are the answer asked for.

**Rules no test can miss** (2026-12-26). A run whose trajectories shift can leave a mutant alive that was killed before, so
its scene is then searched for again (random scenes, 160 runs of the sweep on the mutated engine) and pinned. Three
mutants were dropped because that search found nothing the real engine does not do as well: `NOSE = 0` (a second check in
`routeStep.finalizeStep` keeps the same gap), turning by a little at a rack end while making room (`making ||`), and who is
asked to make room for a truck by somebody else (`askedForTruck`). These rules stay in the code without a test of their own.

**One in a hundred** (2026-12-26). In the liveness sweep a run fails for a gridlock, overlap, jump or any other code at once.
Only a short self-ending wait without a reason (W, up to 60 s), an overtake at an aisle (O) and stepping to and fro (D)
may occur, in at most 1 % of the runs of a sweep: none in a sweep of fewer than 100. They are printed every time.

**What the sweep looks at** (2026-12-26). `movementWatch.js` also fails a run for two pickers or trolleys in each other (C), in
a rack, table or wall (K), jumps (J), people outside the building (X), a truck touching somebody (P), stepping to and fro
(D) and work begun away from its place (S). `test_movement_watch.js` puts each of these in by hand and expects it to be
seen. The six runs that failed on 2026-12-25 pass (full sweep of 2026-12-27, now with the learned arm M3: 598 of 599 runs without any fault; RANDOM 8P seed 3 with 2 stations waits up to 18 s with no reason written down and goes on).

**A second key hides the first.** The runner's `suites` had `test_walking` twice; the nine mutants under the first key
never ran, and nothing said so. They are one list now.

Process cap: single-process checks run `VERIFY_JOBS` at a time; checks that fork workers (dispatch policy, collision
gate, liveness sweep, mutation runner) run afterwards one at a time with `VERIFY_JOBS` workers, so no more than
`VERIFY_JOBS` sim processes run at once. Its default is one process per physical core, at most 10 (it was 5 until
2026-12-26); `VERIFY_JOBS=5` leaves room for other work. `test_golden.js` runs at most 10 children; `test_dispatch_policy.js` runs 4
(`--jobs=N` lowers it). The mutation runner gives every forking suite one child (`suiteArgs`), so its own `--jobs`
bounds the processes.

**Shorter without checking less** (2026-12-26). The longest checks start first, in the pool, in the liveness sweep and in
the mutation runner, so no single long one is left at the end. The full fork oracle runs as three steps side by side
(`--quick` for sections 1-4, `--part=5`, `--part=6`). The mutation runner sets `FAIL_FAST=1`: `test_liveness.js`,
`test_walking.js` and `fuzz_movement.js` then stop at their first failure, since one is enough to kill a mutant. The
control run of the unchanged engine has no failure to stop at, so it still goes through the whole suite.

**The screens' own checks run in CI only** (2026-12-26). `verify.sh --e2e` runs the scene checks (`fw2`, `line`, `flow`,
`render_pose`, `movement`, `assets`). The ten checks of the panels (`test:monitor`, `test:operations`, `test:autonomous`
and so on, the `browser` job of `.github/workflows/warehouse.yml`) are not in any local gate: after a change to the engine
or a panel wait for CI, or run them by name.

## What CI runs

`scripts/ci_plan.js` decides per commit. `main`, the integration branch, pull requests and a commit message with `[full]` get every job on Node
20, 22 and 24. The `quick` job is four parts side by side (`check`, `session`, `gates`, `lab`). Any other branch gets them on Node 22 and the browser checks of the screens it changed; the rest runs when
the work is merged. No run is stopped by a newer commit, so every red mark is a check that failed. A check that fails now and then is
repaired, not repeated: wait for a state, never for a time (`settle()` in `scripts/test_ask_page.js`, `waitFor()` in `scripts/e2e/cdp.js`).

**Relations** (2026-12-27). `node lab/test/relations.js` changes order files in ways whose consequence is known (renamed, reordered, another date or encoding, more work, more pickers, two halves, smaller items, rest owed) and asks `people` again; breaks not listed in `lab/test/relations_known.json` exit 1. Its quick form (two made-up files, crews up to 3) is a test in `test:lab`; the full form (about 2 h on the repository's 12 files with a cold cache and 2 processes) belongs to no gate. `design/relations.md`.

**The package and the page's looks** (2026-12-27). `npm run test:package` (`scripts/test_package.js`, about 40 s, CI job `package` on Linux and Windows) packs the repository, installs the tarball in an empty folder outside it and runs the command there (size under 5 MB, `people` on a sample with the package folder unwritable, the page from the local server); it does not belong to the gates above. `npm run test:appearance` (CI job `appearance`, needs Chrome and `npm start`) saves screenshots and the computed style of the page; `node scripts/e2e/appearance_diff.js <before> <after>` compares two runs. The CI quick job runs on Node 20, 22 and 24; the browser jobs on 22 (the Chrome driver needs the global `WebSocket`). Times on the Windows runner (2026-12-27): `check` 42 s, `test:ask:engine` 3.5 min, `test:session` 5 min, `test:gates` 8 min, `test:lab` 7 min; each part adds about 30 s to set up.

## How "what a test catches" was measured

- **Own mutants** (measured 2026-12-16). The mutation runner (`node scripts/mutation/run_mutations.js --jobs=5`): 101 mutants, each a
  file + exact string; every one must be killed by its suite, in the fast-gate form. All 95 killed, no target error,
  before (40aa3a1) and after.
- **Shrunk forms.** `run_mutations.js --suite=<s> --kill-with=<script> --kill-args=...` runs a suite's mutants against
  another script or another form of the same one. It was used to show that `test_observation_leak --quick` and the
  collision gate at 0.5 h and 1 h still kill their suites' mutants (2/2 each). The runner already ran
  `test_unit_conservation --quick`, `test_liveness --quick`, `test_fork_oracle --quick` and the gate at 0.5 h.
- **Overlap.** All 95 mutants were run against the four broad simulation tests. A mutant another test also kills is
  not unique to its own suite:

  | Mutants of \ run against | test_movement | test_congestion | test_unit_conservation --quick | sim_headless |
  |---|---|---|---|---|
  | test_movement (30) | 30 | 2 | 1 | 0 |
  | test_inventory (17) | 2 | 3 | 3 | 1 |
  | test_congestion (11) | 5 | 11 | 0 | 1 |
  | test_calibration (7) | 1 | 0 | 0 | 0 |
  | test_unit_conservation (7) | 0 | 0 | 7 | 0 |
  | test_liveness (2) | 1 | 0 | 0 | 0 |
  | audit_trolley_collisions (2) | 2 | 1 | 1 | 1 |
  | sim_headless (2) | 0 | 1 | 0 | 2 |
  | the 13 study, rng, clone and dispatch suites (17) | 0 | 0 | 0 | 0 |

  The overlap is small. Every suite kills mutants no broad test kills, so no suite is redundant: the gain is in
  shrinking the costly ones, not in deleting. `test_golden.js` is not counted as a killer. It fails on any behaviour
  change at all, intended or not, so it says nothing about whether a property holds.
- **Defect classes** are the documented failures each test was written for or has caught
  (`docs/sim/movement-behaviour.md`, `docs/sim/trolley-collision-audit.md`, `docs/reports/*`, `docs/study1/*`).

## The table

Times are for the test alone (no other load), base 40aa3a1 ("before", full form as verify.sh ran it) and this branch
("after", fast-gate form; slow-gate form in brackets). CPU is the sum over the test's node processes. The simulator
itself is about 18% cheaper after the object-shape work (`docs/architecture.md`, Performance), so part of every
"after" is that.

| Test | Before CPU / wall s | After CPU / wall s | Own mutants (unique) | Defect classes it guards | Decision |
|---|---|---|---|---|---|
| `test_golden.js` (11 runs) | 65 / 10 | 57 / 9; 105 / 20 since 2026-12-26 (the rebuilt walking costs twice the time) | not in runner | Any behaviour change: KPIs, draw counts, canonical state digest; stress run (staffing, profile switch, forced forklift back-offs, retreat), study seeds 11035 (forklift retreat), 1018 (picker yields) | Keep; runs before verify |
| webpack build | 29 / 7 | 28 / 7 | – | Browser bundle builds | Keep |
| `check_doc_links.js` | 0.1 / 0.1 | 0.1 / 0.1 | – | Broken doc links and paths | Keep |
| `test_footwear_layout.js` | – / 1 | – / 1 | – | The layout the engine receives differs from what `/api/GetLayout` of the removed server sent (the reshaping is `footwearLayout.js`) (SHA-256 per strategy, `golden/footwear_layout_api.json`) | Keep; in `npm run check` |
| `test_opening_view.js` | – / 0.5 | – / 0.5 | – | The first picture on a canvas that is not wide (a phone upright, a narrow window): the packer nearest the wide view stands large under the welcome card, head, hands and feet in the picture, through a three.js camera with the simulator's lens; the wide screen keeps its view (`openingView.js`, `design/static-site.md` First sight) | Keep; in `npm run check`. The browser check of the same rule is the `front` pass of `scripts/e2e/appearance.js` (CI) |
| `test_words.js` | – / 0.5 | – / 0.5 | – | A key in one language and not the other, a different `{placeholder}`, Korean text under `src/` outside `words/ko.js` (comments and the model files excepted), a `t("key")` that does not exist or is called with other values than its message takes, `index.html` out of step with `en.js`, a wrong plural or language choice (`design/languages.md`) | Keep; in `npm run check` |
| `test_race.js` | 13 / 7 | – | – | The trace of a run for the three plans of My orders (`lab/lib/trace.js`) changes the run (state digest, finish and record with and without it), a sample missing, a picker outside the floor; prints the size of a day of 8 hours and 8 pickers. With `src/ask/make/race.js --check`: `answers/race.json` out of step with the saved example (`design/screen.md`) | In `npm run test:ask:engine` (CI) |
| `test_static_site.js` | – / 1 | – / 1 | – | A file the page asks for is missing from `dist/` at the root or under a sub-path, a root-absolute address, a request to an API, a trigger on the Pages workflow other than by hand, an absolute address that is not the site's in a build made for Pages (it makes that build itself, about 20 s; `--no-public` leaves it out), an icon or the 404 page missing (`design/static-site.md`) | Keep; in `npm run check`, after the build |
| `test_check_published.js` | – / 1 | – / 1 | – | `scripts/check_published.js` finds the faults of a publication: a missing worker, day, csv, chunk or font, a script that is a page, a wrong content type, a cut file, a 404 page answered with 200, a preview picture, `og:url` or canonical that is not the site's, a script from another origin; against `dist/` served under `/3d-WMS-simulator/` (`design/static-site.md`, "After a publication") | Keep; in `npm run check`, after `test_static_site.js` |
| `validate_dataset.js` | 2.8 / 2.7 | 2.8 / 2.6 | – | Dataset invariants (`sim/dataset-findings.md`) | Keep |
| `test_rng_streams.js` | 0.1 / 0.2 | 0.1 / 0.2 | – | Stream algebra | Keep |
| `test_rng_event_keys.js` | 4.3 / 2.2 | 3.6 / 1.9 | 1 (unique) | Event-keyed draws lose their task key (`sim/rng-streams-plan.md`) | Keep |
| `test_rng_isolation.js` | 28.5 / 25 | 26 / 23 | 1 (unique) | A draw site wired to a shared or wrong stream (`reports/rng-stage2-report.md`) | Keep as is: one 4 h base and its variants are the test |
| `research/sim_clone.js` | 9.7 / 6.3 | 8.7 / 5.7 | 1 (unique) | Clone shares state with the original (`sim.planning.classify`, found on the two-body merge); canonical digest self-check | Keep |
| `test_fork_oracle.js --quick` [full] | 15 / 10 [full: 236 s wall] | 14 / 9 [full in slow gate] | 1 (unique) | Shared-input identity, digest coverage, label logger passivity (`study1/harness-2c.md`) | Quick in fast gate, full in slow gate (was in neither) |
| `test_inventory.js` | 1.7 / 1.0 | 1.6 / 1.0 | 17 (11 unique to it among the broad tests) | Stock, replenishment, shorts, routing | Keep |
| `test_route_candidates.js` | 0.9 / 0.8 | 1.0 / 0.8 | 2 (unique) | Candidate dedupe, wait propagation | Keep |
| `test_predictors.js` | 1.0 / 0.8 | 0.9 / 0.8 | 2 (unique) | M1/M2 entry rule and lag (`reports/predictors-m1-m2.md`) | Keep |
| `test_dispatch_policy.js` | 28 / 8.2 | 24 / 6.5 | 2 (unique) | Frozen plans re-sequenced; a policy handed a live route (`reports/dispatch-hook-report.md`) | Keep; runs after the pool (forks 4 headless runs) |
| `test_observation_leak.js` | 92 / 78 | 44 / 36 (`--quick`) [full 67 / 55] | 2 (unique; both killed by the early sections) | Forbidden fields in observations; shuffled reading true plans; runner-path leaks and positive controls for scans, trip ends, an injected leak (`study1/harness-2a.md`, `study1/harness-2b.md`) | `--quick`: 3 trials and at most 3 sampled dispatches per arm instead of 6 and 6; every positive control and the injected leak still fire. Full in slow gate. Clones in its section 5 share one input set per dispatch |
| `test_study_cases.js` | 0.4 / 0.3 | 0.4 / 0.3 | 1 (unique) | Random-tie issues a longer candidate | Keep |
| `test_movement.js` | 17 / 13 | 14 / 11 | 29 | Rule F, forklift waits and reservations, refuge, retreat, kernel constants; fixtures for seeds 77, 50, 1018, 11035, CLASS-BASED 8P seed 1 (`sim/movement-behaviour.md`) | Keep |
| audit `--selftest`, `--verify-passive` | 1.9 / 1.3 | 2.0 / 1.2 | – | The audit's own detectors; the audit does not change the sim | Keep |
| Collision gate `--gate` (8 runs) | 103 / 26 (4 h) | 25 / 4.5 (0.5 h) [4 h: 91 / 24] | 4 (2 also killed by test_movement) | Trolley or body in a rack, sim pose and rendered frames; reversal coupling; the trolley bar off arm's length or turned past its limit (`sim/trolley-collision-audit.md`) | 0.5 h in fast gate (the runner's form); 4 h in slow gate, since overlaps are a whole-run property |
| `test_congestion.js` | 35 / 29 | 28 / 22 | 11 (6 unique) | Calibrated congestion: inter-pick tails, lines/h band, blocked per 100 picks over fixed seeds (`sim/calibration.md`) | Keep as is: its thresholds are means over fixed seeds, and fewer seeds would change what they mean |
| `test_inbound_concurrent.js` | 7.0 / 4.2 | 5.7 / 3.4 | 1 (unique) | Dispatch paused during inbound (`reports/inbound-concurrent-report.md`) | Keep |
| `test_liveness.js` | not measured (workers were killed before reporting CPU) / 54 (61 runs) | 165 / 165 at one job (`--quick`, 21 runs) | 5 | G1, G1b, G1f, W, L, V, O, B (`sim/movement-behaviour.md`). The reduced sweep caught 26 of 61 failing runs on an earlier `main` (`reports/rng-stage2-report.md`); single rare failures (1 in 411: CLASS-BASED 6P seed 29) need the full sweep | `--quick` in fast gate (the runner's form; a broad regression fails many seeds and shows there too); `--full` in slow gate |
| `test_calibration.js` | 3.0 / 1.8 | 2.8 / 1.5 | 7 (6 unique) | Calibration constants reverted | Keep |
| `test_floor.js` | – | 1.3 wall | 3 (written for it) | The floor model against hand numbers: 147.6 in per bay, rack and cross-aisle ends, point labels where pickers stalled at 2–4 east bays, racks solid and cross aisles free, anchors in their own place, an order file whose first- and last-bay picks are walked to, a short line and a closed ledger (`design/layout-study.md`) | `check` and `test:gates` |
| `test_tote.js` | – | 6 wall | 15 (written for it) | Pickers with a tote on the block floor (`carrier: tote`, nobody blocks anybody), counted from outside with the floor's own geometry: one picker with two orders walked against a pencil sum and distance over speed; six pickers walk full steps except at waypoints (walking = distance / speed, picking = drawn times), nobody waits, the aisle record others read is empty every tick; the strict watch with check C off by name finds nothing and with C on finds overlaps; the seconds added to picks = the test's own count of picks begun with company in that aisle × `companySec`; three planted errors (a short step, people blocking a step, a picker counting itself as company), each loaded in a child process, must each fail its section (`design/layout-study.md` section 9) | `check` and `test:gates` |
| `lab/test/room_metres.js` | – | 2.5 min, one process | – | One picker, one day: the engine's metres against the room count's over 20 rooms and the three rules for places, one wave and `people`'s waves (120 runs); every difference named and counted: the packing legs (the unload leg in the plan, staging legs, the straight last leg to the table; counted by the count, the same 10.84 m in every room), keep-right lanes, large orders cut in file order, waves (`design/two-rooms.md`) | by hand (`--rooms=N` for fewer) |
| `lab/test/room_pace.js` | – | 40 s, one process | – | The visitor's lines an hour, turned into seconds a pick by `lab/lib/pace.js`, come back from the engine within 5 %: 3 files x 3 rooms x a tote and a cart, asking 50, 75 or 100; a pace the room does not allow is refused and the nearest it allows asked; the count's trips within 3 % of the engine's (`design/pace.md` section 2) | by hand |
| `lab/test/room_packers.js` | – | 4 min, one process | – | A packer more never costs the pickers walking: long_orders.csv in one room, 6 pickers, 1 to 8 packers, 3 seeds; the metres a trip may grow only by what the tables actually unloaded at cost more (from the floor), the finish may not be later than with fewer packers beyond 5 min or 2 % (`design/two-rooms.md`, the waiting places) | by hand |
| `sweep_rooms.js` | – | written before the run: `lab/test/room_liveness_sample.json` (seed 20261228, 320 runs, 8 corners forced); `--wide`: `lab/test/room_liveness_wide_sample.json` (seed 20261229, 200 runs, the corners of 1-20 aisles and 2-25 bays, every room with a side outside the first sample's range); `--ends`: `lab/test/room_liveness_ends_sample.json` (seed 20261230, 76 runs: 2-20 aisles x the packing table at the left and right end x crews 1 and 8) | – | Liveness of tote pickers in every room the form allows (4–12 aisles, 3–10 bays, 1.2–2.4 m, 1–6 shelves, 1–40 products a shelf), crews 1–8, jobs built as `people` builds them in a room of the file's own products; the strict watch with check C off by name, and no short pick. `--run` refuses a sample file the seed does not draw; two processes at most; `--aisles=even` runs only the rooms with an even number of aisles | by hand |
| `test_layouts.js` | – | 83 / 32 (`--quick`, 18 runs, 2 jobs) | – | Lab layouts under the full watch of `test_liveness.js` (same codes, B included), plus unreached pick locations and ledger closure; a run that throws is a failure. `--full`: every range end, seeds 1–4, 6 and 8 pickers, 2 h (224 runs); `--check-plan` builds each layout once; `--filter` runs a slice | `--quick` in `test:gates`; `--full` (`npm run test:layouts:full`) by the supervisor |
| `test_unit_conservation.js` | 119 / 108 | 8.7 / 5.8 (`--quick`, 3 runs) [full 91 / 82] | 7 (unique; no other test kills any) | Dock-to-dock closure, identities I1–I3, order lifecycle F1–F6. Full adds the 32-config matrix, 8 h growth (F4) and the stress group S1–S6 (cancels, Bay C overflow, picker count lowered mid-trip (the S3 freeze in `sim/movement-behaviour.md`), stations closed while busy, profile switch, reset, synthetic freeze) | `--quick` in fast gate (the runner's form, all 7 killed); full in slow gate |
| `test_wms_adapter.js` | 7.1 / 10 | 7.1 / 9.7 | – | LocalWms / Sentry adapter contract | Keep |
| `sim_headless.js` (smoke) | 3.9 / 2.3 | 3.2 / 1.8 | 2 (1 unique) | KPI fields; invariants every tick; validation quantiles | Keep |
| `test_autonomous_movement.js` | – | 12 wall | 2 | The opt-in move rule: constructed passes and refusals, overlap measured from positions, five whole runs (two of them stood still for good before 2026-12-25), replay, clone (`sim/autonomous-movement-ko.md`) | In `npm run test:session` and the mutation runner |
| `test_walking.js` | – | 9 wall | 46 | Pickers with trolleys sorting things out among themselves, one constructed scene each, under both move rules: places taken, head to head, among the tables, beside who rests, around a waiting truck; in every tick nobody overlaps, jumps, spins or steps to and fro (`sim/movement-behaviour.md`) | In `verify.sh` and the mutation runner |
| `fuzz_movement.js` | – | 11 wall (`--most 7 --n 50`) | 1 (unique) | Three to seven pickers and a truck put down at random round neighbouring aisle mouths; everybody gets there within 420 s, and in every tick nobody overlaps or jumps (`sim/movement-behaviour.md`). A failure is replayed with `--only <seed> --trace 1` | 50 seeds under both move rules in `verify.sh` and `test:gates`, 400 in `--full`; 15 in the mutation runner |
| `test_drawn_frames.js` | – | 6 wall | 2 | What the browser draws between two ticks: no picker, trolley or turn hops from one frame to the next, a trolley at rest is drawn where the sim has it. The judge looks at ticks and cannot see this: 640 hops in 2 h, one at the end of every walk, and trolleys drawn 2 m off at rest | In `verify.sh` |
| `test_movement_watch.js` | – | 1 wall | – | The judge itself: each defect put in by hand is seen, and nothing else | In `verify.sh` |
| `test_packing_flow.js` | – | 22 wall | 12 | Flow `handled` on every tick: one picker per table, a packer packs only what it has fetched, walks round trucks and not through them, nobody jumps or spins, one at a container of a bay, no two in one place at a shelf, nothing put on a lot on the move; replay, copies. `--sweep=4001-4060`: 60 other days (`sim/packing-flow.md`) | In `npm run test:session` and the mutation runner |
| `test_rack_lift.js` | – | not measured | 2 | The opt-in two-stop lift: stock through both lifts; no truck sent to a bay over the central corridor while the other works in the aisle beside it (RANDOM 8P seed 11) (`field-ko.md`) | In `npm run test:gates` and the mutation runner |
| `test_pda_scan.js` | – | 13 / 13 | 5 | The opt-in scan rule: one box in one place every tick, no completion without its own accepted scan, faults, WMS outage and repeats, cancel, empty shelf (`sim/pda-scan-ko.md`) | In `npm run test:session` and the mutation runner |
| `test_line_visit.js` | – | 1 wall | 3 | The opt-in line rule `visit` on a hand-made wave of known quantities: units picked and packed, visits, a visit's first unit drawn as in the original run (to 1e-9 s), each visit's clock time within half a second of first unit + `unitSec` per further unit (floor: two ticks a unit), ledger closed, scan rule `physical`, trip limits `tripUnits` / `tripVisits`, `lineRule` refused mid-run | In `npm run test:session` and the mutation runner |
| `test_break_rule.js` | – | 10 wall | 2 | The opt-in `breakRule: due` on the example day, 4 pickers: with the original rule every picker rests while a trip waits (the fault, at least 5 min), with `due` never; as many breaks; the last order at least 5 min earlier; every order packed, ledger closed; a bad value refused | In `npm run test:session` |
| `test_packing_line.js` | – | 56 wall | – | Flow `line`, every tick with 2, 4, 6 and 8 stations: nobody jumps, spins or touches anything, nobody is stuck, cartons in order and spaced on the line, one truck in the yard, loading only at the door, no carton lost, every order through its door; copies, recording, closed stations, browser rules, `reset()` (`sim/packing-line.md`). `--sweep=A-B`: other days of 4 h, `--field`: with the browser's rules | After any change to packing, dock work, the yard or forklift traffic near the highway run a sweep: it found every hang that the short runs did not |
| `test_yard.js` | – | 0.3 wall | – | The way of every kind of truck to every door and back: from and to the road, no steeper turn than its wheels allow, ends at the door, touches no hall, fence, booth or other truck (`sim/yard-and-dock.md`) | In `verify.sh` and `npm run test:session` |
| `test_shipment_trace.js` | – | 19 / 4 | 7 | Handled flow, every tick: each pair arrives as it was put into the tote, is in one place, the picture shows the counts of the ledger, containers neither overlap nor jump; overflow, cancel, outage, closure, clone (`sim/shipment-trace-ko.md`). `--sweep=N`: N other days and staffings | In `npm run test:session` and the mutation runner; run the sweep after a change to packing, bays or packer paths |
| Mutation runner | 236 s wall | 175 s wall (116 mutants) | 174 on 2026-12-26 (177 since 2026-12-27): 315 s wall with 10 jobs (737 s with 5, without stopping at the first failure) | – | Slow gate; suites in fast-gate form, one worker each |
| e2e: movement screenshots and browser parity | – | 4 s wall | – | Browser motion matches the sim | Slow gate (`--e2e`) |
| e2e: rendered trolley poses | – | 5 s wall | – | Rendered trolley vs emulation, no rack overlap (`sim/trolley-collision-audit.md`) | Slow gate |
| e2e: fw2, zero console errors | – | 114 s wall | – | Browser scene loads and runs without errors | Slow gate |
| e2e: line flow (`e2e/line.js`) | – | not measured | – | The browser draws cages, pallets and trucks as the engine has them; nobody and no truck hops between two frames; `reset()` with another number of stations | Slow gate |
| e2e: asset gallery | – | 28 s wall | – | Asset models load | Slow gate |
| `test_fork_oracle.js` (full) | 236 s wall | in slow gate; 212 s wall as three steps side by side on 2026-12-26 (474 s in one piece on the same engine) | – | Replay reproduces the whole-state digest; reversed order identical | Slow gate |
| `test_study_provenance.js`, `test_study_analysis.js`, `fork_oracle.js --selftest` | – | 6.7 / 4.0, 7.8 / 7.6, 22 / 17 | 3, 2 and 1 (unique) | Manifest binding, panel bootstrap, replay check | Mutation runner only (slow gate), as before |
| `scripts/measure_speed.js`, `scripts/trace_putaway.js` | – | deleted | – | – | Dead: nothing runs them, no document names them |

## Mutation runner per suite

Measured 2026-12-16, not again since; the runner prints today's job times. Job time (control plus mutants, seconds
summed over jobs) at `--jobs=5`, before (40aa3a1) and after:

| Suite | Before | After | | Suite | Before | After |
|---|---|---|---|---|---|---|
| test_movement | 191 | 165 | | test_study_provenance | 6 | 6 |
| test_inventory | 11 | 11 | | test_study_analysis | 18 | 16 |
| test_congestion | 291 | 193 | | research/fork_oracle | 47 | 46 |
| test_calibration | 14 | 12 | | test_fork_oracle | 17 | 16 |
| test_unit_conservation | 53 | 18 | | research/sim_clone | 16 | 14 |
| test_liveness | 69 | 155 | | test_rng_isolation | 68 | 58 |
| test_route_candidates | 8 | 1 | | test_rng_event_keys | 5 | 4 |
| test_predictors | 8 | 2 | | test_inbound_concurrent | 7 | 6 |
| test_dispatch_policy | 52 | 24 | | audit_trolley_collisions | 22 | 40 |
| test_observation_leak | 105 | 57 | | sim_headless | 7 | 6 |
| test_study_cases | 1 | 1 | | | | |

Job times depend on what else ran at the same moment, so small differences are noise. `test_liveness` and the audit
rise because the base runner let each job fork its default worker count (above the process cap); now each job gets
one worker (`--jobs=1`), so the same work takes longer per job and the runner's `--jobs` bounds the processes.

## Not changed, and why

- **Merging tests that run the same simulation.** `sim_headless.js`, `sim_clone.js`, `test_rng_isolation.js` and the
  golden runs all run RANDOM or CLASS-BASED 6P at seed 9173, but each checks something on its own schedule: every
  tick, a clone at 30 min, a base run against factor variants. Merging them would save under 10 s of CPU and couple
  unrelated failures, so they stay separate.
- **`test_congestion.js` and `test_rng_isolation.js`** are the longest fast-gate checks after the observation leak
  test (about 22 s each). Their seeds and horizon are part of what they assert, so they were not shrunk.
