"use strict";
// The pilot's second movement path (docs/design/layout-study.md section 8): people who walk with a tote and no trolley,
// on the block floor (floorPlan.js buildBlockFloor), chosen by the setting carrier "tote" at reset. It answers the
// calls subsystems/picking.js makes of the grid (walk, tryStepPicker, holdForPick, the packing and staging places)
// with rules of its own; nothing of routeStep.js, cart.js or the aisle lock of TrafficGrid moves a tote picker.
//
// The rules, all in plain floor terms:
// - A body is a disc on the open floor (cross aisles, packing strip) and keeps NEAR from every other. A step that
//   would come closer to somebody is not taken; the walker turns up to 90 degrees to its right to go round, unless the
//   one in the way stands where it is going, then it waits behind (named, "queued behind").
// - Along a cross aisle everybody keeps to the right of its line (two lanes, CROSS lanes), so two who meet there pass.
// - Nobody stops in front of the mouth of an aisle it is not going into while the way beyond is not free.
// - In an aisle people walk in single file on its centre line and keep SPACING to the one ahead; nobody passes.
// - Where the aisle holds two (PASS_WIDTH), people pass in it: each keeps to the right of its line on its own lane, and
//   picks standing at the shelf it picks from; two keep SPACING front to back and NEAR side by side. Leave is then
//   given at once.
// - Going into a narrower aisle needs leave, asked TOTE.ask before its mouth, given in the order asked (one queue per aisle,
//   both ends): the newcomer's stretch of the aisle (from the mouth over its places to the end it leaves by) must be
//   apart from everybody else's by SPACING, or both walk one way out of the same end and never turn (then the one behind
//   only follows). So whoever is in there can always get out, and two never stand face to face. Who has to wait stands
//   beside the mouth, off the aisle's line (waitSpot). A stretch only shrinks while one walks it, so leave once given
//   stays right; a reroute drops leave not yet used.
// Every measure here is a guess until measured, in TOTE, the one named place (Part B tests them at 1.2 to 2.4 m).
const { TrafficGrid, Cell } = require("../../footwear/TrafficGrid");
const { Movement } = require("./index");
const { BLOCK } = require("../floorPlan");

const TOTE = Object.freeze({
  speed: 1.2,     // m/s walking with a tote. A guess: adults walk about 1.3-1.4 m/s free; carrying and turning slow them
  capacity: 4,    // shoe boxes in a 60 x 40 x 32 cm tote (the setting tripUnits; coordinator, 2026-12-27)
  bodyW: 0.6,     // m across: shoulders about 0.45-0.5 m, the tote held in front 0.6 m wide
  bodyL: 0.8,     // m front to back: the body about 0.3 m and the tote 0.4 m in front of it, arms between
  follow: 0.3,    // m between the one in front and the one behind in single file, besides their lengths
  gap: 0.05,      // m between two bodies that pass on the open floor
  wallKeep: 0.05, // m from a wall, a shelf or a table
  ask: 3.0,       // m before the mouth of an aisle where one asks to go in
});
const R = TOTE.bodyW / 2;
const NEAR = 2 * R + TOTE.gap;
const SPACING = TOTE.bodyL + TOTE.follow;
// Clear aisle width from which two pass in an aisle: two bodies with their totes, the gap between them, and each one's
// distance from its shelf (Part B; scripts/test_tote.js checks it with footprints of its own at 1.2 to 2.4 m).
const PASS_WIDTH = 2 * TOTE.bodyW + TOTE.gap + 2 * TOTE.wallKeep;
const LANE_AHEAD = 0.6; // m ahead on a lane it aims at while it is not on it yet
const EPS = 1e-6;
// Ways round, the right first (x east, z south: +angle turns right): two who meet both step right and pass.
const TURNS = [1, -1, 2, -2, 3, -3].map((k) => k * Math.PI / 6);
const CELL = 1.5; // TrafficGrid CELL_SIZE: the cells of the wait heatmap
const STUCK_TICKS = 8; // ticks (2 s) without getting nearer its waypoint: two such next to each other make room (walk)
const ROOM_SEC = 6; // s at most that one stands aside for the other

class ToteMotion extends Movement {
  takeTrolley() {} // nobody has one
}

class ToteGrid extends TrafficGrid {
  constructor(opts) {
    super(opts);
    const f = this.floor;
    if (!f || f.profile !== "block") throw new Error("carrier tote needs the block floor (floorPlan.js buildBlockFloor)");
    this.carrier = "tote";
    const r0 = f.racks[0];
    this.blk = {
      x0: r0.x0, x1: r0.x1, rows: f.aisles.map((a) => a.z), half: f.aisleWidth / 2, depth: f.racks[f.racks.length - 1].z1,
      packX0: f.packing.x0, walls: f.walls, walkX: f.walkX, racks: f.racks, staging: f.staging,
      cross: f.corridors.map((c) => ({ id: c.id, x: c.x, x0: c.x - c.width / 2, x1: c.x + c.width / 2, z0: c.z0, z1: c.z1,
        off: Math.min(0.5, c.width / 2 - R - TOTE.wallKeep - 0.02) })), // lanes 2 cm clear of what the walker keeps from
      laneOff: Math.max(0, f.aisleWidth / 2 - R - TOTE.wallKeep - 0.02), // in an aisle where two pass: each lane at a shelf
    };
    // Where the floor lets two pass (the two lanes NEAR apart), and whether they do: WarehouseSim.reset, the setting
    // aislePassing "lanes" (opt-in; scripts/test_tote.js sets it for its checks).
    this.canPass = f.aisleWidth >= PASS_WIDTH - EPS && 2 * this.blk.laneOff >= NEAR - EPS;
    this.passing = false;
    // aislePassing "free" (WarehouseSim.reset; layout-study.md section 9): nobody blocks anybody anywhere, the bodies may
    // overlap; leave is given at once and the aisle record others read (pickers, queue, mode) stays empty, so neither
    // dispatch nor picking's look-ahead sees a busy aisle. Each walks its route as if alone; a pick whose walk began
    // with somebody else in its aisle costs companySec more (companyCharge).
    this.free = false;
    this.companySec = 0;
  }

  reset() {
    super.reset();
    this.motion = new ToteMotion();
    this.members = new Map(); // aisle index -> Map(agentId -> member): leave given, inside or on the way in
    this.memberOf = new Map(); // agentId -> aisle index
    this.bodies = new Map(); // agentId -> { x, z }: where everybody stands now, this tick
    this.bodyEpoch = -1;
    this.people = undefined; // agentId -> picker (WarehouseSim.reset): each one's walking-speed factor
    this.walkSpeed = TOTE.speed; // WarehouseSim.reset: config.walkSpeedTote
    // "exit-safe" (the rule above) or "mouth" (the negative control of scripts/test_tote.js: leave whenever nobody
    // stands at the mouth, so two can meet face to face; never used by a run).
    this.admission = "exit-safe";
    this.flips = 0; // a member whose way out changed ends while somebody else had leave (a cancelled trip): counted
    this.progress = new Map(); // agentId -> progressOf record
    this.roomsMade = 0; // times one stood aside for another (walk)
    this.leavesGivenBack = 0; // leave not used, given back to one waiting in front of it (walk)
    this.charged = 0; // picks charged companySec (free)
    this.chargedSec = 0; // seconds added by them
  }
  // How it gets on: its waypoint step, the nearest it has come to it, ticks since, where it walks to now, and whether it
  // stands aside for somebody (until, for whom, where).
  progressOf(id) {
    let p = this.progress.get(id);
    if (!p) { p = { step: -1, d: Infinity, still: 0, gx: 0, gz: 0, until: -1, from: null, yx: 0, yz: 0, company: false }; this.progress.set(id, p); }
    return p;
  }
  // Where it can stand off the other's way: the nearest free place 0.7-1.4 m off, a body width from the line the other
  // walks (from where it is to where it goes), reached in a straight line that comes no closer to the other. null if
  // there is none.
  roomPlace(id, x, z, oid) {
    const o = this.bodies.get(oid), og = this.progressOf(oid);
    const offLine = (qx, qz) => { // distance from the other's way
      const vx = og.gx - o.x, vz = og.gz - o.z, l2 = vx * vx + vz * vz, t = l2 ? Math.max(0, Math.min(1, ((qx - o.x) * vx + (qz - o.z) * vz) / l2)) : 0;
      return Math.hypot(qx - o.x - t * vx, qz - o.z - t * vz);
    };
    for (const d of [0.7, 1.0, 1.4]) for (let a = 0; a < 12; a++) {
      const qx = x + d * Math.cos(a * Math.PI / 6), qz = z + d * Math.sin(a * Math.PI / 6);
      if (offLine(qx, qz) < NEAR) continue;
      let ok = true;
      for (const f of [0.25, 0.5, 0.75, 1]) {
        const px = x + (qx - x) * f, py = z + (qz - z) * f;
        if (this.penetration(px, py) > 0 || this.aisleCode(px, py) >= 0) { ok = false; break; }
        if (Math.hypot(px - o.x, py - o.z) < Math.min(NEAR, Math.hypot(x - o.x, z - o.z)) - EPS) { ok = false; break; } // not past the other
      }
      for (const [bid, q] of this.bodies) if (ok && bid !== id && Math.hypot(q.x - qx, q.z - qz) < NEAR) ok = false;
      if (ok) return { x: qx, z: qz };
    }
    return null;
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

  // ---------- leave to go into an aisle ----------
  aisleId(k) { return this.aisleIdOf(k << 1); }
  // A member as it is asked for: entering by the end of the waypoint before `first` (the mouth it comes from).
  newMember(id, k, waypoints, first) {
    const b = this.blk, from = waypoints[first - 1] || waypoints[first];
    const entry = from.x < (b.x0 + b.x1) / 2 ? -1 : 1;
    let i = first;
    while (i < waypoints.length && this.aisleOfPoint(waypoints[i]) === k) i++;
    const out = waypoints[i], exit = out ? (out.x < (b.x0 + b.x1) / 2 ? -1 : 1) : entry;
    return { id, k, entry, exit, wps: waypoints, step: first, inside: false };
  }
  // The stretch it still walks: [lo, hi] over where it stands (the entry end while not in), its places left and the end
  // it leaves by; mono when it only walks towards that end from here on.
  span(m) {
    const b = this.blk, end = (e) => (e < 0 ? b.x0 : b.x1), body = this.bodies.get(m.id);
    const pos = m.inside && body ? Math.min(b.x1, Math.max(b.x0, body.x)) : end(m.entry), out = end(m.exit);
    let lo = Math.min(pos, out), hi = Math.max(pos, out), mono = true, i = m.step, prev = pos;
    if (!m.inside) while (i < m.wps.length && this.aisleOfPoint(m.wps[i]) !== m.k) i++;
    for (; i < m.wps.length && this.aisleOfPoint(m.wps[i]) === m.k; i++) {
      const x = m.wps[i].x;
      if (x < lo) lo = x;
      if (x > hi) hi = x;
      if ((x - prev) * m.exit < -EPS) mono = false; // each place on the way out from the one before (a swapped pair is not)
      prev = x;
    }
    return { lo, hi, mono, exit: m.exit };
  }
  compatible(a, b) {
    const A = this.span(a), B = this.span(b);
    return A.hi + SPACING <= B.lo + EPS || B.hi + SPACING <= A.lo + EPS || (A.mono && B.mono && A.exit === B.exit);
  }
  admissible(m) {
    if (this.free) return true;
    const inside = this.members.get(m.k);
    if (!inside) return true;
    if (this.passing) {
      // Lanes. One at a time through the front mouth: nobody else from the front has leave and is not in yet (a crowd on
      // the packing strip would stand in the way of those coming out; at the back the lane they come along is the queue).
      // And no two whose turns cross the other way: one turning
      // from the north lane to the south waits for the south lane, one turning south to north for the north lane.
      const mt = this.turns(m);
      for (const o of inside.values()) {
        if (o.id === m.id) continue;
        if (!o.inside && o.entry === m.entry && m.entry > 0) return false;
        const ot = this.turns(o);
        if ((mt.ns && ot.sn) || (mt.sn && ot.ns)) return false;
      }
      return true;
    }
    if (this.admission === "mouth") { // negative control: only nobody at the mouth
      const mouth = m.entry < 0 ? this.blk.x0 : this.blk.x1;
      for (const o of inside.values()) { const q = this.bodies.get(o.id); if (q && Math.abs(q.x - mouth) < SPACING) return false; }
      return true;
    }
    for (const o of inside.values()) if (!this.compatible(m, o)) return false;
    return true;
  }
  // The turns a member still makes in an aisle where two pass: from the north lane to the south one (ns: it walked towards
  // the back and turns towards the front) or the other way (sn). From where it stands, or its entry end, over its places
  // left, to the end it leaves by.
  turns(m) {
    const b = this.blk, end = (e) => (e < 0 ? b.x0 : b.x1), body = this.bodies.get(m.id), row = b.rows[m.k];
    let x = m.inside && body ? body.x : end(m.entry), d = m.inside && body ? (body.z > row ? 1 : -1) : -m.entry, i = m.step, ns = false, sn = false;
    if (!m.inside) while (i < m.wps.length && this.aisleOfPoint(m.wps[i]) !== m.k) i++;
    const xs = [];
    for (; i < m.wps.length && this.aisleOfPoint(m.wps[i]) === m.k; i++) xs.push(m.wps[i].x);
    xs.push(end(m.exit) + m.exit * R);
    for (const nx of xs) {
      const nd = Math.sign(nx - x);
      if (nd && nd !== d) { if (d < 0) ns = true; else sn = true; d = nd; }
      if (nd) x = nx;
    }
    return { ns, sn };
  }
  // Ask for aisle k (in the queue in the order asked); true once leave is given.
  ask(id, k, waypoints, first) {
    const aid = this.aisleId(k), a = this.getAisle(aid);
    if (this.memberOf.get(id) === k) return true;
    if (this.free) { // leave at once, in nobody's record but its own
      if (this.closed && this.closed.has(aid)) return false;
      if (!this.members.has(k)) this.members.set(k, new Map());
      this.members.get(k).set(id, this.newMember(id, k, waypoints, first));
      this.memberOf.set(id, k);
      return true;
    }
    if (!a.pickerQueue.includes(id)) { a.pickerQueue.push(id); this.agentQueuedAisle.set(id, aid); }
    this.queueSeen.set(id, this.now);
    if (a.pickerQueue[0] !== id || (this.closed && this.closed.has(aid))) return false;
    const m = this.newMember(id, k, waypoints, first);
    if (!this.admissible(m)) return false;
    a.pickerQueue.shift();
    this.agentQueuedAisle.delete(id);
    if (!this.members.has(k)) this.members.set(k, new Map());
    this.members.get(k).set(id, m);
    this.memberOf.set(id, k);
    a.pickers.add(id);
    this.updateMode(k);
    return true;
  }
  // Would this picker be kept out of the aisle now? picking.js asks it before a mouth (its look-ahead).
  refuses(id, aisleId, waypoints, step) {
    const k = Number(aisleId.slice(2));
    if (this.memberOf.get(id) === k) return false;
    if (this.closed && this.closed.has(aisleId)) return true;
    if (this.free) return false;
    const a = this.aisles.get(aisleId);
    if (a && a.pickerQueue.length && a.pickerQueue[0] !== id) return true;
    let first = step;
    while (first < waypoints.length && this.aisleOfPoint(waypoints[first]) !== k) first++;
    return first < waypoints.length && !this.admissible(this.newMember(id, k, waypoints, first));
  }
  // The first one given leave before `id` at the same end of aisle k who is not in yet, or null (members are kept in the
  // order leave was given).
  aheadAtMouth(id, k) {
    const inside = this.members.get(k), me = inside && inside.get(id);
    if (!me || this.free) return null;
    // Only one that is at least as near the mouth: one given leave earlier but further back follows this one in.
    const mouthX = me.entry < 0 ? this.blk.x0 : this.blk.x1, row = this.blk.rows[k];
    const far = (q) => (q ? Math.hypot(q.x - mouthX, q.z - row) : Infinity), mine = far(this.bodies.get(id));
    for (const o of inside.values()) {
      if (o.id === id) return null;
      if (!o.inside && o.entry === me.entry && far(this.bodies.get(o.id)) <= mine + 0.05) return o.id;
    }
    return null;
  }
  leave(id) {
    const k = this.memberOf.get(id);
    if (k === undefined) return;
    const m = this.members.get(k);
    if (m) m.delete(id);
    this.memberOf.delete(id);
    this.agentAisle.delete(id);
    const a = this.aisles.get(this.aisleId(k));
    if (a) a.pickers.delete(id);
    this.updateMode(k);
  }
  // The aisle record others read (dispatch, picking's cancel, the watch): everybody inside walks one way out of one
  // end ("traverse", dir +1 = out at the front, -1 = at the back), or not ("uturn").
  updateMode(k) {
    const a = this.aisles.get(this.aisleId(k)), inside = this.members.get(k);
    if (!a || this.free) return;
    if (!inside || !inside.size) { a.mode = "idle"; a.dir = 0; return; }
    let exit = 0, one = true;
    for (const m of inside.values()) {
      const s = this.span(m);
      if (!s.mono || (exit && exit !== s.exit)) one = false;
      exit = s.exit;
    }
    a.mode = one ? "traverse" : "uturn";
    a.dir = one ? exit : 0;
  }
  leaveQueue(id) {
    const aid = this.agentQueuedAisle.get(id);
    if (!aid) return;
    const a = this.aisles.get(aid);
    if (a) { const i = a.pickerQueue.indexOf(id); if (i >= 0) a.pickerQueue.splice(i, 1); }
    this.agentQueuedAisle.delete(id);
  }
  // Beside the mouth, off the aisle's line: at the front on the packing strip's edge (on the line of the I/O row it
  // keeps that row free, so it stands one rack end further); at the back in its own lane, in front of the rack end
  // before the mouth.
  waitSpot(k, entry, fromZ) {
    const b = this.blk, row = b.rows[k], back = b.cross[0], front = b.cross[1];
    if (entry < 0) {
      const dir = Math.sign(row - fromZ) || 1, lane = back.x + back.off * (dir > 0 ? -1 : 1);
      const at = row - dir * (b.half + BLOCK.faceDepth);
      return { x: lane, z: Math.min(b.depth - R - TOTE.wallKeep, Math.max(R + TOTE.wallKeep, at)) };
    }
    const x = front.x1 + R + 0.1;
    return { x, z: Math.abs(row - this.io.z) < EPS ? row + b.half + BLOCK.faceDepth : row };
  }

  // ---------- moving ----------
  refreshBodies(peers) {
    if (this.motion.epoch === this.bodyEpoch) return;
    this.bodyEpoch = this.motion.epoch;
    this.bodies.clear();
    for (const q of peers) this.bodies.set(q.id, { x: q.x, z: q.z });
  }
  // Who is in the way of a step from (x, z) to (qx, qz), or null. alongRow: both in single file on row k.
  blockedAt(id, x, z, qx, qz, k) {
    const pen = this.penetration(qx, qz);
    if (pen > 0 && pen >= this.penetration(x, z) - 1e-9) return "rack"; // a step that gets out of one is allowed
    const qk = this.aisleCode(qx, qz);
    if (qk >= 0) { // in an aisle: only with leave, and only on its line
      const mk = this.memberOf.get(id);
      if (mk !== qk >> 1) return this.queueHeadOf(qk >> 1) || "aisle";
      if (!this.passing && Math.abs(qz - this.blk.rows[mk]) > EPS) return "rack";
    }
    if (this.free) return null;
    const lineK = this.passing ? -1 : qk >= 0 && Math.abs(qz - this.blk.rows[qk >> 1]) < EPS ? qk >> 1 : k; // single file where it steps to
    for (const [oid, o] of this.bodies) {
      if (oid === id) continue;
      if (this.passing && this.sameLaneZone(qx, qz, o.x, o.z)) { // two in an aisle where they pass, or at its mouth: boxes
        const then = this.boxOverlap(o.x - qx, o.z - qz), now = this.boxOverlap(o.x - x, o.z - z);
        if (then > now + EPS) return oid; // closer in their boxes; across at the same distance along is allowed
        continue;
      }
      if (lineK >= 0 && Math.abs(o.z - this.blk.rows[lineK]) < EPS && this.inRacks(o.x) && this.inRacks(qx)) {
        const now = Math.abs(o.x - x), then = Math.abs(o.x - qx);
        if (then < SPACING - EPS && then < now - EPS) return oid;
        continue;
      }
      const now = Math.hypot(o.x - x, o.z - z), then = Math.hypot(o.x - qx, o.z - qz);
      if (then < NEAR - EPS && then < now - EPS) return oid;
    }
    return null;
  }
  // Both in aisle k's stretch (its rows' band, from SPACING before one mouth to SPACING beyond the other), one of them
  // in the aisle itself: then they keep their boxes (one stepping in at a mouth, one turning near it).
  sameLaneZone(ax, az, ox, oz) {
    const b = this.blk, k = this.rowAt(az);
    if (k < 0 || this.rowAt(oz) !== k) return false;
    const near = (x) => x > b.x0 - SPACING && x < b.x1 + SPACING;
    return near(ax) && near(ox) && (this.inRacks(ax) || this.inRacks(ox));
  }
  // How far two bodies in one aisle overlap, front to back SPACING and side by side NEAR (0 apart): the smaller share.
  boxOverlap(dx, dz) {
    return Math.max(0, Math.min((SPACING - Math.abs(dx)) / SPACING, (NEAR - Math.abs(dz)) / NEAR));
  }
  queueHeadOf(k) {
    const a = this.aisles.get(this.aisleId(k));
    if (a && a.pickerQueue.length) return a.pickerQueue[0];
    const inside = this.members.get(k);
    return inside && inside.size ? inside.keys().next().value : null;
  }
  // Would a step into the mouth area of an aisle (not its own) leave it standing there? Then it waits before it.
  boxAhead(id, x, z, qx, qz, goalZ) {
    const c = this.crossAt(qx, qz), b = this.blk;
    if (!c || this.free || Math.abs(qz - z) < EPS) return null;
    const dir = Math.sign(qz - z), box = R + b.half;
    for (let j = 0; j < b.rows.length; j++) {
      const row = b.rows[j];
      if (Math.abs(row - goalZ) < EPS || Math.abs(qz - row) >= box || Math.abs(z - row) < box) continue;
      const far = row + dir * box;
      for (const [oid, o] of this.bodies) {
        if (oid === id || Math.abs(o.x - qx) >= NEAR || !this.crossAt(o.x, o.z)) continue;
        const ahead = (o.z - z) * dir;
        if (ahead > 0 && ahead < (far - z) * dir + SPACING) return oid;
      }
    }
    return null;
  }
  // One step towards (gx, gz). Single file on row k when both ends are on its line; else on the open floor, round the
  // one in the way (right first) unless it stands at the goal.
  stepTo(id, x, z, gx, gz, reach, k, goalZ, firm) {
    const dx = gx - x, dz = gz - z, d = Math.hypot(dx, dz);
    if (d < EPS) return { x, z, moved: 0, arrived: true, blocker: null };
    const ux = dx / d, uz = dz / d;
    const single = !this.passing && k >= 0 && Math.abs(z - this.blk.rows[k]) < EPS && Math.abs(gz - z) < EPS && this.inRacks(x);
    let blocker = null;
    for (const f of [1, 0.5, 0.25]) { // straight on, shorter when somebody is close ahead
      const s = Math.min(reach, d) * f, qx = x + ux * s, qz = z + uz * s;
      const hit = this.blockedAt(id, x, z, qx, qz, single ? k : -1), box = hit ? null : this.boxAhead(id, x, z, qx, qz, goalZ);
      if (!hit && !box) return { x: qx, z: qz, moved: s, arrived: f === 1 && s >= d - EPS, blocker: null };
      if (box && f === 1) return { x, z, moved: 0, arrived: false, blocker: box }; // waits before the mouth: no way round
      blocker = blocker || hit || box;
    }
    // Single file, a lane of an aisle where two pass: it waits. Round a rack end it may slide.
    if (single || blocker === "aisle" || (this.passing && this.aisleCode(x, z) >= 0)) return { x, z, moved: 0, arrived: false, blocker };
    const o = this.bodies.get(blocker);
    // It stands where this one is going (a real goal, not a point aimed at): wait behind it, unless it waits for this one
    // too; then the one with the higher id goes round.
    const ws = o && this.waitState.get(blocker), mutual = ws && ws.blockedBy === id && id > blocker;
    if (firm && o && !mutual && Math.hypot(o.x - gx, o.z - gz) < NEAR) return { x, z, moved: 0, arrived: false, blocker };
    const s = Math.min(reach, d), ways = TURNS.map((a) => [ux * Math.cos(a) - uz * Math.sin(a), ux * Math.sin(a) + uz * Math.cos(a)]);
    if (o) { // along the other's body, keeping the distance: the side that goes on first
      const bx = o.x - x, bz = o.z - z, bl = Math.hypot(bx, bz) || 1, tx = -bz / bl, tz = bx / bl, fwd = tx * ux + tz * uz >= 0 ? 1 : -1;
      ways.push([fwd * tx, fwd * tz], [-fwd * tx, -fwd * tz]);
    }
    for (const [vx, vz] of ways) {
      const qx = x + vx * s, qz = z + vz * s;
      if (!this.blockedAt(id, x, z, qx, qz, -1) && !this.boxAhead(id, x, z, qx, qz, goalZ)) return { x: qx, z: qz, moved: s, arrived: false, blocker: null };
    }
    return { x, z, moved: 0, arrived: false, blocker };
  }

  walk(id, x, z, wp, peers, dt, _speed, _vehicle, waypoints, step) {
    this.refreshBodies(peers);
    const b = this.blk, p = this.people ? this.people.get(id) : undefined, reach = this.walkSpeed * (p ? p.walkFactor : 1) * dt;
    const st = this.motion.state(id);
    let mk = this.memberOf.get(id), m = mk === undefined ? undefined : this.members.get(mk).get(id);
    if (m) { m.wps = waypoints; m.step = step; }
    // The aisle it is about to go into, and the index of its first place there.
    let need = -1, first = -1;
    if (!(m && m.inside)) {
      const k0 = Math.max(this.aisleOfPoint(wp), this.aisleOfLeg({ x, z }, wp)); // what is left of this leg, from here
      if (k0 >= 0) { need = k0; first = step; }
      else if (step + 1 < waypoints.length) {
        const next = waypoints[step + 1], k1 = Math.max(this.aisleOfPoint(next), this.aisleOfLeg(wp, next));
        // Asked TOTE.ask before the mouth; a place in the queue or leave already given is kept while the way leads there.
        const held = k1 >= 0 && (mk === k1 || this.agentQueuedAisle.get(id) === this.aisleId(k1));
        if (k1 >= 0 && Math.abs(wp.z - b.rows[k1]) < EPS && (held || Math.hypot(wp.x - x, wp.z - z) < TOTE.ask)) { need = k1; first = step + 1; }
      }
    }
    const queued = this.agentQueuedAisle.get(id);
    if (queued && (need < 0 || queued !== this.aisleId(need))) this.leaveQueue(id);
    if (m && !m.inside && m.k !== need) { this.leave(id); m = undefined; mk = undefined; } // rerouted before going in
    // Where it walks to: the waypoint, a lane of a cross aisle along it, or where it waits.
    let gx = wp.x, gz = wp.z, isWp = true, waitFor = null, aimed = false, lane = null;
    if (need >= 0 && !this.ask(id, need, waypoints, first)) {
      // The first in the queue waits beside the mouth; at the front the others wait at their staging place, off every
      // way (a crowd there would stand in the way of I/O and the packing strip), at the back in the lane behind it.
      const head = this.queueHeadOf(need), inside = this.members.get(need), entry = this.newMember(id, need, waypoints, first).entry;
      const spot = head === id || entry < 0 ? this.waitSpot(need, entry, (waypoints[step - 1] || { z }).z) : this.stagingSpot(p ? p.index : 0);
      gx = spot.x; gz = spot.z; isWp = false;
      waitFor = head !== id ? head : inside && inside.size ? inside.keys().next().value : "closed";
    } else if (need >= 0 && this.aheadAtMouth(id, need)) {
      // Leave given, but one given it earlier at the same end is not in yet: it goes first (both want the same spot).
      const ahead = this.aheadAtMouth(id, need), spot = this.waitSpot(need, this.members.get(need).get(id).entry, (waypoints[step - 1] || { z }).z);
      gx = spot.x; gz = spot.z; isWp = false; waitFor = ahead;
    } else if (this.passing && (mk !== undefined || need >= 0) && (lane = this.laneGoal(id, x, z, wp, mk !== undefined ? mk : need))) {
      // In or into an aisle where two pass: on its own lane (the right of the line it walks), to the shelf it picks.
      gx = lane.x; gz = lane.z; isWp = lane.isWp; aimed = lane.aimed;
    } else if (need >= 0 && this.inRacks(wp.x) && Math.abs(z - b.rows[need]) > EPS) {
      // Leave given, not yet on the aisle's line: to its line just outside the mouth first.
      const side = this.newMember(id, need, waypoints, first).entry;
      gx = side < 0 ? b.x0 - R - TOTE.wallKeep : b.x1 + R + TOTE.wallKeep; gz = b.rows[need]; isWp = false;
    } else {
      const prev = waypoints[step - 1];
      const c = this.crossAt(wp.x, wp.z);
      if (c && prev && Math.abs(prev.x - wp.x) < EPS && Math.abs(wp.x - c.x) < EPS && Math.abs(wp.z - z) > EPS) {
        gx = c.x + c.off * (wp.z > z ? -1 : 1); // keep right: southbound on the west lane, northbound on the east
        // Onto the lane within a few steps, not only by the end of the leg: aim at it a little way ahead till on it.
        if (Math.abs(x - gx) > 0.005 && Math.abs(wp.z - z) > 0.6) { gz = z + Math.sign(wp.z - z) * 0.6; isWp = false; aimed = true; }
      }
    }
    mk = this.memberOf.get(id); // leave may have come just now
    m = mk === undefined ? undefined : this.members.get(mk).get(id);
    if (m) { m.wps = waypoints; m.step = m.inside ? step : m.step; }
    const row = m ? b.rows[m.k] : NaN, k = m ? m.k : -1;
    // Standing aside for somebody: there till it has gone by (or ROOM_SEC).
    const pr = this.progressOf(id);
    if (pr.until > this.now) {
      const o = this.bodies.get(pr.from);
      if (o && Math.hypot(o.x - x, o.z - z) < NEAR + 0.6) { gx = pr.yx; gz = pr.yz; isWp = false; aimed = true; waitFor = waitFor || pr.from; }
      else pr.until = -1;
    }
    pr.gx = gx; pr.gz = gz;
    if (this.free && pr.step !== step) pr.company = this.companyIn(id, wp, peers); // the walk to this waypoint begins
    const r = this.stepTo(id, x, z, gx, gz, reach, k, aimed ? wp.z : gz, !aimed);
    // Two next to each other who have both got no nearer their waypoints for STUCK_TICKS: the one with less right of way
    // (no leave in hand before the other, then the higher id) stands aside, off the other's way.
    const dW = Math.hypot(wp.x - r.x, wp.z - r.z);
    if (pr.step !== step) { pr.step = step; pr.d = dW; pr.still = 0; }
    else if (dW < pr.d - 0.01) { pr.d = dW; pr.still = 0; }
    else pr.still++;
    // Leave not used yet, and stuck behind one who waits in the queue for the same aisle (at the back the queue stands
    // in the lane it comes along): it gives the leave back and queues behind that one, who goes first.
    if (!this.free && m && !m.inside && pr.still >= STUCK_TICKS && r.blocker && pr.until <= this.now && this.agentQueuedAisle.get(r.blocker) === this.aisleId(m.k)) {
      this.leave(id);
      m = undefined;
      mk = undefined;
      pr.still = 0;
      this.leavesGivenBack++;
    }
    if (!this.free && pr.still >= STUCK_TICKS && pr.until <= this.now && waitFor === null && !(m && m.inside)) {
      for (const [oid, o] of this.bodies) {
        const op = this.progress.get(oid);
        if (oid === id || !op || op.still < STUCK_TICKS || op.until > this.now || Math.hypot(o.x - r.x, o.z - r.z) > NEAR + 0.3) continue;
        const rank = (a) => (this.memberOf.has(a) ? 0 : 1);
        // The other stands aside (also one waiting in a queue, which does not ask itself), if it has a place to; if it has
        // none, this one does.
        const first = rank(id) < rank(oid) || (rank(id) === rank(oid) && id < oid), theirs = first ? this.roomPlace(oid, o.x, o.z, id) : null;
        const [who, q, place] = theirs ? [oid, op, theirs] : [id, pr, this.roomPlace(id, r.x, r.z, oid)];
        if (place) { q.until = this.now + ROOM_SEC; q.from = who === id ? oid : id; q.yx = place.x; q.yz = place.z; q.still = 0; this.roomsMade++; }
        break;
      }
    }
    const nx = r.x, nz = r.z;
    // In once in the racks, out once a body beyond the mouth.
    if (m) {
      if (this.inRacks(nx) && (this.passing ? this.rowAt(nz) === m.k : Math.abs(nz - row) < EPS)) { m.inside = true; this.agentAisle.set(id, { aisleId: this.aisleId(m.k), cz: row }); }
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
    const blocker = r.moved > 0 ? null : waitFor || r.blocker;
    // A point it only walks through, with somebody standing on it: reached when it is that close (it goes on from here),
    // whether it stood or stepped about in front of it.
    let through = false;
    if (!this.free && isWp && !r.arrived && wp.stopIndex < 0 && step < waypoints.length - 1 && Math.hypot(gx - nx, gz - nz) < NEAR + 0.1) {
      for (const [oid, o] of this.bodies) if (oid !== id && Math.hypot(o.x - gx, o.z - gz) < NEAR) { through = true; break; }
    }
    const named = through ? null : blocker; // picking.js reads a blocker before an arrival
    return {
      nx, nz, travel: r.moved, heading: st.heading ?? 0, yielding: false, arrived: isWp && (r.arrived || Boolean(through)),
      stoppedBehind: named, limiter: named || undefined, reversing: false,
    };
  }

  // Where one walks in aisle k where two pass, or null for the plain waypoint. Two one-way single files: towards the
  // front on the south lane, towards the back on the north one, and it picks standing in its own lane. The one change of
  // lane is a U-turn, straight across (it waits there till the other lane is clear SPACING either way: blockedAt).
  laneGoal(id, x, z, wp, k) {
    const b = this.blk, row = b.rows[k], off = b.laneOff, lane = (d) => row + d * off;
    const stop = wp.stopIndex >= 0 && this.aisleOfPoint(wp) === k;
    const to = stop ? wp.x : wp.x > (b.x0 + b.x1) / 2 ? b.x1 + R : b.x0 - R;
    if (!this.inRacks(x)) { // at the mouth: first before it on its lane's line (off the other lane's way out), then in
      const mouth = x > b.x1 ? b.x1 : b.x0, inward = mouth === b.x1 ? -1 : 1, lz = lane(inward);
      if (Math.abs(z - row) > b.half + R) return null; // not yet at this aisle: the waypoint (the cross aisle's turn)
      if (!stop && this.aisleOfLeg({ x, z }, wp) < 0) return null; // walking away from it
      if ((wp.x - x) * inward <= 0) return null; // out and going on
      const sx = mouth - inward * (R + TOTE.wallKeep + 0.05);
      if (Math.abs(z - lz) > EPS) return { x: sx, z: lz, isWp: false, aimed: true };
      return { x: mouth + inward * 0.3, z: lz, isWp: false, aimed: false }; // straight in, when its lane there is clear
    }
    const dir = Math.abs(to - x) < EPS ? (z > row ? 1 : -1) : Math.sign(to - x), lz = lane(dir);
    if (Math.abs(z - lz) > EPS) return { x, z: lz, isWp: false, aimed: true }; // a U-turn: straight across
    if (stop) return { x: wp.x, z: lz, isWp: true, aimed: false };
    if (!this.inRacks(x + dir * LANE_AHEAD)) return { x: to, z: lz, isWp: false, aimed: true }; // and out of the aisle
    return { x: x + dir * LANE_AHEAD, z: lz, isWp: false, aimed: true };
  }

  // Free: somebody else in the aisle of the pick waypoint wp as the tick began (peers: picking.js's snapshot, so the
  // order in which people walk within a tick does not matter).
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
    const k = this.memberOf.get(id);
    if (k !== undefined) this.agentAisle.set(id, { aisleId: this.aisleId(k), cz: this.blk.rows[k] });
    const ws = this.waitState.get(id) || { blockedBy: null, blockedFor: 0, at: -1, reason: "", backoffTimer: 0, x, z, isPicking: true, kind: undefined };
    if (ws.blockedBy) this._blockedCount = Math.max(0, this._blockedCount - 1);
    ws.blockedBy = null; ws.blockedFor = 0; ws.isPicking = true; ws.x = x; ws.z = z;
    this.waitState.set(id, ws);
    const s = this.ensureStats(id);
    s.isBlocked = false; s.reason = ""; s.pickTime += dt;
  }

  releaseAisleCells(id) { this.leaveQueue(id); if (!this.agentAisle.has(id)) this.leave(id); }
  releaseAgent(id) { super.releaseAgent(id); this.leave(id); }
  claimed() { return false; }
  // A wait cycle is a failed run (the watch says so); nothing here breaks one.
  detectAndResolveDeadlocks() { return []; }
  verifyInvariants() {
    if (this.free) return;
    for (const [k, inside] of this.members) {
      if (this.passing) { // single file in each lane
        for (const d of [-1, 1]) {
          const lz = this.blk.rows[k] + d * this.blk.laneOff;
          const xs = [...inside.values()].map((m) => this.bodies.get(m.id)).filter((q) => q && this.inRacks(q.x) && Math.abs(q.z - lz) < 1e-3).map((q) => q.x).sort((u, v) => u - v);
          for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] < SPACING - 1e-3) throw new Error(`Single file broken in a lane of aisle ${this.aisleId(k)}: ${xs.join(", ")}`);
        }
        continue;
      }
      const xs = [...inside.values()].filter((m) => m.inside).map((m) => this.bodies.get(m.id)).filter((q) => q && this.inRacks(q.x)).map((q) => q.x).sort((u, v) => u - v);
      for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] < SPACING - 1e-3) throw new Error(`Single file broken in aisle ${this.aisleId(k)}: ${xs.join(", ")}`);
    }
  }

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

module.exports = { ToteGrid, TOTE, R, NEAR, SPACING, PASS_WIDTH };
