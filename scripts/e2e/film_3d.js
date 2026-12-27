"use strict";
// Short films of the 3D warehouse for the front page, made from the page as it is (no film code in src/): the arrival
// over the yard into the hall, one picker at a shelf, the wait at an aisle, the hall from above, the packing line, a reach
// truck refilling a shelf, the scan with the PDA close up.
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
// contact sheet sheet-<name>.jpg and numbers in film3d.json. Exit 1 when a shot is over its limits (WebP and GIF 1.8 MB, the arrival's WebP 2.5 MB, the still 250 kB; 5 to 8 s, the
// arrival 9) or the page's run
// is not the one the shot was chosen in.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const depotUrl = require("./depotUrl");

const { PATHS } = require("./addresses");
const ROOT = path.resolve(__dirname, "../..");
const PAGE = {
  query: "?debug=1&lang=en",
  depot: "FOOTWEAR-RANDOM",
  ready: "!!(window.__wms && window.__wms.timeline && window.__wms.timeline.sim)",
};
const FPS = 20;                      // drawn frames per film second (WebP, MP4); the GIF takes every second one
const LIMIT = { bytes: 1.8e6, still: 250e3, minSec: 5, maxSec: 8 };
const RUN = { strategy: "RANDOM", seed: 9173, pickers: 6 }; // the page's default run, with six pickers

// ---------------------------------------------------------------- the shots
// tick: the sim tick the shot starts at (play pressed at 0). speed: sim seconds per film second. check: the page's
// checkpoint at that tick (film_3d_find.js --at <pickers> <tick>). camera(f, w, S): runs in the page before each frame,
// f = {i, n, u (0..1), sec}; returns {pos, target, fov} or {top: {x, z, halfH}}. S keeps what it needs between frames.
// subjects(w): sim agents whose place on the screen is measured (in frame, step per frame).
const SHOTS = [
  {
    name: "arrival", tick: 7300, speed: 1, sec: 7, fps: 15, size: [1200, 514], still: 0.99, hide: ["pickNumbers"], maxBytes: 5e6, gifBytes: 2e6,
    // 960 px or more (the README draws it 830 wide); a key frame every 4 frames: when every frame moves they cost no more,
    // and the plain floor of the dive breaks into blocks less (worst 32 px block 9.8 against 16.4 at q 66, round 5's frames).
    ladder: [[1200, 72], [1080, 72], [1080, 66], [960, 72], [960, 66], [960, 60]], keyEvery: 4,
    // Over the yard with the trucks at the docks, over the east wall above the eaves (the roof is off from up there) midway
    // between two of its columns (z -1.3 and 6.3; over one, its top fills the picture), into the hall through the gap in
    // the line of columns at x 29 (none between z -8.3 and 14.2; 10 m from both), below the eaves only once inside and
    // looking steeply down, more than 3 m from any lamp or sprinkler main: the walls and the ceiling switch on below
    // the eaves (exterior.js, building.js), and nothing of them is then in the picture. On to the packers at benches 3
    // and 4, then a second still. Moving from the first frame, which already has the trucks at doors B and C (z -14.0
    // and -7.7) in it; the keys at times in proportion to the way between them, so the camera goes as fast down to the
    // floor as over the yard.
    camera: (f, w, S) => {
      const B = w.building.bounds, fly = 6, k = [
        [[B.east + 20, 16, -2], [B.east - 1, 0, -11]],
        [[B.east + 6.5, 15, 2.5], [32, 0, -1]],
        [[31.5, 10.0, 3.2], [25, 0.5, 3.8]],
        [[26.0, 5.6, 3.0], [19.5, 0.8, 4.8]],
        [[22.8, 2.7, 10.6], [17.0, 1.05, 5.0]],
      ], u = Math.min(1, f.sec / fly);
      return { ...S.lib.spline(k, 1 - Math.pow(1 - u, 1.5), true), fov: 50 };
    },
    subjects: () => [],
  },
  {
    name: "picker", tick: 308, speed: 1.85, sec: 8, fps: 15, size: [1200, 675], still: 0.88, hide: ["pickNumbers"], picker: "P2", dir: 1, side: 1,
    // P2 walks east along aisle R:9 (z 2.26), stops at x 10.28 (tick 319) and picks from the shelf on its north side for
    // 12.3 s (search 4.8, touch 4.6, scan 2.9), then into the tote. The camera follows behind and beside it on the open
    // south side and comes to rest exactly (so that the frames after the stop are still). The still: the box in the hands.
    camera: (f, w, S) => {
      const L = S.lib, p = L.at(S.shot.picker), k = 1 - Math.exp(-L.dt / 0.3);
      if (S.x === undefined) Object.assign(S, { x: p.x, dir: S.shot.dir, z: p.z, side: S.shot.side });
      S.x = Math.abs(p.x - S.x) < 0.01 ? p.x : S.x + (p.x - S.x) * k;
      return { pos: [S.x - S.dir * 2.5, 1.95, S.z + S.side * 0.32], target: [S.x + S.dir * 1.1, 0.95, S.z - S.side * 0.25], fov: 50 };
    },
    subjects: (w, S) => [S.shot.picker],
  },
  {
    name: "wait", tick: 13855, speed: 2, sec: 7, size: [1200, 675], still: 0.29, hide: ["pickNumbers"], waiter: "P2", blocker: "P6",
    // P2 comes north along the east corridor (x 24) and gives way at z -7 (tick 13860 to 13882) while P6 comes out of
    // aisle R:4 (z -12.7) and turns north; then P2 walks on and turns into R:4 (13908). Close, from the east, in front of
    // the columns of x 29.
    camera: () => ({ pos: [28.3, 2.8, -9.4], target: [23.3, 0.9, -9.6], fov: 60 }),
    subjects: (w, S) => [S.shot.waiter, S.shot.blocker],
  },
  {
    name: "hall", tick: 13855, speed: 3, sec: 8, fps: 15, size: [1200, 675], still: 0.5, hide: [],
    // The whole hall from above the eaves (the roof is off from up there), turning slowly round its middle: racks, the
    // packing benches and the docks, the six pickers on their rounds. 24 s of the day.
    camera: (f, w) => {
      const B = w.building.bounds, cx = (B.west + B.east) / 2, cz = (B.north + B.south) / 2, a = Math.PI * (0.30 + 0.12 * f.u);
      return { pos: [cx + 40 * Math.cos(a), 34, cz + 40 * Math.sin(a)], target: [cx, 0, cz], fov: 50 };
    },
    subjects: () => ["P1", "P2", "P3", "P4", "P5", "P6"],
  },
  {
    name: "packing", tick: 7300, speed: 2, sec: 8, fps: 15, size: [1200, 675], still: 0.5, hide: ["pickNumbers"],
    // The packing benches (PK1-PK8 at z 6, x 6 to 34) and the take-away belt behind them (z 8): two packers at work, boxes on
    // the belt towards the build area at x 28. From the south at 4.5 m, gliding west along them.
    camera: (f, w, S) => {
      const u = S.lib.ease(f.u);
      return { pos: [27 - 7 * u, 4.5, 15.5], target: [17.5 - 7 * u, 0.9, 6.8], fov: 50 };
    },
    subjects: () => [],
  },
  {
    name: "lift", tick: 4463, speed: 1, sec: 8, fps: 15, size: [1200, 675], still: 0.75, hide: ["pickNumbers"], forklift: "FL1",
    // FL1, the reach truck, comes along aisle L:13 (z 15.7) and at tick 4471 lifts a case to the shelf at 2.5 m (5.5 s).
    // From the aisle, east of the truck, following it slowly and looking west along the aisle.
    camera: (f, w, S) => {
      const p = S.lib.at(S.shot.forklift), k = 1 - Math.exp(-S.lib.dt / 0.6);
      if (S.x === undefined) S.x = p.x;
      S.x += (p.x - S.x) * k;
      return { pos: [S.x + 6.5, 2.6, 15.7 + 0.25], target: [S.x, 1.6, 15.7], fov: 50 };
    },
    subjects: (w, S) => [S.shot.forklift],
  },
  {
    name: "pda", tick: 308, speed: 2, sec: 8, fps: 15, size: [1200, 675], still: 0.8, hide: ["pickNumbers"], picker: "P2",
    // P2 in aisle R:9 (z 2.26) walks the last metres to x 10.28 (tick 319), searches the shelf on its north side, takes the
    // box (from tick 338), scans it with the PDA (357 to 369) and puts it into the tote. Close, from the open south side,
    // at the height of the hands, following P2 until it stands. (At tick 345 the page's stock did not yet match.)
    camera: (f, w, S) => {
      const p = S.lib.at(S.shot.picker), k = 1 - Math.exp(-S.lib.dt / 0.4);
      if (S.x === undefined) Object.assign(S, { x: p.x, z: p.z });
      S.x = Math.abs(p.x - S.x) < 0.01 ? p.x : S.x + (p.x - S.x) * k;
      return { pos: [S.x + 2.0, 1.6, S.z + 0.5], target: [S.x - 0.1, 1.15, S.z - 0.2], fov: 50 };
    },
    subjects: (w, S) => [S.shot.picker],
  },
];
// Shared by the page and film_3d_find.js --frame: easing and the camera spline. at(id) gives an agent's place.
function filmLib(at) {
  return {
    dt: 0,
    at,
    ease: (u) => u * u * u * (u * (u * 6 - 15) + 10),
    // Catmull-Rom through the keys [[pos, target], ...] at u in 0..1; byWay: each key at a time in proportion to the
    // way of the camera up to it, else all at equal times.
    spline(keys, u, byWay) {
      const n = keys.length - 1;
      let s = Math.min(n - 1e-9, Math.max(0, u * n));
      if (byWay) {
        const at = [0];
        for (let j = 1; j <= n; j++) at.push(at[j - 1] + Math.hypot(...keys[j][0].map((v, m) => v - keys[j - 1][0][m])));
        const v = Math.min(1, Math.max(0, u)) * at[n];
        let j = 0;
        while (j < n - 1 && v > at[j + 1]) j++;
        s = Math.min(n - 1e-9, j + (v - at[j]) / (at[j + 1] - at[j]));
      }
      const i = Math.floor(s), x = s - i;
      const k = (j) => keys[Math.max(0, Math.min(n, j))];
      const cr = (a, b, c, d) => a.map((_, m) => 0.5 * ((2 * b[m]) + (-a[m] + c[m]) * x + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * x * x + (-a[m] + 3 * b[m] - 3 * c[m] + d[m]) * x * x * x));
      return { pos: cr(k(i - 1)[0], k(i)[0], k(i + 1)[0], k(i + 2)[0]), target: cr(k(i - 1)[1], k(i)[1], k(i + 1)[1], k(i + 2)[1]) };
    },
  };
}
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
function pageSetup(css, run, LIB) {
  const w = window.__wms, t = w.timeline, V = w.camera.position.constructor;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  // Where an agent is drawn: a picker's rig (between ticks, as the page draws it), else the page's agent list.
  const lib = LIB((id) => {
    const i = w.sim.pickers.findIndex((p) => p.id === id);
    if (i >= 0) return w.picking.pickers[i].rig.position;
    const a = t.getAgents().find((x) => x && x.id === id);
    return a && a.pos ? { x: a.pos.x, z: a.pos.z } : null;
  });
  const small = document.createElement("canvas");
  small.width = 96; small.height = 54;
  const g = small.getContext("2d", { willReadFrequently: true });
  let before = null, first = null;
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
    shot(shot) {
      this.S = { lib, shot };
      this.cam = eval("(" + shot.camera + ")");
      this.who = eval("(" + shot.subjects + ")");
      t.speed = shot.speed;
      before = first = null;
      // Labels not part of the shot: out of the camera's layer (the page sets their visibility every frame itself).
      if (shot.hide.includes("pickNumbers") && w.picking.pickNumbers) w.picking.pickNumbers.mesh.layers.set(31);
      this.colliders = w.nav.colliders.filter((c) => c && c.minX !== undefined);
    },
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
      const firstFrame = before === null;
      before = ys;
      if (!first) first = ys;
      let loop = 0;
      for (let p = 0; p < ys.length; p++) loop += Math.abs(ys[p] - first[p]);
      const cam = w.camera, out = { ran, tick: w.sim.tickCount, lum: +(lum / ys.length).toFixed(1), diff: firstFrame ? null : +(diff / ys.length).toFixed(2),
        fromFirst: +(loop / ys.length).toFixed(2), subjects: {}, clear: null };
      for (const id of this.who(w, this.S)) {
        const r = lib.at(id);
        if (!r) continue;
        const head = new V(r.x, 1.8, r.z).project(cam), feet = new V(r.x, 0, r.z).project(cam);
        const sp = w.sim.pickers.find((p) => p.id === id);
        out.subjects[id] = { head: [+head.x.toFixed(3), +head.y.toFixed(3)], feet: [+feet.x.toFixed(3), +feet.y.toFixed(3)], phase: sp ? sp.phase : "" };
      }
      if (!cam.isOrthographicCamera) {
        const p = cam.position;
        out.cam = [p.x, p.y, p.z].map((v) => +v.toFixed(2));
        // How far the camera is from the nearest rack, column or wall piece below the eaves (racks are lower; enough here).
        if (p.y < 10.2) for (const c of this.colliders) {
          const d = Math.hypot(Math.max(c.minX - p.x, 0, p.x - c.maxX), Math.max(c.minZ - p.z, 0, p.z - c.maxZ));
          if (out.clear === null || d < out.clear) out.clear = +d.toFixed(2);
        }
      } else out.cam = null;
      return out;
    },
  };
  return { initial: null, run };
}

// ---------------------------------------------------------------- film from frames (no browser)
const has = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: "ignore" }); return !r.error && r.status === 0; };
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const PYTHON = process.env.PYTHON || ["python3", "python"].find((p) => has(p, ["-I", "-c", "from PIL import features; assert features.check('webp_anim')"])) || null;
function ffmpeg(args) {
  const r = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });
  if (r.error || r.status !== 0) throw Error(`ffmpeg failed: ${r.error ? r.error.message : "exit " + r.status} (${args.join(" ").slice(0, 200)})`);
}
const size = (f) => fs.statSync(f).size;

/** WebP, GIF, still, MP4 and contact sheet of one shot from its frames; the first rung of each ladder under the limit. */
function encode(dir, shot, frames) {
  const fps = shot.fps || FPS, seq = path.join(dir, `frames-${shot.name}`), input = ["-framerate", String(fps), "-i", path.join(seq, "%05d.png")];
  const base = path.join(dir, `3d-${shot.name}`), made = {};
  // WebP: lossy, every frame, a key frame every two seconds (film_webp.py; Pillow's libwebp lets no error build up between
  // them, measured on the frames of the wait: the same error in every second).
  const limit = shot.maxBytes || LIMIT.bytes, webp = path.join(__dirname, "film_webp.py");
  if (!PYTHON) throw Error("Python with Pillow is needed for the WebP (PYTHON=<path>)");
  for (const [width, q] of shot.ladder || [[1200, 82], [1200, 76], [1080, 72], [960, 68], [960, 62], [880, 58], [800, 54], [800, 48], [720, 48]]) {
    const r = spawnSync(PYTHON, ["-I", webp, seq, base + ".webp", String(width), String(q), String(Math.round(1000 / fps)), String(shot.keyEvery || 2 * fps)], { stdio: ["ignore", "pipe", "inherit"] });
    if (r.error || r.status !== 0) throw Error("Pillow could not make the WebP");
    made.webp = { width, q, keyEvery: shot.keyEvery || 2 * fps, bytes: size(base + ".webp"), by: "Pillow" };
    if (made.webp.bytes <= limit) break;
  }
  // GIF: every second frame, one palette for the film.
  for (const [width, colors] of [[960, 160], [880, 128], [800, 112], [720, 96], [640, 96], [560, 80], [480, 64], [440, 64], [400, 56], [360, 48]]) {
    ffmpeg([...input, "-vf", `fps=${fps / 2},scale=${width}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle`,
      "-loop", "0", base + ".gif"]);
    made.gif = { width, colors, fps: fps / 2, bytes: size(base + ".gif") };
    if (made.gif.bytes <= (shot.gifBytes || LIMIT.bytes)) break;
  }
  // The still: one frame as JPEG, 1200 px.
  const still = Math.min(frames.length - 1, Math.round(shot.still * (frames.length - 1)));
  for (const q of [2, 3, 4, 5, 6, 8, 10]) {
    ffmpeg(["-i", path.join(seq, `${String(still).padStart(5, "0")}.png`), "-q:v", String(q), base + ".jpg"]);
    made.jpg = { frame: still, q, bytes: size(base + ".jpg") };
    if (made.jpg.bytes <= LIMIT.still) break;
  }
  // The frames as JPEG of high quality, kept with the films: the WebP and GIF can be tuned from them without Chrome.
  const src = path.join(dir, `src-${shot.name}`);
  fs.rmSync(src, { recursive: true, force: true });
  fs.mkdirSync(src, { recursive: true });
  ffmpeg([...input, "-q:v", "2", path.join(src, "%05d.jpg")]);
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
  // A jump or a flicker: a frame far more changed than the frames around it.
  const jumps = diffs.map((d, i) => [i + 1, d, (diffs[i - 1] ?? d) + (diffs[i + 1] ?? d)]).filter(([, d, around]) => d > Math.max(2, 2 * around)).map(([i, d]) => [i, d]);
  const clear = frames.map((f) => f.clear).filter((c) => c !== null);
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
    clearMin: clear.length ? Math.min(...clear) : null, loopDiff: frames[frames.length - 1].fromFirst, subjects, ticks: [frames[0].tick, frames[frames.length - 1].tick] };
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
      fps: shot.fps || FPS, filmSec: +(frames.length / (shot.fps || FPS)).toFixed(2), size: shot.size, msPerFrame, check, made, seen };
    if (made.webp.bytes > (shot.maxBytes || LIMIT.bytes)) problems.push(`${shot.name}: WebP ${made.webp.bytes} bytes`);
    if (made.gif.bytes > (shot.gifBytes || LIMIT.bytes)) problems.push(`${shot.name}: GIF ${made.gif.bytes} bytes`);
    if (made.jpg.bytes > LIMIT.still) problems.push(`${shot.name}: still ${made.jpg.bytes} bytes`);
    const sec = frames.length / (shot.fps || FPS);
    if (sec < LIMIT.minSec - 0.01 || sec > (shot.maxSec || LIMIT.maxSec) + 0.01) problems.push(`${shot.name}: ${sec} s long`);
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
        // The warehouse by its address (depotUrl.js), as every browser check opens one: the simulator's address alone is the
        // welcome, a warehouse of its own already playing, and a click in its list would build a second one beside it.
        await send("Page.navigate", { url: depotUrl(url + PATHS.simulator + PAGE.query, PAGE.depot) });
        await waitFor(PAGE.ready, 90000);
        await ev("document.fonts.ready.then(() => true)");
        await ev(`(${pageSetup})(${JSON.stringify(CSS)}, ${JSON.stringify(RUN)}, ${filmLib})`);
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
        const fps = shot.fps || FPS, n = Math.round(shot.sec * fps), frames = [], t1 = Date.now();
        for (let i = 0; i < n; i++) {
          const m = await ev(`__film.step(${i}, ${n}, ${fps})`);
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

module.exports = { SHOTS, RUN, FPS, filmLib };
