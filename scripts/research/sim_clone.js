#!/usr/bin/env node
// Deep clone of a running WarehouseSim, for forked what-if runs (docs/experiment-design.md, section 7).
// Prototype-preserving, cycle-safe, keeps accessor properties as accessors (the outbound bays expose
// derived counters as getters), handles Map / Set / typed arrays. Functions are shared by reference:
// a function that hides mutable state in a closure is NOT cloned. Random streams are safe: since stage 2
// every stream's state is plain data on sim.streams (rngStreams.js: typed-array words per key, the legacy
// LCG word in an object, prototype methods), and sim.rng is a prototype getter, so original and clone
// each draw from their own copy and both can be advanced.
//
// CLI self-check (in verify.sh): node scripts/research/sim_clone.js   (clone at 30 min, advance BOTH the
// original and the clone to 60 min, each must equal a straight 60 min run of the same seed; no function
// may be reachable under sim.streams; done for the isolated and the legacy stream mode)
function deepClone(root, shared = new Set()) {
  const seen = new Map();
  const functions = new Map();
  function c(v, path) {
    if (v === null || typeof v !== "object") {
      if (typeof v === "function") functions.set(path, (functions.get(path) || 0) + 1);
      return v;
    }
    if (shared.has(v)) return v;
    if (seen.has(v)) return seen.get(v);
    let out;
    if (Array.isArray(v)) {
      out = new Array(v.length); seen.set(v, out);
      for (let i = 0; i < v.length; i++) out[i] = c(v[i], path + "[]");
      return out;
    }
    if (v instanceof Map) {
      out = new Map(); seen.set(v, out);
      for (const [k, x] of v) out.set(c(k, path + ".key"), c(x, path + ".val"));
      return out;
    }
    if (v instanceof Set) {
      out = new Set(); seen.set(v, out);
      for (const x of v) out.add(c(x, path + ".item"));
      return out;
    }
    if (ArrayBuffer.isView(v)) { out = v.slice(); seen.set(v, out); return out; }
    out = Object.create(Object.getPrototypeOf(v)); seen.set(v, out);
    const ds = Object.getOwnPropertyDescriptors(v);
    for (const k of Reflect.ownKeys(ds)) {
      const d = ds[k];
      if ("value" in d) d.value = c(d.value, path + "." + String(k));
      Object.defineProperty(out, k, d);
    }
    return out;
  }
  const copy = c(root, "sim");
  return { copy, objects: seen.size, functions };
}

// Inputs that never change during a run and can be shared between clones.
function immutableInputs(sim) {
  return new Set([sim.locs, sim.refs, sim.demand, sim.waves, sim.skus, sim.supportPoints, sim.T, sim.io, sim.zone, sim.bounds].filter(Boolean));
}

function cloneSim(sim) {
  return deepClone(sim, immutableInputs(sim));
}

module.exports = { deepClone, cloneSim, immutableInputs };

if (require.main === module) {
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../../src/core/sim");
  const data = require("../../data/footwear.json");
  const { demand, waves, skus } = require("../../data/waves.json");
  let cad = null;
  try { cad = require("../../data/cad_layout.json"); } catch (e) { /* optional */ }
  const make = (rngMode) => new WarehouseSim({ ...buildHeadlessLayout(data, "RANDOM", cad), refs: data.refs, demand, waves, skus,
    pickerCount: 6, packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 9173, rngMode } });
  const run = (sim, until) => { while (sim.simTime < until - 1e-9) sim.step(FIXED_DT); };
  const key = (sim) => JSON.stringify(sim.getKpis()) + JSON.stringify(sim.streams.counts());
  let ok = true;
  for (const mode of ["isolated", "legacy"]) {
    const ref = make(mode); run(ref, 3600);
    const a = make(mode); run(a, 1800);
    const t0 = Date.now();
    const { copy, objects, functions } = cloneSim(a);
    const ms = Date.now() - t0;
    const streamFns = [...functions.keys()].filter((p) => p.startsWith("sim.streams") || p.startsWith("sim.wms.streams"));
    // Advance the clone first, then the original: if they shared any stream state, the original would
    // see the clone's draws and diverge.
    run(copy, 3600);
    run(a, 3600);
    const cloneSame = key(copy) === key(ref);
    const origSame = key(a) === key(ref);
    console.log(`[${mode}] cloned ${objects} objects in ${ms} ms; functions shared by reference: ${[...functions.keys()].join(", ") || "none"}`);
    console.log(`[${mode}] clone advanced 30 -> 60 min equals a straight run: ${cloneSame}; original advanced 30 -> 60 min after it: ${origSame}; ` +
      `functions under sim.streams: ${streamFns.length ? streamFns.join(", ") : "none"}`);
    ok = ok && cloneSame && origSame && !streamFns.length && copy.streams !== a.streams && copy.wms.streams === copy.streams;
  }
  if (!ok) { console.log("sim clone: FAIL"); process.exit(1); }
  console.log("sim clone: PASS");
}
