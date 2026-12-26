"use strict";
// breakRule (docs/design/last-orders.md): with "original" a break that is due starts only when a trip ends, so after a
// lull every picker takes it together when the last orders come; with "due" an idle picker starts it in the lull.
// The example day (src/ask/examples), 4 pickers, seed 1, as the people answer runs it. About 10 s.
const assert = require("node:assert/strict");
const path = require("node:path");
const { settings } = require("../src/core/session/scenario");
const engine = require("../lab/lib/engine");
const { freeze } = require("../lab/lib/spec");

assert.deepEqual(settings({ breakRule: "due" }), { breakRule: "due" });
assert.throws(() => settings({ breakRule: "lunch" }), /breakRule/);

const root = path.join(__dirname, "..");
function day(breakRule) {
  const spec = { orders: { file: "src/ask/examples/footwear-2023-01-12.csv" }, release: { mode: "arrivals" }, packers: 4, hours: 12, forklifts: 0,
    rules: { stockRule: "enough", lineRule: "visit", ...(breakRule && { breakRule }) }, pickers: 4, seed: 1 };
  const { job, inputs } = freeze(spec, root), step = engine.World.prototype.step;
  let allOnBreak = 0, breaks = 0, minute = -1;
  engine.World.prototype.step = function () {
    step.call(this);
    const s = this.sim, m = Math.floor(s.simTime / 60);
    if (m === minute) return;
    minute = m;
    // A minute where every picker rests while trips wait: what the original rule does after the lull.
    if (s.pendingBatches.length && s.pickers.slice(0, 4).every((p) => p.phase === "break")) allOnBreak++;
  };
  try {
    let sim;
    const r = engine.runJob(job, inputs, (w) => { sim = w.sim; });
    breaks = sim.pickers.slice(0, 4).reduce((n, p) => n + p.breakCount, 0);
    return { r, allOnBreak, breaks, arrival: Math.max(...r.orderClock.orders.map((o) => o.atSec)) / 60 };
  } finally { engine.World.prototype.step = step; }
}
const before = day(null), after = day("due");
for (const [name, d] of [["original", before], ["due", after]]) {
  assert.equal(d.r.status, "ok", name);
  assert.equal(d.r.ledgerClosure, 0, name);
  assert.equal(d.r.orderOutcome.packed, d.r.orderOutcome.total, `${name}: every order packed`);
}
assert.ok(before.allOnBreak >= 5, `original: every picker on break with trips waiting for ${before.allOnBreak} min (the fault this rule is for)`);
assert.equal(after.allOnBreak, 0, `due: every picker on break with trips waiting for ${after.allOnBreak} min`);
assert.ok(after.breaks >= before.breaks, `due takes no fewer breaks (${after.breaks} against ${before.breaks})`);
const tail = (d) => d.r.metrics.finishedAtMin - d.arrival;
assert.ok(tail(after) < tail(before) - 5, `due: last order ${tail(after).toFixed(1)} min after the last arrival, original ${tail(before).toFixed(1)}`);
console.log(`breakRule: original ${tail(before).toFixed(1)} min after the last arrival (${before.allOnBreak} min with everybody on break and trips waiting, ${before.breaks} breaks), ` +
  `due ${tail(after).toFixed(1)} min (0 such minutes, ${after.breaks} breaks). PASS`);
