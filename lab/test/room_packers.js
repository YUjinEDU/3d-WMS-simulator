"use strict";
// A packer more must never cost the pickers walking (two-rooms.md, "the waiting places"; coordinator, 2026-12-27). The same day,
// the same room and the same pickers with 1 to 8 packers, built as `people` builds the job: the metres the pickers walk per
// trip may grow only by the way to a table further out, and the finish may not get later beyond the runs' own noise.
//   - The bound, from the floor's own numbers and the tables actually used: each time a picker stands at the unload place of
//     table k, its trip may walk what the way to table k and back to its own waiting place costs more than the way to the
//     first table (as picking.js leads it), the waiting places taken from the floor with one packer. The metres a trip may
//     grow by that, over the run, + 0.6 m of lanes; a waiting place that moves with the staffing walks more and fails.
//   - The finish with n packers may be later than the earliest with fewer by at most the margin of decision 4, 5 min or 2 %
//     (the mean over the seeds): a packer more changes who packs what (stations), and that moves the finish by a few minutes.
// Before the fix (waiting places beyond the staffed tables) every trip of every picker walked 3.6 m more per pair of
// packers, the first table's too, and 8 packers finished later than 3 in every room of long_orders.
// Usage: node lab/test/room_packers.js [--quiet]. Exit 1 when a bound does not hold. About 40 runs, one process.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { fillRoom, productsWarehouse } = require("../lib/roomFill");
const { open } = require("../lib/question");
const { freeze } = require("../lib/spec");
const E = require("../lib/engine");
const { polylineLength } = require("../../src/core/footwear/routing");
const { buildBlockLayout } = require("../../src/core/sim/blockLayout");
const { ToteGrid } = require("../../src/core/sim/movement/toteGrid");

const quiet = process.argv.includes("--quiet");
const root = path.resolve(__dirname, "../..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "room-packers-"));
const FILE = "people/long_orders.csv", ROOM = { aisles: 6, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 1, productsPerShelf: 5 }, PICKERS = 6, SEEDS = [11001, 11002, 11003];
const NOISE_MIN = 5, NOISE_SHARE = 0.02;

// ---------- the bound, from the floor ----------
function legs(t, io, table, place) {
  const spot = { x: table.x - 0.9, z: table.z }, dx = Math.abs(spot.x - io.x), dz = Math.abs(spot.z - io.z);
  return (dx - 1.6) + Math.hypot(1.6, dz) + polylineLength([spot, ...t.stagingReturnWaypoints(place, spot.x, spot.z)]);
}
// extra[k][p]: what a trip of picker p to table k walks more than to the first table, from p's waiting place on the floor with one packer.
const floorOf = (k) => buildBlockLayout({ aisles: ROOM.aisles, bays: 6, aisleWidth: ROOM.aisleWidthM, levels: 1, tables: k }, [], {}).layout;
const L1 = floorOf(1), grid1 = new ToteGrid(L1), TABLES = floorOf(8).floor.tables;
grid1.packTables = TABLES;
const EXTRA = TABLES.map((tb) => Array.from({ length: PICKERS }, (_, p) => legs(grid1, L1.floor.io, tb, p) - legs(grid1, L1.floor.io, TABLES[0], p)));
const SPOTS = TABLES.map((tb) => ({ x: tb.x - 0.9, z: tb.z }));

// ---------- the runs ----------
let walked = 0, last = null, allowed = 0, at = null;
const step0 = E.World.prototype.step;
E.World.prototype.step = function () {
  const ps = this.sim.pickers;
  if (!last) last = ps.map((p) => [p.x, p.z]);
  step0.call(this);
  if (!at) at = ps.map(() => -1);
  ps.forEach((p, i) => {
    walked += Math.hypot(p.x - last[i][0], p.z - last[i][1]); last[i] = [p.x, p.z];
    const k = SPOTS.findIndex((s) => Math.hypot(p.x - s.x, p.z - s.z) < 0.05); // standing at table k's unload place
    if (k >= 0 && k !== at[i]) allowed += EXTRA[k][i % PICKERS];
    at[i] = k;
  });
};
const text = fs.readFileSync(path.join(root, "lab/samples", FILE), "utf8");
const q = open({ text, encoding: null }, {}, productsWarehouse(text)), day = q.forDay(q.asks[0]);
const fill = fillRoom(ROOM, text, { day: day.day ? day.day.used : null, places: { rule: "scattered", seed: 1 } });
fs.writeFileSync(path.join(tmp, "day.csv"), day.text);
function run(packers, seed) {
  const base = q.base("day.csv", day, { packers });
  const { job, inputs } = freeze({ ...base, pickers: PICKERS, packers, seed, layout: fill.layout }, tmp);
  walked = 0; last = null; allowed = 0; at = null;
  let trips = 0;
  const rec = E.runJob(job, inputs, (w) => { trips = w.sim.completedTrips; });
  return { finished: rec.finished, status: rec.status, finish: rec.metrics.finishedAtMin, trips, perTrip: walked / Math.max(1, trips), allowedPerTrip: allowed / Math.max(1, trips) };
}

const fails = [], rows = [];
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
for (let n = 1; n <= 8; n++) {
  const r = SEEDS.map((seed) => run(n, seed));
  if (r.some((x) => x.status !== "ok" || !x.finished)) fails.push(`${n} packers: a run is ${r.map((x) => x.status + (x.finished ? "" : " unfinished")).join(", ")}`);
  rows.push({ n, finish: mean(r.map((x) => x.finish)), perTrip: mean(r.map((x) => x.perTrip)), trips: mean(r.map((x) => x.trips)), bound: mean(r.map((x) => x.allowedPerTrip)) });
}
const one = rows[0];
for (const x of rows) {
  const grew = x.perTrip - one.perTrip, best = Math.min(...rows.filter((y) => y.n < x.n).map((y) => y.finish));
  if (grew > x.bound - one.bound + 0.6) fails.push(`${x.n} packers: the pickers walk ${grew.toFixed(2)} m a trip more than with 1, more than the tables they unloaded at allow (${(x.bound - one.bound).toFixed(2)} m, + 0.6 m of lanes)`);
  const noise = Math.max(NOISE_MIN, NOISE_SHARE * best);
  if (x.n > 1 && x.finish > best + noise) fails.push(`${x.n} packers: the last order is packed at ${x.finish.toFixed(1)} min, later than ${best.toFixed(1)} with fewer packers (margin ${noise.toFixed(1)} min)`);
  if (!quiet) console.log(`${x.n} packers: finish ${x.finish.toFixed(1)} min, ${x.perTrip.toFixed(2)} m a trip (${x.trips.toFixed(0)} trips; ${(x.perTrip - one.perTrip >= 0 ? "+" : "") + (x.perTrip - one.perTrip).toFixed(2)} m against 1 packer, the tables used allow ${(x.bound - one.bound >= 0 ? "+" : "") + (x.bound - one.bound).toFixed(2)} m)`);
}
fs.rmSync(tmp, { recursive: true, force: true });
for (const f of fails) console.log("FAIL " + f);
console.log(fails.length ? `room_packers: ${fails.length} failed` : `room_packers: a packer more costs the pickers no walking beyond the tables they unload at, and no time (${FILE}, ${PICKERS} pickers, 1 to 8 packers, ${SEEDS.length} seeds)`);
process.exitCode = fails.length ? 1 : 0;
