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

const CELL_SIZE = 1.5;
const CORRIDOR_HALF_W = 1.15;
const CORRIDOR_USABLE_HALF_W = CORRIDOR_HALF_W - 0.28; // 0.87 m usable half-width (half-width minus body radius)
const AISLE_Z_TOL = 0.78;
// A back-off of the same cycle within this long of the previous one continues its streak (two cycle periods
// plus the 20 s stand and margin).
const BACKOFF_STREAK_GAP = 180;
const VEHICLE_CYCLE_SECONDS = 60; // a wait-for cycle with a forklift this old is broken by its newest member
const PERSONAL_RADIUS = 0.55;
const MIN_SEPARATION = 1.18;
const { routeStep } = require("../sim/movement/routeStep");
const { Movement, queueSpot } = require("../sim/movement");
const { shapesConflict } = require("../sim/movement/forkliftTraffic");
// Right of way granted to a walker in a stop cycle (C: long enough to step clear of the peer at 0.35 m/s).
const ROW_SECONDS = 3.0;
// How long a picker keeps clearing a forklift's route after the forklift last asked (C: renewed every tick
// while the forklift stays stopped by it).
const CLEAR_SECONDS = 4.0;
// A refuge claim lapses this long after the picker last renewed it (it renews every tick it stands there).
const REFUGE_CLAIM_SECONDS = 1.0;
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

class TrafficGrid {
  constructor({ supportPoints, T, io, zone, bounds, doorZs }) {
    const lc = supportPoints.find((p) => p.label.startsWith("LC-"));
    const cc = supportPoints.find((p) => p.label.startsWith("CC-"));
    const rc = supportPoints.find((p) => p.label.startsWith("RC-"));
    // Memo caches filled on first use (aisleIdOf, rackClearance.racksForGrid); declared so the grid keeps its
    // hidden class when they appear.
    this._aisleIds = undefined;
    this._derivedRacks = undefined;
    this.lcX = T.x(lc.x);
    this.ccX = T.x(cc.x);
    this.rcX = T.x(rc.x);
    this.aisleZs = supportPoints
      .filter((p) => p.label.startsWith("LC-"))
      .map((p) => T.z(p.y))
      .sort((a, b) => a - b);
    const rcZs = supportPoints
      .filter((p) => p.label.startsWith("RC-"))
      .map((p) => T.z(p.y))
      .sort((a, b) => a - b);
    this.leftAisleZs = this.aisleZs;
    this.rightAisleZs = rcZs.length ? rcZs : this.aisleZs;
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
    this.tables = new Map();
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
        pickers: new Set(),
        pickerQueue: [],
        dir: 0,
        mode: "idle",
        forklift: null,
        forkliftWaiters: new Set(),
        refuge: null, // { id, until }: a picker stands in this aisle's mouth while a forklift passes (routeStep)
      });
    }
    return this.aisles.get(aisleId);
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

    if (
      Math.abs(x - this.lcX) <= CORRIDOR_HALF_W ||
      Math.abs(x - this.ccX) <= CORRIDOR_HALF_W ||
      Math.abs(x - this.rcX) <= CORRIDOR_HALF_W
    ) {
      return { kind: "corridor", aisleId: null, cellKey: `C:${gx}:${gz}`, gx, gz, cx: gx * CELL_SIZE, cz: gz * CELL_SIZE };
    }

    const code = this.aisleCode(x, z);
    if (code >= 0) {
      const aisleId = this.aisleIdOf(code);
      return { kind: "aisle", aisleId, cellKey: `A:${aisleId}:${gx}`, gx, gz, cx: gx * CELL_SIZE, cz: this.aisleZs[code >> 1] };
    }

    return { kind: "open", aisleId: null, cellKey: `O:${gx}:${gz}`, gx, gz, cx: gx * CELL_SIZE, cz: gz * CELL_SIZE };
  }

  // The aisle under (x, z) as a number, without allocating: 2 * index into aisleZs, plus 1 for the right
  // block; -1 in a corridor or on open floor. classify() and aisleIdAt() both decide through this.
  aisleCode(x, z) {
    if (
      Math.abs(x - this.lcX) <= CORRIDOR_HALF_W ||
      Math.abs(x - this.ccX) <= CORRIDOR_HALF_W ||
      Math.abs(x - this.rcX) <= CORRIDOR_HALF_W
    ) return -1;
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
    return bestDz <= AISLE_Z_TOL ? nearestIdx * 2 + (inLeft ? 0 : 1) : -1;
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
  inferAisleEntryIntent(waypoints, step, aisleId, curX, nx) {
    const dir = nx >= curX ? 1 : -1;
    if (!waypoints || step >= waypoints.length) return { mode: "uturn", dir };
    const isLeft = aisleId.startsWith("L:");
    const minX = isLeft ? this.lcX + CORRIDOR_HALF_W : this.ccX + CORRIDOR_HALF_W;
    const maxX = isLeft ? this.ccX - CORRIDOR_HALF_W : this.rcX - CORRIDOR_HALF_W;
    const midX = (minX + maxX) / 2;
    const entrySide = dir > 0 ? -1 : 1; // moving +X enters from west (-1); moving -X enters from east (+1)

    let prevX = curX;
    for (let i = step; i < waypoints.length; i++) {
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
    this._removeFromQueuedAisle(agentId);
    if (this.nav) this.nav.release(agentId);
    for (const a of this.aisles.values()) {
      a.pickers.delete(agentId);
      const qi = a.pickerQueue.indexOf(agentId);
      if (qi >= 0) a.pickerQueue.splice(qi, 1);
      if (a.pickers.size === 0) {
        a.dir = 0;
        a.mode = "idle";
      }
    }
  }

  // Release all cell & aisle locks held by an agent (e.g. on wave completion or reset).
  releaseAgent(agentId) {
    this.tables.delete(agentId);
    if (this.packLine && this.packLine.includes(agentId)) this.packLine.splice(this.packLine.indexOf(agentId), 1);
    this.motion.states.delete(agentId);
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
    this._removeFromQueuedAisle(agentId);
    for (const a of this.aisles.values()) {
      a.pickers.delete(agentId);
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

  _removeFromQueuedAisle(agentId) {
    const prevAid = this.agentQueuedAisle.get(agentId);
    if (!prevAid) return;
    const a = this.aisles.get(prevAid);
    if (a && a.pickerQueue.length) {
      const qi = a.pickerQueue.indexOf(agentId);
      if (qi >= 0) a.pickerQueue.splice(qi, 1);
    }
    this.agentQueuedAisle.delete(agentId);
    this.queueSeen.delete(agentId);
  }

  // Aisle entry fairness (rule F, docs/movement-behaviour.md). Every picker waiting for an aisle, at its
  // mouth (tryStepPicker) or in a rack-end pocket (routeStep give-way), is in that aisle's pickerQueue in
  // arrival order. It stays a member while it keeps waiting for or walking to that aisle (noteAisleWaiter /
  // touchAisleWaiter every tick); a member not seen for QUEUE_GRACE seconds has gone elsewhere and lapses.
  // Only the head of the queue may enter, whether into an empty aisle or behind a same-direction platoon,
  // so a waiter is never overtaken by a later arrival.
  noteAisleWaiter(agentId, aisleId) {
    if (this.agentQueuedAisle.get(agentId) !== aisleId) {
      this._removeFromQueuedAisle(agentId);
      this.getAisle(aisleId).pickerQueue.push(agentId);
      this.agentQueuedAisle.set(agentId, aisleId);
    }
    this.queueSeen.set(agentId, this.now);
  }

  touchAisleWaiter(agentId, aisleId) {
    if (aisleId && this.agentQueuedAisle.get(agentId) === aisleId) this.queueSeen.set(agentId, this.now);
  }

  // Head of an aisle's queue after dropping members that lapsed.
  queueHead(aisle) {
    const q = aisle.pickerQueue;
    while (q.length && !(this.now - (this.queueSeen.get(q[0]) ?? -Infinity) <= QUEUE_GRACE)) {
      const id = q.shift();
      this.agentQueuedAisle.delete(id);
      this.queueSeen.delete(id);
    }
    return q.length ? q[0] : null;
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

  // Try to reserve an agent's current + next narrow-aisle cell before stepping from (x, z) toward (nx, nz).
  // Corridor and open-floor cells are exempt from discrete cell locking so continuous overtaking uses full width.
  // Inside narrow aisles, continuous car-following in Movement maintains headway, so only cur/next cells are locked.
  tryStepPicker(agentId, x, z, nx, nz, waypoints, step, dt, { hasTrolley = true } = {}) {
    let ws = this.waitState.get(agentId);
    if (!ws) {
      ws = { blockedBy: null, blockedFor: 0, reason: "", backoffTimer: 0, x, z, isPicking: false, kind: undefined };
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

    const cur = this.classify(x, z);
    const next = this.classify(nx, nz);

    // 1. Check aisle entry & forklift safety rules ONLY when stepping into a narrow picking aisle
    // (corridor/open traffic never prematurely queues on an aisle it is merely passing).
    const checkAisle = next.kind === "aisle" ? next.aisleId : null;
    // Waiting for another aisle now: leave the old queue. Walking along the corridor (next cell not an aisle)
    // keeps the membership; it lapses if the picker stops approaching (queueHead / pruneAisleQueues).
    if (checkAisle && this.agentQueuedAisle.get(agentId) && this.agentQueuedAisle.get(agentId) !== checkAisle) {
      this._removeFromQueuedAisle(agentId);
    }
    if (checkAisle) {
      const aisle = this.getAisle(checkAisle);
      const alreadyIn = aisle.pickers.has(agentId);
      const meeting = this.nav !== undefined && this.nav.shared(checkAisle);
      if (this.closed && !alreadyIn && this.closed.has(checkAisle)) {
        this.recordWait(agentId, x, z, dt, null, "aisle closed");
        return { allowed: false, blockedBy: null, reason: "aisle closed" };
      }
      // A picker standing in the mouth as a refuge from a forklift: wait until it has stepped out again.
      const refuge = !alreadyIn && this.activeRefuge(aisle);
      if (refuge && refuge.id !== agentId) {
        this.recordWait(agentId, x, z, dt, refuge.id, `refuge of ${refuge.id} in aisle mouth`);
        return { allowed: false, blockedBy: refuge.id, reason: `refuge of ${refuge.id} in aisle mouth` };
      }
      // Strict safety rule: never enter an aisle with an active or waiting forklift (even on foot!)
      if (!alreadyIn && (aisle.forklift || aisle.forkliftWaiters.size > 0)) {
        const blocker = aisle.forklift || aisle.forkliftWaiters.values().next().value;
        this.recordWait(agentId, x, z, dt, blocker, `forklift ${blocker} in aisle`);
        return { allowed: false, blockedBy: blocker, reason: `forklift ${blocker} in aisle` };
      }
      if (!alreadyIn && hasTrolley) {
        const intent = this.inferAisleEntryIntent(waypoints, step, checkAisle, x, nx);
        // Rule F: arrival-order queue across both entrances and the give-way pockets; only the head enters.
        this.noteAisleWaiter(agentId, checkAisle);
        const firstInQueue = this.queueHead(aisle);
        if (meeting) {
          if (!this.nav.units.has(agentId)) {
            const blocker = aisle.pickers.values().next().value ?? firstInQueue;
            this.recordWait(agentId, x, z, dt, blocker, `aisle busy (${blocker})`);
            return { allowed: false, blockedBy: blocker, reason: `aisle busy (${blocker})` };
          }
        } else if (aisle.pickers.size > 0) {
          const canFollow = aisle.mode === "traverse" && intent.mode === "traverse" && aisle.dir === intent.dir;
          if (!canFollow) {
            const blocker = aisle.pickers.values().next().value;
            this.recordWait(agentId, x, z, dt, blocker, `aisle busy (${blocker})`);
            return { allowed: false, blockedBy: blocker, reason: `aisle busy (${blocker})` };
          }
        }
        if (firstInQueue !== agentId) {
          this.recordWait(agentId, x, z, dt, firstInQueue, `aisle queue (${firstInQueue})`);
          return { allowed: false, blockedBy: firstInQueue, reason: `aisle queue (${firstInQueue})` };
        }
      }
    }

    // 2. Check narrow aisle trolley cell occupancy (two trolleys NEVER occupy the same 1.5 m aisle cell;
    // a foot-only picker squeezing past a parked trolley skips trolley-cell lock).
    // Corridor and open cells are exempt so continuous overtaking uses the full floor width.
    let want0 = null, want1 = null;
    if (hasTrolley) {
      if (cur.kind === "aisle" && !this.claimed(cur.aisleId)) want0 = cur.cellKey;
      if (next.kind === "aisle" && next.cellKey !== want0 && !this.claimed(next.aisleId)) {
        if (want0 === null) want0 = next.cellKey;
        else want1 = next.cellKey;
      }

      for (let wi = 0; wi < 2; wi++) {
        const key = wi === 0 ? want0 : want1;
        if (key === null) break;
        const owner = this.cellOwners.get(key);
        if (owner && owner !== agentId) {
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
      if (next.kind === "corridor" || next.kind === "aisle" || Math.abs(nz - prevTracked.cz) > 1.2) {
        const prevAisle = this.getAisle(prevTracked.aisleId);
        prevAisle.pickers.delete(agentId);
        if (prevAisle.pickers.size === 0) {
          prevAisle.dir = 0;
          prevAisle.mode = "idle";
        }
        this.agentAisle.delete(agentId);
      }
    }
    if (next.kind === "aisle") {
      const aisle = this.getAisle(next.aisleId);
      this._removeFromQueuedAisle(agentId);
      if (!aisle.pickers.has(agentId)) {
        const intent = this.inferAisleEntryIntent(waypoints, step, next.aisleId, x, nx);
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
    if (held.size > 0 && !(held.size === 1 && held.has(cur.cellKey))) {
      for (const key of held) {
        if (key !== cur.cellKey) {
          if (this.cellOwners.get(key) === agentId) this.cellOwners.delete(key);
          held.delete(key);
        }
      }
    }
    const claimed = this.claimed(cur.aisleId);
    if (cur.kind === "aisle") {
      if (!claimed) {
        this.cellOwners.set(cur.cellKey, agentId);
        held.add(cur.cellKey);
      }
      this.getAisle(cur.aisleId).pickers.add(agentId);
      this.agentAisle.set(agentId, { aisleId: cur.aisleId, cz: cur.cz });
    }
    if (claimed) this.agentCurrentCell.delete(agentId);
    else this.agentCurrentCell.set(agentId, cur.cellKey);
    const ws = this.waitState.get(agentId) || { blockedBy: null, blockedFor: 0, reason: "", backoffTimer: 0, x, z, isPicking: true, kind: undefined };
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
    const refuge = this.activeRefuge(aisle);
    const entering = this.nav !== undefined && this.nav.crew(aisleId)[0]; // let in, its trolley may be inside already
    if (aisle.pickers.size === 0 && !aisle.forklift && !refuge && !entering) {
      aisle.forklift = forkliftId;
      aisle.forkliftWaiters.delete(forkliftId);
      this.clearWait(forkliftId);
      return { allowed: true, blockedBy: null, reason: "" };
    }
    const blocker = aisle.forklift || [...aisle.pickers][0] || (refuge || entering).id;
    this.recordWait(forkliftId, x, z, dt, blocker, `waiting for ${blocker} to clear aisle`);
    return { allowed: false, blockedBy: blocker, reason: `waiting for ${blocker} to clear aisle` };
  }

  // A picker standing in an aisle's mouth as a refuge from a forklift (claim renewed every tick it stays).
  activeRefuge(aisle) {
    return aisle.refuge && this.now < aisle.refuge.until ? aisle.refuge : null;
  }

  claimRefuge(aisleId, pickerId) {
    this.getAisle(aisleId).refuge = { id: pickerId, until: this.now + REFUGE_CLAIM_SECONDS };
  }

  releaseRefuge(aisleId, pickerId) {
    const a = this.aisles.get(aisleId);
    if (a && a.refuge && a.refuge.id === pickerId) a.refuge = null;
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
    if (queueName === "packing") this.tables.delete(agentId);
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
    if (queueName !== "packing" || i < 0 || i >= this.packTables.length) return i;
    if (!this.tables.has(agentId)) {
      const taken = new Set(this.tables.values());
      this.tables.set(agentId, this.packTables.findIndex((_,n) => !taken.has(n)));
    }
    return this.tables.get(agentId);
  }

  // Off-route picker staging zone on the open floor SOUTH of packing tables and EAST of the
  // green pedestrian walkway (connX = zone.x0 - 0.30, east edge ~zone.x0 + 0.30).
  // Two 4-slot bays on a 1.5 m Z pitch (3.0 m X pitch between bay columns), facing west (-X) toward CC.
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
      x1: x0 + 3.0 + 0.8,
      z0: z0 - 0.9,
      z1: z0 + 3 * 1.5 + 0.9,
      slotX0: x0,
      slotZ0: z0,
      colStep: 3.0,
      rowStep: 1.5,
      laneX: x0 + 1.15,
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
    const exitZ = fromZ < this.zone.z0 + 0.5 ? Math.min(fromZ, this.io.z + 1.2) : fromZ;
    pts.push({ x: this.io.x, z: exitZ, stopIndex: -1 });
    if (spot.col > 0) {
      pts.push({ x: this.ccX, z: spot.laneZ, stopIndex: -1 });
      pts.push({ x: spot.laneX, z: spot.laneZ, stopIndex: -1 });
      pts.push({ x: spot.laneX, z: spot.z, stopIndex: -1 });
    } else {
      pts.push({ x: this.ccX, z: spot.z, stopIndex: -1 });
    }
    pts.push({ x: spot.x, z: spot.z, stopIndex: -1 });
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

  packingQueueSpot(slotIndex) {
    const z = this.zone;
    const table = this.packTables[slotIndex];
    if (table) {
      return { x: table.x, z: table.z - 1.75, tableX: table.x, tableZ: table.z, isActiveSlot: true };
    }
    const offset = queueSpot(slotIndex - this.packTables.length);
    return {
      x: z.x0 + 1.2 + offset.x, z: z.z0 - 2.6 + offset.z,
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
      ws = { blockedBy: null, blockedFor: 0, reason: "", backoffTimer: 0, x, z, isPicking: false, kind: undefined };
      this.waitState.set(agentId, ws);
    }
    const wasBlocked = Boolean(ws.blockedBy);
    ws.blockedBy = blockedBy || "queue";
    ws.kind = "grid";
    if (!wasBlocked) this._blockedCount++;
    ws.blockedFor += dt;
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
      ws = { blockedBy: null, blockedFor: 0, reason: "", backoffTimer: 0, x, z, isPicking: false, kind: undefined };
      this.waitState.set(agentId, ws);
    }
    if (!ws.blockedBy) this._blockedCount++;
    ws.blockedBy = blockedBy;
    ws.kind = "motion";
    ws.blockedFor += dt;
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

  // A forklift stopped by a standing picker asks it to clear the forklift's route (routeStep refuge).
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
              this.grantRightOfWay(walker, w.blockedBy);
              this.deadlocksResolved++;
              resolved.push(walker);
            }
          } else if (cycle.some(isVehicleId) && cycle.some((id) => !isVehicleId(id))) {
            // A picker and a forklift waiting on each other: the picker yields. It gives up an aisle it is no
            // longer in (leaveAisleIfOut) and clears the truck's route (requestClear: it steps aside or takes
            // a refuge as for a truck working its aisle), then resumes. Never a backoff that only drops the
            // picker's blocker: that hides the cycle and changes nothing.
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
            this.backoffAgent(victim);
            resolved.push(victim);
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
    // 2. Every agent's current narrow aisle cell is owned exclusively by that agent
    const seenCurrent = new Map();
    for (const [agentId, key] of this.agentCurrentCell) {
      if (!key.startsWith("A:")) continue;
      if (seenCurrent.has(key)) {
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
  MIN_SEPARATION,
  laneBiasFor,
  TrafficGrid,
};
