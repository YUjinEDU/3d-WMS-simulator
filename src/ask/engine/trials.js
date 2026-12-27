"use strict";
// lab/lib/trials.js for the page's bundle: the same runTrials(frozen, ctx) with Web Workers (trial.worker.js) instead of
// processes. What is the same: a trial's name (store.trialKey with the engine's versions, stamped in at build time), the
// trials already done in this page are found again, a failed or stopped trial is a record with status "error" and is not
// kept, records come back in the order asked, and a cancel ends the running trials and throws "cancelled". What differs:
// there is no CPU clock in a page, so cpuSec is null and wallSec says how long the trial took in its worker.
const store = require("../../../lab/lib/store");
/* global __LAB_VERSIONS__ */
const VERSIONS = __LAB_VERSIONS__;
const MAX_JOBS = 8;
let makeWorker = null, defaultJobs = 1;
const idle = [];

/** The engine says how a worker is made (it knows the bundle's address) and how many may run at once. */
function configure(options) { makeWorker = options.makeWorker; defaultJobs = Math.max(1, Math.min(MAX_JOBS, options.jobs || 1)); }
const versions = () => VERSIONS;
let made = 0;
const stats = { workers: () => made };

function runOne(key, job, inputs, timeoutSec, signal, trace = false) {
  return new Promise((resolve) => {
    const worker = idle.pop() || (made++, makeWorker());
    let settled = false;
    const end = (failure, text, traced = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", abort);
      worker.onmessage = worker.onerror = null;
      if (failure) {
        worker.terminate(); // a worker that failed, was stopped or ran out of time is not used again
        return resolve({ key, job, status: "error", error: failure });
      }
      idle.push(worker);
      store.save(store.trialFile(key), text);
      resolve({ ...store.load(store.trialFile(key)), cached: false, ...(trace && { trace: traced }) });
    };
    const timer = setTimeout(() => end(`stopped after ${timeoutSec} s`), timeoutSec * 1000);
    const abort = () => end("cancelled");
    if (signal) signal.addEventListener("abort", abort);
    worker.onmessage = ({ data }) => end(data.failure, data.text, data.trace);
    worker.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); end(`the simulation worker stopped: ${(e && e.message) || "no reason given"}`); };
    worker.postMessage({ key, job, inputs, versions: VERSIONS, trace });
  });
}

/** As lab/lib/trials.js: frozen [{ job, inputs }] to { version, records } in the same order. */
async function runTrials(frozen, { jobs = defaultJobs, timeoutSec = 900, onProgress = () => {}, signal } = {}) {
  if (!makeWorker) throw Error("the engine has not set up its workers");
  const version = VERSIONS, keys = frozen.map(({ job }) => store.trialKey(job, version)), records = new Map(), queue = [];
  frozen.forEach(({ job, inputs }, i) => {
    if (records.has(keys[i])) return;
    const saved = store.load(store.trialFile(keys[i]));
    records.set(keys[i], saved && { ...saved, cached: true });
    if (!saved) queue.push([keys[i], job, inputs]);
  });
  let done = records.size - queue.length;
  onProgress(done, records.size);
  const lane = async () => {
    for (let item; !(signal && signal.aborted) && (item = queue.shift());) {
      records.set(item[0], await runOne(...item, timeoutSec, signal));
      onProgress(++done, records.size);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, jobs), MAX_JOBS, queue.length) }, lane));
  if (signal && signal.aborted) throw Error("cancelled; finished trials are kept");
  return { version, records: keys.map((k) => records.get(k)) };
}
/** The same trials run again, read as they go (trace.js): [{ ...record, trace }] in the order asked, never from the saved ones. */
async function traceTrials(frozen, { jobs = defaultJobs, timeoutSec = 900, signal } = {}) {
  if (!makeWorker) throw Error("the engine has not set up its workers");
  const out = new Array(frozen.length), queue = frozen.map((f, i) => [i, f]);
  const lane = async () => {
    for (let item; !(signal && signal.aborted) && (item = queue.shift());) out[item[0]] = await runOne(store.trialKey(item[1].job, VERSIONS), item[1].job, item[1].inputs, timeoutSec, signal, true);
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, jobs), MAX_JOBS, queue.length) }, lane));
  if (signal && signal.aborted) throw Error("cancelled");
  return out;
}
module.exports = { traceTrials, runTrials, configure, versions, stats, MAX_JOBS, DEFAULT_JOBS: 1 };
