// Asset gallery check (?debug&assets): zero console errors, one screenshot per asset, draw calls.
// Usage: node scripts/e2e/assets.js [outDir] [depot]. Env: BASE_URL (default http://localhost:3031/),
// CDP_PORT (default 9341), CHROME_PATH.
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");
const dir = path.resolve(process.argv[2] || path.join(__dirname, "out"));
fs.mkdirSync(dir, { recursive: true });
const url = new URL(process.env.BASE_URL || "http://localhost:3031/");
url.searchParams.set("debug", "1");
url.searchParams.set("assets", "1");
const depot = process.argv[3] || "FOOTWEAR-CLASS-BASED";
const cdpPort = Number(process.env.CDP_PORT || 9341);
const chrome = spawn(process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", [
  "--headless=new", "--remote-debugging-port=" + cdpPort, "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--window-size=1400,900", "--user-data-dir=" + dir + "/profile-" + cdpPort, "about:blank",
], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await sleep(3000);
  const tabs = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
  const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = {}; const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending[d.id]) pending[d.id](d.result);
    if (d.method === "Runtime.consoleAPICalled" && /error|warn/.test(d.params.type)) {
      const t = d.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      if (!/Model/.test(t)) errors.push("console." + d.params.type + ": " + t.slice(0, 300));
    }
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error" && !/favicon/.test(d.params.entry.url || "")) errors.push("log: " + d.params.entry.text + " " + (d.params.entry.url || ""));
    if (d.method === "Runtime.exceptionThrown") errors.push("EXC: " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 500));
  };
  const send = (method, params = {}) => new Promise((r) => { pending[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true }); return r.exceptionDetails ? "ERR " + JSON.stringify(r.exceptionDetails).slice(0, 300) : r.result?.value; };
  const shot = async (name) => { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${dir}/${name}.png`, Buffer.from(s.data, "base64")); };
  try {
    await send("Runtime.enable"); await send("Page.enable"); await send("Log.enable");
    await send("Page.navigate", { url: url.href });
    await sleep(2500);
    await ev(`[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='${depot}').click()`);
    for (let i = 0; i < 60 && !(await ev("!!window.__assets")); i++) await sleep(500);
    assert.equal(await ev("!!window.__assets"), true, "gallery did not start");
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
    ws.close();
    chrome.kill();
  }
})().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
