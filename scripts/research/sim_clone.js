#!/usr/bin/env node
// Deep clone of a running WarehouseSim, for forked what-if runs (docs/study1/experiment-design.md, section 7).
// Prototype-preserving, cycle-safe, keeps accessor properties as accessors (the outbound bays expose
// derived counters as getters), handles Map / Set / typed arrays. Functions are shared by reference:
// a function that hides mutable state in a closure is NOT cloned. Random streams are safe: since stage 2
// every stream's state is plain data on sim.streams (rngStreams.js: typed-array words per key, the legacy
// LCG word in an object, prototype methods), and sim.rng is a prototype getter, so original and clone
// each draw from their own copy and both can be advanced.
//
// CLI self-check (in verify.sh): node scripts/research/sim_clone.js   (clone at 30 min; advancing the clone must
// not change the original's state digest; advance BOTH to 60 min, each must equal a straight 60 min run of the
// same seed in KPIs, draw counts and whole-state digest; no function
// may be reachable under sim.streams; done for the isolated and the legacy stream mode)
// Keys for which `obj[k] = x` on an object with prototype `proto` would not create an own data property: an
// accessor or a non-writable data property anywhere on the chain. deepClone memoises it per prototype for one
// clone (prototypes do not change while a clone is made).
function assignBlocked(proto) {
  const out = new Set();
  for (let p = proto; p; p = Object.getPrototypeOf(p)) {
    const ds = Object.getOwnPropertyDescriptors(p);
    for (const k of Reflect.ownKeys(ds)) if (!("value" in ds[k]) || !ds[k].writable) out.add(k);
  }
  return out;
}
const lookupGetter = Object.prototype.__lookupGetter__, lookupSetter = Object.prototype.__lookupSetter__;
function deepClone(root, shared = new Set()) {
  const seen = new Map();
  const functions = new Map();
  const blockedByProto = new Map();
  const blockedFor = (proto) => { let b = blockedByProto.get(proto); if (!b) { b = assignBlocked(proto); blockedByProto.set(proto, b); } return b; };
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
    const proto = Object.getPrototypeOf(v);
    out = Object.create(proto); seen.set(v, out);
    const blocked = blockedFor(proto);
    // Fast path, most objects: extensible (not frozen or sealed: those may hold read-only properties), every own
    // key an enumerable string (Object.keys sees them all) and none an accessor (__lookupGetter__ / Setter return
    // undefined for an own data property without walking the chain). Such a property is an ordinary data
    // property unless defineProperty made it read-only on an extensible object, which nothing in the sim does.
    // The copy gets the same keys in the same order with the same values as the descriptor path below.
    if (Object.isExtensible(v)) {
      const keys = Object.keys(v);
      if (keys.length === Reflect.ownKeys(v).length) {
        let plain = true;
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          if (lookupGetter.call(v, k) !== undefined || lookupSetter.call(v, k) !== undefined || k === "__proto__" || blocked.has(k)) { plain = false; break; }
        }
        if (plain) {
          for (let i = 0; i < keys.length; i++) { const k = keys[i]; out[k] = c(v[k], path + "." + k); }
          return out;
        }
      }
    }
    const ds = Object.getOwnPropertyDescriptors(v);
    for (const k of Reflect.ownKeys(ds)) {
      const d = ds[k];
      if ("value" in d) d.value = c(d.value, path + "." + String(k));
      // An ordinary data property (writable, enumerable, configurable) is created by assignment: the same
      // property in the same key order as defineProperty makes it, much faster, and the copy stays a fast
      // object. Not when assignment would do something else: "__proto__", or a key with a setter or a
      // read-only property somewhere on the prototype chain (assignBlocked).
      if (d.writable && d.enumerable && d.configurable && k !== "__proto__" && !blocked.has(k)) out[k] = d.value;
      else Object.defineProperty(out, k, d);
    }
    return out;
  }
  const copy = c(root, "sim");
  return { copy, objects: seen.size, functions };
}

// Inputs that never change during a run and can be shared between clones. Every object reachable from these
// roots is shared, not only the roots: a stop's `loc` is the same object as the entry in sim.locs, and copying
// it on one path but not the other would break identity comparisons in the clone. That the inputs really are
// never written is checked, not assumed: inputsDigest() before and after a run must agree (fork_oracle.js
// does this around every forked dispatch; test_fork_oracle.js asserts it).
// floor: the floor model (src/core/sim/floorPlan.js), fixed for the run like the plan it is built from.
const INPUT_FIELDS = ["locs", "refs", "demand", "waves", "skus", "supportPoints", "T", "io", "zone", "bounds", "floor"];
function immutableInputs(sim) {
  const out = new Set();
  const visit = (v) => {
    if (v === null || typeof v !== "object" || out.has(v)) return;
    out.add(v);
    if (v instanceof Map) { for (const [k, x] of v) { visit(k); visit(x); } return; }
    if (v instanceof Set) { for (const x of v) visit(x); return; }
    if (ArrayBuffer.isView(v)) return;
    // Arrays (most of the inputs by count: waves, demand, locs) by index, without turning every index into a
    // string key and a descriptor. The inputs' arrays hold data elements only (JSON.parse and the layout
    // builder make them), so v[i] is the element's value; a hole reads undefined, which visit ignores, as
    // ownKeys skipped it. Non-index own properties of an array (none in the inputs) still go the general way.
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) visit(v[i]);
      if (Object.keys(v).length === v.length) return;
    }
    for (const k of Reflect.ownKeys(v)) {
      const d = Object.getOwnPropertyDescriptor(v, k);
      if (d && "value" in d) visit(d.value);
    }
  };
  for (const f of INPUT_FIELDS) visit(sim[f]);
  return out;
}

// Closures that capture a part of the original's state are rebuilt on the copy. `sim.planning.classify` is
// `(x, z) => traffic.classify(x, z).aisleId` over the ORIGINAL's grid (WarehouseSim.makePlanning), and
// TrafficGrid.aisleIdOf memoises into `this._aisleIds`: shared, a clone's planning calls wrote that cache on the
// original's grid (and not the clone's), so the clone's state digest left a straight run's and the original was
// written by its clones. makePlanning is pure in the config and the grid, so the rebuilt object is equivalent.
// `inputs`: immutableInputs(sim) computed once by a caller that makes several clones of the same sim at the same instant.
function cloneSim(sim, inputs = immutableInputs(sim)) {
  const r = deepClone(sim, inputs);
  if (r.copy.planning && typeof r.copy.makePlanning === "function") r.copy.planning = r.copy.makePlanning();
  return r;
}

// ------------------------------------------------------------------------------------------ state digest
// Canonical serialisation of a value graph, hashed. Order that is behaviour counts: Map and Set iteration order,
// array (queue) order. Order that is only layout does not: an object's own properties are written sorted by key
// (string keys by code unit, then symbol keys in their own order), and an own property whose value is undefined is
// written as if it were absent, so an object that declares every field up front (one hidden class, no deopts)
// digests the same as one that gains its fields as it goes. Numbers exactly (Object.is: -0 and NaN distinct),
// typed arrays by value (the random stream words live there), prototype by constructor name, cycles and shared
// references by first-visit index (so aliasing counts too: two paths to one object differ from two equal
// copies). Not serialised: functions (an array element gets a marker; an object property holding a function is
// skipped with its key; closures cannot be read, see sharedFunctionPaths) and accessor properties (a marker
// only; they are derived). `shared` objects are written as a marker and not entered.
//
// Memo caches (DERIVED_KEYS) are skipped with their key unless `strict`: each entry is a pure function of its
// index, so which entries are filled says only which lookups were made, and a passive reader (the entry logger,
// feature extraction through sim.planning.classify) fills them. Replay and passivity compare without them. The
// strict form is for "did anything write this sim at all": sim_clone's self-check uses it to see that advancing
// a clone leaves the original untouched, which is how a closure shared with the original shows up.
const DERIVED_KEYS = new Set([
  "_aisleIds", // TrafficGrid.aisleIdOf (src/core/footwear/TrafficGrid.js:208-211): code -> "L:n" / "R:n"
]);
// The writer below makes one small update per value; a crypto update call costs far more than the bytes. This
// collects the pieces into one string and hands it to the hash in large chunks. The hash sees the same bytes:
// update(a); update(b) hashes the UTF-8 of a then of b, the same as update(a + b) unless a ends in a lone high
// surrogate and b starts with a low one, which cannot happen here (every piece the writer emits ends in an
// ASCII character: ";", ":", "{", "}", "]" or "=").
function bufferedHash(h) {
  let buf = "";
  return {
    update(s) { buf += s; if (buf.length >= 1 << 16) { h.update(buf); buf = ""; } return this; },
    digest(enc) { if (buf) h.update(buf); buf = ""; return h.digest(enc); },
  };
}
// Own keys in canonical order: string keys sorted by code unit (integer-like keys included, as strings), then
// symbol keys in their own order (none in the sim state).
function canonicalKeys(v) {
  const keys = Reflect.ownKeys(v);
  const strs = [], syms = [];
  for (const k of keys) (typeof k === "string" ? strs : syms).push(k);
  strs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return syms.length ? strs.concat(syms) : strs;
}
function digestWriter(shared, strict = false) {
  const crypto = require("node:crypto");
  const seen = new Map();
  let fnCount = 0;
  function w(h, v) {
    if (v === null) return h.update("n;");
    const t = typeof v;
    if (t === "number") return h.update(Object.is(v, -0) ? "d-0;" : "d" + String(v) + ";");
    if (t === "string") return h.update("s" + v.length + ":" + v + ";");
    if (t === "boolean") return h.update(v ? "T;" : "F;");
    if (t === "undefined") return h.update("u;");
    if (t === "bigint") return h.update("b" + v + ";");
    if (t === "symbol") return h.update("y" + String(v.description) + ";");
    if (t === "function") { fnCount++; return h.update("f;"); }
    if (shared && shared.has(v)) return h.update("S;");
    if (seen.has(v)) return h.update("r" + seen.get(v) + ";");
    seen.set(v, seen.size);
    if (Array.isArray(v)) { h.update("[" + v.length + ":"); for (let i = 0; i < v.length; i++) w(h, v[i]); return h.update("]"); }
    if (v instanceof Map) { h.update("M" + v.size + ":"); for (const [k, x] of v) { w(h, k); w(h, x); } return h.update("}"); }
    if (v instanceof Set) { h.update("E" + v.size + ":"); for (const x of v) w(h, x); return h.update("}"); }
    if (ArrayBuffer.isView(v)) return h.update("A" + v.constructor.name + ":" + Array.prototype.join.call(v, ",") + ";");
    const proto = Object.getPrototypeOf(v);
    h.update("O" + (proto && proto.constructor ? proto.constructor.name : "null") + "{");
    for (const k of canonicalKeys(v)) {
      const d = Object.getOwnPropertyDescriptor(v, k);
      // A function-valued property is skipped entirely (key included): research wrappers installed as own
      // properties on a clone (log_entries' pass-through wrappers) must not change the digest of the state.
      if ("value" in d && typeof d.value === "function") { fnCount++; continue; }
      if ("value" in d && d.value === undefined) continue; // absent and undefined are one state
      if (!strict && DERIVED_KEYS.has(k)) continue;
      // The floor model held by a part of the sim (traffic.floor) is the input sim.floor, not state: skipped like the
      // input field itself, so holding it changes no digest.
      if (k === "floor" && shared && "value" in d && shared.has(d.value)) continue;
      h.update(String(k) + "=");
      if ("value" in d) w(h, d.value); else h.update("g;");
    }
    return h.update("}");
  }
  return {
    hash(v) { const h = bufferedHash(crypto.createHash("sha256")); w(h, v); return h.digest("hex").slice(0, 24); },
    get functions() { return fnCount; },
  };
}

// Per-field digest of the whole simulator state, shared inputs excluded (they are digested by inputsDigest).
// Fields in canonical key order (canonicalKeys). One writer for all fields, so an object reached first under one field and again under another is written as
// a reference the second time, in the same way for any two equal states. Returns { all, fields: {name: hash} }:
// a mismatch names the top-level field that differs. `strict` includes the memo caches (DERIVED_KEYS).
function stateDigest(sim, { strict = false } = {}) {
  const shared = immutableInputs(sim);
  const wr = digestWriter(shared, strict);
  const fields = {};
  for (const k of canonicalKeys(sim)) {
    if (INPUT_FIELDS.includes(k)) continue;
    const d = Object.getOwnPropertyDescriptor(sim, k);
    if ("value" in d && typeof d.value === "function") continue; // as inside objects: wrappers are not state
    if ("value" in d && d.value === undefined) continue; // as inside objects: absent and undefined are one state
    fields[String(k)] = "value" in d ? wr.hash(d.value) : "accessor";
  }
  const crypto = require("node:crypto");
  const all = crypto.createHash("sha256").update(JSON.stringify(fields)).digest("hex").slice(0, 24);
  return { all, fields };
}

// Digest of the shared, supposedly immutable inputs (deep).
function inputsDigest(sim) {
  const wr = digestWriter(null);
  const fields = {};
  for (const f of INPUT_FIELDS) fields[f] = wr.hash(sim[f]);
  return JSON.stringify(fields);
}

// Function-valued properties reachable from the sim state (not the shared inputs), by path. A clone shares these
// by reference with the original, so a closure that holds mutable state would be shared between clones. The
// fork oracle compares this list against FUNCTION_WHITELIST below and refuses to run on anything new.
function sharedFunctionPaths(sim) {
  return [...deepClone(sim, immutableInputs(sim)).functions.keys()].sort();
}

module.exports = { deepClone, cloneSim, immutableInputs, stateDigest, inputsDigest, sharedFunctionPaths, INPUT_FIELDS, DERIVED_KEYS };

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
  // Canonical form: own-key order and an own undefined property do not count; Map, Set and array order do.
  {
    const wr = () => digestWriter(null);
    const same = (a, b) => wr().hash(a) === wr().hash(b);
    const checks = [
      ["key order", same({ a: 1, b: { c: 2, d: [3] } }, { b: { d: [3], c: 2 }, a: 1 }), true],
      ["undefined property", same({ a: 1, u: undefined }, { a: 1 }), true],
      ["null property", same({ a: 1, u: null }, { a: 1 }), false],
      ["array order", same([1, 2], [2, 1]), false],
      ["Map order", same(new Map([[1, 1], [2, 2]]), new Map([[2, 2], [1, 1]])), false],
      ["Set order", same(new Set([1, 2]), new Set([2, 1])), false],
      ["value", same({ a: 1 }, { a: 2 }), false],
    ];
    for (const [name, got, want] of checks) {
      console.log(`canonical digest: ${name} ${want ? "ignored" : "counts"}: ${got === want}`);
      ok = ok && got === want;
    }
  }
  for (const mode of ["isolated", "legacy"]) {
    const ref = make(mode); run(ref, 3600);
    const a = make(mode); run(a, 1800);
    const t0 = Date.now();
    const { copy, objects, functions } = cloneSim(a);
    const ms = Date.now() - t0;
    const streamFns = [...functions.keys()].filter((p) => p.startsWith("sim.streams") || p.startsWith("sim.wms.streams"));
    // Advance the clone first, then the original: if they shared any stream state, the original would
    // see the clone's draws and diverge. The whole-state digest is compared too, not only KPIs and draw
    // counts: a shared closure that writes the original's state (sim.planning.classify filling the memo
    // cache TrafficGrid._aisleIds on the original's grid) changes neither, but changes the digest.
    const origBefore = stateDigest(a, { strict: true }).all;
    run(copy, 3600);
    const origUntouched = stateDigest(a, { strict: true }).all === origBefore;
    run(a, 3600);
    const refDigest = stateDigest(ref).all;
    const cloneSame = key(copy) === key(ref) && stateDigest(copy).all === refDigest;
    const origSame = key(a) === key(ref) && stateDigest(a).all === refDigest;
    console.log(`[${mode}] cloned ${objects} objects in ${ms} ms; functions shared by reference: ${[...functions.keys()].join(", ") || "none"}`);
    console.log(`[${mode}] advancing the clone leaves the original's state digest unchanged: ${origUntouched}`);
    console.log(`[${mode}] clone advanced 30 -> 60 min equals a straight run (KPIs, draw counts, state digest): ${cloneSame}; original advanced 30 -> 60 min after it: ${origSame}; ` +
      `functions under sim.streams: ${streamFns.length ? streamFns.join(", ") : "none"}`);
    ok = ok && origUntouched && cloneSame && origSame && !streamFns.length && copy.streams !== a.streams && copy.wms.streams === copy.streams;
  }
  if (!ok) { console.log("sim clone: FAIL"); process.exit(1); }
  console.log("sim clone: PASS");
}
