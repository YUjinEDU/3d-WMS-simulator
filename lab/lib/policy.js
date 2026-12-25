"use strict";
// P20: a researcher's own route decision at dispatch. The engine hands a policy allow-listed copies only
// (src/core/sim/planning/observe.js); here they also cross as JSON text into a separate JavaScript context without
// require, clock or random numbers. That keeps a policy honest and repeatable. It is not a security sandbox: run only
// policy files you would run as a program.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "../..");
const { shipped, frozenShortest, STUDY_LEVELS } = require("../../src/core/sim/planning/dispatchPolicies");
const { propagateCandidate } = require("../../src/core/sim/planning/propagate");
const { makeArm } = require("../../src/core/sim/planning/studyArms");
const TUNING = path.join(root, "research/study1/tuned_matched.json");

const BUILT_IN = Object.freeze({
  shipped: "Today's default: shortest route, batches chosen by looking at true aisle occupancy, stops may be reordered on the way.",
  "frozen-shortest": "Shortest route, batches first in first out, the plan never changes (study arm F0).",
  "M1f-L1": "Avoids aisles other issued plans will occupy, by a tuned rule (study arm M1).",
  "M2f-L1": "Avoids predicted aisle waits by projecting the other issued plans (study arm M2).",
});
const TIMEOUT_MS = 1000;

function loadUserPolicy(source, file = "policy.js") {
  const context = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } });
  const run = (code, filename) => vm.runInContext(code, context, { timeout: TIMEOUT_MS, filename });
  run(`"use strict"; delete globalThis.Date; delete globalThis.WebAssembly; delete globalThis.SharedArrayBuffer; delete globalThis.Atomics;
    Math.random = () => { throw Error("Math.random is not repeatable; set randomDraw: true and use input.random"); };
    globalThis.module = { exports: {} }; globalThis.exports = module.exports;`, "lab-setup");
  run(source, file);
  const head = JSON.parse(run(`(() => { const p = module.exports; return JSON.stringify({ name: p.name, observation: p.observation, randomDraw: p.randomDraw,
    choose: typeof p.choose, keys: Object.keys(p) }); })()`, "lab-check"));
  if (typeof head.name !== "string" || !/^[\w .-]{1,60}$/.test(head.name)) throw Error(`${file}: module.exports.name must be a short name`);
  if (head.choose !== "function") throw Error(`${file}: module.exports.choose must be a function`);
  if (!STUDY_LEVELS.includes(head.observation)) throw Error(`${file}: observation must be one of ${STUDY_LEVELS.join(", ")}`);
  for (const k of head.keys) if (!["name", "observation", "randomDraw", "choose"].includes(k)) throw Error(`${file}: unknown export "${k}"`);
  const stats = { decisions: 0, notShortest: 0 };
  const policy = Object.freeze({
    name: head.name, level: head.observation, fifoBatch: true, freezePlan: true,
    choose({ candidates, observation, picker, batch, now, planning, draw }) {
      const setupSec = planning.setupSecFor(batch.stops.length);
      const input = { now, picker, observation, candidates: candidates.map((c, index) => {
        const p = propagateCandidate(c, { startTime: now, setupSec, speed: planning.speed, classify: planning.classify, handlingTime: planning.handlingTime });
        return { index, id: c.id, distanceM: c.totalDistance, nominalSec: p.durationSec, stops: c.orderedStops.map((s) => ({ location: s.locId, order: s.orderId })),
          visits: p.visits.map((v) => ({ aisleId: v.aisleId, arrivalTime: v.arrivalTime, plannedExitTime: v.plannedExitTime, entryDir: v.entryDir, mode: v.mode })) };
      }) };
      if (head.randomDraw) input.random = draw("lab");
      const answer = run(`JSON.stringify(module.exports.choose(JSON.parse(${JSON.stringify(JSON.stringify(input))})))`, file);
      const index = answer === undefined ? undefined : JSON.parse(answer);
      if (!Number.isInteger(index) || index < 0 || index >= candidates.length)
        throw Error(`policy ${head.name} returned ${answer} at ${now} s; it must return a candidate index from 0 to ${candidates.length - 1}`);
      stats.decisions++;
      if (index) stats.notShortest++;
      return index;
    },
  });
  return { policy, stats };
}

function builtIn(name, params) {
  if (name === "shipped") return { policy: shipped };
  if (name === "frozen-shortest") return { policy: frozenShortest };
  if (!Object.hasOwn(BUILT_IN, name)) throw Error(`policy "${name}" is unknown. Built in: ${Object.keys(BUILT_IN).join(", ")}; or {file: "my-policy.js"}`);
  const { selected } = JSON.parse(fs.readFileSync(TUNING, "utf8")), stats = { decisions: 0, notShortest: 0 };
  const arm = makeArm(name, { params, tuning: { [name.slice(0, 2)]: selected[name.slice(0, 3)] } });
  return { stats, policy: Object.freeze({ ...arm, choose(input) { const i = arm.choose(input); stats.decisions++; if (i) stats.notShortest++; return i; } }) };
}
module.exports = { loadUserPolicy, builtIn, BUILT_IN, STUDY_LEVELS };
