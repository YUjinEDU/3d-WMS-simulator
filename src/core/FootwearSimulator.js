import {
  ACESFilmicToneMapping, BackSide, Box3, BoxBufferGeometry, BoxGeometry, MeshBasicMaterial, Clock, Color, DirectionalLight, EdgesGeometry, Fog, Group, HemisphereLight, LineBasicMaterial,
  LineSegments, Mesh, MeshLambertMaterial, Object3D, PCFSoftShadowMap, PerspectiveCamera, PMREMGenerator, Raycaster, Scene, Vector2,
  Vector3, WebGLRenderer,
} from "three";
import { setupWorkspace } from "./footwear/Workspace";
import {
  PICK_CAPACITY, CASE_CAPACITY, SMALL_PER_LARGE, createTransform, enrichLocations, computeBays, computeRows, sceneBounds,
} from "./footwear/layout";
import { buildRacks } from "./footwear/racks";
import { buildBuilding, WALL_H } from "./footwear/building";
import { buildFloor, floorGeometry } from "./sim/floorPlan";
import { buildExterior } from "./footwear/exterior";
import NavigationControls from "./footwear/NavigationControls";
import StockRacks from "./footwear/StockRacks";
import AgentMarkers from "./footwear/AgentMarkers";
import CongestionOverlay from "./footwear/CongestionOverlay";
import { createInventory, totals } from "./footwear/inventory";
import { hashString, disposeObject } from "./footwear/util3d";
import { t } from "./words";
import { openingView } from "./openingView";

// A phone has no keyboard: on a narrow screen the buttons of the camera row say "Plan", not "Plan T" (the letter is the shortcut at the end of the words).
const narrowScreen = () => typeof matchMedia === "function" && matchMedia("(max-width: 720px)").matches;
const hudText = (key, values) => (narrowScreen() ? t(key, values).replace(/ [A-Z]$/, "") : t(key, values));

export const CLASS_COLORS = {
  A: "#d64545", B: "#e8a33d", C: "#5aa469",
  X: "#3f6fd8", Y: "#8e5bd6", Z: "#2bb3c0",
  "?": "#9a9a9a",
};
// realistic look: mostly kraft shoe boxes plus some printed brand boxes (stable per product reference)
const SHOEBOX_COLORS = ["#b5875a", "#a87c4f", "#c79f71", "#b98d5e", "#9c7347", "#2f2f2f", "#d9792b", "#e9e4da", "#7a5a3a", "#365f8c"];
const LARGE_COLORS = ["#b88b58", "#a77b4f", "#c49a6c", "#b0844f"];
const KRAFT = "#b88b58";

// The footwear dataset in a full warehouse: real-proportion racks (paper sec. 3.1), one shoe box per
// "Reference;Size" cell, building interior after the paper's Fig. 3, and free keyboard/mouse navigation.
class FootwearSimulator {
  constructor({ container, data, meta }) {
    this.container = container;
    this.renderer = new WebGLRenderer({ antialias: true });
    this.scene = new Scene();
    this.camera = null; // init()
    this.controls = null; // init(): the orbit part of NavigationControls
    this.meta = meta;
    this.colorMode = "real";
    this.viewMode = "boxes";
    this.T = createTransform(data, meta.supportPoints, meta.cad);
    this.locs = enrichLocations(data, meta.supportPoints, this.T);
    this.mouse = null;
    this.hoverDirty = false;
    this.opening = null; // where goWelcome put the camera: { position, target } until somebody moves it (reopen)
  }

  init() {
    const { clientWidth: width, clientHeight: height } = this.container;
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setSize(width, height);
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false; // the scene is static: render shadows only when it changes
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 1.06;
    this.container.appendChild(r.domElement);

    // Lightweight procedural warehouse IBL so PBR racks, trolleys, vehicles & polished floor pick up overhead light reflections.
    const pmrem = new PMREMGenerator(r);
    const envScene = new Scene();
    envScene.add(new Mesh(new BoxGeometry(20, 10, 20), new MeshBasicMaterial({ color: 0xbec7d2, side: BackSide })));
    const stripGeo = new BoxGeometry(16, 0.15, 0.7);
    const stripMat = new MeshBasicMaterial({ color: 0xfffaf0 });
    for (const z of [-6, -2, 2, 6]) {
      const st = new Mesh(stripGeo, stripMat);
      st.position.set(0, 4.85, z);
      envScene.add(st);
    }
    const envFloor = new Mesh(new BoxGeometry(20, 0.1, 20), new MeshBasicMaterial({ color: 0x7e807d }));
    envFloor.position.set(0, -4.95, 0);
    envScene.add(envFloor);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();

    this.camera = new PerspectiveCamera(55, width / height, 0.05, 900);
    this.scene.background = new Color(0xdfe3e8);
    this.scene.fog = new Fog(0xdfe3e8, 220, 640);

    // layout-derived geometry
    this.bays = computeBays(this.locs);
    this.rows = computeRows(this.bays);
    this.bounds = sceneBounds(this.bays);
    const plan = { locs: this.locs, supportPoints: this.meta.supportPoints, T: this.T, cad: this.meta.cad };
    this.floor = buildFloor({ ...plan, ...floorGeometry(plan), profile: (this.meta.cad && this.meta.cad.floorProfile) || "cad" });
    this.io = this.floor.io;

    this.racks = buildRacks(this.bays, this.rows, this.locs);
    this.building = buildBuilding({ bounds: this.bounds, bays: this.bays, io: this.io, aisleSigns: this.aisleSigns(), cad: this.meta.cad, floor: this.floor });
    this.scene.add(this.racks.group, this.building.group);
    this.exterior = buildExterior({ bounds: this.building.bounds, doorZs: this.building.doorZs });
    this.scene.add(this.exterior.group);
    this.indoorDoors = ["A", "B", "C"].map((l) => this.building.group.getObjectByName("dock-" + l));

    this.addLights();
    this.createBoxes();
    this.createHighlight();

    this.nav = new NavigationControls(this.camera, r.domElement, {
      bounds: this.building.bounds,
      reach: this.exterior.reach,
      colliders: [...this.racks.colliders, ...this.building.colliders],
      racks: this.racks.colliders,
      onModeChange: (mode, locked) => this.updateHud(mode, locked),
      onFollowChange: (agent, style) => this.updateFollowHud(agent, style),
    });
    this.controls = this.nav.orbit;
    this.presets = this.computePresets();
    this.goPreset(1);

    this.agentMarkers = new AgentMarkers(this.scene);
    this.congestionOverlay = new CongestionOverlay(this.scene);
    this.buildTooltip();
    this.createHud();
    this.drawMap = setupWorkspace(this);
    this.controls.addEventListener("start", () => { this.flight = null; });
    window.addEventListener("keydown", e => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (/^(Key[WASDFQET]|Arrow)/.test(e.code)) this.flight = null;
    });
    this.onResize = () => {
      const w = this.container.clientWidth, h = this.container.clientHeight;
      this.nav.resize(w, h);
      r.setSize(w, h);
      this.reopen();
      this.hoverDirty = true;
    };
    window.addEventListener("resize", this.onResize);
    this.onResize();

    r.shadowMap.needsUpdate = true;
    if (new URLSearchParams(location.search).has("debug")) window.__wms = this; // inspection handle (used by the automated UI checks)
    if (/[?&]debug/.test(location.search) && /[?&]assets/.test(location.search)) import("./footwear/assets/gallery").then((m) => m.default(this)); // ?debug&assets asset gallery
    this.clock = new Clock();
    this.frame();
  }

  addLights() {
    const B = this.building.bounds;
    const center = new Vector3((B.west + B.east) / 2, 0, (B.north + B.south) / 2);
    this.scene.add(new HemisphereLight(0xf2f6ff, 0x7c7468, 0.68));
    const key = new DirectionalLight(0xfff4e0, 0.88);
    key.position.copy(center).add(new Vector3(-54, 84, 56));
    const target = new Object3D();
    target.position.copy(center);
    this.scene.add(target);
    key.target = target;
    key.castShadow = true;
    key.shadow.mapSize.set(4096, 4096);
    const s = key.shadow.camera;
    s.left = -95; s.right = 95; s.top = 95; s.bottom = -95; s.near = 1; s.far = 320;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    this.scene.add(key);
    const fill = new DirectionalLight(0xd0e4ff, 0.28);
    fill.position.copy(center).add(new Vector3(40, 50, -60));
    this.scene.add(fill);
  }

  // one sign at each end of a picking aisle listing the zone letters of the rows facing it
  aisleSigns() {
    const groups = {};
    this.locs.filter((l) => l.level <= 2).forEach((l) => {
      const side = l.sx < this.io.x ? "L" : "R";
      const key = `${side}|${l.aisleY}`;
      const g = groups[key] || (groups[key] = { side, aisleY: l.aisleY, letters: new Set(), x0: Infinity, x1: -Infinity });
      g.letters.add(l.zone);
      g.x0 = Math.min(g.x0, l.sx - l.sw / 2);
      g.x1 = Math.max(g.x1, l.sx + l.sw / 2);
    });
    return Object.values(groups).map((g) => ({
      text: `CODES ${[...g.letters].sort().join("/")}`,
      x: g.side === "L" ? g.x0 - 1.0 : g.x1 + 1.0,
      z: this.T.z(g.aisleY),
    }));
  }

  computePresets() {
    const B = this.building.bounds;
    const cx = (B.west + B.east) / 2, cz = (B.north + B.south) / 2;
    const zone = this.building.zone;
    const zx = (zone.x0 + zone.x1) / 2, zz = (zone.z0 + zone.z1) / 2;
    const dz = this.building.doorZs[1];
    // busiest aisle by recorded picks
    const byAisle = {};
    this.locs.forEach((l) => (byAisle[l.aisleY] = (byAisle[l.aisleY] || 0) + l.picks));
    const hotY = Number(Object.entries(byAisle).sort((a, b) => b[1] - a[1])[0][0]);
    const hz = this.T.z(hotY);
    const off = this.building.office, deskX = (off.x0+off.x1)/2;
    return {
      1: { label: t("cam.all"), pos: new Vector3(cx + 14, 57, B.south + 29), target: new Vector3(cx + 4, 0, cz + 6) },
      2: { label: t("cam.handoff"), pos: new Vector3(zx - 7, 4.5, zz + 10), target: new Vector3(zx, 1, zz - 1) },
      3: { label: t("cam.ship"), pos: new Vector3(B.east - 17, 6, dz + 12), target: new Vector3(B.east - 4, 1.5, dz) },
      4: { label: t("cam.busy"), pos: new Vector3(this.bounds.minX - 3.5, 1.7, hz), target: new Vector3(this.bounds.minX + 8, 1.4, hz) },
      5: { label: t("mon.office"), pos: new Vector3(deskX,1.95,off.z0+.7), target: new Vector3(deskX,1.49,off.z1-.2) },
      6: { label: t("cam.yard"), pos: new Vector3(B.east + 36, 8.6, this.building.doorZs[2] + 36), target: new Vector3(B.east + 2, 0.4, this.building.doorZs[1] + 6) },
    };
  }

  goPreset(n) {
    const p = this.presets[n];
    if (!p) return;
    this.focus = null;
    if (!this.hud) this.nav.goTo(p.pos, p.target);
    else this.flyTo(p.pos, p.target);
  }

  // The first view a visitor gets (Page.welcome): low in the packing area, the benches and the take-away line in front of the lens, the racks behind (where the film of the arrival ends).
  // On a canvas that is taller than wide (a phone upright, a narrow window) that view shows the take-away line and an empty bench, the people being off to the right: the camera then
  // stands in the same hall at the packer closest to the place of the wide view, a person at work large under the card (openingView.js; docs/design/static-site.md, First sight).
  goWelcome() {
    this.focus = null;
    this.placeOpening();
    this.camera = this.nav.activeCamera;
    this.hoverDirty = true;
  }

  placeOpening() {
    const wide = { position: new Vector3(22.8, 2.7, 10.6), target: new Vector3(17, 1.05, 5.0) };
    const sim = this.timeline && this.timeline.sim, from = { x: wide.position.x, z: wide.position.z };
    const benches = ((sim && sim.anchors && sim.anchors.packTables) || []).slice(0, (sim && sim.packStationCount) || 0);
    const bench = benches.reduce((a, b) => (!a || Math.hypot(b.x - from.x, b.z - from.z) < Math.hypot(a.x - from.x, a.z - from.z) ? b : a), null);
    // only in the hall the wide view is made for: a bench farther off is another room (the visitor's own), where the wide view stays as it was
    const view = bench && Math.hypot(bench.x - from.x, bench.z - from.z) < 8 && openingView({ width: this.container.clientWidth, height: this.container.clientHeight, person: { x: bench.x - 0.1, z: bench.z + 0.7 } }); // where the packer stands at the bench (BENCH_X, BENCH_Z of sim/subsystems/line.js)
    this.nav.goTo(view ? new Vector3(...view.position) : wide.position, view ? new Vector3(...view.target) : wide.target);
    this.opening = { position: this.nav.camera.position.clone(), target: this.nav.target.clone() }; // where it stands, to see whether somebody has moved it since (reopen)
  }

  // The canvas changed its shape (the phone is turned, the window resized): a camera still where the opening view put it is put where the opening view of the new shape is; one that has been
  // touched since (dragged, zoomed, keys, a preset, Follow, a flight) stays where the visitor left it.
  reopen() {
    const o = this.opening, nav = this.nav;
    if (!o) return;
    const here = nav.mode === "orbit" && !nav.followAgent && !this.flight && nav.camera.position.distanceToSquared(o.position) < 1e-6 && nav.target.distanceToSquared(o.target) < 1e-6;
    if (here) this.placeOpening(); else this.opening = null;
    if (here) this.camera = nav.activeCamera;
  }

  // The day opens behind the first picker out (Page.ownDay): somebody pushing a trolley is always in the picture, where the overview is mostly bare floor.
  followFirstPicker() {
    const agents = this.timeline.getAgents();
    const out = agents.find((a) => /^P\d+$/.test(a.id) && a.active);
    this.followAgent(out ? out.id : "P1", "behind");
  }

  // The packing benches the day has (their number changes where they stand), from the side the welcome looks from.
  goBenches() {
    const sim = this.timeline.sim, tables = (sim.anchors?.packTables || []).slice(0, sim.packStationCount);
    if (!tables.length) return this.goWelcome();
    const x0 = Math.min(...tables.map((p) => p.x)), x1 = Math.max(...tables.map((p) => p.x)), z = tables.reduce((s, p) => s + p.z, 0) / tables.length, span = x1 - x0;
    const cx = (x0 + x1) / 2;
    this.nav.goTo(new Vector3(cx + 5.8 + span * 0.4, 2.7 + span * 0.1, z + 5.6 + span * 0.4), new Vector3(cx, 1.05, z));
    this.camera = this.nav.activeCamera;
    this.hoverDirty = true;
  }

  // The camera for a day shown from a moment (Page.ownDay; payload moment { kind, place }): where it happens, set at once. The start, where pickers are waited for: the whole floor,
  // to see how many are out; the packing benches (the welcome's view); an aisle: from its end, looking along it as the busiest-aisle preset does.
  goMoment(moment) {
    this.focus = null;
    if (moment.kind === "start") return this.followFirstPicker();
    if (moment.kind === "packing") return this.goBenches();
    let view = this.presets[1];
    if (moment.kind === "aisle") {
      const traffic = this.timeline.sim.traffic, mine = this.locs.filter((l) => traffic.aisleIdAt(l.sx, this.T.z(l.aisleY)) === moment.place);
      if (mine.length) { const x0 = Math.min(...mine.map((l) => l.sx)), z = this.T.z(mine[0].aisleY); view = { pos: new Vector3(x0 - 3.5, 1.7, z), target: new Vector3(x0 + 8, 1.4, z) }; }
    }
    this.nav.goTo(view.pos, view.target);
    this.camera = this.nav.activeCamera;
    this.hoverDirty = true;
  }

  flyTo(pos, target) {
    this.nav.clearFollow();
    this.nav.setMode("orbit");
    this.camera = this.nav.activeCamera;
    this.flight = { from: this.camera.position.clone(), pivot: this.nav.target.clone(), pos, target, start: performance.now() };
    this.mouse = null;
    this.hoverDirty = true;
  }

  inspectLocation(loc, picking = false) {
    const z = this.T.z(loc.aisleY);
    const side = loc.sx < this.io.x ? 1 : -1;
    const y = picking ? 1.15 : loc.base + (loc.level >= 3 ? 0.28 : 0.46);
    const pos = new Vector3(loc.sx + side * (picking ? 2.8 : 1.1), y + (picking ? 1.05 : 0.32), z);
    this.focus = loc;
    this.flyTo(pos, new Vector3(loc.sx, y, picking ? z : loc.sz));
  }

  hitAt(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return this.pick({ x: 2 * (event.clientX - rect.left) / rect.width - 1, y: 1 - 2 * (event.clientY - rect.top) / rect.height });
  }

  resetZoom() {
    this.goPreset(1);
  }

  // ---------- colours ----------
  heat(picks) {
    if (!picks) return new Color("#e2e2e2");
    const t = Math.log(1 + picks) / Math.log(1 + this.meta.maxPicks);
    return new Color(`hsl(${Math.round(55 - 55 * t)}, 90%, ${Math.round(78 - 40 * t)}%)`);
  }

  locColor(loc) {
    if (this.colorMode === "stock") return new Color().setHSL(loc.fill * 0.33, 0.8, 0.46);
    if (this.colorMode === "picks") return this.heat(loc.picks);
    if (this.colorMode === "class") return new Color(CLASS_COLORS[loc.code] || CLASS_COLORS["?"]);
    return new Color(KRAFT);
  }

  cartonColor(loc, slot, k) {
    if (this.colorMode !== "real") return this.locColor(loc);
    if (slot.size.h > 0.3) return new Color(LARGE_COLORS[hashString(loc.id + k) % LARGE_COLORS.length]);
    const ref = this.meta.refs[loc.cells[slot.cells[0]][0]];
    return new Color(SHOEBOX_COLORS[hashString(ref) % SHOEBOX_COLORS.length]);
  }

  faded(loc) {
    // pick mode: levels 3-4 (replenishment, ~no picks) are see-through so levels 1-2 stay visible
    return this.colorMode === "picks" && loc.level >= 3;
  }

  // ---------- boxes ----------
  createBoxes() {
    if (this.boxGroup) {
      this.scene.remove(this.boxGroup);
      disposeObject(this.boxGroup.children[0]);
    }
    if (this.cartonGroup) { this.scene.remove(this.cartonGroup); disposeObject(this.cartonGroup); }

    // Cheap shared proxies for broad-phase raycasting. Both display modes are instanced.
    this.boxGroup = new Group();
    this.boxGroup.visible = false;
    const proxy = new BoxBufferGeometry();
    const material = new MeshBasicMaterial();
    this.locs.forEach(loc => {
      const mesh = new Mesh(proxy, material);
      mesh.position.set(loc.sx, loc.base + loc.height / 2, loc.sz);
      mesh.scale.set(loc.sw, loc.height, loc.depth);
      mesh.item = loc;
      mesh.updateMatrixWorld();
      this.boxGroup.add(mesh);
    });

    this.cartonGroup = new Group();
    this.inventory = createInventory(this.locs, this.meta.refs, this.meta.replay.demand, 9173,
      { pickCapacity: PICK_CAPACITY, caseCapacity: CASE_CAPACITY });
    this.stock = new StockRacks(this);
    this.scene.add(this.boxGroup, this.cartonGroup);
    this.applyStyle();
  }

  applyStyle() {
    this.stock.bars.visible = this.viewMode === "boxes";
    this.stock.style();
    this.renderer.shadowMap.needsUpdate = true;
  }

  setColorMode(mode) {
    this.colorMode = mode;
    this.applyStyle();
  }

  setViewMode(mode) {
    this.viewMode = mode;
    this.applyStyle();
  }

  // Reload: new data for the same depot; keeps the camera, view and colour mode
  refreshLayout(data) {
    this.timeline.reset(false);
    this.focus = null;
    this.locs = enrichLocations(data, this.meta.supportPoints, this.T);
    this.createBoxes();
    this.timeline.reset(true);
  }

  // ---------- hover ----------
  createHighlight() {
    const edges = new EdgesGeometry(new BoxGeometry(1, 1, 1));
    this.hlLoc = new LineSegments(edges, new LineBasicMaterial({ color: 0x00f4d5, depthTest: false }));
    this.hlBox = new LineSegments(edges, new LineBasicMaterial({ color: 0x00e5ff }));
    this.hlLoc.renderOrder = 10;
    this.hlLoc.visible = this.hlBox.visible = false;
    this.scene.add(this.hlLoc, this.hlBox);
  }

  buildTooltip() {
    this.tooltip = document.createElement("div");
    this.tooltip.id = "Tooltip";
    this.tooltip.className = "fw_tooltip";
    this.container.appendChild(this.tooltip);
    this.raycaster = new Raycaster();
    const canvas = this.renderer.domElement;
    canvas.addEventListener("mousemove", (e) => {
      const rect = canvas.getBoundingClientRect();
      this.mouse = { x: ((e.clientX - rect.left) / rect.width) * 2 - 1, y: -((e.clientY - rect.top) / rect.height) * 2 + 1, cx: e.clientX - rect.left, cy: e.clientY - rect.top };
      this.hoverDirty = true;
    });
    canvas.addEventListener("dblclick", (event) => {
      if (this.nav.mode !== "orbit" || this.selecting) return;
      const hit = this.hitAt(event);
      if (hit) this.inspectLocation(hit.loc);
    });
    let clickDown = null;
    canvas.addEventListener("pointerdown", (e) => { clickDown = e; });
    canvas.addEventListener("click", (e) => {
      if (this.selecting || this.nav.mode === "walk" || !clickDown) return;
      if (Math.hypot(e.clientX - clickDown.clientX, e.clientY - clickDown.clientY) > 5) return;
      const agent = this.hitAgentAt(e);
      if (agent) this.followAgent(agent.id);
    });
    this.controls.addEventListener("change", () => { this.hoverDirty = true; });
    canvas.addEventListener("mouseleave", () => { this.mouse = null; this.hoverDirty = true; });
  }

  pick(ndc) {
    this.raycaster.setFromCamera(new Vector2(ndc.x, ndc.y), this.camera);
    this.raycaster.far = 300;
    const candidates = this.raycaster.intersectObjects(this.boxGroup.children);
    const bounds = new Box3(), point = new Vector3(), center = new Vector3(), size = new Vector3();
    for (const hit of candidates) {
      const loc = hit.object.item;
      if (this.faded(loc)) continue;
      if (this.viewMode === "blocks") return { loc, slot: loc.cartons[0] || loc.slots[0], k: 0 };
      let nearest = Infinity, selected;
      for (const slot of loc.cartons) {
        if (slot === loc.inTransit) continue;
        bounds.setFromCenterAndSize(center.set(slot.x, slot.y, slot.z), size.set(slot.size.w, slot.size.h, slot.size.d));
        if (!this.raycaster.ray.intersectBox(bounds, point)) continue;
        const distance = point.distanceToSquared(this.camera.position);
        if (distance < nearest) { selected = slot; nearest = distance; }
      }
      if (selected) return { loc, slot: selected, k: selected.cells[0] };
    }
    return null;
  }

  updateHover() {
    const walking = this.nav.mode === "walk";
    const now = performance.now();
    if (!walking && !this.hoverDirty) return;
    if (walking && now - (this.lastWalkPick || 0) < 120) return;
    this.lastWalkPick = now;
    this.hoverDirty = false;

    const ndc = walking ? { x: 0, y: 0 } : this.mouse;
    const res = ndc ? this.pick(ndc) : null;
    this.hovered = res;
    if (!res) {
      this.tooltip.style.display = "none";
      this.hlLoc.visible = this.hlBox.visible = false;
      if (this.focus && !walking) {
        const l = this.focus;
        this.hlLoc.position.set(l.sx, l.base + l.height / 2, l.sz);
        this.hlLoc.scale.set(l.sw, l.height, l.depth);
        this.hlLoc.visible = true;
      }
      return;
    }
    const { loc, slot, k } = res;
    const h = loc.height * 0.92;
    this.hlLoc.position.set(loc.sx, loc.base + h / 2, loc.sz);
    this.hlLoc.scale.set(loc.sw * 0.96, h, loc.depth * 0.92);
    this.hlLoc.visible = true;
    this.hlBox.visible = this.viewMode === "boxes";
    this.hlBox.position.set(slot.x, slot.y, slot.z);
    this.hlBox.scale.set(slot.size.w + 0.01, slot.size.h + 0.01, slot.size.d + 0.01);

    const refs = this.meta.refs;
    const cell = (i) => t("tip.cellSize", { ref: refs[loc.cells[i][0]], size: loc.cells[i][1] });
    const row = (a, b) => `<p><b>${a}</b> ${b}</p>`;
    const sku = this.inventory.locations.get(loc.id)[slot.cells[0]];
    const group = this.inventory.sku.get(sku.key);
    const face = totals(group.face), reserve = totals(group.reserve);
    const pairsOf = (qty, max) => qty + " / " + t("pk.pairs", { count: max });
    const info = loc.level <= 2 ? t("tip.perBox") : t("tip.perCase", { n: Math.min(6, sku.qty - slot.ordinal * 6) });
    const boxInfo = this.stock.isScenery(sku) ? row(t("tip.synthetic"), t("tip.notOrdered")) : row(t("tip.synthetic"), loc.level <= 2 ? pairsOf(loc.pairs, PICK_CAPACITY) : pairsOf(loc.pairs, CASE_CAPACITY * SMALL_PER_LARGE) + ", " + t("tip.cartons", { cartons: loc.cartons.length, cases: CASE_CAPACITY })) +
      (this.viewMode === "blocks" ? "" : row(t("tip.cell", { n: sku.index + 1 }), cell(sku.index)) +
        row(t("tip.cellStock"), pairsOf(sku.qty, sku.max)) + row(t("tip.box"), info) +
        row(t("tip.skuStock"), t("tip.skuStockValue", { face: face.qty + "/" + face.max, reserve: reserve.qty + "/" + reserve.max })));
    this.tooltip.innerHTML =
      row(t("tip.loc"), loc.id) +
      row(t("tip.aisleBay"), `${loc.zone} / ${loc.bay}`) +
      row(t("tip.levelSlot"), `${loc.level} / ${loc.slot === 0 ? t("tip.fullWidth") : loc.slot} ${loc.level >= 3 ? t("tip.forReplenishment") : t("tip.forPicking")}`) +
      (loc.id === "K-23-40" ? row(t("tip.inferred"), t("tip.inferredWhy")) : "") +
      row(t("tip.class"), loc.code) +
      row(t("tip.history"), loc.picks) +
      boxInfo;
    if (walking) {
      this.tooltip.style.left = `${this.container.clientWidth / 2 + 24}px`;
      this.tooltip.style.top = `${this.container.clientHeight / 2 + 24}px`;
    } else {
      this.tooltip.style.left = `${this.mouse.cx + 16}px`;
      this.tooltip.style.top = `${this.mouse.cy}px`;
    }
    this.tooltip.style.display = "block";
    const tip = this.tooltip;
    tip.style.left = Math.max(0, Math.min(parseFloat(tip.style.left), this.container.clientWidth - tip.offsetWidth - 8)) + "px";
    tip.style.top = Math.max(0, Math.min(parseFloat(tip.style.top), this.container.clientHeight - tip.offsetHeight - 8)) + "px";
  }

  hitAgentAt(event) {
    if (!this.timeline) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    this.raycaster.far = 300;
    const agents = this.timeline.getAgents().filter((a) => a.active || a.visible !== false);
    // 1. Check overhead badges in Top-View first
    if (this.agentMarkers && this.agentMarkers.group.visible) {
      const hits = this.raycaster.intersectObjects(this.agentMarkers.pickableMeshes(), false);
      if (hits.length) {
        const aid = hits[0].object.userData.agentId;
        const found = agents.find((a) => a.id === aid);
        if (found) return found;
      }
    }
    // 2. Check 3D agent bounding boxes (picker + trolley, forklift, packer)
    const box = new Box3(), pt = new Vector3();
    let best = null, bestDist = Infinity;
    for (const a of agents) {
      const r = a.kind === "forklift" ? 1.4 : 0.95;
      box.setFromCenterAndSize(pt.set(a.pos.x, 1.0, a.pos.z), new Vector3(r * 2, 2.2, r * 2));
      if (this.raycaster.ray.intersectBox(box, pt)) {
        const d = pt.distanceToSquared(this.camera.position);
        if (d < bestDist) { bestDist = d; best = a; }
      }
    }
    return best;
  }

  followAgent(agentId, style) {
    if (!this.timeline) return;
    const agents = this.timeline.getAgents();
    const target = agents.find((a) => a.id === agentId || (agentId === "FL" && a.id === "FL1"))
      || agents.find((a) => a.active) || agents[0];
    if (!target) return;
    this.flight = null;
    this.nav.setFollow(target, style || this.nav.followStyle || "shoulder");
    this.camera = this.nav.activeCamera;
    this.applyStyle();
    this.hoverDirty = true;
  }

  cycleFollowAgent() {
    if (!this.timeline) return;
    const all = this.timeline.getAgents();
    const candidates = all.filter((a) => a.active || a.id === "P1" || a.id === "PK");
    if (!candidates.length) return;
    const curId = this.nav.followAgent?.id;
    const idx = curId ? candidates.findIndex((a) => a.id === curId) : -1;
    const next = candidates[(idx + 1) % candidates.length];
    this.followAgent(next.id);
  }

  cycleFollowStyle() {
    if (!this.nav.followAgent) { this.cycleFollowAgent(); return; }
    const order = ["shoulder", "behind", "top"];
    const next = order[(order.indexOf(this.nav.followStyle) + 1) % order.length];
    this.followAgent(this.nav.followAgent.id, next);
  }

  // ---------- HUD: navigation buttons and help ----------
  createHud() {
    const hud = document.createElement("div");
    hud.className = "fw_hud";
    hud.innerHTML =
      `<div class="fw_buttons">` +
      `<button data-act="walk">${hudText("hud.walk")}</button>` +
      `<button data-act="top">${hudText("hud.top")}</button>` +
      `<button data-act="follow">${hudText("hud.follow")}</button>` +
      `<button data-act="follow-style" style="display:none">Cam: Shoulder (C)</button>` +
      `<button data-act="heatmap">${hudText("hud.heat")}</button>` +
      Object.entries(this.presets).map(([n, p]) => `<button data-preset="${n}" title="${p.label}">${n}<span class="fw_pl"> ${p.label}</span></button>`).join("") +
      `<button data-act="help">${hudText("hud.help")}</button></div>` +
      `<div class="fw_help">` +
      `<p><b>${t("hud.orbit")}</b> ${t("hud.orbit.text")}</p>` +
      `<p><b>${t("hud.top")}</b> ${t("hud.top.text")}</p>` +
      `<p><b>${t("hud.follow")}</b> ${t("hud.follow.text")}</p>` +
      `<p><b>${t("hud.heat")}</b> ${t("hud.heat.text")}</p>` +
      `<p><b>${t("hud.walk")}</b> ${t("hud.walk.text")}</p></div>`;
    this.container.appendChild(hud);
    this.hud = hud;
    this.crosshair = document.createElement("div");
    this.crosshair.className = "fw_crosshair";
    this.container.appendChild(this.crosshair);
    this.walkHint = document.createElement("div");
    this.walkHint.className = "fw_walkhint";
    this.container.appendChild(this.walkHint);
    this.followHint = document.createElement("div");
    this.followHint.className = "fw_walkhint";
    this.container.appendChild(this.followHint);

    const toggleHelp = () => {
      clearTimeout(this.helpTimeout);
      hud.classList.toggle("show_help");
    };
    hud.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.preset) this.goPreset(Number(b.dataset.preset));
      if (b.dataset.act === "walk") {
        this.nav.clearFollow();
        this.nav.setMode(this.nav.mode === "walk" ? "orbit" : "walk");
      }
      if (b.dataset.act === "top") {
        this.nav.clearFollow();
        this.nav.setMode(this.nav.mode === "top" ? "orbit" : "top");
      }
      if (b.dataset.act === "follow") this.cycleFollowAgent();
      if (b.dataset.act === "follow-style") this.cycleFollowStyle();
      if (b.dataset.act === "heatmap") this.toggleCongestionHeatmap();
      if (b.dataset.act === "help") toggleHelp();
      b.blur();
    });
    this.onHudKey = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (/^Digit[1-6]$/.test(e.code)) this.goPreset(Number(e.code.slice(5)));
      if (e.code === "KeyV" && !e.repeat) this.cycleFollowAgent();
      if (e.code === "KeyC" && !e.repeat && this.nav.followAgent) this.cycleFollowStyle();
      if (e.code === "KeyM" && !e.repeat) this.toggleCongestionHeatmap();
      if (e.code === "KeyH" && !e.repeat) toggleHelp();
    };
    window.addEventListener("keydown", this.onHudKey);
    this.updateHud("orbit", false);
  }

  toggleCongestionHeatmap(force) {
    if (!this.congestionOverlay) return;
    const next = force !== undefined ? Boolean(force) : !this.congestionOverlay.enabled;
    this.congestionOverlay.setEnabled(next);
    const btn = this.hud && this.hud.querySelector('[data-act="heatmap"]');
    if (btn) {
      btn.style.background = next ? "#b91c1c" : "";
      btn.style.color = next ? "#ffffff" : "";
    }
    this.hoverDirty = true;
  }

  updateHud(mode, locked) {
    if (!this.hud) return;
    this.camera = this.nav.activeCamera;
    const walk = mode === "walk";
    const top = mode === "top";
    this.hud.querySelector('[data-act="walk"]').textContent = walk ? hudText("hud.orbit.btn") : hudText("hud.walk");
    const topBtn = this.hud.querySelector('[data-act="top"]');
    if (topBtn) {
      topBtn.textContent = top ? hudText("hud.3d") : hudText("hud.top");
      topBtn.style.background = top ? "#42433f" : "";
      topBtn.style.color = top ? "#ffffff" : "";
    }
    this.crosshair.style.display = walk ? "block" : "none";
    this.walkHint.style.display = walk ? "block" : "none";
    this.walkHint.textContent = locked
      ? t("hud.walk.lock")
      : t("hud.walk.free");
    if (this.stock) this.applyStyle();
    this.hoverDirty = true;
  }

  updateFollowHud(agent, style) {
    this.timeline?.display();
    if (!this.hud) return;
    const fBtn = this.hud.querySelector('[data-act="follow"]');
    const sBtn = this.hud.querySelector('[data-act="follow-style"]');
    const labelMap = { shoulder: t("ins.shoulder"), behind: t("hud.behind"), top: t("hud.above") };
    if (agent) {
      fBtn.textContent = hudText("hud.follow.id", { id: agent.id });
      fBtn.style.background = "#42433f";
      fBtn.style.color = "#ffffff";
      sBtn.style.display = "";
      sBtn.textContent = narrowScreen() ? (labelMap[style] || style) : `${labelMap[style] || style} C`;
      this.followHint.style.display = "block";
      this.followHint.textContent = t("hud.follow.hint", { label: agent.label, statusText: agent.statusText });
    } else {
      fBtn.textContent = hudText("hud.follow");
      fBtn.style.background = "";
      fBtn.style.color = "";
      sBtn.style.display = "none";
      this.followHint.style.display = "none";
    }
    this.hoverDirty = true;
  }

  // ---------- loop ----------
  frame() {
    requestAnimationFrame(() => this.frame());
    const dt = Math.min(0.5, this.clock.getDelta());
    if (this.flight && this.nav.mode === "orbit") {
      const f = this.flight;
      const t = Math.min(1, (performance.now() - f.start) / 680);
      const u = t * t * (3 - 2 * t);
      this.camera.position.lerpVectors(f.from, f.pos, u);
      this.nav.target.lerpVectors(f.pivot, f.target, u);
      if (t === 1) this.flight = null;
    }
    this.nav.update(dt);
    this.timeline.update(dt);
    if (this.container.parentElement.classList.contains("wm_full")) {
      this.updateMonitor();
      if (this.mapSim !== this.sim || (this.mapTick !== this.sim.tickCount && performance.now()-this.mapTime>250)) {
        this.mapSim = this.sim;
        this.mapTick = this.sim.tickCount;
        this.mapTime = performance.now();
        this.drawMap();
      }
      this.hoverDirty = true;
      return;
    }
    if (this.timeline.paused) this.updateMonitor();

    const agents = this.timeline.getAgents();
    if (this.nav.followAgent) {
      const fresh = agents.find((a) => a.id === this.nav.followAgent.id);
      if (fresh) {
        this.nav.updateFollow(dt, fresh);
        this.followHint.textContent = t("hud.follow.hint", { label: fresh.label, statusText: fresh.statusText });
      }
    }

    this.camera = this.nav.activeCamera;
    const isTop = this.nav.mode === "top";
    this.building.officeView.update(this.sim,this.camera,this.officeAccess);
    this.building.ceiling.visible = !isTop && this.camera.position.y < WALL_H - 0.2;
    if (this.exterior.update(this.camera, isTop, this.indoorDoors)) this.hoverDirty = true;

    if (this.agentMarkers) {
      const badgeScale = isTop ? Math.max(0.85, Math.min(2.1, this.nav.topHalfH / 18)) : 1.0;
      this.agentMarkers.update(agents, isTop, badgeScale);
    }
    if (this.picking && this.picking.pickNumbers) {
      this.picking.pickNumbers.update(this.picking.pickers, isTop, this.nav.topHalfH);
    }
    if (this.congestionOverlay) {
      this.congestionOverlay.update(this.traffic, agents, this.camera, isTop, this.nav.topHalfH);
    }

    if (this.nav.dirty) {
      this.nav.dirty = false;
      this.hoverDirty = true;
    }
    // OrbitControls emits change on pan, rotation, presets and zoom.
    // A stationary overview needs no continuous GPU work.
    if (this.nav.mode === "walk" || this.nav.followAgent || this.hoverDirty || this.renderer.shadowMap.needsUpdate) {
      this.stock.cull(this.camera);
      this.drawMap();
      this.updateHover();
      this.renderer.render(this.scene, this.camera);
    }
  }
}

export default FootwearSimulator;
