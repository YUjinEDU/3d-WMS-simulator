#!/usr/bin/env node
"use strict";
// Model side of docs/data/model-check.md: one simulated shift, written as pick confirmations in the form the real log
// has (worker, time, order, location) plus what only the model knows: aisle, bay, the physical time the box went into
// the tote (phys_s; time_s is the WMS confirmation, which can be held back and sent in a burst), and the worker's waiting.
// Needs no outside data. Usage:
//   node scripts/modelcheck/sim_picks.js --pickers 6 --seed 1 --hours 4 [--from <first wave>] [--layout '<json>'] --out <file.csv>
// --layout: a lab layout (lab/lib/layout.js), e.g. the pilot's block '{"aisles":6,"aisleLengthM":9.6,"aisleWidthM":1.8}';
// --rules: lab rules, e.g. '{"aislePassing":"lanes"}'.
// About 1 minute for 4 h with 6 pickers. Runs the lab engine as it is; nothing in lab/ or src/ is changed.
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..", "..");
const { freeze } = require(path.join(ROOT, "lab/lib/spec"));
const { runJob, World } = require(path.join(ROOT, "lab/lib/engine"));

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const from = Number(arg("from", 0)), pickers = Number(arg("pickers", 6)), seed = Number(arg("seed", 1)), hours = Number(arg("hours", 4)), out = arg("out");
const layout = arg("layout") ? JSON.parse(arg("layout")) : undefined, rules = arg("rules") ? JSON.parse(arg("rules")) : undefined;
if (!out) { console.error("--out <file.csv> is required"); process.exit(2); }

// At each new confirmation, note the worker's waiting so far (the engine's own wait record, RunLog.by.actor).
const marks = new Map(), byPicker = new Map();
const step = World.prototype.step;
const physical = new Map(); // task id -> time the box went into the tote (physical, not the WMS record)
World.prototype.step = function () {
  if (!this.sim._mcWrapped) {
    const sim = this.sim, toteBox = sim.toteBox, world = this;
    sim.toteBox = function (p, stop, taskId) {
      if (taskId && !physical.has(taskId)) physical.set(taskId, [sim.simTime, world.log.by.actor.get(p.id)?.seconds ?? 0, byPicker.get(p.id) || 0]);
      return toteBox.call(this, p, stop, taskId);
    };
    sim._mcWrapped = true;
  }
  step.call(this);
  // Waiting held up by another picker (blocker id P...), apart from waits for trucks or for nobody in particular.
  for (const w of this.log.current.values()) if (w.id[0] === "P" && w.blockedBy && String(w.blockedBy)[0] === "P") byPicker.set(w.id, (byPicker.get(w.id) || 0) + 0.25);
  const { confirmTimes, pickTasks, pickBatches } = this.sim.wms;
  if (confirmTimes.size === (this._seen ?? 0)) return;
  let i = 0;
  for (const id of confirmTimes.keys()) {
    if (i++ < (this._seen ?? 0)) continue;
    const who = pickBatches.get(pickTasks.get(id).batchId).actorId;
    marks.set(id, [this.log.by.actor.get(who)?.seconds ?? 0, byPicker.get(who) || 0]);
  }
  this._seen = confirmTimes.size;
};

if (seed >= 5001 && seed <= 5200 || seed > 15000) { console.error("seeds 5001-5200 and above 15000 belong to study 1"); process.exit(2); }
const { DT } = require(path.join(ROOT, "lab/lib/engine"));
if (DT !== 0.25) throw Error("tick is not 0.25 s");
const { job, inputs } = freeze({ pickers, seed, hours, ...(from ? { orders: { from } } : {}), ...(layout ? { layout } : {}), ...(rules ? { rules } : {}) });
const t0 = process.cpuUsage();
let rows = [];
const record = runJob(job, inputs, (world) => {
  const s = world.sim, where = new Map();
  for (const l of s.locs) where.set(l.id, { aisle: s.traffic.aisleIdAt(l.sx, s.T.z(l.aisleY)) || "none", row: l.aisleY, bay: l.bayIndex, level: l.level, x: l.sx });
  const { confirmTimes, pickTasks, pickBatches } = s.wms;
  for (const [id, time] of confirmTimes) {
    const t = pickTasks.get(id), b = pickBatches.get(t.batchId), w = where.get(t.locId) || {};
    rows.push([b.actorId, time.toFixed(2), t.batchId, t.soId, t.locId, w.aisle, w.row, w.bay, w.level, (w.x ?? NaN).toFixed(2), ...(physical.get(id) ?? [NaN, NaN, NaN]).map((x) => x.toFixed(2)), ...(marks.get(id) ?? [NaN, NaN]).map((x) => x.toFixed(2))]);
  }
});
rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, ["worker,time_s,trip,order_id,location,aisle,row,bay,level,x_m,phys_s,phys_wait_cum_s,phys_wait_picker_cum_s,wait_cum_s,wait_picker_cum_s", ...rows.map((r) => r.join(","))].join("\n") + "\n");
const cpu = process.cpuUsage(t0);
console.log(JSON.stringify({ pickers, from, seed, hours, status: record.status, picks: rows.length, linesPerPickerHour: record.metrics.linesPerPickerHour, waitPct: record.metrics.waitPct, cpuSec: Math.round((cpu.user + cpu.system) / 1e6) }));
