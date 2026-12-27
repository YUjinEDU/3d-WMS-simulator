# Layout study: what stands between this engine and "any rectangular warehouse"

Read-only study, 2026-12-27, for the Layout stream of [`../product.md`](../product.md) (version 1, point 3). Nothing
under `src/`, `lab/` or `scripts/` was changed. Every experiment ran from a scratch folder outside the repository; the
scripts are in appendix B so they can be repeated.

**Measured** means a simulator run whose command is given. **Read** means read in the code at HEAD `a4d324e` with file
and line. **Inferred** means a conclusion from reading that no run has checked.

## 1. Every built-in assumption

### First, the vocabulary: what the engine calls what

The CAD plan is two rack blocks side by side. The picking aisles run **east–west (along x)**, and the three
"corridors" LC, CC and RC run **north–south (along z)** at the west end, the middle and the east end of the aisles. In
the words of the user form, **the corridors are cross aisles**. The west block has 17 aisle rows between LC and CC.
The east block, between CC and RC, has only the 10 rows north of the I/O row (RC points exist for rows 08–17 only).
I/O is the support point `CC-08`, in the middle of the centre cross aisle, and packing lies south-east of it, where the
east block has no racks. Measured on the CAD layout: lcX −23.40, ccX 1.86, rcX 23.08, I/O (1.86, 2.97), benches at
z = 5.97 and 8.97.

"Aisle length" in the form is therefore the number of bays between two corridors: one bay is 147.6 in = 3.75 m. "Number
of aisles" is the number of rows. The aisle width comes from the row pitch, 118 in = 3.0 m, minus a 60 in rack, which
gives 1.47 m clear.

### How routes and traffic are built (read)

- **There is no route graph.** `footwear/routing.js:32` `corridorCoords` takes the x of the *first* LC, CC and RC point.
  `planWaveRoute` (`routing.js:232`) splits the stops into two sides by `s.loc.sx < ccX` (`:241`, `:333`). For each side
  `solveSide` (`:51`) runs a two-state dynamic programme: after each aisle the picker stands either on CC or on the
  outer corridor, and each aisle is crossed or done as a U-turn. A change of corridor is costed and walked along the
  I/O row (`routing.js:92`, "LC-08 or RC-08 always exists at ioZ"). The candidates are the 2 sides × 2 sweep
  directions × 2 side orders.
- **Place is decided by x.** `TrafficGrid.classify` (`TrafficGrid.js:232`) gives "corridor" for any |x − lcX|, |x −
  ccX| or |x − rcX| ≤ 1.15 m, with no z limit. Otherwise `aisleCode` (`:254`) gives an aisle "L:i" or "R:i"
  (`:287`). Here i is an index into the **west** row list `aisleZs`; the east block is cut off only by
  `rightMaxZ` (`:112`).
- **Corridors are not locked.** Pickers there keep right and overtake. An aisle has one direction lock (`mayJoin`,
  `:475`), a FIFO entry queue, and 1.5 m cell reservations. `front()` (`:196`) is a special one-sided aisle in front of
  the benches, the east row at I/O.
- **Rack geometry for movement is not read from the locations.** `movement/rackClearance.js:63` `racksForGrid`
  rebuilds it from the corridor x values and row gaps. It uses CAD offsets (`lcX + 0.888`, `ccX − 2.012`, `ccX +
  1.712`, `rcX − 0.888`, `:83`). It only accepts row gaps of 2.5–3.35 m (`:96`), or 3.35–4.5 m for the I/O gap. If
  either block is under 5 m wide, every rack vanishes (`:77`).

### The inventory

C = **constant**: pass it in. R = **rule**: the logic must be generalised. D = **design decision**: it must be
replaced. All lines are at HEAD and were checked by grep. "Breaks if" was inferred by reading unless the text says
measured.

**A. Exactly three corridors, two blocks**

| Where | Used for | Breaks if the layout differs | Class |
|---|---|---|---|
| `footwear/TrafficGrid.js:89-112` | lcX, ccX, rcX from the first LC-/CC-/RC- point; `aisleZs` from the LC points; `rightAisleZs` from RC, falling back to all rows | A 4th corridor is ignored. With no RC points the east block silently gets every west row | R |
| `TrafficGrid.js:232-243`, `:254-262` | classify / aisleCode: corridor strips, two blocks, `rightMaxZ` | Anything placed near a corridor's x counts as corridor at every z; this was the cause of the known fault, see 2. A third block is "open" floor | R |
| `TrafficGrid.js:287` | aisle id `L:i` / `R:i`, with i indexing the west rows | An east row not aligned with a west row cannot be addressed | R |
| `footwear/routing.js:32, 51, 92, 184, 232, 241, 333` | route planner (above), `rerouteVisits` | No cross aisle other than the I/O row; no third block; I/O must lie on CC | R |
| `footwear/CongestionMap.js:26`, `session/floorPlan.js:39` | zone names LC/CC/RC, "west/centre/east corridor" | Display only | R |
| `movement/rackClearance.js:63-108` | solid racks rebuilt from corridor offsets and row gaps | Other rack depth, aisle pitch or corridor clearance. A 3 m aisle (pitch ≈ 4.5 m) is taken for the I/O gap or dropped. A block < 5 m drops *all* racks | R (must read the racks from the layout) |
| `movement/routeStep.js:9` `nearestCorridorX`, `:159` `atFront`, `:1109` `narrow` | which corridor to turn into; the front row; when to follow single file | Three corridors, front row east of CC | R |
| `movement/aside.js:102` | a truck counts as "in its aisle" if it is > 3.5 m from every corridor | A short aisle is never "its aisle" (inferred) | R |
| `movement/forkliftTraffic.js:115, 177` | a truck in a corridor shuts both aisle mouths at ±1.8 m; corridor band 1.75 m | Aisles not aligned on both sides of a corridor | R |
| `movement/space.js:28` | measuring aisles for `moveRule: autonomous`, sides L and R only | Other blocks | R |
| `subsystems/dispatch.js:125`, `planning/workRules.js:28` | batching "near aisles" by side `sx < ccX` | More than two blocks | R |
| `subsystems/picking.js:479` | unload leg via a corner on CC | Packing not reached from CC | D |
| `subsystems/disruptions.js:213` | re-routing around a closed aisle returns to CC | — | R |
| `subsystems/forklifts.js:56` | the truck's trunk is CC (`io.x + 8`, `+ 12`) or the east highway | Other places of I/O or docks | D |
| `planning/propagate.js:9-10`, `predictors.js:45` | study 1: io z is the last east row; one-way aisle rule | Study code; it can stay as it is for the original layout | — |

**B. I/O and packing on the centre corridor at row 8**

| Where | Used for | Breaks if | Class |
|---|---|---|---|
| `sim/layoutData.js:90` | io = support point `CC-08`, falling back to (0, 0) | Any other plan: I/O silently goes to the origin | C |
| `sim/layoutData.js:102-108` | packing zone at `io.x + 1.8 … + 10.5`, south of the east block (`rightSouth`) | Packing at the front edge, on the west side, or where racks stand | D |
| `sim/WarehouseSim.js:181-192` (`computeAnchors`) | 8 benches at `zone.x0 + {2.4, 7.2, 12.6, 17.8}`, 2 rows | They do not follow the racks. **Measured:** with 3–4 east bays a bench falls in the RC strip (section 2) | R |
| `TrafficGrid.js:196` `front()`, `:25` `PLACE_END 5.2` | the one-sided aisle in front of the benches, and the place queue there | Packing not south of the east block | D |
| `movement/routeStep.js:780-912` | ways round the benches: east of CC, south of io.z | Same | D |
| `sim/lineLayout.js:6, 12, 16`; `subsystems/dockWork.js:22, 186` | belt, build area, trunk and jack at **absolute** x (5.65–34.8); `w.z > 0` taken as "south of the doors" | Any other plan, or a hall of another size. These are fitted to this CAD | D |
| `subsystems/packers.js:28, 264` | lanes from the east wall; `packTables[3].x + 4.5` | Fewer than 4 benches west of the bays | R |
| `FootwearSimulator.js:87`, `footwear/building.js:130`, `Replay.js:78` | the browser computes io, zone, doors and bounds **itself** and passes them into the sim | A second copy of `layoutData.js`, kept in step by hand. Not checked whether they agree today | D |
| `lab/lib/layout.js:17, 156-163` | `IO_ROW = 8`; checks for a west and an east row at I/O | — | C |

**C. Aisle width 1.47 m, two trolleys cannot pass**

| Where | Used for | Breaks if | Class |
|---|---|---|---|
| `sim/layoutData.js:6, 10` | bay pitch 147.6 in, level bases `[9, 54, 99, 174, 240]` in (4 levels) | Other rack sizes. The CAD file has its own values, which are not read | C |
| `TrafficGrid.js:26-29` | `CELL_SIZE 1.5`, `CORRIDOR_HALF_W 1.15`, `AISLE_Z_TOL 0.78` | Wider aisles: their edges count as open floor. Other corridor widths | C |
| `TrafficGrid.js:475`, `movement/following.js:41`, `routeStep.js:1109` | one direction per aisle, single-file convoy in every aisle | A 3 m aisle still runs single file. Needs a passing rule, see 4 | D |
| `footwear/layout.js:18` `AISLE_CLEAR` | rendering only; the sim takes the width from the pitch | — | C |

**D. Names and numbers of aisles, bays and levels**

| Where | Used for | Breaks if | Class |
|---|---|---|---|
| support point labels `LC-nn`, `CC-nn`, `RC-nn`, location ids from the CAD | everything above | The user's own naming: the form must *generate* points and ids | C |
| `subsystems/forklifts.js:851`, `InformationLayer.js`, `rackLift.js:26` | level ≤ 2 is pick face, ≥ 3 reserve; lift time scaled to 4.2 m | Other numbers of pick and reserve levels | R |

**E. At most 8 pickers, 2 forklifts**

| Where | Used for | Breaks if | Class |
|---|---|---|---|
| `sim/WarehouseSim.js:117, 277` `Math.min(8, …)`, `:344` 8 picker objects, `:345` trainees at i = 3 and 7, `:313` autonomy ids | the cap | More pickers are cut to 8 *silently* | C |
| `session/scenario.js:80-82`, `lab/lib/spec.js:38`, `session/findings.js:196` | 1–8 pickers, 1–8 packers, 1–2 trucks | — | C |
| `subsystems/dispatch.js:193`, `parameters.js:459-466` | trolley pool 8, range 4–12 | It caps concurrent pickers at 8 even if the cap is lifted | C |
| `TrafficGrid.js:908-927` `stagingSpot` | 4 pickers per column, 5.2 m apart, running east without limit | Above 8, columns run into the packing area (inferred; see 3) | R |
| `TrafficGrid.js:53` `LANE_BIASES` (8, cycled) | lane offsets in corridors | Pickers 9+ share offsets with 1+ | C |
| `TrafficGrid.js:1020-1025` `waitSpot` | places to wait for a bench: lists of 4 or 7 places on CC, by bench rows | More waiters than places all stand on the last one (read) | R |
| `sim/WarehouseSim.js:538` | 8 pack-station objects; `setPackStationCount` clamps to 8 (`:292`) | More than 8 packers | C |
| `sim/WarehouseSim.js:120` `Math.min(2, …)`, `:195` 2 charger slots, `subsystems/forklifts.js:719` (`fl.index === 1` does the put-away), `scripts/lib/movementWatch.js:405` (checks only trucks 0 and 1 for overlap) | two trucks | With 1 truck, put-away waits under urgent replenishment. With 3 trucks, two share a charger and the watch misses overlaps | R |

**F. Three dock doors, fixed coordinates of bays, staging and yard**

| Where | Used for | Breaks if | Class |
|---|---|---|---|
| `sim/WarehouseSim.js:112` | fewer than 3 doors are *replaced* by 3 invented ones | 1 or 2 doors | D |
| `sim/WarehouseSim.js:158, 198-200` | dock A/B/C at `B.east − 1.5`, at the door z values | Docks on another wall | D |
| `subsystems/outbound.js:18`, `InformationLayer.js:146`, `subsystems/yardTrucks.js` | A = parcel/inbound, B = stores, C = overflow, with truck types per door | Another door model | D |
| `subsystems/inbound.js:105` | inbound always at dock A | — | D |
| `footwear/layout.js:168-176` | forklift highway at `B.east − 11.2`, 2 charger slots | — | R/C |
| `sim/yard/site.js:27-28` | the yard always east of the hall, 36 m deep | — | R |
| `footwear/building.js:130`, `FootwearSimulator.js:95, 184, 197` | 3 indoor doors named A–C in the scene; camera presets at `doorZs[1]` and `doorZs[2]` | 1 door gives NaN cameras (inferred) | R |
| `footwear/zones.js:16, 135, 187` | floor markings: `LINE_CLEAR_Z = 11.5` (absolute), receiving area from `doorZs[0]`, overflow from `doorZs[2]` | Any other plan; fewer than 3 doors (render only) | R |

**What follows from the table.** Group A is the core of the work: one rule (three x values) is used in about 15 files.
Groups B and F hang off it: packing, docks and yard sit where they are because the east block is short. Group C is a
modelling decision. Group E is cheap to lift, but see section 3: lifting it is not enough.

## 2. The known fault: 2 to 4 east bays

### What was claimed

`lab/lib/layout.js:8` (commit `8e50a2a`, 2026-12-25): "2, 3 and 4 east bays were tried with 6 pickers: they got stuck on
both seeds. Why was not investigated." The lab's `layout` tool tests a layout with 1 simulated hour, 6 pickers, seeds 1
and 2 (`lab/tools/floor.js:21`), judged by `movementWatch` with `gridlockSec: 600`.

### Measured: the fault is real at `8e50a2a` and gone since `a93fba0`

The range check was bypassed in memory (appendix B, `patch.js`). The same test (1 h, 6 pickers, seeds 1 and 2), lab
`World` + `runJob`:

| Code | east bays | seed 1 | seed 2 |
|---|---|---|---|
| `8e50a2a` (lab added) | 3 | gridlock, all 6 stuck, 155 lines | gridlock, all 6 stuck, 84 lines |
| `c472738` (last commit before the movement rebuild) | 2 | 2 pickers stalled at the end, 217 lines | 4 stalled, 201 lines |
| `c472738` | 3 | gridlock, 155 lines | gridlock, 84 lines |
| `c472738` | 4 | gridlock, 66 lines | gridlock, 65 lines |
| `c472738` | 5 | ok, 367 lines | ok, 311 lines |
| `a93fba0` (movement rebuilt) | 3 | ok, 412 lines | ok, 334 lines |
| HEAD `a4d324e` | 2, 3, 4 | ok | ok |

HEAD was then pushed further, with 1 h per run:

- **Lab watch.** East bays 2, 3 and 4 × seeds 1–6 × 6 pickers, and seeds 1–3 × 8 pickers. **27 of 27 distinct runs
  ok** under the lab's watch (no gridlock, nobody stalled at the end).
- **Strict watch.** East bays 2, 3 and 4 × seeds 1–4 × 6 pickers with the watch of `scripts/test_liveness.js`
  (`silentSec 3`, locks, forklift gap, places; appendix B, `strict.js`): **12 of 12 clean**. The CAD layout, as a
  control, is also 4 of 4 clean.

The 4.5–7 s CPU per run is about the same as for the original layout.

### Root cause (old code), with evidence

**Who waits for whom (east bays 3, seed 1, `c472738`).** P2 stops making route progress at t = 342 s, phase `travel`,
**with an empty wait reason** for the rest of the hour. It stands at (2.73, 2.9) on the centre corridor, headed for
(10.86, 2.97), which is the approach point of bench 2 on the I/O row. P4 stops at t = 699 s in `queue_unload` at
(11.33, 4.22), heading for bench 2's drop point (10.86, 4.22). Every other picker then queues behind them: P5 "yield to
P2", P1 "queued behind P5", P3 "yield to P2". With nobody moving for 600 s, the watch declares G1 at 2679 s. Seed 2
shows the same picture: P2 first, then P5 "yield to P2".

**The motion step refuses silently.** `routeStep` returns `travel > 0` but `nx === x`, with no `limiter` and no
`stoppedBehind`, tick after tick (appendix B, `probe2.js`).

**From which rule.** This is the tail of old `src/core/sim/movement/routeStep.js` (at `c472738`, lines 616–660):

```js
} else if (!queue && cur.kind === "corridor" && dest.kind === "corridor") { ... }
...
if (cur.kind === "corridor" && dest.kind === "corridor") {
  const cx = nearestCorridorX(grid, x);
  const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
  result.nx = Math.max(minX, Math.min(maxX, result.nx));
}
```

The rule assumes that a leg from a corridor point to a corridor point runs *along* one corridor, so it keeps x inside
the current corridor's band. Two other facts make that assumption false here.

1. **A corridor is an endless strip in x.** `TrafficGrid.classify` (HEAD `src/core/footwear/TrafficGrid.js:232-243`,
   unchanged since) calls any point with |x − rcX| ≤ 1.15 m "corridor". It has no z limit, although the east corridor
   only exists north of the I/O row.
2. **Benches and staging do not move with the racks.** `lab/lib/layout.js` moves the east corridor 3.75 m west for each
   east bay removed (rcX 23.08 → 19.34, 15.59, 11.84, 8.09 for 5, 4, 3, 2 bays). The pack tables stay at
   `zone.x0 + {2.4, 7.2, 12.6, 17.8}` (x = 6.06, 10.86, 16.26, 21.46; `WarehouseSim.computeAnchors`), and so do the
   staging spots.

So with 3 bays bench 2 (x = 10.86) lies 0.97 m from rcX = 11.84, inside the strip. With 4 bays bench 3 (x = 16.26) lies
0.68 m from rcX = 15.59. With 5 bays no bench does. A picker on the centre corridor walking to that bench is then on a
"corridor → corridor" leg. Its x is clamped to the centre band, `maxX = ccX + 0.87 = 2.73`, which is exactly where P2
froze. A picker coming back west along the bench line is clamped to the east band: `minX` = east rack end + 0.38 =
**11.33**, which is exactly where P4 froze. `corridorSafeXBounds` (old `rackClearance.js:145-161`) also takes the rack
ends without looking at z, although at z = 4.22 there is no rack.

Point classification with `TrafficGrid.classify(benchX, io.z)` at `c472738`:

| east bays | rcX | bench x in a corridor strip | 1 h × 2 seeds |
|---|---|---|---|
| 2 | 8.09 | none | no gridlock; pickers stalled (see below) |
| 3 | 11.84 | 10.86 | gridlock both |
| 4 | 15.59 | 16.26 | gridlock both |
| 5 | 19.34 | none | ok both |

**Counterfactual (measured).** Same code, 3 and 4 bays, with only the bench inside the strip moved 2 m west (to 8.86 and
14.26): **no gridlock and nobody stalled in all 4 runs** (407/335 and 380/346 lines, as many as 5 bays).

**2 bays: staging floor in the strip.** At 2 bays rcX = 8.09. No bench lies in its strip, but a staging return
waypoint does: (8.66, 12.37) classifies as corridor. At t = 3590 (seed 1),
P5 stands at (7.58, 11.43), phase `travel`, on its way west to the centre corridor at (1.86, 11.47). P2 and P6 are
`to_staging` at x = 7.58 and 8.36.

**The rule, isolated by three more counterfactuals (measured, `c472738` copies, 2 and 3 bays × seeds 1 and 2):**

| Copy | Change | Result |
|---|---|---|
| A | final clamp (old `routeStep.js:658`) deleted | no gridlock; still 2 stalled at the end in every run (P5 and P6 at 2 bays, P2 and P6 at 3 bays) |
| B | `corridorSafeXBounds` returns unbounded (every clamp in old `routeStep.js` off) | the same: no gridlock, 2–5 stalled |
| C | B, plus the corridor→corridor goal rewrite (old `routeStep.js:628`) off | **all 4 runs clean**, 321–404 lines |

The rewrite in C replaces a corridor→corridor goal's x with the line of the corridor *nearest the goal*, ± a lane
offset (`rawX = cx + …`). In B, P2 and P6 aim at bench 2 (10.86, 4.22). The rewrite aims them at RC's line instead, they
stop at x ≈ 12.1 and they never arrive. In the 2-bay runs, P5 and P6 do the same with the staging approach at x = 8.66.

So the rule is one assumption in two forms: **"a leg between two corridor points runs along a corridor"**. The clamp
keeps x inside the current strip; the goal rewrite moves the goal onto a corridor line. The strip classification
feeds it points that are not on any corridor.

### Why HEAD no longer sticks, and what remains

The movement rebuild `a93fba0` rewrote `routeStep.js`. `corridorSafeXBounds` exists neither at `a93fba0` nor at HEAD
(grep of `src/`). Bisect: `c472738` gridlocks and `a93fba0` does not, with the same seeds; `a93fba0` picks the same
lines as HEAD (412 and 334).

**What remains (read, HEAD):** the strip classification (`TrafficGrid.js:236-240`) and the benches fixed to the zone
are both unchanged. At 3 or 4 east bays a bench approach point is still a "corridor" cell to every rule that asks
`classify(...).kind`. That covers cell locks, the aisle lock, give-way waiting places, overtaking, and the forklift
mouth rules. The fault no longer *reproduces*, under the strict watch either (above). The mismatch that caused it is
still there and has done no measurable harm in those runs.

### Special case or general weakness?

**General.** The old fault is one instance of a pattern that other layouts will hit:

- **Place is decided by x alone.** Corridors, the two blocks and the aisle rows are bands of x (and one `rightMaxZ`).
  They are not regions on a floor plan.
- **Anchors are fixed offsets from I/O and the hall.** Benches, staging, the belt, the dock lanes and the yard are
  placed this way, not from the racks they must keep clear of.

Any user layout in which an anchor lands in a band that belongs to something else will mis-classify. Examples: a short
east block, packing beside a corridor, or a corridor near the hall wall. The silent clamp turned that into a hard stop;
at HEAD it shows up as wrong rule choices instead, which a 1 h × 2 seed test is less likely to catch. The lab range
(`eastBays` from 5) could be lowered to 2 on the evidence of the 39 runs (27 lab watch, 12 strict). That is still
1-hour runs at 6 and 8 pickers. I would lower it now with the 1-bay refusal kept (section 5, step 1 closes that one),
and do the classification fix in step 1.

**Stale text (follow-ups, not edited here):** `docs/product.md` ("Known fault to explain first") and `lab/README.md`
(Layout paragraph) still call the fault open. So do the comment at `lab/lib/layout.js:8` and the refusal test
`lab/test/test_lab.js:144`, which uses `eastBays: 2` as its example of a refused value.

## 3. Limits in practice: 9 to 20 pickers on the original layout

### Method (measured)

- **Patched copy.** A scratch copy of HEAD, with four lines changed:
  - `WarehouseSim.js:117` and `:277`: `Math.min(8, …)` becomes `Math.min(20, …)`.
  - `:344`: the picker pool becomes `Math.max(8, pickerCount)` objects.
  - `dispatch.js:193`: the trolley pool becomes `Math.max(trolleyPoolSize, pickerCount)`.
- **The patch is inert at 8 pickers and below.** At 8 pickers the patched copy gives a byte-identical `stateDigest` to
  HEAD (seed 1, 1 h).
- **Runs.** Each run is built as `scripts/test_liveness.js` `runOne` builds its non-study runs: RANDOM, realism on, 4
  pack stations, 2 trucks. It uses the **full** watch, `gridlockSec 600, silentSec 3, checkLocks, checkForkliftGap,
  checkPlaces` (G1, G1b, G1f, W, L, P, V, C, K, J, X, D, S, O). There are 3 seeds × 2 simulated hours per picker
  count.
- **Timing.** CPU time covers the stepping loop only, from `process.cpuUsage` around `step` + `watch.tick`, without
  building the sim. The machine was shared with three other workers, so treat the times as ±15 %.

### Results

| Pickers | Lines picked in 2 h (3 seeds) | Wait share of active time | CPU s per simulated hour | Watch findings (runs with any / 3) |
|---|---|---|---|---|
| 6 | 740, 662, 736 | 5–9 % | 3.4 | 0 |
| 8 | 892, 814, 939 | 8–12 % | 4.4–4.8 | 0 |
| 10 | 1109, 1046, 1085 | 13–14 % | 5.6–6.6 | 2: G1b on P9, P10 |
| 12 | 1227, 1104, 1317 | 16–22 % | 8.2 | 3: G1b on P10, P11, P12 |
| 14 | 1382, 1301, 1400 | 21–23 % | 8.7–9.5 | 3: G1b on P10–P13 |
| 16 | 1304, 1416, 1490 | 23–33 % | 10.9–11.8 | 3: G1b on P9, P11, P13–P16; two never recover |
| 20 | 1756, 1637, 1547 | 32–38 % | 11.8–15.2 | 3: G1b on P9, P13, P14, P17, P19, P20; three never recover |

Nothing else fired: no collisions, no picker in a rack, no silent stops, no lock or fairness faults. The watch's
"long occupancy" waits (not failures) are 0 up to 10 pickers, 0–3 at 12–14 and 0–21 per run at 16–20.

### What it shows

- **Every movement fault is on picker 9 or higher.** P1–P8 never stall, at any crew size. This is the staging floor,
  which holds two columns of four: `TrafficGrid.stagingSpot` (`:918`) puts spots in columns 5.2 m apart at x = 5.7,
  10.9 and 16.1. P9–P12 park in the third column, which is reached only *through* the second.
  - 10 pickers, seed 3: P10 is on its way back to its spot (16.1, 13.9) and waits "yield to P6" for 848 s. P6 is the
    idle picker parked at (10.9, 13.9), straight in its way.
  - 12 pickers, seed 3: P12 leaving waits "yield to P8" for 994 s.

  The same holds for every episode inspected: 10 episodes in 4 runs (10/3, 12/3, 16/2, 20/2), including all 5 that
  never recover. Each is a picker at or leaving staging, waiting for an idle picker parked nearer the west in the same
  row ("yield to P6", "yield to P10", "making room for P17"). At 20 pickers the fifth column stands at x = 26.5.
  This was read from the wait reasons and spot coordinates; there was no counterfactual run. The cap of 8 is real, but
  it is a layout cap (staging, and the trolley pool), not a congestion cap.
- **Throughput flattens.** Lines per picker-hour fall from about 59 (6 pickers) to 55 (8), 54 (10), 51 (12), 49 (14),
  44 (16) and 41 (20). The wait share is three to four times higher at 20 pickers than at 8. Part of this is congestion in 1.47 m aisles,
  which is what the engine is for. Part may be the 4 pack stations, which were held fixed. Not separated.
- **Cost grows a little faster than linear in pickers.** CPU per simulated hour is 0.55–0.6 s per picker up to 8, and
  0.6–0.75 s per picker at 16–20.
  - An 8-hour day at 20 pickers costs about 100–120 s CPU per seed in Node.
  - The People answer needs several crew sizes × seeds. For example 5 × 5 runs is about 25–50 CPU-minutes for a large
    crew.
  - That does not fit "about a minute in the browser" (`product.md`, version 1, point 2) without parallel workers,
    fewer seeds, or a stop as soon as the deadline is decided (inferred; browser speed was not measured).

## 4. Aisles wide enough for two trolleys, and aisles too narrow for a reach truck

### What the engine does today (read)

- **Default rule (`moveRule: original`).** Every aisle is one lane, whatever its width (`following.js:41`,
  `routeStep.js:1109`). Each aisle has one direction lock (`TrafficGrid.mayJoin:475`, joining only the same way in
  traverse mode), a FIFO entry queue shared by both ends, and a 1.5 m cell reservation per picker and trolley.
- **Width is not an input.** It is implied by the row pitch, and `racksForGrid` recognises only the CAD pitches
  (`rackClearance.js:96`). A layout with 3 m clear aisles has a pitch of about 4.5 m. That falls in the band reserved
  for the I/O gap, or out of both bands, and then those racks *are not solid* for movement (inferred). This is the same
  kind of false pass as the 1-bay case measured above (section 2: zero racks, "ok").
- **Opt-in `moveRule: autonomous`** (`movement/space.js`, `autonomy.js`, [`../sim/autonomous-movement-ko.md`](../sim/autonomous-movement-ko.md)).
  It measures each aisle segment by segment between rack faces. An aisle at least `TWO_LANES` = 4 × trolley half-width
  + 0.88 m (2.2 m, `space.js:10`) wide gets two lanes; on the CAD plan that is only `L:9`, the I/O row.
  - Entry: one picker at a time, at most `CREW` = 3 inside (`autonomy.js:22`), out before in.
  - Claims: a picker claims lane intervals along x for its body and trolley, its stopping distance and the whole
    lane-change path, so a pass starts only if it can finish. It picks from the lane next to the rack, or after 8 s
    from the other lane.
  - Trucks still lock the whole aisle.

### What wide aisles need

1. **Width from the floor plan, per aisle.** The solid racks must come from the locations, not from corridor offsets.
   This is the same change step 1 of the plan needs anyway.
2. **The lane rule chosen by width, independently of `moveRule`.** Under 2.2 m: today's single file with a direction
   lock. At 2.2 m and above: the autonomy lanes. Those need three generalisations:
   - aisle ids not tied to `L`/`R` (`autonomy.js:55`, `space.js:28`);
   - a crew limit that scales with length instead of the fixed 3;
   - the parked-trolley case: a trolley left on one lane while the picker reaches the far face blocks that lane. Today
     this is covered by the "pick from the other lane after 8 s" rule only.
3. **Corridors already allow passing.** Nothing changes there.
4. **Golden runs.** The CAD's `L:9` is 2.94 m wide. Under `original` it must stay single file, or the goldens move. The
   CAD floor plan therefore has to declare "single file" for its aisles explicitly, and only a user form can say "wide".
   This needs no new rule, just data.
5. **The predictors of study 1** (`predictors.js:45`) model one-way aisles. They are not needed by the product and can
   stay as they are.

### What narrow aisles need (a reach truck cannot enter)

Today trucks enter every aisle, 1.47 m ones included. The truck's size is kept twice, in `aside.js` and
`forkliftTraffic.js`; nothing compares it with an aisle's width.

- **Traffic side.** A static "no trucks" set beside `closed`, checked where a truck asks for an aisle
  (`TrafficGrid.truckFor` and `requestForkliftAisle`, the reservations in `forkliftTraffic.js`). This is small (read).
- **Work side.** Reserve levels (3 and up) in such aisles cannot be replenished. The honest choices:
  - **(i)** refuse reserve levels in truck-free aisles: the form then has pick levels only, with stock enough for the
    day;
  - **(ii)** model replenishment from the aisle end or by hand;
  - **(iii)** state "trucks fit" as an assumption.

  I would choose (i) for version 1. It is a refusal, not an approximation, and it needs no new behaviour. It does need
  the engine to run without replenishment trips. Not verified: whether short stock then shows up as "short" lines,
  which would be correct, or as a fault.
- **Width thresholds.** The width at which a reach truck fits is a value the owner should set from manufacturer data
  (typically quoted around 2.5–3 m working aisle; not checked here). The engine's present 1.47 m truck aisles are
  themselves below that, a known simplification of the CAD.

**Decision for the owner:** are wide aisles in version 1? I would put them second after the single-block step (plan,
step 4), because the form needs a width field from the start. Until then the form must refuse any width other than the
narrow class.

## 5. Options and a recommendation

### (a) Keep the three-corridor engine, only widen parameters

- **Users could describe** the CAD's topology at other sizes: rows north and south of I/O, bays per block, levels, and
  picker counts once staging is laid out for N.
- **They could not describe** one block only (the commonest small warehouse), packing at an end or the front of a
  cross aisle, a third block, other widths, or other doors.
- **Rewrite.** Almost nothing: generated staging, trolley pool, caps, and the ranges in `lab/lib/layout.js`.
- **Golden runs.** Untouched, since defaults stay.
- **Risk: high for what it buys.** The strip classification and the offset-built racks stay. They make silent false
  passes: 1 east bay gives zero solid racks and "ok", measured. Every extra range point needs its own gate runs, and
  "every layout the form allows passes the movement gates" cannot be argued from the code, only sampled.
- **Steps and exits:**
  1. Generated staging and the picker caps. Exit: goldens identical, 9–20 pickers liveness clean.
  2. Lab ranges widened to east bays 2–10, with a guard against blocks under 5 m. Exit: a layout sweep over the
     ranges.
  3. I/O row as a parameter. Exit: the same sweep with 3 I/O rows.

  Each step is sampled, not argued.

### (b) Generalise the floor model, routes and traffic control to N cross aisles and packing on the edge

- **Users could describe** one or more blocks between 2 or more cross aisles, rows per block, aisle length, levels,
  packing beside any cross aisle at its end or middle, width class, and pickers to about 20.
- **They could not describe** (still refused) dead-end aisles, obstacles, non-rectangular halls, conveyors.
- **Rewrite:**
  - group A of the inventory, about 15 files;
  - the anchors of group B (benches, staging, front row and the ways round the benches as rules on a packing
    rectangle);
  - the routing DP generalised from "CC or outer" to "any of the block's two cross aisles", with a graph between
    blocks;
  - `racksForGrid` replaced by racks from the locations;
  - `lineLayout`/`dockWork` (absolute x) either generalised or kept CAD-only. I would keep the `line` and `handled`
    pack flows CAD-only in version 1 and use `direct` for user layouts.
- **Golden runs.** The CAD becomes *data* in the new floor model: three corridor rectangles spanning the hall, two
  blocks, I/O at CC-08, the bench and staging coordinates as today. Each step is a refactor whose exit test is
  `npm run test:golden` byte-identical. Where a general algorithm cannot reproduce the CAD's numbers exactly (the
  route DP), the present DP stays as the implementation for a block between two corridors. It is exact for that case
  already, because `solveSide` *is* a one-block, two-cross-aisle solver. The general part is only how blocks are
  chained.
- **Risk: medium.** It is a long refactor through movement code tuned to the CAD. The D-class items of group B
  (`front()`, the bench detours in `routeStep.js:780-912`) are the hardest, because they encode the CAD's packing
  corner. Mitigated by small steps, each with goldens and gates.

### (c) A new small engine for generic layouts beside the present one

- **Users could describe** anything the new engine models.
- **They could not describe** what the new engine does not model yet. The product's reason to exist, people waiting for
  each other in aisles (`product.md`), has to be rebuilt: the present movement took phases 10–16 and a rebuild
  (`a93fba0`) to become live.
- **Rewrite:** a sim, the lab binding (`lab/lib/engine.js`), the answers, the 3D binding, recordings, findings and
  movementWatch. Everything binds to `WarehouseSim` today.
- **Golden runs.** Untouched.
- **Risk: high.** There would be two engines whose answers differ for the same warehouse. Version 1 point 4 (check
  against real pick confirmations) has to be done for each. The study code ties to the old one.
- **Steps and exits:**
  1. A grid floor model with single-file aisles and corridor passing. Exit: its own liveness watch.
  2. Calibration against the present engine on the CAD (lines per hour and wait share within a stated band).
  3. A lab binding. Exit: the lab tests on both engines.
  4. A 3D binding.
  5. The three answers.

  It reaches the single-block warehouse only at its first step's end, but makes "same answer as the CAD engine" a
  permanent open question.

### Recommendation: (b), in these steps

Each step names the exit test and the user warehouses that become possible after it. The gates are `npm run
test:golden` (byte-identical) and `npm run test:gates` at every step. "Layout sweep" means a liveness sweep with the
full watch over a grid of form values × seeds 1–6 × 6 and 8 pickers, 4 h. It runs as a new script that the step must
add.

| Step | Work | Exit test | Possible after it |
|---|---|---|---|
| 0 | **Floor model as data.** One object (corridors as rectangles, blocks with own row lists, I/O point, packing rectangle, doors) built from the CAD with today's numbers. `TrafficGrid`, routing and anchors read it instead of `lcX/ccX/rcX`; ids stay `L:i`/`R:i` for the CAD. Lift the 8 caps behind generated staging (N columns reached from a lane, not through each other). The picker and trolley pools become `max(8, crew)`, which was measured digest-neutral. **Golden digest:** `stateDigest` hashes every own field of the sim except `INPUT_FIELDS` (`scripts/research/sim_clone.js:99`), and everything reachable from them, `traffic` included. The floor model must therefore be reached from an input field, or added to `INPUT_FIELDS`, and `TrafficGrid` must keep its field set, or the digest moves without any change in behaviour. If that cannot be kept, the owner decides whether a digest-only re-record is allowed (KPI JSON identical) | goldens byte-identical; at 8 pickers digest identical; liveness 9–20 pickers × 6 seeds with no G1b | the CAD, up to 20 pickers |
| 1 | **Region classification and racks from locations.** `classify` uses the rectangles, so a corridor ends where the racks end. `racksForGrid` is replaced by the bays. The lab moves benches and staging with the blocks | goldens identical; layout sweep over today's lab ranges *plus* east bays 1–4; a test that every rack in `sim.locs` is solid for movement (closes the 1-bay false pass) | today's lab variants without the known fault's mismatch |
| 2 | **One block.** The east block may be absent; packing in the rectangle beyond the front cross aisle (today's geometry minus the east block). Rows, aisle length, levels from the form | layout sweep over rows 4–20, bays 3–12, pick levels 1–2 × reserve levels 0–2 (the form's ranges, no more, no less) | **a single block with a front and back cross aisle and packing at the middle of the front**: the commonest small warehouse |
| 3 | **I/O anywhere along the front cross aisle** (end or middle), packing rectangle beside it | layout sweep with I/O at 3 positions | the same, with packing at a corner (also common) |
| 4 | **Wide aisles.** Lane rule chosen by measured width (section 4); "no trucks" aisles with the reserve refusal | sweep over 2 width classes; collision gate | warehouses with 2.5–3 m aisles; narrow aisles without trucks |
| 5 | **Two blocks with a middle cross aisle, any lengths and row counts, I/O on an outer cross aisle.** Route chaining across blocks | sweep; route length on the CAD equal to today's | the CAD topology generalised; packing at the front of a two-block hall |
| 6 | **N blocks** (3 or more cross aisles). General block chaining | sweep; route length against brute force on small cases | larger halls |
| 7 | **Doors.** 1 to N doors on one wall; `line` pack flow for user layouts if wanted | packing-line tests on 2 door counts | the 3D dock view for user layouts |

**Where value comes early.** Step 2 is where the product starts to fit real users: most small hand-pick warehouses are
one block with two cross aisles. Steps 0 and 1 are the price of not repeating the known fault. Steps 5 and 6 are what
"any rectangular warehouse" literally asks for. I would ship version 1 after step 4 and say so on the page, with the
form refusing more than one block until step 5.

**Decisions needed from the owner:**

1. Is version 1 allowed to refuse two-block halls (until step 5)? I would say yes.
2. Are the `line` and `handled` pack flows and the yard CAD-only in version 1, with `direct` for user layouts? I would
   say yes.
3. What is the truck-width threshold, and is reserve storage refused in truck-free aisles? My answer would be (i) of
   section 4.
4. Does the picker cap go to 20 at step 0? I would go to 20, the range measured here.

### Steps 0 and 1 as built (2026-12-27)

The owner's decisions are in `docs/product.md`. After the outside review, two things moved out of step 0 to a later
crew step: generated staging and the cap of 20.

**Step 0.** The floor is one object, `src/core/sim/floorPlan.js`. It is built once per layout and held as `sim.floor`,
which is listed in `INPUT_FIELDS`. The following read it:

- `TrafficGrid` (corridors and rows);
- routing (`corridorCoords`);
- the bench anchors;
- `session/runLog.js` (zone labels; it no longer labels strips by itself);
- the browser (`footwear/building.js` and `FootwearSimulator.js`, which now build no copy of their own).

Goldens are byte-identical, state digest included. Two traps for the digest:

- The floor must copy `doorZs`, and `TrafficGrid` must copy the row lists. Otherwise the digest marks them as shared.
- `floor.racks` is `null` on the CAD plan, so `TrafficGrid.racks` stays `undefined` there. A `null` would be digested.

**Browser and headless geometry, compared before the change.** For all four slottings, every location field, I/O, hall,
doors, packing zone and `T.z` were the same: maximum difference 0. This assumes the browser gets the same location list.

**Staging above 8 pickers, by counterfactual.** In a copy with the caps at 20 and its own lane for each staging column,
12 of 12 runs were clean: 10, 12, 16 and 20 pickers, seeds 1–3, 2 h, full watch. With the shared lane, 11 of the 12
had G1b stalls on P9 and up. The explanation holds. The fix belongs to the crew step.

**Step 1.** When `compileLayout` moves racks, it sets the profile to `"generated"`. Slotting and reserve edits keep the
CAD profile. In a generated layout:

- **A corridor ends at its last row + 0.78 m**, which is 1.52 m past the outermost rack face. RC ends at the I/O row,
  where the east block's last aisle opens.
- **Racks come from the level-1 locations.** CAD bays 25/26 stand above the centre aisle at levels 3–4 only, so they
  are not solid.
- **An east point at a row the east block lacks gets no aisle id.** Before, it got a phantom `R:k`.

On the CAD data, the racks from the locations match the derived ones within 1 cm.

**The bench move proposed in section 2 was dropped.** With corridors as regions, the benches stand on open floor.
Runs with and without the move were the same: east bays 2–4, seeds 1–2, 6 pickers, 2 h, strict watch, all clean.
Without the z limits the runs were also clean, which is expected because HEAD no longer stalls (above). The z limits
fix the *labels*, and `scripts/test_floor.js` checks those labels at the old stall points.

The lab offers east bays from 2. One bay stays refused, because movement derives no racks for a block under 5 m.

**Tests.**

- `scripts/test_floor.js` (hand numbers, 1 s) kills three mutations:
  - no z limits;
  - no east-row check;
  - overhead bays treated as solid.
- `scripts/test_layouts.js --quick` gave 18 of 18 clean. The east 2–4 slice of `--full` gave 24 of 24 clean: 6 and 8
  pickers, seeds 1–4, 2 h.
- `eastBays` counts the bay above the centre aisle, so 2 is one bay on the floor. 1 leaves none on the floor and stays
  refused.

**Not modelled.** A corridor has no approach area beyond its rows. With few south rows, the centre line south of the
last row is open floor; that line leads to the packing queue, the waiting places and staging. `southAisles: 1` is in
the quick sweep and runs clean.

**Known and kept.** One waiting place for a table, at (ccX + 1.45, I/O z + 0.7), stands 0.3 m inside the east aisle at
the I/O row. This is CAD geometry, kept for the goldens, and the floor test names it as its one exception.

## 6. The form

**Required fields** (no honest default from an order file):

| Field | Engine meaning | Allowed (version 1, after step 4) |
|---|---|---|
| Number of aisles | rows in the block | 4–20, exactly the range of the step 2 sweep |
| Aisle length | bays per aisle × 3.75 m, or metres rounded to bays (say so) | 3–12 bays |
| Pick levels / reserve levels | levels 1–2 pick face, 3–4 reserve | pick 1–2; reserve 0–2, exactly what the step 2 sweep covers |
| Where packing is | front cross aisle: middle, left end, right end | the three |
| Aisle width | narrow (one trolley) or wide (two pass) | the two classes; any number in metres is mapped to a class and the class is listed |

**Defaults that are honest**, each listed beside the answer (`product.md`, rule 2):

- Cross aisles: 2, front and back. This is fixed in version 1 and not a field until step 5.
- SKUs per bay and level: from the order file's SKU count and the rack size the dataset uses (18 cells per location).
  Refuse if the racks cannot hold the SKUs.
- Slotting without a location file: best sellers nearest to packing, as `product.md` already says. Stated.
- Pickers: the People answer sweeps it. For the other answers, the smallest crew that keeps the backlog flat, from the
  order rate (`capacity` tool).
- Packers: 4, as today. Trucks: 2. The engine needs at least 1 (`WarehouseSim.js:120`, `scenario.js:82`), so truck-free aisles keep the trucks for receiving only. Not verified: whether put-away without reserve levels works; if not, that is part of step 4.
- Shift length: from the first to the last order time in the file.

**Combinations to refuse**, with the reason and the next step (`product.md`, rule 4):

- Aisles or length outside the swept ranges: "not yet checked by the movement gates".
- More SKUs than pick cells.
- Reserve levels in truck-free aisles (section 4).
- Wide aisles before step 4; more than one block before step 5.
- Packing not beside a cross aisle; dead-end aisles (one cross aisle); obstacles.
- A location file naming locations the form's layout does not have.
- A crew above the cap.

## 7. Summary for the reader who dispatches the work

- **Recommendation:** option (b), the floor model as data, in steps 0–7. Value arrives at step 2, the single block with
  packing at the front.
- **Root cause of the known fault:**
  - **Cause.** A corridor is an endless strip in x (`TrafficGrid.classify`), and benches and staging do not move with
    the racks.
  - **Trigger.** With 3–4 east bays a bench, and with 2 a staging waypoint, fell inside the moved east strip. A leg to
    it became "corridor to corridor", and the old `routeStep` treated such a leg as running along a corridor. It
    clamped x to the current strip (`corridorSafeXBounds`) and rewrote the goal onto the corridor line.
  - **Effect.** Pickers froze at the strip edges, at x = 2.73 and 11.33 (measured).
  - **Evidence.** Counterfactuals: moving the bench, or switching off both forms of the rule, gives clean runs. Bisected
    to the movement rebuild `a93fba0`.
  - **Status at HEAD.** It does not reproduce: 27 of 27 runs under the lab watch, 12 of 12 under the strict watch. The
    mismatch is still there, and it is a general weakness.
- **Three riskiest assumptions:**
  1. Place decided by x strips, not regions (A).
  2. Solid racks rebuilt from CAD offsets and pitch bands instead of the locations (`racksForGrid`). That gives silent
     false passes, measured at 1 east bay.
  3. Packing, staging and dock geometry as fixed offsets or absolute metres (B, F).
- **Not verified:**
  - whether the browser's own copy of the floor geometry (`building.js`) agrees with `layoutData.js`;
  - browser speed;
  - the staging cause above 8 pickers by counterfactual (only by 10 inspected episodes);
  - HEAD at 2–4 east bays beyond 1-hour runs at 6 and 8 pickers;
  - whether the engine runs cleanly without replenishment;
  - the candidate mechanisms in appendix A.

## 8. The pilot: one block, pickers with totes (design, 2026-12-27)

The pilot is one block of shelving with a front and a back cross aisle, and packing at the front in the middle. Pickers
carry a tote. Everything is opt-in and fixed at `reset()`; the CAD plan and the goldens are untouched. This note was
written before any code.

> **Removed 2026-12-27.** The single-file and lanes rules this section describes, and the scripts it names
> (`sweep_tote.js`, `tote_runs.js`, `tote_crowding.py`), were taken out when free passing was decided (section 9,
> "Decided"). The text stays as the record of what was built and measured; the code is in the history at `564e4eb` (the
> last own commit with it) and `0cd16f2` (the last commit on this branch with it, a merge).

**Built-in assumptions the pilot meets, and how it goes round each:**

| Assumption | Where (read) | The pilot |
|---|---|---|
| Three corridors LC, CC, RC | `buildFloor` throws without RC; `rcX` is read in `TrafficGrid` (strips, aisle codes, `placeTaken`, waits), `routeStep.js:300, 917`, `aside.js:102`, `space.js:29`, `forkliftTraffic.js:181`, `dispatch.js:144`, `picking.js:106, 236`, `routing.js` R side | Floor profile `"block"`: corridors back (LC) and front (CC) only. The inherited code sees `rcX = Infinity`: no strip matches, and no nearest-corridor choice picks it (`NaN` would, in `nearestCorridorX`) |
| Two blocks, sides L/R | `routing.js` groups stops by `sx < ccX` | The block is the engine's left block. Routing's single-side sweep between front and back is used unchanged |
| An aisle is ±0.78 m of its line, aisles are 1.47 m | `AISLE_Z_TOL`, `CORRIDOR_HALF_W`, literals in `routeStep`, `space.js` | The pilot labels places from the floor's own aisle width and racks |
| The picker is a trolley with a person at its bar | `cart.js`; `routeStep` (`stepAgent` `cart: true`, gaps between trolleys, making room, reversal); `rackClearance` trolley boxes; the trolley pool in `dispatch.js:193`; "trolley first" waiting places at the tables | Not used. A body and a tote, with the dimensions in one named place |
| One crew per aisle, or same-direction through trips | `mayJoin`, `claimAisle`, `mayNotEnter`, the mouth queue, 1.5 m cell ownership, the stand check, give-way pockets (`TrafficGrid.js:475-551, 620-645, 803-813`; `routeStep.js:1177-1207`) | Replaced by an exit-safe admission rule (single file) and by passing where the free strip fits both |
| Dispatch and look-ahead read the lock | `dispatch.js:170-237` counts pickers in and before an aisle; `picking.js:608` reads `aisle.mode/dir` | Aisle membership is kept in the same `aisles` map, so dispatch counts it. The look-ahead asks the grid's own admission rule (a call-site change of one line) |

**Recommendation: a second movement path, and I am building it.** Every rule in `routeStep` moves a trolley. A
body-only branch would touch nearly every function there, put the goldens at risk, and still leave a model shaped like a
trolley.

The pilot's grid, `ToteGrid`, extends `TrafficGrid` and overrides only what moves people and admits them:

- `walk`, `tryStepPicker`, `holdForPick`, the release functions, place labels, staging and packing spots.

It keeps the interface `picking.js` already calls. What a run measures stays on the real picking path:

- dispatch, routing, pick times, the WMS, totes, packing and the ledger.

**Single file** (aisles too narrow to pass). Each picker in an aisle has its remaining stretch: where it is, its stops,
and the end it leaves by. People in one aisle never change order. A newcomer is admitted only if, against everyone
already inside, one of these holds (in all other cases it waits outside the mouth):

- Both leave by the newcomer's end, and the newcomer's whole stretch lies nearer that end than all of the other's. The
  deeper one waits behind and follows it out.
- The newcomer leaves by its own end, the other by the far end, and the stretches do not overlap.
- Both leave by the far end, and the one ahead only moves away. They leave in order.

Waits then point one way only, so they end. The rule is re-checked on a reroute and on a cancelled trip.

**Passing** (Part B) is allowed where the clear strip holds two bodies with their totes and the margins.

### The pilot as built (2026-12-27)

**What runs.** `layout` in the lab takes a block as a shop owner writes it (`lab/lib/layout.js`: `aisles` 1–20,
`aisleLengthM` 2.4–30 in 1.2 m bays, `aisleWidthM` 1.2–2.4, `levels` 1–6, `packing: "front-middle"` (default), `"front-left"` or `"front-right"` ([two-rooms](two-rooms.md), the packing table at an end); wrong input is
refused in words). `run`, `layout`, `rooms` and `people --room` take it. The floor is `floorPlan.js buildBlockFloor`, the
locations `blockLayout.js`, the movement `movement/toteGrid.js` (setting `carrier: "tote"`). A block run sets
`stockRule "enough"`, `lineRule "visit"`, `tripUnits 4` and no reach truck.

**Assumptions, each a guess in one named place (`TOTE` in `toteGrid.js`), changeable where marked:**

| | Value | Source |
|---|---|---|
| Walking speed with a tote | 1.2 m/s (setting `walkSpeedTote`, 0.5–2) | A guess: adults walk freely at about 1.3–1.4 m/s; carrying and turning slow them. Not looked up for this note |
| Tote capacity | 4 shoe-box places (setting `tripUnits`) | Maintainer, 2026-12-27: a 60 × 40 × 32 cm tote holds about 4 shoe boxes |
| Body with tote | 0.6 m across, 0.8 m front to back; 0.3 m behind the one in front; 5 cm between two who pass; 5 cm from a shelf | Guesses (shoulders 0.45–0.5 m, the tote held in front) |
| Picking | standing in the aisle side-on to the shelf, the tote along the aisle; the pick times are the engine's | Assumed |
| Passing | where the clear width holds two bodies, 2 × 0.6 + 0.05 + 2 × 0.05 = 1.35 m, and the two lanes are at least 0.65 m apart: from 1.4 m | Follows from the lines above |

**Single file (all widths; the default).** In an aisle people walk on its line and keep 1.1 m (body + 0.3 m). Leave to
go in is given in the order asked, only when the newcomer's stretch keeps everybody's way out free (the rule above),
so nobody ever stands face to face in an aisle. The sweeps found rules the design did not have, all now in
`toteGrid.js`: someone with leave stuck behind one waiting in the queue gives the leave back; of two given leave at one
mouth the nearer goes first; two stuck next to each other on the open floor: the one with less right of way stands
aside where it can get to without passing the other, else the other does.

**Passing (`aislePassing: "lanes"`, opt-in).** Two one-way single files, towards the front on the south lane and towards
the back on the north one; one picks standing in its own lane. The only change of lane is a U-turn, straight across
when the other lane is clear 1.1 m either way. Leave: one at a time through the front mouth, and nobody whose turns
cross another member's (one turning north to south waits for the south lane, the other for the north lane). It stays
opt-in because it is not free of deadlocks yet (below).

**Checks.** `scripts/test_floor.js` section 6: rack ends, aisle lines, I/O, tables, staging and the way from packing to
three named places and back, by hand. `scripts/test_tote.js`: scripted people (a third arrival, head on, followers, two
reroutes, head on in the back cross aisle, three passing and five turning both ways at one place at 1.4–2.4 m) must
finish within a bound from distance over speed and pick times, with detectors and footprints of their own (0.6 × 0.7 m
from shoulders and a 60 × 40 tote, not the movement's numbers); the exit rule switched off must end face to face and
fail. One picker, two orders: walked 37.33 m against 35.64 m on the lines by pencil (39.93 against 38.24 while the
waiting places stood beyond the staffed tables, 38.60 against 36.91 before the tables stood centred on I/O; two-rooms.md
"The packing legs" and "The waiting places"); the 1.69 m more are the
keep-right lanes of the front cross aisle (four legs, at most 0.6 m each); each walking tick moves exactly speed × 0.25 s
but one short tick at each of 12 points, none faster. `scripts/sweep_tote.js`: crews 1–8 × 1.2/1.4/1.6/1.8/2.4 m ×
4/8/12 aisles, one hour each, with the strict watch.

**Liveness (strict watch, 2026-12-27, final code).** Single file: 2 of 480 runs fail (four seed sets of the 120
configurations: `sweep_tote.js --shift=0, 17, 29, 7`): 7 pickers on 4 × 3 at 1.6 m (seed 11037, a wait cycle) and 8
on 8 × 6 at 1.2 m (seed 11037, a stall); each runs alone with `node scripts/sweep_tote.js --one 7 4 3 1.6 11037 1 0`
and `--one 8 8 6 1.2 11037 1 0` (pickers, aisles, bays, width, seed, hours, lanes). Lanes: 6 of 240 (`--passing`, shifts 0 and 17), all with 5–8 pickers at
1.8–2.4 m. Earlier versions: single file 3 of 360, then 5 of 480 (each fix lets other runs fail somewhere else); lanes 16 of 30
(quick sweep, the first design, free movement in wide aisles).
CPU about 1.5–2 s per one-hour run.

**Crowding (Part B item 7), measured the way `docs/data/model-check.md` measures it** (`scripts/modelcheck/tote_runs.js`
then `tote_crowding.py`, which calls `measure.py`'s own model side: steps between two picks of one picker in one trip,
company = another picker in the aisle when the step begins, a weighted within-cell difference with a bootstrap). 6 aisles
of 8 bays, 4 h runs, seeds 101–103 per crew, a null crew of eight 1-picker runs per width (no interaction: its value is
the estimator's own bias). Extra seconds per step with company, and its 95 % interval; "going in" = a step into an
aisle somebody is in. 3 of the 120 runs stopped stuck (lanes 1.8 m crew 8, 2.4 m crews 6 and 8); they stay in.

| Floor | crew 4: same aisle / going in | crew 6 | crew 8 | null crew: same aisle | steps with company (crew 8) |
|---|---|---|---|---|---|
| 1.2 m single file | +2.5 / +24.9 s | +55.2 / +37.5 s | +2.9 (−1.5 to +6.3) / +43.9 s | +2.0 s | 1 % |
| 1.8 m single file | −0.8 / +39.0 s | −6.2 / +45.2 s | +3.6 (−10.1 to +31.1) / +53.2 s | +2.7 s | 2 % |
| 1.4 m lanes | −0.8 / +12.8 s | +3.2 / +7.9 s | +5.0 (+1.5 to +7.6) / +22.4 s | +1.5 s | 13 % |
| 1.6 m lanes | +13.4 / +6.1 s | +9.1 / +22.2 s | +3.8 (+1.2 to +5.3) / +20.4 s | +1.2 s | 18 % |
| 1.8 m lanes | −1.1 / +15.3 s | +2.8 / +16.2 s | +6.2 (+2.1 to +17.0) / +6.5 s | +0.6 s | 17 % |
| 2.4 m lanes | +3.2 / +5.4 s | +2.3 / +5.6 s | +4.0 (+2.5 to +7.6) / +13.1 s | +1.1 s | 18 % |
| Real warehouse (log, explore days) | | | +1.7 s / −1.1 s | | |

Read: in single file two rarely share an aisle (1–2 % of steps), so its same-aisle numbers rest on few steps; its cost
is waiting to go in, 25–53 s a step against about 0 s in the real warehouse. With lanes the crew-8 same-aisle cost is
4–6 s against the real 2 s, and going in still costs 6–22 s. The null crews give +0.6 to +2.7 s with nobody meeting:
the model's numbers below about 2 s say nothing. Not tuned to the real numbers; reported as they came out. Crews 2 and
4 have few steps with company and wide intervals.

**Not done, and weak.**
- Not every run completes. The remaining single-file failures seen: seven or eight pickers on a small block crowd the
  1.5 m back cross aisle in both directions, where the round-body rules of the open floor still hold; the lanes of the
  aisles are not carried into the cross aisles. Liveness is shown by sweeps, not proved.
- In lanes mode a member's turns are judged when leave is given; picking can change its places later (another visit,
  a reroute), and its turns with them.
- When a table is busy the walk to the table queue (`picking.js` queue_unload) is the trolley's way; dispatch estimates
  times at the trolley's speed. A cancelled trip that flips a member's way out is not handled (`flips` is never counted).
- For tote pickers the watch's forklift checks (L, P, V), its to-and-fro check (D) and the trolley halves of C, K and J
  cannot fire; `audit_trolley_collisions.js` has nothing to check.
- The 3D view does not show a block: `FootwearSimulator.js` builds its floor from the CAD plan. It would need a block
  path (racks and tables from `buildBlockFloor`, the staging column), people drawn without a trolley and with a tote,
  and the lanes. Nothing was checked in a browser (none on this PC).

## 9. Does crowding change what the owner is told? (2026-12-27)

This section can be read alone. It reverses item 3 of the outside review's changed plan
([aisle-width-review.md](aisle-width-review.md), "Use exit-safe admission for single file and allow passing only where the pilot
confirms clearance") for the answer `people` gives, if the result below says so.

**Why.** The single-file rules of section 8 did not converge: 3, then 5, then 2 stuck runs as rules were added, and both
remaining failures (`sweep_tote.js --one 7 4 3 1.6 11037 1 0` and `--one 8 8 6 1.2 11037 1 0`) are outside the aisles.
A public tool cannot stall on a visitor's file. Lanes (`aislePassing: "lanes"`) are parked as they are, opt-in, not
worked on. The question that comes first: does the way people get in each other's way change the answer the owner
gets (how many people, when they finish)? If not, the simplest model wins.

**A third way to move: `aislePassing: "free"`** (opt-in, fixed at `reset()`). People with totes never block each other
anywhere they walk: aisles, cross aisles, open floor, packing strip. Bodies may overlap. Walls, racks and tables stay
solid, and the packing tables stay counted queues. Each person walks the same path as when alone: the same keep-right
lanes in the cross aisles and the same line into an aisle. Leave to go into an aisle is given at once and is kept only
in the walker's own record. The aisle record that dispatch and picking read (`pickers`, `pickerQueue`, `mode`) stays
empty. So the look-ahead before a mouth (`picking.js`, `refuses` and the long-pick test) never detours or holds back.
Dispatch's busy-aisle choice of batch and its stagger of departures are off. A charge `companySec` (seconds, default
0) is added to a pick when somebody else is in that pick's aisle as the walk to it begins. It is charged once per place
(a further unit of a visit adds nothing), and the grid counts charged picks (`charged`) and seconds (`chargedSec`).
With free passing, aisle width changes how far people walk and nothing else.

**The comparison, four arms on the same seeds.**

| Arm | Settings | What it stands for |
|---|---|---|
| free, 0 s | `aislePassing: "free"`, `companySec: 0` | nobody costs anybody anything |
| free, +2 s | `"free"`, `companySec: 2` | the log's cost in the same aisle |
| free, +6 s | `"free"`, `companySec: 6` | the log's cost within a few bays, an upper case |
| single file | `"single-file"` (section 8) | what was built; stuck tries stay in as failed tries |

- **Cells:** two order days × two floors × two widths, 8 cells in all.
  - Days: the bundled example `lab/samples/orders.csv` (200 lines) and the bigger `lab/samples/people/morning_peak.csv`
    (1030 lines). Neither `lab/test` nor an `examples/` folder holds an order day.
  - Floors: 4 × 6 and 8 × 6 bays (aisles × bays).
  - Widths: 1.2 and 1.8 m.
- **Runs:** crews 1 to 8, 4 packers, seeds 11001 to 11003 in every cell and arm (768 runs).
- **How:** `scripts/crowd_answer.js` runs them the way `people` does: `question.js` `open`/`base`, `spec.js` `freeze`,
  `trials.js` `runTrials`, `crew.js` `summarize`/`decide`. The block layout and the arm's rules are added to the job.

**The reading rule (written before the runs).** It reads the answer the owner gets, not seconds per step.

1. **Cases.** Each cell gives deadline cases and one no-deadline case.
   - A deadline case: a deadline halfway between the mean finish (every order packed) of crew *n* and of crew *n*+1 in the
     free 0 arm. It is taken only where crew *n*+1 is 5 min or more earlier and the deadline lies after the last order
     arrives.
   - The no-deadline case: the crew `people` recommends without a deadline (its knee).
   - In each case every arm gets `people`'s own answer (`crew.js` `decide`): for a deadline, the smallest crew with every
     try finished by it; a crew with a stuck try is not recommended.
2. **Charge.** The charge is 0 ("2 s in the same aisle does not change the answer") if free +2 gives the same crew as
   free 0 in at least 90 % of the cases. If all three free arms agree in at least 90 % of the cases, crowding up to 6 s
   per pick with company does not change the answer.
3. **Single file differs** if it gives another crew than free 0 in more than 10 % of the cases. A stuck try makes a crew
   unusable under `people`'s rule, so it counts where it changes the answer.
4. **Finish times** are shown for every crew and arm. A difference under `people`'s "little" (5 min, or 5 % of the time
   to the finish, at most 15) is not a different answer.
5. **Cases that say nothing.** A case where free 0 gives no crew is not a case. Where another arm gives none against a
   crew, the answers differ. With fewer than 6 deadline cases over all cells the rule says "cannot decide", not
   "charge 0". The last pick is shown beside the last packed order: where the four packers, not the pickers, set the
   finish, agreement says nothing about crowding, and the report says which cells those are.
6. **More seeds** are run only where two arms are within one crew of each other on a deadline that lies within 2 min of a
   finish. Where they are not run, the report says so.

**Gates for the free mode** (results below):
- 0 stuck in both `--one … 11037` commands and in the four full sweeps.
- One picker finishes as in single file, to the tick.
- With 0 s and no queue at the tables, the time equals a pencil sum.
- The share of steps with company is about chance.
- Going into an occupied aisle costs nothing beyond the null crew's interval.
- Total added seconds = charged picks × `companySec`.
- The watch's check C (people against people) is off by name, and every other check stays on.
- A control of its own must fail.

**Words that must stay true.**
- The log is from a much larger case-picking site whose aisle width nobody knows. It hints at a size, and it is no
  evidence for a small shop's 1.2 m aisle. The free mode is not said to "match the measured data".
- The long tail of pick times was itself fitted to real logs, so a charge may count some waiting twice.
- For the answer page: "Pickers here never wait for each other; the width of the aisles only changes how far they
  walk."

### Results

Run 2026-12-27 at the code of `1ed801f`: `node scripts/crowd_answer.js --dir=<folder> --jobs=2` (768 runs, about 15 min
wall with 2 jobs), then the reading with `--read`. Every try finished with no stuck try in any arm (the lab engine's
watch: gridlock and stalls of 600 s). In every cell the last pick comes about 2 min before the last order is packed.
That fits the pickers setting the finish but does not show it: a packing queue that empties just after the last trip
looks the same, and no run with more packers was made to tell the two apart. In the free arms, crews of 5 or more on the bigger day finish when
the last order arrives (236 min) plus about 4 min; single file's crews 5 to 8 finish at 278 to 353 min.

**How it was run, in order** (so the reader can judge "written before the runs"):
- The rule (items 1–4 and the item on more seeds) was committed and pushed as `cf5a51a`.
- A smoke run of 12 tries (one cell, crews 1, 4 and 8, one seed) was then read, to see that the charge reaches the
  engine and that no picks come back short.
- Item 5 (cases that say nothing) was added after that, on the advisor's list of holes, not on a result. It was
  committed as `66f468d` while the full batch was already running; nothing of the batch had been read.
- The first full batch read 33 of 36 for all three free arms. It ran with a version that judged company on positions
  that change during a tick (see the gates). The table below is the rerun after that fix (`1ed801f`), which reads 34.
- The extra seeds of the closer look were chosen because the two knees differed, not by item 6's own test (a deadline
  within 2 min of a finish), and single file was not rerun with 8 seeds.

**The answer the owner gets.** Minutes from the first order until every order is packed, mean of seeds 11001–11003:

| Cell | Arm | crew 2 | 3 | 4 | 5 | 6 | 8 | knee | wait % (crew 4 / 8) |
|---|---|---|---|---|---|---|---|---|---|
| example, 4 × 6, 1.2 m | free 0 | 98 | 86 | 80 | 74 | 72 | 72 | 5 | 0 / 0 |
| | free +2 | 98 | 86 | 80 | 74 | 72 | 72 | 5 | |
| | free +6 | 100 | 86 | 80 | 73 | 72 | 72 | 5 | |
| | single file | 103 | 87 | 85 | 76 | 77 | 75 | 5 | 27 / 49 |
| example, 4 × 6, 1.8 m | free 0 | 97 | 86 | 80 | 73 | 72 | 72 | 5 | 0 / 0 |
| | free +2 | 97 | 86 | 80 | 74 | 72 | 72 | 5 | |
| | free +6 | 100 | 86 | 80 | 73 | 72 | 72 | 5 | |
| | single file | 108 | 89 | 91 | 79 | 76 | 84 | 5 | 32 / 60 |
| example, 8 × 6, 1.2 m | free 0 | 98 | 86 | 80 | 74 | 72 | 72 | 5 | 0 / 0 |
| | free +2 | 99 | 86 | 80 | 74 | 72 | 72 | 5 | |
| | free +6 | 100 | 86 | 80 | 74 | 72 | 72 | 5 | |
| | single file | 104 | 87 | 85 | 76 | 75 | 76 | 5 | 27 / 46 |
| example, 8 × 6, 1.8 m | free 0 | 98 | 86 | 80 | 73 | 72 | 72 | 5 | 0 / 0 |
| | free +2 | 98 | 86 | 80 | 74 | 72 | 72 | 5 | |
| | free +6 | 100 | 86 | 80 | 73 | 72 | 72 | 5 | |
| | single file | 106 | 88 | 88 | 80 | 82 | 81 | 5 | 32 / 57 |
| peak, 4 × 6, 1.2 m | free 0 | 461 | 303 | 253 | 240 | 240 | 240 | 5 | 0 / 0 |
| | free +2 | 465 | 309 | 256 | 240 | 240 | 240 | 5 | |
| | free +6 | 474 | 321 | 267 | 240 | 240 | 240 | 5 | |
| | single file | 496 | 369 | 349 | 294 | 283 | 291 | 5 | 24 / 52 |
| peak, 4 × 6, 1.8 m | free 0 | 461 | 301 | 252 | 240 | 240 | 241 | 4 (5 with 8 seeds) | 0 / 0 |
| | free +2 | 465 | 306 | 257 | 240 | 240 | 241 | 5 | |
| | free +6 | 475 | 331 | 267 | 240 | 240 | 241 | 5 | |
| | single file | 505 | 381 | 363 | 344 | 321 | 331 | 6 | 28 / 57 |
| peak, 8 × 6, 1.2 m | free 0 | 461 | 302 | 252 | 240 | 240 | 240 | 4 (5 with 8 seeds) | 0 / 0 |
| | free +2 | 464 | 304 | 257 | 240 | 240 | 240 | 5 | |
| | free +6 | 471 | 320 | 262 | 240 | 240 | 240 | 5 | |
| | single file | 496 | 364 | 344 | 314 | 288 | 285 | 6 | 23 / 51 |
| peak, 8 × 6, 1.8 m | free 0 | 463 | 299 | 254 | 240 | 240 | 241 | 5 | 0 / 0 |
| | free +2 | 467 | 305 | 259 | 240 | 240 | 240 | 5 | |
| | free +6 | 472 | 327 | 270 | 240 | 240 | 240 | 5 | |
| | single file | 503 | 384 | 373 | 353 | 334 | 331 | 7 | 29 / 58 |

Crew 1 finishes the example day at 180–181 min in every arm and does not finish the bigger day within its hours in any
arm. Crew 7 is left out of the table.

**The smallest crew that meets a deadline.** The deadlines fall halfway between crews (free 0):
- example day: about 139, 92, 83 and 77 min after the first order, between crews 1/2, 2/3, 3/4 and 4/5;
- bigger day: about 382, 277 and 246 min, between crews 2/3, 3/4 and 4/5.

The three free arms give the same crew at every deadline. Single file gives the same crew at 8 of the 28 deadlines. At 7
it needs one to three more people (4 or 5 for 3, 5 for 4, 8 for 5). At 13 no crew of up to 8 meets the deadline, among
them every deadline between crews 3/4 and 4/5 on the bigger day.

**What the rule says** (3 seeds, 36 cases, 28 of them with a deadline, none dropped). 34 of 36 is a count on this grid
(two synthetic days, three seeds shared by all cells of a day, deadlines drawn from the free 0 arm where it shows a
gap): it is not an agreement rate for other shops and carries no confidence level.

| | same crew as free 0 | share | rule |
|---|---|---|---|
| free +2 | 34 of 36 | 94 % | at least 90 %: **the charge is 0** |
| all three free arms | 34 of 36 | 94 % | at least 90 %: **crowding up to 6 s per pick with company does not change the answer** |
| single file | 13 of 36 | 36 % | above 10 % different: **single file differs** |

Rule item 4, the finish times (`crowd_answer.js` computes it): a finish that differs from free 0's by `people`'s
"little" or more (5 min, or 5 % of the time to the finish, at most 15) is a different finish, though the crew may be the
same. Over 60 cell × crew finishes:
- **free +2:** none.
- **free +6:** 7, all crews 3 and 4 on the bigger day, 15 to 31 min later. At 8 seeds it is 3 of 14.
- **single file:** 43.

**Closer look (rule item 6).** The two cases that differ are both knees on the bigger day (4 × 6 at 1.8 m, 8 × 6 at
1.2 m). There free 0 says 4 and the charged arms say 5, because crew 5 saves about 12 min against a "little" of about
12 min. With seeds 11001–11008 in the three free arms:
- In both cells all three arms say 5.
- Free +2 gives free 0's crew in all 8 cases.
- Free +6 differs once: a deadline of 283 min on 4 × 6 at 1.8 m, where it needs 5 people instead of 4. Its crew 4
  packs at 271 min on the mean against 256 min, and some tries miss 283 min.

So +2 s changed neither the crew nor the finish. +6 s keeps the crew (it changed it once, where a deadline lay within
the spread of one crew's finishes) but moves the finish of crews 3 and 4 on the bigger day by more than "little". At
8 seeds alone the rule's second line reads "no" (7 of 8 cases).

**Reading.**
- **Single file.** The rule says it differs: 23 of 36 answers. Whether people block each other changes the owner's
  answer; within the free mode, the size of the charge does not.
- **Free arms.** With 0 or 2 s charged per pick with company, the crew and the finish are the same. With 6 s the crew
  is the same and the finish of a small crew on the busy day is 15 to 31 min later.
- **Why single file differs.** Its answer comes from waiting: 23–32 % of the time with 4 pickers and 46–60 % with 8,
  more at 1.8 m than at 1.2 m.
- **Which way of moving is closer to a small shop:** not measured here. Neither model has been checked against a shop's
  aisles.

**Decision needed.** What `people` says rests on this choice.
- Free, 0 s: the page says "Pickers here never wait for each other; the width of the aisles only changes how far they
  walk."
- Single file: the same file is answered with one to three more people at 7 of the 28 deadlines, and with "no crew of
  up to 8" at 13 of them.

**Gates for the free mode** (`test_tote_free.js` and the comparison at `1ed801f`; the sweeps below as said; the scripts
named here were removed with single file and are in the history at `564e4eb`, see "Decided" below):
- **No stuck runs.** Both `sweep_tote.js --one … 11037 1 2` runs finish (166 and 162 trips). The four full sweeps
  (`sweep_tote.js --free --shift=0, 17, 29, 7`) give 0 failed of 120 each, 480 runs, with the strict watch and its
  check C off by name. These ran before the last change (company read on the tick's starting positions), which only
  matters when `companySec` is above 0, and the sweeps use 0. Rerun at `99773c6` (after it): again 0 failed of 120 in each of the four, 480 runs.
- **`scripts/test_tote_free.js`** (10 checks, about 8 s, in `check` and `test:gates`), counted from outside with the
  floor's own geometry:
  - one picker gives the same KPIs and place as single file, 2113 walking ticks each;
  - six pickers, 0 s: no walking tick short except where one reaches a waypoint. Walking 3876 s against distance /
    speed 3653 s, within one part tick per arrival (at most 397.5 s). Picking 8916.5 s against drawn pick times of
    8879.8 s over 489 picks. The time split's wait is 0 s: nobody waits for an aisle, a person or a table;
  - the charge at +2 s: 402 s added = 201 picks with company counted by the test × 2 s, 0 picks differ, 41 % of picks
    charged. A first version judged company on positions that change during the tick (who walked first) and differed
    on 1 pick of 498; it now reads the tick's starting positions;
  - the aisle record dispatch and picking read is empty on every tick, and nobody is resequenced;
  - the strict watch with check C off (printed: `off: C`) finds nothing else;
  - controls that must fail: the watch with C on finds overlaps on 4459 ticks; single file with the same six has
    16384 walking ticks short or standing.
- **Company against chance** (`tote_runs.js --free`, `tote_crowding.py`: 6 aisles of 8 bays, 4 h, the null crew of
  eight 1-picker runs as chance). With 8 pickers the share of steps with company is 26.5 % against 24.4 % at 1.2 m
  (1.09 of chance) and 33.7 % against 32.1 % at 1.8 m (1.05). The log gives 1.08 and the trolley model 0.34. Smaller crews
  are not compared with a null crew of their own size.
- **Going into an occupied aisle** costs nothing beyond the estimator's own spread at crew 8: +2.6 s (+0.5 to +4.4) at
  1.2 m against the null crew's −4.8 to +5.3, and −3.5 s at 1.8 m against −7.5 to −2.5.
  - **Not met as written for crew 4 at 1.8 m:** +7.9 s (+4.2 to +13.7), above the null crew's interval. The engine's
    own wait for other pickers is exactly 0 s there, so this is the estimator, not the model.
  - The same-aisle estimate wanders in the same way (−0.6 to +3.6 s with nobody waiting). That is why the charge is
    checked by counting, not with this estimator.

**Lines of code.** `aislePassing: "free"` is 59 lines added in `src/core` (43 of them code; `toteGrid.js` 46, the rest
setting, reset, dispatch and picking) and 8 in the watch. Two edits are in files another change in progress also touched:
`dispatch.js` (2 lines: the busy-aisle batch choice and the departure stagger are skipped when `traffic.free`) and
`picking.js` (1 line: `pickDuration` adds `traffic.companyCharge` where a grid has it). There is no per-pair logic. The single-file and lanes rules
fill ToteGrid's 658 lines.

**What is weak.**
- **Order days.** There are two, both synthetic (`lab/samples`). The bundled example is short and bound by its arrivals
  from crew 5 on.
- **Deadline cases.** They come from the free 0 arm, so they test whether the others agree with it.
- **Single file also differs in dispatch.** It keeps dispatch's busy-aisle batch choice and departure stagger, which
  the free mode turns off. Part of its slower finish can come from there; its 23–60 % waiting suggests most does not.
  Not separated.
- **Stuck tries.** Single file shows none here because the lab engine's watch is lighter than the strict watch of the
  sweeps (no silent-stop check), and these floors are 6 bays long.
- **Seeds.** 3 per cell, 8 in the two cells where arms were close. +6 s differed once at 8 seeds, so the agreement is
  within one try's spread, not exact.
- **The log.** It is from a much larger case-picking site whose aisle width nobody knows: a hint at size, no evidence
  for a small shop's 1.2 m aisle. The free mode does not "match the measured data".
- **The charge is broader than the log's step.** It also hits a pick reached from another aisle (company in the aisle
  it walks into), not only a step within one aisle.
- **Double counting.** The long tail of pick times was itself fitted to real logs, so a charge may count some waiting
  twice.
- **What `people` gets.** Since 2026-12-27 `people --room` takes the block (words: `lab/lib/peopleRoomWords.js`), so the owner gets this answer
  for his own room; the page for him is [`your-warehouse.md`](../your-warehouse.md).

### Decided (owner, 2026-12-27)

- **Free, 0 s is the rule** for shops where people with totes can pass each other: nobody blocks anybody and nothing
  is charged. Single file and lanes are removed from `src/core`, the settings, the words and the tests; the block
  floor has one way of moving, and no setting `aislePassing` remains. The last commit with both rules and the scripts
  that ran this section (`crowd_answer.js`, `sweep_tote.js`, `test_tote_free.js`, `modelcheck/tote_runs.js`,
  `tote_crowding.py`) is `564e4eb`, and the last commit on the branch that still has them is the merge `0cd16f2`. `toteGrid.js` went from 697 lines to 316; the removal is behaviour-preserving for
  the free mode (per-tick positions, phases and KPIs hashed for seven rooms and crews, identical before and after).
- **`companySec` stays** as the one knob (default 0, 0–30 s). The answer runs the recommended crew once more with 6 s
  and names that finish as the slow case; `people` does not build it in, it is asked for with the lab rule
  `companySec: 6`.
- **Shops where only one person fits in an aisle**: this engine gives no number of people for them. The form asks,
  and the count (`lab/lib/roomCount.js`) gives the busiest aisle's minutes as a lower limit (product-rooms).
- **Tests.** `scripts/test_tote.js` now holds the free mode's checks. The yardsticks that leaned on single file are
  replaced: one picker against a pencil sum (two orders, 37.33 m walked against 35.64 m on the lines plus at most 0.6 m
  on each of four lane legs), and planted errors that must fail (a step 10 % short, people blocking a step, a picker
  counting itself as company).

**Answer to the outside review** ([crowding-review.md](crowding-review.md)). We take its verdict as written: free
passing at 0 s is a stated estimate for shops where tote pickers can pass, not a validated one for narrow, busy shops.
34 of 36 is now said, where it stands, to be a count on this grid; the sentence on the 2-minute gap from last pick to
packed is weakened to what it shows. The 6 s run stays as the slow case, which answers its point 3 (a finish alone is
not honest) with a range of two finishes. Its point 5 (narrow shops) is met by refusing them a crew from this engine
rather than keeping single file, whose answer also changed dispatch and never converged; the count's busiest-aisle
minutes are the lower limit for them. A recording that names `aislePassing` is refused in words rather than replayed
with another rule. Its point 6 (order times are not release times) is not answered here: it belongs to the form
(product-people) and stays open.

## Appendix A. Candidate mechanisms read but not tested

A reading of the movement code listed further ways a short east block *could* hold pickers up. None matched what was
measured in section 2, and none was run. They stay here as places to look when step 1 is tested:
- `PLACE_END` 5.2 m covering most of a short front row (`TrafficGrid.js:25`);
- `aside.js:102` (3.5 m) never seeing a truck "in its aisle" in short aisles;
- `BEHIND_ROOM` 2.6 m in short aisles;
- give-way spots about one aisle pitch along the corridor;
- `forkliftTraffic.js:115` shutting both mouths;
- the `atFront` band shrinking.

## Appendix B. Scratch scripts

All of them run from an empty folder outside the repository, with `WMS_ROOT` set to a checkout. An old commit was
extracted as follows; the junction reuses the worktree's `node_modules`:

```bash
git -C <worktree> archive c472738 src lab scripts data research package.json | tar -x -C c_c472738
cmd //c mklink //J "<scratch>\c_c472738\node_modules" "<worktree>\node_modules"
```

`patch.js` loads `lab/lib/layout.js` with the east and west ranges widened, without touching the file:

```js
const Module = require("module"), fs = require("fs"), path = require("path");
const file = path.join(process.env.WMS_ROOT, "lab/lib/layout.js");
let src = fs.readFileSync(file, "utf8").replace("eastBays: [5, 10]", "eastBays: [1, 10]").replace("westBays: [2, 10]", "westBays: [1, 10]");
const m = new Module(file, null); m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file));
m._compile(src, file); m.loaded = true; require.cache[file] = m;
```

`repro.js` (`node repro.js <eastBays> <seed> [pickers=6] [hours=1]`) does `require("./patch.js")`, then
`freeze({ layout: { eastBays }, seed, hours, pickers })` (`lab/lib/spec`), then `runJob(job, inputs, onEnd)`
(`lab/lib/engine`). It prints `status`, `stuck`, `metrics.pickedLines`, `watch.g1`, the open stall episodes, every
picker's phase, position and `blockedReason`, and the top wait edges.

`probe.js` (`node probe.js <east> <seed> <t1> <t2> ...`) builds the same `World` and steps it with `w.step()`. At each
time it prints, for every picker: phase, position, `blockedReason`, the next waypoints, `traffic.agentAisle` and
`agentQueuedAisle`; and for every aisle, its pickers, mode and queue.

`probe2.js` wraps `sim.traffic.walk` after stepping to t, and logs what it returns for the named pickers.

`probe3.js` (`node probe3.js <east> <seed> [shift]`) prints `traffic.classify(bench.x, io.z).kind` for each bench. With
a shift it moves every bench within 1.6 m of `rcX` west by `shift` metres, runs the hour, and prints whether there was
a gridlock and who stalled.

`scale.js` (`node scale.js <pickers> <seed> <hours>`, `WMS_ROOT` = a checkout) builds the sim as
`scripts/test_liveness.js` `runOne` does: RANDOM, realism on with the seed, 4 pack stations, 2 trucks. It steps with the
full watch `createMovementWatch({ gridlockSec: 600, silentSec: 3, checkLocks: true, checkForkliftGap: true,
checkPlaces: true })`, takes `process.cpuUsage()` around the step loop only, and lists the findings with the same codes
as `test_liveness.js`. With `DIGEST=1` it also prints `stateDigest(sim).all` (`scripts/research/sim_clone`). With
`EP=1` it prints the stall episodes and each picker's `traffic.stagingSpot(p.index)`. The copy with lifted caps
differs from HEAD in exactly the four lines named in section 3.

The 1-bay check: `racksForGrid(sim.traffic).length`, from `src/core/sim/movement/rackClearance`, on a lab `World`
built with `layout: { eastBays: 1 }` (0 racks), against 2 and 6 bays (25 racks each).

`strict.js` (`node strict.js <eastBays|6 for the CAD> <seed>`) replaces the `createMovementWatch` export before
`lab/lib/engine` is loaded, so the lab `World` runs under the watch of `test_liveness.js`. It prints the same finding
codes.

Counterfactual copies of `c472738`, each made with `tar` from the extracted tree plus a `node_modules` junction:
- bench shift: `probe3.js <east> <seed> 2` on the unchanged copy;
- A: old `routeStep.js:658` (the final `result.nx = …` clamp) replaced by a comment;
- B: old `rackClearance.js:146`, first line of `corridorSafeXBounds`, made to `return { minX: -Infinity, maxX: Infinity }`;
- C: B, plus `&& false` added to the condition of old `routeStep.js:628`
  (`} else if (!queue && cur.kind === "corridor" && dest.kind === "corridor") {`).

Remove the junctions with `cmd //c rmdir <dir>\node_modules` before deleting a scratch copy; `rm -rf` may follow them
into the worktree.
