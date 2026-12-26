"use strict";
// Where every second of every order goes, from its arrival to the moment it is packed. A passive observer of the lab's
// World (engine.js): it reads the simulator after each tick and never writes to it, like session/runLog.js.
//
// Each tick an open order is in exactly one stage; the stage is read from the state after the tick, in this order:
//   on a trip (its batch was created and has not ended):  the picker of that trip is
//       waiting (on the run log): "packing queue" -> bench, anything else -> blocked (in the way of others, or they in its)
//       setup, or unloading within its own time  -> handle
//       unloading past it (the WMS has not taken every confirmation yet) -> records
//       at a shelf: a line of this order -> handle, a line of another order -> others
//       walking -> walk
//   not on a trip, some of its lines not given to a picker yet -> picker
//   at a packing station -> packing; held as an exception (a line found short with its pair here, a carton refused) -> held;
//   its picks not all in the WMS -> records; otherwise waiting at packing -> bench
//   anything else -> rest (named: the engine has no state for it)
// Before its wave is released an order waits for a free picker: the engine releases a wave only when one is free.
// The time from the order's own time in the file to its wave going out ("gather") is the file's, not the engine's.
const STAGES = Object.freeze(["gather", "picker", "walk", "handle", "others", "blocked", "bench", "packing", "records", "held", "rest"]);
const AT = Object.fromEntries(STAGES.map((s, i) => [s, i]));
const KEPT = new Set(["picker", "blocked", "bench", "packing", "held"]); // stages whose stretches are kept, with their place
const MAX_SEGMENTS = 400; // per order; more are dropped (counted in the row), the stage totals stay whole

class OrderClock {
  /** sim: the WarehouseSim; orderMin: Map order id -> its own time in minutes from minute 0 (null: no times). */
  constructor(sim, orderMin = null) {
    this.sim = sim;
    this.orderMin = orderMin;
    this.arrived = new Map();  // order id -> tick it arrived, not released yet
    this.open = new Map();     // order id -> row, released and not packed
    this.rows = [];            // finished rows
    this.done = new Set();     // their ids
    this.counted = 0;          // waves of sim.waves already seen released
    this.tripOrders = new Map(); // batch id -> order ids on it
    this.places = places(sim);
  }

  /** The waves that became known at this tick (before it is stepped). */
  arrive(waves, tick) {
    for (const w of waves) for (const [id] of w[3] || []) if (!this.arrived.has(String(id))) this.arrived.set(String(id), tick);
  }

  observe(sim, log) {
    const tick = sim.tickCount;
    for (; this.counted < sim.waveCursor; this.counted++) {
      for (const [raw] of sim.waves[this.counted][3] || []) {
        const id = String(raw);
        if (this.open.has(id) || this.done.has(id)) continue;
        const a = this.arrived.has(id) ? this.arrived.get(id) : 0;
        this.arrived.delete(id);
        const row = { id, arriveTick: a, packedTick: null, ticks: STAGES.map(() => 0), segments: [], dropped: 0, last: null };
        if (tick - 1 > a) add(row, "picker", null, a, tick - 1); // waited for a free picker until the wave was released
        this.open.set(id, row);
      }
    }
    if (!this.open.size) return;
    const { wms } = sim, onTrip = new Map(), pending = new Set(), packing = new Map();
    for (const p of sim.pickers) {
      if (!p.batchId || wms.batchEndTimes.has(p.batchId) || !p.orderedStops) continue;
      let ids = this.tripOrders.get(p.batchId);
      if (!ids) this.tripOrders.set(p.batchId, ids = [...new Set(p.orderedStops.map((s) => String(s.orderId)))]);
      for (const id of ids) if (!onTrip.has(id)) onTrip.set(id, p);
    }
    for (const b of sim.pendingBatches) for (const s of b.stops) pending.add(String(s.orderId));
    for (const st of sim.packStations) if (st.activeJob) packing.set(String(st.activeJob.orderId), st.id);
    const held = new Map(sim.holds.exceptionHold.map((h) => [String(h.orderId), h.reason]));
    for (const [id, row] of this.open) {
      const so = wms.salesOrders.get(id);
      let stage, place = null;
      const p = onTrip.get(id);
      if (p) {
        const w = log.current.get(p.id);
        if (w) [stage, place] = w.reason === "packing queue" ? ["bench", "packing"] : ["blocked", w.zone || null];
        else if (p.phase === "setup") stage = "handle";
        else if (p.phase === "unload") stage = p.elapsed <= (p.unloadDuration || 8) ? "handle" : "records";
        else if (p.phase === "transfer") stage = String(p.orderedStops[p.stopCursor]?.orderId) === id ? "handle" : "others";
        else if (p.phase === "travel" || p.phase === "queue_unload") stage = "walk";
        else stage = "rest";
      } else if (pending.has(id)) stage = "picker";
      else if (packing.has(id)) [stage, place] = ["packing", packing.get(id)];
      else if (so && so.packedAt !== null && so.packedAt !== undefined) stage = row.last ?? "packing"; // packed in this tick
      else if (held.has(id)) [stage, place] = ["held", held.get(id)];
      else if (so && so.status === "OPEN") stage = "records";
      else if (so && so.status === "PICKED") [stage, place] = ["bench", "packing"];
      else stage = "rest";
      add(row, stage, place, tick - 1, tick);
      if (so && so.packedAt !== null && so.packedAt !== undefined) { row.packedTick = tick; this.close(id, row); }
    }
  }

  close(id, row) {
    this.open.delete(id);
    this.done.add(id);
    this.rows.push(row);
  }

  /** The record: one row per order that arrived, packed or not; minutes count from minute 0 of the run. */
  result(endTick, dt) {
    const out = [];
    const emit = (row, open) => {
      const own = this.orderMin?.get(row.id);
      const atSec = typeof own === "number" ? own * 60 : row.arriveTick * dt;
      const ticks = row.ticks.slice();
      return { id: row.id, atSec, arriveSec: row.arriveTick * dt, packedSec: open ? null : row.packedTick * dt,
        endSec: (open ? endTick : row.packedTick) * dt, stages: Object.fromEntries(STAGES.map((s, i) => [s, s === "gather" ? row.arriveTick * dt - atSec : ticks[i] * dt])),
        segments: row.segments.map(([s, place, from, to]) => ({ stage: STAGES[s], place, fromSec: from * dt, toSec: to * dt })), droppedSegments: row.dropped };
    };
    for (const r of this.rows) out.push(emit(r, false));
    for (const r of this.open.values()) out.push(emit(r, true));
    for (const [id, a] of this.arrived) { // arrived, never released
      const row = { id, arriveTick: a, packedTick: null, ticks: STAGES.map(() => 0), segments: [], dropped: 0, last: null };
      if (endTick > a) add(row, "picker", null, a, endTick);
      out.push(emit(row, true));
    }
    return { stages: STAGES, dt, orders: out, places: this.places };
  }
}

function add(row, stage, place, from, to) {
  const s = AT[stage];
  row.ticks[s] += to - from;
  row.last = stage;
  if (!KEPT.has(stage)) return;
  const seg = row.segments.at(-1);
  if (seg && seg[0] === s && seg[1] === place && seg[3] === from) { seg[3] = to; return; }
  if (row.segments.length >= MAX_SEGMENTS) { row.dropped++; return; }
  row.segments.push([s, place, from, to]);
}

// The aisles of this floor and the racks picked from each, so that an answer names only aisles that exist.
function places(sim) {
  const racks = new Map();
  for (const l of sim.locs || []) {
    const id = sim.traffic.aisleIdAt(l.sx, sim.T.z(l.aisleY));
    if (!id) continue;
    if (!racks.has(id)) racks.set(id, new Set());
    racks.get(id).add(l.zone);
  }
  return { aisles: Object.fromEntries([...racks].sort().map(([id, r]) => [id, [...r].sort()])),
    corridors: ["LC", "CC", "RC"], stations: sim.packStations.map((s) => s.id) };
}

module.exports = { OrderClock, STAGES };
