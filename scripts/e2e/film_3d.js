"use strict";
// Five short films of the 3D warehouse for the front page, made from the page as it is (no film code in src/): the arrival
// over the yard into the hall, one picker at a shelf, the routes from above, the wait at an aisle, packing and the dock.
//
// Smooth however slowly the machine draws: the page's clock is the film's. Before the page loads, a script (CDP
// Page.addScriptToEvaluateOnNewDocument) takes over requestAnimationFrame and performance.now; once armed, a frame is
// drawn only when this script asks for it, with exactly 1/FPS s since the last one, so the simulator, the eased flights
// and the drawing move one fixed step per film frame. A visitor's page is not changed: the shim exists only in this
// script's Chrome. The page is driven through what ?debug gives every e2e script (window.__wms).
//
// What is filmed is what the simulator plays: the page's own run (browser profile, seed 9173, N pickers, play pressed
// at tick 0), fast-forwarded to the tick of each shot. Every shot names its tick and the checkpoint the page must reach
// there (found headless by scripts/e2e/film_3d_find.js); a page whose run differs fails here instead of filming
// something else.
//
//   npm run build && node scripts/e2e/film_3d.js [--shot=name,...] [outDir]   Chrome via CHROME_PATH, ffmpeg on PATH
//   node scripts/e2e/film_3d.js --assemble [--shot=...] [outDir]             films again from the frames kept in outDir
// outDir defaults to scripts/e2e/out/film3d. Per shot: 3d-<name>.webp, .gif, .jpg (the still), .mp4 (to look at), a
// contact sheet sheet-<name>.jpg and numbers in film3d.json. Exit 1 when a shot is over its limits or the page's run
// is not the one the shot was chosen in.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "../..");
const PAGE = {
  query: "?debug=1&lang=en",
  depot: "FOOTWEAR-RANDOM",
  list: "#Depots li",
  ready: "!!(window.__wms && window.__wms.timeline && window.__wms.timeline.sim)",
};
const FPS = 20;                      // drawn frames per film second (WebP, MP4); the GIF takes every second one
const LIMIT = { bytes: 1.8 * 1024 * 1024, still: 250 * 1024, minSec: 5, maxSec: 8 };
const RUN = { strategy: "RANDOM", seed: 9173, pickers: 6 }; // the page's default run, with six pickers

// ---------------------------------------------------------------- the shots
// tick: the sim tick the shot starts at (play pressed at 0). speed: sim seconds per film second. check: the page's
// checkpoint at that tick (film_3d_find.js --at <pickers> <tick>). camera(f, w, S): runs in the page before each frame,
// f = {i, n, u (0..1), sec}; returns {pos, target, fov} or {top: {x, z, halfH}}. S keeps what it needs between frames.
// subjects(w): sim agents whose place on the screen is measured (in frame, step per frame).
const SHOTS = [
  {
    name: "arrival", tick: 7300, speed: 1, sec: 7.5, size: [1200, 675], still: 0.97,
    // Over the yard with the trucks at the docks, over the east wall above the eaves (the roof is off from up there),
    // down into the hall only once inside it: the walls and the ceiling switch on below the eaves (exterior.js).
    camera: (f, w, S) => {
      const B = w.building.bounds, k = [
        [[B.east + 46, 27, 6], [B.east - 4, 0, -12]],
        [[B.east + 16, 21, 9], [30, 0, -4]],
        [[36, 13.5, 14], [20, 0.5, 3]],
        [[24, 4.4, 17.5], [12, 1.1, 6.5]],
      ];
      return { ...S.lib.spline(k, S.lib.ease(f.u)), fov: 52 };
    },
    subjects: () => [],
  },
  {
    name: "picker", tick: 308, speed: 1.85, sec: 8, size: [1200, 675], still: 0.62, picker: "P2", dir: 1, side: 1,
    // P2 walks east along aisle R:9 (z 2.26), stops at x 10.28 (tick 319) and picks from the shelf on its north side for
    // 12.3 s (search 4.8, touch 4.6, scan 2.9). The camera is behind and beside it, away from that shelf, so that the
    // hands are seen.
    camera: (f, w, S) => {
      const L = S.lib, p = L.rig(S.shot.picker), k = 1 - Math.exp(-L.dt / 0.45);
      if (S.x === undefined) Object.assign(S, { x: p.x, dir: S.shot.dir, z: p.z, side: S.shot.side });
      S.x += (p.x - S.x) * k;
      return { pos: [S.x - S.dir * 2.5, 1.95, S.z + S.side * 0.32], target: [S.x + S.dir * 1.1, 0.95, S.z - S.side * 0.25], fov: 50 };
    },
    subjects: (w, S) => [S.shot.picker],
  },
  {
    name: "routes", tick: 400, speed: 4, sec: 7, size: [1200, 675], still: 0.5,
    // The page's top view over the picking aisles: each route in its picker's colour, the stops numbered.
    camera: () => ({ top: { x: 0, z: 0, halfH: 27 } }),
    subjects: (w) => w.sim.pickers.filter((p) => p.active).map((p) => p.id),
  },
  {
    name: "wait", tick: 13850, speed: 2.2, sec: 7.5, size: [1200, 675], still: 0.3, waiter: "P2", blocker: "P6",
    // P6 picks just inside the east mouth of aisle R:4 (x 21.7, z -12.7); P2, coming along the east corridor, gives way
    // at the aisle end (24, -7) from tick 13859 to 13881, P6 comes out south, P2 goes in about 7 s later.
    camera: () => ({ pos: [31, 6.2, -3.5], target: [21.5, 0.5, -11.5], fov: 50 }),
    subjects: (w, S) => [S.shot.waiter, S.shot.blocker],
  },
  {
    name: "dock", tick: 7300, speed: 1.5, sec: 7.5, size: [1200, 675], still: 0.5,
    // Packers at the benches, cartons on the take-away line, the dock worker with a pallet to truck B.
    camera: () => ({ pos: [20, 9, 15], target: [35, 0.5, -6], fov: 52 }),
    subjects: () => [],
  },
];
const CHECKS = require("./film_3d_checks.json"); // tick -> checkpoint fields, from film_3d_find.js --at

// ---------------------------------------------------------------- in the page
// The clock: until armed it passes through; armed, frames run only from __filmClock.frame(ms).
const CLOCK = `(() => {
  const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window), now = performance.now.bind(performance);
  let armed = false, t = 0, queue = new Map(), id = 1e9;
  performance.now = () => armed ? t : now();
  window.requestAnimationFrame = (cb) => { if (!armed) return raf(cb); queue.set(++id, cb); return id; };
  window.cancelAnimationFrame = (n) => { queue.delete(n); caf(n); };
  window.__filmClock = {
    arm() { if (!armed) { t = now(); armed = true; } return true; },
    frame(ms) { t += ms; const q = [...queue.values()]; queue.clear(); for (const cb of q) cb(t); return q.length; },
  };
})();`;
// Only the canvas, the whole window.
const CSS = `body > *:not(#SceneSimulation), #SceneSimulation > *:not(#SimulationContainer), #SimulationContainer > *:not(canvas),
  .wm_header, .fw_tools, .fw_hud, #BuildInfo, #DepotInfo { display: none !important; }
  #SimulationContainer { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; top: 0 !important; left: 0 !important; }`;

// Runs in the page once: helpers for the cameras, the setup of the run, the frame step.
function pageSetup(css, run) {
  const w = window.__wms, t = w.timeline, V = w.camera.position.constructor;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  const lib = {
    dt: 0,
    ease: (u) => u * u * u * (u * (u * 6 - 15) + 10),
    lerp: (a, b, u) => a.map((x, i) => x + (b[i] - x) * u),
    // Catmull-Rom through the keys [[pos, target], ...] at u in 0..1 (centripetal enough for a few far-apart keys).
    spline(keys, u) {
      const n = keys.length - 1, s = Math.min(n - 1e-9, Math.max(0, u * n)), i = Math.floor(s), x = s - i;
      const at = (j) => keys[Math.max(0, Math.min(n, j))];
      const cr = (a, b, c, d) => a.map((_, m) => 0.5 * ((2 * b[m]) + (-a[m] + c[m]) * x + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * x * x + (-a[m] + 3 * b[m] - 3 * c[m] + d[m]) * x * x * x));
      return { pos: cr(at(i - 1)[0], at(i)[0], at(i + 1)[0], at(i + 2)[0]), target: cr(at(i - 1)[1], at(i)[1], at(i + 1)[1], at(i + 2)[1]) };
    },
    // Where the picker is drawn (between ticks, as the page draws it).
    rig(id) { const i = w.sim.pickers.findIndex((p) => p.id === id); return w.picking.pickers[i].rig.position; },
    aisleZ(p) { const zs = w.sim.traffic.aisleZs; return zs.reduce((a, b) => Math.abs(b - p.z) < Math.abs(a - p.z) ? b : a); },
  };
  const small = document.createElement("canvas");
  small.width = 96; small.height = 54;
  const g = small.getContext("2d", { willReadFrequently: true });
  let before = null;
  window.__film = {
    lib,
    // The page's run as at load, with `pickers` and play pressed at tick 0; returns the recording's initial scenario.
    start(pickers) {
      window.__filmClock.arm();
      t.pickerCount = pickers;
      t.reset(true);
      t.speed = 1;
      t.running = true;
      t.paused = false;
      t.display();
      return t.recording.initial;
    },
    // Tick by tick (the page's own update, nothing drawn) until `tick`; returns the checkpoint fields there.
    until(tick, most) {
      for (let n = 0; n < most && w.sim.tickCount < tick; n++) t.update(0.25);
      return w.sim.tickCount;
    },
    checkpoint() {
      let actual = 0, recorded = 0, weight = 0, index = 0;
      for (const cells of w.sim.trueInventory.locations.values()) for (const cell of cells) {
        const sys = w.sim.wms.getSystemQty(cell), count = w.sim.reserved.get(cell) || 0;
        actual += cell.qty; recorded += sys; weight += (++index) * (cell.qty + sys * 97 + count * 8191);
      }
      const k = w.sim.getKpis();
      return { tick: w.sim.tickCount, actual, recorded, weight, picked: k.inventory.picked, trips: k.completedTrips };
    },
    shot(shot) { this.S = { lib, shot }; this.cam = eval("(" + shot.camera + ")"); this.who = eval("(" + shot.subjects + ")"); t.speed = shot.speed; before = null; },
    // One film frame: the camera, then exactly one page frame of 1/fps s; returns what was measured in it.
    step(i, n, fps) {
      const f = { i, n, u: n > 1 ? i / (n - 1) : 0, sec: i / fps };
      lib.dt = 1 / fps;
      const c = this.cam(f, w, this.S), nav = w.nav;
      if (c.top) {
        if (nav.mode !== "top") nav.setMode("top");
        nav.topCenter.set(c.top.x, 0, c.top.z);
        nav.topHalfH = c.top.halfH;
        nav.syncOrtho();
      } else {
        if (nav.mode !== "orbit") nav.setMode("orbit");
        const cam = nav.camera;
        if (c.fov && cam.fov !== c.fov) { cam.fov = c.fov; cam.updateProjectionMatrix(); }
        cam.position.set(...c.pos);
        nav.orbit.target.set(...c.target);
        nav.orbit.update();
        nav.dirty = true;
      }
      w.camera = nav.activeCamera;
      w.hoverDirty = true;
      w.renderer.shadowMap.needsUpdate = true; // people's shadows move with them (the page renews them only when the scene changes)
      const ran = window.__filmClock.frame(1000 / fps);
      // Measured from the drawing buffer in the same task as the drawing: light and the change since the frame before.
      g.drawImage(w.renderer.domElement, 0, 0, small.width, small.height);
      const px = g.getImageData(0, 0, small.width, small.height).data;
      let lum = 0, diff = 0;
      for (let p = 0; p < px.length; p += 4) {
        const y = 0.2126 * px[p] + 0.7152 * px[p + 1] + 0.0722 * px[p + 2];
        lum += y;
        if (before) diff += Math.abs(y - before[p >> 2]);
      }
      const ys = new Float32Array(px.length >> 2);
      for (let p = 0; p < px.length; p += 4) ys[p >> 2] = 0.2126 * px[p] + 0.7152 * px[p + 1] + 0.0722 * px[p + 2];
      const first = before === null;
      before = ys;
      const cam = w.camera, out = { ran, tick: w.sim.tickCount, lum: +(lum / ys.length).toFixed(1), diff: first ? null : +(diff / ys.length).toFixed(2), subjects: {} };
      for (const id of this.who(w, this.S)) {
        const i = w.sim.pickers.findIndex((p) => p.id === id);
        if (i < 0) continue;
        const r = w.picking.pickers[i].rig.position, head = new V(r.x, 1.8, r.z).project(cam), feet = new V(r.x, 0, r.z).project(cam);
        out.subjects[id] = { head: [+head.x.toFixed(3), +head.y.toFixed(3)], feet: [+feet.x.toFixed(3), +feet.y.toFixed(3)], phase: w.sim.pickers[i].phase };
      }
      out.cam = cam.isOrthographicCamera ? null : [cam.position.x, cam.position.y, cam.position.z].map((v) => +v.toFixed(2));
      return out;
    },
  };
  return { initial: null, run };
}

// ---------------------------------------------------------------- film from frames (no browser)
const has = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: "ignore" }); return !r.error && r.status === 0; };
const FFMPEG = process.env.FFMPEG || "ffmpeg";
function ffmpeg(args) {
  const r = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });
  if (r.error || r.status !== 0) throw Error(`ffmpeg failed: ${r.error ? r.error.message : "exit " + r.status} (${args.join(" ").slice(0, 200)})`);
}
const size = (f) => fs.statSync(f).size;

/** WebP, GIF, still, MP4 and contact sheet of one shot from its frames; the first rung of each ladder under the limit. */
function encode(dir, shot, frames) {
  const seq = path.join(dir, `frames-${shot.name}`), input = ["-framerate", String(FPS), "-i", path.join(seq, "%05d.png")];
  const base = path.join(dir, `3d-${shot.name}`), made = {};
  // WebP: lossy, every frame.
  for (const [width, q] of [[1200, 70], [1200, 58], [1080, 52], [960, 48], [880, 42], [800, 38]]) {
    ffmpeg([...input, "-vf", `scale=${width}:-2:flags=lanczos`, "-c:v", "libwebp_anim", "-lossless", "0", "-q:v", String(q),
      "-compression_level", "6", "-preset", "picture", "-loop", "0", base + ".webp"]);
    made.webp = { width, q, bytes: size(base + ".webp") };
    if (made.webp.bytes <= LIMIT.bytes) break;
  }
  // GIF: every second frame, one palette for the film.
  for (const [width, colors] of [[960, 160], [880, 128], [800, 112], [720, 96], [640, 96], [560, 80], [480, 64]]) {
    ffmpeg([...input, "-vf", `fps=${FPS / 2},scale=${width}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle`,
      "-loop", "0", base + ".gif"]);
    made.gif = { width, colors, fps: FPS / 2, bytes: size(base + ".gif") };
    if (made.gif.bytes <= LIMIT.bytes) break;
  }
  // The still: one frame as JPEG, 1200 px.
  const still = Math.min(frames.length - 1, Math.round(shot.still * (frames.length - 1)));
  for (const q of [2, 3, 4, 5, 6, 8, 10]) {
    ffmpeg(["-i", path.join(seq, `${String(still).padStart(5, "0")}.png`), "-q:v", String(q), base + ".jpg"]);
    made.jpg = { frame: still, q, bytes: size(base + ".jpg") };
    if (made.jpg.bytes <= LIMIT.still) break;
  }
  ffmpeg([...input, "-vf", "scale=1200:-2:flags=lanczos", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", base + ".mp4"]);
  made.mp4 = { bytes: size(base + ".mp4") };
  // Twelve frames spread over the film, 4 x 3, to look at without playing it.
  const every = Math.max(1, Math.floor(frames.length / 12));
  ffmpeg([...input, "-vf", `select='not(mod(n\\,${every}))',scale=400:-2,tile=4x3`, "-frames:v", "1", "-q:v", "4", path.join(dir, `sheet-${shot.name}.jpg`)]);
  return made;
}

/** Numbers of one shot from what step() measured: what a person would see as faults. */
function judge(shot, frames) {
  const diffs = frames.map((f) => f.diff).filter((d) => d !== null), mean = diffs.reduce((a, b) => a + b, 0) / Math.max(1, diffs.length);
  const jumps = diffs.map((d, i) => [i + 1, d]).filter(([, d]) => d > Math.max(4, 3 * mean)); // a frame far more changed than the rest
  const lum = frames.map((f) => f.lum);
  const subjects = {};
  for (const f of frames) for (const [id, s] of Object.entries(f.subjects)) {
    const o = subjects[id] || (subjects[id] = { frames: 0, inFrame: 0, cut: 0, steps: [], last: null, phases: {} });
    o.frames++;
    const inside = (p) => Math.abs(p[0]) <= 1 && Math.abs(p[1]) <= 1;
    if (inside(s.head) && inside(s.feet)) o.inFrame++;
    else if (inside(s.head) || inside(s.feet)) o.cut++;
    if (o.last) o.steps.push(Math.hypot(s.feet[0] - o.last[0], s.feet[1] - o.last[1]) * shot.size[0] / 2);
    o.last = s.feet;
    o.phases[s.phase] = (o.phases[s.phase] || 0) + 1;
  }
  for (const o of Object.values(subjects)) {
    const st = o.steps.sort((a, b) => a - b);
    o.stepPx = { median: +(st[st.length >> 1] || 0).toFixed(1), max: +(st[st.length - 1] || 0).toFixed(1) };
    delete o.steps; delete o.last;
  }
  return { meanDiff: +mean.toFixed(2), jumps: jumps.slice(0, 10), lum: { min: Math.min(...lum), max: Math.max(...lum), first: lum[0], last: lum[lum.length - 1] },
    loopDiff: null, subjects, ticks: [frames[0].tick, frames[frames.length - 1].tick] };
}

function assemble(dir, names) {
  const report = fs.existsSync(path.join(dir, "film3d.json")) ? JSON.parse(fs.readFileSync(path.join(dir, "film3d.json"), "utf8")) : { fps: FPS, run: RUN, shots: {} };
  const problems = [];
  for (const shot of SHOTS.filter((s) => names.includes(s.name))) {
    const kept = path.join(dir, `frames-${shot.name}`, "frames.json");
    if (!fs.existsSync(kept)) { problems.push(`${shot.name}: no frames in ${path.dirname(kept)}`); continue; }
    const { frames, initial, check, msPerFrame } = JSON.parse(fs.readFileSync(kept, "utf8"));
    const made = encode(dir, shot, frames), seen = judge(shot, frames);
    report.shots[shot.name] = { seed: initial.seed, pickers: initial.pickers, tick: shot.tick, simSec: shot.tick / 4, speed: shot.speed,
      filmSec: +(frames.length / FPS).toFixed(2), size: shot.size, msPerFrame, check, made, seen };
    if (made.webp.bytes > LIMIT.bytes) problems.push(`${shot.name}: WebP ${made.webp.bytes} bytes`);
    if (made.gif.bytes > LIMIT.bytes) problems.push(`${shot.name}: GIF ${made.gif.bytes} bytes`);
    if (made.jpg.bytes > LIMIT.still) problems.push(`${shot.name}: still ${made.jpg.bytes} bytes`);
    const sec = frames.length / FPS;
    if (sec < LIMIT.minSec - 0.01 || sec > LIMIT.maxSec + 0.01) problems.push(`${shot.name}: ${sec} s long`);
  }
  fs.writeFileSync(path.join(dir, "film3d.json"), JSON.stringify(report, null, 1));
  return { report, problems };
}

// ---------------------------------------------------------------- frames from the page (Chrome)
async function record(out, names) {
  const { launch } = require("./cdp");
  const { start } = require("../../serve");
  const dist = path.join(ROOT, "dist");
  if (!fs.existsSync(path.join(dist, "index.html"))) throw Error("dist/ is missing: run npm run build first");
  const { server, url } = await start({ root: dist, host: "127.0.0.1", port: 0 });
  const errors = [];
  try {
    for (const shot of SHOTS.filter((s) => names.includes(s.name))) {
      const [W, H] = shot.size, keep = path.join(out, `frames-${shot.name}`);
      fs.rmSync(keep, { recursive: true, force: true });
      fs.mkdirSync(keep, { recursive: true });
      const cdp = await launch({ dir: out, windowSize: `${W},${H}`, onEvent: (d) => {
        if (d.method === "Runtime.exceptionThrown") errors.push(`${shot.name}: ` + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
      } });
      const { send, ev, waitFor } = cdp;
      try {
        await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
        await send("Page.addScriptToEvaluateOnNewDocument", { source: CLOCK });
        await send("Page.navigate", { url: url + "/" + PAGE.query });
        await waitFor(`!!document.querySelector(${JSON.stringify(PAGE.list)})`, 30000);
        await ev(`[...document.querySelectorAll(${JSON.stringify(PAGE.list)})].find((l) => l.textContent.includes(${JSON.stringify(PAGE.depot)})).click()`);
        await waitFor(PAGE.ready, 90000);
        await ev("document.fonts.ready.then(() => true)");
        await ev(`(${pageSetup})(${JSON.stringify(CSS)}, ${JSON.stringify(RUN)})`);
        const initial = await ev(`__film.start(${RUN.pickers})`);
        if (initial.seed !== RUN.seed || initial.strategy !== RUN.strategy || initial.pickers !== RUN.pickers)
          throw Error(`${shot.name}: the page's run is ${JSON.stringify(initial)}, not ${JSON.stringify(RUN)}`);
        await ev("(window.dispatchEvent(new Event('resize')), true)");
        const t0 = Date.now();
        while ((await ev(`__film.until(${shot.tick}, 2000)`)) < shot.tick);
        const check = await ev("__film.checkpoint()"), want = CHECKS[RUN.pickers + ":" + shot.tick];
        console.log(`${shot.name}: tick ${check.tick} in ${((Date.now() - t0) / 1000).toFixed(0)} s`, JSON.stringify(check));
        if (!want) console.error(`${shot.name}: no checkpoint for ${RUN.pickers}:${shot.tick} in film_3d_checks.json; run film_3d_find.js --at`);
        else for (const k of Object.keys(want)) if (want[k] !== check[k]) throw Error(`${shot.name}: the page's run differs from the one the shot was chosen in at tick ${shot.tick}: ${k} ${check[k]} != ${want[k]}`);
        await ev(`(__film.shot({ ...${JSON.stringify({ ...shot, camera: undefined, subjects: undefined })}, camera: ${JSON.stringify(String(shot.camera))}, subjects: ${JSON.stringify(String(shot.subjects))} }), true)`);
        const n = Math.round(shot.sec * FPS), frames = [], t1 = Date.now();
        for (let i = 0; i < n; i++) {
          const m = await ev(`__film.step(${i}, ${n}, ${FPS})`);
          if (!m.ran) throw Error(`${shot.name}: the page drew nothing at frame ${i}`);
          const s = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
          const file = `${String(i).padStart(5, "0")}.png`;
          fs.writeFileSync(path.join(keep, file), Buffer.from(s.data, "base64"));
          frames.push({ file, ...m });
        }
        const msPerFrame = Math.round((Date.now() - t1) / n);
        fs.writeFileSync(path.join(keep, "frames.json"), JSON.stringify({ initial, check, msPerFrame, frames }, null, 1));
        console.log(`${shot.name}: ${n} frames, ${msPerFrame} ms each`);
      } finally { await cdp.close(); }
    }
  } finally { server.close(); }
  if (errors.length) throw Error("errors on the page: " + errors.join(" | "));
}

if (require.main === module) (async () => {
  const argv = process.argv.slice(2), ASSEMBLE = argv.includes("--assemble");
  const pick = argv.find((a) => a.startsWith("--shot="));
  const names = pick ? pick.slice(7).split(",") : SHOTS.map((s) => s.name);
  for (const n of names) if (!SHOTS.some((s) => s.name === n)) throw Error("no shot " + n);
  const out = path.resolve(argv.find((a) => !a.startsWith("--")) || path.join(__dirname, "out", "film3d"));
  fs.mkdirSync(out, { recursive: true });
  if (!has(FFMPEG, ["-version"])) throw Error("ffmpeg is needed (FFMPEG=<path>)");
  if (!ASSEMBLE) await record(out, names);
  const { report, problems } = assemble(out, names);
  for (const n of names) {
    const s = report.shots[n];
    if (s) console.log(`${n}: webp ${(s.made.webp.bytes / 1024).toFixed(0)} kB (${s.made.webp.width} px q${s.made.webp.q}), gif ${(s.made.gif.bytes / 1024).toFixed(0)} kB (${s.made.gif.width} px), jpg ${(s.made.jpg.bytes / 1024).toFixed(0)} kB; ${s.filmSec} s, tick ${s.tick} x${s.speed}; ${JSON.stringify(s.seen)}`);
  }
  if (problems.length) { console.error(problems.join("\n")); process.exitCode = 1; }
})().catch((e) => { console.error(e.stack || e.message); process.exitCode = 1; });

module.exports = { SHOTS, RUN, FPS };
