"use strict";
// No-conflict run mode for the study-1 negative control (docs/study1/experiment-design.md sec. 5, docs/study1/pilot.md).
// Pickers cannot block each other; everything else (forklift rules both ways, pick and walk times, the
// packing queue, the WMS) is unchanged. Research code: it edits no simulator file. It installs instance-level
// wrappers on one running sim's TrafficGrid (the technique of scripts/research/log_entries.js):
//
// 1. Private aisle view per picker. While a TrafficGrid method runs for picker A (first argument A), the grid's
//    `aisles` map is A's private map and `cellOwners` is A's private map. A's private aisle record holds only A's
//    own membership, queue position, mode and direction; its `forklift`, `forkliftWaiters` and `refuge` are
//    accessors onto the shared record. So A still waits for forklifts (and for a picker standing in a mouth as a
//    forklift refuge) but never sees another picker in an aisle, in a queue, or in a cell.
// 2. Shared aisle records get a union `pickers` set: `size` and iteration list every picker inside (from the
//    private views), so forklifts keep waiting for pickers exactly as before. `has(id)` answers true for every
//    picker id while the aisle holds any picker, so the simulator's own reads (the locked-mouth slowdown and the
//    long-pick look-ahead in the picker loop, `size > 0 && !has(p.id)`) never treat another picker as a blocker.
// 3. walk(): the peers list handed to the movement kernel loses every other picker (vehicles stay), so there
//    is no car-following, give-way, crowd slowdown or motion yield between pickers.
//
// Not removed, and reported: the packing unload queue (pickers queue for a pack station; a process queue, not
// aisle traffic), and a forklift-refuge picker standing in an aisle mouth.
//
// Acceptance (tally(), checked by run_arm.js and the pilot): wait seconds booked with another picker as the
// blocker (recordWait and recordMotionWait), excluding the packing queue, must be zero. Must be re-validated after
// the movement / TrafficGrid changes (two-body picker) merge: the wrapper depends on the names listed in DEPENDS.

const DEPENDS = [
  "TrafficGrid fields: aisles (Map of { pickers:Set, pickerQueue:[], dir, mode, forklift, forkliftWaiters:Set, refuge }), cellOwners (Map)",
  "TrafficGrid methods taking a picker id first: tryStepPicker, walk, holdForPick, releaseAgent, releaseAisleCells, noteAisleWaiter,",
  "    touchAisleWaiter, queuedAhead, claimRefuge, releaseRefuge, clearWait, backoffAgent; getAisle(id); recordWait / recordMotionWait (tally)",
  "walk(id, x, z, goal, peers, ...): peers[i].id",
];

const PICKER_METHODS = ["tryStepPicker", "walk", "holdForPick", "releaseAgent", "releaseAisleCells", "noteAisleWaiter",
  "touchAisleWaiter", "queuedAhead", "claimRefuge", "releaseRefuge", "clearWait", "backoffAgent"];

function installNoConflict(sim) {
  const tg = sim.traffic;
  const pickerIds = new Set(sim.pickers.map((p) => p.id));
  const shared = tg.aisles;
  const sharedCells = tg.cellOwners;
  const origGetAisle = tg.getAisle.bind(tg);
  const priv = new Map(); // picker id -> PrivateAisles
  const privCells = new Map(); // picker id -> Map

  // Union of picker memberships for one aisle, over the private views.
  class UnionPickers {
    constructor(aisleId) { this.aisleId = aisleId; }
    members() {
      const out = [];
      for (const [pid, m] of priv) { const r = m.peek(this.aisleId); if (r && r.pickers.has(pid)) out.push(pid); }
      return out;
    }
    get size() { return this.members().length; }
    has(id) { return pickerIds.has(id) ? this.size > 0 : false; }
    values() { return this.members()[Symbol.iterator](); }
    [Symbol.iterator]() { return this.values(); }
    forEach(fn) { for (const x of this.members()) fn(x, x, this); }
    add(id) { if (pickerIds.has(id)) privateOf(id).get(this.aisleId).pickers.add(id); return this; }
    delete(id) { return pickerIds.has(id) ? privateOf(id).get(this.aisleId).pickers.delete(id) : false; }
  }

  function sharedRecord(id) {
    const saved = tg.aisles; tg.aisles = shared;
    try {
      const rec = origGetAisle(id);
      if (!(rec.pickers instanceof UnionPickers)) {
        for (const pid of rec.pickers) if (pickerIds.has(pid)) privateOf(pid).get(id).pickers.add(pid);
        rec.pickers = new UnionPickers(id);
      }
      return rec;
    } finally { tg.aisles = saved; }
  }

  class PrivateAisles extends Map {
    peek(id) { return super.get(id); }
    get(id) {
      if (!id) return undefined;
      let r = super.get(id);
      if (!r) {
        const s = sharedRecord(id);
        r = { pickers: new Set(), pickerQueue: [], dir: 0, mode: "idle" };
        Object.defineProperty(r, "forklift", { get: () => s.forklift, set: (v) => { s.forklift = v; }, enumerable: true });
        Object.defineProperty(r, "forkliftWaiters", { get: () => s.forkliftWaiters, set: (v) => { s.forkliftWaiters = v; }, enumerable: true });
        Object.defineProperty(r, "refuge", { get: () => s.refuge, set: (v) => { s.refuge = v; }, enumerable: true });
        super.set(id, r);
      }
      return r;
    }
    has(id) { return Boolean(id); }
    set(id) { this.get(id); return this; } // getAisle's "create if missing" lands here: keep the linked record
  }
  function privateOf(pid) {
    if (!priv.has(pid)) { priv.set(pid, new PrivateAisles()); privCells.set(pid, new Map()); }
    return priv.get(pid);
  }
  for (const pid of pickerIds) privateOf(pid);
  for (const id of [...shared.keys()]) sharedRecord(id);

  // Shared records created later (forklift requests, sim reads through getAisle) get the union set too.
  tg.getAisle = function (id) { return tg.aisles === shared ? sharedRecord(id) : tg.aisles.get(id); };

  // Swap in a picker's private view for the duration of a call (re-entrant; a nested call for another picker
  // swaps to that picker and back).
  let current = null;
  function inView(pid, fn) {
    if (current === pid) return fn();
    const prev = current, pa = tg.aisles, pc = tg.cellOwners;
    current = pid; tg.aisles = privateOf(pid); tg.cellOwners = privCells.get(pid);
    try { return fn(); } finally { current = prev; tg.aisles = pa; tg.cellOwners = pc; }
  }
  for (const name of PICKER_METHODS) {
    if (typeof tg[name] !== "function") throw new Error(`no_conflict: TrafficGrid.${name} missing; re-check DEPENDS`);
    const orig = tg[name].bind(tg);
    tg[name] = function (id, ...rest) {
      if (!pickerIds.has(id)) return orig(id, ...rest);
      if (name === "walk" && Array.isArray(rest[3])) rest[3] = rest[3].filter((q) => !(q && pickerIds.has(q.id) && q.id !== id));
      return inView(id, () => orig(id, ...rest));
    };
  }

  return { DEPENDS };
}

// Wait seconds of pickers by blocker class (recordWait and recordMotionWait; the deadlock back-off adds wait
// time without a blocker and is not seen here). Install AFTER installNoConflict so it sees the final calls.
function installWaitTally(sim) {
  const tg = sim.traffic;
  const pickerIds = new Set(sim.pickers.map((p) => p.id));
  const tally = { pickerBlockedByPicker: 0, pickerBlockedByPickerPackingQueue: 0, pickerBlockedByForklift: 0, pickerOther: 0, byReason: {} };
  const forkIds = new Set(sim.forklifts.map((f) => f.id));
  const norm = (s) => String(s).replace(/\b(P|FL)\d+\b/g, "$1#");
  for (const name of ["recordWait", "recordMotionWait"]) {
    const orig = tg[name].bind(tg);
    tg[name] = function (id, x, z, dt, blockedBy, reason) {
      if (pickerIds.has(id)) {
        const r = norm(reason);
        if (pickerIds.has(blockedBy) && blockedBy !== id) {
          if (r === "packing queue") tally.pickerBlockedByPickerPackingQueue += dt;
          else { tally.pickerBlockedByPicker += dt; tally.byReason[r] = (tally.byReason[r] || 0) + dt; }
        } else if (forkIds.has(blockedBy)) tally.pickerBlockedByForklift += dt;
        else tally.pickerOther += dt;
      }
      return orig(id, x, z, dt, blockedBy, reason);
    };
  }
  return tally;
}

module.exports = { installNoConflict, installWaitTally, DEPENDS };
