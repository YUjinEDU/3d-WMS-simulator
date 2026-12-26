# Layout study: what stands between this engine and "any rectangular warehouse"

Read-only study, 2026-12-27, for the Layout stream of [`../product.md`](../product.md) (version 1, point 3). Nothing
under `src/`, `lab/` or `scripts/` was changed. Every experiment ran from a scratch folder outside the repository; the
scripts are in the appendix so they can be repeated.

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
| `footwear/building.js:130`, `FootwearSimulator.js:95, 184` | 3 doors in the scene and the camera presets | 1 door gives NaN cameras (inferred) | R |

**What follows from the table.** Group A is the core of the work: one rule (three x values) is used in about 15 files.
Groups B and F hang off it: packing, docks and yard sit where they are because the east block is short. Group C is a
modelling decision. Group E is cheap to lift, but see section 3: lifting it is not enough.

## 2. The known fault: 2 to 4 east bays

### What was claimed

`lab/lib/layout.js:8` (commit `8e50a2a`, 2026-12-25): "2, 3 and 4 east bays were tried with 6 pickers: they got stuck on
both seeds. Why was not investigated." The lab's `layout` tool tests a layout with 1 simulated hour, 6 pickers, seeds 1
and 2 (`lab/tools/floor.js:21`), judged by `movementWatch` with `gridlockSec: 600`.

### Measured: the fault is real at `8e50a2a` and gone since `a93fba0`

The range check was bypassed in memory (appendix A, `patch.js`). The same test (1 h, 6 pickers, seeds 1 and 2), lab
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

HEAD was then pushed further: east bays 2, 3 and 4 × seeds 1–6 × 6 pickers, and seeds 1–3 × 8 pickers, 1 h each:
**30 of 30 runs ok** under the lab's watch (no gridlock, nobody stalled at the end). The 4.5–7 s CPU per run is about the
same as the original layout.

### Root cause (old code), with evidence

**Who waits for whom (east bays 3, seed 1, `c472738`).** P2 stops making route progress at t = 342 s, phase `travel`,
**with an empty wait reason** for the rest of the hour. It stands at (2.73, 2.9) on the centre corridor, headed for
(10.86, 2.97), which is the approach point of bench 2 on the I/O row. P4 stops at t = 699 s in `queue_unload` at
(11.33, 4.22), heading for bench 2's drop point (10.86, 4.22). Every other picker then queues behind them: P5 "yield to
P2", P1 "queued behind P5", P3 "yield to P2". With nobody moving for 600 s, the watch declares G1 at 2679 s. Seed 2
shows the same picture: P2 first, then P5 "yield to P2".

**The motion step refuses silently.** `routeStep` returns `travel > 0` but `nx === x`, with no `limiter` and no
`stoppedBehind`, tick after tick (appendix A, `probe2.js`).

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

**2 bays: the same rule on other floor.** At 2 bays rcX = 8.09, and no bench lies in its strip, but the staging floor
does. At t = 3590 (seed 1) P5 stands at (7.58, 11.43), phase `travel`, on its way west to the centre corridor at
(1.86, 11.47). Both points classify as corridor, so it is clamped to the east band (`minX` = 7.58). P2 and P6 are
`to_staging` at x = 7.58 and 8.36. This was read off the dump, not checked with a counterfactual.

### Why HEAD no longer sticks, and what remains

The movement rebuild `a93fba0` removed the final x-clamp: `corridorSafeXBounds` no longer exists at HEAD (grep). Bisect:
`c472738` gridlocks and `a93fba0` does not, with identical seeds and lines picked equal to HEAD (412 and 334).

**What remains (read, HEAD):** the strip classification (`TrafficGrid.js:236-240`) and the benches fixed to the zone
are both unchanged. At 3 or 4 east bays a bench approach point is still a "corridor" cell to every rule that asks
`classify(...).kind`. That covers cell locks, the aisle lock, give-way waiting places, overtaking, and the forklift
mouth rules. The fault is no longer *reproducible*; the mismatch that caused it is still there.

### Special case or general weakness?

**General.** The old fault is one instance of a pattern that other layouts will hit:

- **Place is decided by x alone.** Corridors, the two blocks and the aisle rows are bands of x (and one `rightMaxZ`).
  They are not regions on a floor plan.
- **Anchors are fixed offsets from I/O and the hall.** Benches, staging, the belt, the dock lanes and the yard are
  placed this way, not from the racks they must keep clear of.

Any user layout in which an anchor lands in a band that belongs to something else will mis-classify. Examples: a short
east block, packing beside a corridor, or a corridor near the hall wall. The silent clamp turned that into a hard stop;
at HEAD it shows up as wrong rule choices instead, which a 1 h × 2 seed test is less likely to catch. The lab range
(`eastBays` from 5) could be lowered to 2 on the evidence of the 30 runs. I recommend doing that only together with
the classification fix in step 1 of the plan below, because the test that found the fault is weak.

**Stale text (follow-ups, not edited here):** `docs/product.md` ("Known fault to explain first") and `lab/README.md`
(Layout paragraph) still call the fault open. So do the comment at `lab/lib/layout.js:8` and the refusal test
`lab/test/test_lab.js:144`, which uses `eastBays: 2` as its example of a refused value.

## Appendix A. Scratch scripts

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
