#!/usr/bin/env node
"use strict";
// The footwear layout the engine receives did not change when the reshaping moved out of the old server (2026-12-27).
//
// scripts/golden/footwear_layout_api.json holds the SHA-256 of the body that the unchanged server sent for GET
// /api/GetLayout, one per strategy: the object the engine got then. This test rebuilds the object in two ways and
// compares each with it:
//   1. from data/*.json with src/core/footwearLayout.js,
//   2. through the split files and the loader (what the browser does; dist/ is checked by test_static_site.js).
// Do not re-record the fixture to make a change pass. No browser, no simulator process.
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const L = require("../src/core/footwearLayout");

const root = path.join(__dirname, "..");
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, "data", f), "utf8"));
const recorded = JSON.parse(fs.readFileSync(path.join(__dirname, "golden", "footwear_layout_api.json"), "utf8")).depots;
const footwear = read("footwear.json");
const cad = read("cad_layout.json");
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const same = (what, id, body) => {
  const buf = Buffer.from(body, "utf8");
  assert.strictEqual(buf.length, recorded[id].bytes, `${what} ${id}: ${buf.length} bytes, recorded ${recorded[id].bytes}`);
  assert.strictEqual(sha(buf), recorded[id].sha256, `${what} ${id}: the layout differs from the recorded /api answer`);
};
const checks = [];
const check = (name, fn) => checks.push([name, fn]);

check("depot list: the four strategies of the dataset, in the order the page shows them", () => {
  assert.deepStrictEqual(L.STRATEGIES, Object.keys(footwear.strategies));
  assert.deepStrictEqual(L.depotIds(), Object.keys(recorded));
  assert.strictEqual(L.strategyOf("FOOTWEAR-HYBRID"), "HYBRID");
  for (const bad of ["DEPO-1", "FOOTWEAR-", "FOOTWEAR-NOPE", "footwear-random", undefined, null, 7]) assert.strictEqual(L.strategyOf(bad), null);
  assert.throws(() => L.footwearLayout(footwear, cad, "DEPO-1"), /not a footwear depot/);
});

check("shared module on data/*.json: same bytes as the recorded /api answer, all four strategies", () => {
  for (const id of L.depotIds()) {
    const layout = L.footwearLayout(footwear, cad, id);
    // (cad_layout.json holds four "-0"; JSON.stringify writes them as 0, which is what /api sent and the page parsed)
    same("shared module", id, JSON.stringify(layout));
  }
});

check("cad_layout.json holds -0 and the loader writes them as 0, as /api did", () => {
  let negativeZeros = 0;
  JSON.parse(fs.readFileSync(path.join(root, "data", "cad_layout.json"), "utf8"), (k, v) => { if (Object.is(v, -0)) negativeZeros++; return v; });
  assert.ok(negativeZeros > 0, "the file no longer has a -0: this check can go");
});

check("browser path: base file + one strategy file + cad through the loader, same bytes", async () => {
  const { base, strategies } = L.splitFootwear(footwear);
  const files = { [L.FILES.base]: base, [L.FILES.cad]: cad, ...Object.fromEntries(Object.entries(strategies).map(([n, s]) => [L.FILES.strategy(n), s])) };
  const asked = [];
  // a parse per call, as fetch(...).json() gives: the files as parsed, "-0" of cad_layout.json included
  const getJson = async (name) => { asked.push(name); return structuredClone(files[name] ?? assert.fail("asked for " + name)); };
  for (const id of L.depotIds()) {
    asked.length = 0;
    const layout = await L.loadFootwearLayout(id, getJson);
    same("loader", id, JSON.stringify(layout));
    // what the engine receives holds nothing JSON would have dropped or changed (undefined fields, -0): same as through /api
    assert.deepStrictEqual(layout, JSON.parse(JSON.stringify(layout)), `${id}: object holds something JSON does not keep`);
    assert.deepStrictEqual([...asked].sort(), [L.FILES.base, L.FILES.cad, L.FILES.strategy(L.strategyOf(id))].sort(), `${id}: only its own files`);
  }
  await assert.rejects(() => L.loadFootwearLayout("DEPO-1", getJson), /not a footwear depot/);
});

check("a load never shares objects with the next load", async () => {
  const getJson = async (name) => structuredClone(name === L.FILES.base ? L.splitFootwear(footwear).base : name === L.FILES.cad ? cad : L.splitFootwear(footwear).strategies[name.slice(9, -5)]);
  const a = await L.loadFootwearLayout("FOOTWEAR-RANDOM", getJson);
  const first = JSON.stringify(a);
  a.info[0].code = "changed"; a.meta.cad.hall = null; a.meta.refs.length = 0;
  same("second load", "FOOTWEAR-RANDOM", JSON.stringify(await L.loadFootwearLayout("FOOTWEAR-RANDOM", getJson)));
  assert.notStrictEqual(JSON.stringify(a), first);
});

check("split and join lose nothing", () => {
  const { base, strategies } = L.splitFootwear(footwear);
  assert.ok(!("strategies" in base));
  for (const name of L.STRATEGIES) assert.deepStrictEqual(L.joinFootwear(base, name, strategies[name]), { ...footwear, strategies: { [name]: footwear.strategies[name] } });
});

check("the numbers the page prints from meta are there", () => {
  const { meta } = L.footwearLayout(footwear, cad, "FOOTWEAR-RANDOM");
  for (const key of ["pickLines", "unmappedLines", "maxPicks", "source"]) assert.ok(meta[key], `meta.${key}`);
  assert.ok(Array.isArray(meta.supportPoints) && meta.refs.length && meta.cad);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of checks) {
    try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, "\n  ", e.message); }
  }
  console.log(failed ? `${failed} of ${checks.length} failed` : `all ${checks.length} passed`);
  process.exit(failed ? 1 : 0);
})();
