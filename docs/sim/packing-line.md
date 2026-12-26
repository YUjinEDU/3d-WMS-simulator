# Packing flow: line

`packFlow: "line"`, fixed at `WarehouseSim.reset()`. The third flow beside `direct` and `handled` (`packing-flow.md`), which
stay as they are. Packers keep to their benches, a take-away line carries the cartons to one build area, dock workers fill
cages and pallets there and take them to the dock, and trucks drive in and out over the yard.

**What this is and is not.** The CAD plan of the dataset has no packing area: it shows racks, three dock doors and the hall.
The packing layouts of this project, the earlier ones too, are therefore an illustrative design of our own. In `handled`
packers carry their cartons 45-60 m to the bays. The sources below agree that this is waste to be designed away, at
grade B/C, so that is what this flow does. It is not a copy of a real site, and no measured site of 2-8 packers was found.

Grades: **A** measured, peer reviewed or official; **B** textbook, thesis, industry guide; **C** vendor, blog, or our own
inference. The coordinates and all sizes without a source are ours (C).

Code: `src/core/sim/subsystems/line.js` (belt, packers), `dockWork.js` (build area, dock workers, jack, lanes),
`yardTrucks.js` (trucks). Test: `scripts/test_packing_line.js`. Yard: `yard-and-dock.md`.

## Layout

Metres, x east, z south, as everywhere in the sim. The east wall is at x 42.05, the forklift highway at x 30.85, the
forklift strip south of the packing area at z 10.87.

| What | Where |
|---|---|
| Benches | one row, z 5.97. Up to 4: x 6.07, 10.87, 16.27, 21.47 as before. 5 or 6: x 6.07 + 3.05 n |
| Packers | at the bench z 6.67. Behind them there is room for two abreast: past the benches z 7.03, beside the line z 7.43. Pickers unload on the north side, z 4.52, as before |
| Take-away line | z 7.97, 0.6 wide (7.67-8.27), x 5.65 to 26.3, 0.75 high, runs east |
| Build area | four places in a column at x 28.15: cage C1 z 5.2, cage C2 z 6.1, pallet P1 z 7.2, pallet P2 z 8.5 |
| Builder's floor | x 26.5-27.4, between the end of the line and the column. The way round the column goes north of it, z 4.4 |
| Trunk to the dock | x 33.45, east of the highway |
| Lanes, door B (z -14.01) | two of 4 pallets: x 38.5 - 1.2 n, z door -2.45 and door +2.45 |
| Lanes, door C (z -7.74) | two of 5 cages: x 38.5 - 0.95 n, z door -2.45 and door +2.45 |
| Pallet jack parks at | load centre x 34.8, z 7.2, forks west |

The lanes take the floor from 3 m to 8 m off the wall. Between the two lanes of a door 3.8 m stay free: the way into the
truck. The places and the trunk keep clear of the circles in which a forklift turns on the highway (about 2 m; at z 10.87
into its strip, and at every aisle). With either nearer, a forklift and the jack waited for each other for good. The sketch, not to scale:

```
 z  4.5   pickers unload  ->                          way round  <- - - - - - - - ->
    5.2                                                      C1 |           |
    6.0   [bench 1] [bench 2] [bench 3] [bench 4]            C2 |  highway  | trunk
    7.2    packer    packer    packer    packer              P1 |  x 30.85  | x 33.45  [jack]
    8.0   =========== line, 0.5 m/s ==================> o    P2 |           |
   10.9   ------------- forklift strip -------------------------+
```

**No more than 6 stations.** A bench without the place for finished cartons takes x -1.78 to +1.2 m, so 3.05 m is the
least pitch. The sixth ends at x 22.5. A seventh (to 25.6) and an eighth (to 28.6) would stand where the line queues, the
builder walks and the containers stand. A request for more is clamped to 6 and logged (`line.stations_clamped`). The pitch
is fixed at `reset()`: a run that starts with 4 or fewer cannot go above 4 later, or benches would have to move.

**Pickers keep out.** Benches, the packers' way behind them and the line are one block for a picker with a trolley
(`rackClearance.tableBlocks`): it goes round the west end, never through. Who waits for a bench stands west of the block, the
first two places beside the start of the line. Before 2026-12-26 a picker on its way home walked in behind the benches (17 min
in one run), and who pulled its trolley into the first place could not get all the way in: 11 of 207 runs.

**The line stands 1.0 m behind the benches**: bench edge z 6.67, line edge z 7.67. That is a little further south than
first planned (z 7.3), so that a packer can pass behind another who works. It stands on the floor at working height, 0.75 m
(hands between 65 and 120 cm: [CCOHS](https://www.ccohs.ca/oshanswers/ergonomics/conveyor_ergonomics.html), A). A belt at
ankle height would add a bend to every carton (+2.2 s, Weiblen, B).

**Lanes of door B hold 8, a wing-body truck 16.** So the lanes do not hold a truck load of pallets. When they are full the
truck is called before its time, and while it is loaded the dock worker keeps bringing what is ready. In five runs of 4 h with
6-8 pickers 1-13 pallets left at a time, 5 in the median. For cages the lanes hold one truck load (10); 1-4 left at a time.

## Process

1. **Unload.** Pickers get a table and unload pair by pair, as in `handled`.
2. **Pack.** The packer takes the pairs of one job from the shelf and packs in the steps of `handled`. An order whose pairs
   stand on the packer's own shelf comes first; after 3 min anybody takes it and walks to that shelf behind the benches (C).
3. **Onto the line.** The packer turns round, slides the carton onto the line and is back at the bench. A carton needs a gap: its own
   length and 0.1 m on both sides, counting what arrives meanwhile. Without one the packer waits (`put`, "line full").
4. **Line.** Cartons keep their order. The first stops at the end, the others close up behind it.
5. **Build.** The dock worker takes the first carton off the end, scans it, and puts it in the open cage (parcels) or on
   the open pallet (store). A full container is closed: a cage is strapped, a pallet gets its film on the turntable it stands on.
   The worker only starts the film. There are two places per channel: one fills while the other is closed, filmed or taken away.
6. **To the lane.** Cages are pushed, one at a time; pallets go with the electric pallet jack. Both wait for a forklift at the
   highway, and forklifts stop for whoever is on it.
7. **Truck.** When it comes through the gate, the part-full containers of its channel are closed, once, so that they are ready
   when it stands at the door with its papers done. Everything closed is loaded from the lane, front first. It leaves when nothing closed is left, or when it is full. What is packed later waits for the next.
8. **Ship.** An order ships when the truck with its last carton leaves the dock.

**Who.** One dock worker with up to 4 stations, two with more: one builds, one moves. A lone worker decides by what is
most urgent: 8 cartons standing on the line (12 when it is away from the build area), until there are 2 again; then the truck at the
dock, full containers, and the next carton. With nothing to do it stands at the end of the line.

**People and vehicles.** Behind the benches packers keep to the bench side; who goes east makes room on the side of the line
for who comes the other way. Nobody walks into anybody; when two cannot get past each other for 12 s they brush past. A cage or
the jack drives straight or turns on the spot, with who moves it as one rigid shape, and stops before it would touch a
person or a forklift. When a forklift stands before it waiting for the rig, the rig goes back 2 m and lets it turn.

**Doors.** A inbound only, B store pallets, C parcel cages, the nearest to packing. One role per door
([Buijs et al.](https://doi.org/10.1111/jbl.12135), A); staging in front of the door that ships it
([Bartholdi & Gue](https://pubsonline.informs.org/doi/10.1287/trsc.1030.0077), A). There is no overflow lot.

**Trucks** drive in and out on the ways of `src/core/sim/yard/site.js`, one at a time over the yard:
called, driving in, docked (brakes, papers), loading or unloading, closing, waiting for the yard, driving out. Inbound comes when stock
is ordered, as before, but now takes minutes to arrive. Store and parcel trucks keep their timetable (B every 45 min from 25 min, C every 40 min from
20 min), with a drawn deviation, and are skipped when there is nothing to take. At the cut-off, when the truck is at the gate, what is begun for its
door is closed as a part load. When every place of the lanes is full before that time, an extra truck comes (`truck.early`): it takes
full cages or pallets only, and the scheduled one still comes. The lanes of B hold 8 pallets, half a truck; the rest is loaded as it is wrapped.

## Numbers

| Step | Value | Source |
|---|---|---|
| Carton onto the line | 3.2 s small, 4.5 s big | [Weiblen, KIT 2014](https://publikationen.bibliothek.kit.edu/1000040086/3113096), B |
| Packer stays at the bench | - | the same, B; [IndustryWeek/TBM](https://www.industryweek.com/operations/continuous-improvement/article/21958304/lean-distribution-shaping-up-to-ship-out), B; [Åberg, Lund 2019](https://lup.lub.lu.se/student-papers/record/8996438/file/8996439.pdf), B |
| No put wall at this size | - | the trolley already sorts by order; only vendor thresholds found, C |
| Line speed, gap | 0.5 m/s, 0.1 m | C |
| Carton length on the line | 0.36 m parcel, 0.60 m store | the drawn cartons, C |
| Scan and place | 3 s parcel, 5 s store | as in `handled`, C |
| Strap a cage | 5 s | C |
| Start the film | 6 s | C |
| Film on a turntable | 90 s full, less for a part-full one, drawn | [60-90 s](https://robopacusa.com/differences-between-manual-semiautomatic-stretch-wrappers/), C |
| A new empty at a place | 10 s | C |
| Cage | parcels by `parcelCageCapacity` | as before |
| Pallet | 8 store cartons (`CARTONS_PER_PALLET`) | as before |
| Pushing a cage | 1.0 m/s, one at a time | no faster than walking, push rather than pull: [HSE](https://www.hse.gov.uk/Food/safety-hazards/roll-cages-wheeled-racks.htm), B |
| Pallet jack | 1.3 m/s, 3 s to lift or set down | as in `handled`, C |
| One pallet from the lane into the truck and back | comes out at 48 s; from the build area to the lane 75 s | [Burdzik](https://doi.org/10.7307/ptt.v26i4.1356) 70 s, [Runyan](https://doi.org/10.22004/ag.econ.27327) 79 s, A, over longer ways |
| Pallets per truck | 16 wing body 11 t, 10 box 5 t | [Baechaking](https://www.baechaking.com/), C |
| Docking and papers, closing | 45 s each | C |
| Arrival against the timetable | 10% early, 80% within 2 min, 10% late | shares: [Carlan et al.](https://doi.org/10.1016/j.rtbm.2022.100790), A; minutes scaled to the compressed clock, C |

## State for the renderer

All of it is read-only for the renderer. `sim.line` is `undefined` in the other flows. Angles are `rotation.y`: a person or a
rig with `heading` h looks along (cos h, -sin h). Every body that moves keeps `prevX`, `prevZ`, `prevHeading` of the last tick.

```
sim.line = {
  belt: { x0, x1, z, width, y, speed, gap, travel,    // travel: m run so far, for the rollers
          items: [{ carton, x, prevX, len }] },       // [0] is nearest the end; x is the middle of the carton
  places: [{ id: "C1", kind: "CAGE", channel: "ecom", x, z, phase, phaseAt, phaseSec, container }, C2, P1, P2],
      // phase: "open" | "full" | "closing" | "film" | "ready" | "empty"; container: null only while "empty"
      // progress of "closing", "film", "empty": (sim.simTime - phaseAt) / phaseSec
  lanes: { B: [{ x, z, side, container }], C: [...] },  // B 8, C 10; side -1 north, 1 south; [0] of a side is nearest the door
  jack: { id: "JACK-1", x, z, heading, prevX, prevZ, prevHeading, up, load },
      // x, z: middle of the load on its forks; the body is behind it, at -heading; load: container | null
  workers: [{ id: "DW1", x, z, heading, prevX, prevZ, prevHeading, stride, prevStride, phase, job, carton, rig, timer, ... }],
      // carton: in the hands | null; rig: null | sim.line.jack | { kind: "CAGE", x, z, heading, prev..., load }
      // phase: "idle" | "walk" | "take" | "put" | "close" | "drive" | "lift"
      // job: "build" | "close" | "move" | "load" | "home" (the jack back to its place) | "rest" (to the end of the line) | null
      // place: index into places, bay: "B" | "C" | null, slot: index into lanes[bay]: what the job is about
      // stood, blocker: how long it has been standing, and for whom
  yard: { busy, until, queue },                       // id of the truck that drives, until when, and who waits for the way
  mostStations,                                       // 4 or 6: setPackStationCount goes no higher in this run
}
container = { id, kind: "CAGE" | "PALLET", cartons: [...], enteredAt }
```

Packers: `sim.packStations[i].packer` as in `handled` (`x z heading stride phase timer path`), with the new phase `put`;
`packStations[i].outgoing` holds the finished carton until it is on the line. Dimension of a cage 0.8 x 0.7 m, of a pallet 1.1 x 1.1 m (T-11; `FLOOR.PALLET` in `packingView.js` has the 1.0 x 1.2 m of the
other flows, which would overlap by 8 cm in the truck). `packer.waiting === "line"` while a packer waits for a gap.

`outboundView(sim)` and `packingView(sim)` (`src/core/session/packingView.js`) list containers, people and the jack in the same form
as in `handled`; a person's `bay` is there the id of the dock worker. `packerText.js` has the words for it: `packerWork`, `dockWork`, `truckPhase`.

Trucks: `sim.inboundTruck` (door A), `sim.outbound.bayB.truck`, `sim.outbound.bayC.truck`; `sim.outbound.bayA.truck` never comes.
Besides their old fields they have

```
{ kind: "container" | "wing11" | "box5", door: 0 | 1 | 2,    // door: index into site.doors
  phase: "away" | "called" | "in" | "docked" | "work" | "closing" | "leaving" | "out",
  phaseAt, phaseSec,                                          // sim time it began, and how long it takes (0: open end)
  dueAt, late, early,                                         // when it is expected; early: an extra truck, the lanes were full
  onBoard }                                                   // containers in it, also on the way out
```

The pose is not in the state: in `in` it is `driveIn(site, kind, door).pose(simTime - phaseAt)`, in `out` `driveOut(...)`, from `docked` to
`leaving` it is `driveOut(...).pose(0)`; `away` and `called` it is not to be seen. `site = buildSite(sim.bounds, sim.doorZs)`.
Container i of `truck.load.containers` stands at place i of the bed (`slotLocal(i)` of `assets/trucks.js`). While the jack or a
cage is on its way in, it stands on the bed itself. `truck.state` and `truck.x` keep their old meaning (`away docking loading/unloading departing`).

The floor has to be cleared of drawn props that stand in the way in this flow: the supervisor's stand at the south-east corner of the
packing area, the overflow staging south of door C, and whatever stands on x 32.5-37.2, z -8 to 8.5.

## What is counted

`unitLedger` has four more stages in this flow, beside `packedAtStation`: `takeAwayLine`, `buildArea`, `dockLanes`, `dockMoving` (in the hands of
a dock worker, on the jack, in a cage on its way). `orderTrace` names the same places. `getKpis().line`, only in this flow:
`packerWalkPct`, `lineWaitSec` (packers waiting for a gap), `dockWorkers`, `dockBusyPct`, `dockWalkPct`, `mostOnLine`, `cartonsPut`, `cartonsOnLine`,
`openCartons`, `cagesInLaneC`, `cagesLoaded`, `truckMovements`. The other KPIs keep their meaning; an order still ships when its last carton leaves the door.

Draws: arrivals of trucks come from the stream `yard.arrival`, one event per scheduled pickup or order; the film uses `outbound.wrap` as before.

## Against `handled`

An engineering comparison of the simulator on development seeds. It is not a study result, and says nothing about a real site.
`node scripts/compare_packing_flows.js`: seeds 11001-11008, 4 h, 6 pickers, RANDOM, 2 forklifts, mean over the seeds. The
middle column has as many people as `line`.

| | handled, 4 packers | handled, 5 packers | line, 4 packers + 1 dock worker |
|---|---:|---:|---:|
| pairs picked | 1433 | 1435 | 1433 |
| cartons packed | 325 | 324 | 322 |
| orders shipped | 161 | 164 | 157 |
| trucks out | 36.6 | 36.4 | 11.0 |
| pairs taken in at door A | 3 | 3 | 3 |
| packers walking, h | 4.15 | 5.24 | 1.20 |
| share of the packers' time, % | 26.0 | 26.2 | 7.5 |
| packers and dock worker on foot or with a rig, h | 4.15 | 5.24 | 3.08 |
| packers walked, km | 15.21 | 19.13 | 3.82 |
| waited for a gap on the line, min | 0.0 | 0.0 | 10.6 |
| dock worker busy, % | – | – | 62 |
| parcel: packed to aboard, median min | 9.0 | 8.4 | 21.3 |
| pallet: packed to aboard, median min | 10.3 | 10.2 | 26.8 |
| parcel: packed to departure, median min | 9.3 | 8.7 | 22.4 |
| pallet: packed to departure, median min | 11.0 | 11.2 | 30.1 |
| one pallet from the build area to its lane, s | – | – | 75 |
| one pallet from the lane into the truck, there and back, s | – | – | 48 |
| people in each other > 5 cm, s | 22.6 | 105.9 | 3.7 |
| in a forklift, s | 0.0 | 0.0 | 0.0 |
| in a trolley, s | 0.0 | 1.9 | 0.0 |
| in a rack, s | 0.0 | 0.0 | 0.0 |

- Packers walk a quarter of their time in `handled` and 7.5% here. With the dock worker counted in, walking falls from 5.2 to
  3.1 h for the same five people. In `handled` nobody is modelled who drives the jack or pushes cages, so its real total is higher.
- What is picked and packed does not change: packing is not the bottleneck of these runs.
- Slightly fewer orders have shipped at the end of the 4 h, and a carton waits more than twice as long for its truck. The likely
  reason is the timetable (no run separates it from the line): in `handled` a truck comes for every full cage and pallet (36 in 4 h, each there in seconds). Here
  they come at their time (11) and need minutes to drive in and be cleared.
- The lone dock worker is the first to run out: 62% busy here, 70-79% with 8 pickers and 4 stations, where
  packers then waited up to 31 min in all for the line (3% of their time). With two workers each is 15-39% busy.
- Trucks at door A now take 3-5 min from the order to the first pallet, up to 10 when late, instead of seconds. These runs take in too little (3 pairs with RANDOM, about
  60 with CLASS-BASED) to say what that does to picking.

## Known limits

- Two packers still brush past each other: up to 45 s in 4 h for all packers together (5-6 stations), mostly shoulders under 10 cm.
  At most they are 33 cm inside each other, and that is one walking through the other: it happens when two have stood in each other's way for 12 s.
- A dock worker who carries a carton is alone at the build area; two workers never build at once, however long the queue.
- Cages are loaded one at a time by hand, and nobody has breaks, as elsewhere in the simulator.
