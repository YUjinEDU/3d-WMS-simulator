// Packing flow "line" (config packFlow: "line"): the packers keep to their benches and slide every finished carton onto a
// take-away line behind them, which carries it to the build area (dockWork.js). Tables, shelves, fetching and packing are
// those of the handled flow (packers.js). Fixed at reset(). Methods of WarehouseSim, attached to its prototype
// (subsystems/shared.js attachMethods). docs/sim/packing-line.md.
const { BELT, PLACE_X, PLACES, lineLanes, lineSolids, lineStations, beltZ } = require("../lineLayout");

const PUT_SEC = { ecom: 3.2, b2b: 4.5 }; // a carton from the bench onto the line (Weiblen 2014, B)
const LENGTH = { ecom: 0.36, b2b: 0.6 }; // m of a carton along the line (session/packingView.js cartonSize)
const BENCH_X = -0.1, BENCH_Z = 0.7, PUT_Z = 1.46; // where a packer stands at the bench and for the line, south of the bench line
// The way behind the benches, from the bench line: past those who stand at a bench, and beside the line.
const NORTH_Z = 1.06, SOUTH_Z = 1.46, SIDE_STEP = 0.7; // m, m, m/s
const IN_LANE = 0.95; // m from the bench line: from here on in the lane
const ABREAST = 0.42, BEHIND = 0.35, PRESSED_SEC = 12; // m along and across the lane that two people need; s
const FILE = 0.7, MEET = 3.5, STEP_OUT = 1.4; // m between two who walk one behind the other; ahead of somebody coming; before stepping out in front of somebody
const OWN_FIRST = 180; // s a ready order waits for the packer at whose shelf it stands (C)

class LineMethods {
  // Called by reset() before the stations are made.
  setupLine() {
    const { zone, bounds, doorZs } = this, most = lineStations(this.packStationCount), asked = this.packStationCount;
    this.packStationCount = Math.min(asked, most);
    this.traffic.fixtures = lineSolids(zone);
    this.line = {
      mostStations: most,
      belt: { x0: BELT.x0, x1: BELT.x1, z: beltZ(zone), width: BELT.width, y: BELT.y, speed: BELT.speed, gap: BELT.gap, travel: 0, items: [] },
      places: PLACES.map(([id, kind, channel, z]) => ({ id, kind, channel, x: PLACE_X, z, phase: "open", phaseAt: 0, phaseSec: 0, container: null })),
      lanes: lineLanes(bounds, doorZs),
      jack: null, workers: [], // startDock
      yard: { busy: null, until: 0, queue: [] },
      stats: { waitSec: 0, put: 0, peak: 0, cagesLoaded: 0, manoeuvres: 0 },
    };
    if (asked > most) this.logClamp(asked);
  }

  logClamp(asked) {
    this.bus.logEvent({
      simTime: this.simTime, type: "line.stations_clamped", layer: "physical", entityType: "station", entityId: "PACK", actorId: "SUP1",
      detail: `${asked} pack stations asked for, ${this.line.mostStations} fit in the row in front of the take-away line`,
    });
  }

  // An order goes to the packer at whose shelf its pairs stand, unless it has waited for long or nobody works there.
  ownShelfFirst(rec, st) {
    if (rec.readyAt === undefined) rec.readyAt = this.simTime;
    return Boolean(rec.at[st.index]) || this.simTime - rec.readyAt >= OWN_FIRST || !Object.keys(rec.at).some((i) => this.packStations[i].enabled);
  }

  // Room for a carton of length `len` with its middle at `x`, also for all that comes by within `sec`?
  lineRoom(x, len, sec) {
    const { gap, speed, items } = this.line.belt;
    return items.every((o) => {
      const need = (o.len + len) / 2 + gap;
      return o.x >= x + need || o.x + speed * sec <= x - need;
    });
  }

  stepBelt(dt) {
    const b = this.line.belt, most = b.speed * dt;
    let end = b.x1 + b.gap, ran = 0; // the first stops with its front at the end
    for (const o of b.items) {
      const to = Math.max(o.x, Math.min(o.x + most, end - b.gap - o.len / 2));
      o.prevX = o.x;
      ran = Math.max(ran, to - o.x);
      o.x = to;
      end = o.x - o.len / 2;
    }
    b.travel += ran;
    if (b.items.length > this.line.stats.peak) this.line.stats.peak = b.items.length;
  }

  // The carton at the end of the line, once it is there.
  lineFront() {
    const b = this.line.belt, o = b.items[0];
    return o && o.x + o.len / 2 >= b.x1 - 0.02 ? o : null;
  }

  // Cartons that stand at the end or behind another that stands.
  lineQueue() {
    let n = 0;
    for (const o of this.line.belt.items) { if (o.x !== o.prevX || (n === 0 && !this.lineFront())) break; n++; }
    return n;
  }

  stepLinePackers(dt, takeJob) {
    this.stepBelt(dt);
    const benches = new Set(this.packStations.map((st) => st.id));
    const peers = this.packerPeers().filter((p) => !benches.has(p.id)); // among themselves: laneTaken
    for (const st of this.packStations) {
      const w = st.packer;
      w.prevX = w.x; w.prevZ = w.z; w.prevHeading = w.heading; w.prevStride = w.stride;
      if (w.phase === "idle" || w.phase === "pack" || w.phase === "grab") this.facePacker(w, Math.PI / 2, dt);
      if (w.phase === "idle" || w.phase === "pack") this.stepUpTo(w, { x: st.x + BENCH_X, z: st.z + BENCH_Z });
      else if (w.phase === "grab") this.stepUpTo(w, { x: w.x, z: st.z + BENCH_Z });
      if (w.phase === "idle") {
        if (st.outgoing.length) {
          this.send(w, "put", [{ x: w.x, z: st.z + PUT_Z }]);
        } else {
          const job = st.enabled ? takeJob(st) : null;
          if (job) this.startJob(st, job);
        }
        continue;
      }
      if (w.phase === "pack" && !st.activeJob) { w.phase = "idle"; st.idleSince = this.simTime; continue; }
      st.busyTime += dt;
      if (w.path.length > w.pathIdx) w.walkSec += dt;
      if (w.phase === "put" && w.path.length <= w.pathIdx) this.putOnLine(st, w, dt);
      else if (w.path.length <= w.pathIdx) this.stepPacker(st, w, peers, dt);
      else if (!this.turnsFirst(st, w, dt) && !this.laneTaken(st, w)) {
        const wasX = w.x, wasZ = w.z, x = w.path[w.pathIdx].x, along = Math.abs(x - w.x) > 0.6, side = this.laneSide(st, w);
        this.stepPacker(st, w, peers, dt);
        if (along) w.z = wasZ + Math.max(-SIDE_STEP * dt, Math.min(SIDE_STEP * dt, st.z + side - wasZ));
        this.keepApart(st, w, wasX, wasZ, dt);
      }
      w.z = Math.max(st.z + BENCH_Z, Math.min(w.z, st.z + SOUTH_Z)); // between the benches and the line
    }
  }

  // Nobody walks into somebody: it stands, or only makes room to the side. After PRESSED_SEC they brush past each other.
  keepApart(st, w, wasX, wasZ, dt) {
    const into = (x, z) => this.packStations.some(({ packer: o }) => o !== w && Math.abs(x - o.x) < ABREAST && Math.abs(z - o.z) < BEHIND &&
      Math.hypot(x - o.x, z - o.z) < Math.hypot(wasX - o.x, wasZ - o.z) - 1e-6);
    if (!into(w.x, w.z)) { w.pressed = Math.max(0, w.pressed - dt); return; }
    w.pressed += dt;
    if (w.pressed > PRESSED_SEC) return;
    w.x = wasX;
    if (into(w.x, w.z)) w.z = wasZ;
    this.traffic.motion.stop(st.id);
  }

  // Who sets off turns round first and then walks, instead of going round in a bow.
  turnsFirst(who, w, dt) {
    const s = this.traffic.motion.state(who.id);
    if (w.pathIdx > 0 || s.vx || s.vz) return false;
    const to = w.path[0], want = -Math.atan2(to.z - w.z, to.x - w.x);
    if (Math.hypot(to.x - w.x, to.z - w.z) < 0.15 || Math.abs(Math.atan2(Math.sin(want - w.heading), Math.cos(want - w.heading))) < 0.1) return false;
    this.facePacker(w, want, dt);
    s.heading = -w.heading;
    return true;
  }

  // Which way a packer in the lane walks: -1 west, 1 east, 0: it does not, or only steps across.
  laneWay(st, w) {
    if (w.pathIdx >= w.path.length || w.z < st.z + IN_LANE) return 0;
    const d = w.path[w.path.length - 1].x - w.x;
    return Math.abs(d) > 0.6 ? Math.sign(d) : 0;
  }

  // Behind the benches there is a metre: room for two abreast. Everybody walks on the side of the benches; who goes east
  // makes room on the side of the line for somebody who comes the other way.
  laneSide(st, w) {
    const own = this.ownSide(st, w), other = own === NORTH_Z ? SOUTH_Z : NORTH_Z, way = this.laneWay(st, w);
    const stands = (side) => this.packStations.some(({ packer: o }) => o !== w && (o.x - w.x) * way > -0.1 && (o.x - w.x) * way < 0.9 && Math.abs(o.z - st.z - side) < BEHIND);
    return way && stands(own) && !stands(other) ? other : own; // past somebody on the other side
  }

  ownSide(st, w) {
    if (this.laneWay(st, w) !== 1) return NORTH_Z;
    const meets = this.packStations.some((s) => s !== st && this.laneWay(s, s.packer) === -1 && s.packer.x > w.x - 0.6 && s.packer.x < w.x + MEET);
    return meets ? SOUTH_Z : NORTH_Z;
  }

  // Has it to wait a moment? Before it steps out into the lane or across it in front of somebody; behind somebody who goes
  // the same way or is just stepping out; and with somebody at the line in front of it when it has to make room there.
  laneTaken(st, w) {
    const way = this.laneWay(st, w), m = this.traffic.motion.state(st.id), sets = w.pathIdx === 0 && !m.vx && !m.vz && (w.z < st.z + IN_LANE || !way);
    const south = way === 1 && this.laneSide(st, w) === SOUTH_Z;
    const last = w.pathIdx > 0 && w.pathIdx === w.path.length - 1 ? w.path[w.pathIdx] : null;
    const taken = this.packStations.some((s) => {
      if (s === st) return false;
      const o = s.packer, dx = o.x - w.x, goes = this.laneWay(s, o), walks = o.pathIdx < o.path.length;
      if (last && !walks && Math.hypot(last.x - o.x, last.z - o.z) < 0.45) return true; // somebody stands there
      if (o.pressed > 1) return false; // that one cannot move either: whoever can goes first
      if (sets) return goes !== 0 && dx * goes < 0.6 && dx * goes > -STEP_OUT;
      if (!way || dx * way <= -0.05 || dx * way >= FILE) return false;
      if (goes === way) return dx * way > 0.05 || s.index < st.index;
      return walks && !goes && (o.pathIdx > 0 || Math.hypot(this.traffic.motion.state(s.id).vx, this.traffic.motion.state(s.id).vz) > 0) || south && o.phase === "put" && !walks;
    });
    if (taken) this.traffic.motion.stop(st.id);
    return taken;
  }

  // The packer faces the line with the carton: it waits for a gap, slides it on, and is back at the bench.
  putOnLine(st, w, dt) {
    const carton = st.outgoing[0], len = LENGTH[carton.channel], sec = PUT_SEC[carton.channel], b = this.line.belt, x = Math.max(w.x, b.x0 + len / 2);
    this.facePacker(w, -Math.PI / 2, dt);
    if (w.timer < sec && (w.timer > 0 || this.lineRoom(x, len, sec))) w.timer += dt;
    else if (w.timer < sec || !this.lineRoom(x, len, 0)) { // no gap
      w.waiting = "line";
      w.waitSec += dt;
      this.line.stats.waitSec += dt;
      return;
    }
    w.waiting = null;
    if (w.timer < sec || !this.lineRoom(x, len, 0)) return;
    st.outgoing.shift();
    let i = b.items.length;
    while (i > 0 && b.items[i - 1].x < x) i--;
    b.items.splice(i, 0, { carton, x, prevX: x, len });
    this.line.stats.put++;
    w.carried++;
    w.timer = 0;
    if (st.outgoing.length) return;
    this.sendHome(st, w);
  }

  // What only this flow has. Shares are of the time of the people who are there, in percent.
  lineKpis() {
    const { stats, belt, workers, places, lanes } = this.line, t = Math.max(1, this.simTime), at = this.packStations.filter((st) => st.enabled);
    const pct = (sec, n) => +((100 * sec) / (t * Math.max(1, n))).toFixed(1), sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
    return {
      cartonsPut: stats.put, cartonsOnLine: belt.items.length, mostOnLine: stats.peak,
      packerWalkPct: pct(sum(at, (st) => st.packer.walkSec), at.length), lineWaitSec: +stats.waitSec.toFixed(1),
      dockWorkers: workers.length, dockBusyPct: pct(sum(workers, (w) => w.busySec), workers.length), dockWalkPct: pct(sum(workers, (w) => w.walkSec), workers.length),
      openCartons: sum(places, (p) => (p.container ? p.container.cartons.length : 0)), cagesInLaneC: lanes.C.filter((s) => s.container).length,
      cagesLoaded: stats.cagesLoaded, truckMovements: stats.manoeuvres,
    };
  }

  // Why the packer stands, for the screen: null when it does not.
  lineWait(st) { return st.packer && st.packer.waiting ? "line full" : null; }
}

module.exports = { LineMethods, PUT_SEC, LENGTH };
