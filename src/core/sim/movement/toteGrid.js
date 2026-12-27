"use strict";
// How people with a tote and no trolley move on the block floor (floorPlan.js buildBlockFloor), chosen by the setting
// carrier "tote" at reset. It answers the calls subsystems/picking.js makes of the grid (walk, tryStepPicker,
// holdForPick, the packing and staging places); nothing of routeStep.js, cart.js or the aisle lock of TrafficGrid moves a
// tote picker.
//
// Nobody blocks anybody (docs/design/layout-study.md section 9, decided 2026-12-27): people pass each other freely
// everywhere, bodies may overlap, and each walks its route as if alone. Walls, racks and tables stay solid; the packing
// tables stay counted queues. Width changes how far people walk and nothing else. The paths, all in plain floor terms:
// - Along a cross aisle a walker keeps to the right of its line (two lanes, `cross[].off`).
// - Into an aisle it walks first to the aisle's line just outside the mouth, then along the line; it is "in" the aisle
//   (the aisle record picking reads, agentAisle) from the rack end until a body beyond the other end.
// - Round a rack end it slides (TURNS), never through a shelf.
// The aisle record dispatch and picking read for busy aisles (pickers, pickerQueue, mode) stays empty, so neither
// detours nor holds back for anybody. A pick whose walk began with somebody else in its aisle costs companySec more
// (default 0; the slow case the answer names runs with 6 s: crowding-review.md, layout-study.md section 9).
// The single-file and two-lane rules this file had until 2026-12-27 are in the history (layout-study.md section 9).
const { TrafficGrid, Cell } = require("../../footwear/TrafficGrid");
const { Movement } = require("./index");
const { BLOCK } = require("../floorPlan");

const TOTE = Object.freeze({
  speed: 1.2,     // m/s walking with a tote. A guess: adults walk about 1.3-1.4 m/s free; carrying and turning slow them
  capacity: 4,    // shoe boxes in a 60 x 40 x 32 cm tote (the setting tripUnits; coordinator, 2026-12-27)
  bodyW: 0.6,     // m across: shoulders about 0.45-0.5 m, the tote held in front 0.6 m wide
  wallKeep: 0.05, // m from a wall, a shelf or a table
  ask: 3.0,       // m before the mouth of an aisle from which a walker counts as going into it
});
const R = TOTE.bodyW / 2;
const EPS = 1e-6;
// Ways round, the right first (x east, z south: +angle turns right).
const TURNS = [1, -1, 2, -2, 3, -3].map((k) => k * Math.PI / 6);
const CELL = 1.5; // TrafficGrid CELL_SIZE: the cells of the wait heatmap

class ToteMotion extends Movement {
  takeTrolley() {} // nobody has one
}

class ToteGrid extends TrafficGrid {
  constructor(opts) {
    super(opts);
    const f = this.floor;
    if (!f || f.profile !== "block") throw new Error("carrier tote needs the block floor (floorPlan.js buildBlockFloor)");
    this.carrier = "tote";
    this.free = true; // dispatch.js: no busy aisle to steer by
    this.companySec = 0; // WarehouseSim.reset: config.companySec
    const r0 = f.racks[0];
    this.blk = {
      x0: r0.x0, x1: r0.x1, rows: f.aisles.map((a) => a.z), half: f.aisleWidth / 2, packX0: f.packing.x0, walls: f.walls, walkX: f.walkX,
      racks: f.racks, staging: f.staging,
      cross: f.corridors.map((c) => ({ id: c.id, x: c.x, x0: c.x - c.width / 2, x1: c.x + c.width / 2, z0: c.z0, z1: c.z1,
        off: Math.min(0.5, c.width / 2 - R - TOTE.wallKeep - 0.02) })), // lanes 2 cm clear of what the walker keeps from
    };
  }

  reset() {
    super.reset();
    this.motion = new ToteMotion();
    this.memberOf = new Map(); // agentId -> { k, inside }: the aisle it is going into or is in
    this.bodies = new Map(); // agentId -> { x, z }: where everybody stands now, this tick
    this.bodyEpoch = -1;
    this.people = undefined; // agentId -> picker (WarehouseSim.reset): each one's walking-speed factor
    this.walkSpeed = TOTE.speed; // WarehouseSim.reset: config.walkSpeedTote
    this.progress = new Map(); // agentId -> { step, company }: the waypoint step it walks to, and whether that walk began with company
    this.charged = 0; // picks charged companySec
    this.chargedSec = 0; // seconds added by them
  }
  progressOf(id) {
    let p = this.progress.get(id);
    if (!p) { p = { step: -1, company: false }; this.progress.set(id, p); }
    return p;
  }

  // ---------- where things are ----------
  rowAt(z) {
    const { rows, half } = this.blk;
    for (let k = 0; k < rows.length; k++) if (Math.abs(z - rows[k]) <= half) return k;
    return -1;
  }
  inRacks(x) { return x >= this.blk.x0 && x <= this.blk.x1; }
  // The aisle a waypoint is a place in (on its line, between the rack ends), or -1.
  aisleOfPoint(w) {
    if (!w || !this.inRacks(w.x)) return -1;
    const k = this.rowAt(w.z);
    return k >= 0 && Math.abs(w.z - this.blk.rows[k]) < EPS ? k : -1;
  }
  // The aisle a straight leg along a row walks through (the route's crossing between the cross aisles), or -1.
  aisleOfLeg(a, w) {
    if (!a || !w || Math.abs(a.z - w.z) > EPS) return -1;
    const k = this.rowAt(w.z);
    if (k < 0 || Math.abs(w.z - this.blk.rows[k]) > EPS) return -1;
    return Math.min(a.x, w.x) <= this.blk.x1 && Math.max(a.x, w.x) >= this.blk.x0 ? k : -1;
  }
  aisleCode(x, z) {
    if (!this.inRacks(x)) return -1;
    const k = this.rowAt(z);
    return k < 0 ? -1 : k << 1;
  }
  corridorAt(x, z) {
    for (const c of this.blk.cross) if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) return c.id;
    return null;
  }
  classify(x, z) {
    const gx = Math.round(x / CELL), gz = Math.round(z / CELL), code = this.aisleCode(x, z);
    if (code >= 0) return new Cell("aisle", this.aisleIdOf(code), gx, gz, this.blk.rows[code >> 1]);
    if (!this.inRacks(x) && this.corridorAt(x, z)) return new Cell("corridor", null, gx, gz, gz * CELL);
    return new Cell("open", null, gx, gz, gz * CELL);
  }
  crossAt(x, z) {
    for (const c of this.blk.cross) if (x >= c.x0 - EPS && x <= c.x1 + EPS && z >= c.z0 && z <= c.z1) return c;
    return null;
  }
  // How deep a body at (x, z) is in racks, tables or walls (the floor's own, not the watch's), keeping TOTE.wallKeep; 0 free.
  penetration(x, z) {
    const b = this.blk, w = b.walls, r = R + TOTE.wallKeep;
    let pen = Math.max(0, w.west + r - x, x - (w.east - r), w.north + r - z, z - (w.south - r));
    const box = (k) => { const d = Math.hypot(Math.max(k.x0 - x, 0, x - k.x1), Math.max(k.z0 - z, 0, z - k.z1)); if (d < r) pen = Math.max(pen, r - d); };
    for (const k of b.racks) box(k);
    for (const t of this.packTables || []) box(t);
    return pen;
  }

  // ---------- the aisle it goes into ----------
  aisleId(k) { return this.aisleIdOf(k << 1); }
  // Into aisle k at once, unless it is closed (disruptions.js).
  ask(id, k) {
    const m = this.memberOf.get(id);
    if (m && m.k === k) return true;
    if (this.closed && this.closed.has(this.aisleId(k))) return false;
    this.memberOf.set(id, { k, inside: false });
    return true;
  }
  // Would this picker be kept out of the aisle now? picking.js asks it before a mouth (its look-ahead): only when closed.
  refuses(id, aisleId) {
    const m = this.memberOf.get(id);
    if (m && m.k === Number(aisleId.slice(2))) return false;
    return Boolean(this.closed && this.closed.has(aisleId));
  }
  leave(id) {
    this.memberOf.delete(id);
    this.agentAisle.delete(id);
  }

  // ---------- moving ----------
  refreshBodies(peers) {
    if (this.motion.epoch === this.bodyEpoch) return;
    this.bodyEpoch = this.motion.epoch;
    this.bodies.clear();
    for (const q of peers) this.bodies.set(q.id, { x: q.x, z: q.z });
  }
  // What is in the way of a step from (x, z) to (qx, qz): a rack, table or wall ("rack"), an aisle it is not going into,
  // or off the line of its own aisle; else null. Other people never are.
  blockedAt(id, x, z, qx, qz) {
    const pen = this.penetration(qx, qz);
    if (pen > 0 && pen >= this.penetration(x, z) - 1e-9) return "rack"; // a step that gets out of one is allowed
    const qk = this.aisleCode(qx, qz);
    if (qk >= 0) {
      const m = this.memberOf.get(id);
      if (!m || m.k !== qk >> 1) return "aisle";
      if (Math.abs(qz - this.blk.rows[m.k]) > EPS) return "rack";
    }
    return null;
  }
  // One step towards (gx, gz). Along an aisle's line it waits when the step is not free; elsewhere it goes round a rack
  // end, the right first.
  stepTo(id, x, z, gx, gz, reach, k) {
    const dx = gx - x, dz = gz - z, d = Math.hypot(dx, dz);
    if (d < EPS) return { x, z, moved: 0, arrived: true, blocker: null };
    const ux = dx / d, uz = dz / d;
    const onLine = k >= 0 && Math.abs(z - this.blk.rows[k]) < EPS && Math.abs(gz - z) < EPS && this.inRacks(x);
    let blocker = null;
    for (const f of [1, 0.5, 0.25]) {
      const s = Math.min(reach, d) * f, qx = x + ux * s, qz = z + uz * s, hit = this.blockedAt(id, x, z, qx, qz);
      if (!hit) return { x: qx, z: qz, moved: s, arrived: f === 1 && s >= d - EPS, blocker: null };
      blocker = blocker || hit;
    }
    if (onLine || blocker === "aisle") return { x, z, moved: 0, arrived: false, blocker };
    const s = Math.min(reach, d);
    for (const a of TURNS) {
      const vx = ux * Math.cos(a) - uz * Math.sin(a), vz = ux * Math.sin(a) + uz * Math.cos(a), qx = x + vx * s, qz = z + vz * s;
      if (!this.blockedAt(id, x, z, qx, qz)) return { x: qx, z: qz, moved: s, arrived: false, blocker: null };
    }
    return { x, z, moved: 0, arrived: false, blocker };
  }

  walk(id, x, z, wp, peers, dt, _speed, _vehicle, waypoints, step) {
    this.refreshBodies(peers);
    const b = this.blk, p = this.people ? this.people.get(id) : undefined, reach = this.walkSpeed * (p ? p.walkFactor : 1) * dt;
    const st = this.motion.state(id);
    let m = this.memberOf.get(id);
    // The aisle it is about to go into, and the index of its first place there.
    let need = -1, first = -1;
    if (!(m && m.inside)) {
      const k0 = Math.max(this.aisleOfPoint(wp), this.aisleOfLeg({ x, z }, wp)); // what is left of this leg, from here
      if (k0 >= 0) { need = k0; first = step; }
      else if (step + 1 < waypoints.length) {
        const next = waypoints[step + 1], k1 = Math.max(this.aisleOfPoint(next), this.aisleOfLeg(wp, next));
        // Counted as going in from TOTE.ask before the mouth on; once counted, while the way leads there.
        if (k1 >= 0 && Math.abs(wp.z - b.rows[k1]) < EPS && ((m && m.k === k1) || Math.hypot(wp.x - x, wp.z - z) < TOTE.ask)) { need = k1; first = step + 1; }
      }
    }
    if (m && !m.inside && m.k !== need) { this.leave(id); m = undefined; } // rerouted before going in
    // Where it walks to: the waypoint, the aisle's line before its mouth, a lane of a cross aisle along it, or where it is
    // (its aisle is closed).
    let gx = wp.x, gz = wp.z, isWp = true, waitFor = null;
    if (need >= 0 && !this.ask(id, need)) {
      gx = x; gz = z; isWp = false; waitFor = "closed";
    } else if (need >= 0 && this.inRacks(wp.x) && Math.abs(z - b.rows[need]) > EPS) {
      const from = waypoints[first - 1] || waypoints[first], side = from.x < (b.x0 + b.x1) / 2 ? -1 : 1;
      gx = side < 0 ? b.x0 - R - TOTE.wallKeep : b.x1 + R + TOTE.wallKeep; gz = b.rows[need]; isWp = false;
    } else {
      const prev = waypoints[step - 1], c = this.crossAt(wp.x, wp.z);
      if (c && prev && Math.abs(prev.x - wp.x) < EPS && Math.abs(wp.x - c.x) < EPS && Math.abs(wp.z - z) > EPS) {
        gx = c.x + c.off * (wp.z > z ? -1 : 1); // keep right: southbound on the west lane, northbound on the east
        // Onto the lane within a few steps, not only by the end of the leg: aim at it a little way ahead till on it.
        if (Math.abs(x - gx) > 0.005 && Math.abs(wp.z - z) > 0.6) { gz = z + Math.sign(wp.z - z) * 0.6; isWp = false; }
      }
    }
    m = this.memberOf.get(id);
    const row = m ? b.rows[m.k] : NaN;
    const pr = this.progressOf(id);
    if (pr.step !== step) { pr.step = step; pr.company = this.companyIn(id, wp, peers); } // the walk to this waypoint begins
    const r = this.stepTo(id, x, z, gx, gz, reach, m ? m.k : -1);
    const nx = r.x, nz = r.z;
    // In once in the racks on its line, out once a body beyond the mouth.
    if (m) {
      if (this.inRacks(nx) && Math.abs(nz - row) < EPS) { m.inside = true; this.agentAisle.set(id, { aisleId: this.aisleId(m.k), cz: row }); }
      else if (m.inside && (nx < b.x0 - R || nx > b.x1 + R)) this.leave(id);
    }
    this.bodies.set(id, { x: nx, z: nz });
    if (r.moved > 0) {
      st.heading = -Math.atan2(nz - z, nx - x);
      st.vx = (nx - x) / dt; st.vz = (nz - z) / dt;
      this.clearWait(id);
    } else {
      st.vx = st.vz = 0;
    }
    const named = r.moved > 0 ? null : waitFor || r.blocker; // picking.js reads a blocker before an arrival
    return {
      nx, nz, travel: r.moved, heading: st.heading ?? 0, yielding: false, arrived: isWp && r.arrived,
      stoppedBehind: named, limiter: named || undefined, reversing: false,
    };
  }

  // Somebody else in the aisle of the pick waypoint wp as the tick began (peers: picking.js's snapshot, so the order in
  // which people walk within a tick does not matter).
  companyIn(id, wp, peers) {
    const k = wp.stopIndex >= 0 ? this.aisleOfPoint(wp) : -1;
    if (k < 0) return false;
    for (const o of peers) if (o.id !== id && this.aisleCode(o.x, o.z) >= 0 && this.rowAt(o.z) === k) return true;
    return false;
  }
  // Seconds a pick that starts now costs on top (picking.js): companySec once, if its walk began with company and it is
  // a new place (not a further unit of a visit).
  companyCharge(id, fresh) {
    const pr = this.progress.get(id);
    if (!fresh || !pr || !pr.company || !this.companySec) return 0;
    pr.company = false;
    this.charged++;
    this.chargedSec += this.companySec;
    return this.companySec;
  }

  tryStepPicker(agentId, x, z, nx, nz) {
    return { allowed: true, reason: "", cell: this.classify(nx, nz) };
  }

  holdForPick(id, x, z, dt) {
    this.motion.stop(id);
    this.bodies.set(id, { x, z });
    const m = this.memberOf.get(id);
    if (m) this.agentAisle.set(id, { aisleId: this.aisleId(m.k), cz: this.blk.rows[m.k] });
    const ws = this.waitState.get(id) || { blockedBy: null, blockedFor: 0, at: -1, reason: "", backoffTimer: 0, x, z, isPicking: true, kind: undefined };
    if (ws.blockedBy) this._blockedCount = Math.max(0, this._blockedCount - 1);
    ws.blockedBy = null; ws.blockedFor = 0; ws.isPicking = true; ws.x = x; ws.z = z;
    this.waitState.set(id, ws);
    const s = this.ensureStats(id);
    s.isBlocked = false; s.reason = ""; s.pickTime += dt;
  }

  releaseAisleCells(id) { if (!this.agentAisle.has(id)) this.leave(id); }
  releaseAgent(id) { super.releaseAgent(id); this.leave(id); }
  claimed() { return false; }
  // A wait cycle is a failed run (the watch says so); nobody here waits for anybody.
  detectAndResolveDeadlocks() { return []; }
  verifyInvariants() {}

  // ---------- packing and staging places ----------
  stagingSpot(i) {
    const s = this.blk.staging[Math.max(0, Math.min(this.blk.staging.length - 1, i | 0))];
    return { x: s.x, z: s.z, heading: 0, col: 0, row: i, laneX: this.blk.walkX, laneZ: s.z };
  }
  isInStaging(x, z) { return this.blk.staging.some((s) => Math.hypot(s.x - x, s.z - z) < 0.3); }
  stagingZone() {
    const s = this.blk.staging, zs = s.map((q) => q.z);
    return { x0: s[0].x - 0.4, x1: s[0].x + 0.4, z0: Math.min(...zs) - 0.4, z1: Math.max(...zs) + 0.4, slotX0: s[0].x, slotZ0: s[0].z, colStep: 0, rowStep: BLOCK.stagingPitch, laneX: this.blk.walkX, laneZ: NaN };
  }
  // From the staging place along the walkway of the packing strip to I/O.
  stagingApproachWaypoints(i) {
    const s = this.stagingSpot(i), w = this.blk.walkX;
    return [{ x: s.x, z: s.z, stopIndex: -1 }, { x: w, z: s.z, stopIndex: -1 }, { x: w, z: this.io.z, stopIndex: -1 }, { x: this.io.x, z: this.io.z, stopIndex: -1 }];
  }
  // Back: from the floor through I/O's row to the walkway, from the strip straight to it; along it to the place.
  stagingReturnWaypoints(i, fromX, fromZ) {
    const s = this.stagingSpot(i), w = this.blk.walkX, pts = [];
    if (fromX < this.blk.packX0) pts.push({ x: this.ccX, z: this.io.z, stopIndex: -1 }, { x: w, z: this.io.z, stopIndex: -1 });
    else pts.push({ x: w, z: fromZ, stopIndex: -1 });
    pts.push({ x: w, z: s.z, stopIndex: -1 }, { x: s.x, z: s.z, stopIndex: -1, bay: true });
    return pts;
  }
  // Table i: the unload place west of it. Beyond the tables: the staging places, where those wait who have none.
  packingQueueSpot(i) {
    const n = this.packTables.length, t = this.packTables[Math.min(i, n - 1)];
    if (i < n) return { x: t.x - BLOCK.unloadFromTable, z: t.z, tableX: t.x, tableZ: t.z, isActiveSlot: true };
    const s = this.stagingSpot(i - n);
    return { x: s.x, z: s.z, tableX: t.x, tableZ: t.z, isActiveSlot: false };
  }
  waitingSlot(id) {
    const p = this.people && this.people.get(id), s = this.stagingSpot(p ? p.index : 0), t = this.packTables[0];
    return { x: s.x, z: s.z, tableX: t.x, tableZ: t.z, isActiveSlot: false };
  }
  rowLane() { return null; }
  tableOpen() { return true; }
  southOfTables() { return false; }
}

module.exports = { ToteGrid, TOTE, R };
