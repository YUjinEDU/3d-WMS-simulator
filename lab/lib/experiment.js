"use strict";
// Shared by the tools that ask "what if": settings times seeds, run together, saved as one result.
const { freeze } = require("./spec");
const { runTrials } = require("./trials");
const { saveResult } = require("./store");

const NESTED = ["orders", "rules", "parameters", "layout", "release"];
/** A trial with some fields replaced; rules, parameters, orders, layout and release merge field by field. */
function patch(trial, change) {
  const out = { ...trial, ...change };
  for (const k of NESTED) if (trial[k] && change[k]) out[k] = { ...trial[k], ...change[k] };
  if (change.release?.mode && change.release.linesPerHour === undefined) out.release = change.release;
  return out;
}
/** arms: [{ name, trial }]. Runs every arm on every seed. */
async function runArms(arms, seeds, ctx) {
  const frozen = arms.flatMap((a) => seeds.map((seed) => freeze({ ...a.trial, seed }, a.baseDir ?? ctx.baseDir)));
  const { version, records } = await runTrials(frozen, ctx);
  if (records.length && records.every((r) => r.status === "error")) throw Error(records[0].error); // nothing to answer with
  return { version, records, arms: arms.map((a, i) => ({ name: a.name, records: records.slice(i * seeds.length, (i + 1) * seeds.length) })) };
}
/** Saves and returns a tool's answer. */
function finish(tool, input, output, records, version) {
  const id = saveResult(tool, input, output, [...new Set(records.filter((r) => r.status !== "error").map((r) => r.key))], version);
  return { id, ...output, reused: records.filter((r) => r.cached).length, ran: records.filter((r) => !r.cached).length };
}
const oneSeed = (trial) => { if (trial?.seed !== undefined) throw Error("give seeds as a list beside the trial, not a seed inside it"); return trial ?? {}; };
const SEEDS = { type: "array", minItems: 1, maxItems: 20, items: { type: "integer", minimum: 0, maximum: 15000 }, description: "Random seeds; each setting runs once per seed" };
module.exports = { patch, runArms, finish, oneSeed, SEEDS };
