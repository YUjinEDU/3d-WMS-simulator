// Deterministic space-reservation, queuing, local-avoidance, forklift-safety, and deadlock-guard
// engine for the footwear warehouse (pure JS, zero Three.js dependency — shared by browser & Node tests).
//
// Rules (documented assumptions):
// 1. Discretised 1.5 m cells along picking aisles (1.47 m clear, narrow single-file, NO passing)
//    and wider LC/CC/RC cross-aisles & open floor areas (I/O, packing, docks).
// 2. Dynamic one-way aisle lock: same-direction traversing pickers may enter and follow single-file
//    (queuing cell-by-cell behind a stopped picker); opposite-direction or U-turn entrants wait at
//    the aisle entrance until the aisle clears (provably eliminates head-on deadlocks inside aisles).
// 3. Forklift safety rule: no picker enters an aisle while a forklift is working in or waiting for it,
//    and no forklift enters an aisle while any picker is inside.
// 4. Open/corridor local avoidance: personal radius ~0.55 m with deterministic right-hand sidestep,
//    crowd slowdown, and hard separation so bodies/trolleys never overlap.
// 5. Explicit ordered queues at shared points: I/O pickup, packing table unload slots, and Dock A.
// 6. Deadlock guard: wait-for cycle detection over every recorded wait (pickers and forklifts, lock waits
//    and motion-kernel stops alike) resolves any circular wait deterministically: a walker stopped by
//    another walker gets right of way over it; a forklift the kernel stopped for a picker has the picker clear
//    its route; a picker and a forklift waiting on each other: the picker yields (pickerVehicleYield);
//    otherwise the lowest-ID agent backs off. Backstop: a cycle with a forklift that persists for
//    VEHICLE_CYCLE_SECONDS is broken by the member that joined it last backing off (vehicleCycleBackoffs).
// 7. Forklift route reservations (movement/forkliftTraffic.js): a forklift drives only along a route it has
//    reserved; two reservations never overlap.

const WALKS_ON = 0.15; // m/s, somebody in front in an aisle is under way
const PLACE_END = 5.2, PLACE_NEAR = 2; // m from the corridor, and between two who work in front of the last row (placeTaken)
const CELL_SIZE = 1.5;
const CORRIDOR_HALF_W = 1.15;
const CORRIDOR_USABLE_HALF_W = CORRIDOR_HALF_W - 0.28; // 0.87 m usable half-width (half-width minus body radius)
const AISLE_Z_TOL = 0.78;
// A back-off of the same cycle within this long of the previous one continues its streak (two cycle periods
// plus the 20 s stand and margin).
const BACKOFF_STREAK_GAP = 180;
const VEHICLE_CYCLE_SECONDS = 60; // a wait-for cycle with a forklift this old is broken by its newest member
const ROW_LANE = 1.06; // m from the middle of a table of the second row to the line trolleys pass it on
const PERSONAL_RADIUS = 0.55;
const MIN_SEPARATION = 1.18;
const { routeStep } = require("../sim/movement/routeStep");
const { buildFloor } = require("../sim/floorPlan");
const { Movement } = require("../sim/movement");
const { racksForGrid, aisleClearBand, TROLLEY_OFFSET, BODY_RADIUS } = require("../sim/movement/rackClearance");
const { shapesConflict } = require("../sim/movement/forkliftTraffic");
// Right of way granted to a walker in a stop cycle (C: long enough to step clear of the peer at 0.35 m/s).
const ROW_SECONDS = 3.0;
// How long a picker keeps clearing a forklift's route after the forklift last asked (C: renewed every tick
// while the forklift stays stopped by it).
const CLEAR_SECONDS = 4.0;
// A queued picker not seen waiting for or walking to its aisle for this long has left the queue (it was
// re-sequenced, went on break or is stepping aside): 8 ticks, longer than any one-tick gap between the
// give-way branch and the mouth check.
const QUEUE_GRACE = 2.0;
const isVehicleId = (id) => typeof id === "string" && id.startsWith("FL");
// Deterministic per-picker lateral lane preferences in wide corridors & open zones (m)
// so pickers spread naturally rather than riding a single centre rail.
const LANE_BIASES = [-0.36, 0.34, -0.14, 0.16, -0.44, 0.42, -0.26, 0.28];
const _laneBiasCache = new Map();

function laneBiasFor(agentId) {
  let v = _laneBiasCache.get(agentId);
  if (v !== undefined) return v;
  const idx = Math.max(0, (parseInt(String(agentId).replace(/\D/g, ""), 10) || 1) - 1);
  v = LANE_BIASES[idx % LANE_BIASES.length];
  _laneBiasCache.set(agentId, v);
  return v;
}

function agentPriority(id) {
  const s = String(id || "");
  if (s.startsWith("P")) return parseInt(s.slice(1), 10) || 99;
  if (s.startsWith("FL")) return 100 + (parseInt(s.slice(2), 10) || 1);
  return 200;
}

// A floor point as classify() sees it. Its key is a string few ask for, so it is made when asked.
class Cell {
  constructor(kind, aisleId, gx, gz, cz) {
    this.kind = kind;
    this.aisleId = aisleId;
    this.gx = gx;
    this.gz = gz;
    this.cx = gx * CELL_SIZE;
    this.cz = cz;
  }

  get cellKey() { return this.kind === "aisle" ? `A:${this.aisleId}:${this.gx}` : `${this.kind === "corridor" ? "C" : "O"}:${this.gx}:${this.gz}`; }
}
const PASSING = Object.freeze({ kind: "corridor", aisleId: null, cellKey: "", gx: 0, gz: 0, cx: 0, cz: 0 }); // a mouth it walks past

class TrafficGrid {
  constructor({ supportPoints, T, io, zone, bounds, doorZs, floor }) {
    // The floor model (sim/floorPlan.js) says where the corridors and rows are; without one (tests, the render grid)
    // it is built from the support points the same way.
    this.floor = floor || buildFloor({ supportPoints, T, io, zone, bounds, doorZs });
    const [lc, cc, rc] = this.floor.corridors;
    // Memo caches filled on first use (aisleIdOf, rackClearance.racksForGrid); declared so the grid keeps its
    // hidden class when they appear.
    this._aisleIds = undefined;
    this._derivedRacks = undefined;
    this._solids = undefined; // rackClearance.js solidsForGrid
    this._solidsTables = undefined;
    this._front = undefined;
    this.lcX = lc.x;
    this.ccX = cc.x;
    this.rcX = rc ? rc.x : Infinity; // a floor of one block (profile "block") has no east corridor
    // z extent of each corridor [z0, z1, ...] in LC, CC, RC order when the floor says they end (profile "generated");
    // undefined: each is a band of x over the whole hall, as on the CAD plan.
    this.corridorZ = this.floor.profile === "generated" ? this.floor.corridors.flatMap((c) => [c.z0, c.z1]) : undefined;
    this.aisleZs = this.floor.blocks[0].rows.slice();
    this.leftAisleZs = this.aisleZs;
    this.rightAisleZs = !rc ? [] : rc.zs.length ? rc.zs.slice() : this.aisleZs;
    // Generated floor: which rows of aisleZs the east block has (an east point at a missing row is no aisle), and the
    // racks from the locations (rackClearance.racksForGrid takes them). undefined on the CAD plan.
    this.rightRowOk = this.corridorZ === undefined ? undefined : this.aisleZs.map((z) => this.rightAisleZs.some((r) => Math.abs(r - z) < 0.01));
    this.racks = this.floor.racks || undefined;
    this.rightMaxZ = this.rightAisleZs.length ? Math.max(...this.rightAisleZs) + AISLE_Z_TOL : Infinity;
    this.io = io || { x: this.ccX, z: 0 };
    this.zone = zone || { x0: this.io.x + 2, x1: this.io.x + 12, z0: this.io.z + 2, z1: this.io.z + 8 };
    this.bounds = bounds || null;
    this.doorZs = doorZs || [0];
    this.corridorUsableHalfW = CORRIDOR_USABLE_HALF_W;
    this.reset();
  }

  laneBiasFor(agentId) {
    return laneBiasFor(agentId);
  }

  reset() {
    this.now = 0; // sim time, set by the sim every tick
    this.closed = undefined; // Set of closed aisle ids while a disturbance closes any (sim/subsystems/disruptions.js)
    this.forkliftBound = new Set(); // aisles a forklift is in, has a route through, or works next (set by the sim)
    this.motion = new Movement();
    // Move rule "autonomous" (sim/movement/autonomy.js), made by the sim at reset. undefined: every aisle is one lane
    // wide, the rules above.
    this.nav = undefined;
    this.cellOwners = new Map(); // cellKey -> agentId (strict single occupancy for narrow aisle cells)
    this.agentCells = new Map(); // agentId -> Set<cellKey>
    this.agentCurrentCell = new Map(); // agentId -> cellKey
    this.agentAisle = new Map(); // agentId -> { aisleId, cz }
    this.agentQueuedAisle = new Map(); // agentId -> aisleId (O(1) queue cleanup)
    this.queueSeen = new Map(); // agentId -> sim time it last waited for / approached its queued aisle
    this.aisles = new Map(); // aisleId -> { pickers: Set, dir: -1|0|1, mode: "idle"|"traverse"|"uturn", forklift: null|id, forkliftWaiters: Set }
    this.wentAhead = new Map(); // agentId -> { aisleId, by, at }: let in first by somebody it stood in the way of (goAhead)
    this.placeWait = new Map(); // picker -> when it was last seen waiting for its place in front of the last row (placeTaken)
    this.claims = new Map(); // agentId -> aisle given to it before it is inside (claimAisle)
    this.tables = new Map();
    this.waitSlots = new Map(); // agentId -> its place among those waiting for a table
    // Handled packing flow only (sim/subsystems/packers.js): agents that asked for a table and have none yet, in order.
    // Tables are then given by the sim, before arrival; undefined = given on arrival (queueIndex).
    this.packLine = undefined;
    this.packTables = Array.from({length:3}, (_,i) => ({x:this.zone.x0+1.6+i*2.6, z:this.zone.z0+1.2}));
    this.queues = new Map(); // queueName -> agentId[]
    this.waitState = new Map(); // agentId -> { blockedBy, blockedFor, reason, backoffTimer, x, z, isPicking }
    this.agentStats = new Map(); // agentId -> { walkTime, pickTime, waitTime, blockedEvents, isBlocked, reason }
    this.heatmap = new Map(); // cellKey -> { cx, cz, waitSeconds }
    this.heatmapVersion = 0;
    this.deadlocksResolved = 0;
    this.totalBlockedEvents = 0;
    this.totalWaitTime = 0;
    this.overtakesByKind = { corridor: 0, open: 0, aisle: 0 };
    this.vehicleHolds = new Map(); // forkliftId -> reserved shape (route ahead, or footprint at rest)
    this.rightOfWayGrants = 0;
    this.pickerVehicleYields = 0; // picker-forklift cycles resolved by the picker yielding
    this.vehicleCycleBackoffs = 0; // backstop: cycles with a forklift broken after VEHICLE_CYCLE_SECONDS
    this._vehicleCycles = new Map(); // sorted member ids -> { since, seen }
    // Forklifts the backstop backs off this tick, drained by the sim right after detection (WarehouseSim
    // .backOffForklift). Plain data, not a callback: a cloned sim (scripts/research/sim_clone.js) must not hold a
    // closure over the original.
    this.vehicleBackoffRequests = []; // { id, others: the other forklifts in the cycle, streak: back-offs of it in a row }
    // Back-offs of one cycle (sorted member ids) repeated within BACKOFF_STREAK_GAP of the last: a backstop that
    // has to fire again and again for the same members is not resolving it (liveness watch, test_liveness).
    this._backoffStreaks = new Map();
    this.maxBackoffStreak = 0;
    this._blockedCount = 0;
    this._stagingCacheTables = null;
    this._stagingCacheLen = -1;
    this._stagingCache = null;
  }

  getAisle(aisleId) {
    if (!this.aisles.has(aisleId)) {
      this.aisles.set(aisleId, {
        z: this.aisleZs[Number(aisleId.slice(2))] ?? 0,
        pickers: new Set(),
        pickerQueue: [],
        dir: 0,
        mode: "idle",
        forklift: null,
        forkliftWaiters: new Set(),
        through: new Set(), // pickers passing through the aisle in front of the tables (front)
      });
    }
    return this.aisles.get(aisleId);
  }

  // The aisle in front of the packing tables: racks on its north side only, open floor to the south. Its picks are made
  // close to the rack, like in every aisle, and that is all that is locked. Whoever only passes keeps to one of two
  // lanes further out. { id, line: z of the picks, west, east: z of the lane in that direction } or null.
  front() {
    if (this._front !== undefined) return this._front;
    const zs = this.rightAisleZs, cz = zs[zs.length - 1], x = (this.ccX + this.rcX) / 2;
    const band = aisleClearBand(x, cz, racksForGrid(this)), id = this.aisleIdAt(x, cz);
    const open = id && band.northFace > cz - 2 && band.southFace > cz + 3;
    this._front = open ? { id, line: band.northFace + 0.735, west: band.northFace + 1.6, east: band.northFace + 2.42 } : null;
    return this._front;
  }

  // Does a picker on its way to route[step] only pass through that aisle?
  passesFront(agentId, route, step) {
    const f = this.front();
    if (!f) return false;
    const a = this.aisles.get(f.id), stop = (w) => Boolean(w) && w.stopIndex >= 0 && this.aisleIdAt(w.x, w.z) === f.id;
    return !(a && a.pickers.has(agentId)) && !(route && (stop(route[step]) || stop(route[step + 1])));
  }

  // An aisle whose floor is given out by stretches of lane (nav) instead of 1.5 m cells.
  claimed(aisleId) { return this.nav !== undefined && Boolean(this.nav.shared(aisleId)); }

  ensureStats(agentId) {
    if (!this.agentStats.has(agentId)) {
      this.agentStats.set(agentId, {
        walkTime: 0,
        pickTime: 0,
        waitTime: 0,
        blockedEvents: 0,
        isBlocked: false,
        reason: "",
        motionWaitTime: undefined, // first booked by recordMotionWait; declared for one hidden class
      });
    }
    return this.agentStats.get(agentId);
  }

  // Classify any (x, z) floor point into a discrete 1.5 m cell.
  classify(x, z) {
    const gx = Math.round(x / CELL_SIZE);
    const gz = Math.round(z / CELL_SIZE);

    if (this.corridorAt(x, z) !== null) {
      return new Cell("corridor", null, gx, gz, gz * CELL_SIZE);
    }

    const code = this.aisleCode(x, z);
    if (code >= 0) {
      return new Cell("aisle", this.aisleIdOf(code), gx, gz, this.aisleZs[code >> 1]);
    }

    return new Cell("open", null, gx, gz, gz * CELL_SIZE);
  }

  // Which corridor (cross aisle) the point is in: "LC", "CC", "RC", or null. The one test for "corridor" (classify,
  // aisleCode, session/runLog.js).
  corridorAt(x, z) {
    const cz = this.corridorZ;
    if (cz === undefined) {
      if (Math.abs(x - this.lcX) <= CORRIDOR_HALF_W) return "LC";
      if (Math.abs(x - this.ccX) <= CORRIDOR_HALF_W) return "CC";
      if (Math.abs(x - this.rcX) <= CORRIDOR_HALF_W) return "RC";
      return null;
    }
    if (Math.abs(x - this.lcX) <= CORRIDOR_HALF_W && z >= cz[0] && z <= cz[1]) return "LC";
    if (Math.abs(x - this.ccX) <= CORRIDOR_HALF_W && z >= cz[2] && z <= cz[3]) return "CC";
    if (Math.abs(x - this.rcX) <= CORRIDOR_HALF_W && z >= cz[4] && z <= cz[5]) return "RC";
    return null;
  }

  // The aisle under (x, z) as a number, without allocating: 2 * index into aisleZs, plus 1 for the right
  // block; -1 in a corridor or on open floor. classify() and aisleIdAt() both decide through this.
  aisleCode(x, z) {
    if (this.corridorAt(x, z) !== null) return -1;
    const inLeft = x > this.lcX + CORRIDOR_HALF_W && x < this.ccX - CORRIDOR_HALF_W;
    const inRight = !inLeft && x > this.ccX + CORRIDOR_HALF_W && x < this.rcX - CORRIDOR_HALF_W && z <= this.rightMaxZ;
    if (!(inLeft || inRight) || this.aisleZs.length === 0) return -1;
    if (this.nav) for (const w of this.nav.wide) if ((w.code & 1) === (inLeft ? 0 : 1) && z > w.z0 && z < w.z1) return w.code;
    const zs = this.aisleZs;
    const n = zs.length;
    if (!(z >= zs[0] - AISLE_Z_TOL && z <= zs[n - 1] + AISLE_Z_TOL)) return -1;
    let lo = 0, hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (zs[mid] < z) lo = mid + 1;
      else hi = mid;
    }
    let nearestIdx = lo;
    let bestDz = Math.abs(z - zs[lo]);
    if (lo > 0) {
      const dPrev = Math.abs(z - zs[lo - 1]);
      if (dPrev < bestDz) {
        bestDz = dPrev;
        nearestIdx = lo - 1;
      }
    }
    if (bestDz > AISLE_Z_TOL) return -1;
    if (!inLeft && this.rightRowOk !== undefined && !this.rightRowOk[nearestIdx]) return -1;
    return nearestIdx * 2 + (inLeft ? 0 : 1);
  }

  aisleIdOf(code) {
    const ids = this._aisleIds || (this._aisleIds = []);
    return ids[code] || (ids[code] = `${code & 1 ? "R" : "L"}:${code >> 1}`);
  }

  // Id of the aisle under (x, z), or null: the hot-path form of classify(x, z).aisleId.
  aisleIdAt(x, z) {
    const code = this.aisleCode(x, z);
    return code < 0 ? null : this.aisleIdOf(code);
  }

  // Inspect upcoming waypoints starting at `step` to determine whether entering `aisleId` is a
  // straight S-shape traverse (exits opposite end) or a U-turn (exits same end).
  inferAisleEntryIntent(waypoints, step, aisleId) {
    if (!waypoints || step >= waypoints.length) return { mode: "uturn", dir: 1 };
    const isLeft = aisleId.startsWith("L:");
    const minX = isLeft ? this.lcX + CORRIDOR_HALF_W : this.ccX + CORRIDOR_HALF_W;
    const maxX = isLeft ? this.ccX - CORRIDOR_HALF_W : this.rcX - CORRIDOR_HALF_W;
    const midX = (minX + maxX) / 2;
    // It comes from the point before the first one in the aisle.
    let first = step;
    const { z: cz } = this.getAisle(aisleId);
    for (; first < waypoints.length - 1 && this.aisleIdAt(waypoints[first].x, waypoints[first].z) !== aisleId; first++) {
      // From one corridor to the next right through it, with no point of the way in it.
      const a = waypoints[first - 1], b = waypoints[first];
      if (a && Math.abs(a.z - b.z) < 0.01 && Math.abs(b.z - cz) < 0.6 && (a.x - midX) * (b.x - midX) < 0 && Math.abs(a.x - midX) < maxX - minX) return { mode: "traverse", dir: Math.sign(b.x - a.x) };
    }
    let prevX = waypoints[Math.max(0, first - 1)].x;
    const entrySide = prevX < midX ? -1 : 1, dir = -entrySide;
    for (let i = first; i < waypoints.length; i++) {
      const wp = waypoints[i];
      const cl = this.classify(wp.x, wp.z);
      if (cl.aisleId !== aisleId) {
        const exitSide = wp.x < midX ? -1 : 1;
        return { mode: exitSide !== entrySide ? "traverse" : "uturn", dir };
      }
      if ((wp.x - prevX) * dir < -0.15) {
        return { mode: "uturn", dir };
      }
      prevX = wp.x;
    }
    return { mode: "uturn", dir };
  }

  // At the mouth of an aisle it is neither a member of nor on its way into: it walks past or out, that is all.
  onlyPasses(agentId, cell, waypoints, step) {
    if (cell.kind !== "aisle") return false;
    if (this.nav !== undefined && this.nav.shared(cell.aisleId) && this.nav.inside(agentId)) return false;
    const at = this.agentAisle.get(agentId), f = this.front();
    if ((at && at.aisleId === cell.aisleId) || this.claims.get(agentId) === cell.aisleId || (f && f.id === cell.aisleId)) return false;
    // It has just come out of this one, and the trolley or its own steps aside still touch the mouth.
    const { out, trolley } = this.motion.state(agentId), to = waypoints && waypoints[step];
    if (out && trolley && out.aisleId === cell.aisleId && to && Math.abs(to.x - trolley.x) < 6 && this.aisleIdAt(to.x, to.z) !== cell.aisleId) return true;
    for (let i = Math.max(1, step); waypoints && i <= step + 1 && i < waypoints.length; i++) {
      const a = waypoints[i - 1], b = waypoints[i];
      if (this.aisleIdAt(b.x, b.z) === cell.aisleId || (Math.abs(a.x - b.x) > 3 && this.aisleIdAt((a.x + b.x) / 2, b.z) === cell.aisleId)) return false;
    }
    return true;
  }

  // Release only aisle cell & aisle membership locks (used when entering open packing/unload area).
  releaseAisleCells(agentId) {
    const held = this.agentCells.get(agentId);
    if (held) {
      for (const key of held) {
        if (this.cellOwners.get(key) === agentId) this.cellOwners.delete(key);
      }
      held.clear();
    }
    this.agentCurrentCell.delete(agentId);
    this.agentAisle.delete(agentId);
    this.claims.delete(agentId);
    this.leaveQueue(agentId);
    if (this.nav) this.nav.release(agentId);
    for (const a of this.aisles.values()) {
      a.pickers.delete(agentId);
      a.through.delete(agentId);
      const qi = a.pickerQueue.indexOf(agentId);
      if (qi >= 0) a.pickerQueue.splice(qi, 1);
      if (a.pickers.size === 0) {
        a.dir = 0;
        a.mode = "idle";
      }
    }
  }

  // Release all cell & aisle locks held by an agent (e.g. on wave completion or reset). Its trolley stays with it.
  releaseAgent(agentId) {
    this.tables.delete(agentId);
    this.waitSlots.delete(agentId);
    if (this.packLine && this.packLine.includes(agentId)) this.packLine.splice(this.packLine.indexOf(agentId), 1);
    this.motion.settle(agentId);
    if (this.nav) this.nav.release(agentId);
    const held = this.agentCells.get(agentId);
    if (held) {
      for (const key of held) {
        if (this.cellOwners.get(key) === agentId) this.cellOwners.delete(key);
      }
      held.clear();
    }
    this.agentCurrentCell.delete(agentId);
    this.agentAisle.delete(agentId);
    this.claims.delete(agentId);
    this.leaveQueue(agentId);
    for (const a of this.aisles.values()) {
      a.pickers.delete(agentId);
      a.through.delete(agentId);
      const qi = a.pickerQueue.indexOf(agentId);
      if (qi >= 0) a.pickerQueue.splice(qi, 1);
      if (a.pickers.size === 0) {
        a.dir = 0;
        a.mode = "idle";
      }
      if (a.forklift === agentId) a.forklift = null;
      a.forkliftWaiters.delete(agentId);
    }
    for (const q of this.queues.values()) {
      const idx = q.indexOf(agentId);
      if (idx >= 0) q.splice(idx, 1);
    }
    const prevWs = this.waitState.get(agentId);
    if (prevWs && prevWs.blockedBy) this._blockedCount = Math.max(0, this._blockedCount - 1);
    this.waitState.delete(agentId);
    const st = this.agentStats.get(agentId);
    if (st) {
      st.isBlocked = false;
      st.reason = "";
    }
  }

  leaveQueue(agentId) {
    const prevAid = this.agentQueuedAisle.get(agentId);
    if (!prevAid) return;
    const a = this.aisles.get(prevAid);
    if (a && a.pickerQueue.length) {
      const qi = a.pickerQueue.indexOf(agentId);
      if (qi >= 0) a.pickerQueue.splice(qi, 1);
    }
    this.agentQueuedAisle.delete(agentId);
    this.queueSeen.delete(agentId);
    this.placeWait.delete(agentId);
  }

  // Aisle entry fairness (rule F, docs/movement-behaviour.md). Every picker waiting for an aisle, at its
  // mouth (tryStepPicker) or in a rack-end pocket (routeStep give-way), is in that aisle's pickerQueue in
  // arrival order. It stays a member while it keeps waiting for or walking to that aisle (noteAisleWaiter /
  // touchAisleWaiter every tick); a member not seen for QUEUE_GRACE seconds has gone elsewhere and lapses.
  // Only the head of the queue may enter, whether into an empty aisle or behind a same-direction platoon,
  // so a waiter is never overtaken by a later arrival.
  noteAisleWaiter(agentId, aisleId) {
    if (this.agentQueuedAisle.get(agentId) !== aisleId) {
      this.leaveQueue(agentId);
      this.getAisle(aisleId).pickerQueue.push(agentId);
      this.agentQueuedAisle.set(agentId, aisleId);
    }
    this.queueSeen.set(agentId, this.now);
  }

  touchAisleWaiter(agentId, aisleId) {
    if (aisleId && this.agentQueuedAisle.get(agentId) === aisleId) this.queueSeen.set(agentId, this.now);
  }

  // Who works where this picker has to stand, near the end of the last row it comes from? Behind them there is only the
  // corridor, so it waits for its turn outside, and whoever comes after it with a free place goes first (queueHead).
  placeTaken(agentId, aisleId, waypoints, step) {
    const f = this.front();
    if (!f || aisleId !== f.id) return null;
    const w = waypoints && waypoints.find((q, i) => i >= step && q.stopIndex >= 0), me = this.waitState.get(agentId);
    if (!w || !me || this.aisleIdAt(w.x, w.z) !== f.id) return null;
    if (Math.abs(w.x - (Math.abs(me.x - this.ccX) < Math.abs(me.x - this.rcX) ? this.ccX : this.rcX)) > PLACE_END) return null;
    for (const id of this.getAisle(aisleId).pickers) {
      const at = id === agentId ? null : this.waitState.get(id);
      if (at && at.isPicking && Math.abs(at.x - w.x) < PLACE_NEAR) { this.placeWait.set(agentId, this.now); return id; }
    }
    return null;
  }

  // Head of an aisle's queue after dropping members that lapsed.
  queueHead(aisle) {
    const q = aisle.pickerQueue;
    while (q.length && !(this.now - (this.queueSeen.get(q[0]) ?? -Infinity) <= QUEUE_GRACE)) {
      const id = q.shift();
      this.agentQueuedAisle.delete(id);
      this.queueSeen.delete(id);
    }
    if (q.length < 2 || !this.placeWait.size) return q.length ? q[0] : null;
    return q.find((id) => !(this.now - (this.placeWait.get(id) ?? -Infinity) < 1)) ?? q[0];
  }

  // One by one, or behind those who walk through the same way.
  mayJoin(aisle, intent) {
    return !aisle.pickers.size || (aisle.mode === "traverse" && intent.mode === "traverse" && aisle.dir === intent.dir);
  }

  // The aisle is this picker's from before it turns in: nobody comes in at the other end while it does. False when it is
  // not free. Given back when it goes elsewhere.
  claimAisle(agentId, aisleId, waypoints, step) {
    const aisle = this.getAisle(aisleId);
    if (aisle.pickers.has(agentId)) return true;
    const intent = this.inferAisleEntryIntent(waypoints, step, aisleId);
    if (!this.mayJoin(aisle, intent) || this.placeTaken(agentId, aisleId, waypoints, step)) return false;
    if (!aisle.pickers.size) { aisle.dir = intent.dir; aisle.mode = intent.mode; }
    aisle.pickers.add(agentId); // its place in the queue it keeps until it is inside: it may give the claim back
    this.claims.set(agentId, aisleId);
    return true;
  }

  // "You go first": by, whose turn it is, cannot get past agentId, who waits for the same aisle. It gets the
  // place before by. False when agentId is not in it, or has just let by go first.
  goAhead(agentId, by, aisleId) {
    const q = this.getAisle(aisleId).pickerQueue, i = q.indexOf(agentId), last = this.wentAhead.get(by);
    if (i < 0 || (last && last.by === agentId && last.aisleId === aisleId && this.now - last.at < 60)) return false;
    this.dropClaim(by);
    this.noteAisleWaiter(by, aisleId);
    const j = q.indexOf(by);
    if (j < i) q.splice(j, 0, q.splice(i, 1)[0]);
    this.wentAhead.set(agentId, { aisleId, by, at: this.now });
    return true;
  }

  dropClaim(agentId, except = null) {
    const aisleId = this.claims.get(agentId);
    if (aisleId === undefined || aisleId === except) return;
    this.claims.delete(agentId);
    const at = this.agentAisle.get(agentId);
    if (at && at.aisleId === aisleId) return; // it is inside
    const aisle = this.aisles.get(aisleId);
    aisle.pickers.delete(agentId);
    if (!aisle.pickers.size) { aisle.dir = 0; aisle.mode = "idle"; }
  }

  // First member of the aisle's queue ahead of agentId (everyone, when agentId is not queued), or null.
  queuedAhead(aisleId, agentId) {
    const aisle = this.aisles.get(aisleId);
    if (!aisle) return null;
    const head = this.queueHead(aisle);
    return head && head !== agentId ? head : null;
  }

  pruneAisleQueues() {
    for (const a of this.aisles.values()) {
      if (!a.pickerQueue.length) continue;
      const keep = a.pickerQueue.filter((id) => this.now - (this.queueSeen.get(id) ?? -Infinity) <= QUEUE_GRACE);
      if (keep.length === a.pickerQueue.length) continue;
      for (const id of a.pickerQueue) if (!keep.includes(id)) { this.agentQueuedAisle.delete(id); this.queueSeen.delete(id); }
      a.pickerQueue = keep;
    }
  }

  // Why a picker may not step into an aisle now, { blockedBy, reason }, or null. Takes a place in the queue for it.
  mayNotEnter(agentId, aisleId, waypoints, step, hasTrolley, passing) {
    const aisle = this.getAisle(aisleId), no = (blockedBy, reason) => ({ blockedBy, reason });
    if (this.closed && this.closed.has(aisleId)) return no(null, "aisle closed");
    // Strict safety rule: never enter an aisle with an active or waiting forklift (even on foot!)
    const truck = this.truckFor(aisleId, passing);
    if (truck) return no(truck, `forklift ${truck} in aisle`);
    if (!hasTrolley || passing) return null;
    const intent = this.inferAisleEntryIntent(waypoints, step, aisleId);
    // Rule F: arrival-order queue across both entrances and the give-way pockets; only the head enters.
    this.noteAisleWaiter(agentId, aisleId);
    const first = this.queueHead(aisle), one = aisle.pickers.values().next().value;
    if (this.nav !== undefined && this.nav.shared(aisleId)) {
      if (!this.nav.units.has(agentId)) return no(one ?? first, `aisle busy (${one ?? first})`);
    } else if (aisle.pickers.size > 0 && !this.mayJoin(aisle, intent)) return no(one, `aisle busy (${one})`);
    const taken = this.placeTaken(agentId, aisleId, waypoints, step);
    if (taken) return no(taken, `aisle busy (${taken})`);
    return first === agentId ? null : no(first, `aisle queue (${first})`);
  }

  // Try to reserve an agent's current + next narrow-aisle cell before stepping from (x, z) toward (nx, nz).
  // Corridor and open-floor cells are exempt from discrete cell locking so continuous overtaking uses full width.
  // Inside narrow aisles, continuous car-following in Movement maintains headway, so only cur/next cells are locked.
  tryStepPicker(agentId, x, z, nx, nz, waypoints, step, dt, { hasTrolley = true } = {}) {
    let ws = this.waitState.get(agentId);
    if (!ws) {
      ws = { blockedBy: null, blockedFor: 0, at: -1, reason: "", backoffTimer: 0, x, z, isPicking: false, kind: undefined };
      this.waitState.set(agentId, ws);
    }
    ws.x = x;
    ws.z = z;
    ws.isPicking = false;

    if (ws.negotiate > 0) {
      ws.negotiate -= dt;
      this.recordWait(agentId, x, z, dt, ws.blockedBy, "acknowledging yield");
      return { allowed: false, blockedBy: ws.blockedBy, reason: "acknowledging yield" };
    }
    if (ws.backoffTimer > 0) {
      ws.backoffTimer = Math.max(0, ws.backoffTimer - dt);
      const st = this.ensureStats(agentId);
      st.isBlocked = true;
      st.reason = "yielding (backoff)";
      st.waitTime += dt;
      this.totalWaitTime += dt;
      return { allowed: false, blockedBy: null, reason: "yielding (backoff)" };
    }

    // Picker and trolley are one: whichever is in an aisle first (the trolley when it is pushed) enters it, and the
    // aisle is left when both are out.
    const motion = hasTrolley ? this.motion.states.get(agentId) : undefined, cart = motion && motion.trolley;
    const from = this.classify(x, z);
    let body = this.classify(nx, nz), box = cart ? this.classify(cart.x, cart.z) : body;
    if (cart && this.onlyPasses(agentId, body, waypoints, step)) body = PASSING;
    if (cart && this.onlyPasses(agentId, box, waypoints, step)) box = PASSING;
    const was = motion && motion.prevTrolley ? this.classify(motion.prevTrolley.x, motion.prevTrolley.z) : from;
    const cur = from.kind === "aisle" ? from : was;
    const next = body.kind === "aisle" || box.kind !== "aisle" ? body : box;

    // 1. Check aisle entry & forklift safety rules ONLY when stepping into a narrow picking aisle
    // (corridor/open traffic never prematurely queues on an aisle it is merely passing).
    const checkAisle = next.kind === "aisle" ? next.aisleId : null;
    // Waiting for another aisle now: leave the old queue. Walking along the corridor (next cell not an aisle)
    // keeps the membership; it lapses if the picker stops approaching (queueHead / pruneAisleQueues).
    // So does walking past in front of the last row to an aisle further on.
    if (checkAisle && this.agentQueuedAisle.get(agentId) && this.agentQueuedAisle.get(agentId) !== checkAisle &&
      this.classify(waypoints[step].x, waypoints[step].z).aisleId === checkAisle) {
      this.leaveQueue(agentId);
    }
    const f = this.front(), passing = f !== null && (next.aisleId === f.id || cur.aisleId === f.id) && this.passesFront(agentId, waypoints, step);
    let out = false; // on its way out of the mouth of an aisle it has no place in
    if (checkAisle) {
      // It stands in the mouth without a place (it made room for somebody) and wants to go elsewhere: out of it, always.
      const side = (px) => Math.sign(px - (this.lcX + this.ccX) / 2) + Math.sign(px - (this.ccX + this.rcX) / 2), w = waypoints[step];
      const deep = (px) => Math.min(Math.abs(px - this.lcX), Math.abs(px - this.ccX), Math.abs(px - this.rcX));
      const end = side(x) < 0 ? this.lcX : side(x) > 0 ? this.rcX : this.ccX; // its nearest corridor; what it wants may be across it
      const inIt = cur.aisleId === checkAisle, leaves = inIt && this.classify(w.x, w.z).aisleId !== checkAisle && (side(w.x) === side(x) || (w.x - end) * (x - end) < 0);
      const member = this.getAisle(checkAisle).pickers.has(agentId) || (passing && this.getAisle(checkAisle).through.has(agentId));
      const no = member ? null : leaves ? undefined : this.mayNotEnter(agentId, checkAisle, waypoints, step, hasTrolley, passing);
      out = no === undefined || (no !== null && inIt && deep(nx) <= deep(x));
      if (no && !out) {
        this.recordWait(agentId, x, z, dt, no.blockedBy, no.reason);
        return { allowed: false, blockedBy: no.blockedBy, reason: no.reason };
      }
    }

    // 2. Check narrow aisle trolley cell occupancy (two trolleys NEVER occupy the same 1.5 m aisle cell).
    // Corridor and open cells are exempt so continuous overtaking uses the full floor width.
    let want0 = null, want1 = null;
    // So is the floor in front of the last row, where two find room side by side; the bodies themselves keep apart
    // (movement/routeStep.js keepOff).
    const cells = (at) => at.kind === "aisle" && !this.claimed(at.aisleId) && !(f && at.aisleId === f.id);
    if (hasTrolley && !passing && !out) {
      if (cells(body)) want0 = body.cellKey;
      if (cells(box) && box.cellKey !== want0) {
        if (want0 === null) want0 = box.cellKey;
        else want1 = box.cellKey;
      }

      for (let wi = 0; wi < 2; wi++) {
        const key = wi === 0 ? want0 : want1;
        if (key === null) break;
        const owner = this.cellOwners.get(key);
        if (owner && owner !== agentId) {
          const o = this.motion.states.get(owner), theirs = o && o.trolley;
          // Away from it, or behind somebody who walks on: how close it may come then is seen from the bodies (keepOff).
          if (theirs && ((theirs.x - x) * (nx - x) < 0 || o.vx * Math.sign(nx - x) > WALKS_ON)) { if (wi) want1 = null; else want0 = null; continue; }
          this.recordWait(agentId, x, z, dt, owner, `queued behind ${owner}`);
          return { allowed: false, blockedBy: owner, reason: `queued behind ${owner}` };
        }
      }
    }

    // 3. Commit trolley reservations cleanly (zero-alloc fast path when outside aisles)
    let held = this.agentCells.get(agentId);
    if (want0 !== null || (held && held.size > 0)) {
      if (!held) {
        held = new Set();
        this.agentCells.set(agentId, held);
      }
      if (held.size > 0) {
        for (const oldKey of held) {
          if (oldKey !== want0 && oldKey !== want1) {
            if (this.cellOwners.get(oldKey) === agentId) this.cellOwners.delete(oldKey);
            held.delete(oldKey);
          }
        }
      }
      if (want0 !== null) {
        this.cellOwners.set(want0, agentId);
        held.add(want0);
      }
      if (want1 !== null) {
        this.cellOwners.set(want1, agentId);
        held.add(want1);
      }
    }
    if (hasTrolley && !this.claimed(next.aisleId)) this.agentCurrentCell.set(agentId, next.cellKey);
    else this.agentCurrentCell.delete(agentId);

    // 4. Update aisle membership (enter / exit) using tracked agentAisle so a 1 cm mid-aisle
    // squeeze past AISLE_Z_TOL neither drops the lock early nor leaks membership after exiting.
    const prevTracked = this.agentAisle.get(agentId);
    if (prevTracked && prevTracked.aisleId !== next.aisleId) {
      // Turning in, body or trolley swings back over the edge of the corridor for a step: it has not left.
      const swings = next.kind === "corridor" && Math.min(Math.abs(nx - this.lcX), Math.abs(nx - this.ccX), Math.abs(nx - this.rcX)) > 0.7 &&
        this.classify(waypoints[step].x, waypoints[step].z).aisleId === prevTracked.aisleId;
      // On the open floor in front of the last row, round somebody at work there and back to its own next place in that row:
      // still at work in it, unless a truck waits for the row.
      const round = f && prevTracked.aisleId === f.id && next.kind === "open" && nz > f.line && nz < f.line + 3.5 && nx > this.ccX + 1.6 && nx < this.rcX - 1.6 &&
        waypoints[step].stopIndex >= 0 && this.aisleIdAt(waypoints[step].x, waypoints[step].z) === f.id && !this.getAisle(f.id).forkliftWaiters.size;
      if (!swings && !round && (next.kind === "corridor" || next.kind === "aisle" || Math.abs(nz - prevTracked.cz) > 1.2)) {
        const prevAisle = this.getAisle(prevTracked.aisleId);
        prevAisle.pickers.delete(agentId);
        if (prevAisle.pickers.size === 0) {
          prevAisle.dir = 0;
          prevAisle.mode = "idle";
        }
        this.motion.state(agentId).out = prevTracked;
        this.agentAisle.delete(agentId);
      }
    }
    if (f) {
      const { through } = this.getAisle(f.id);
      if (passing && next.aisleId === f.id) through.add(agentId); else if (through.size) through.delete(agentId);
    }
    if (next.kind === "aisle" && !passing && !out) {
      this.dropClaim(agentId, next.aisleId); // the mouth of another aisle than the one it kept a place in
      this.claims.delete(agentId);
      const aisle = this.getAisle(next.aisleId);
      if (this.agentQueuedAisle.get(agentId) === next.aisleId) this.leaveQueue(agentId); // it is in; a place for the next aisle it keeps
      if (!aisle.pickers.has(agentId)) {
        const intent = this.inferAisleEntryIntent(waypoints, step, next.aisleId);
        if (aisle.pickers.size === 0 && hasTrolley) {
          aisle.dir = this.claimed(next.aisleId) ? 0 : intent.dir;
          aisle.mode = this.claimed(next.aisleId) ? "shared" : intent.mode;
        }
        aisle.pickers.add(agentId);
      }
      this.agentAisle.set(agentId, { aisleId: next.aisleId, cz: next.cz });
    }

    this.clearWait(agentId);
    this.ensureStats(agentId).walkTime += dt;
    return { allowed: true, blockedBy: null, reason: "", cell: next };
  }

  // Hold current cell while stopped to pick at a shelf (releases forward lookahead so followers can pull right up behind).
  holdForPick(agentId, x, z, dt) {
    this.motion.stop(agentId);
    const cur = this.classify(x, z);
    let held = this.agentCells.get(agentId);
    if (!held) {
      held = new Set();
      this.agentCells.set(agentId, held);
    }
    // Body and trolley each stand on a cell.
    const cart = this.motion.state(agentId).trolley, box = cart ? this.classify(cart.x, cart.z) : cur, second = box.kind === "aisle" ? box.cellKey : null;
    for (const key of held) {
      if (key !== cur.cellKey && key !== second) {
        if (this.cellOwners.get(key) === agentId) this.cellOwners.delete(key);
        held.delete(key);
      }
    }
    const claimed = this.claimed(cur.aisleId);
    if (cur.kind === "aisle") {
      if (!claimed) {
        this.cellOwners.set(cur.cellKey, agentId);
        held.add(cur.cellKey);
        if (second && !(this.cellOwners.has(second) && this.cellOwners.get(second) !== agentId)) {
          this.cellOwners.set(second, agentId);
          held.add(second);
        }
      }
      this.getAisle(cur.aisleId).pickers.add(agentId);
      this.agentAisle.set(agentId, { aisleId: cur.aisleId, cz: cur.cz });
    }
    if (claimed) this.agentCurrentCell.delete(agentId);
    else this.agentCurrentCell.set(agentId, cur.cellKey);
    const ws = this.waitState.get(agentId) || { blockedBy: null, blockedFor: 0, at: -1, reason: "", backoffTimer: 0, x, z, isPicking: true, kind: undefined };
    if (ws.blockedBy) this._blockedCount = Math.max(0, this._blockedCount - 1);
    ws.blockedBy = null;
    ws.blockedFor = 0;
    ws.isPicking = true;
    ws.x = x;
    ws.z = z;
    this.waitState.set(agentId, ws);
    const st = this.ensureStats(agentId);
    st.isBlocked = false;
    st.reason = "";
    st.pickTime += dt;
  }

  // Does this picker stand before that truck, or aside for it?
  isHeldBy(agentId, truckId) {
    const s = this.motion.states.get(agentId), w = this.waitState.get(agentId);
    return Boolean((s && s.given && s.given.to === truckId) || (w && w.blockedBy === truckId && w.kind === "motion"));
  }

  // Forklift aisle safety lock: request exclusive access to `aisleId` before entering it.
  // Returns { allowed, blockedBy, reason }.
  requestForkliftAisle(forkliftId, aisleId, x, z, dt) {
    if (!aisleId) return { allowed: true, blockedBy: null, reason: "" };
    const aisle = this.getAisle(aisleId);
    if (aisle.forklift === forkliftId) {
      this.clearWait(forkliftId);
      return { allowed: true, blockedBy: null, reason: "" };
    }
    aisle.forkliftWaiters.add(forkliftId);
    const entering = this.nav !== undefined && this.nav.crew(aisleId)[0]; // let in, its trolley may be inside already
    const leaving = this.stillLeaving(aisleId);
    if (aisle.pickers.size === 0 && aisle.through.size === 0 && !aisle.forklift && !entering && !leaving) {
      aisle.forklift = forkliftId;
      aisle.forkliftWaiters.delete(forkliftId);
      this.clearWait(forkliftId);
      return { allowed: true, blockedBy: null, reason: "" };
    }
    const blocker = aisle.forklift || [...aisle.pickers][0] || [...aisle.through][0] || leaving || entering.id;
    this.recordWait(forkliftId, x, z, dt, blocker, `waiting for ${blocker} to clear aisle`);
    return { allowed: false, blockedBy: blocker, reason: `waiting for ${blocker} to clear aisle` };
  }

  // The truck that keeps a picker out of an aisle: the one in it, or the next that waits for it. Who only walks past in
  // front of the last row need not wait for a truck that is itself kept out by somebody at work there.
  truckFor(aisleId, passing) {
    const a = this.getAisle(aisleId);
    return a.forklift || (passing && a.pickers.size > 0 ? null : a.forkliftWaiters.values().next().value) || null;
  }

  // Would tryStepPicker let this picker step there? For ways round somebody, which may lead through the mouth of an aisle.
  mayStand(agentId, x, z) {
    const id = this.aisleIdAt(x, z), front = this.front();
    if (id === null || (front && id === front.id) || this.agentAisle.get(agentId)?.aisleId === id) return true;
    if (this.closed && this.closed.has(id)) return false;
    const a = this.getAisle(id);
    if (a.forklift || a.forkliftWaiters.size) return false;
    if (this.nav && this.nav.shared(id)) return this.nav.units.has(agentId);
    if (a.pickers.size) return a.pickers.has(agentId);
    return !a.pickerQueue.length || a.pickerQueue[0] === agentId;
  }

  // Who has walked out of it, while the trolley is still between the racks. The picker's id, or null.
  stillLeaving(aisleId) {
    for (const [id, s] of this.motion.states) {
      if (!s.inRow || !s.out || s.out.aisleId !== aisleId || this.now - s.walkedAt >= 1 || !s.trolley) continue;
      const T = s.trolley, off = Math.min(Math.abs(T.z - s.out.cz), Math.abs(T.z - TROLLEY_OFFSET * Math.sin(T.heading) - s.out.cz));
      if (off < 0.75) return id; // not beside the rack end already
    }
    return null;
  }

  // Somebody is in it, or another truck has it: more than a place kept.
  inUse(aisleId, forkliftId) {
    const a = this.aisles.get(aisleId);
    if (!a) return false;
    if ((a.forklift && a.forklift !== forkliftId) || a.through.size > 0 || this.stillLeaving(aisleId)) return true;
    for (const id of a.pickers) if (this.agentAisle.get(id)?.aisleId === aisleId) return true;
    return this.nav !== undefined && this.nav.crew(aisleId).length > 0;
  }

  releaseForkliftAisle(forkliftId, aisleId) {
    if (!aisleId) return;
    const aisle = this.aisles.get(aisleId);
    if (!aisle) return;
    if (aisle.forklift === forkliftId) aisle.forklift = null;
    aisle.forkliftWaiters.delete(forkliftId);
  }

  // Shared-point ordered queues (I/O pickup, packing unload slots, dock door).
  enqueueShared(queueName, agentId) {
    if (!this.queues.has(queueName)) this.queues.set(queueName, []);
    const q = this.queues.get(queueName);
    let pos = q.indexOf(agentId);
    if (pos < 0) {
      q.push(agentId);
      pos = q.length - 1;
    }
    return this.queueIndex(queueName, agentId);
  }

  dequeueShared(queueName, agentId) {
    if (queueName === "packing") { this.tables.delete(agentId); this.waitSlots.delete(agentId); }
    const q = this.queues.get(queueName);
    if (!q) return;
    const idx = q.indexOf(agentId);
    if (idx >= 0) q.splice(idx, 1);
  }

  queueIndex(queueName, agentId) {
    const q = this.queues.get(queueName);
    if (this.packLine && queueName === "packing") {
      return this.tables.get(agentId) ?? this.packTables.length + Math.max(0, this.packLine.indexOf(agentId));
    }
    const i = q ? q.indexOf(agentId) : -1;
    if (queueName !== "packing" || i < 0) return i;
    if (!this.tables.has(agentId)) {
      const before = q.slice(0, i).filter((id) => !this.tables.has(id)).length; // who waits before it
      if (i >= this.packTables.length) return this.packTables.length + before;
      const taken = new Set(this.tables.values()), n = this.packTables.findIndex((_,k) => !taken.has(k) && this.tableOpen(k));
      if (n < 0) return this.packTables.length + before;
      this.tables.set(agentId, n);
    }
    return this.tables.get(agentId);
  }

  // Off-route picker staging zone on the open floor SOUTH of packing tables and EAST of the
  // green pedestrian walkway (connX = zone.x0 - 0.30, east edge ~zone.x0 + 0.30).
  // Two 4-slot bays on a 1.5 m Z pitch, facing west (-X) toward CC. Between them a lane that is clear of the trolleys
  // of both (each reaches 1.62 m from its picker, to either side), wide enough to turn into any bay from it: the picker
  // swings 1.3 m out on the side away from the bay.
  stagingZone() {
    const pts = this.packTables;
    const len = pts ? pts.length : 0;
    if (this._stagingCache && this._stagingCacheTables === pts && this._stagingCacheLen === len) {
      return this._stagingCache;
    }
    let tableMaxZ = this.zone.z1;
    if (len > 0) {
      tableMaxZ = -Infinity;
      for (let i = 0; i < len; i++) {
        const tz = pts[i].z + 1.5;
        if (tz > tableMaxZ) tableMaxZ = tz;
      }
    }
    const southAnchorZ = Math.max(this.zone.z1, tableMaxZ);
    const x0 = this.zone.x0 + 2.0;
    const z0 = southAnchorZ + 1.8;
    const zoneObj = {
      x0: x0 - 1.6,
      x1: x0 + 5.2 + 0.8,
      z0: z0 - 0.9,
      z1: z0 + 3 * 1.5 + 0.9,
      slotX0: x0,
      slotZ0: z0,
      colStep: 5.2,
      rowStep: 1.5,
      laneX: x0 + 2.95,
      laneZ: southAnchorZ + 0.9,
    };
    this._stagingCacheTables = pts;
    this._stagingCacheLen = len;
    this._stagingCache = zoneObj;
    return zoneObj;
  }

  stagingSpot(slotIndex) {
    const stg = this.stagingZone();
    const idx = Math.max(0, slotIndex | 0);
    const col = Math.floor(idx / 4);
    const row = idx % 4;
    return {
      x: stg.slotX0 + col * stg.colStep,
      z: stg.slotZ0 + row * stg.rowStep,
      heading: Math.PI, // Three.js rotation.y = PI faces -X (west toward CC corridor)
      col,
      row,
      laneX: stg.laneX,
      laneZ: stg.laneZ,
    };
  }

  isInStaging(x, z) {
    const stg = this.stagingZone();
    return x >= stg.x0 && x <= stg.x1 && z >= stg.z0 && z <= stg.z1;
  }

  stagingApproachWaypoints(slotIndex) {
    const spot = this.stagingSpot(slotIndex);
    const pts = [{ x: spot.x, z: spot.z, stopIndex: -1 }];
    if (spot.col > 0) {
      pts.push({ x: spot.laneX, z: spot.z, stopIndex: -1 });
      pts.push({ x: spot.laneX, z: spot.laneZ, stopIndex: -1 });
      pts.push({ x: this.ccX, z: spot.laneZ, stopIndex: -1 });
    } else {
      pts.push({ x: this.ccX, z: spot.z, stopIndex: -1 });
    }
    pts.push({ x: this.io.x, z: this.io.z, stopIndex: -1 });
    return pts;
  }

  stagingReturnWaypoints(slotIndex, fromX, fromZ) {
    const spot = this.stagingSpot(slotIndex);
    const pts = [];
    // Clear packing tables by exiting west along the north aisle or between table rows
    const exitZ = fromZ < this.zone.z0 + 0.5 ? Math.min(fromZ, this.io.z) : fromZ;
    const lane = this.rowLane(this.packTables.length - 1);
    if (lane !== null && Math.abs(fromZ - lane) < 0.6 && fromX > this.packTables[0].x - 1.7) {
      pts.push({ x: this.rowEnd(), z: lane, stopIndex: -1 }, { x: this.rowEnd(), z: this.io.z, stopIndex: -1 }, { x: this.io.x, z: this.io.z, stopIndex: -1 });
    } else pts.push({ x: this.io.x, z: exitZ, stopIndex: -1 });
    if (spot.col > 0) {
      pts.push({ x: this.ccX, z: spot.laneZ, stopIndex: -1 });
      pts.push({ x: spot.laneX, z: spot.laneZ, stopIndex: -1 });
      pts.push({ x: spot.laneX, z: spot.z, stopIndex: -1 });
    } else {
      pts.push({ x: this.ccX, z: spot.z, stopIndex: -1 });
    }
    pts.push({ x: spot.x, z: spot.z, stopIndex: -1, bay: true });
    return pts;
  }

  // Visible waiting queue positions for shared zones (agents line up cleanly, never stacked).
  ioQueueSpot(slotIndex) {
    // Neat line south-west of CC-08 along CC corridor
    return {
      x: this.io.x - (slotIndex % 2) * 0.85,
      z: this.io.z + 0.2 + Math.floor(slotIndex / 2) * 1.45,
    };
  }

  // Waiting for a table: places side by side between the central corridor and the tables, trolley first (who pulls it
  // goes in ahead of it: the trolley stands in the same place, not in the corridor), each left the way it was entered, so that nobody has to go before anybody else. Kept until a table is free.
  waitingSlot(agentId) {
    let slot = this.waitSlots.get(agentId);
    if (slot === undefined) {
      const taken = new Set(this.waitSlots.values());
      for (slot = 0; taken.has(slot);) slot++;
      this.waitSlots.set(agentId, slot);
    }
    return this.packingQueueSpot(this.packTables.length + slot);
  }

  // A second row of tables stands 3 m south of the first. Between the two there is room for one trolley, close to the
  // tables it unloads at, beside the people of the first row, and none to turn: in from the central corridor, out at the
  // east end. The z of that lane for a table of the second row, else null.
  rowLane(slotIndex) {
    const table = this.packTables[slotIndex];
    return table && table.z > this.packTables[0].z + 1 ? table.z - ROW_LANE : null;
  }

  // Nobody passes anybody in there: a table is given when no one stands before it or has yet to pass it.
  tableOpen(slotIndex) {
    const lane = this.rowLane(slotIndex);
    if (lane === null) return true;
    const { x } = this.packTables[slotIndex];
    for (const [id, s] of this.motion.states) {
      const T = s.trolley, table = this.tables.get(id);
      if (!T) continue;
      const inside = Math.abs(T.z - lane) < 0.9 && T.x > this.ccX + 1 && T.x < this.rowEnd();
      if ((inside || (table !== undefined && this.rowLane(table) !== null)) && !(inside && T.x > x + 3.4)) return false;
    }
    return true;
  }

  // A waiting place has the trolley first, towards the tables, so it is where none of them stands: south of the one row,
  // as far as the trucks' lane; the ones too many north of it. With a second row the lane between the two stays free,
  // and the last who can be waiting (four of eight, seven with one table) stands at the first table's end, close to the corridor.
  waitSpot(slot) {
    const z = this.packTables[0].z, two = this.rowLane(this.packTables.length - 1) !== null;
    const at = two ? [z - 1.45, z - 2.3, z + 4.08, z] : [z + 1.52, z + 2.33, z + 3.14, z + 3.95, z - 1.45, z - 2.3, z];
    const n = Math.min(slot, at.length - 1);
    // With the take-away line beside the first two (it begins at x 5.65), who came in ahead of the trolley needs the room.
    return { x: this.ccX + (at[n] === z ? 0.78 : this.fixtures && n < 2 ? 1.2 : 1.45), z: at[n] };
  }

  // Whether a picker on its way (not in the middle of making room) stands just south of the tables.
  southOfTables(id) {
    const st = this.motion.state(id), T = st.trolley, P = this.packTables, n = P.length;
    return Boolean(T) && n > 0 && !st.given && T.z > P[n - 1].z + 1 && T.x > P[0].x - 1.8 && T.x < Math.max(P[n - 1].x, P[Math.min(n, 4) - 1].x) + 2.4;
  }

  // Where whoever comes out of there turns into the open floor east of the tables.
  rowEnd() { return Math.max(...this.packTables.map((t) => t.x)) + 3.9; }

  packingQueueSpot(slotIndex) {
    const z = this.zone;
    const table = this.packTables[slotIndex];
    const lane = this.rowLane(slotIndex);
    if (lane !== null) return { x: table.x, z: lane, tableX: table.x, tableZ: table.z, isActiveSlot: true };
    if (table) {
      return { x: table.x, z: table.z - 1.45, tableX: table.x, tableZ: table.z, isActiveSlot: true };
    }
    const slot = slotIndex - this.packTables.length;
    return {
      ...this.waitSpot(slot),
      tableX: this.packTables[0].x, tableZ: this.packTables[0].z, isActiveSlot: false,
    };
  }

  dockQueueSpot(slotIndex) {
    const east = this.bounds ? this.bounds.east : this.rcX + 18;
    const dz = this.doorZs[0] || 0;
    return {
      x: east - 6.0 - slotIndex * 3.4,
      z: dz,
    };
  }

  walk(...args) {
    const prevOvertakes = this.motion.overtakes;
    const res = routeStep(this, ...args);
    if (this.motion.overtakes > prevOvertakes) {
      const cl = this.classify(args[1], args[2]);
      this.overtakesByKind[cl.kind] = (this.overtakesByKind[cl.kind] || 0) + (this.motion.overtakes - prevOvertakes);
    }
    return res;
  }

  // Record wait time & heatmap accumulation when an agent is blocked.
  recordWait(agentId, x, z, dt, blockedBy, reason) {
    let ws = this.waitState.get(agentId);
    if (!ws) {
      ws = { blockedBy: null, blockedFor: 0, at: -1, reason: "", backoffTimer: 0, x, z, isPicking: false, kind: undefined };
      this.waitState.set(agentId, ws);
    }
    const wasBlocked = Boolean(ws.blockedBy);
    ws.blockedBy = blockedBy || "queue";
    ws.kind = "grid";
    if (!wasBlocked) this._blockedCount++;
    ws.blockedFor += dt; ws.at = this.now;
    ws.reason = reason || "waiting";
    ws.x = x;
    ws.z = z;

    const st = this.ensureStats(agentId);
    if (!st.isBlocked && !wasBlocked) {
      st.blockedEvents++;
      this.totalBlockedEvents++;
    }
    st.isBlocked = true;
    st.reason = ws.reason;
    st.waitTime += dt;
    this.totalWaitTime += dt;

    const cell = this.classify(x, z);
    let rec = this.heatmap.get(cell.cellKey);
    if (!rec) {
      rec = { cx: cell.cx, cz: cell.cz, waitSeconds: 0 };
      this.heatmap.set(cell.cellKey, rec);
    }
    rec.waitSeconds += dt;
    this.heatmapVersion++;
  }

  // A stop imposed by the motion kernel (a peer capped the speed to zero), not by a lock or queue. It enters
  // the wait-for graph like any wait, but is booked apart from the lock waits (stats.motionWaitTime), so the
  // blocked-event and wait-time KPIs keep their meaning.
  recordMotionWait(agentId, x, z, dt, blockedBy, reason) {
    let ws = this.waitState.get(agentId);
    if (!ws) {
      ws = { blockedBy: null, blockedFor: 0, at: -1, reason: "", backoffTimer: 0, x, z, isPicking: false, kind: undefined };
      this.waitState.set(agentId, ws);
    }
    if (!ws.blockedBy) this._blockedCount++;
    ws.blockedBy = blockedBy;
    ws.kind = "motion";
    ws.blockedFor += dt; ws.at = this.now;
    ws.reason = reason;
    ws.x = x;
    ws.z = z;
    const st = this.ensureStats(agentId);
    st.motionWaitTime = (st.motionWaitTime || 0) + dt;
    st.reason = reason;
  }

  // Forklift route reservations. A request is granted atomically when the shape overlaps no other
  // forklift's current hold; the holder of a granted route then shrinks it as it drives (setVehicleHold).
  reserveVehicleRoute(id, shape) {
    for (const [other, hold] of this.vehicleHolds) {
      if (other !== id && shapesConflict(shape, hold)) return { ok: false, blockedBy: other };
    }
    this.vehicleHolds.set(id, shape);
    return { ok: true, blockedBy: null };
  }

  setVehicleHold(id, shape) {
    this.vehicleHolds.set(id, shape);
  }

  // A picker whose body and trolley are both outside the aisle it is tracked in gives that aisle up (and the
  // aisle cells it still holds). tryStepPicker keeps the membership while the body is on open floor within
  // 1.2 m of the aisle line (a squeeze past a rack end), and a picker standing aside for a truck only takes
  // yielding steps, which never pass tryStepPicker: without this the truck waits for a picker that has left.
  leaveAisleIfOut(agentId, x, z, trolley) {
    const tracked = this.agentAisle.get(agentId);
    if (!tracked) return false;
    const inIt = (px, pz) => { const c = this.classify(px, pz); return c.kind === "aisle" && c.aisleId === tracked.aisleId; };
    if (inIt(x, z) || (trolley && inIt(trolley.x, trolley.z))) return false;
    const a = this.getAisle(tracked.aisleId);
    a.pickers.delete(agentId);
    if (a.pickers.size === 0) { a.dir = 0; a.mode = "idle"; }
    this.agentAisle.delete(agentId);
    this.motion.state(agentId).out = tracked;
    if (this.nav) this.nav.release(agentId);
    const held = this.agentCells.get(agentId);
    if (held) for (const key of [...held]) { if (this.cellOwners.get(key) === agentId) this.cellOwners.delete(key); held.delete(key); }
    return true;
  }

  requestClear(pickerId, vehicleId) {
    this.motion.state(pickerId).clearFor = { id: vehicleId, until: this.now + CLEAR_SECONDS };
  }

  grantRightOfWay(agentId, overId) {
    const s = this.motion.state(agentId);
    s.row = { id: overId, until: s.clock + ROW_SECONDS };
    this.rightOfWayGrants++;
  }

  clearWait(agentId) {
    const ws = this.waitState.get(agentId);
    if (ws) {
      if (ws.blockedBy) this._blockedCount = Math.max(0, this._blockedCount - 1);
      ws.blockedBy = null;
      ws.blockedFor = 0;
      ws.reason = "";
    }
    const st = this.agentStats.get(agentId);
    if (st) {
      st.isBlocked = false;
      st.reason = "";
    }
  }

  // Deterministic cycle detection & resolution on the wait-for graph.
  // Returns array of agentIds that were instructed to back off this tick.
  detectAndResolveDeadlocks() {
    this.pruneAisleQueues(); // called once per tick by the sim
    if (this._blockedCount < 2) return [];
    const resolved = [];
    const visited = new Set();

    for (const [startId, startWs] of this.waitState) {
      if (!startWs.blockedBy || startWs.backoffTimer > 0 || visited.has(startId)) continue;
      const chain = [];
      const inChain = new Map();
      let cur = startId;

      while (cur) {
        if (inChain.has(cur)) {
          const cycle = chain.slice(inChain.get(cur));
          if (cycle.some(isVehicleId) && this.vehicleCycleBackstop(cycle)) { resolved.push(...cycle); break; }
          cycle.sort((a, b) => agentPriority(a) - agentPriority(b));
          // A walker the motion kernel stopped for another walker gets right of way over it (a lock waiter
          // would only wait again). Forklift-only cycles go to the sim, which owns their routes. Otherwise
          // the lowest-ID agent backs off. A resolution still in force is not repeated.
          const walker = cycle.find((id) => {
            const w = this.waitState.get(id);
            return w.kind === "motion" && !isVehicleId(id) && !isVehicleId(w.blockedBy);
          });
          // A forklift the motion kernel stopped for a picker: the picker clears the forklift's route (a backoff
          // would only freeze the picker where it stands, in the forklift's way).
          const truck = !walker && cycle.find((id) => {
            const w = this.waitState.get(id);
            return isVehicleId(id) && w.kind === "motion" && w.blockedBy && !isVehicleId(w.blockedBy);
          });
          if (truck) {
            const pid = this.waitState.get(truck).blockedBy;
            const st = this.motion.state(pid);
            if (!(st.clearFor && st.clearFor.id === truck && this.now < st.clearFor.until)) {
              this.requestClear(pid, truck);
              this.deadlocksResolved++;
              resolved.push(pid);
            }
          } else if (walker) {
            const w = this.waitState.get(walker);
            const st = this.motion.state(walker);
            if (!(st.row && st.row.id === w.blockedBy && st.clock < st.row.until)) {
              this.grantRightOfWay(walker, w.blockedBy); // one of two on foot goes first: counted there, no deadlock
              resolved.push(walker);
            }
          } else if (cycle.some(isVehicleId) && cycle.some((id) => !isVehicleId(id))) {
            // A picker and a forklift waiting on each other: the picker gives up an aisle it is no longer in
            // (leaveAisleIfOut); room for the truck it makes by itself (movement/routeStep.js makeRoom), which is
            // counted here once per CLEAR_SECONDS (requestClear). Never a backoff that only drops the picker's
            // blocker: that hides the cycle and changes nothing.
            const pid = cycle.find((id) => !isVehicleId(id) && isVehicleId(this.waitState.get(id).blockedBy)) ||
              cycle.find((id) => !isVehicleId(id));
            const fid = isVehicleId(this.waitState.get(pid).blockedBy) ? this.waitState.get(pid).blockedBy : cycle.find(isVehicleId);
            const w = this.waitState.get(pid), st = this.motion.state(pid);
            const left = this.leaveAisleIfOut(pid, w.x, w.z, st.trolley);
            if (left || !(st.clearFor && st.clearFor.id === fid && this.now < st.clearFor.until)) {
              if (!left) this.requestClear(pid, fid);
              this.pickerVehicleYields++;
              this.deadlocksResolved++;
              resolved.push(pid);
            }
          } else {
            const victim = cycle[0];
            if (!(this.waitState.get(victim).backoffTimer > 0)) {
              this.backoffAgent(victim);
              resolved.push(victim);
            }
          }
          break;
        }
        if (visited.has(cur)) break;
        inChain.set(cur, chain.length);
        chain.push(cur);
        const ws = this.waitState.get(cur);
        cur = ws && ws.blockedBy && this.waitState.has(ws.blockedBy) ? ws.blockedBy : null;
      }
      for (const id of chain) visited.add(id);
    }
    for (const [key, c] of this._vehicleCycles) if (c.seen !== this.now) this._vehicleCycles.delete(key);

    return resolved;
  }

  // Backstop for a wait-for cycle that includes a forklift: still standing after VEHICLE_CYCLE_SECONDS, it is
  // broken by the member that joined it last (shortest current wait, blockedFor; ties to the higher ID). A
  // picker backs off by giving up an aisle it has left and clearing the truck's route; a forklift is handed to
  // the sim (vehicleBackoffRequests), which drops its aisle wait and route and re-plans after a pause. Counted per
  // run (vehicleCycleBackoffs). Returns true when it acted.
  vehicleCycleBackstop(cycle) {
    const key = [...cycle].sort().join(">");
    const c = this._vehicleCycles.get(key) || { since: this.now, seen: this.now };
    c.seen = this.now;
    this._vehicleCycles.set(key, c);
    if (this.now - c.since < VEHICLE_CYCLE_SECONDS) return false;
    const last = [...cycle].sort((a, b) => (this.waitState.get(a).blockedFor - this.waitState.get(b).blockedFor) || (a < b ? 1 : -1))[0];
    const prev = this._backoffStreaks.get(key);
    const n = prev && this.now - prev.at <= BACKOFF_STREAK_GAP ? prev.n + 1 : 1;
    this._backoffStreaks.set(key, { n, at: this.now });
    this.maxBackoffStreak = Math.max(this.maxBackoffStreak, n);
    if (isVehicleId(last)) {
      this.vehicleBackoffRequests.push({ id: last, others: cycle.filter((id) => id !== last && isVehicleId(id)), streak: n });
    } else {
      const w = this.waitState.get(last), st = this.motion.state(last);
      this.leaveAisleIfOut(last, w.x, w.z, st.trolley);
      const truck = cycle.find(isVehicleId);
      this.requestClear(last, truck);
      this.backoffAgent(last);
      this.deadlocksResolved--; // backoffAgent counts one; this event is counted once below
      // Waiting did not help: the truck stands in the picker's only way out and makes room.
      if (n > 1) this.vehicleBackoffRequests.push({ id: truck, others: [], streak: n });
    }
    this._vehicleCycles.delete(key);
    this.vehicleCycleBackoffs++;
    this.deadlocksResolved++;
    return true;
  }

  // Deterministically release forward lookahead cells of `agentId` and start a short yield backoff.
  backoffAgent(agentId) {
    const curKey = this.agentCurrentCell.get(agentId);
    const held = this.agentCells.get(agentId);
    if (held) {
      for (const key of [...held]) {
        if (key !== curKey) {
          if (this.cellOwners.get(key) === agentId) this.cellOwners.delete(key);
          held.delete(key);
        }
      }
    }
    const ws = this.waitState.get(agentId);
    if (ws) {
      if (ws.blockedBy) this._blockedCount = Math.max(0, this._blockedCount - 1);
      ws.blockedBy = null;
      ws.backoffTimer = 1.4;
      ws.blockedFor = 0;
    }
    this.deadlocksResolved++;
  }

  // Aggregate fleet congestion KPIs across all pickers.
  getFleetSummary() {
    let walk = 0, pick = 0, wait = 0, blocked = 0, activeBlocked = 0;
    for (const [id, st] of this.agentStats) {
      if (!id.startsWith("P")) continue;
      walk += st.walkTime;
      pick += st.pickTime;
      wait += st.waitTime;
      blocked += st.blockedEvents;
      if (st.isBlocked) activeBlocked++;
    }
    const total = walk + pick + wait;
    return {
      walkTime: walk,
      pickTime: pick,
      waitTime: wait,
      walkPct: total > 0 ? (100 * walk) / total : 0,
      pickPct: total > 0 ? (100 * pick) / total : 0,
      waitPct: total > 0 ? (100 * wait) / total : 0,
      blockedEvents: blocked,
      activeBlocked,
      horns: this.motion.horns,
      clearanceAlerts: this.motion.alerts,
      deadlocksResolved: this.deadlocksResolved,
    };
  }

  // Strict safety & occupancy invariant verifier (called by tests).
  verifyInvariants() {
    // 1. No aisle has both a forklift and a picker at the same time
    for (const [aisleId, a] of this.aisles) {
      if (a.forklift && a.pickers.size > 0) {
        throw new Error(`Safety violation in aisle ${aisleId}: forklift ${a.forklift} with pickers [${[...a.pickers]}]`);
      }
    }
    // 2. Two pickers recorded in the same narrow aisle cell stand apart in it: one is on its way out of it, away from
    // the other (tryStepPicker), or they are not both there
    const seenCurrent = new Map();
    const body = (id) => { const s = this.motion.states.get(id), T = s && s.trolley; return T ? { x: T.x - TROLLEY_OFFSET * Math.cos(T.heading), z: T.z - TROLLEY_OFFSET * Math.sin(T.heading) } : null; };
    for (const [agentId, key] of this.agentCurrentCell) {
      if (!key.startsWith("A:")) continue;
      const a = seenCurrent.has(key) ? body(agentId) : null, b = a && body(seenCurrent.get(key));
      if (seenCurrent.has(key) && !(a && b && Math.hypot(a.x - b.x, a.z - b.z) >= 2 * BODY_RADIUS)) {
        throw new Error(`Cell collision in ${key}: both ${seenCurrent.get(key)} and ${agentId}`);
      }
      seenCurrent.set(key, agentId);
    }
  }
}

module.exports = {
  CELL_SIZE,
  CORRIDOR_HALF_W,
  CORRIDOR_USABLE_HALF_W,
  PERSONAL_RADIUS,
  Cell, // movement/toteGrid.js classifies with it
  MIN_SEPARATION,
  laneBiasFor,
  TrafficGrid,
};
