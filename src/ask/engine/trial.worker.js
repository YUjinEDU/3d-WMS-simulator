"use strict";
// One trial in a Web Worker, as lab/lib/worker.js does it in a process: engine.runJob(job, inputs), the record as JSON text.
// The page sends the warehouse data once, first ({ data: [[name, text], ...] }); the worker keeps it in its own memory files.
const fs = require("node:fs");
const engine = require("../../../lab/lib/engine");
const { tracer } = require("../../../lab/lib/trace");

self.onmessage = ({ data }) => {
  if (data.data) { for (const [name, text] of data.data) fs.put(`/data/${name}`, text); return; }
  const { key, job, inputs, versions } = data;
  let failure = null, text = null, trace = null;
  try {
    // trace: the run read as it goes for the answer page's three rooms (lab/lib/trace.js); it changes nothing in the run
    const t = data.trace ? tracer() : null, started = performance.now(), record = engine.runJob(job, inputs, null, t ? t.onStep : undefined);
    if (t) trace = t.result();
    text = JSON.stringify({ key, versions, job, cpuSec: null, wallSec: +((performance.now() - started) / 1000).toFixed(2), ...record });
  } catch (e) { failure = (e && e.message) || String(e); }
  self.postMessage({ failure, text, trace });
};
