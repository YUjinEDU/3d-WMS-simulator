// The visitor's own room in the 3D page (docs/design/room-in-3d.md): the one function Page.js calls for a day whose floor is a room
// (OwnDay.js floorOf gives "ROOM"). Everything of the room is here and in its neighbours: the scene (roomScene.js), the stock on the shelves
// (roomStock.js), the people (roomPeople.js), the clock (RoomPlayer.js). What a room does not have (docks, fork trucks, yard, office, storage
// choices, the hall's panels) is neither shown nor offered: three views, play and pause, the speed, and the card of OwnDay.js.
//
//   await openRoom({ scene: simScene, cover: (on, text) => ..., seen, home })
//   window.__room: { ready, player, view(name), facts(), shot } for the browser checks (scripts/e2e/room3d.js)
import { ACESFilmicToneMapping, Color, PCFSoftShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildRoom, buildPackers, toWorld } from "./roomScene";
import RoomStock from "./roomStock";
import RoomPeople from "./roomPeople";
import RoomBenches from "./roomBench";
import { warehouseEnvironment, warehouseLights, SKY, EXPOSURE } from "../footwear/lighting";
import { RoomPlayer } from "./RoomPlayer";
import { roomLayout, clockOf } from "../session/yourDay";
import { dayCard } from "../OwnDay";
import { answerAddress } from "../people";
import { t, getLang } from "../words";

const DAY_SPEED = 20; // as the hall's own day (Page.js)
const SPEEDS = [1, 5, 20, 60, 200];
const CSS = `
#SceneSimulation.room_day { position:fixed; inset:0; background:#dfe3e8; }
#SceneSimulation.room_day > .viewport { display:none; }
.room_day .room_view { position:absolute; inset:0; }
.room_day .room_view canvas { display:block; width:100%; height:100%; touch-action:none; }
.room_day .room_bar { position:absolute; left:0; right:0; top:0; z-index:9; display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; padding:7px 12px;
  background:rgba(255,255,255,.95); border-bottom:1px solid #d6d9de; color:#171a1f;
  font:14px/1.35 "Pretendard Variable", Pretendard, system-ui, -apple-system, "Segoe UI", sans-serif; } /* the answer page's font and buttons (src/ask/ask.css) */
.room_day .room_bar h1 { font-size:15px; font-weight:650; margin:0 8px 0 0; }
.room_day .room_bar button { font:inherit; padding:5px 11px; border:1px solid #1757ac; border-radius:6px; background:transparent; color:#1757ac; cursor:pointer; }
.room_day .room_bar button[data-room-play], .room_day .room_bar button[aria-pressed="true"] { background:#1757ac; color:#fff; }
.room_day .room_bar select { font:inherit; color:#171a1f; background:#fff; border:1px solid #545a63; border-radius:6px; padding:4px 6px; }
.room_day .room_bar :focus-visible { outline:2px solid #1757ac; outline-offset:2px; }
.room_day .room_bar .clock { font-variant-numeric:tabular-nums; min-width:7em; }
.room_day .room_bar .who { color:#545a63; }
.room_day .room_bar .views { display:flex; gap:4px; }
.room_day.footwear .fw_welcome { top:calc(var(--bar, 46px) + 10px); }
@media (max-width:600px) { .room_day .room_bar { padding:6px 8px; gap:5px 6px; } .room_day .room_bar h1 { width:100%; } .room_day .room_bar button { padding:4px 7px; } }
`;

const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };
const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

/** Builds the room's page inside `scene` and starts the day. Resolves when the first picture is drawn. */
export async function openRoom({ scene: host, cover = () => {}, seen, home = answerAddress() }) {
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  cover(true, t("page.cover.building"));
  await frames();
  if (!document.getElementById("RoomStyle")) document.head.append(el("style", { id: "RoomStyle" }, CSS));
  host.classList.add("footwear", "room_day");
  host.style.display = "block";
  host.setAttribute("aria-label", t("room.label"));
  const view = el("div", { class: "room_view" }), bar = el("div", { class: "room_bar", role: "toolbar", "aria-label": t("room.label") });
  host.append(view, bar);

  // The scene: the room's layout as the sim has it (the same call roomSim makes), mirrored as the form draws it.
  const marks = { open: Math.round(performance.now()) }; // ms since the page's navigation: the room's code here, the scene built, its environment, every program compiled
  const { layout } = roomLayout(seen.floor, seen.initial.strategy), f = layout.floor, spec = seen.floor.spec;
  const scene = new Scene();
  scene.background = new Color(SKY);
  const room = buildRoom(layout, spec.levels, seen.crew.pickers), W = room.walls; // the walls as the form draws them (roomWalls.js)
  scene.add(room.root, room.signs);
  const packers = buildPackers(layout, room.root), benches = new RoomBenches(room.root, f);
  scene.add(benches.signs);
  benches.cartons.forEach((c, k) => { if (packers[k]) packers[k].carton = c; });
  const stock = new RoomStock(room.root, spec.productsPerShelf);
  const people = new RoomPeople(room.root, seen.floor.carry, { tags: true });

  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap; renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = EXPOSURE;
  view.append(renderer.domElement);
  // The hall's light (footwear/lighting.js): its environment for the steel and the polished floor, sky and ground fill, the warm key light
  // with soft shadows and the cool fill. The key comes from high over the packing side and a little from the drawing's right, so the
  // shelving's shadows fall mostly along the aisles (a low sun across them drew grey bands in the spike).
  marks.built = Math.round(performance.now());
  scene.environment = warehouseEnvironment(renderer);
  marks.environment = Math.round(performance.now());
  const { centre, span } = room, far = span * 1.4 + 14;
  warehouseLights(scene, toWorld(centre.x, 0, centre.z), {
    key: toWorld(0.42 * far, 0.86 * far, 0.22 * far), fill: toWorld(-0.5 * far, 0.6 * far, -0.6 * far),
    shadow: { half: span * 0.62 + 2, far: far * 2 + 10, size: span < 24 ? 1024 : 2048 }, // about 2 cm a texel either way
  });
  const camera = new PerspectiveCamera(50, 1, 0.05, 600), orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true; orbit.maxPolarAngle = Math.PI * 0.49; orbit.minDistance = 2; orbit.maxDistance = span * 3 + 20;
  const resize = () => {
    const w = view.clientWidth || innerWidth, h = view.clientHeight || innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    host.style.setProperty("--bar", bar.offsetHeight + "px"); // the card goes under the bar, which wraps on a phone
  };
  addEventListener("resize", resize);
  resize();

  // The views. From above: over the front corner on the drawing's right, the two near walls low. Follow: behind a person, above the shelves.
  // Walk an aisle: at eye height down an aisle and back, at walking pace.
  const state = { view: "over", who: 0, aisle: Math.floor(f.aisles.length / 2), walk: 0, dir: 1 };
  const tmpEye = new Vector3(), tmpAt = new Vector3();
  // From above: from the front corner on the drawing's right, as near as lets the whole room (walls and shelf tops) fill about
  // 80 % of the picture's width, or its height less the bar where that is tighter, centred a little below the middle.
  const corners = [];
  const tall = Math.max(3, room.top + 1); // the back and left walls (3 m) and the aisle numbers over the shelves
  for (const x of [W.west, W.east]) for (const z of [W.north, W.south]) for (const y of [0, tall]) corners.push(toWorld(x, y, z));
  const seenBox = () => {
    camera.updateMatrixWorld();
    const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }, v = new Vector3();
    for (const c of corners) { v.copy(c).project(camera); b.x0 = Math.min(b.x0, v.x); b.x1 = Math.max(b.x1, v.x); b.y0 = Math.min(b.y0, v.y); b.y1 = Math.max(b.y1, v.y); }
    return b;
  };
  function over() {
    const target = toWorld(centre.x, 0, centre.z), dir = toWorld(W.east - centre.x + span * 0.32, span * 0.72 + 2, W.south - centre.z + span * 0.42).normalize();
    const barN = 2 * (bar.offsetHeight || 40) / Math.max(1, view.clientHeight || innerHeight), wide = 1.6, high = 1.86 - barN;
    const place = (dist) => { camera.position.copy(target).addScaledVector(dir, dist); camera.lookAt(target); return seenBox(); };
    for (let round = 0; round < 3; round++) {
      let lo = 1, hi = span * 6 + 30;
      for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2, b = place(mid); if (b.x1 - b.x0 > wide || b.y1 - b.y0 > high) lo = mid; else hi = mid; }
      const b = place(hi), dist = hi, halfH = dist * Math.tan((camera.fov * Math.PI) / 360), halfW = halfH * camera.aspect;
      const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const dx = (b.x0 + b.x1) / 2, dy = (b.y0 + b.y1) / 2 + barN / 2 + 0.02; // the middle of what is left under the bar
      target.addScaledVector(right, dx * halfW).addScaledVector(up, dy * halfH);
      place(dist);
    }
    orbit.target.copy(target);
    orbit.enabled = true;
    orbit.update();
  }
  // Follow: 3.2 m behind and 1.6 m above the top shelf, held inside the walls, looking at the person. The smoothing is a time constant of
  // the day, not a share of each frame: 8 % a frame left the camera metres behind at 20 times and few frames a second (CI pictures of
  // 461066f had the camera in a shelf), so the lag is now the same at every speed.
  function placeFollow(snap, daySeconds = 0) {
    const p = people.poseOf(state.who);
    if (!p) return;
    const fx = Math.cos(p.h), fz = -Math.sin(p.h), back = camera.aspect < 1 ? 4.2 : 3.2; // a phone held upright sees little across: a step further back
    const ex = Math.min(W.east - 0.3, Math.max(W.west + 0.3, p.x - fx * back)), ez = Math.min(W.south - 0.3, Math.max(W.north + 0.3, p.z - fz * back));
    toWorld(ex, Math.max(room.top + 1.6, 3.4), ez, tmpEye); toWorld(p.x, 0.9, p.z, tmpAt);
    const k = snap ? 1 : 1 - Math.exp(-daySeconds / 0.6);
    camera.position.lerp(tmpEye, k);
    orbit.target.lerp(tmpAt, snap ? 1 : 1 - Math.exp(-daySeconds / 0.3));
    camera.lookAt(orbit.target);
    hideNear(state.who);
  }
  /** Pixels between what covers the middle of the screen and the top of the label over the person followed (the check holds it above 0). */
  function followClear() {
    const p = people.poseOf(state.who);
    if (!p) return null;
    const head = toWorld(p.x, 2.25, p.z, new Vector3()).project(camera), h = view.clientHeight || innerHeight;
    return Math.round((1 - head.y) / 2 * h - coveredTop());
  }
  /** Metres from the camera to the person followed (the check holds it near). */
  function followGap() {
    const p = people.poseOf(state.who);
    return p ? +camera.position.distanceTo(toWorld(p.x, 0.9, p.z, new Vector3())).toFixed(2) : null;
  }
  function placeAisle(dt) {
    const a = f.aisles[state.aisle], from = a.x1 + 1.6, to = a.x0 + 0.4;
    state.walk = Math.max(0, Math.min(1, state.walk + state.dir * dt * 0.9 / Math.max(1, from - to)));
    if (state.walk >= 1 || state.walk <= 0) state.dir = -state.dir;
    const x = from + (to - from) * state.walk, ahead = state.dir > 0 ? -1 : 1;
    toWorld(x, 1.62, a.z, camera.position); toWorld(x + ahead * 3, 1.3, a.z, orbit.target);
    camera.lookAt(orbit.target);
  }
  // Anybody but the person followed within 2.2 m of the camera is left out of the picture while that lasts (a cap filled a
  // quarter of it in 461066f's pictures).
  const near = new Vector3();
  function hideNear(keep) {
    const c = camera.position, figures = [...people.pickers.map((u, k) => ({ g: u.rig, k })), ...packers.map((p) => ({ g: p.human.group, k: -1 }))];
    for (const { g, k } of figures) { toWorld(g.position.x, 1.5, g.position.z, near); g.visible = k === keep || keep === null || near.distanceTo(c) > 2.2; }
  }
  // The follow view puts its person, feet to the label over the head, in the middle of what the bar and the card leave free (at
  // 390 px the card spans the width and covered the head and the label, run 52080260045), the label at least 6 px under them:
  // the picture is shifted down (a view offset, a pure shift of the picture). The other views are fitted on their own (over()
  // counts the bar), so they get no shift.
  let shiftKey = "", shiftDy = 0;
  const feet = new Vector3(), label = new Vector3();
  /** Pixels from the top of the view that the bar and the card cover over the middle of the screen. */
  function coveredTop() {
    const w = view.clientWidth || innerWidth, v = view.getBoundingClientRect(), mid = v.left + w / 2, band = w * 0.15;
    let top = 0;
    for (const n of [bar, host.querySelector(".fw_welcome")]) {
      const r = n ? n.getBoundingClientRect() : null;
      if (r && r.height > 0 && r.left < mid + band && r.right > mid - band) top = Math.max(top, r.bottom - v.top);
    }
    return top;
  }
  function frameFor(name) {
    const w = view.clientWidth || innerWidth, h = view.clientHeight || innerHeight, p = name === "follow" ? people.poseOf(state.who) : null;
    let dy = 0;
    if (p) {
      camera.updateMatrixWorld();
      const px = (/** @type {Vector3} */ v) => (1 - v.project(camera).y) / 2 * h - shiftDy; // where it stands without the shift
      const top = Math.min(h * 0.6, coveredTop()), yl = px(toWorld(p.x, 2.25, p.z, label)), yf = px(toWorld(p.x, 0, p.z, feet));
      dy = Math.round(Math.max(0, Math.min(h * 0.45, Math.max((top + h) / 2 - (yl + yf) / 2, top + 6 - yl))));
    }
    const key = `${w} ${h} ${dy}`;
    if (key === shiftKey) return;
    shiftKey = key; shiftDy = dy;
    if (dy > 0) camera.setViewOffset(w, h, 0, -dy, w, h); else camera.clearViewOffset();
  }
  function setView(name) {
    frameFor(name === "follow" ? "" : name); // no shift while the view is placed (over() fits without one)
    if (name !== "follow") hideNear(null);
    state.view = name;
    for (const b of bar.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", String(b.dataset.view === name));
    orbit.enabled = name === "over";
    if (name === "over") over();
    if (name === "follow") { placeFollow(true); frameFor(name); }
    if (name === "aisle") { state.walk = 0; state.dir = 1; placeAisle(0); }
    sayWho();
  }

  // The bar: whose room, play/pause, speed, the clock, the views.
  const play = el("button", { "data-room-play": "" }), speed = el("select", { "data-room-speed": "", "aria-label": t("room.speed") }), clock = el("span", { class: "clock", "aria-live": "off" }), who = el("span", { class: "who" });
  for (const s of SPEEDS) { const o = el("option", { value: String(s) }, `${s}×`); if (s === DAY_SPEED) o.selected = true; speed.append(o); }
  const views = el("span", { class: "views", role: "group", "aria-label": t("room.views") });
  for (const [name, key] of [["over", "room.view.over"], ["follow", "room.view.follow"], ["aisle", "room.view.aisle"]]) {
    const b = el("button", { "data-view": name, "aria-pressed": "false" }, t(key));
    b.onclick = () => { if (state.view === name && name === "follow") state.who = (state.who + 1) % Math.max(1, people.pickers.length); if (state.view === name && name === "aisle") state.aisle = (state.aisle + 1) % f.aisles.length; setView(name); };
    views.append(b);
  }
  bar.append(el("h1", {}, t("room.label")), play, el("label", {}, t("room.speed") + " ", speed), clock, views, who);
  resize();
  function sayWho() {
    who.textContent = state.view === "follow" ? t("room.following", { id: people.poseOf(state.who)?.id ?? "" }) : state.view === "aisle" ? t("room.aisle", { n: state.aisle + 1 }) : "";
    host.style.setProperty("--bar", bar.offsetHeight + "px"); // the line can wrap the bar taller on a phone
  }

  // The card, as the hall's own day has it, with the room's note.
  const card = dayCard(seen, { home, reduced, again: () => { player.start(); card.reopen(); roomNote(); player.paused = false; sayPlay(); } });
  const finishText = (c, m) => c || t("day.after", { min: Math.round(m) });
  function roomNote() {
    const s = seen.said, note = card.element.querySelector(".note");
    const said = s ? " " + t("day.said", { tries: s.tries, mean: finishText(clockOf(s.mean, seen.origin), s.mean), lo: finishText(clockOf(s.lo, seen.origin), s.lo), hi: finishText(clockOf(s.hi, seen.origin), s.hi) }) : "";
    const wider = W.extra > 0.3 ? " " + t("room.wider", { m: W.extra.toFixed(1) }) : "";
    note.textContent = t("room.note", { finish: finishText(clockOf(seen.minute, seen.origin), seen.minute) }) + wider + said + (reduced ? " " + t("welcome.still") : "");
  }
  roomNote();
  host.append(card.element);

  const player = new RoomPlayer(seen, {
    speed: DAY_SPEED,
    onStart: (sim) => { stock.attach(sim); people.attach(sim, packers); benches.attach(sim); },
    onEnd: (end) => { card.finish(end); sayPlay(); window.__room.end = end; },
  });
  const sayPlay = () => { play.textContent = player.paused || player.ended ? "▶ " + t("room.play") : "❚❚ " + t("room.pause"); };
  play.onclick = () => { if (player.ended) { player.start(); card.reopen(); roomNote(); player.paused = false; } else player.paused = !player.paused; sayPlay(); };
  speed.onchange = () => { player.speed = Number(speed.value); };
  player.paused = reduced;
  sayPlay();

  function showClock() {
    const m = player.minute, c = clockOf(m, seen.origin);
    clock.textContent = player.ended ? t("room.done") + " · " + (c || t("room.minute", { min: Math.round(m) })) : c ? t("room.clock", { clock: c }) : t("room.minute", { min: Math.floor(m) });
  }
  function draw(dt, daySeconds = 0) {
    stock.sync();
    people.update();
    benches.update();
    if (state.view === "follow") { placeFollow(false, daySeconds); frameFor("follow"); }
    else if (state.view === "aisle") placeAisle(dt);
    else orbit.update();
    showClock();
    renderer.render(scene, camera);
  }

  let last = performance.now(), running = true;
  // What the first visit costs (docs/design/room-in-3d.md, the table of the largest room): ms after the page's navigation began
  // until the first picture and the first picture that moved, and the bytes the page fetched until then.
  const timing = { firstPictureMs: null, firstMoveMs: null, bytes: null, marks: marks };
  const fetched = () => (performance.getEntriesByType ? performance.getEntriesByType("resource").concat(performance.getEntriesByType("navigation")) : []).reduce((n, e) => n + (e.transferSize || e.encodedBodySize || 0), 0);
  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const moving = !player.paused && !player.ended;
    const ticks = player.frame(dt);
    draw(dt, moving ? dt * player.speed : 0); // the day's seconds of this frame (the player caps a frame at the same 0.25 s)
    if (ticks > 0 && timing.firstMoveMs === null) { timing.firstMoveMs = Math.round(performance.now()); timing.bytes = fetched(); }
    requestAnimationFrame(loop);
  }
  setView("over");
  // Every program the day will need is compiled now, with the carton on each bench and a load in each tote shown once: a part that
  // first appeared mid-day compiled its shaders then, and in a software WebGL (CI's Chrome) the day stood still for seconds.
  for (const c of benches.cartons) c.visible = true;
  for (const u of people.pickers) if (u.carrier.load) u.carrier.load.visible = true;
  renderer.render(scene, camera);
  marks.compiled = Math.round(performance.now());
  draw(0);
  cover(false);
  timing.firstPictureMs = Math.round(performance.now());
  window.__room = {
    ready: true, player, end: null, renderer, timing,
    view: (name, k) => { if (k !== undefined) { if (name === "follow") state.who = k; if (name === "aisle") state.aisle = k; } setView(name); draw(0); },
    /** Plays `simSeconds` at once (a check's jump) and draws. */
    jump: (simSeconds) => { player.advance(simSeconds); draw(0, simSeconds); return player.sim.tickCount; },
    stop: () => { running = false; },
    /** ms to draw one picture to the end (gl.finish), the GPU's part included: CI's Chrome draws in software. */
    drawMs: (n = 10) => { const gl = renderer.getContext(), t0 = performance.now(); for (let i = 0; i < n; i++) { renderer.render(scene, camera); gl.finish(); } return +((performance.now() - t0) / n).toFixed(1); },
    facts: () => ({
      lang: getLang(), room: { aisles: spec.aisles, bays: spec.bays, aisleWidth: spec.aisleWidth, levels: spec.levels, perShelf: spec.productsPerShelf, packing: spec.packing ?? "front-middle", hall: [+(W.east - W.west).toFixed(2), +(W.south - W.north).toFixed(2)] },
      // the staffed tables across the room, 0 at its left wall and 1 at its right (packing at an end stands in its third)
      tables: f.tables.slice(0, f.staffed).map((tb) => +((tb.z - W.north) / (W.south - W.north)).toFixed(3)),
      shelves: layout.locs.length, products: seen.floor.placement.length, boxes: stock.mesh.count, pairs: stock.pairs(), carry: seen.floor.carry, cart: people.cart,
      crew: seen.crew, tick: player.sim.tickCount, endTick: player.endTick, minute: +player.minute.toFixed(2), view: state.view, followGap: state.view === "follow" ? followGap() : null, followClear: state.view === "follow" ? followClear() : null, wider: W.extra,
      // from above: the share of the picture's width and height the room takes
      fill: state.view === "over" ? (({ x0, x1, y0, y1 }) => [+((x1 - x0) / 2).toFixed(2), +((y1 - y0) / 2).toFixed(2)])(seenBox()) : null,
      people: people.pickers.map((u) => ({ id: u.sp.id, phase: u.sp.phase, x: +u.sp.x.toFixed(2), z: +u.sp.z.toFixed(2) })),
      drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, numbers: room.numbers.length,
    }),
  };
  requestAnimationFrame(loop);
}
