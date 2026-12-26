#!/usr/bin/env node
"use strict";
// The footwear layout the engine receives did not change when the reshaping moved out of mock-server.js.
//
// scripts/golden/footwear_layout_api.json holds the SHA-256 of the body that the unchanged server sent for GET
// /api/GetLayout, one per strategy. This test rebuilds the object in three ways and compares each with it:
//   1. from data/*.json with the shared module (what mock-server.js now does),
//   2. through the split files and the loader (what the browser does; dist/ is checked by test_static_site.js),
//   3. over HTTP from a real mock-server.js (the answer a client of /api still gets).
// No browser, no simulator process.
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const path = require("path");
const { spawn } = require("child_process");
const L = require("../src/core/footwearLayout");
const { apiBaseFrom } = require("../src/core/apiBase");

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
    // (data/footwear.json holds a few "-0"; JSON.stringify writes them as 0, which is what /api sent and the page parsed)
    same("shared module", id, JSON.stringify(layout));
  }
});

check("browser path: base file + one strategy file + cad through the loader, same bytes", async () => {
  const { base, strategies } = L.splitFootwear(footwear);
  const files = { [L.FILES.base]: base, [L.FILES.cad]: cad, ...Object.fromEntries(Object.entries(strategies).map(([n, s]) => [L.FILES.strategy(n), s])) };
  const asked = [];
  // JSON text in, a parse per call: what fetch(...).json() gives
  const getJson = async (name) => { asked.push(name); return JSON.parse(JSON.stringify(files[name] ?? assert.fail("asked for " + name))); };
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

check("no server unless the address or the page says so", () => {
  assert.strictEqual(apiBaseFrom("", undefined), null);
  assert.strictEqual(apiBaseFrom("?x=1", ""), null);
  assert.strictEqual(apiBaseFrom("", "api"), "api");
  assert.strictEqual(apiBaseFrom("?api=http://h:1/api", "api"), "http://h:1/api");
});

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  s.on("error", reject);
});

check("mock-server.js over HTTP: GET /api/GetLayout is byte for byte the recorded answer", async () => {
  const port = await freePort();
  // NO_REBUILD: the server must not start a webpack build of its own inside a test
  const child = spawn(process.execPath, ["mock-server.js"], { cwd: root, env: { ...process.env, PORT: String(port), NO_REBUILD: "1" }, stdio: "ignore" });
  try {
    let up = false;
    for (let i = 0; i < 100 && !up; i++) {
      try { up = (await fetch(`http://127.0.0.1:${port}/api/GetDepots`)).ok; } catch (e) { await new Promise((r) => setTimeout(r, 100)); }
    }
    assert.ok(up, "mock-server.js did not come up");
    const depots = (await (await fetch(`http://127.0.0.1:${port}/api/GetDepots`)).json()).info.map((d) => d.DepoId);
    assert.deepStrictEqual(depots.filter((d) => d.startsWith(L.PREFIX)), L.depotIds());
    for (const id of L.depotIds()) {
      const res = await fetch(`http://127.0.0.1:${port}/api/GetLayout?Depot_Id=${id}`);
      same("/api/GetLayout", id, Buffer.from(await res.arrayBuffer()).toString("utf8"));
    }
    // the page served here says a server is present; the one a static host serves does not
    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.ok(/<meta name="wms-api" content="api">/.test(html), "mock-server.js must mark the page it serves");
  } finally { child.kill(); }
});

(async () => {
  let failed = 0;
  for (const [name, fn] of checks) {
    try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, "\n  ", e.message); }
  }
  console.log(failed ? `${failed} of ${checks.length} failed` : `all ${checks.length} passed`);
  process.exit(failed ? 1 : 0);
})();
