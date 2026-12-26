// @ts-check
"use strict";
const {CORRIDOR_HALF_W} = require("../footwear/TrafficGrid");
const {Exposure, LONG_WAIT} = require("./findings");

// Passive observer, called once after every engine tick. It reads engine maps with get() only, so watching a run
// never changes it. A seek replays the run through the same observer, so the log always describes the current run.
// One worker waiting for one tick is counted once: the totals by worker, by zone and by blocker are the same sum.
const NOTES = new Set(["pick.short", "backorder.released", "message.mispick_return"]);

function zoneOf(sim, a) {
  const t = sim.traffic;
  const id = t.agentQueuedAisle.get(a.id) || a.waitingAisle || t.aisleIdAt(a.x, a.z);
  if (id) return id;
  for (const [key,x] of [["LC",t.lcX],["CC",t.ccX],["RC",t.rcX]]) if (Math.abs(a.x-x) <= CORRIDOR_HALF_W) return key;
  return "OPEN";
}
function tally(map, key, seconds, isNew) {
  let row = map.get(key);
  if (!row) map.set(key, row = {seconds:0, count:0});
  row.seconds += seconds;
  if (isNew) row.count++;
}

class RunLog {
  constructor(sim, {maxWaits = 500, maxNotes = 3000, maxLong = 1000} = {}) {
    this.sim = sim;
    this.maxWaits = maxWaits;
    this.maxNotes = maxNotes;
    this.maxLong = maxLong;
    this.startTick = this.tick = sim.tickCount;
    this.time = sim.simTime;
    this.current = new Map(); // worker id -> open wait
    this.ended = [];          // newest last, at most maxWaits
    this.dropped = 0;
    this.long = [];           // ended picker waits of LONG_WAIT or more, for findings.js
    this.longDropped = 0;
    this.exposure = new Exposure();
    this.total = 0;
    this.by = {actor:new Map(), zone:new Map(), blocker:new Map()};
    this.sync(sim);
    this.notes = new Map();   // event id -> order events the 350-event bus will forget
    this.lastEvent = sim.bus.seq;
    this.missed = 0;          // ticks or notes this log did not see or no longer holds
  }
  // Engine wait counters at the previous tick. A counter that did not move is a leftover, not a wait.
  sync(sim) { this.counters = new Map([...sim.traffic.waitState].map(([id,ws])=>[id,ws.blockedFor])); }

  observe(sim) {
    const dt = sim.simTime - this.time;
    if (sim.tickCount !== this.tick + 1) {
      this.missed += Math.abs(sim.tickCount-this.tick-1);
      for (const id of [...this.current.keys()]) this.close(id);
      this.sync(sim);
      this.tick = sim.tickCount;
      this.time = sim.simTime;
      return;
    }
    this.tick = sim.tickCount;
    this.time = sim.simTime;
    for (const list of [sim.pickers, sim.forklifts]) for (const a of list) this.watch(sim, a, dt);
    this.exposure.observe(sim, this);
    const {events, messages} = sim.bus;
    for (let i = events.length-1; i >= 0 && events[i].id > this.lastEvent; i--) {
      const e = events[i];
      if (!NOTES.has(e.type)) continue;
      const order = e.type === "message.mispick_return" ? messages.find(m=>m.id === e.entityId)?.payload?.soId : null;
      this.notes.set(e.id, {...e, order:order == null ? null : String(order)});
    }
    this.lastEvent = sim.bus.seq;
    while (this.notes.size > this.maxNotes) { this.notes.delete(this.notes.keys().next().value); this.missed++; }
  }

  watch(sim, a, dt) {
    const ws = sim.traffic.waitState.get(a.id), counter = ws?.blockedFor || 0;
    // Also a wait that ended and began again in one tick, or that the deadlock guard has just reset: it was waited all the same.
    const now = Boolean(ws?.reason) && (ws.at ?? -1) === sim.traffic.now;
    const recorded = now || Boolean(ws?.blockedBy) && counter > 0 && (a.isBlocked || counter !== this.counters.get(a.id));
    this.counters.set(a.id, counter);
    if (!a.active || !(recorded || a.isBlocked)) { this.close(a.id); return; }
    let w = this.current.get(a.id);
    if (!w) this.current.set(a.id, w = {key:a.id+"@"+sim.tickCount, id:a.id, start:sim.simTime-dt, seconds:0, open:true,
      end:0, tick:0, blockedBy:null, blockers:{}, zone:"", zones:{}, reason:"", stopped:false, order:null, batch:null});
    const stop = a.orderedStops?.[a.stopCursor];
    w.end = sim.simTime;
    w.tick = sim.tickCount;
    w.seconds += dt;
    w.stopped = a.isBlocked;
    w.blockedBy = recorded ? ws.blockedBy : null;
    w.reason = (recorded ? ws.reason : a.blockedReason) || "";
    w.order = stop?.orderId == null ? null : String(stop.orderId);
    w.batch = stop ? a.batchId : null;
    w.zone = zoneOf(sim,a);
    const blocker = w.blockedBy ?? "", isNew = w.seconds === dt;
    this.total += dt;
    this.exposure.waited(sim.simTime, w.zone, a.id, w.reason, dt);
    tally(this.by.actor, a.id, dt, isNew);
    tally(this.by.zone, w.zone, dt, !(w.zone in w.zones));
    tally(this.by.blocker, blocker, dt, !(blocker in w.blockers));
    w.zones[w.zone] = (w.zones[w.zone] || 0) + dt;
    w.blockers[blocker] = (w.blockers[blocker] || 0) + dt;
  }

  close(id) {
    const w = this.current.get(id);
    if (!w) return;
    this.current.delete(id);
    w.open = false;
    this.ended.push(w);
    if (this.ended.length > this.maxWaits) { this.ended.shift(); this.dropped++; }
    if (w.id[0] !== "P" || w.seconds < LONG_WAIT) return;
    this.long.push(w);
    if (this.long.length > this.maxLong) { this.long.shift(); this.longDropped++; }
  }

  // Follow the recorded blockers of this tick. The path stops where the record stops; nothing is guessed beyond it.
  // cycle: someone on the path waits for an earlier one. unrecorded: waiting, no blocker on record.
  // unresolved: the record names something that is not a working actor. free: the last one is not waiting.
  trace(id) {
    const path = [];
    let cur = id;
    while (this.current.has(cur)) {
      const at = path.indexOf(cur);
      if (at >= 0) return {path, end:"cycle", cycle:path.slice(at)};
      path.push(cur);
      cur = this.current.get(cur).blockedBy;
      if (!cur) return {path, end:"unrecorded", cycle:[]};
    }
    if (!path.length) return {path, end:"none", cycle:[]};
    path.push(cur);
    const actor = [...this.sim.pickers, ...this.sim.forklifts].find(a=>a.id === cur);
    return {path, end:actor?.active ? "free" : "unresolved", cycle:[]};
  }
}

// One name is on record, but the rule can involve several workers of the same aisle or queue.
const representative = reason => /^(aisle busy|aisle queue|give way at aisle end|packing queue|waiting for)/.test(reason);

module.exports = {RunLog, representative};
