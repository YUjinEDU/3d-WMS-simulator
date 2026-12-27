"use strict";
// Still pictures of the 3D page for the README, in English and Korean: the page's own run (random slotting, seed 9173,
// 6 pickers, the same run as film_3d.js) played to minute 57:44 (tick 13855), where every picker is on a round, then
//   <lang>-floor.png    the floor plan with the workers' places
//   <lang>-heat.png     the same plan as the congestion map (waits per aisle)
//   <lang>-office.png   the supervisor office in 3D, with the WMS board on its wall
//   <lang>-scene.png    the 3D view with the side panel
// at 1440 x 900, into scripts/e2e/out/readme-stills/ (CI: the artifact readme-stills, a commit with [film:3d]).
//   npm run build && node scripts/e2e/readme_stills.js [outDir]     Chrome via CHROME_PATH
const fs = require("fs");
const path = require("path");
const { launch, sleep } = require("./cdp");
const depotUrl = require("./depotUrl");

const ROOT = path.resolve(__dirname, "../..");
const TICK = 13855, PICKERS = 6, SIZE = [1440, 900];

(async () => {
  const out = path.resolve(process.argv[2] || path.join(__dirname, "out", "readme-stills"));
  fs.mkdirSync(out, { recursive: true });
  const { start } = require("../../serve");
  const dist = path.join(ROOT, "dist");
  if (!fs.existsSync(path.join(dist, "index.html"))) throw Error("dist/ is missing: run npm run build first");
  const { server, url } = await start({ root: dist, host: "127.0.0.1", port: 0 });
  const errors = [];
  const cdp = await launch({ dir: out, windowSize: SIZE.join(","), onEvent: (d) => {
    if (d.method === "Runtime.exceptionThrown") errors.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
  } });
  const { send, ev, waitFor } = cdp;
  const shot = async (name) => {
    const s = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(out, name + ".png"), Buffer.from(s.data, "base64"));
    console.log("readme stills:", name);
  };
  try {
    await send("Emulation.setDeviceMetricsOverride", { width: SIZE[0], height: SIZE[1], deviceScaleFactor: 1, mobile: false });
    for (const lang of ["en", "ko"]) {
      await ev("try { localStorage.clear() } catch (e) {}").catch(() => {});
      await send("Page.navigate", { url: depotUrl(`${url}/3d/?debug=1&lang=${lang}`, "FOOTWEAR-RANDOM") });
      await waitFor("!!(window.__wms && window.__wms.timeline && window.__wms.timeline.sim)", 90000);
      await ev("document.fonts.ready.then(() => true)");
      // The run of film_3d.js: 6 pickers, play pressed at tick 0, played tick by tick (nothing drawn) to the minute.
      const seed = await ev(`(() => { const w = __wms, t = w.timeline; t.pickerCount = ${PICKERS}; t.reset(true); t.speed = 1; t.running = true; t.paused = false; t.display(); return t.recording.initial.seed; })()`);
      if (seed !== 9173) throw Error(`${lang}: the page's run has seed ${seed}, not 9173`);
      while ((await ev(`(() => { const w = __wms; for (let n = 0; n < 2000 && w.sim.tickCount < ${TICK}; n++) w.timeline.update(0.25); return w.sim.tickCount; })()`)) < TICK);
      await ev("(() => { const w = __wms, t = w.timeline; t.paused = true; t.display(); w.hoverDirty = true; return true; })()");
      await sleep(1500);
      await shot(`${lang}-scene`);
      await ev("document.querySelector('[data-tab=\"floor\"]').click()");
      await sleep(800);
      await ev("document.querySelector('[data-mode=\"workers\"]')?.click()");
      await sleep(800);
      await shot(`${lang}-floor`);
      await ev("document.querySelector('[data-mode=\"heat\"]')?.click()");
      await sleep(800);
      await shot(`${lang}-heat`);
      await ev("document.querySelector('[data-tab=\"scene\"]').click()");
      await sleep(500);
      await ev("(__wms.goPreset(5), true)");
      await sleep(3500); // the camera's flight to the office
      await shot(`${lang}-office`);
    }
  } finally {
    await cdp.close();
    server.close();
  }
  if (errors.length) throw Error("errors on the page: " + errors.join(" | "));
})().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
