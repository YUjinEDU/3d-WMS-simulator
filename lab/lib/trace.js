"use strict";
// A run written down for a picture of it (the answer page's three rooms, src/ask/race.js): where each picker is every few
// simulated seconds, whether they are on a trip, waiting or have nothing to do, how many orders have come in and how many
// are packed. Read from outside after each step (engine.js runJob's onStep) and changing nothing: scripts/test_race.js runs
// the same job with and without it and compares the state digests.
//   const t = tracer();  runJob(job, inputs, null, t.onStep);  t.result()
// The result is small, plain JSON (format "race/1"): positions in decimetres as differences from the sample before (the
// first one whole), the state of a picker per sample as one character ("0" on a trip, "1" waiting, "2" nothing to do or a
// break), the orders in and packed as differences. What the engine knows that it uses (scripts/film/race_trace.js found it):
// the floor does not move (racks: rackClearance.js racksForGrid, benches: sim.anchors.packTables); a picker waits when the
// run log has an open wait for them (world.log.current, the records the answer's "waiting in aisles" counts), and a wait
// of a few seconds between two samples still shows; phases idle, off_shift and break are not on a trip; the waves still in
// world.toCome have not arrived; packed is sim.wms.metrics.ordersPacked.
const { racksForGrid } = require("../../src/core/sim/movement/rackClearance");

const TICKS_PER_SEC = 4; // engine.js DT = 0.25 s
const NOT_ON_TRIP = new Set(["idle", "off_shift", "break"]);
const dm = (m) => Math.round(m * 10);

function tracer({ everySec = 3 } = {}) {
  const every = everySec * TICKS_PER_SEC, people = [], came = [], packed = [];
  let floor = null, total = 0, t0 = null, frames = 0, last = null, waited = null;
  const ordersOf = (waves) => waves.reduce((n, w) => n + w[3].length, 0);
  function onStep(world) {
    const s = world.sim, n = s.pickerCount;
    if (!floor) {
      floor = { racks: racksForGrid(s.traffic).map((r) => [dm(r.x0), dm(r.z0), dm(r.x1), dm(r.z1)]), tables: s.anchors.packTables.slice(0, s.packStationCount).map((t) => [dm(t.x), dm(t.z)]) };
      total = ordersOf(world.toCome) + ordersOf(s.waves);
      for (let i = 0; i < n; i++) people.push({ x: [], z: [], s: "" });
      last = { x: new Array(n).fill(0), z: new Array(n).fill(0), came: 0, packed: 0 };
      waited = new Array(n).fill(false);
    }
    for (let i = 0; i < n; i++) if (world.log.current.has(s.pickers[i].id)) waited[i] = true;
    if (s.tickCount % every) return;
    if (t0 === null) t0 = Math.round(s.simTime);
    const nowCame = total - ordersOf(world.toCome), nowPacked = s.wms.metrics.ordersPacked;
    came.push(nowCame - last.came); packed.push(nowPacked - last.packed);
    last.came = nowCame; last.packed = nowPacked;
    for (let i = 0; i < n; i++) {
      const p = s.pickers[i], x = dm(p.x), z = dm(p.z), q = people[i];
      q.x.push(x - last.x[i]); q.z.push(z - last.z[i]);
      last.x[i] = x; last.z[i] = z;
      q.s += waited[i] ? "1" : NOT_ON_TRIP.has(p.phase) ? "2" : "0";
      waited[i] = false;
    }
    frames++;
  }
  const result = () => ({ format: "race/1", everySec, t0Sec: t0, frames, total, floor, came, packed, people });
  return { onStep, result };
}

/** A trace read back: per sample i the time, positions in metres, states, orders in and packed (for tests and drawing in Node). */
function readTrace(t) {
  const sum = (d) => { let v = 0; return d.map((x) => (v += x)); };
  const came = sum(t.came), packed = sum(t.packed), people = t.people.map((p) => ({ x: sum(p.x).map((v) => v / 10), z: sum(p.z).map((v) => v / 10), s: p.s }));
  return { at: (i) => t.t0Sec + i * t.everySec, came, packed, people };
}

module.exports = { tracer, readTrace };
