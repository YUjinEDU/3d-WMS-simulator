// 3D view of the packing flow "line" (docs/sim/packing-line.md "State for the renderer"): the take-away line and what rides
// on it, the build area, the floor lanes, the dock workers with their cages and pallet jack, and the trucks over the yard.
// A pure observer: PackingStation.js calls sync() between its goods.begin() and goods.end(). Everything moves between the
// last two ticks; trucks are posed for the same moment.
import { Group, MeshLambertMaterial, Vector3 } from "three";
import { createHumanPicker } from "./human";
import { reachPalm } from "./handling";
import { Pool } from "./PackingGoods";
import DockTruck from "./DockTrucks";
import { FIXED_DT } from "../sim/WarehouseSim";
import { cartonSize, stack, FLOOR } from "../session/packingView";
import { Kit, makeElectricPalletJack, makeRollCage, ROLL_CAGE } from "./assets";
import { makeConveyor, makeBuildArea, makeLanes, pallet11Parts, filmMaterial, PALLET11, TURNTABLE_H } from "./assets/line";

const PUT_SEC = { ecom: 3.2, b2b: 4.5 }; // a packer's carton onto the line (the engine's, Weiblen 2014)
const ACT_SEC = { take: { ecom: 1, b2b: 2 }, put: { ecom: 2, b2b: 3 } }; // when a worker's step does not say
const CAGE_YAW = Math.PI / 2; // the open side to the builder, west
const JACK_AHEAD = 0.4; // m from the model's origin to the middle of the load on its forks (model: forks to -z)
const FORK_LIFT = 0.12, HANDLE_BACK = 1.24, CAGE_FACE = 0.4;
const YELLOW = 0xf2b400, PAPER = 0xfafaf5;

const mix = (a, b, f) => a + (b - a) * f;
const turn = (a, b, f) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * f;
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => { const a = clamp(x); return a * a * (3 - 2 * a); };

// 8 store cartons on a T11 pallet: a pinwheel of four per layer, the next layer turned the other way.
const PINWHEEL = [[-0.2, -0.3, 0.6, 0.4], [0.3, -0.2, 0.4, 0.6], [0.2, 0.3, 0.6, 0.4], [-0.3, 0.2, 0.4, 0.6]];
function palletPlace(i) {
  const [x, z, w, d] = PINWHEEL[i % 4], layer = Math.floor(i / 4), m = layer % 2 ? -1 : 1;
  return { x: x * m, y: 0.32 * (layer + 0.5), z, w, h: 0.32, d };
}

export default class PackingLine {
  constructor(w, parent, goods) {
    this.w = w;
    this.goods = goods;
    this.group = new Group();
    this.group.name = "packing-line";
    this.group.visible = false;
    parent.add(this.group);
    this.on = false;
    this.built = null; // key of the layout the furniture stands for
    this.colliders = [];
    this.workers = new Map(); // id -> {human, group, carried}
    this.trucks = null;
    this.real = { packStations: null, line: null, trucks: [null, null, null], time: 0, f: 0 };
    this.reset();
  }

  // What to draw, from the engine's state. null in the other flows.
  state(sim) {
    if (!sim.line) return null;
    const s = this.real;
    s.line = sim.line;
    s.packStations = sim.packStations;
    s.trucks[0] = sim.inboundTruck;
    s.trucks[1] = sim.outbound.bayB.truck;
    s.trucks[2] = sim.outbound.bayC.truck;
    s.time = sim.simTime;
    s.f = clamp((sim._accum || 0) / FIXED_DT);
    return s;
  }

  reset() {
    this.yaws = new Map(); // container id -> {yaw, off, held}: turns with whoever moves it, and stays as it was put down
    this.places = new WeakMap(); // container -> {n, list}
    this.lift = 0;
    this.clock = null;
    this.beltTick = null;
    this.travel = this.travelBefore = 0;
    for (const v of this.workers.values()) v.group.visible = false;
  }

  setOn(on) {
    if (on === this.on) return;
    this.on = on;
    this.group.visible = on;
    const w = this.w;
    if (!on) {
      if (this.trucks) this.trucks.forEach((t) => t.clear());
      this.reset();
    }
    w.building.setFlow(on ? "line" : "");
    this.walkColliders(on);
    w.renderer.shadowMap.needsUpdate = true;
    w.hoverDirty = true;
  }

  walkColliders(on) {
    const list = this.w.nav && this.w.nav.colliders;
    if (!list) return;
    for (const c of this.colliders) {
      const i = list.indexOf(c);
      if (on && i < 0) list.push(c);
      else if (!on && i >= 0) list.splice(i, 1);
    }
  }

  build(line) {
    const b = line.belt, key = [b.x0, b.x1, b.z, b.y, line.places[0].x, line.places[0].z, line.lanes.B[0].x, line.lanes.B[0].z].join();
    if (key === this.built) return;
    this.built = key;
    this.walkColliders(false);
    if (this.furniture) this.group.remove(this.furniture);
    this.furniture = new Group();
    this.conveyor = makeConveyor(b);
    this.area = makeBuildArea(line, 10);
    this.furniture.add(this.conveyor.group, this.area.group, makeLanes(line.lanes));
    this.group.add(this.furniture);
    this.colliders = [{ minX: b.x0, maxX: b.x1 + 0.1, minZ: b.z - b.width / 2 - 0.05, maxZ: b.z + b.width / 2 + 0.05 }, ...this.area.colliders];
    this.walkColliders(true);
    this.w.renderer.shadowMap.needsUpdate = true;
  }

  dynamic() {
    if (this.pools) return;
    const parts = (geometry) => [new MeshLambertMaterial({ color: 0xffffff, vertexColors: true }), 8, { geometry, cast: false }];
    this.pools = {
      cages: new Pool(this.group, ...parts(makeRollCage().group.children[0].geometry)),
      pallets: new Pool(this.group, ...parts(pallet11Parts(new Kit()).geometry())),
      film: new Pool(this.group, filmMaterial(), 8, { cast: false }),
    };
    this.jack = makeElectricPalletJack();
    this.group.add(this.jack.group);
    this.trucks = [0, 1, 2].map((door) => new DockTruck({ scene: this.group, exterior: this.w.exterior, indoorDoor: this.w.indoorDoors[door], door }));
  }

  // ---------- containers ----------
  yawOf(c, rigHeading) {
    let y = this.yaws.get(c.id);
    if (!y) this.yaws.set(c.id, y = { yaw: c.kind === "CAGE" ? CAGE_YAW : 0, off: 0, held: false });
    if (rigHeading === undefined) y.held = false;
    else {
      if (!y.held) { y.held = true; y.off = y.yaw - rigHeading; }
      y.yaw = rigHeading + y.off;
    }
    return y.yaw;
  }

  // Where the cartons of a container stand, in its own frame, y from its deck.
  cartonsIn(c) {
    let p = this.places.get(c);
    if (!p || p.n !== c.cartons.length) {
      const list = c.kind === "PALLET" && c.cartons.length <= 8 ? c.cartons.map((q, i) => palletPlace(i)) :
        stack(c.cartons, ...(c.kind === "CAGE" ? FLOOR.CAGE : FLOOR.PALLET));
      this.places.set(c, p = { n: c.cartons.length, list });
    }
    return p.list;
  }

  // closed: strapped (cage). film: 0..1 of the height (pallet).
  container(c, x, y, z, yaw, closed = false, film = 0) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw), cage = c.kind === "CAGE", deck = y + (cage ? ROLL_CAGE.deckY : PALLET11.top);
    const flat = this.goods.pools.flat;
    (cage ? this.pools.cages : this.pools.pallets).put(x, y, z, 1, 1, 1, 0xffffff, yaw);
    let top = 0;
    for (const p of this.cartonsIn(c)) {
      this.goods.box(x + p.x * cs + p.z * sn, deck + p.y - p.h / 2, z - p.x * sn + p.z * cs, p.w, p.h, p.d, yaw);
      top = Math.max(top, p.y + p.h / 2);
    }
    if (cage) {
      if (!closed) return;
      const f = -ROLL_CAGE.depth / 2 - 0.004; // the open face
      for (const h of [0.62, 1.12, 1.6]) flat.put(x + f * sn, y + h, z + f * cs, 0.8, 0.05, 0.012, 0x2f8a4e, yaw);
      flat.put(x + f * sn * 1.02, y + 1.36, z + f * cs * 1.02, 0.2, 0.14, 0.004, PAPER, yaw);
      return;
    }
    if (film > 0 && top > 0) {
      const h = (top + 0.06) * film;
      this.pools.film.put(x, y + PALLET11.top - 0.05 + h / 2, z, 1.12, h, 1.12, 0xffffff, yaw);
      if (film >= 1) flat.put(x - 0.564 * sn, y + 0.5, z - 0.564 * cs, 0.16, 0.12, 0.004, PAPER, yaw);
      else for (const e of [-1, 1]) { // the edge of the film as it climbs
        const top1 = y + PALLET11.top - 0.05 + h;
        flat.put(x + e * 0.56 * sn, top1, z + e * 0.56 * cs, 1.12, 0.012, 0.006, 0xf4f9ff, yaw);
        flat.put(x + e * 0.56 * cs, top1, z - e * 0.56 * sn, 0.006, 0.012, 1.12, 0xf4f9ff, yaw);
      }
    }
  }

  // ---------- the frame ----------
  sync(state, simDt, realDt) {
    const { line, f } = state, clock = Math.max(0, state.time - FIXED_DT * (1 - f));
    this.build(line);
    this.dynamic();
    const dt = this.clock === null ? 0 : Math.max(0, Math.min(1, clock - this.clock));
    this.clock = clock;
    for (const p of Object.values(this.pools)) p.begin();

    // the line: rollers run with it
    const belt = line.belt;
    if (this.beltTick !== state.time) {
      this.travelBefore = state.time > this.beltTick ? this.travel : belt.travel;
      this.travel = belt.travel;
      this.beltTick = state.time;
    }
    const step = Math.min(belt.speed === undefined ? 0.125 : belt.speed * FIXED_DT, Math.max(0, this.travel - this.travelBefore));
    this.conveyor.scroll(this.travel - step * (1 - f));

    // workers first: the carton one is taking off the line is drawn in their hands' way
    let holder = null, taken = null;
    for (const v of this.workers.values()) v.seen = false;
    line.workers.forEach((worker, i) => {
      if (worker.rig && worker.rig === line.jack) holder = worker;
      const t = this.syncWorker(worker, i, line, f, clock);
      if (t) taken = t;
    });
    for (const v of this.workers.values()) v.group.visible = v.seen;

    for (const o of belt.items) {
      if (o === taken) continue;
      const { h, d } = cartonSize(o.carton.channel, o.carton.units);
      this.goods.box(mix(o.prevX === undefined ? o.x : o.prevX, o.x, f), belt.y, belt.z, o.len, h, d);
    }

    // the build area
    let carriage = 0.35; // height of the film roll: up the mast with the pallet that is wrapped
    for (const p of line.places) {
      const pallet = p.kind === "PALLET";
      const share = p.phaseSec ? clamp((clock - p.phaseAt) / p.phaseSec) : 1;
      const filming = p.phase === "film";
      if (filming) carriage = Math.max(carriage, 0.3 + 0.85 * share);
      const c = p.container;
      if (!c) continue;
      let yaw = this.yawOf(c);
      if (filming) yaw += Math.round(p.phaseSec * 0.15) * Math.PI * 2 * ease(share); // the turntable: whole turns
      this.container(c, p.x, pallet ? TURNTABLE_H : 0, p.z, yaw, p.phase === "ready" || p.phase === "closing" && share > 0.5, filming ? share : p.phase === "ready" ? 1 : 0);
    }
    this.area.carriage.position.y = carriage;
    for (const bay of ["B", "C"]) for (const s of line.lanes[bay]) if (s.container) this.container(s.container, s.x, 0, s.z, this.yawOf(s.container), true, 1);
    for (const worker of line.workers) {
      const r = worker.rig;
      if (!r || r === line.jack || !r.load) continue;
      const h = turn(r.prevHeading, r.heading, f);
      this.container(r.load, mix(r.prevX, r.x, f), 0, mix(r.prevZ, r.z, f), this.yawOf(r.load, h), true);
    }
    this.syncJack(line, holder, f, dt, simDt, realDt);
    this.syncTrucks(state, clock, realDt);
    for (const p of Object.values(this.pools)) p.end();
  }

  syncJack(line, holder, f, dt, simDt, realDt) {
    const j = line.jack, h = turn(j.prevHeading, j.heading, f), x = mix(j.prevX, j.x, f), z = mix(j.prevZ, j.z, f);
    const cs = Math.cos(h), sn = -Math.sin(h), { jack } = this;
    // The forks are down again when the engine hands the pallet over, at the end of the step that sets it down.
    const step = holder && holder.steps && holder.steps[holder.step];
    if (step && (step.done === "park" || step.done === "aboard") && step.sec) this.lift = 1 - clamp((holder.timer - FIXED_DT * (1 - f)) / step.sec);
    else this.lift += Math.max(-dt, Math.min(dt, (j.up ? 1 : 0) - this.lift));
    jack.group.position.set(x - JACK_AHEAD * cs, 0, z - JACK_AHEAD * sn);
    jack.group.rotation.y = h - Math.PI / 2;
    jack.setLift(this.lift);
    jack.setTillerTilt(holder ? 0.35 : 0.06);
    jack.setDriving(Math.hypot(j.x - j.prevX, j.z - j.prevZ) / FIXED_DT);
    jack.update(simDt, realDt);
    if (!j.load) return;
    let y = this.lift * FORK_LIFT;
    if (line.places.some((p) => p.kind === "PALLET" && Math.abs(p.x - x) < 0.6 && Math.abs(p.z - z) < 0.3)) y = Math.max(y, TURNTABLE_H);
    this.container(j.load, x, y, z, this.yawOf(j.load, h), true, 1);
  }

  syncTrucks(state, clock, realDt) {
    state.trucks.forEach((tr, i) => {
      const dock = this.trucks[i];
      const kind = tr && tr.kind, phase = kind ? tr.phase : "away";
      if (dock.show(kind, phase, clock - (tr ? tr.phaseAt : 0))) this.w.hoverDirty = true;
      if (dock.update(realDt)) this.w.hoverDirty = true;
      const truck = dock.truck;
      if (!truck || !truck.group.visible) return;
      const list = tr.load && tr.load.containers;
      // Door A: what is still to be unloaded; else what the engine says is aboard but does not list.
      truck.setPalletCount(i === 0 ? (tr.pendingPallets ? tr.pendingPallets.length : tr.onBoard || 0) : list && list.length ? 0 : tr.onBoard || 0);
      if (i === 0 || !list) return;
      const bodyYaw = truck.bed.parent.rotation.y;
      for (let k = 0; k < list.length && k < truck.capacity; k++) {
        const s = truck.slotLocal(k);
        const p = this.tmp.set(s.x, 0, s.z).applyMatrix4(truck.bed.matrixWorld);
        this.container(list[k], p.x, p.y, p.z, bodyYaw + this.yawOf(list[k]), true, 1);
      }
    });
  }

  // ---------- dock workers ----------
  worker(id, i) {
    let v = this.workers.get(id);
    if (!v) {
      const human = createHumanPicker(3 + i * 2), group = new Group();
      group.add(human.group);
      this.group.add(group);
      this.workers.set(id, v = { human, group, pos: new Vector3(), heading: 0, seen: true });
    }
    return v;
  }

  // Both palms: centre (x, y, z), `half` apart across the body that looks along h.
  hands(human, h, x, y, z, half, left = true, right = true) {
    const rx = Math.sin(h) * half, rz = Math.cos(h) * half;
    if (left) reachPalm(human, "L", this.tmp.set(x - rx, y, z - rz));
    if (right) reachPalm(human, "R", this.tmp.set(x + rx, y, z + rz));
  }

  syncWorker(w, i, line, f, clock) {
    const v = this.worker(w.id, i), { human, group } = v;
    v.seen = true;
    const h = v.heading = turn(w.prevHeading, w.heading, f);
    v.pos.set(mix(w.prevX, w.x, f), 0, mix(w.prevZ, w.z, f));
    group.position.copy(v.pos);
    group.rotation.y = h;
    const walking = Math.abs(w.stride - w.prevStride) > 1e-4, stride = mix(w.prevStride, w.stride, f);
    human.updatePose(walking ? { mode: "walk", stride } : { mode: "idle" });
    group.updateMatrixWorld(true);
    const dx = Math.cos(h), dz = -Math.sin(h), p = v.pos, rig = w.rig;
    const step = w.steps && w.steps[w.step];
    const channel = w.carton ? w.carton.channel : "ecom";
    const elapsed = Math.max(0, w.timer - FIXED_DT * (1 - f));

    if (rig) {
      const rh = turn(rig.prevHeading, rig.heading, f), rx = mix(rig.prevX, rig.x, f), rz = mix(rig.prevZ, rig.z, f);
      const back = rig === line.jack ? HANDLE_BACK : CAGE_FACE, hx = rx - back * Math.cos(rh), hz = rz + back * Math.sin(rh);
      // Pulling a longer way one walks ahead of the jack and holds the handle behind with one hand.
      if ((hx - p.x) * dx + (hz - p.z) * dz < 0) this.hands(human, h, hx, 1.1, hz, 0.16, false, true);
      else this.hands(human, rh, hx, rig === line.jack ? 1.18 : 1.12, hz, rig === line.jack ? 0.15 : 0.22);
      return null;
    }
    if (w.phase === "take") {
      const o = line.belt.items[0];
      if (!o) return null;
      const { h: ch } = cartonSize(o.carton.channel, o.carton.units), sec = step && step.sec || ACT_SEC.take[o.carton.channel];
      const k = ease((elapsed / sec - 0.35) / 0.65);
      const bx = mix(o.prevX === undefined ? o.x : o.prevX, o.x, f);
      const x = mix(bx, p.x + 0.36 * dx, k), z = mix(line.belt.z, p.z + 0.36 * dz, k), y = mix(line.belt.y, 0.9, k);
      human.map.spine.rotation.z = -0.3 * (1 - k) - 0.08;
      group.updateMatrixWorld(true);
      this.goods.box(x, y, z, o.len, ch, cartonSize(o.carton.channel, o.carton.units).d, k * (h + Math.PI / 2));
      this.hands(human, h, x, y + ch / 2, z, 0.17);
      return o;
    }
    if (w.carton) {
      const { w: cw, h: ch, d } = cartonSize(channel, w.carton.units);
      let x = p.x + 0.36 * dx, y = 0.92, z = p.z + 0.36 * dz, yaw = h + Math.PI / 2;
      const place = line.places[w.place];
      if (w.phase === "put" && place && place.container) { // from the hands to its place in the container
        const c = place.container, n = c.cartons.length, sec = step && step.sec || ACT_SEC.put[channel];
        const slot = c.kind === "PALLET" ? palletPlace(Math.min(n, 7)) : this.nextSlot(c, w.carton);
        const cy = this.yawOf(c), cs = Math.cos(cy), sn = Math.sin(cy);
        const sx = place.x + slot.x * cs + slot.z * sn, sz = place.z - slot.x * sn + slot.z * cs;
        const sy = (c.kind === "CAGE" ? ROLL_CAGE.deckY : PALLET11.top + TURNTABLE_H) + slot.y - slot.h / 2;
        const k = ease(elapsed / sec);
        x = mix(x, sx, k); z = mix(z, sz, k);
        y = mix(y, sy, k) + Math.sin(k * Math.PI) * 0.18;
        yaw = turn(yaw, cy, k);
        if (y < 0.75) human.updatePose({ mode: "pick", reach: 0.5 * ease(elapsed / sec * 2), targetY: y });
        group.updateMatrixWorld(true);
      }
      this.goods.box(x, y, z, cw, ch, d, yaw);
      this.hands(human, h, x, y + ch * 0.4, z, Math.min(0.24, cw / 2));
      return null;
    }
    if (w.phase === "close" && line.places[w.place]) { // strap, or tie on the film
      const wave = Math.sin(clock * 5) * 0.08;
      this.hands(human, h, p.x + 0.5 * dx, 1.05 + wave, p.z + 0.5 * dz, 0.2);
      return null;
    }
    if (walking) { // free hands swing
      const s = Math.sin(stride * 3.85) * 0.32;
      human.map.shoulderL.rotation.z = -s;
      human.map.shoulderR.rotation.z = s;
      human.map.forearmL.rotation.z = human.map.forearmR.rotation.z = 0.22;
    } else {
      human.map.shoulderL.rotation.z = human.map.shoulderR.rotation.z = 0.06;
      human.map.forearmL.rotation.z = human.map.forearmR.rotation.z = 0.14;
    }
    human.groundFeet();
    return null;
  }

  // Where the next carton will stand in a cage.
  nextSlot(c, carton) {
    let p = this.nextOf;
    if (!p || p.carton !== carton || p.n !== c.cartons.length) {
      const list = stack([...c.cartons, carton], ...FLOOR.CAGE);
      p = this.nextOf = { carton, n: c.cartons.length, slot: list.find((q) => q.carton === carton) };
    }
    return p.slot;
  }

  // ---------- packers ----------
  // A packer who brings a finished carton to the line: in the hands, then over onto the rollers.
  packerPut(st, view, line, f) {
    const w = st.packer, carton = st.outgoing && st.outgoing[0];
    if (!w || w.phase !== "put" || !carton) return false;
    const { human, pos } = view, h = view.heading, dx = Math.cos(h), dz = -Math.sin(h);
    const { w: cw, h: ch, d } = cartonSize(carton.channel, carton.units);
    const k = ease(Math.max(0, w.timer - FIXED_DT * (1 - f)) / PUT_SEC[carton.channel]);
    const x = pos.x + 0.36 * dx * (1 - k), z = mix(pos.z + 0.36 * dz, line.belt.z, k), y = mix(0.92, line.belt.y, k);
    this.goods.box(x, y, z, cw, ch, d, turn(h + Math.PI / 2, 0, k));
    human.map.spine.rotation.z = -0.08 - 0.3 * k;
    view.walker.updateMatrixWorld(true);
    this.hands(human, h, x, y + ch * 0.4, z, Math.min(0.24, cw / 2));
    return true;
  }
}
PackingLine.prototype.tmp = new Vector3(); // hand targets and bed places
