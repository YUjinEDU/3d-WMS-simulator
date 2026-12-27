// The visitor's own room in the 3D page (docs/design/room-in-3d.md): the one function Page.js calls for a day whose floor is a room
// (OwnDay.js floorOf gives "ROOM"). Everything of the room is here and in its neighbours: the scene (roomScene.js), the stock on the shelves
// (roomStock.js), the people (roomPeople.js), the clock (RoomPlayer.js). What a room does not have (docks, fork trucks, yard, office, storage
// choices, the hall's panels) is neither shown nor offered: three views, play and pause, the speed, and the card of OwnDay.js.
//
//   await openRoom({ scene: simScene, cover: (on, text) => ..., seen, home: "./" })
//   window.__room: { ready, player, view(name), facts(), shot } for the browser checks (scripts/e2e/room3d.js)
import { ACESFilmicToneMapping, AmbientLight, Color, DirectionalLight, HemisphereLight, PCFSoftShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildRoom, buildPackers, toWorld } from "./roomScene";
import RoomStock from "./roomStock";
import RoomPeople from "./roomPeople";
import { RoomPlayer } from "./RoomPlayer";
import { roomLayout, clockOf } from "../session/yourDay";
import { dayCard } from "../OwnDay";
import { t, getLang } from "../words";

const DAY_SPEED = 20; // as the hall's own day (Page.js)
const SPEEDS = [1, 5, 20, 60, 200];
const CSS = `
#SceneSimulation.room_day { position:fixed; inset:0; background:#e4e6e9; }
#SceneSimulation.room_day > .viewport { display:none; }
.room_day .room_view { position:absolute; inset:0; }
.room_day .room_view canvas { display:block; width:100%; height:100%; touch-action:none; }
.room_day .room_bar { position:absolute; left:0; right:0; top:0; z-index:9; display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; padding:7px 12px;
  background:rgba(250,250,248,.94); border-bottom:1px solid #deded9; font:13px/1.3 system-ui, sans-serif; color:#262724; }
.room_day .room_bar h1 { font-size:14px; font-weight:650; margin:0 8px 0 0; }
.room_day .room_bar button, .room_day .room_bar select { font:inherit; padding:4px 9px; border:1px solid #c8c8c2; border-radius:4px; background:#fff; color:inherit; cursor:pointer; }
.room_day .room_bar button[aria-pressed="true"] { background:#373834; border-color:#373834; color:#fff; }
.room_day .room_bar .clock { font-variant-numeric:tabular-nums; min-width:7em; }
.room_day .room_bar .who { color:#565752; }
.room_day .room_bar .views { display:flex; gap:4px; }
.room_day.footwear .fw_welcome { top:calc(var(--bar, 46px) + 10px); }
@media (max-width:600px) { .room_day .room_bar { padding:6px 8px; gap:5px 6px; } .room_day .room_bar h1 { width:100%; } .room_day .room_bar button { padding:4px 6px; } }
`;

const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };
const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

/** Builds the room's page inside `scene` and starts the day. Resolves when the first picture is drawn. */
export async function openRoom({ scene: host, cover = () => {}, seen, home = "./" }) {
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
  const { layout } = roomLayout(seen.floor, seen.initial.strategy), f = layout.floor, W = f.walls, spec = seen.floor.spec;
  const scene = new Scene();
  scene.background = new Color(0xe4e6e9);
  const room = buildRoom(layout, spec.levels);
  scene.add(room.root);
  const packers = buildPackers(layout, room.root);
  const stock = new RoomStock(room.root, spec.productsPerShelf);
  const people = new RoomPeople(room.root, seen.floor.carry, { tags: true });
  // Light from high above and along the aisles, so the shelving's shadows fall along them, not across.
  const { centre, span } = room;
  scene.add(new HemisphereLight(0xffffff, 0x9a9c9f, 1.0), new AmbientLight(0xffffff, 0.3));
  const sun = new DirectionalLight(0xffffff, 0.85), half = span * 0.62 + 2;
  toWorld(centre.x + span * 0.25, span * 1.4 + 10, centre.z, sun.position); toWorld(centre.x, 0, centre.z, sun.target.position);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: span * 3 + 30 });
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap; renderer.toneMapping = ACESFilmicToneMapping;
  view.append(renderer.domElement);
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
  function over() {
    const portrait = camera.aspect < 1, far = portrait ? 1.35 : 0.8;
    toWorld(W.east + span * 0.32 * far, span * 0.72 * far + 2, W.south + span * 0.42 * far, camera.position);
    toWorld(centre.x, 0, centre.z, orbit.target);
    orbit.enabled = true;
    orbit.update();
  }
  // Follow: 3.2 m behind and 1.6 m above the top shelf, held inside the walls, looking at the person. The smoothing is a time constant of
  // the day, not a share of each frame: 8 % a frame left the camera metres behind at 20 times and few frames a second (CI pictures of
  // 461066f had the camera in a shelf), so the lag is now the same at every speed.
  function placeFollow(snap, daySeconds = 0) {
    const p = people.poseOf(state.who);
    if (!p) return;
    const fx = Math.cos(p.h), fz = -Math.sin(p.h), back = 3.2;
    const ex = Math.min(W.east - 0.3, Math.max(W.west + 0.3, p.x - fx * back)), ez = Math.min(W.south - 0.3, Math.max(W.north + 0.3, p.z - fz * back));
    toWorld(ex, room.top + 1.6, ez, tmpEye); toWorld(p.x, 0.9, p.z, tmpAt);
    const k = snap ? 1 : 1 - Math.exp(-daySeconds / 0.6);
    camera.position.lerp(tmpEye, k);
    orbit.target.lerp(tmpAt, snap ? 1 : 1 - Math.exp(-daySeconds / 0.3));
    camera.lookAt(orbit.target);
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
  function setView(name) {
    state.view = name;
    for (const b of bar.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", String(b.dataset.view === name));
    orbit.enabled = name === "over";
    if (name === "over") over();
    if (name === "follow") placeFollow(true);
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
  }

  // The card, as the hall's own day has it, with the room's note.
  const card = dayCard(seen, { home, reduced, again: () => { player.start(); card.reopen(); roomNote(); player.paused = false; sayPlay(); } });
  const finishText = (c, m) => c || t("day.after", { min: Math.round(m) });
  function roomNote() {
    const s = seen.said, note = card.element.querySelector(".note");
    const said = s ? " " + t("day.said", { tries: s.tries, mean: finishText(clockOf(s.mean, seen.origin), s.mean), lo: finishText(clockOf(s.lo, seen.origin), s.lo), hi: finishText(clockOf(s.hi, seen.origin), s.hi) }) : "";
    note.textContent = t("room.note", { finish: finishText(clockOf(seen.minute, seen.origin), seen.minute) }) + said + (reduced ? " " + t("welcome.still") : "");
  }
  roomNote();
  host.append(card.element);

  const player = new RoomPlayer(seen, {
    speed: DAY_SPEED,
    onStart: (sim) => { stock.attach(sim); people.attach(sim, packers); },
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
    if (state.view === "follow") placeFollow(false, daySeconds);
    else if (state.view === "aisle") placeAisle(dt);
    else orbit.update();
    showClock();
    renderer.render(scene, camera);
  }

  let last = performance.now(), running = true;
  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const moving = !player.paused && !player.ended;
    player.frame(dt);
    draw(dt, moving ? dt * player.speed : 0); // the day's seconds of this frame (the player caps a frame at the same 0.25 s)
    requestAnimationFrame(loop);
  }
  setView("over");
  draw(0);
  cover(false);
  window.__room = {
    ready: true, player, end: null, renderer,
    view: (name, k) => { if (k !== undefined) { if (name === "follow") state.who = k; if (name === "aisle") state.aisle = k; } setView(name); draw(0); },
    /** Plays `simSeconds` at once (a check's jump) and draws. */
    jump: (simSeconds) => { player.advance(simSeconds); draw(0, simSeconds); return player.sim.tickCount; },
    stop: () => { running = false; },
    facts: () => ({
      lang: getLang(), room: { aisles: spec.aisles, bays: spec.bays, aisleWidth: spec.aisleWidth, levels: spec.levels, perShelf: spec.productsPerShelf, hall: [+(W.east - W.west).toFixed(2), +(W.south - W.north).toFixed(2)] },
      shelves: layout.locs.length, products: seen.floor.placement.length, boxes: stock.mesh.count, pairs: stock.pairs(), carry: seen.floor.carry, cart: people.cart,
      crew: seen.crew, tick: player.sim.tickCount, endTick: player.endTick, minute: +player.minute.toFixed(2), view: state.view, followGap: state.view === "follow" ? followGap() : null,
      people: people.pickers.map((u) => ({ id: u.sp.id, phase: u.sp.phase, x: +u.sp.x.toFixed(2), z: +u.sp.z.toFixed(2) })),
      drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, numbers: room.numbers.length,
    }),
  };
  requestAnimationFrame(loop);
}
