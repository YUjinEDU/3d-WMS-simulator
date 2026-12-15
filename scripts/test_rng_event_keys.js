#!/usr/bin/env node
// Event-keyed random draws (docs/sim/rng-streams-plan.md, "Decisions taken", research need; experiment design
// section 7). Pick-time components and interruptions are keyed by picker AND pick task, setup time, route
// deviation and paper fallback by picker AND trip. In isolated mode the values for one key must not depend
// on how many other draws were made before it.
//
// Part 1 checks the derivation in rngStreams (counter-free, key-sensitive). Part 2 checks the sim wiring:
// two runs that issue the same task to the same picker at different moments, after different draw
// histories, must give that task the same pick-time and interruption draws, and different tasks must get
// different draws.
//
// Usage: node scripts/test_rng_event_keys.js [--minutes 120]
const assert = require("node:assert/strict");
const rngStreams = require("../src/core/sim/rngStreams");
const { createStreams, makeEventPrng } = rngStreams;

const take = (fn, n) => Array.from({ length: n }, () => fn());

// ---- Part 1: the derivation -----------------------------------------------------------------------
{
  // Same key gives the same values whatever was drawn before, on this or any other stream.
  const fresh = take(createStreams(9173).event("pick.time", "P3", "W12.L4"), 6);
  const busy = createStreams(9173);
  take(busy.get("pick.time", "P3"), 500); // the counter stream of the same name and entity
  take(busy.get("pack.time", "PK1"), 77);
  for (let i = 0; i < 40; i++) take(busy.event("pick.time", "P3", `W${i}.L0`), 3); // other events
  take(busy.event("pick.time", "P3", "W12.L4"), 2); // this very event, drawn earlier
  assert.deepEqual(take(busy.event("pick.time", "P3", "W12.L4"), 6), fresh, "event draws depend on draw history");
  assert.deepEqual(take(makeEventPrng(9173, "pick.time", "P3", "W12.L4"), 6), fresh);

  // Every part of the key matters.
  const first = (seed, name, entity, key) => createStreams(seed).event(name, entity, key)();
  const base = first(9173, "pick.time", "P3", "W12.L4");
  assert.notEqual(first(9173, "pick.time", "P3", "W12.L5"), base, "event key ignored");
  assert.notEqual(first(9173, "pick.time", "P4", "W12.L4"), base, "entity ignored");
  assert.notEqual(first(9173, "pick.interruption", "P3", "W12.L4"), base, "name ignored");
  assert.notEqual(first(1, "pick.time", "P3", "W12.L4"), base, "seed ignored");
  assert.notEqual(base, createStreams(9173).get("pick.time", "P3")(), "event draw equals the counter stream");
  // Unambiguous encoding: no entity vs an entity equal to the key, and split points.
  assert.notEqual(first(1, "x", null, "k"), first(1, "x", "k", "k"));
  assert.notEqual(first(1, "x", "ab", "c"), first(1, "x", "a", "bc"));
  // Many distinct tasks: first draws are all distinct and roughly uniform.
  const many = Array.from({ length: 4000 }, (_, i) => first(9173, "pick.time", "P1", `W${i >> 3}.L${i & 7}`));
  assert.equal(new Set(many).size, many.length, "distinct tasks share a draw");
  const mean = many.reduce((a, b) => a + b, 0) / many.length;
  assert(Math.abs(mean - 0.5) < 0.02, `event first-draw mean ${mean}`);

  // stockEvent uses the stock seed, event the run seed.
  const s = createStreams(5, { stockSeed: 77 });
  assert.equal(s.stockEvent("wms.phantomInitial", null, "C1")(), makeEventPrng(77, "wms.phantomInitial", null, "C1")());
  assert.equal(s.event("wms.phantomInitial", null, "C1")(), makeEventPrng(5, "wms.phantomInitial", null, "C1")());

  // Isolated mode requires a key; legacy mode ignores it and returns the shared stream view.
  assert.throws(() => createStreams(1).event("pick.time", "P1"), /event key required/);
  const legacy = createStreams(9173, { mode: "legacy" });
  const ref = rngStreams.makeLegacyPrng(9173);
  assert.equal(legacy.event("pick.time", "P1", "W1.L1")(), ref());
  assert.equal(legacy.get("pack.time", "PK1")(), ref());

  // Counts and the trace hook see event draws under name#entity, with the event key alongside.
  const seen = [];
  const t = createStreams(3, { onDraw: (k, v, ev) => seen.push([k, ev]) });
  take(t.event("pick.time", "P2", "W1.L1"), 3);
  assert.deepEqual(t.counts(), { "pick.time#P2": 3 });
  assert.deepEqual(seen[0], ["pick.time#P2", "W1.L1"]);
}

// ---- Part 2: the sim wiring -------------------------------------------------------------------------
function arg(name, fallback) {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}
const MINUTES = Number(arg("minutes", 120));
const { WarehouseSim, buildHeadlessLayout } = require("../src/core/sim");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const KEYED = ["pick.time", "pick.interruption", "dispatch.waveSetup", "dispatch.routeDeviation", "dispatch.paperFallback"];

// One isolated-mode run. Records, per "stream#picker|eventKey", the values drawn and the moment (sim time,
// and the number of draws the sim had made before) the event was first drawn.
function run(cfg) {
  const events = new Map();
  let drawsBefore = 0;
  let sim = null;
  const unkeyed = new Set();
  rngStreams.setTraceHook((key, v, ev) => {
    drawsBefore++;
    const name = key.replace(/#.*$/, "");
    if (!KEYED.includes(name)) return;
    if (ev === undefined) { unkeyed.add(key); return; }
    const k = `${key}|${ev}`;
    let rec = events.get(k);
    if (!rec) { rec = { values: [], t: sim ? sim.simTime : 0, before: drawsBefore - 1 }; events.set(k, rec); }
    rec.values.push(v);
  });
  try {
    sim = new WarehouseSim({
      ...buildHeadlessLayout(data, "CLASS-BASED", cad), refs: data.refs, demand, waves, skus,
      pickerCount: cfg.pickerCount, packStationCount: cfg.packStationCount, forkliftCount: 2,
      realism: { enabled: true, seed: 9173, rngMode: "isolated" },
    });
    const steps = Math.round((MINUTES * 60) / 0.25);
    for (let i = 0; i < steps; i++) sim.step(0.25);
  } finally {
    rngStreams.setTraceHook(null);
  }
  return { events, unkeyed };
}

const a = run({ pickerCount: 6, packStationCount: 4 });
const b = run({ pickerCount: 5, packStationCount: 3 });
for (const r of [a, b]) assert.equal(r.unkeyed.size, 0, `keyed streams drawn without an event key: ${[...r.unkeyed].join(", ")}`);

// One event per key: two different stops or trips sharing a key would merge into one record with too many
// draws (pick time takes 3 per stop, an interruption 1 or 3, each dispatch draw 1 per trip).
const DRAWS_PER_EVENT = {
  "pick.time": [3], "pick.interruption": [1, 3],
  "dispatch.waveSetup": [1], "dispatch.routeDeviation": [1], "dispatch.paperFallback": [1],
};
for (const r of [a, b]) {
  for (const [k, rec] of r.events) {
    const name = k.replace(/#.*$/, "");
    assert(DRAWS_PER_EVENT[name].includes(rec.values.length), `${k}: ${rec.values.length} draws for one event (key collision?)`);
  }
}

for (const name of KEYED) {
  const keysA = [...a.events.keys()].filter((k) => k.startsWith(name + "#"));
  assert(keysA.length > 0, `${name}: no event-keyed draws in the base run`);
  // Different events of one picker get different values (the key is in the derivation).
  const byPicker = new Map();
  for (const k of keysA) {
    const pk = k.split("|")[0];
    if (!byPicker.has(pk)) byPicker.set(pk, []);
    byPicker.get(pk).push(a.events.get(k).values[0]);
  }
  for (const [pk, vals] of byPicker) assert.equal(new Set(vals).size, vals.length, `${pk}: distinct events share a draw`);

  // Same (picker, event) in both runs: same values, although issued at a different moment.
  let common = 0, moved = 0, shifted = 0;
  for (const k of keysA) {
    const eb = b.events.get(k);
    if (!eb) continue;
    const ea = a.events.get(k);
    common++;
    if (ea.t !== eb.t || ea.before !== eb.before) shifted++;
    const n = Math.min(ea.values.length, eb.values.length);
    if (ea.values.length !== eb.values.length || ea.values.slice(0, n).some((v, i) => v !== eb.values[i])) moved++;
  }
  console.log(`${name.padEnd(24)} events ${String(keysA.length).padStart(5)}, common (same picker and key) ${String(common).padStart(5)}, ` +
    `issued at a different moment ${String(shifted).padStart(5)}, values differ ${moved}`);
  assert.equal(moved, 0, `${name}: ${moved} of ${common} common events got different draws`);
  if (name === "pick.time") {
    assert(shifted >= 50, `pick.time: only ${shifted} common tasks were issued at a different moment; the check is too weak`);
  }
}

// D1: the interruption uniform is drawn on every stop in isolated mode.
const stops = [...a.events.keys()].filter((k) => k.startsWith("pick.time#")).length;
const interruptions = [...a.events.keys()].filter((k) => k.startsWith("pick.interruption#")).length;
assert.equal(interruptions, stops, `pick.interruption drawn on ${interruptions} of ${stops} stops`);

console.log("rng event keys test: PASS");
