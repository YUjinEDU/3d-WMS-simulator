"use strict";
// The pace against the engine: a visitor's lines an hour, turned into the engine's seconds a pick by lab/lib/pace.js from
// the count alone, must come back from the engine within 5 % (docs/design/pace.md section 2). 3 files x 3 rooms x 2
// carriers, each asking one of 50, 75 and 100 lines an hour in turn (the usual shelf picking, docs/data/pick-rates.md),
// one picker, the job as `people` builds it but every wave released at once, the picker's own speed pinned to 1 (a crew's
// spread averages out; one picker's draw would not). The count's trips must be the engine's within TRIPS (the waves close a
// few more: two-rooms.md, "waves"). A pace the room does not allow must be refused; the nearest it allows is asked instead.
// The hour is the hour of picking: the picker's time minus breaks (timeSplit without breakTime), as the form asks it.
// Usage: node lab/test/room_pace.js [--quiet]. One process, about 90 s. Exit 1 when a run misses.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { fillRoom, productsWarehouse } = require("../lib/roomFill");
const { open } = require("../lib/question");
const { freeze } = require("../lib/spec");
const E = require("../lib/engine");
const pace = require("../lib/pace");
const { buildDefaultParams } = require("../../src/core/sim/parameters");

const quiet = process.argv.includes("--quiet");
const root = path.resolve(__dirname, "../..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "room-pace-"));
const TOLERANCE = 0.05, TRIPS = 0.03;
const FILES = ["people/morning_peak.csv", "people/long_orders.csv", "people/single_lines.csv"];
const ROOMS = [
  { aisles: 6, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 1, productsPerShelf: 6 },  // a small shop, one shelf
  { aisles: 10, aisleLengthM: 12, aisleWidthM: 1.5, levels: 3, productsPerShelf: 4 }, // the widest walk here
  { aisles: 4, aisleLengthM: 4.8, aisleWidthM: 2.4, levels: 5, productsPerShelf: 6 }, // short aisles, tall shelves
];
const CARRIES = [4, 24]; // a tote, a cart
const ASKED = [50, 75, 100];

// One picker at the engine's mean speed: the factors drawn at the start are set to 1 before the first tick.
const step0 = E.World.prototype.step;
E.World.prototype.step = function (...a) {
  if (!this.paceFixed) { this.paceFixed = true; for (const p of this.sim.pickers) { p.pickFactor = 1; p.walkFactor = 1; } }
  return step0.apply(this, a);
};

function run(file, room, carry, asked) {
  const text = fs.readFileSync(path.join(root, "lab/samples", file), "utf8");
  const q = open({ text, encoding: null }, {}, productsWarehouse(text)), day = q.forDay(q.asks[0]);
  const fill = fillRoom(room, text, { day: day.day ? day.day.used : null, places: { rule: "scattered", seed: 1 }, start: q.start, cutoff: q.cutoff, toteUnits: carry });
  const name = path.basename(file);
  fs.writeFileSync(path.join(tmp, name), day.text);
  const base = q.base(name, day, { packers: 2 });
  const rules = { ...base.rules, tripUnits: carry };
  const parts = pace.paceParts(fill.day, fill.count, { ...buildDefaultParams(), ...rules });
  const bounds = pace.paceBounds(parts), inside = asked >= bounds.lo && asked <= bounds.hi;
  if ((pace.pickSecFor(parts, asked) === null) === inside) return { fail: `${asked} lines an hour: refused ${!inside}, the room allows ${bounds.lo.toFixed(1)} to ${bounds.hi.toFixed(1)}` };
  const refused = inside ? null : asked;
  if (!inside) asked = asked > bounds.hi ? bounds.hi * 0.98 : bounds.lo * 1.02; // the nearest pace this room allows
  const pickSec = pace.pickSecFor(parts, asked);
  const { job, inputs } = freeze({ ...base, release: { mode: "asap" }, pickers: 1, packers: 2, hours: 24, seed: 11001, stopWhenDone: true, layout: fill.layout, rules: { ...rules, pickSec } }, tmp);
  let split = null, trips = 0;
  const rec = E.runJob(job, inputs, (w) => { split = { ...w.sim.timeSplit }; trips = w.sim.dispatchLog.length; });
  const busy = Object.entries(split).filter(([k]) => k !== "breakTime").reduce((s, [, v]) => s + v, 0);
  const rows = rec.orders.summary.rows, got = rows / (busy / 3600);
  const out = { pickSec, asked, refused, got, trips, countTrips: parts.trips, err: got / asked - 1 };
  if (rows !== parts.lines) out.fail = `the engine picked ${rows} lines, the count has ${parts.lines}`;
  else if (Math.abs(trips / parts.trips - 1) > TRIPS) out.fail = `the engine made ${trips} trips, the count ${parts.trips}`;
  else if (Math.abs(out.err) > TOLERANCE) out.fail = `asked ${asked}, came back ${got.toFixed(1)} lines an hour`;
  return out;
}

const fails = [];
let n = 0;
for (const file of FILES) for (const room of ROOMS) for (const carry of CARRIES) {
  const asked = ASKED[n++ % ASKED.length], label = `${path.basename(file)} ${room.aisles}x${room.aisleLengthM} m ${room.levels} shelves, carry ${carry}, asked ${asked}`;
  const r = run(file, room, carry, asked);
  if (r.fail) { fails.push(`${label}: ${r.fail}`); console.log(`FAIL ${label}: ${r.fail}`); continue; }
  if (!quiet) console.log(`ok   ${label}${r.refused ? ` (refused; asked ${r.asked.toFixed(1)}, the nearest allowed)` : ""}: ${r.pickSec.toFixed(1)} s a pick, came back ${r.got.toFixed(1)} (${r.err >= 0 ? "+" : ""}${(r.err * 100).toFixed(1)} %), trips ${r.trips}, counted ${r.countTrips}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `room_pace: ${fails.length} of ${n} runs missed` : `room_pace: all ${n} runs within ${TOLERANCE * 100} %`);
process.exit(fails.length ? 1 : 0);
