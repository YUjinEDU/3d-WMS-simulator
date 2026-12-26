"use strict";
// The engine behind the answer page (docs/design/screen.md, "The engine on the page"): window.AskEngine.ask(file, options,
// onProgress) gives what `node lab/cli.js people <file> --json` gives, computed in this browser. It is the lab's own code,
// bundled by webpack: the file's bytes go through spec.js decode(), the question through people.js run(); trials run in Web
// Workers (trials.js here, in place of lab/lib/trials.js). The Node parts it needs have a second form in ./node/.
const fs = require("node:fs");
const zlib = require("node:zlib");
const { createHash } = require("node:crypto");
const { readTextInfo } = require("../../../lab/lib/spec");
const { check } = require("../../../lab/lib/schema");
const { parse } = require("../../../lab/lib/csv");
const [PEOPLE] = require("../../../lab/tools/people");
const trials = require("./trials");
const store = require("../../../lab/lib/store");

/* global __DATA_SHA__ */
const DATA = __DATA_SHA__; // { "footwear.json": sha256 of the bytes this engine was built with, ... }
// Addresses are relative to this script: the data one folder up, the worker beside it.
const SCRIPT = (typeof document !== "undefined" && document.currentScript && document.currentScript.src) || self.location.href;
const DATA_BASE = new URL("../", SCRIPT), WORKER = new URL("trial.js", SCRIPT);
const plain = new TextDecoder("utf-8", { ignoreBOM: true }); // as Node's readFileSync(file, "utf8")
const stopped = () => Object.assign(new Error("stopped"), { name: "AbortError" });
const WORDS = ["answer", "limit", "table", "assumptions", "problems"];

let loading = null, asked = 0;
const cores = () => (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 2;
/** Trials at once: one core is left for the page, at most trials.MAX_JOBS. */
const jobsFor = (n) => Math.max(1, Math.min(trials.MAX_JOBS, n || cores() - 1));

function load() {
  return (loading = loading || (async () => {
    const files = await Promise.all(Object.keys(DATA).map(async (name) => {
      const r = await fetch(new URL(name, DATA_BASE));
      if (!r.ok) throw Error(`the warehouse data ${name} did not load (${r.status})`);
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (createHash("sha256").update(bytes).digest("hex") !== DATA[name]) throw Error(`the warehouse data ${name} is not the data this page was built with; reload the page`);
      return [name, plain.decode(bytes)];
    }));
    for (const [name, text] of files) fs.put(`/data/${name}`, text);
    trials.configure({ jobs: jobsFor(), makeWorker: () => { const w = new Worker(WORKER); w.postMessage({ data: files }); return w; } });
  })().catch((e) => { loading = null; throw e; }));
}

/** The file's own bytes: a File, an ArrayBuffer or typed array, or pasted text (as UTF-8, which decode() reads back unchanged). */
async function bytesOf(file) {
  if (file.file) return new Uint8Array(await file.file.arrayBuffer());
  if (file.bytes) return file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
  return new TextEncoder().encode(file.text);
}

/**
 * file: { name, file? (a File), bytes?, text? }   options: { deadline, day, columns, signal, jobs }
 * onProgress(done, partial): trials finished so far; partial is null for now (docs/design/screen.md, list item 3).
 * Returns people's answer with words: { en }, or { refused, header } when the file cannot be used.
 */
async function ask(file, options, onProgress) {
  options = options || {};
  const signal = options.signal;
  if (signal && signal.aborted) throw stopped();
  await load();
  const bytes = await bytesOf(file), where = `/visitor/${++asked}/${String(file.name || "orders.csv").replace(/[^\w.-]+/g, "_").slice(-80) || "orders.csv"}`;
  fs.put(where, bytes);
  await zlib.prepare(() => readTextInfo(where, "/")); // the lab's reader, which decode()s the bytes; a workbook's parts are unpacked here first
  if (signal && signal.aborted) throw stopped();
  const input = { file: where, ...(options.deadline && { deadline: options.deadline }), ...(options.day && { day: options.day }), ...(options.columns && { columns: options.columns }) };
  check(PEOPLE.schema, input, "people"); // as lab/lib/tools.js call()
  const ctx = { baseDir: "/", jobs: jobsFor(options.jobs), signal, onProgress: (done) => { if (onProgress) onProgress(done, null); } };
  let out;
  try { out = await PEOPLE.run(input, ctx); } catch (e) {
    if (signal && signal.aborted) throw stopped();
    if (/^this order file cannot be used yet:/.test(e.message)) {
      let header = [];
      try { header = parse(readTextInfo(where, "/").text).header; } catch (_) { /* no header to show */ }
      return { refused: e.message, header };
    }
    throw e;
  }
  return { ...out, words: { en: Object.fromEntries(WORDS.map((k) => [k, out[k]])) } };
}

const about = () => ({ versions: trials.versions(), data: DATA, workers: trials.stats.workers(), jobs: jobsFor() });
/** A finished trial's whole record as JSON text (as lab/out/trials/<key>.json holds it), or null: for checks and for a closer look. */
const record = (key) => { const f = store.trialFile(key); return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null; };
self.AskEngine = { ask, about, record };
