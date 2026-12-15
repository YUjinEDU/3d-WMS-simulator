"use strict";
// No-conflict run mode for the study-1 negative control (docs/experiment-design.md sec. 5, docs/study1-pilot.md,
// docs/study1-harness2c.md sec. 3). Pickers cannot block each other. Research code: it edits no simulator file. It
// installs instance-level wrappers on one running sim's TrafficGrid (the technique of scripts/research/log_entries.js):
//
// 1. Private aisle view per picker. While a TrafficGrid method runs for picker A (first argument A), the grid's
//    `aisles` map is A's private map, `cellOwners` is A's private map, and (strict mode) `queues` and `tables` are
//    A's private maps. A's private aisle record holds only A's own membership, queue position, mode and direction;
//    its `forklift` and `forkliftWaiters` are accessors onto the shared record. Its `refuge` is an accessor too, but
//    in strict mode (the default) A sees a refuge only if it is A's own: a picker sheltering in an aisle mouth is
//    seen by the forklifts (shared record) and never by another picker.
// 2. Shared aisle records get a union `pickers` set: `size` and iteration list every picker inside (from the
//    private views), so forklifts keep waiting for pickers exactly as before. `has(id)` answers true for every
//    picker id while the aisle holds any picker, so the simulator's own reads (the locked-mouth slowdown and the
//    long-pick look-ahead in the picker loop, `size > 0 && !has(p.id)`) never treat another picker as a blocker.
// 3. walk(): the peers list handed to the movement kernel loses every other picker (vehicles stay), so there
//    is no car-following, give-way, crowd slowdown or motion yield between pickers.
// 4. Strict mode: the packing unload queue is private per picker (enqueueShared / queueIndex / dequeueShared with a
//    picker id run in that picker's view), and each picker unloads at pack table (picker index mod the number of
//    tables), so no picker queues behind another at packing.
//
// NOT removed (the simulator has no switch for it; docs/study1-harness2c.md sec. 3 specifies the switch needed):
// picker <-> forklift interaction. Pickers still wait for forklifts, and forklifts still wait for pickers (union
// set, shared refuge), so a picker's route can delay a forklift that then delays another picker. installWaitTally
// measures that pathway (forkliftBlockedByPicker, pickerBlockedByForklift) at event level.
//
// Acceptance (installWaitTally, checked by the evaluation below and by run_arm): wait seconds booked by any picker
// with ANOTHER picker as the blocker, under any reason (refuge and packing queue included, nothing excluded), and
// any picker wait whose reason names another picker, must be zero. Must be re-validated after the movement /
// TrafficGrid changes (two-body picker) merge: the wrapper depends on the names listed in DEPENDS.
//
//   node scripts/research/no_conflict.js --evaluate [--seeds 1001-1020] [--arms ...] [--jobs 12] [--out dir]
//   node scripts/research/no_conflict.js --analyse [--out dir]
const DEPENDS = [
  "TrafficGrid fields: aisles (Map of { pickers:Set, pickerQueue:[], dir, mode, forklift, forkliftWaiters:Set, refuge }), cellOwners (Map),",
  "    queues (Map name -> id[]), tables (Map id -> pack table index), packTables (array)",
  "TrafficGrid methods taking a queue name then an agent id: enqueueShared, queueIndex, dequeueShared",
  "TrafficGrid methods taking a picker id first: tryStepPicker, walk, holdForPick, releaseAgent, releaseAisleCells, noteAisleWaiter,",
  "    touchAisleWaiter, queuedAhead, claimRefuge, releaseRefuge, clearWait, backoffAgent; getAisle(id); recordWait / recordMotionWait (tally)",
  "tryStepPicker result { allowed, reason }: reason 'yielding (backoff)' is wait booked without recordWait (tally)",
  "walk(id, x, z, goal, peers, ...): peers[i].id",
];

const PICKER_METHODS = ["tryStepPicker", "walk", "holdForPick", "releaseAgent", "releaseAisleCells", "noteAisleWaiter",
  "touchAisleWaiter", "queuedAhead", "claimRefuge", "releaseRefuge", "clearWait", "backoffAgent"];

function installNoConflict(sim, opts = {}) {
  const strict = opts.strict !== false;
  const tg = sim.traffic;
  const pickerIds = new Set(sim.pickers.map((p) => p.id));
  const pickerIndex = new Map(sim.pickers.map((p) => [p.id, p.index]));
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
    constructor(owner) { super(); this.owner = owner; }
    peek(id) { return super.get(id); }
    get(id) {
      if (!id) return undefined;
      let r = super.get(id);
      if (!r) {
        const s = sharedRecord(id);
        r = { pickers: new Set(), pickerQueue: [], dir: 0, mode: "idle" };
        Object.defineProperty(r, "forklift", { get: () => s.forklift, set: (v) => { s.forklift = v; }, enumerable: true });
        Object.defineProperty(r, "forkliftWaiters", { get: () => s.forkliftWaiters, set: (v) => { s.forkliftWaiters = v; }, enumerable: true });
        const owner = this.owner;
        Object.defineProperty(r, "refuge", { get: () => (!strict || (s.refuge && s.refuge.id === owner) ? s.refuge : null), set: (v) => { s.refuge = v; }, enumerable: true });
        super.set(id, r);
      }
      return r;
    }
    has(id) { return Boolean(id); }
    set(id) { this.get(id); return this; } // getAisle's "create if missing" lands here: keep the linked record
  }
  const privQueues = new Map(), privTables = new Map();
  function privateOf(pid) {
    if (!priv.has(pid)) { priv.set(pid, new PrivateAisles(pid)); privCells.set(pid, new Map()); privQueues.set(pid, new Map()); privTables.set(pid, new Map()); }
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
    const prev = current, pa = tg.aisles, pc = tg.cellOwners, pq = tg.queues, pt = tg.tables;
    current = pid; tg.aisles = privateOf(pid); tg.cellOwners = privCells.get(pid);
    if (strict) { tg.queues = privQueues.get(pid); tg.tables = privTables.get(pid); }
    try { return fn(); } finally { current = prev; tg.aisles = pa; tg.cellOwners = pc; tg.queues = pq; tg.tables = pt; }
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

  if (strict) {
    for (const name of ["enqueueShared", "queueIndex", "dequeueShared"]) {
      if (typeof tg[name] !== "function") throw new Error(`no_conflict: TrafficGrid.${name} missing; re-check DEPENDS`);
      const orig = tg[name].bind(tg);
      tg[name] = function (queueName, id, ...rest) {
        if (!pickerIds.has(id)) return orig(queueName, id, ...rest);
        return inView(id, () => {
          // Own pack table, fixed by picker index: nobody else is ever at it in this picker's view.
          if (queueName === "packing" && name === "enqueueShared" && !tg.tables.has(id)) tg.tables.set(id, pickerIndex.get(id) % tg.packTables.length);
          return orig(queueName, id, ...rest);
        });
      };
    }
  }
  return { DEPENDS, strict };
}

// Wait seconds by blocker class, at event level (every recordWait / recordMotionWait call, and the deadlock back-off
// seconds that tryStepPicker books without recordWait). Install AFTER installNoConflict so it sees the final calls.
// Fields kept from the first version (run_arm reads them): pickerBlockedByPicker (packing queue excluded),
// pickerBlockedByPickerPackingQueue, pickerBlockedByForklift, pickerOther, byReason. Added: pickerBlockedByPickerAll
// (any reason, nothing excluded), pickerByPickerEvents (call count) and the first few events, reasonNamesOtherPicker
// (seconds whose reason string names another picker, whatever the blocker field says), pickerBackoff,
// forkliftBlockedByPicker (+ByReason), and per-agent seconds for the reconciliation against agentStats.
const TALLIES = new WeakMap();
function installWaitTally(sim) {
  const tg = sim.traffic;
  const pickerIds = new Set(sim.pickers.map((p) => p.id));
  const tally = { pickerBlockedByPicker: 0, pickerBlockedByPickerPackingQueue: 0, pickerBlockedByForklift: 0, pickerOther: 0, byReason: {},
    pickerBlockedByPickerAll: 0, pickerByPickerEvents: 0, firstPickerByPicker: [], reasonNamesOtherPicker: 0, pickerBackoff: 0,
    forkliftBlockedByPicker: 0, forkliftBlockedByPickerByReason: {}, perAgent: {} };
  const forkIds = new Set(sim.forklifts.map((f) => f.id));
  const norm = (s) => String(s).replace(/\b(P|FL)\d+\b/g, "$1#");
  const agent = (id) => (tally.perAgent[id] = tally.perAgent[id] || { wait: 0, motion: 0, backoff: 0 });
  for (const name of ["recordWait", "recordMotionWait"]) {
    const orig = tg[name].bind(tg);
    tg[name] = function (id, x, z, dt, blockedBy, reason) {
      if (pickerIds.has(id) || forkIds.has(id)) agent(id)[name === "recordWait" ? "wait" : "motion"] += dt;
      if (pickerIds.has(id)) {
        const r = norm(reason);
        const named = (String(reason).match(/\bP\d+\b/g) || []).filter((x) => x !== id && pickerIds.has(x));
        if (named.length) tally.reasonNamesOtherPicker += dt;
        if (pickerIds.has(blockedBy) && blockedBy !== id) {
          tally.pickerBlockedByPickerAll += dt; tally.pickerByPickerEvents++;
          if (tally.firstPickerByPicker.length < 5) tally.firstPickerByPicker.push({ t: sim.simTime, id, blockedBy, reason: String(reason), via: name });
          if (r === "packing queue") tally.pickerBlockedByPickerPackingQueue += dt;
          else { tally.pickerBlockedByPicker += dt; tally.byReason[r] = (tally.byReason[r] || 0) + dt; }
        } else if (forkIds.has(blockedBy)) tally.pickerBlockedByForklift += dt;
        else tally.pickerOther += dt;
      } else if (forkIds.has(id) && pickerIds.has(blockedBy)) {
        tally.forkliftBlockedByPicker += dt;
        const r = norm(reason);
        tally.forkliftBlockedByPickerByReason[r] = (tally.forkliftBlockedByPickerByReason[r] || 0) + dt;
      }
      return orig(id, x, z, dt, blockedBy, reason);
    };
  }
  const oStep = tg.tryStepPicker.bind(tg);
  tg.tryStepPicker = function (id, ...rest) {
    const res = oStep(id, ...rest);
    if (pickerIds.has(id) && res && !res.allowed && res.reason === "yielding (backoff)") { const dt = rest[6]; tally.pickerBackoff += dt; agent(id).backoff += dt; }
    return res;
  };
  TALLIES.set(sim, tally);
  return tally;
}
const tallyOf = (sim) => TALLIES.get(sim) || null;

// Seconds of agentStats waitTime / motionWaitTime the tally did not see (should be 0 up to rounding).
function reconcile(sim, tally) {
  const out = { waitUnseen: 0, motionUnseen: 0 };
  for (const p of sim.pickers.slice(0, sim.pickerCount)) {
    const st = sim.traffic.agentStats.get(p.id) || {};
    const a = tally.perAgent[p.id] || { wait: 0, motion: 0, backoff: 0 };
    out.waitUnseen += (st.waitTime || 0) - a.wait - a.backoff;
    out.motionUnseen += (st.motionWaitTime || 0) - a.motion;
  }
  return out;
}

module.exports = { installNoConflict, installWaitTally, tallyOf, reconcile, DEPENDS };
