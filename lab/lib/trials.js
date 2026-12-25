"use strict";
// P18: many trials at once, at most five simulator processes (the shared limit in CLAUDE.md), resumed from what is saved.
const { fork } = require("node:child_process");
const os = require("node:os");
const path = require("node:path");
const store = require("./store");
const { versions } = require("./engine");
const MAX_JOBS = 5;
const DEFAULT_JOBS = Math.max(1, Math.min(3, os.availableParallelism() - 1));

function runOne(key, job, version, timeoutSec, signal) {
  return new Promise((resolve) => {
    let stderr = "", settled = false;
    const child = fork(path.join(__dirname, "worker.js"), { stdio: ["ignore", "ignore", "pipe", "ipc"], windowsHide: true });
    const end = (failure) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (failure) resolve({ key, job, status: "error", error: failure });
      else resolve({ ...store.load(store.trialFile(key)), cached: false });
    };
    const timer = setTimeout(() => { child.kill(); end(`stopped after ${timeoutSec} s`); }, timeoutSec * 1000);
    const abort = () => { child.kill(); end("cancelled"); };
    signal?.addEventListener("abort", abort);
    child.stderr.on("data", (d) => { stderr = (stderr + d).slice(-2000); });
    child.on("message", (m) => end(m.failure));
    child.on("error", (e) => end(e.message));
    child.on("exit", (code) => end(`the simulation process ended early (code ${code}) ${stderr}`.trim()));
    child.send({ key, job, versions: version }, () => {});
  });
}

/**
 * frozen: [{ job, inputs }]. Returns one record per item in the same order. A failed trial is a record with status "error";
 * it is not saved, so the next request tries it again.
 */
async function runTrials(frozen, { jobs = DEFAULT_JOBS, timeoutSec = 900, onProgress = () => {}, signal } = {}) {
  const version = versions(), keys = frozen.map(({ job }) => store.trialKey(job, version)), records = new Map(), queue = [];
  frozen.forEach(({ job, inputs }, i) => {
    if (records.has(keys[i])) return;
    const saved = store.load(store.trialFile(keys[i]));
    records.set(keys[i], saved && { ...saved, cached: true });
    if (!saved) { store.saveInputs(inputs); queue.push([keys[i], job]); }
  });
  let done = records.size - queue.length;
  onProgress(done, records.size);
  const lane = async () => {
    for (let item; !signal?.aborted && (item = queue.shift());) {
      records.set(item[0], await runOne(...item, version, timeoutSec, signal));
      onProgress(++done, records.size);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, jobs), MAX_JOBS, queue.length) }, lane));
  if (signal?.aborted) throw Error("cancelled; finished trials are kept");
  return { version, records: keys.map((k) => records.get(k)) };
}
module.exports = { runTrials, MAX_JOBS, DEFAULT_JOBS };
