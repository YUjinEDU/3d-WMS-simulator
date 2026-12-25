"use strict";
// One trial in its own process: a crash, a policy or a stray setting stays inside it.
process.once("disconnect", () => process.exit(1)); // nobody is waiting any more
process.once("message", ({ key, job, versions }) => {
  let failure = null;
  try {
    const engine = require("./engine"), store = require("./store"), same = (v) => JSON.stringify(v) === JSON.stringify(versions);
    if (!same(engine.versions())) throw Error("the engine or lab code changed after this request started; run it again");
    const started = process.cpuUsage(), record = engine.runJob(job, store.readInputs(job)), { user, system } = process.cpuUsage(started);
    store.save(store.trialFile(key), JSON.stringify({ key, versions, job, cpuSec: +((user + system) / 1e6).toFixed(2), ...record }));
  } catch (e) { failure = e.message || String(e); }
  process.send({ failure }, () => process.exit(0));
});
