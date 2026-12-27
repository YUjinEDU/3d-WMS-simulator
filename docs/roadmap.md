# Roadmap (research era)

> This is the roadmap of the research simulator, last brought up to date on 2026-12-15 (later lines in the table say their
> date). Since 2026-12-27 the project is a product: its goal, plan and state are in [`product.md`](product.md).

The [local research tools](../lab/README.md) implement the first usable scope of phases 17–28. Start with [Korean examples](../lab/recipes/ko.md) or the [four-condition picking example](../lab/samples/picking.json). See the lab guide for limits on layouts, calibration and external WMS integration.

[Current plan for phases 10–32 (한국어)](plan-ko.md) covers picker movement, open-source research tools and PDA-controlled handling.

Goal: a simulation that can serve as the base for research whose topic is not yet chosen. Every object
(racks, trolleys, pack stations, forklifts, trucks, people) interacts through physical hand-offs, from
inbound dock to outbound dock. Correctness comes before speed.

Steps are written as invariants, not features: a step is done when its exit test is a hard assertion in
`scripts/verify.sh`. Numbers below are from 4 h headless runs unless stated; re-measure before quoting.

## Where things stand (2026-12-15)

| Area | Level | Evidence |
|---|---|---|
| Unit conservation, dock to dock | done | `unitLedger`, closure 0 on every tick of 32 runs + stress group |
| Pack / ship lifecycle | done (step 2) | every picked pair is packed and shipped or sits in a named buffer; no stranded pairs |
| Picking times | medium | calibrated to literature and public data, not to this site |
| Movement and congestion | medium to high | full liveness sweep (599 runs, 156 of them the development units of the study under its four arms): 598 of 599 without any fault, one with waits of up to 18 s that end by themselves, on 2026-12-27, with people, trolleys, trucks, racks, jumps and steps to and fro all checked in every tick (`sim/movement-behaviour.md`, first section). Picker and trolley move as one rig; the pick list is fixed, the way is not. Open: passing inside an aisle only with the opt-in move rule (2.5c), 8-picker throughput calibration |
| Stock and replenishment | medium | quantities are synthetic; about 15% of lines short because the slotting table does not match demand |
| Inbound | low to medium | runs concurrently with picking (no dispatch pause); the truck appears with zero lead time in `direct` and `handled`; with `packFlow: line` it drives in over the yard, 3-5 min from the order to the first pallet (`sim/yard-and-dock.md`). Manifest derived from empty cell space |
| Time and demand | low | real wave timestamps ignored; no shifts; carrier timetable is an internal fixed interval |
| Physical hand-offs by people and equipment | medium with `packFlow: line`, low with `direct` | `line` (browser default): packers, take-away line, dock workers, cages, jack, lanes and trucks are bodies with places and capacities (`sim/packing-line.md`), in a layout of our own, not a measured site. `direct` (study, headless): packers and shipper are timers. In both the receiver is a timer; forklifts fixed at 2 |
| Experiment hygiene | medium to high | named rng streams per subsystem and entity, event-keyed draws, stock seed separate from run seed; constants not yet moved to `parameters.js` |
| Decision points and study harness | medium to high | dispatch seam, shared cost engine, rule and projection predictors, validated fork oracle, balanced tape blocks, provenance manifests, frozen analysis plan (`docs/study1/experiment-design.md` 10a); learned arm M3 built and tuned under the equal budget (`docs/study1/m3.md`); development pilot on the final code with M3, 780 verified records, no failed run (`docs/study1/review-2026-12-18.md`). Confirmatory run done 2026-12-19 on the engine of that date (`docs/study1/results-2026-12-19.md`): M2 and M3 each +3% over F0, M3 vs M2 not distinguishable; gates 1 and 2 not met as written (declared before the test). Open: independent review; the movement fixes behind the two gate deviations; a forklift-forklift route-reservation deadlock seen in 2 M3 test runs (not counted by the frozen rule). The movement changes of 2026-12-26 make every record, the tuned coefficients and the M3 model stale for the current engine |

## Steps

| # | Step | Exit test | Status |
|---|---|---|---|
| 1 | Unit conservation ledger | `initial + received == stages` every tick | done, on main |
| 2 | Handling units with identity; order lifecycle follows the units | no pair waits for a PACKED or SHIPPED order; an order ships only when its last carton has left | done, on main |
| 2.5 | Movement liveness and physical integrity | see below | 2.5a, 2.5b and 2.5d (assertions) done 2026-12-26; 2.5c only as the opt-in rule |
| 3 | Exogenous clocks: wave release at dataset timestamps, inbound schedule with lead time, carrier timetable, shifts | one dataset day replays at its real times; inbound and picking run concurrently by a stated policy | wave times done 2026-12-27 in the lab (`orders.day`, `lab/README.md`): a wave is unknown before its time and then waits for a free picker. The dataset has no inbound times, carrier times or shift hours; those three need values from a real site or a decision. The browser and `sim_headless.js` have no timed release. Open: without automatic release nobody calls a truck for a single urgent item (`stepDispatch` leaves before its receipt check) |
| 4 | Physical hand-offs: packers, receiver and loader as agents; forklifts unload and load; buffers have capacity and can block | every hand-off has a resource and a capacity | outbound side done 2026-12-26 as the setting `packFlow: line`; receiver, consolidation and breaks open |
| 5 | Experiment hygiene: one rng stream per subsystem, initial stock seed separate from run seed, constants moved to `parameters.js`, one implementation of WMS rules | changing one factor leaves every unrelated draw identical | rng stages 1 and 2 done; constants and single WMS rule implementation open |
| 5.5 | Split `WarehouseSim.js` (about 2,700 lines) by subsystem: inbound, dispatch, picking, forklifts, packing, outbound, KPIs. Pure moves, no behaviour change | KPI JSON byte-identical before and after for a seed set; full mutation run still fully killed | done 2026-12-15 (branch `YUjinEDU/split-sim`): `WarehouseSim.js` 3,323 -> 762 lines plus seven subsystem files and `shared.js` in `src/core/sim/subsystems/` (layout in `docs/architecture.md`); `scripts/test_golden.js` byte-identical (KPIs and strict state digest, 11 runs) |
| 6 | Real slotting and pick locations from the dataset (`skuLocs`, `locOrd`) | structural shorts explained or removed | can run in parallel. First measurement, 2026-12-27, on the 54 working days up to 2023-03-28 (62,710 lines, CLASS-BASED): 7.6 % of lines ask for an item without a rack place, and 11.1 % are demand of a day beyond all the rack space of the item (median day 2.3 %, worst 67 %). Such bulk probably never went through the shelves; the dataset does not say |
| 7 | Decision points as swappable policies: wave release, batching, routing, exception response, replenishment, dock assignment | a policy can be replaced without editing the sim core; observation models (true position, last-scan position, delay, noise) are explicit | dispatch (routing) seam done with observation levels L1 and L2; other decision points inventoried in `docs/sim/decision-points.md` |
| 8 | Pick-time shorts: a picker can find the bin empty at the shelf | short discovered in the aisle, with a response policy from step 7 | the mechanism exists with the opt-in setting `scanRule: physical` (`docs/sim/pda-scan-ko.md`); shelves are never found empty in ordinary runs, because dispatch reserves physical stock. A response policy is open |

### Step 2.5 in detail

Three defects, all reproducible on main 030998d and on the step 2 branch:

1. **Forklift gridlock that never recovers.** Both forklifts are routed down the same lane (x near the I/O
   corridor) with nothing arbitrating forklift against forklift. A forklift waiting inside `drivePath`
   has `isBlocked` false and no `waitState` entry, so the wait-for cycle detector cannot see it; pickers
   then freeze in `travel` with no blocked reason. Repro: RANDOM, 8 pickers, realism on, seed 57 on main
   (no pick after 1,723 s); seed 13 on the step 2 branch (no pick after 1,815 s).
2. **Picker stalls of 10 to 62 minutes** ("give way at aisle end"), in about half of the runs of a seed
   sweep. Off-shift pickers parked in aisles block others.
3. **Trolley integrity.** Only trolley against rack is checked in full runs. The 180 degree turn in a
   1.47 m aisle, trolley against trolley and trolley against a person are covered only by small fixtures.
   Same-direction pickers queue in single file even where passing is geometrically possible.

Exit tests: no agent without route progress for 10 minutes while work is pending, over strategies
CLASS-BASED and RANDOM and at least 100 seeds (`--strict-movement`); no overlap between any two bodies,
trolleys, forklifts or racks on any tick of the full runs, including the swept path of a turn.

Step 2.5 is delivered in small tasks, one defect class each, so that each can be verified and merged
on its own:

| Task | Content | Status |
|---|---|---|
| 2.5a | Liveness: forklift arbitration and wait registration, pickup-aisle lock, aisle-end stalls, off-shift pickers, wait decomposition | done, on main (one stand-off family left, listed above) |
| render | Rendered frames never cut racks; stale bundle guard; rack-overlap gate in `verify.sh` | done, on main |
| 2.5b-1 | In-aisle reversal: the picker turns, the trolley keeps its pose and is pulled out (push and pull modes) | done, on main |
| 2.5b-2 | Parked trolley and the picker's standing position are kept apart | done 2026-12-26: no trolley is parked while its picker works |
| 2.5b-3 | Follower stop gap covers the trolley's reach | done 2026-12-26 (`keepOff`) |
| 2.5b-4 | Trolley against trolley and trolley against another person as hard constraints (corridors, packing area) | done 2026-12-26, judges C, K, P |
| 2.5b-5 | Pose continuity: no heading or position jump beyond the motion limits in one tick | done 2026-12-26, judge J |
| 2.5c | Two pickers pass inside an aisle where the free width allows (the 2.95 m aisle; narrower aisles depend on trolley width, measured at 0.66 and 0.46 m); trolley dimensions become parameters | passing done 2026-12-25 as the opt-in setting `moveRule` (`docs/sim/autonomous-movement-ko.md`); only `L:9` is wide enough, throughput unchanged within seed noise. Open: trolley dimensions as parameters, `R:9` in front of packing (needs a site check) |
| 2.5d | Each overlap class in `audit_trolley_collisions.js` becomes a hard assertion as its task lands; congestion loss re-measured against the literature range | assertions done 2026-12-26; congestion loss not re-measured |

## Working rules for dispatched tasks

- One defect class or one deliverable per task. If a brief needs more than about three exit tests, split it.
- A worker runs the tests it adds and the fast checks. The full mutation run and the browser e2e run
  once, at merge.
- Tasks run in parallel only when their files do not overlap. Research, measurement, docs and renderer
  work can always run beside a core task.

## Order of work (owner decision, 2026-12-15)

Engineering cleanup came first on 2026-12-15 (owner decision): docs reorganised into `sim/`, `reports/`,
`study1/`, `archive/`; step 5.5, the `WarehouseSim.js` split into `src/core/sim/subsystems/` (pure moves,
3,323 → 762 lines); a golden regression check (`npm run test:golden`, KPIs and strict state digest byte-identical);
result-preserving speed work (golden 80.4 → 62.1 s CPU, verify about 4.3 → 2.7 min wall); a root `CLAUDE.md`.

Study 1 was run on 2026-12-19 (`docs/study1/results-2026-12-19.md`; independent review of 2026-12-27: sound with
corrections) on the engine before the movement model of 2026-12-26. The forklift reservation deadlock of two M3 runs did
not occur in the 599 runs of the sweep on the current engine; the old engine did not show it on those seeds either.
A repeat on the current engine needs new fit, tune and M3 runs and a new test partition: the present one is spent. Foundation work (2.5b-2 to 2.5d, steps 3, 4, 6, the remaining decision
points of step 7) follows the experiment. Literature basis: `docs/literature/`.

## Open decisions

- Inbound during picking: **decided 2026-12-15, picking continues during inbound.** Done (task 3a): the
  dispatch pause is removed; a needed truck is called at once and unloads, QCs and is put away while pickers
  pick, with only the aisle lock of the working forklift between them. Lead-time scheduling stays in step 3.
- `exceptionHold` has no drain: pairs whose pick was never recorded wait for a supervisor forever.
  Consolidation has no capacity. Both belong to step 4.
- 4,246 orders have a line count in the dataset that differs from the lines generated from the waves.
  Investigate in step 6.
- Order ship policy is "ship complete". Partial shipment per wave is a possible alternative policy (step 7).
- Sentry WMS integration is deferred. Step 2 chose simulator correctness where the two conflicted; the
  differences are listed in `docs/sim/wms-process-reference.md`.

## Research directions under discussion

Not commitments. Each lists what it needs from the steps above.

- Congestion-aware trip planning at dispatch (**chosen as the working topic on 2026-12-15, provisional**;
  it sets the priority order: 2.5, then 5 and 7, with 3, 4 and 6 after). Scope set by the user on
  2026-12-15: the decision is made **once**, when a picker is handed the pick list and route. Nothing is
  changed mid-trip and nothing is computed in real time. The planner sees the other pickers' assigned
  orders and routes and whatever is known of their progress, and tries to hand out a trip that avoids
  the congestion it can foresee. What may be decided at that moment: which batch goes to which picker,
  the visiting order of aisles and stops, and when to release the trip.
  - Experimental variable: what the planner knows about the others at dispatch time. Their issued plans
    are free (the system issued them); their progress is the uncertain part (none, last scan event,
    real-time position). The question is how much each level recovers of the congestion loss.
  - Why one-shot fits: it needs no in-aisle device beyond the pick list, and the literature reports that
    mid-route changes confuse pickers and that about 1 tour in 20 already deviates from the plan.
  - Limit to state up front: a one-shot plan cannot react to pick-time variance or to deviations, so its
    value is bounded by how predictable the other pickers' timing is. That bound is itself a result.
  - Literature (`docs/archive/literature-congestion-routing.md`): picker blocking is an established field, but no
    study was found that holds the algorithm fixed and varies position information for human pickers.
    Fair comparisons of learned against strong non-learned planners exist only for robots, where search
    is as good or better up to about 128 agents; expect a modest or null gain from learning at 2 to 8
    pickers, and design so that either outcome is a usable finding. Compare within one information
    level only, with a strong occupancy-aware rule as the bar a learned method must clear.
  - Calibration check owed first: published examples lose about 4 to 10% to blocking at 2 to 5 pickers;
    this simulator loses about 35% at 8. Re-measure after step 2.5 and explain any remaining gap.
  - Needs 2.5, 5 and 7.
- Preventing stock record errors instead of handling them: scan discipline, cycle-count policy. Needs 5.
- Exception response when a pick is short, including reallocation under deadlines. Needs 3, 7 and 8.
