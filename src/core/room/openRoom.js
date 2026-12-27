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
/* The simulator's header (src/static/studio.css .wm_header, src/ask/ask.css .appbar): white with a hairline, the wordmark and its way back to
   the simulator, the room's name, "My orders" back to the answer; under it the 3D page's row of buttons (.fw_buttons) with the day's play,
   speed, clock and the three views, the orange as the one accent. On a phone the row wraps rather than push anything out. */
.room_day :is(.room_head, .room_bar) { position:absolute; left:0; right:0; z-index:9; box-sizing:border-box; display:flex; align-items:center; background:#fff; color:#262724;
  border-bottom:1px solid #deded9; font:14px/1.35 "Pretendard Variable", Pretendard, "Malgun Gothic", system-ui, -apple-system, "Segoe UI", sans-serif; font-variant-numeric:tabular-nums; }
.room_day .room_head { top:0; height:52px; padding:0 18px; gap:12px; }
.room_day .room_head a { color:inherit; white-space:nowrap; }
.room_day .room_head .mark { display:flex; align-items:center; gap:7px; font-size:20px; font-weight:850; letter-spacing:-.65px; text-decoration:none; }
.room_day .room_head .mark::before { content:""; flex:none; width:21px; height:20px; background:linear-gradient(to right,transparent 29%,#fff 29% 36%,transparent 36% 64%,#fff 64% 71%,transparent 71%),linear-gradient(to top,#373834 45%,transparent 45% 54%,#373834 54%); clip-path:polygon(0 54%,36% 54%,36% 0,100% 0,100% 100%,0 100%); }
.room_day .room_head h1 { margin:0; min-width:0; padding-left:14px; border-left:1px solid #deded9; font-size:14px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.room_day .room_head .orders { margin-left:auto; font-weight:550; text-decoration:underline; text-underline-offset:3px; }
.room_day .room_bar { top:52px; flex-wrap:wrap; min-height:38px; padding:0 10px; gap:0 6px; font-size:13px; }
.room_day .room_bar button { font:inherit; font-weight:550; padding:5px 8px; border:0; border-radius:2px; background:transparent; color:inherit; cursor:pointer; white-space:nowrap; }
.room_day .room_bar button:hover { background:#373834; color:#fff; }
.room_day .room_bar button[data-room-play] { background:#b83b0e; color:#fff; min-width:6.6em; }
.room_day .room_bar button[data-room-play]:hover { background:#8f2d0a; }
.room_day .room_bar label { color:#565752; white-space:nowrap; }
.room_day .room_bar select { font:inherit; color:#262724; background:#fff; border:1px solid #d1d1cc; border-radius:2px; padding:3px 4px; }
.room_day .room_bar .clock { min-width:7.5em; white-space:nowrap; }
.room_day .room_bar .views { display:flex; align-self:stretch; padding-left:6px; border-left:1px solid #deded9; }
.room_day .room_bar .views button { position:relative; border-radius:0; padding:0 9px; min-height:37px; }
.room_day .room_bar .views button[aria-pressed="true"] { color:#a93a0c; font-weight:730; }
.room_day .room_bar .views button[aria-pressed="true"]:hover { color:#fff; }
.room_day .room_bar .views button[aria-pressed="true"]::after { content:""; position:absolute; inset:auto 7px 0; height:3px; background:#e65318; }
.room_day .room_bar .who { margin-left:auto; color:#696965; white-space:nowrap; }
.room_day :is(.room_head, .room_bar) :focus-visible { outline:3px solid #b83b0e; outline-offset:-3px; }
.room_day.footwear .fw_welcome { top:calc(var(--bar, 90px) + 10px); }
@media (max-width:720px) {
  .room_day .room_head { padding:0 10px; gap:8px; }
  .room_day .room_head .mark { font-size:16px; }
  .room_day .room_head .mark::before { display:none; }
  .room_day .room_head h1 { padding-left:8px; font-size:13px; }
  .room_day .room_bar { padding:2px 4px; gap:0 2px; font-size:12.5px; }
  .room_day .room_bar button { padding:5px 5px; }
  .room_day .room_bar .views { padding-left:2px; }
  .room_day .room_bar .views button { padding:0 6px; min-height:34px; }
  .room_day .room_bar .clock { min-width:5.6em; }
}
@media (max-width:420px) { .room_day .room_head h1 { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); padding:0; border:0; } }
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
  const view = el("div", { class: "room_view" }), bar = el("div", { class: "room_bar", role: "toolbar", "aria-label": t("room.views") });
  // the header: the wordmark back to the simulator's welcome (the page at the root of the site, people.js), the room, My orders back to the answer
  const head = el("header", { class: "room_head" }, el("a", { class: "mark", href: `./?lang=${getLang()}` }, t("home.title")), el("h1", {}, t("room.label")), el("a", { class: "orders", href: home, "data-orders": "" }, t("nav.orders")));
  host.append(view, head, bar);
  const barBottom = () => (bar.offsetTop + bar.offsetHeight) || 90; // what the header and the row cover at the top
  // the card goes under the row, which wraps on a phone once its clock and words are filled in (in Korean at 390 px it went from one
  // line to two after it was measured, and covered the card's top, run 52118747068): measured again whenever it changes size
  if (typeof ResizeObserver === "function") new ResizeObserver(() => host.style.setProperty("--bar", barBottom() + "px")).observe(bar);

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
    host.style.setProperty("--bar", barBottom() + "px"); // the card goes under the bar, which wraps on a phone
  };
  addEventListener("resize", resize);
  resize();

  // The views. From above: over the front corner on the drawing's right, the two near walls low. Follow: behind a person, above the shelves.
  // Walk an aisle: at eye height down an aisle and back, at walking pace.
  const state = { view: "over", who: 0, aisle: Math.floor(f.aisles.length / 2), walk: 0, dir: 1, side: null, az: null };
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
    const barN = 2 * barBottom() / Math.max(1, view.clientHeight || innerHeight), wide = 1.6, high = 1.86 - barN;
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
  // Follow: as the hall's follow view, the person from behind and above with what lies ahead in front of them: 3.6 m from the person
  // (4.4 m on a screen taller than wide, which sees little across), looking down at 38 degrees, turned 26 degrees to one side so the
  // hands and the shelf they reach into show past the body. Where that place is outside the walls the camera turns further round
  // (to the other side, then wider) before it comes nearer. Whatever stands between the camera and the person (a shelf, a near wall)
  // is cut away: the camera draws nothing nearer than 1.5 m short of the person. Before, in a small room, the camera was held inside
  // the walls 1.6 m over the top shelf and ended straight above the head (254b547b). The person's place is taken each frame as it
  // is, so the camera never falls behind at any speed; only the turn round eases, over half a second of the screen's time.
  const FOLLOW = { tilt: 0.66, sides: [0.45, -0.45, 0.95, -0.95, 1.6, -1.6, Math.PI], at: 1.0, cut: 1.5 };
  // the camera may stand up to 1 m past the two low walls (the front and the right of the drawing, 0.4 m), which it sees over; the floor
  // still fills the bottom of the picture from there
  const inside = (x, z) => x > W.west + 0.3 && x < W.east + 1 && z > W.north + 0.3 && z < W.south + 1;
  /** Metres from (x, z) to the walls going (dx, dz). */
  const beyond = (x, z, dx, dz) => Math.min(dx > 1e-6 ? (W.east - x) / dx : dx < -1e-6 ? (W.west - x) / dx : Infinity, dz > 1e-6 ? (W.south - z) / dz : dz < -1e-6 ? (W.north - z) / dz : Infinity);
  function placeFollow(snap, dt = 0) {
    const p = people.poseOf(state.who);
    if (!p) return;
    const d = camera.aspect < 1 ? 4.4 : 3.6, reach = Math.cos(FOLLOW.tilt) * d, behind = p.h + Math.PI;
    // the side that was used, while it still fits and the room (not a near wall) lies behind the person, so the camera does not swap
    // sides at every turn; else the first that fits with 5 m of room behind the person, else the one with the most (a wall 3.5 m
    // behind still filled the upper half of the garage's picture, run 52118747068)
    const order = state.side === null ? FOLLOW.sides : [state.side, ...FOLLOW.sides];
    const fits = order.filter((s) => inside(p.x + Math.cos(behind + s) * reach, p.z - Math.sin(behind + s) * reach));
    const space = (s) => beyond(p.x, p.z, -Math.cos(behind + s), Math.sin(behind + s));
    let goal = fits.find((s) => space(s) >= 5);
    if (goal === undefined) goal = fits.length ? fits.reduce((a, b) => (space(b) > space(a) ? b : a)) : order[0];
    state.side = goal;
    const target = behind + goal;
    if (snap || state.az === null) state.az = target;
    else { const turn = Math.atan2(Math.sin(target - state.az), Math.cos(target - state.az)); state.az += turn * (1 - Math.exp(-dt / 0.5)); }
    let r = reach;
    while (r > 0.8 && !inside(p.x + Math.cos(state.az) * r, p.z - Math.sin(state.az) * r)) r -= 0.2; // nearer only where no turn fits
    toWorld(p.x + Math.cos(state.az) * r, FOLLOW.at + Math.tan(FOLLOW.tilt) * r, p.z - Math.sin(state.az) * r, camera.position);
    toWorld(p.x + Math.cos(p.h) * 0.4, FOLLOW.at, p.z - Math.sin(p.h) * 0.4, orbit.target);
    camera.lookAt(orbit.target);
    const near = Math.max(0.05, r / Math.cos(FOLLOW.tilt) - FOLLOW.cut);
    if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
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
    // and anybody the follow view's cut would slice open: within the cut and a body's width beyond it (a packer's head was cut hollow, run 52121400446)
    const clear = Math.max(2.2, camera.near + 1.0), c = camera.position, figures = [...people.pickers.map((u, k) => ({ g: u.rig, k })), ...packers.map((p) => ({ g: p.human.group, k: -1 }))];
    for (const { g, k } of figures) { toWorld(g.position.x, 1.5, g.position.z, near); g.visible = k === keep || keep === null || near.distanceTo(c) > clear; }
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
  // the plate over the person followed is left out (the row says whom it follows); everybody else keeps theirs
  const plates = (name) => people.pickers.forEach((u, k) => { if (u.tag) u.tag.visible = name !== "follow" || k !== state.who; });
  function setView(name) {
    frameFor(name === "follow" ? "" : name); // no shift while the view is placed (over() fits without one)
    if (name !== "follow") { hideNear(null); if (camera.near !== 0.05) { camera.near = 0.05; camera.updateProjectionMatrix(); } }
    plates(name);
    state.view = name;
    for (const b of bar.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", String(b.dataset.view === name));
    orbit.enabled = name === "over";
    if (name === "over") over();
    if (name === "follow") { state.side = null; placeFollow(true); frameFor(name); }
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
  bar.append(play, el("label", {}, t("room.speed") + " ", speed), clock, views, who);
  resize();
  function sayWho() {
    who.textContent = state.view === "follow" ? t("room.following", { id: people.poseOf(state.who)?.id ?? "" }) : state.view === "aisle" ? t("room.aisle", { n: state.aisle + 1 }) : "";
    host.style.setProperty("--bar", barBottom() + "px"); // the line can wrap the bar taller on a phone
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
    onStart: (sim) => { stock.attach(sim); people.attach(sim, packers); benches.attach(sim); plates(state.view); }, // a new day makes new plates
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
  /** Where a picker is: at a packing table (within 0.9 m of a staffed one), in the cross way in front of the shelves (or by the waiting
   *  places), or inside an aisle (the follow view's pictures). */
  const staffed = f.tables.slice(0, f.staffed);
  function zoneOf(p) {
    if (!p) return null;
    if (staffed.some((tb) => Math.hypot(Math.max(tb.x0 - p.x, 0, p.x - tb.x1), Math.max(tb.z0 - p.z, 0, p.z - tb.z1)) < 0.9)) return "table";
    return f.aisles.some((a) => p.x >= a.x0 && p.x <= a.x1 && p.z >= a.z0 && p.z <= a.z1) ? "aisle" : "cross";
  }
  function draw(dt, daySeconds = 0) {
    stock.sync();
    people.update();
    benches.update();
    if (state.view === "follow") { placeFollow(daySeconds > 5, dt); frameFor("follow"); } // a check's jump: at once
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
    /** Where each picker is now (zoneOf). */
    zones: () => people.pickers.map((u, k) => zoneOf(people.poseOf(k))),
    pause: (on) => { player.paused = on; sayPlay(); },
    /** ms to draw one picture to the end (gl.finish), the GPU's part included: CI's Chrome draws in software. */
    drawMs: (n = 10) => { const gl = renderer.getContext(), t0 = performance.now(); for (let i = 0; i < n; i++) { renderer.render(scene, camera); gl.finish(); } return +((performance.now() - t0) / n).toFixed(1); },
    facts: () => ({
      lang: getLang(), room: { aisles: spec.aisles, bays: spec.bays, aisleWidth: spec.aisleWidth, levels: spec.levels, perShelf: spec.productsPerShelf, packing: spec.packing ?? "front-middle", hall: [+(W.east - W.west).toFixed(2), +(W.south - W.north).toFixed(2)] },
      // the staffed tables across the room, 0 at its left wall and 1 at its right (packing at an end stands in its third)
      tables: f.tables.slice(0, f.staffed).map((tb) => +((tb.z - W.north) / (W.south - W.north)).toFixed(3)),
      shelves: layout.locs.length, products: seen.floor.placement.length, boxes: stock.mesh.count, pairs: stock.pairs(), carry: seen.floor.carry, cart: people.cart,
      crew: seen.crew, tick: player.sim.tickCount, endTick: player.endTick, minute: +player.minute.toFixed(2), view: state.view, followGap: state.view === "follow" ? followGap() : null, followClear: state.view === "follow" ? followClear() : null, followZone: state.view === "follow" ? zoneOf(people.poseOf(state.who)) : null, wider: W.extra,
      // from above: the share of the picture's width and height the room takes
      fill: state.view === "over" ? (({ x0, x1, y0, y1 }) => [+((x1 - x0) / 2).toFixed(2), +((y1 - y0) / 2).toFixed(2)])(seenBox()) : null,
      people: people.pickers.map((u) => ({ id: u.sp.id, phase: u.sp.phase, x: +u.sp.x.toFixed(2), z: +u.sp.z.toFixed(2) })),
      drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, numbers: room.numbers.length,
    }),
  };
  requestAnimationFrame(loop);
}
