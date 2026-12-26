# Layout study: what stands between this engine and "any rectangular warehouse"

Read-only study, 2026-12-27, for the Layout stream of [`../product.md`](../product.md) (version 1, point 3). Nothing
under `src/`, `lab/` or `scripts/` was changed. Every experiment ran from a scratch folder outside the repository; the
scripts are in the appendix so they can be repeated.

**Measured** means a simulator run whose command is given. **Read** means read in the code at HEAD `a4d324e` with file
and line. **Inferred** means a conclusion from reading that no run has checked.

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
