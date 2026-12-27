# Orders picked and never packed

Status 2026-12-27. Code: `src/core/session/orderOutcome.js` (every order packed or named), the `stockRule` checks in
`src/core/sim/InformationLayer.js`, `subsystems/picking.js` and `subsystems/scanning.js`; tests: O1/O2 in
`scripts/test_unit_conservation.js`, the sample test in `lab/test/test_lab.js`, the why cases (`lab/test/why_cases.js`).

## The cause, followed on one order

`single_lines.csv`, 5 pickers, stock `enough`, seed 1, order S8 (one line), traced by wrapping the WMS, picking and
packing methods (the event bus keeps only the last 350 events):

| Time | Code | What it believed |
|---|---|---|
| 104.00 s | `picking.js` `unrecordedPick` (draw `pick.unrecordedMove` < `unrecordedMoveProb`) | P1 takes the pair from E-14-13 without an RF scan: a physical move the WMS does not see |
| same tick | `InformationLayer.cmdReportShort`, `qtyFound 0` | the WMS closes the task as SHORT so the batch can finish (Sentry: no PENDING task left); `so.pickedQty` stays 0, the order stays OPEN, resolved |
| same tick | `picking.js` | the pair goes into P1's tote all the same |
| 489.00 s | `packing.js` `pullNextPackingJob` | the pair arrives at packing; the order is OPEN, resolved, 0 picked, nothing aboard: `exceptionHold`, "pack queue: no recorded pick" |
| end | — | nothing releases a pack-queue hold: the order is never packed |

An order whose lines are all unscanned is the only kind affected: one recorded line makes it PICKED, and it is packed
short. So files of one-line orders show it most.

**Phantom stock is not the cause.** Same run (5 pickers, seed 1), one draw switched off at a time:

| Setting | Unrecorded moves | Orders held |
|---|---|---|
| as configured | 3 | 3 |
| `unrecordedMoveProb` 0 | 0 | 0 |
| `phantomInitialRate` 0 | 3 | 3 |

## It is in the original rules too, and is kept there

The record against the shelf is what the simulator was built for (`docs/architecture.md`, two layers of truth): an
unscanned pick is a real error, and a real WMS shows the order as short. What is not real is that the pair, physically
at the bench, is held for ever. A fix in the original path changes the golden runs, so it is **not** made there. Size
on the dataset, original rules, 8 h, 6 pickers, CLASS-BASED, forklifts 2:

| Seed | Orders released | Packed | Held for ever | Every line short | Still open at the end | Unrecorded moves |
|---|---|---|---|---|---|---|
| 1 | 410 | 357 | 3 | 28 | 22 | 19 |
| 2 | 358 | 301 | 5 | 30 | 22 | 26 |
| 3 | 403 | 356 | 3 | 31 | 13 | 19 |

About 1 % of the released orders (3 to 5 a shift). "Every line short" are true stockouts and products without a pick
shelf; "still open" are orders the shift did not finish. Both are honest and are now named, not hidden.

## What "enough" means for somebody who gives only orders

Somebody who gives only an order file has told us nothing about their stock and nothing about their record keeping.
The answer must not depend on errors in a record they did not give. So with `stockRule: "enough"`:

- every ordered pair is on its pick shelf from the start; nothing is refilled or received; no reach truck (as before);
- **the record is the shelf**: no pick goes unrecorded (`unrecordedMoveProb`, and under `scanRule: physical` the
  unscanned box), and no phantom units at the start (`phantomInitialRate`). The draws are still taken (the
  unrecorded draw) or keyed by cell (phantom), so no other random stream moves;
- what costs **time** stays: wrong scans and retries, delayed batch confirmations, the paper fallback, mispick rework.

Since then every order of the four sample files is packed on every try (before: 3 or 4 of 400 in `single_lines` held,
1 in `morning_peak` on seed 1).

## The day is done when every order is packed

`orderOutcomes(sim)` names each order of the run that is not packed, read-only:

| Reason | Meaning |
|---|---|
| held | some of its pairs are in the exception hold (detail: the hold's reason); covers a refused carton and pairs that arrive after the order was packed; nothing releases such a hold |
| nothing | every line resolved without a recorded pick and no pair at packing; detail "no shelf" (no product of it has a pick shelf in the layout: dataset SKUs that are not slotted) or "short" |
| packing | picked, not packed when the run ended |
| picking | released, lines still to pick when the run ended (for example waiting for a later wave with its other pair) |
| not-released | its wave was never released in the run |

`packedShort` counts orders packed without every pair (a line short; the record's backorder waits). An SO is never
`CANCELLED` in the engine: a cancelled batch is re-queued, its order stays.

The lab record carries it as `orderOutcome` (50 orders listed). The engine's `finished()` still means "nothing more can
happen": a held order never moves again, so waiting for it would only run the clock to the end. The answers say how
many orders were not packed instead:

- **why**: "Every order of the file is packed on each of the 3 tries." or "Not every order of the file is packed: …
  held as an exception at packing; … with every line short; … still open when the run ended."
- **people** (`crew.js`, `crewWords.js`, the people answer's own files): not in this branch. A patch is the one commit of
  branch `YUjinEDU/product-model-check-people-patch`: an order held or still open makes a try unfinished and the
  problem line says how many and why; an order whose every line is short counts as done (as short picks already do)
  and is said in the assumptions; with every order packed the assumptions say that.

## How far the answers were wrong before

The people and why tools on the four samples, 4 packers, seeds 1 to 3, before (2acac5b) and after this change; every
run exit 0. **people**: the same answers, except `single_lines` (2 h 04 min becomes 2 h 05 min: the orders once held are
now packed last). The error was silent: the old records said "finished" while orders were never packed:

| File | Crew | Orders never packed on a try said finished, before | After |
|---|---|---|---|
| single_lines | 5 (the answer) | 3, 3, 4 | 0 |
| single_lines | 3 to 8 (the crews tried) | 2 to 5 | 0 |
| morning_peak | 4 (the answer) | 0, 1, 0 | 0 |
| webshop (busiest day) | 1 (the answer) | 0 or 1 | 0 |

**why**: the sentence "Some orders are never packed … held as an exception" is gone on single_lines (5 pickers,
deadline 120 min), morning_peak (4) and webshop (1), and every answer now ends "Every order of the file is packed on
each of the 3 tries." The cause found is the same on all four. Numbers move a little where the held orders had been
left out: single_lines "25 of 45 late orders" becomes "22 of 47"; webshop loses "3 others late instead". With
`scanRule: physical` too, single_lines held 3, 3 and 4 orders before and none after.

## Checks

- Ledger test, every run's end: **O1** every order of the run packed or named, the `held` orders exactly those in
  `exceptionHold`; with `--stock=enough` also **O2**: none held, none short whose products have a shelf.
- `lab/test/test_lab.js` "every order of each sample file is packed or named": the four samples, stock enough, row = visit.
- The why cases: each try's `orderOutcome` accounts for every order of the file, and the answer counts them all packed.

## Weak points

- The original path keeps the fault (goldens unchanged). A fix there would release the hold when the pair is at the
  bench (an adjust-and-pack step, as a real supervisor does) and needs a re-record that is not mine to decide.
- `finished()` stops a run with held orders as done; an answer that ignores `orderOutcome` still says "finished".
