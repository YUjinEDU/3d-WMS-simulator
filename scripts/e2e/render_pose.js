// Real-browser check of what the renderer draws between two sim ticks (Picking.syncFromSim).
//   1. Drives the page's own WarehouseSim tick by tick and, after each tick, renders it at alpha 0.25/0.5/0.75
//      (sim._accum = alpha * FIXED_DT, then picking.syncFromSim) and reads the REAL three.js world poses of each
//      picker rig and trolley group.
//   2. Feeds the same sim snapshot to the audit's emulation (scripts/audit_trolley_collisions.js emulateRender)
//      and requires it to match the browser to < 1 mm / 0.05 deg: that is what makes the audit's A5 numbers about
//      the browser and not about a port.
//   3. Requires zero trolley-vs-rack overlap in the poses the browser actually drew, and reports how many of the
//      sampled frames the pre-fix straight lerp would have drawn through a rack.
// Usage: BASE_URL=http://localhost:3041 node scripts/e2e/render_pose.js [outDir] [depot] [ticks]
const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");
const { launch, sleep } = require("./cdp");
const { emulateRender } = require("../audit_trolley_collisions");
const RC = require("../../src/core/sim/movement/rackClearance");

const dir = path.resolve(process.argv[2] || path.join(__dirname, "out"));
fs.mkdirSync(dir, { recursive: true });
const url = new URL(process.env.BASE_URL || "http://localhost:3041/");
url.searchParams.set("debug", "1");
const depot = process.argv[3] || "FOOTWEAR-RANDOM";
const TICKS = Number(process.argv[4] || 3600);
const CHUNK = 300;
// RENDER_MODE=legacy: run against a bundle built from the pre-fix Picking.js and expect the straight-lerp port to match it
// (and rack overlaps to show up). Used once to prove the emulation of the OLD renderer too; not part of verify.sh.
const LEGACY = process.env.RENDER_MODE === "legacy";
const ALPHAS = [0.25, 0.5, 0.75];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Runs in the page: advance `n` ticks, sample each tick at every alpha, return rows.
const SAMPLE = `(n, alphas) => {
  const w = __wms, sim = w.timeline.sim, pk = w.picking, FIX = 0.25, rows = [];
  const r5 = (v) => Math.round(v * 1e5) / 1e5;
  const wp = new (w.camera.position.constructor)();
  for (let k = 0; k < n; k++) {
    sim._accum = 0;
    sim.advance(FIX);
    const snap = [];
    for (let i = 0; i < sim.pickers.length; i++) {
      const sp = sim.pickers[i];
      if (!sp.active || sp.phase === "off_shift") continue;
      const st = sim.traffic.motion.states.get(sp.id);
      if (!st || !st.trolley) continue;
      const moving = !sp.isBlocked && (sp.phase === "travel" || sp.phase === "queue_unload" || sp.phase === "to_staging") && sp.prevX !== undefined;
      if (!moving && sim.simTime % 10 !== 0) continue; // all moving pickers, plus a 10 s sample of the rest
      const t = st.trolley, p = st.prevTrolley;
      snap.push({ i, sp: [sp.x, sp.z, sp.prevX, sp.prevZ, sp.heading, sp.prevHeading].map(r5), moving, phase: sp.phase,
        tr: [t.x, t.z, t.heading, t.parked ? 1 : 0].map(r5), prevTr: p ? [p.x, p.z, p.heading, p.parked ? 1 : 0].map(r5) : null });
    }
    if (!snap.length) continue;
    for (const alpha of alphas) {
      sim._accum = alpha * FIX;
      pk.syncFromSim(sim);
      for (const s of snap) {
        const u = pk.pickers[s.i];
        u.rig.updateMatrixWorld(true);
        u.rig.getWorldPosition(wp);
        const bx = wp.x, bz = wp.z, byaw = u.rig.rotation.y;
        u.trolley.group.updateMatrixWorld(true);
        u.trolley.group.getWorldPosition(wp);
        const e = u.trolley.group.matrixWorld.elements;
        rows.push({ tick: Math.round(sim.simTime / FIX), alpha, ...s, drawn: [bx, bz, byaw, wp.x, wp.z, Math.atan2(e[8], e[0])].map(r5) });
      }
    }
  }
  sim._accum = 0;
  return rows;
}`;

let cdp;
(async () => {
  const errors = [];
  cdp = await launch({ dir, bundleOrigin: url.origin, onEvent: (d) => {
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === "Runtime.consoleAPICalled" && ["error", "assert"].includes(d.params.type)) errors.push(d.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
  } });
  const { send, ev, shot, waitFor } = cdp;
  await send("Page.navigate", { url: url.href });
  const item = `[...document.querySelectorAll('#Depots li')].find(l=>l.textContent===${JSON.stringify(depot)})`;
  await waitFor(`!!${item}`);
  await ev(item + ".click()");
  await waitFor("!!(window.__wms?.timeline?.sim && __wms.picking && __wms.renderer.info.render.calls)");
  console.log("page build:", await ev("JSON.stringify(window.__BUILD__)"));
  await ev("(() => { const t = __wms.timeline; t.setPickerCount(3); t.paused = true; return true; })()");
  // the page derives the rack footprints lazily on the first routeStep, so advance until they exist
  let racksNow = null;
  for (let tries = 0; tries < 40 && !racksNow; tries++) {
    await ev(`(${SAMPLE})(20, [0.5])`);
    racksNow = JSON.parse(await ev("JSON.stringify(__wms.timeline.sim.traffic.racks || __wms.timeline.sim.traffic._derivedRacks || null)"));
  }
  assert.ok(racksNow && racksNow.length > 20, "page rack footprints not available");

  const stats = { frames: 0, moving: 0, maxPosM: 0, maxAngDeg: 0, rackOverlapFrames: 0, bodyRackFrames: 0, worstRackCm: 0, legacyOverlap: 0, backedOff: 0 };
  const bad = [];
  for (let done = 0; done < TICKS; done += CHUNK) {
    const rows = await ev(`(${SAMPLE})(${Math.min(CHUNK, TICKS - done)}, ${JSON.stringify(ALPHAS)})`);
    for (const row of rows) {
      const [x, z, px, pz, h, ph] = row.sp;
      const rec = {
        x, z, prevX: px, prevZ: pz, heading: h, prevHeading: ph, moving: row.moving, src: "sim-fresh",
        tr: { x: row.tr[0], z: row.tr[1], h: row.tr[2], parked: !!row.tr[3] },
        prevTr: row.prevTr ? { x: row.prevTr[0], z: row.prevTr[1], h: row.prevTr[2], parked: !!row.prevTr[3] } : null,
      };
      const emu = emulateRender(rec, row.alpha, racksNow, LEGACY);
      const [bx, bz, byaw, tx, tz, tyaw] = row.drawn;
      // three.js rotation.y = -heading; the trolley world yaw is -th
      const dPos = Math.max(Math.hypot(emu.body.x - bx, emu.body.z - bz), Math.hypot(emu.tr.x - tx, emu.tr.z - tz));
      const dAng = Math.max(Math.abs(wrap(-emu.bodyH - byaw)), Math.abs(wrap(-emu.tr.h - tyaw)));
      stats.frames++;
      if (row.moving) stats.moving++;
      stats.maxPosM = Math.max(stats.maxPosM, dPos);
      stats.maxAngDeg = Math.max(stats.maxAngDeg, dAng * 180 / Math.PI);
      if (dPos > 1e-3 || dAng > 0.05 * Math.PI / 180) bad.push({ tick: row.tick, alpha: row.alpha, dPos, dAng });
      // the pose the browser really drew, vs the racks (heading in math convention = -yaw)
      const pen = RC.trolleyRackOverlap(tx, tz, -tyaw, racksNow).pen;
      if (pen > 1e-9) { stats.rackOverlapFrames++; stats.worstRackCm = Math.max(stats.worstRackCm, pen * 100); }
      if (RC.bodyRackOverlap(bx, bz, racksNow).pen > 1e-9) stats.bodyRackFrames++;
      const leg = emulateRender(rec, row.alpha, racksNow, true);
      if (RC.trolleyRackOverlap(leg.tr.x, leg.tr.z, leg.tr.h, racksNow).pen > 1e-9) stats.legacyOverlap++;
      if (Math.hypot(leg.tr.x - emu.tr.x, leg.tr.z - emu.tr.z) > 1e-6 || Math.abs(wrap(leg.tr.h - emu.tr.h)) > 1e-6) stats.backedOff++;
    }
  }
  await shot("render-pose");
  console.log(`frames ${stats.frames} (${stats.moving} of moving pickers), ${TICKS} ticks, depot ${depot}, 3 pickers`);
  console.log(`emulation vs browser: max position difference ${(stats.maxPosM * 1000).toFixed(3)} mm, max heading difference ${stats.maxAngDeg.toFixed(4)} deg, ${bad.length} frames outside 1 mm / 0.05 deg`);
  console.log(`browser-drawn trolley vs racks: ${stats.rackOverlapFrames} overlapping frames (worst ${stats.worstRackCm.toFixed(2)} cm)`);
  console.log(`browser-drawn body vs racks: ${stats.bodyRackFrames} overlapping frames`);
  console.log(`pre-fix straight lerp over the same snapshots: ${stats.legacyOverlap} frames through a rack; renderer changed ${stats.backedOff} frames`);
  assert.deepEqual(errors, []);
  assert.equal(bad.length, 0, "emulation differs from the browser: " + JSON.stringify(bad.slice(0, 3)));
  if (!LEGACY) assert.equal(stats.bodyRackFrames, 0, "browser drew a picker body inside a rack");
  if (LEGACY) assert.ok(stats.rackOverlapFrames > 0, "legacy bundle drew no overlap; sample too short?");
  else assert.equal(stats.rackOverlapFrames, 0, "browser drew a trolley through a rack");
  assert.ok(stats.legacyOverlap >= 1, "sample contains no corner-cutting frame, run more ticks (third arg)");
  console.log("render_pose: PASS");
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => cdp?.close());
