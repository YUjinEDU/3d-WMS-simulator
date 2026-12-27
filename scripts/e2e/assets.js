// Asset gallery check (?debug&assets): zero console errors, one screenshot per asset, draw calls.
// Usage: node scripts/e2e/assets.js [outDir] [depot]. Env: BASE_URL (default http://localhost:3031/),
// CDP_PORT (default ephemeral), CHROME_PATH.
const fs = require("fs");
const { simulator } = require("./addresses");
const path = require("path");
const assert = require("node:assert/strict");
const { launch, sleep } = require("./cdp");
const dir = path.resolve(process.argv[2] || path.join(__dirname, "out"));
fs.mkdirSync(dir, { recursive: true });
const url = simulator("http://localhost:3031/");
url.searchParams.set("debug", "1"); url.searchParams.set("list", "1");
url.searchParams.set("assets", "1");
const depot = process.argv[3] || "FOOTWEAR-CLASS-BASED";
(async () => {
  const errors = [];
  const cdp = await launch({ dir, bundleOrigin: url.origin, onEvent: (d) => {
    if (d.method === "Runtime.consoleAPICalled" && /error|warn/.test(d.params.type)) {
      const t = d.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      if (!/Model/.test(t)) errors.push("console." + d.params.type + ": " + t.slice(0, 300));
    }
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error" && !/favicon/.test(d.params.entry.url || "")) errors.push("log: " + d.params.entry.text + " " + (d.params.entry.url || ""));
    if (d.method === "Runtime.exceptionThrown") errors.push("EXC: " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 500));
  } });
  const { send, ev, shot, waitFor } = cdp;
  try {
    await send("Page.navigate", { url: url.href });
    const item = `[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='${depot}')`;
    await waitFor(`!!${item}`);
    await ev(item + ".click()");
    await waitFor("!!window.__assets", 30000); // gallery did not start
    await ev("__assets.pause()");
    const names = await ev("__assets.names");
    console.log("assets:", names.join(", "));
    // deterministic mid-animation time for every screenshot
    await ev("__assets.setTime(7.5)");
    const calls = {};
    for (const n of names) calls[n] = await ev(`__assets.drawCalls('${n}')`);
    const total = await ev("__assets.drawCalls()");
    for (const n of names) {
      await ev(`__assets.focus('${n}')`);
      await sleep(300);
      await shot("assets-" + n);
    }
    await ev("__assets.focus('overview')");
    await sleep(300);
    await shot("assets-overview");
    console.log("draw calls per asset (renderer.info.render.calls, asset alone, no floor):", JSON.stringify(calls));
    console.log("gallery overview draw calls:", total, await ev("JSON.stringify(__assets.renderer.info.render)"));
    console.log("order picker dims:", await ev("JSON.stringify(__assets.dims.orderPicker)"));
    const env = await ev("__assets.measureOrderPicker()");
    console.log("order picker measured (Box3, bare):", JSON.stringify(env));
    assert.ok(env.width <= 1.0 + 1e-6, "order picker wider than 1.0 m");
    assert.ok(env.forkTopRaised > 4.42, "forks do not reach the level-4 beam");
    console.log("bare draw calls:", JSON.stringify(await ev("__assets.bareCalls()")));
    // CAD dock positions must match the doors the real scene built (building.js names them dock-A/B/C)
    const docks = await ev(`JSON.stringify(__assets.dockPositions.map(d => {
      const m = __wms.scene.getObjectByName('dock-' + d.letter);
      return { letter: d.letter, z: d.z, x: d.x, sceneZ: m && m.position.z, sceneX: m && m.position.x };
    }))`);
    console.log("docks:", docks);
    for (const d of JSON.parse(docks)) {
      assert.ok(d.sceneZ !== undefined && Math.abs(d.z - d.sceneZ) < 1e-3, "dock z mismatch " + d.letter);
      assert.ok(Math.abs(d.x - d.sceneX) < 0.2, "dock x mismatch " + d.letter);
    }
    console.log("errors:", errors.length ? errors : "none");
    assert.equal(errors.length, 0, "console errors");
    console.log("OK");
  } finally {
    await cdp.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
