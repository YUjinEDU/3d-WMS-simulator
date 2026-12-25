"use strict";
// P18: everything a run needs and produced, on this computer only. A trial's name is the hash of its job and of the
// code that ran it, so a finished trial is found again instead of computed again, and never mixed with another engine's.
const fs = require("node:fs");
const path = require("node:path");
const { sha } = require("./spec");

const home = () => path.resolve(process.env.WAREHOUSE_LAB_OUT || path.join(__dirname, "../out"));
const at = (...parts) => path.join(home(), ...parts);
const ID = /^[\w-]{1,80}$/;
const safe = (id) => { if (typeof id !== "string" || !ID.test(id)) throw Error(`"${id}" is not a result id`); return id; };
// Written beside its final name and then renamed, so an interrupted write leaves no half file under the real name.
function save(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, text);
  fs.renameSync(part, file);
  return file;
}
const load = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null);

const trialKey = (job, versions) => sha(JSON.stringify([versions, job])).slice(0, 20);
const trialFile = (key) => at("trials", safe(key) + ".json");
const saveInputs = (inputs) => { for (const [h, text] of Object.entries(inputs)) if (!fs.existsSync(at("inputs", h))) save(at("inputs", h), text); };
function readInputs(job) {
  const names = [job.orders.file, typeof job.policy === "object" ? job.policy.source : null, job.layout?.slotting].filter(Boolean);
  return Object.fromEntries(names.map((h) => {
    if (!/^[0-9a-f]{64}$/.test(h)) throw Error("damaged job: bad input name");
    const file = at("inputs", h);
    const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (text === null || sha(text) !== h) throw Error(`saved input ${h.slice(0, 12)} is missing or changed`);
    return [h, text];
  }));
}

/** One question asked of the lab: which tool, with what input, which trials, what came out. */
function saveResult(tool, input, output, trials, versions) {
  const createdAt = new Date().toISOString(), id = `${tool}-${createdAt.slice(0, 19).replace(/\D/g, "")}-${sha(JSON.stringify([createdAt, process.pid, input])).slice(0, 5)}`;
  save(at("results", id + ".json"), JSON.stringify({ id, tool, createdAt, versions, input, trials, output }, null, 1));
  return id;
}
const readResult = (id) => load(at("results", safe(id) + ".json"));
function listResults() {
  if (!fs.existsSync(at("results"))) return [];
  return fs.readdirSync(at("results")).filter((f) => f.endsWith(".json")).map((f) => {
    const { id, tool, createdAt, versions, input, trials } = load(at("results", f));
    return { id, tool, createdAt, name: input.name ?? null, trials: trials.length, model: versions.model.slice(0, 12) };
  }).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
module.exports = { home, at, save, load, safe, trialKey, trialFile, saveInputs, readInputs, saveResult, readResult, listResults };
