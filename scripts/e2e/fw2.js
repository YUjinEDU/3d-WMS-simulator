const { spawn, execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const dir = path.resolve(process.argv[2] || path.join(__dirname, "out"));
fs.mkdirSync(dir, { recursive: true });
const url = new URL(process.env.BASE_URL || "http://localhost:3041/");
url.searchParams.set("debug", "1");
const depot = process.argv[3] || "FOOTWEAR-CLASS-BASED";
// Bind Chrome to its own ephemeral port and profile. A fixed port can silently
// attach to another worktree's live page even when the HTTP ports differ.
const profile = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "fw2-"));
const requestedPort = Number(process.env.CDP_PORT || 0);
const chrome = spawn(process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", [
  "--headless=new", "--remote-debugging-port=" + requestedPort, "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--window-size=1400,900", "--user-data-dir=" + profile, "about:blank",
], { stdio: ["ignore", "ignore", "pipe"] });
const endpoint = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(Error("Chrome did not publish its CDP endpoint")), 20000);
  chrome.once("error", reject);
  chrome.once("exit", code => reject(Error("Chrome exited before CDP connection: " + code)));
  let output = "";
  chrome.stderr.on("data", chunk => {
    output = (output + chunk).slice(-4096);
    const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)\s/);
    if (match) {
      clearTimeout(timer);
      resolve(match[1]);
    }
  });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await endpoint;
  const cdpPort = new URL(browser).port;
  const version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
  if (version.webSocketDebuggerUrl !== browser) throw Error("CDP endpoint belongs to another browser");
  const app = await fetch(new URL("/app.js", url));
  const local = fs.readFileSync(path.resolve(__dirname, "../../dist/app.js"));
  if (!app.ok || !Buffer.from(await app.arrayBuffer()).equals(local))
    throw Error("Wrong server at " + url.origin + " (app.js differs from this worktree's dist/app.js)");
  console.log("Verified bundle", url.origin, "Chrome PID", chrome.pid, "CDP", cdpPort);
  const tab = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0; const pending = {}; let logs = [];
  const errors = [];
  const failPending = reason => {
    for (const call of Object.values(pending)) call.reject(Error(reason));
  };
  ws.onclose = () => failPending("Chrome closed the CDP connection");
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending[d.id]) {
      const { resolve, reject } = pending[d.id];
      delete pending[d.id];
      if (d.error) reject(Error(d.error.message));
      else resolve(d.result);
    }
    if (d.method === "Log.entryAdded") {
      const { level, text, url: resource } = d.params.entry;
      // Chromium probes the default icon and reports readback stalls under SwiftShader.
      if ((level === "warning" && /GL Driver Message .*Performance.*GPU stall due to ReadPixels/.test(text)) ||
          (resource === url.origin + "/favicon.ico" && /404/.test(text))) {
        console.warn("Browser diagnostic", resource, text);
      } else if (level === "error" || (level === "warning" && /WebGL/i.test(text))) {
        errors.push([resource, text]);
      }
    }
    if (d.method === "Page.frameNavigated" && !d.params.frame.parentId) console.log("Navigation", d.params.frame.url);
    if (d.method === "Inspector.targetCrashed") failPending("Chrome renderer crashed");
    if (d.method === "Runtime.exceptionThrown") {
      const detail = d.params.exceptionDetails;
      const message = detail.exception?.description || detail.text;
      console.error(message, detail.stackTrace?.callFrames);
      errors.push(message);
    }
    if (d.method === "Runtime.consoleAPICalled") {
      const t = d.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      if (["error","assert"].includes(d.params.type) || (d.params.type === "warning" && /WebGL/i.test(t))) errors.push(t);
      if (!/Model/.test(t)) logs.push("console." + d.params.type + ": " + t.slice(0, 300));
    }
    if (d.method === "Runtime.exceptionThrown") logs.push("EXC: " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 500));
    if (d.method === "Page.javascriptDialogOpening") { logs.push("DIALOG: " + d.params.message); send("Page.handleJavaScriptDialog", { accept: true }); }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending[++id] = { resolve, reject };
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async expression => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      const page = await send("Runtime.evaluate", {expression: "JSON.stringify([location.href,document.readyState,typeof window.__wms])"});
      throw Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text) +
        "\nPage " + page.result?.value + "\nExpression " + expression.slice(0, 240));
    }
    return r.result.value;
  };
  const shot = async (name) => { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${dir}/${name}.png`, Buffer.from(s.data, "base64")); };
  const key = async (code, ms) => {
    const k = code.replace("Key", "").replace("Digit", "").toLowerCase();
    const vk = { KeyW: 87, KeyF: 70, KeyE: 69, KeyT: 84, KeyV: 86, KeyC: 67, KeyM: 77, Escape: 27, Digit2: 50, Digit3: 51, Digit4: 52, Digit1: 49 }[code];
    await send("Input.dispatchKeyEvent", { type: "keyDown", code, key: k, windowsVirtualKeyCode: vk });
    await sleep(ms);
    await send("Input.dispatchKeyEvent", { type: "keyUp", code, key: k, windowsVirtualKeyCode: vk });
  };
  const cam = () => ev("(()=>{const p=__wms.camera.position;return [p.x,p.y,p.z].map(v=>+v.toFixed(2)).join(',')})()");
  const assert = require("node:assert/strict");
  const tipText = () => ev("(()=>{const t=document.getElementById('Tooltip');return t&&t.style.display==='block'?t.innerText.replace(/\\n+/g,' | '):null})()");

  await send("Log.enable"); await send("Runtime.enable"); await send("Page.enable");
  await send("Inspector.enable");
  async function waitFor(predicate) {
    const deadline = Date.now() + 45000;
    do {
      if (await ev(predicate)) return;
      await sleep(150);
    } while (Date.now() < deadline);
    throw Error("Timed out waiting for " + predicate + " at " + await ev("location.href"));
  }
  async function openDepot(href, name, debug = true) {
    const nav = await send("Page.navigate", { url: href });
    if (nav.errorText) throw Error(nav.errorText);
    const item = `[...document.querySelectorAll('#Depots li')].find(l=>l.textContent===${JSON.stringify(name)})`;
    await waitFor(`location.href===${JSON.stringify(href)} && !!${item}`);
    await ev(item + ".click()");
    await waitFor(debug
      ? "!!(window.__wms?.stock && __wms.timeline && __wms.renderer.info.render.calls && document.querySelector('.coverage'))"
      : "!!document.querySelector('.fw_tools')");
  }
  await openDepot(url.href, depot);
  console.log("counts:", await ev(`(()=>{const w=__wms;const l12=w.locs.filter(l=>l.level<=2).length,l34=w.locs.length-l12;
    return JSON.stringify({locs:w.locs.length,...w.stock.counts(),maxSmall:l12*36,maxLarge:l34*28,
      calls:w.renderer.info.render.calls,tris:w.renderer.info.render.triangles,colliders:w.nav.colliders.length})})()`));
  console.log(depot, await ev("document.querySelector('.coverage').innerText"));
  assert.equal(await ev("__wms.locs.length"),2292);
  assert.equal(await ev(`__wms.locs.every(l=>{
    const cells=__wms.inventory.locations.get(l.id);
    return l.cartons.length===cells.reduce((sum,c)=>sum+Math.ceil(c.qty/(l.level<=2?1:6)),0)
      && l.cartons.every(s=>s.y+s.size.h/2<=l.base+l.height+.01 && Math.abs(s.z-l.sz)+s.size.d/2<=l.depth/2+.04);
  })`),true);
  await shot("v-overview");
  await require("./check_scene")(send, ev);
  console.log("SwiftShader 700x450:", await ev("(" + require("./perf").toString() + ")()"));
  const search = async id => {
    await ev(`(() => {const f=document.querySelector('.fw_tools form'); f.querySelector('input').value='${id}'; f.requestSubmit()})()`);
    await sleep(2000);
  };
  await search("H-10-40");
  console.log("upper:", await ev("__wms.focus?.id"));
  await shot("v-upper");
  console.log("upper render:", await ev("[__wms.renderer.info.render.calls,__wms.renderer.info.render.triangles]"));
  await search("H-10-13");
  await ev("document.querySelector('[data-pick]').click()");
  const point = { x: 700, y: 450 };
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  for (const type of ["mousePressed","mouseReleased"])
    await send("Input.dispatchMouseEvent", { type, button: "left", clickCount: 1, ...point });
  console.log("manual click:", await ev("__wms.picking.last?.loc.id"));
  // Choose a SKU with face stock === 1 (last pair on pick face) and reserve stock > 0 so manual pick triggers demand-driven replenishment.
  console.log("pick:", await ev(`(() => {
    const w=__wms,p=w.picking,t=w.timeline;
    t.reset();
    // 1. Verify no-forklift-when-covered: pick a cell whose SKU has >=2 face pairs; should NOT trigger forklift
    const coveredLoc=w.locs.find(l=>l.level<=2 && l.cartons.some(s=>{
      const c=w.inventory.locations.get(l.id)[s.cells[0]];
      const g=w.inventory.sku.get(c.key);
      return c.qty>=2 && g.face.reduce((n,x)=>n+x.qty,0)>=2 && g.reserve.some(r=>r.qty>0);
    }));
    if (coveredLoc) {
      const s0=coveredLoc.cartons.find(s=>{
        const c=w.inventory.locations.get(coveredLoc.id)[s.cells[0]];
        const g=w.inventory.sku.get(c.key);
        return c.qty>=2 && g.face.reduce((n,x)=>n+x.qty,0)>=2 && g.reserve.some(r=>r.qty>0);
      });
      t.manual({loc:coveredLoc,slot:s0});
      for(let i=0;i<600 && t.busy;i++) t.update(.1);
      if (w.inventory.kpi.forkliftTrips !== 0) return "ERROR: unexpected forklift trip for covered face";
    }
    t.reset();
    // 2. Now pick a SKU whose face has exactly 1 pair left (depletes to 0 -> triggers replenishment)
    const find=l=>l.cartons.find(s=>{
      const c=w.inventory.locations.get(l.id)[s.cells[0]];
      const g=w.inventory.sku.get(c.key);
      return c.qty===1 && g.face.reduce((n,x)=>n+x.qty,0)===1 && g.reserve.some(r=>r.qty>0);
    });
    const loc=[w.locs.find(l=>l.id==="H-10-13"),...w.locs.filter(l=>l.level<=2)].find(l=>find(l));
    if (!loc) return "no matching reserve";
    const slot=find(loc);
    window.__testLoc=loc.id;
    t.manual({loc,slot});
    if (!p.cell) throw Error("Manual pick did not start: " + JSON.stringify({
      view:w.viewMode,active:p.active,phase:p.phase,running:t.running,busy:t.busy,status:t.status.textContent
    }));
    for(let i=0;i<500 && p.phase==="outbound";i++) t.update(.1);
    t.update(.9);
    t.paused=true;
    return [p.phase,p.last.loc.id,p.cell.qty,loc.pairs,w.stock.counts()];
  })()`));
  await sleep(2200);
  await shot("v-picking");
  // Front-three-quarter close-up of the realistic human picker reaching & loading the trolley
  await ev(`(()=>{
    const w=__wms, p=w.picking.pickers[0], pos=p.rig.position;
    w.flight=null; w.focus=null;
    const fwd=new (pos.constructor)(Math.cos(p.rig.rotation.y),0,-Math.sin(p.rig.rotation.y));
    const side=new (pos.constructor)(Math.sin(p.rig.rotation.y),0,Math.cos(p.rig.rotation.y));
    const camPos=pos.clone().addScaledVector(fwd,2.25).addScaledVector(side,-0.85); camPos.y=1.45;
    const tgt=pos.clone().addScaledVector(fwd,0.25); tgt.y=1.02;
    w.nav.goTo(camPos, tgt); w.hoverDirty=true;
  })()`);
  await sleep(600);
  await shot("v-picker-closeup");
  const advance = async (until) => ev(`(() => {
    const w=__wms,t=w.timeline;
    t.paused=false;
    for(let i=0;i<3000 && !(${until});i++) t.update(.1);
    t.paused=true;
    return [w.picking.cell?.qty,w.picking.cell?.loc.pairs,t.service,w.inventory.kpi,w.stock.counts()];
  })()`);
  console.log("depleted:", await advance("t.service==='replenish' || !t.busy"));
  await ev(`(()=>{
    const w=__wms, t=w.timeline;
    if (t.service==="replenish") {
      t.paused=false; t.update(2.2); t.paused=true;
      w.followAgent("FL", "shoulder");
      w.hoverDirty=true;
    }
  })()`);
  await sleep(700);
  await shot("v-replenishment");
  await ev("__wms.nav.clearFollow()");
  await search(await ev("window.__testLoc"));
  await shot("v-depleted");
  console.log("refilled:", await advance("!t.busy"));
  await sleep(1500);
  if (depot === "FOOTWEAR-CLASS-BASED") assert.equal(await ev("__wms.picking.cell.qty === __wms.picking.cell.max"), true);
  await shot("v-refilled");
  console.log("replay/reset:", await ev(`(() => {
    document.querySelector('[data-replay]').click();
    const active=__wms.picking.active;
    document.querySelector('[data-reset]').click();
    document.querySelector('[data-pick]').click();
    return [active,__wms.stock.counts()];
  })()`));
  console.log("wave:",await ev(`(()=>{
    const t=__wms.timeline;
    document.querySelector("[data-step]").click();
    t.speed=100;
    for(let i=0;i<500 && t.running;i++) t.update(.5);
    const result=[t.wave,__wms.inventory.kpi,+t.lastWaveDistance.toFixed(1)];
    t.speed=1;t.reset();
    return result;
  })()`));
  assert.equal(await ev("__wms.inventory.kpi.picked"),0);
  // Browser-vs-Headless KPI equality check (unified WarehouseSim engine parity over 30 simulated minutes)
  {
    const strategy = depot.replace(/^FOOTWEAR-/, "");
    const browserKpis = await ev(`(()=>{
      const w=__wms, t=w.timeline;
      t.reset(true);
      t.setPickerCount(3);
      t.setPackStationCount(4);
      t.speed=1; t.running=true; t.paused=false;
      for(let i=0;i<7200;i++) t.update(0.25); // 30 simulated minutes = 1800 s
      t.paused=true;
      const k=w.sim.getKpis();
      t.reset(true);
      return {
        simTime: k.simTime,
        picked: k.inventory.picked,
        short: k.inventory.short,
        forkliftTrips: k.forkliftTrips,
        linesPerHourPerPicker: k.productivity.linesPerHourPerPicker,
        completedTrips: k.completedTrips,
        putawaysCompleted: k.inbound.putawaysCompleted,
        ecomPacked: k.packing.ecomPacked,
        b2bPacked: k.packing.b2bPacked,
        invAcc: k.wms.inventoryAccuracy.locationAccuracyPct,
      };
    })()`);
    const headlessRaw = execFileSync(
      process.execPath,
      [path.join(__dirname, "../sim_headless.js"), "--minutes", "30", "--pickers", "3", "--packers", "4", "--strategy", strategy, "--seed", "9173", "--json"],
      { encoding: "utf8" }
    );
    const hk = JSON.parse(headlessRaw.trim());
    const headlessKpis = {
      simTime: hk.simTime,
      picked: hk.inventory.picked,
      short: hk.inventory.short,
      forkliftTrips: hk.forkliftTrips,
      linesPerHourPerPicker: hk.productivity.linesPerHourPerPicker,
      completedTrips: hk.completedTrips,
      putawaysCompleted: hk.inbound.putawaysCompleted,
      ecomPacked: hk.packing.ecomPacked,
      b2bPacked: hk.packing.b2bPacked,
      invAcc: hk.wms.inventoryAccuracy.locationAccuracyPct,
    };
    console.log("browser-vs-headless parity (30m, 3P, 4PK):", JSON.stringify({ browser: browserKpis, headless: headlessKpis }));
    assert.deepEqual(browserKpis, headlessKpis, "Browser and headless WarehouseSim KPIs must be strictly equal!");
  }

  // Capture mid-wave screenshots: (1) overview with active floor & mini-map route line, (2) loaded multi-order colored totes close-up
  console.log("mid-wave:", await ev(`(()=>{
    const w=__wms, t=w.timeline;
    t.reset();
    // Wave #33168 (first 8-order batch -> 8 distinctly colored & labeled totes A-H on one trolley!)
    document.querySelector("[data-step]").click();
    t.speed=5;
    for(let i=0;i<800 && w.picking.pickers[0].trolley.count < 6;i++) t.update(.2);
    t.speed=1;
    t.paused=true;
    t.display();
    w.flight=null; w.focus=null;
    w.nav.goTo(w.presets[1].pos, w.presets[1].target);
    w.hoverDirty=true;
    const p=w.picking.pickers[0];
    return { wave: p.waveId, onCart: p.trolley.count, stops: p.orderedStops.length, totes: p.trolley.allocator.totes.length, walked: +p.walkedDistance.toFixed(1), planned: +p.plannedDistance.toFixed(1) };
  })()`));
  await sleep(800);
  await shot("v-wave-route");
  await ev(`(()=>{
    const w=__wms, p=w.picking.pickers[0], pos=p.rig.position;
    w.flight=null; w.focus=null;
    const fwd=new (pos.constructor)(Math.cos(p.rig.rotation.y),0,-Math.sin(p.rig.rotation.y));
    const side=new (pos.constructor)(Math.sin(p.rig.rotation.y),0,Math.cos(p.rig.rotation.y));
    const camPos=pos.clone().addScaledVector(fwd,2.45).addScaledVector(side,0.22); camPos.y=1.36;
    const tgt=pos.clone().addScaledVector(fwd,0.95); tgt.y=0.72;
    w.nav.goTo(camPos, tgt); w.hoverDirty=true;
  })()`);
  await sleep(700);
  await shot("v-wave-trolley");
  await shot("v-r5-trolley-totes");
  // Capture eye-level views of the new east & south floor zones
  await ev(`(()=>{
    const w=__wms, b=w.building, B=b.bounds;
    w.timeline.reset();
    w.flight=null; w.focus=null;
    const V=w.camera.position.constructor;
    w.nav.goTo(new V(B.east - 12, 2.2, b.office.z0 - 4), new V(B.east - 4, 1.2, b.office.z0 - 20));
    w.hoverDirty=true;
  })()`);
  await sleep(700);
  await shot("v-zones-east");
  await ev(`(()=>{
    const w=__wms, b=w.building, z=b.zone;
    w.flight=null; w.focus=null;
    const V=w.camera.position.constructor;
    w.nav.goTo(new V(z.x0 + 1.0, 2.5, z.z0 - 3.5), new V(z.x1 + 7.5, 1.0, z.z1 + 4.0));
    w.hoverDirty=true;
  })()`);
  await sleep(700);
  await shot("v-zones-south");
  // Test deterministic multi-picker concurrency + Top-View + Floor Pick Numbers + Follow mode + Congestion Heatmap + Packing
  console.log("multi-picker 6P:", await ev(`(()=>{
    const w=__wms, t=w.timeline;
    t.reset();
    t.setPickerCount(6);
    t.speed=10; t.running=true; t.paused=false;
    for(let i=0;i<160;i++) t.update(.2);
    t.paused=true;
    const active=w.picking.pickers.filter(p=>p.active).map(p=>({id:p.agentId,wave:p.waveId,dist:+p.plannedDistance.toFixed(0),totes:p.trolley.allocator.totes.length}));
    return active;
  })()`));
  // 1. Top-View mode (T key): orthographic camera with faded upper racks, numbered floor stops, overhead badges, mini-map numbers
  await key("KeyT", 60);
  await sleep(700);
  console.log("top-view:", await ev("({mode:__wms.nav.mode, ortho:!!__wms.camera.isOrthographicCamera, markers:__wms.agentMarkers.group.visible, pickNums:__wms.picking.pickNumbers.mesh.geometry.instanceCount, calls:__wms.renderer.info.render.calls})"));
  assert.equal(await ev("__wms.nav.mode==='top' && !!__wms.camera.isOrthographicCamera"), true);
  assert.equal(await ev("__wms.picking.pickNumbers.mesh.geometry.instanceCount > 0"), true);
  await shot("v-topview");
  // Zoom Top-View cleanly centered on the rack block & active pickers (no empty left half)
  await ev(`(()=>{
    const w=__wms, active=w.picking.pickers.filter(x=>x.active);
    const cx = active.length ? active.reduce((s,p)=>s+p.rig.position.x,0)/active.length : (w.bounds.minX+w.bounds.maxX)/2;
    const cz = active.length ? active.reduce((s,p)=>s+p.rig.position.z,0)/active.length : (w.bounds.minZ+w.bounds.maxZ)/2;
    w.nav.topCenter.set(Math.max(w.bounds.minX + 10, Math.min(w.bounds.maxX - 4, cx + 2.5)), 0, cz);
    w.nav.topHalfH = 19;
    w.nav.syncOrtho();
    w.hoverDirty = true;
  })()`);
  await sleep(600);
  await shot("v-r5-numbers-top");
  // 2. Follow mode: follow Picker P1 in shoulder view, verify HUD banner includes Order/tote, cycle to top-follow, exit with Esc
  await ev("__wms.followAgent('P1', 'shoulder')");
  await sleep(700);
  const followInfo = await ev("({id:__wms.nav.followAgent?.id, style:__wms.nav.followStyle, banner:__wms.followHint.textContent})");
  console.log("follow-shoulder:", followInfo);
  assert.equal(followInfo.id, "P1");
  await shot("v-follow");
  await key("KeyC", 60); await sleep(300);
  console.log("follow-cycle:", await ev("__wms.nav.followStyle"));
  await key("Escape", 60); await sleep(300);
  assert.equal(await ev("__wms.nav.followAgent"), null);

  // 2b. Round 5/6A congestion visuals: run 6P until two pickers are genuinely queued in/at the SAME aisle with matching HUD wait KPI
  console.log("r5-aisle-queue:", await ev(`(()=>{
    const w=__wms, t=w.timeline;
    t.reset();
    t.setPickerCount(6);
    t.speed=2; t.paused=false; t.running=true;
    let blockedPicker = null, blockerPicker = null;
    for (let i = 0; i < 4000; i++) {
      t.update(0.1);
      // Prefer two pickers physically queued single-file inside the SAME narrow aisle ("queued behind P...")
      const cand = w.picking.pickers.find(p => p.active && p.isBlocked && /queued behind P/.test(p.blockedReason));
      if (cand && w.traffic.getFleetSummary().waitTime >= 1.5) {
        blockedPicker = cand;
        const m = cand.blockedReason.match(/P\d+/);
        blockerPicker = m ? w.picking.pickers.find(x => x.agentId === m[0]) : null;
        break;
      }
    }
    if (!blockedPicker) {
      for (let i = 0; i < 2000; i++) {
        t.update(0.1);
        const cand = w.picking.pickers.find(p => p.active && p.isBlocked && /aisle busy/.test(p.blockedReason));
        if (cand && w.traffic.getFleetSummary().waitTime >= 1.5) {
          blockedPicker = cand;
          const m = cand.blockedReason.match(/P\d+/);
          blockerPicker = m ? w.picking.pickers.find(x => x.agentId === m[0]) : null;
          break;
        }
      }
    }
    t.paused = true;
    t.display();
    const target = blockedPicker || w.picking.pickers.find(p => p.active) || w.picking.pickers[0];
    const V = w.camera.position.constructor;
    w.flight = null; w.focus = null;
    // Aim straight along the vector from waiting picker toward the picker ahead so BOTH appear clearly down the aisle!
    let dx = Math.cos(target.rig.rotation.y), dz = -Math.sin(target.rig.rotation.y);
    if (blockerPicker) {
      const bx = blockerPicker.rig.position.x - target.rig.position.x;
      const bz = blockerPicker.rig.position.z - target.rig.position.z;
      const bl = Math.hypot(bx, bz);
      if (bl > 0.2) { dx = bx / bl; dz = bz / bl; }
    }
    const camPos = new V(target.rig.position.x - dx * 3.8, 2.35, target.rig.position.z - dz * 3.8);
    const lookTgt = new V(target.rig.position.x + dx * 3.2, 1.15, target.rig.position.z + dz * 3.2);
    w.nav.goTo(camPos, lookTgt);
    w.hoverDirty = true;
    return {
      id: target.agentId,
      blocker: blockerPicker?.agentId || null,
      blocked: target.isBlocked,
      reason: target.blockedReason,
      fleet: w.traffic.getFleetSummary(),
      events: w.bus.counters.eventsTotal,
      invAcc: w.wms.computeInventoryAccuracy().locationAccuracyPct,
    };
  })()`));
  await sleep(700);
  await shot("v-r5-aisle-queue");

  // Capture I/O & packing plaza local avoidance with 6P (clear elevated view from the open south-east plaza)
  console.log("r5-io-avoidance:", await ev(`(()=>{
    const w=__wms, t=w.timeline;
    t.speed=2; t.paused=false; t.running=true;
    // Advance until at least 2 pickers are near the I/O / packing apron (CC-08 & packing tables)
    let nearCount = 0;
    for (let i = 0; i < 900; i++) {
      t.update(0.1);
      nearCount = w.picking.pickers.filter(p => p.active && Math.hypot(p.rig.position.x - w.io.x, p.rig.position.z - w.io.z) < 12).length;
      if (i > 120 && nearCount >= 2) break;
    }
    t.paused = true;
    const z = w.building.zone, V = w.camera.position.constructor;
    w.flight = null; w.focus = null;
    // Open south-east elevated view across CC-08 I/O junction and packing tables (zero rack obstruction)
    w.nav.goTo(new V(z.x1 + 3.5, 5.4, z.z1 + 4.5), new V(w.io.x + 2.2, 1.0, z.z0 - 1.5));
    w.hoverDirty = true;
    return { active: w.picking.activeCount(), nearIO: nearCount, fleet: w.traffic.getFleetSummary(), hotCells: w.traffic.heatmap.size };
  })()`));
  await sleep(700);
  await shot("v-r5-io-avoidance");

  // Capture Congestion Heatmap in Top-View (M key toggles heatmap) after running 6P long enough to build rich hot spots
  await ev(`(()=>{
    const w=__wms, t=w.timeline;
    t.speed=10; t.paused=false; t.running=true;
    for (let i = 0; i < 160; i++) t.update(0.1);
    t.paused = true;
  })()`);
  await key("KeyT", 60);
  await key("KeyM", 60);
  await sleep(700);
  console.log("r5-heatmap:", await ev("({enabled:__wms.congestionOverlay.enabled, cells:__wms.congestionOverlay.heatMesh.count, calls:__wms.renderer.info.render.calls})"));
  assert.equal(await ev("__wms.congestionOverlay.enabled && __wms.congestionOverlay.heatMesh.count > 0"), true);
  await shot("v-r5-heatmap");
  await key("KeyM", 60);
  await key("KeyT", 60);
  await ev("__wms.timeline.setPickerCount(3);");
  // 3. Phase 6C visuals: 4 packers at 2 station types, Bay A parcel cages, Bay B store pallet loading, truck departing, Staging put-away to L3-4
  console.log("6c-packers-4:", await ev(`(()=>{
    const w=__wms, t=w.timeline;
    t.reset(true);
    t.setPickerCount(6);
    t.setPackStationCount(4);
    t.speed=25; t.paused=false; t.running=true;
    // Run until packing stations are actively packing both E-com and B2B orders
    for(let i=0;i<400;i++) {
      t.update(.2);
      const busy = w.sim.packStations.slice(0,4).filter(s=>!!s.activeJob).length;
      if (busy >= 2 && w.sim.packing.ecomPacked > 0 && w.sim.packing.b2bPacked > 0) break;
    }
    t.paused=true; t.display();
    const z=w.building.zone, V=w.camera.position.constructor;
    w.flight=null; w.focus=null;
    // Elevated wide south view showing ALL 4 staffed packing stations (2 E-com left + 2 B2B right)
    w.nav.goTo(new V(z.x0+11.2, 6.8, z.z0+15.6), new V(z.x0+10.8, 1.0, z.z0+1.4));
    w.hoverDirty=true;
    return {
      stations: w.sim.packStationCount,
      busy: w.sim.packStations.slice(0,4).map(s=>s.id+":"+s.stationType+(s.activeJob?"*":"")),
      ecomPacked: w.sim.packing.ecomPacked,
      b2bPacked: w.sim.packing.b2bPacked,
      waiting: w.sim.packing.waitingBoxes,
    };
  })()`));
  await sleep(700);
  await shot("v-packing-tables");
  await shot("v-6c-packers-4");

  console.log("6c-bayA-cage:", await ev(`(()=>{
    const w=__wms, t=w.timeline;
    t.speed=25; t.paused=false; t.running=true;
    for(let i=0;i<500;i++) {
      t.update(.2);
      if (w.sim.outbound.bayA.parcelsInCage >= 4 || w.sim.outbound.bayA.cagesReady >= 1) break;
    }
    t.paused=true; t.display();
    const B=w.building.bounds, dzA=w.building.doorZs[0], V=w.camera.position.constructor;
    w.flight=null; w.focus=null;
    w.nav.goTo(new V(B.east-9.8, 2.8, dzA+5.2), new V(B.east-4.2, 1.0, dzA+0.6));
    w.hoverDirty=true;
    return { parcels: w.sim.outbound.bayA.parcelsInCage, cagesReady: w.sim.outbound.bayA.cagesReady, loaded: w.sim.outbound.bayA.cagesLoaded };
  })()`));
  await sleep(700);
  await shot("v-6c-bayA-cage");

  console.log("6c-bayB-loading:", await ev(`(()=>{
    const w=__wms, t=w.timeline;
    t.speed=20; t.paused=false; t.running=true;
    for(let i=0;i<2200;i++) {
      t.update(.2);
      if (w.sim.outbound.bayB.truck.state === "docking" || w.sim.outbound.bayB.truck.state === "loading") break;
    }
    // Step finely at 1x until electric pallet jack shuttle is actively rolling wrapped store pallet into open Bay B trailer
    t.speed=1;
    for(let i=0;i<200;i++) {
      t.update(.25);
      if (w.sim.outbound.bayB.shuttle.active && w.sim.outbound.bayB.shuttle.phase === "move" && w.sim.outbound.bayB.shuttle.elapsed >= 3.2) break;
    }
    t.paused=true; t.display();
    const B=w.building.bounds, dzB=w.building.doorZs[1], V=w.camera.position.constructor;
    w.flight=null; w.focus=null;
    w.nav.goTo(new V(B.east-9.8, 2.8, dzB+4.8), new V(B.east+1.8, 1.1, dzB-0.1));
    w.hoverDirty=true;
    return { shuttle: w.sim.outbound.bayB.shuttle.phase, truckB: w.sim.outbound.bayB.truck.state, palletsLoaded: w.sim.outbound.bayB.palletsLoaded };
  })()`));
  await sleep(700);
  await shot("v-packing-dock");
  await shot("v-6c-bayB-loading");

  console.log("6c-truck-departing:", await ev(`(()=>{
    const w=__wms, t=w.timeline;
    t.speed=2; t.paused=false; t.running=true;
    for(let i=0;i<400;i++) {
      t.update(.25);
      if (w.sim.outbound.bayB.truck.state === "departing" && w.sim.outbound.bayB.truck.elapsed >= 3.5) break;
    }
    t.paused=true; t.display();
    const B=w.building.bounds, dzB=w.building.doorZs[1], V=w.camera.position.constructor;
    w.flight=null; w.focus=null;
    // Exterior three-quarter loading-yard view showing Bay B dock wall (left) & departing semi-trailer + tractor (center)
    w.nav.goTo(new V(B.east+24.0, 11.0, dzB+26.0), new V(B.east+14.5, 1.8, dzB));
    w.hoverDirty=true;
    return { truckB: w.sim.outbound.bayB.truck.state, x: +w.sim.outbound.bayB.truck.x.toFixed(1), departed: w.sim.outbound.trucksDeparted };
  })()`));
  await sleep(700);
  await shot("v-6c-truck-departing");

  console.log("6c-staging-putaway:", await ev(`(()=>{
    const w=__wms, t=w.timeline;
    t.speed=20; t.paused=false; t.running=true;
    // Advance until an inbound truck unloads to Receiving Staging and an Order Picker elevates to L3-4 for put-away!
    let hitFl = null;
    for(let i=0;i<3000;i++) {
      t.update(.25);
      const fl = w.sim.forklifts.find(f => f.active && f.service === "putaway" && f.pallet && f.pallet.targetLevel >= 3);
      if (fl) {
        t.speed=1;
        for (let j=0; j<300; j++) {
          t.update(.25);
          if (fl.phase === "lift" && fl.liftY >= 2.0) { hitFl = fl; break; }
          if (!fl.active) break;
        }
        if (hitFl) break;
        t.speed=20;
      }
    }
    t.paused=true; t.display();
    const V=w.camera.position.constructor;
    w.flight=null; w.focus=null;
    if (hitFl) {
      // Look straight down the same aisle so no adjacent rack obstructs the elevated order picker at L3-4!
      const sideX = hitFl.x < w.io.x ? 5.2 : -5.2;
      w.nav.goTo(new V(hitFl.x + sideX, 3.3, hitFl.z), new V(hitFl.x, Math.max(2.0, hitFl.liftY + 0.5), hitFl.z));
    } else {
      const B=w.building.bounds, dzA=w.building.doorZs[0];
      w.nav.goTo(new V(B.east-11, 3.8, dzA+4.5), new V(B.east-5, 1.2, dzA-1.5));
    }
    w.hoverDirty=true;
    return {
      fl: hitFl ? { id: hitFl.id, service: hitFl.service, phase: hitFl.phase, liftY: +hitFl.liftY.toFixed(2), level: hitFl.pallet?.targetLevel || null } : null,
      stagingWaiting: w.sim.stagingPallets.filter(p=>p.status!=="done").length,
      putawaysDone: w.sim.putawaysCompleted,
    };
  })()`));
  await sleep(700);
  await shot("v-6c-staging-putaway");
  await ev("__wms.timeline.speed=1; __wms.timeline.reset();");
  console.log("walk distance in 1s at 5/60 Hz:", await ev(`[5,60].map(hz=>{
    const nav=__wms.nav;
    const test=Object.create(nav);
    test.mode="walk";test.keys=new Set(["KeyW"]);test.camera=nav.camera.clone();
    test.camera.position.set(0,1.65,0);test.velocity=nav.velocity.clone().set(0,0,0);
    test.colliders=[];test.bounds=null;test.yaw=0;
    for(let i=0;i<hz;i++) test.update(1/hz);
    return -test.camera.position.z;
  })`));
  for (const n of [2, 3, 4]) { await key("Digit" + n, 60); await sleep(4000); await shot("v-preset" + n); }
  await key("Digit2", 60); await sleep(2500);
  const before = await cam();
  await key("KeyW", 800); await sleep(500);
  console.log("orbit W move:", before, "->", await cam());
  await key("Digit4",60); await sleep(2000);
  // walk mode
  await key("KeyF", 60); await sleep(800);
  console.log("mode:", await ev("__wms.nav.mode"), "cam:", await cam(), "locked:", await ev("document.pointerLockElement!==null"));
  const wb = await cam();
  await key("KeyW", 1500); await sleep(400);
  const wa = await cam();
  console.log("walk W:", wb, "->", wa, "inCollider:", await ev("(()=>{const p=__wms.camera.position;return __wms.nav.collides(p.x,p.z)})()"));
  // walk long into a rack to test collision: aim at the busiest aisle preset then walk sideways (into the rack)
  await shot("v-walk");
  console.log("walk tooltip:", await tipText());
  await key("KeyF", 60); await sleep(500);
  console.log("back to:", await ev("__wms.nav.mode"));
  // aisle view hover in each mode
  await key("Digit4", 60); await sleep(3000);
  let tip = null;
  for (let y = 300; y < 650 && !tip; y += 30) for (let x = 300; x < 1100 && !tip; x += 40) {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); await sleep(40); tip = await tipText();
  }
  console.log("aisle hover (boxes/real):", tip);
  assert.match(tip || "",/SYNTHETIC/);
  await shot("v-aisle-hover");
  await ev("document.querySelector('.footwear_legend button[data-mode=picks]').click()"); await sleep(1500);
  await key("Digit1", 60); await sleep(3000);
  await shot("v-picks-overview");
  await ev("document.querySelector('[data-mode=stock]').click()"); await sleep(1200);
  await shot("v-stock");
  await ev("document.querySelector('[data-mode=picks]').click()");
  await ev("document.querySelector('.footwear_legend button[data-view=blocks]').click()"); await sleep(1500);
  await shot("v-blocks-picks");
  console.log("blocks calls:", await ev("__wms.renderer.info.render.calls"));
  await ev("document.getElementById('Reload').click()"); await sleep(6000);
  console.log("after reload:", await ev("JSON.stringify({view:__wms.viewMode,color:__wms.colorMode,small:__wms.stock.counts().small,children:__wms.scene.children.length})"));
  await ev("document.querySelector('.footwear_legend button[data-view=boxes]').click()");
  await ev("document.querySelector('.footwear_legend button[data-mode=real]').click()"); await sleep(1500);
  console.log("scene children after toggles:", await ev("__wms.scene.children.length"));
  for (const strategy of ["RANDOM", "CLASS-BASED", "DEDICATED", "HYBRID"]) {
    const name = "FOOTWEAR-" + strategy;
    if (name === depot) continue;
    await openDepot(url.origin + "/?debug&test=" + strategy, name);
    const result = await ev("[__wms.locs.length, __wms.stock.counts(), document.querySelector('.coverage').innerText]");
    console.log(name, result);
    require("node:assert/strict").equal(result[0], 2292);
  }
  await openDepot(url.origin + "/?test=production", "FOOTWEAR-RANDOM", false);
  const production = await ev("[!!document.querySelector('.fw_tools'),typeof window.__wms]");
  console.log("production HUD and debug:", production);
  require("node:assert/strict").deepEqual(production, [true, "undefined"]);
  console.log("LOGS:\n" + (logs.join("\n") || "(none)"));
  require("node:assert/strict").deepEqual(errors, []);
  ws.close();
  process.exitCode = logs.some(line => /^(EXC|console.error)/.test(line)) ? 1 : 0;
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (chrome.exitCode === null && chrome.pid) {
    const exited = new Promise(resolve => chrome.once("exit", resolve));
    chrome.kill();
    await exited;
  }
  fs.rmSync(profile, {recursive:true, force:true, maxRetries:8, retryDelay:150});
});
