"use strict";
// One trial in a Web Worker, as lab/lib/worker.js does it in a process: engine.runJob(job, inputs), the record as JSON text.
// The page sends the warehouse data once, first ({ data: [[name, text], ...] }); the worker keeps it in its own memory files.
const fs = require("node:fs");
const engine = require("../../../lab/lib/engine");

self.onmessage = ({ data }) => {
  if (data.data) { for (const [name, text] of data.data) fs.put(`/data/${name}`, text); return; }
  const { key, job, inputs, versions } = data;
  let failure = null, text = null;
  try {
    const started = performance.now(), record = engine.runJob(job, inputs);
    text = JSON.stringify({ key, versions, job, cpuSec: null, wallSec: +((performance.now() - started) / 1000).toFixed(2), ...record });
  } catch (e) { failure = (e && e.message) || String(e); }
  self.postMessage({ failure, text });
};
