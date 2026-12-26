// Forklifts: routes and aisle locks, back-off and retreat, driving, putaway and replenishment jobs, battery.
// Methods of WarehouseSim, moved verbatim from WarehouseSim.js (roadmap step 5.5) and attached to its prototype there
// (subsystems/shared.js attachMethods). They run with `this` = the simulator; this class is never instantiated.
const { RECEIPT_BATCH_SIZE, needsReceipt, replenish, batchReplenishTasks } = require("../../footwear/inventory");
const { DEVICE_TYPES } = require("../constants");
const { ruled } = require("../planning/workRules");
const { advanceVehicle } = require("../movement/vehicles");
const { startVisit, stepVisit } = require("../rackLift");
const { simPeer } = require("../movement");
const { corridorAhead, routeShape, shapesConflict, aislesAt, aislesShut, aislesAhead, endHeading, pointAlong, worldHeading, STOP_SHORT, PIVOT_R, ROUTE_R } = require("../movement/forkliftTraffic");

// A forklift stopped this long by pickers asks the one stopping it to clear the route (C: about one reaction time
// plus the picker's acknowledgement pause, so a picker merely walking past is not diverted).
const FORKLIFT_CLEAR_AFTER = 1.0;
const FORKLIFT_BACKOFF_SECONDS = 20; // C: pause of a forklift backed off by the wait-cycle backstop
const RETREAT_MIN_M = 3.0; // C: a retreat point at least a truck length (2.5 m) plus margin from where it stands
const REVERSE_STREAK = 3; // back-offs of one cycle in a row before a truck reverses; two is the most any checked run needs
const REVERSE_M = 4.0; // C: enough for both turn discs in rows 2.4 m apart (2 x 1.96 m + gap)
const REVERSE_SPEED = 0.5; // C: m/s, a truck backing up beside another
const PEOPLE_WAIT = 15; // C: s a truck stands before people who have nowhere to go; then it backs up and lets them pass
const SHUT_WAIT = 5; // s, C: and before somebody it does not let out of an aisle
const PEOPLE_BACK_M = 2.0; // m, C; each time again before the same people that much further
const AGAIN_SEC = 90; // s, C
const NEAR_ENOUGH = 0.25; // m, C
const HOLD_FROM = 6; // m, C
const BRAKES = 0.6; // m/s2, a little under what the kernel brakes a truck with
const PEOPLE_PAUSE = 8; // s, C: and stands there
const TRAIL_POINTS = 6; // path points each forklift remembers for a retreat
const ASK_FROM = 8; // m, C: before the corridor it asks for the aisles beyond
const EXIT_ROOM = 3.2; // m before the aisle: whoever is in it comes out with the trolley and turns off in the corridor
const FORKLIFT_DRIVE = new Set(["to_pickup", "to_drop", "to_charger", "to_home"]);

class ForkliftMethods {
  // Aisle locks follow the body (movement/forkliftTraffic.js): keep every aisle the body is in and every
  // aisle the look-ahead `ahead` (aisleId -> path distance) still needs; release the rest, and drop a waiter
  // registration for an aisle the forklift no longer waits for, so it does not shut pickers out for nothing.
  syncForkliftLocks(fl, ahead = null) {
    const T = this.traffic;
    const body = aislesShut(T, fl.x, fl.z, aislesAt(T, fl.x, fl.z, worldHeading(fl)));
    for (const aid of [...fl.lockedAisles]) {
      if (body.has(aid) || (ahead && ahead.has(aid))) continue;
      T.releaseForkliftAisle(fl.id, aid);
      fl.lockedAisles.delete(aid);
    }
    for (const [aid, a] of T.aisles) {
      if (aid !== fl.waitingAisle && !fl.asked.has(aid) && a.forkliftWaiters.has(fl.id)) a.forkliftWaiters.delete(fl.id);
    }
  }

  // Route from (fromX, fromZ) to (toX, toZ) along a vehicle trunk: the central corridor (I/O x) or the east
  // highway. `alternate` swaps the trunk, `otherLane` the lane that crosses between the two (aroundPackers).
  buildForkliftPath(fromX, fromZ, toX, toZ, alternate = false, otherLane = false) {
    const hwyX = this.anchors.eastHighwayX;
    const pts = [];
    // Route via east highway / central corridor so vehicles travel cleanly along lanes
    let viaX = Math.abs(fromX - this.io.x) < Math.abs(fromX - hwyX) && toX < this.io.x + 8
      ? this.io.x
      : (fromX > this.io.x + 12 || toX > this.io.x + 12 ? hwyX : this.io.x);
    if (alternate) viaX = viaX === hwyX ? this.io.x : hwyX;
    // Along the row it is in: straight there.
    if (Math.abs(fromZ - toZ) < 0.05) return this.aroundPackers(fromX, fromZ, [{ x: toX, z: toZ }], otherLane);
    pts.push({ x: viaX, z: fromZ });
    pts.push({ x: viaX, z: toZ });
    pts.push({ x: toX, z: toZ });
    return this.aroundPackers(fromX, fromZ, pts, otherLane);
  }

  // Every way there, the usual one first, then by length: the others are tried only when a parked or waiting forklift
  // blocks the first. via: a corner it drives to before.
  forkliftWays(from, to, via = null) {
    const ways = [];
    for (const alternate of [false, true]) for (const otherLane of [false, true]) {
      const path = (via ? [via] : []).concat(this.buildForkliftPath(from.x, from.z, to.x, to.z, alternate, otherLane));
      if (!ways.some((w) => w.path.length === path.length && w.path.every((q, i) => q.x === path[i].x && q.z === path[i].z))) ways.push({ path, m: path.reduce((m, q, i) => m + Math.hypot(q.x - (i ? path[i - 1] : from).x, q.z - (i ? path[i - 1] : from).z), 0) });
    }
    return [ways[0], ...ways.slice(1).sort((a, b) => a.m - b.m)].map((w) => w.path);
  }

  setForkliftRoute(fl, toX, toZ) {
    // A forklift redirected while driving (new work on the way home) keeps its current leg to the next
    // corner, where it slows to turn anyway: a route from where it is now would ask it to turn at speed.
    const st = this.traffic.motion.states.get(fl.id);
    const moving = st && Math.hypot(st.vx, st.vz) > 0.05 && fl.path && fl.pathIdx < fl.path.length;
    let via = moving ? fl.path[fl.pathIdx] : null;
    // Unless the new way goes back from there: then only as far as it takes to stop.
    if (via) {
      const dx = via.x - fl.x, dz = via.z - fl.z, d = Math.hypot(dx, dz), stop = (st.vx * st.vx + st.vz * st.vz) / (2 * BRAKES) + 0.3;
      const [next] = this.buildForkliftPath(via.x, via.z, toX, toZ, false).filter((q) => Math.hypot(q.x - via.x, q.z - via.z) > 0.1);
      if (next && d > stop && (next.x - via.x) * dx + (next.z - via.z) * dz < -0.7 * d * Math.hypot(next.x - via.x, next.z - via.z)) via = { x: fl.x + dx / d * stop, z: fl.z + dz / d * stop };
    }
    const from = via || fl;
    fl.pathOptions = this.forkliftWays(from, { x: toX, z: toZ }, via);
    fl.path = fl.pathOptions[0];
    fl.pathIdx = 0;
    fl.routeGranted = false;
    fl.routeAisles = new Set();
    fl.holdWait = null;
    fl.intentAisles = new Set(); fl.asked = new Set(); fl.waitSince = null;
    fl.routeVia = via; // dropped once the truck comes to rest without a granted route (driveForklift)
    fl.routeTo = { x: toX, z: toZ };
    fl.retreat = null; // a new route ends a retreat
    fl.reversing = undefined;
  }

  // One tick of forklift travel along fl.path (step 2.5a). Returns true on arrival at the end of the path.
  // 1. Reserve the whole route to the next stop before leaving (forklift against forklift). Blocked by a
  //    parked forklift, try the other trunk; otherwise wait where it stands.
  // 2. Hold the lock of every aisle the body will enter within the look-ahead; when a lock is refused,
  //    stop STOP_SHORT before the first pose that would enter that aisle (and stay registered as its waiter,
  //    which closes the aisle to new pickers).
  // 3. Drive one kernel step; a stop forced by a peer is recorded as a motion wait naming that peer.
  // Wait-cycle backstop (TrafficGrid.vehicleCycleBackstop): the forklift gives up its aisle wait and route,
  // stands for FORKLIFT_BACKOFF_SECONDS holding only its footprint (no aisle waiter, so pickers may pass and
  // enter), then plans its route again from where it stands.
  // Against another forklift the truck backs off by retreating (retreatForklift): standing and asking for the same
  // route from the same place only meets the same refusal (study F0 seed 11035: 161 back-offs, no progress).
  backOffForklift(id, others = [], streak = 0, away = false) { // away: not to stay where it is
    const fl = this.forklifts.find((f) => f.id === id);
    if (!fl) return;
    for (const a of this.traffic.aisles.values()) a.forkliftWaiters.delete(fl.id);
    fl.waitingAisle = null; fl.holdWait = null;
    fl.routeGranted = false; fl.routeAisles = new Set(); fl.intentAisles = new Set(); fl.asked = new Set(); fl.waitSince = null;
    this.traffic.clearWait(fl.id);
    fl.reversing = undefined;
    if (others.length && streak >= REVERSE_STREAK && this.reverseForklift(fl)) return;
    // People alone: it backs up out of their way, as far as there is room.
    if (!others.length) for (const by of [REVERSE_M, 3, PEOPLE_BACK_M]) if (this.reverseForklift(fl, by, PEOPLE_PAUSE)) return;
    if ((others.length || away) && this.retreatForklift(fl)) return;
    // Backed off again while retreating: the stand re-plans to the job stop, not to the retreat point.
    if (fl.retreat) { fl.routeTo = { ...fl.retreat.resume }; fl.retreat = null; }
    fl.backoffUntil = this.simTime + FORKLIFT_BACKOFF_SECONDS;
  }

  // Retreat of a forklift backed off in a cycle with another forklift: back along its own trail (the path points
  // it last reached, newest first) to the nearest one at least RETREAT_MIN_M away, else an older one, else home
  // by either trunk; the first of these options its route reservation grants is driven. On arrival it plans its
  // job route again from there (fl.retreat.resume). The other truck, the earlier waiter, keeps its place.
  retreatForklift(fl) {
    if (!fl.routeTo) return false;
    const trail = fl.trail || [];
    const opts = [];
    for (let k = trail.length - 1; k >= 0; k--) {
      if (Math.hypot(trail[k].x - fl.x, trail[k].z - fl.z) < RETREAT_MIN_M) continue;
      const back = trail.slice(k).reverse().filter((q) => Math.hypot(q.x - fl.x, q.z - fl.z) > 0.5);
      if (back.length) opts.push(back.map((q) => ({ x: q.x, z: q.z })));
    }
    const home = this.anchors.chargerSlots[fl.index % this.anchors.chargerSlots.length];
    if (Math.hypot(home.x - fl.x, home.z - fl.z) >= RETREAT_MIN_M) {
      opts.push(...this.forkliftWays(fl, home));
    }
    if (!opts.length) return false;
    this.keepJobStop(fl);
    fl.path = opts[0]; fl.pathOptions = opts; fl.pathIdx = 0; fl.routeVia = null;
    const end = opts[0][opts[0].length - 1];
    fl.routeTo = { x: end.x, z: end.z };
    this.forkliftRetreats++;
    return true;
  }

  // A truck backed off again while retreating keeps the job stop it set out for, not the retreat point.
  keepJobStop(fl) {
    fl.retreat = { resume: fl.retreat ? { ...fl.retreat.resume } : { x: fl.routeTo.x, z: fl.routeTo.z } };
  }

  // Two trucks side by side in neighbouring aisle mouths can both be unable to turn: each stands in the other's turn
  // disc, so every retreat, which starts with a turn, is refused for ever. This one backs straight out the way it came
  // in, which needs no more room than its body, and plans its job route again from there. Only along the leg it last
  // drove (known floor), and only when route and aisles behind it are free now.
  reverseForklift(fl, by = REVERSE_M, pause = 0) {
    const T = this.traffic, h = worldHeading(fl), c = Math.cos(h), s = Math.sin(h);
    const from = fl.trail && fl.trail[fl.trail.length - 1];
    if (!fl.routeTo) return false;
    const back = from ? (fl.x - from.x) * c + (fl.z - from.z) * s : 0, side = from ? Math.abs((fl.z - from.z) * c - (fl.x - from.x) * s) : 0;
    if (back < by || side > 0.3) { // or along a corridor
      const z = fl.z - by * s;
      if (Math.abs(s) < 0.97 || Math.min(Math.abs(fl.x - T.lcX), Math.abs(fl.x - T.ccX), Math.abs(fl.x - T.rcX)) > 0.4 || z < T.aisleZs[0] || z > T.aisleZs[T.aisleZs.length - 1]) return false;
    }
    const goal = { x: fl.x - by * c, z: fl.z - by * s, pause }, enters = new Set();
    for (let d = 0; d <= by; d += 0.5) aislesAt(T, fl.x - d * c, fl.z - d * s, h, enters);
    for (const o of this.forklifts) {
      if (o !== fl && [...enters].some((a) => o.lockedAisles.has(a) || o.routeAisles.has(a) || o.waitingAisle === a)) return false;
    }
    if (!T.reserveVehicleRoute(fl.id, this.reverseShape(fl, goal)).ok) return false;
    for (const a of enters) {
      if (fl.lockedAisles.has(a)) continue;
      const res = T.requestForkliftAisle(fl.id, a, fl.x, fl.z, 0);
      if (res.allowed) { fl.lockedAisles.add(a); continue; }
      T.getAisle(a).forkliftWaiters.delete(fl.id);
      T.clearWait(fl.id);
      this.syncForkliftLocks(fl);
      T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, h, [], 0));
      return false;
    }
    this.keepJobStop(fl);
    fl.reversing = goal;
    fl.path = [goal]; fl.pathOptions = null; fl.pathIdx = 0; fl.routeVia = null;
    fl.routeTo = { ...goal };
    fl.routeGranted = true; fl.routeAisles = enters;
    this.forkliftRetreats++;
    return true;
  }

  // The body where it is, where it will be, and the strip between.
  reverseShape(fl, goal) {
    const h = worldHeading(fl);
    return [...routeShape(fl.x, fl.z, h, [], 0), ...routeShape(goal.x, goal.z, h, [], 0), { ax: fl.x, az: fl.z, bx: goal.x, bz: goal.z, r: ROUTE_R }];
  }

  // One tick of reversing. The motion kernel only drives forwards, so the step is made here; the truck stops for any
  // picker or trolley in the strip behind it and asks that picker to clear.
  reverseStep(fl, dt) {
    const T = this.traffic, goal = fl.reversing, h = worldHeading(fl), c = Math.cos(h), s = Math.sin(h);
    T.motion.stop(fl.id);
    const strip = [{ ax: fl.x - 1.3 * c, az: fl.z - 1.3 * s, bx: fl.x - 2.2 * c, bz: fl.z - 2.2 * s, r: 0.6 }];
    const inWay = this.pickers.find((p) => p.active && [p, T.motion.state(p.id).trolley].some((b) => b &&
      shapesConflict(strip, [{ ax: b.x, az: b.z, bx: b.x, bz: b.z, r: 0.3 }])));
    if (inWay) {
      T.recordMotionWait(fl.id, fl.x, fl.z, dt, inWay.id, `yield to ${inWay.id}`);
      T.requestClear(inWay.id, fl.id);
      fl.yieldTime = (fl.yieldTime || 0) + dt;
      if (fl.yieldTime > PEOPLE_WAIT) { // they cannot get out of its way there: it goes on forwards again
        const { resume } = fl.retreat;
        fl.yieldTime = 0;
        this.setForkliftRoute(fl, resume.x, resume.z);
        this.syncForkliftLocks(fl);
        T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, h, [], 0));
        return false;
      }
      fl.isBlocked = true;
      fl.blockedReason = `yield to ${inWay.id}`;
      return false;
    }
    const left = Math.hypot(goal.x - fl.x, goal.z - fl.z), d = Math.min(left, REVERSE_SPEED * dt);
    fl.x -= d * c;
    fl.z -= d * s;
    T.clearWait(fl.id);
    fl.isBlocked = false;
    fl.blockedReason = "";
    if (left - d > 1e-6) {
      this.syncForkliftLocks(fl, fl.routeAisles);
      T.setVehicleHold(fl.id, this.reverseShape(fl, goal));
      return false;
    }
    const { resume } = fl.retreat;
    this.setForkliftRoute(fl, resume.x, resume.z);
    if (goal.pause) fl.backoffUntil = this.simTime + goal.pause;
    this.syncForkliftLocks(fl);
    T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, h, [], 0));
    return false;
  }

  // A path point reached: remembered on the trail a retreat drives back along.
  reachPathPoint(fl) {
    const q = fl.path[fl.pathIdx];
    (fl.trail || (fl.trail = [])).push({ x: q.x, z: q.z });
    if (fl.trail.length > TRAIL_POINTS) fl.trail.shift();
    fl.pathIdx++;
  }

  driveForklift(fl, speed, dt, people) {
    const T = this.traffic;
    if (fl.backoffUntil) {
      if (this.simTime < fl.backoffUntil) {
        T.motion.stop(fl.id);
        fl.isBlocked = true;
        fl.blockedReason = "backing off (wait cycle)";
        this.syncForkliftLocks(fl);
        T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), [], 0));
        return false;
      }
      fl.backoffUntil = null;
      if (fl.routeTo) this.setForkliftRoute(fl, fl.routeTo.x, fl.routeTo.z);
    }
    if (fl.reversing) return this.reverseStep(fl, dt);
    if (!fl.routeGranted) {
      // The via corner of a redirect (setForkliftRoute) only spares a moving truck a turn at speed. Once it
      // has come to rest without a granted route it plans both trunks again from where it stands.
      const st = T.motion.states.get(fl.id);
      if (fl.routeVia && !fl.holdWait && (!st || Math.hypot(st.vx, st.vz) <= 0.05)) {
        fl.pathOptions = this.forkliftWays(fl, fl.routeTo); fl.path = fl.pathOptions[0]; fl.pathIdx = 0; fl.routeVia = null;
      }
      let blocker = null;
      const options = fl.pathOptions && fl.pathOptions.length ? fl.pathOptions : [fl.path];
      for (let i = 0; i < options.length; i++) {
        // Never reserve a route into an aisle another forklift is in or has a route through: neither could
        // leave past the other. A granted route claims the aisles it enters (fl.routeAisles).
        const enters = new Set(aislesAhead(T, fl.x, fl.z, worldHeading(fl), options[i], 0, Infinity).keys());
        let res = null;
        for (const o of this.forklifts) {
          if (o === fl) continue;
          for (const aid of enters) {
            if (o.lockedAisles.has(aid) || o.routeAisles.has(aid) || o.waitingAisle === aid) { res = { ok: false, blockedBy: o.id }; break; }
          }
          if (res) break;
          // Intent of a forklift standing in an aisle wait (step 2.5b-1): no route may END in an aisle the rest
          // of its path enters, or in the aisle it waits for (it could not leave past the waiter). A route that
          // only passes through is reserved whole against the waiter's hold and leaves. Between two waiting
          // forklifts the earlier waiter (waitSince, then index) ignores the later one's intent. Pickers and
          // forkliftBound never read it.
          if (o.intentAisles.size && !(fl.waitSince !== null && o.waitSince !== null &&
              (fl.waitSince < o.waitSince || (fl.waitSince === o.waitSince && fl.index < o.index)))) {
            const route = options[i], end = route[route.length - 1];
            const endH = endHeading(fl.x, fl.z, worldHeading(fl), route, 0);
            if (end) for (const aid of aislesAt(T, end.x, end.z, endH)) {
              if (o.intentAisles.has(aid) || o.holdWait === aid) { res = { ok: false, blockedBy: o.id }; break; }
            }
            // Nor may it end where it would stand in the waiter's way: its end pose (footprint)
            // must keep clear of the waiter's whole remaining route. Aisle ids alone miss a stand in the next row whose turn discs overlap the waiter's
            // (study F0 seed 11035: FL1 lifted in L:16 beside FL2's drop pivot in L:15, then neither could move).
            if (!res && end) {
              const endStand = routeShape(end.x, end.z, endH, [], 0);
              if (shapesConflict(endStand, routeShape(o.x, o.z, worldHeading(o), o.path, o.pathIdx))) res = { ok: false, blockedBy: o.id };
            }
          }
          if (res) break;
        }
        res = res || T.reserveVehicleRoute(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), options[i], 0));
        if (res.ok) {
          fl.path = options[i]; fl.pathIdx = 0; fl.routeGranted = true; fl.pathOptions = null; fl.routeAisles = enters; fl.routeVia = null;
          if (!fl.holdWait) fl.asked = new Set(); // it waits still: what it has shut stays shut
          fl.intentAisles = new Set(); fl.waitSince = null;
          break;
        }
        blocker = blocker || res.blockedBy;
        const other = this.forklifts.find((f) => f.id === res.blockedBy);
        // A holder that is driving will clear: wait for the shorter route. One standing (parked, working, or
        // waiting itself) may not: try the other trunk.
        if (!other || other.routeGranted) break;
      }
      if (!fl.routeGranted) {
        // A forklift in an aisle wait has only the rest of its old path as an option. Refused by a forklift
        // that is standing (parked, working or waiting) it plans both trunks again from where it stands,
        // as the rest re-plan above does for a via corner, and tries both next tick.
        const holder = this.forklifts.find((f) => f.id === blocker);
        if (fl.holdWait && fl.routeTo && options.length === 1 && holder && !holder.routeGranted) fl.pathOptions = this.forkliftWays(fl, fl.routeTo);
        T.motion.stop(fl.id);
        // A forklift that shrank its hold in an aisle wait (fl.holdWait) stays that aisle's waiter.
        fl.waitingAisle = fl.holdWait || null;
        T.recordWait(fl.id, fl.x, fl.z, dt, blocker, `route reserved by ${blocker}`);
        fl.isBlocked = true;
        fl.blockedReason = `route reserved by ${blocker}`;
        this.syncForkliftLocks(fl);
        T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), fl.holdWait ? fl.holdPath : [], 0));
        return false;
      }
    }

    // A truck does not wait in a corridor for an aisle to clear: it asks for the aisles of its way before it drives out
    // into one, and waits where it is. Once in it, it asks for those it comes near.
    const clearOfCorridors = corridorAhead(T, fl.x, fl.z, worldHeading(fl), fl.path, fl.pathIdx, 0.3) > 0;
    // Not from afar: the people who wait there go in meanwhile.
    const soon = aislesAhead(T, fl.x, fl.z, worldHeading(fl), fl.path, fl.pathIdx);
    const near = clearOfCorridors && (soon.size || aislesAt(T, fl.x, fl.z, worldHeading(fl)).size || corridorAhead(T, fl.x, fl.z, worldHeading(fl), fl.path, fl.pathIdx, ASK_FROM) < Infinity);
    const ahead = near ? aislesAhead(T, fl.x, fl.z, worldHeading(fl), fl.path, fl.pathIdx, Infinity) : soon;
    let stopAt = Infinity, lockWait = null;
    fl.waitingAisle = null;
    for (const aid of fl.asked) if (!ahead.has(aid)) fl.asked.delete(aid); // no longer on its way
    const need = [...ahead].sort((p, q) => p[1] - q[1]).filter(([aid]) => !fl.lockedAisles.has(aid));
    // While people are at work in one of the aisles on its way it shuts only those: into the free ones they may still go.
    // One it has shut stays shut until it goes, so that it gets its turn.
    const inUse = near ? need.filter(([aid]) => fl.asked.has(aid) || T.inUse(aid, fl.id)) : [];
    const ask = inUse.some(([aid]) => T.inUse(aid, fl.id)) ? inUse : need;
    for (const [aid, at] of ask) {
      const res = T.requestForkliftAisle(fl.id, aid, fl.x, fl.z, dt);
      if (res.allowed) { fl.lockedAisles.add(aid); continue; }
      stopAt = Math.max(0, at - (T.getAisle(aid).pickers.size ? EXIT_ROOM : STOP_SHORT));
      for (const [other] of ask) if (!fl.lockedAisles.has(other)) { fl.asked.add(other); T.getAisle(other).forkliftWaiters.add(fl.id); }
      if (ask !== need) stopAt = Math.min(stopAt, Math.max(0, need[0][1] - STOP_SHORT));
      if (clearOfCorridors) stopAt = Math.min(stopAt, Math.max(0, corridorAhead(T, fl.x, fl.z, worldHeading(fl), fl.path, fl.pathIdx, at) - STOP_SHORT));
      lockWait = res;
      fl.waitingAisle = aid;
      // Do not start a corridor crossing it cannot complete: if the body would still be in the aisle it is
      // in now when it stops short of the refused one, it waits where it is instead of straddling the
      // corridor with that aisle behind it.
      const cap = stopAt > 0.05 ? pointAlong(fl.x, fl.z, fl.path, fl.pathIdx, stopAt) : null;
      if (cap) {
        const behind = aislesAt(T, fl.x, fl.z, worldHeading(fl));
        for (const y of aislesAt(T, cap.x, cap.z, endHeading(fl.x, fl.z, worldHeading(fl), [...fl.path.slice(fl.pathIdx, cap.idx), cap], 0))) {
          if (y !== aid && behind.has(y)) { stopAt = 0; break; }
        }
      }
      break;
    }

    if (!lockWait && fl.asked.size) fl.asked = new Set();
    const x0 = fl.x, z0 = fl.z, h0 = fl.heading;
    fl.lastLimiter = null;
    if (stopAt > 0.05) {
      const cap = stopAt < Infinity ? pointAlong(fl.x, fl.z, fl.path, fl.pathIdx, stopAt) : null;
      while (fl.pathIdx < fl.path.length) {
        const capped = Boolean(cap && cap.idx === fl.pathIdx);
        const goal = capped ? cap : fl.path[fl.pathIdx];
        const distance = Math.hypot(goal.x - fl.x, goal.z - fl.z);
        if (distance > 0.10) {
          const junction = !capped && distance < 2.5 && fl.pathIdx < fl.path.length - 1;
          if (advanceVehicle(T, fl, goal, speed, dt, people, junction) && !capped) this.reachPathPoint(fl);
          break;
        }
        if (capped) break;
        this.reachPathPoint(fl);
      }
    } else {
      T.motion.stop(fl.id);
    }

    const moved = Math.hypot(fl.x - x0, fl.z - z0) > 1e-4 || fl.heading !== h0;
    if (lockWait) {
      fl.isBlocked = true;
      fl.blockedReason = lockWait.reason;
    } else if (!moved && fl.lastLimiter && fl.pathIdx === fl.path.length - 1 && Math.hypot(fl.path[fl.pathIdx].x - fl.x, fl.path[fl.pathIdx].z - fl.z) < NEAR_ENOUGH) {
      this.reachPathPoint(fl); // a hand's breadth short of its stop because of somebody beside it: it works from there
    } else if (!moved && fl.lastLimiter && fl.pathIdx < fl.path.length) {
      T.recordMotionWait(fl.id, fl.x, fl.z, dt, fl.lastLimiter, `yield to ${fl.lastLimiter}`);
      // Stopped by pickers for more than FORKLIFT_CLEAR_AFTER (whichever picker limits it now): the picker
      // that stops it is asked to clear its route.
      fl.yieldTime = (fl.yieldTime || 0) + dt;
      if (fl.yieldTime > FORKLIFT_CLEAR_AFTER && this.pickers.some((p) => p.id === fl.lastLimiter)) T.requestClear(fl.lastLimiter, fl.id);
      if (fl.yieldTime > PEOPLE_WAIT && !fl.retreat && fl.routeTo) {
        fl.yieldTime = 0;
        this.forkliftGiveWays++;
        const was = fl.gave, times = was && this.simTime - was.at < AGAIN_SEC && Math.hypot(was.x - fl.x, was.z - fl.z) < 1 ? was.times + 1 : 1;
        fl.gave = { x: fl.x, z: fl.z, at: this.simTime, times };
        if (!this.reverseForklift(fl, PEOPLE_BACK_M * times, PEOPLE_PAUSE)) this.backOffForklift(fl.id, [], 0, times > 1);
        return false;
      }
      fl.isBlocked = true;
      fl.blockedReason = `yield to ${fl.lastLimiter}`;
    } else {
      T.clearWait(fl.id);
      fl.isBlocked = false;
      fl.blockedReason = "";
    }
    // It waits so near to the mouth that who is to come out cannot, stands before it or has gone back in for it: it backs up,
    // or drives off the way it came, and lets them.
    if (lockWait && !moved && ahead.get(fl.waitingAisle) < EXIT_ROOM && [...T.getAisle(fl.waitingAisle).pickers].some((id) => T.isHeldBy(id, fl.id))) {
      fl.yieldTime = (fl.yieldTime || 0) + dt;
      if (fl.yieldTime > SHUT_WAIT && !fl.retreat && fl.routeTo) {
        fl.yieldTime = 0;
        this.forkliftGiveWays++;
        this.backOffForklift(fl.id, [], 0, true);
        return false;
      }
    } else if (moved || lockWait) fl.yieldTime = 0;
    if (lockWait && !moved) {
      // Standing in an aisle wait (step 2.5a-3): hold only the footprint (at rest the braking envelope is
      // empty) and the stretch of path from it into the mouth of the aisle it waits for (fl.holdPath), release
      // the rest of the route reservation and the look-ahead locks, stay the aisle's waiter, and re-reserve
      // the rest of the path before moving on. No other forklift is granted a route through that hold, the
      // aisle the body is in, or the aisle it waits for.
      fl.holdWait = fl.waitingAisle;
      const at = ahead.get(fl.holdWait) || 0, mouth = at < HOLD_FROM && pointAlong(fl.x, fl.z, fl.path, fl.pathIdx, at); // from afar it leaves the way there to others
      fl.holdPath = mouth ? [...fl.path.slice(fl.pathIdx, mouth.idx), { x: mouth.x, z: mouth.z }] : [];
      fl.path = fl.path.slice(fl.pathIdx); fl.pathIdx = 0; fl.pathOptions = [fl.path];
      fl.routeGranted = false; fl.routeAisles = new Set();
      fl.intentAisles = new Set(aislesAhead(T, fl.x, fl.z, worldHeading(fl), fl.path, 0, Infinity).keys());
      if (fl.waitSince === null) fl.waitSince = this.simTime;
      this.syncForkliftLocks(fl);
      for (const aid of fl.asked) if (!fl.lockedAisles.has(aid)) T.getAisle(aid).forkliftWaiters.add(fl.id);
      T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), fl.holdPath, 0));
      return false;
    }
    fl.holdWait = null;
    this.syncForkliftLocks(fl, ahead);
    const done = fl.pathIdx >= fl.path.length;
    if (done) { fl.routeGranted = false; fl.routeAisles = new Set(); }
    if (done && fl.retreat) {
      // Retreat point reached: plan the job route again from here; this is not the job's arrival.
      const r = fl.retreat;
      fl.retreat = null;
      this.setForkliftRoute(fl, r.resume.x, r.resume.z);
      T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), [], 0));
      return false;
    }
    else if (fl.routeAisles.size) {
      // The route claim shrinks with the route: an aisle the body has left and the rest of the path does not
      // re-enter is no longer claimed (aisle-exclusive dispatch and forkliftBound read routeAisles).
      const keep = aislesAhead(T, fl.x, fl.z, worldHeading(fl), fl.path, fl.pathIdx, Infinity);
      const body = aislesAt(T, fl.x, fl.z, worldHeading(fl));
      for (const aid of [...fl.routeAisles]) if (!keep.has(aid) && !body.has(aid)) fl.routeAisles.delete(aid);
    }
    T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), done ? [] : fl.path, fl.pathIdx));
    return done;
  }

  stepForklifts(dt) {
    const travelSpeed = this.config.forkliftTravelSpeed; // measured reach-truck travel speed (B-)
    const lowBatt = this.config.vehicleBatteryLowPct;
    const chargePerSec = this.config.vehicleChargeRatePerMin / 60;

    // Forklifts brake for the active pickers. Not for each other: two forklifts are kept apart by their
    // route reservations (rule 2, forkliftTraffic.js), whose shapes contain the moving body at every tick; the
    // pedestrian braking envelope (3.28 m ahead) would stop a granted route short of a truck it clears.
    const active = [];
    for (const p of this.pickers) if (p.active) active.push(simPeer(p.id, p.x, p.z, undefined, undefined, undefined, undefined, undefined, undefined, undefined));
    for (const w of this.walkingPackers()) active.push(w);
    const people = this.traffic.motion.snapshot(active, true);
    // 1. Advance forklifts
    for (const fl of this.forklifts) {
      fl.prevX = fl.x; fl.prevZ = fl.z; fl.prevHeading = fl.heading;
      // Broken down: it stands where it is and keeps its route reservation and aisle locks, so nobody is sent
      // through it, and carries on with the same job afterwards. It only stops waiting for an aisle it is not in.
      if (this.isOut(fl.id)) {
        this.traffic.motion.stop(fl.id);
        this.traffic.clearWait(fl.id);
        if (!fl.routeGranted) { fl.waitingAisle = null; this.syncForkliftLocks(fl); }
        fl.isBlocked = true;
        fl.blockedReason = "out of service";
        continue;
      }
      if (fl.phase === "charging") {
        fl.batteryPct = Math.min(95, fl.batteryPct + chargePerSec * dt);
        if (fl.batteryPct >= 95) {
          fl.active = false;
          fl.service = null;
          fl.phase = "idle";
          this.bus.logEvent({
            simTime: this.simTime,
            type: "vehicle.charging_completed",
            layer: "physical",
            entityType: "vehicle",
            entityId: fl.id,
            actorId: fl.id,
            detail: `${fl.id} charged to ${fl.batteryPct.toFixed(0)}% and returned to duty`,
          });
        }
        this.traffic.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), [], 0));
        continue;
      }

      if (!FORKLIFT_DRIVE.has(fl.phase) && fl.phase !== "lift") {
        // Parked (idle): hold the footprint and the lock of any aisle the body is in.
        this.syncForkliftLocks(fl);
        this.traffic.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), [], 0));
        continue;
      }

      // Drain battery while actively working (not on the way to the charger or home)
      if (fl.active && fl.phase !== "to_charger") this.drainBattery(fl, (this.config.vehicleDrainPctPerActiveHour / 3600) * dt);

      if (FORKLIFT_DRIVE.has(fl.phase)) {
        if (!this.driveForklift(fl, travelSpeed, dt, people)) continue;
        if (fl.phase === "to_charger") {
          fl.phase = "charging";
          fl.liftY = 0.12;
          fl.chargingEvents++;
          this.bus.logEvent({
            simTime: this.simTime,
            type: "vehicle.charging_started",
            layer: "physical",
            entityType: "vehicle",
            entityId: fl.id,
            actorId: fl.id,
            detail: `${fl.id} docked at east charger (${fl.batteryPct.toFixed(0)}% -> 95%)`,
          });
        } else if (fl.phase === "to_home") {
          fl.phase = "idle";
        } else if (fl.phase === "to_pickup") {
          if (fl.service === "replenish" && this.config.liftRule === "two-stop") {
            startVisit(this,fl,true,dt);
            continue;
          }
          fl.carrying = fl.service === "putaway" ? "pallet" : "case";
          if (fl.pallet) fl.pallet.status = "in_transit";
          fl.phase = "to_drop";
          fl.pickupAisleId = null;
          fl.elapsed = 0;
          this.setForkliftRoute(fl, fl.destX, fl.destZ);
        } else if (fl.phase === "to_drop") {
          if (fl.rackCargo) {
            startVisit(this,fl,false,dt);
            continue;
          }
          fl.phase = "lift";
          fl.elapsed = 0; // it stands along the aisle, which is narrower than it is long, and hands over to the side
        }
        continue;
      }

      if (fl.phase === "lift") {
        this.traffic.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), [], 0));
        fl.elapsed += dt;
        const twoStop = !!fl.rackVisit;
        if (twoStop) {
          if (!stepVisit(this,fl)) continue;
          fl.rackVisit = null;
          if (fl.rackCargo) {
            fl.pickupAisleId = null;
            fl.phase = "to_drop";
            fl.elapsed = 0;
            this.setForkliftRoute(fl,fl.destX,fl.destZ);
            continue;
          }
        } else {
          const t = Math.min(1, fl.elapsed / fl.duration);
          const liftPeak = fl.targetLiftY;
          fl.liftY = t < 0.55
            ? 0.12 + (liftPeak - 0.12) * Math.min(1, t / 0.45)
            : liftPeak - (liftPeak - 0.12) * Math.min(1, (t - 0.55) / 0.45);
          if (t < 1) continue;
        }

        // Complete physical placement and update BOTH trueInventory & InformationLayer WMS!
        const syncedLocs = new Set();
        if (fl.service === "putaway" && fl.pallet) {
          const pal = fl.pallet;
          const cellsAndAdds = [];
          for (const item of pal.cells) {
            const c = item.cell;
            const prevRes = this.incomingReserved.get(c) || 0;
            this.incomingReserved.set(c, Math.max(0, prevRes - item.qty));
            const add = Math.min(item.qty, c.max - c.qty);
            if (add > 0) {
              if (add > this.stagingUnits) throw Error(`putaway of ${add} pairs with only ${this.stagingUnits} in staging`);
              this.stagingUnits -= add;
              c.qty += add;
              this.trueInventory.levels[c.loc.level - 1].qty += add;
              if (c.loc.level <= 2) this.trueInventory.kpi.receivedToFace += add;
              cellsAndAdds.push({ cell: c, add });
              syncedLocs.add(c.loc);
            }
            // If the cell had less room (incomingReserved should prevent it), the excess leaves staging into
            // the named receivingHold (logged) instead of being discarded.
            if (add < item.qty) {
              const excess = item.qty - add;
              if (excess > this.stagingUnits) throw Error(`putaway excess of ${excess} pairs with only ${this.stagingUnits} in staging`);
              this.stagingUnits -= excess;
              this.hold("receivingHold", { units: excess, skuKey: c.key, reason: `cell ${c.loc.id} had no room at putaway` });
            }
          }
          if (cellsAndAdds.length) {
            this.wms.cmdPutaway(fl, { cellsAndAdds, simTime: this.simTime });
          }
          pal.status = "done";
          this.putawaysCompleted++;
          this.dockToStockSum += Math.max(0, this.simTime - pal.arrivedAt);
          fl.putawaysDone++;
        } else if (fl.service === "replenish" && !twoStop) {
          let movedAny = false;
          for (const task of fl.tasks) {
            const targets = task.targets && task.targets.length ? task.targets : [task.target];
            const beforeQtys = targets.map((x) => x.qty);
            const moved = replenish(this.trueInventory, task);
            if (moved > 0) {
              movedAny = true;
              const targetDeltas = targets.map((x, idx) => ({ target: x, pairs: x.qty - beforeQtys[idx] }));
              this.wms.cmdReplenishTransfer(fl, { source: task.source, targetDeltas, simTime: this.simTime });
              syncedLocs.add(task.source.loc);
              targets.forEach((x) => syncedLocs.add(x.loc));
            }
            if (needsReceipt(this.trueInventory, task.key)) this.pendingReceiptSkus.add(task.key);
          }
          if (movedAny) this.trueInventory.kpi.forkliftTrips++;
        }
        if (this.callbacks.onStockSync) for (const loc of syncedLocs) this.callbacks.onStockSync(loc);

        this.drainBattery(fl, this.config.vehicleDrainPctPerTrip);
        this.syncForkliftLocks(fl); // keeps the lock of the aisle it still stands in until it drives out
        fl.active = false;
        fl.service = null;
        fl.phase = "idle";
        fl.aisleId = null;
        fl.tasks = [];
        fl.pallet = null;
        fl.carrying = null;
        fl.liftY = 0.12;
        fl.tripsDone++;
      }
    }

    // 2. Assign work to idle forklifts (battery check -> urgent face put-away -> ready Staging put-away -> demand replenish)
    for (const fl of this.forklifts) {
      if (fl.active || this.isOut(fl.id)) continue;

      // Priority 0: Low battery -> supervisor instructs vehicle to go to east charger bay
      if (fl.batteryPct <= lowBatt) {
        const slot = this.anchors.chargerSlots[fl.index % this.anchors.chargerSlots.length];
        fl.active = true;
        fl.service = "charge";
        fl.phase = "to_charger";
        this.setForkliftRoute(fl, slot.x, slot.z);
        this.bus.sendMessage({
          simTime: this.simTime,
          fromActor: this.supervisor.id,
          toActor: fl.id,
          deviceId: this.supervisor.deviceId,
          channel: DEVICE_TYPES.VEHICLE_TERMINAL,
          type: "go_to_charger",
          subject: `${fl.id} battery low (${fl.batteryPct.toFixed(0)}%) — go to charger bay`,
        });
        continue;
      }

      // Priority A: call the inbound truck as soon as the receipt batch is ready, whether or not pickers are out.
      if (this.inboundTruck.state === "away" && !this.replenishQueue.length && this.pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE) {
        const chk = this.checkBetweenWaveReceipt();
        this.startInboundTruck([...this.pendingReceiptSkus], chk.urgentFace);
      }

      // Aisle-exclusive dispatch: no task whose pickup or drop aisle another forklift is in or is bound for.
      // A forklift cannot pass another inside an aisle, so two trucks working one aisle, or each bound for
      // the aisle the other stands in, could only wait for each other.
      const busy = this.forkliftBusyAisles(fl);
      const free = (x, z) => { const a = this.traffic.classify(x, z).aisleId; return !a || !busy.has(a); };
      // Nor a pickup whose stop meets another forklift's current hold (forkliftStopFree).
      const stopFree = (x, z) => this.forkliftStopFree(fl, x, z);
      const palletFree = (p) => free(p.x, p.z) && stopFree(p.x, p.z) && free(p.targetLoc.sx, this.T.z(p.targetLoc.aisleY));

      // Priority B: Urgent face-only put-away from Staging (interleaved first)
      const faceIdx = this.putawayQueue.findIndex((p) => p.isFaceOnly && palletFree(p));
      if (faceIdx >= 0) {
        const pal = this.putawayQueue.splice(faceIdx, 1)[0];
        this.assignPutaway(fl, pal);
        continue;
      }

      // Priority C: Ready Staging put-away to L3-4 reserve (interleave with replenish so Staging drains!)
      const hasUrgentReplenish = this.replenishQueue.some((t) => t.source.qty > 0 && t.target.qty === 0);
      const palIdx = this.putawayQueue.findIndex((p) => palletFree(p));
      if (palIdx >= 0 && (!hasUrgentReplenish || fl.index === 1)) {
        const pal = this.putawayQueue.splice(palIdx, 1)[0];
        this.assignPutaway(fl, pal);
        continue;
      }

      // Priority D: Real demand-driven aisle-batched replenishment trips
      if (!this.replenishQueue.length) continue;
      const maxTasks = this.config.liftRule === "two-stop" ? 1 : undefined;
      const batches = ruled(this, "refillRule", batchReplenishTasks(this.replenishQueue,maxTasks), (b) => {
        const keys = new Set(b.map((t) => t.key));
        let shortPairs = 0; // reported short so far, in any order
        for (const so of this.wms.salesOrders.values()) for (const l of so.lines) if (l.qtyShort && keys.has(l.skuKey)) shortPairs += l.qtyShort;
        return { aisle: b[0].source.loc.aisleY, tasks: b.length, shortPairs, faceRecorded: Math.min(...b.map((t) => this.wms.getSystemQty(t.target))) };
      });
      const batchFree = (b) => free(b[0].source.loc.sx, this.T.z(b[0].source.loc.aisleY)) &&
        stopFree(b[0].source.loc.sx, this.T.z(b[0].source.loc.aisleY)) &&
        [...this.visitAisles(b[0].source.loc)].every((a) => !busy.has(a)) &&
        free(b[0].target.loc.sx, this.T.z(b[0].target.loc.aisleY));
      // A batch with an empty reserve source is taken only to call the truck for it (when the truck is free): it
      // goes to the front of the queue for after the receipt. If there is nothing to receive (its space is already
      // incoming), the forklift takes a stocked batch instead of choosing the same batch again every tick.
      const stocked = (b) => b.every((t) => t.source.qty > 0);
      const truckFree = this.inboundTruck.state === "away";
      let chosen = batches.find((b) => batchFree(b) && (truckFree || stocked(b)));
      if (chosen && !stocked(chosen)) {
        const chosenSet = new Set(chosen);
        this.replenishQueue = this.replenishQueue.filter((t) => !chosenSet.has(t));
        this.replenishQueue.unshift(...chosen);
        chosen.filter((t) => t.source.qty === 0).forEach((t) => this.pendingReceiptSkus.add(t.key));
        if (this.startInboundTruck([...this.pendingReceiptSkus], false)) continue;
        chosen = batches.find((b) => batchFree(b) && stocked(b));
      }
      if (!chosen) continue;

      const chosenSet = new Set(chosen);
      this.replenishQueue = this.replenishQueue.filter((t) => !chosenSet.has(t));

      const srcLoc = chosen[0].source.loc;
      this.dispatchForklift(fl, "replenish", chosen[0].target.loc, {
        tasks: chosen,
        liftY: Math.max(0.4, (srcLoc.base || 2.5)),
        pickupX: srcLoc.sx,
        pickupZ: this.T.z(srcLoc.aisleY),
        duration: 5.5 + (chosen.length - 1) * 1.8,
      });
    }

    // 3. A forklift with no work parks at its home bay (the charger slot it started from) instead of standing
    //    in the aisle of its last drop, where it would keep that aisle locked. New work redirects it at once.
    for (const fl of this.forklifts) {
      if (fl.active || fl.phase !== "idle" || this.isOut(fl.id)) continue;
      const home = this.anchors.chargerSlots[fl.index % this.anchors.chargerSlots.length];
      if (Math.hypot(home.x - fl.x, home.z - fl.z) < 0.2) continue;
      fl.phase = "to_home";
      this.setForkliftRoute(fl, home.x, home.z);
    }
  }

  drainBattery(fl, pct) {
    const next = Math.max(5, fl.batteryPct - pct); // 5 % floor: BMS cut-off
    fl.energyUsedPct += fl.batteryPct - next;
    fl.batteryPct = next;
  }

  // Line a forklift up with the aisle it has arrived in (rackLift.js): a last touch of the wheel. The motion kernel keeps
  // its own heading; it must turn too.
  turnForklift(fl, heading) {
    fl.heading = heading;
    this.traffic.motion.state(fl.id).heading = -heading;
  }

  // A pickup stop (the truck turns there: PIVOT_R disc) is free for `fl` when it meets no other forklift's
  // current hold. The staging pallets are closer together than two trucks, and a truck sent next to one
  // standing there could only wait for it (CLASS-BASED 6P seeds 56 and 63, 8P seed 96).
  forkliftStopFree(fl, x, z) {
    const stop = [{ ax: x, az: z, bx: x, bz: z, r: PIVOT_R }];
    return !this.forklifts.some((o) => o !== fl && shapesConflict(stop, this.traffic.vehicleHolds.get(o.id) || []));
  }

  // Aisles other forklifts are in, or will pick up or drop in on their current task.
  forkliftBusyAisles(fl) {
    const busy = new Set(this.traffic.closed); // a closed aisle takes no new work; a truck already sent there finishes
    for (const o of this.forklifts) {
      if (o === fl) continue;
      for (const a of o.lockedAisles) busy.add(a);
      for (const a of o.routeAisles) busy.add(a);
      if (o.active && o.phase !== "to_charger" && o.phase !== "charging") {
        if (o.pickupAisleId) busy.add(o.pickupAisleId);
        if (o.aisleId) busy.add(o.aisleId);
        if (o.service === "replenish" && !o.rackCargo && o.tasks.length) this.visitAisles(o.tasks[0].source.loc, busy);
      }
    }
    return busy;
  }

  // Aisles a truck stands in while it serves `loc`: along the aisle, facing either way (rackLift.js startVisit), and along
  // the corridor at the reserve bays that bridge it. The two-stop lift serves those as it came, so it may also reach into
  // the aisle beside them. Sent while the other truck works in one of these aisles, it would wait for that aisle on the
  // only way out of it, and neither could ever move.
  visitAisles(loc, out = new Set()) {
    const z = this.T.z(loc.aisleY), bridge = !this.traffic.classify(loc.sx, z).aisleId;
    if (!bridge || this.config.liftRule === "two-stop") for (const h of [0, Math.PI]) aislesAt(this.traffic, loc.sx, z, h, out);
    if (bridge) for (const h of [Math.PI / 2, -Math.PI / 2]) aislesAt(this.traffic, loc.sx, z, h, out);
    return out;
  }

  // Send an idle forklift to pick up at (pickupX, pickupZ) and work at rack location `loc`.
  dispatchForklift(fl, service, loc, { tasks = [], pallet = null, liftY, pickupX, pickupZ, duration }) {
    const destZ = this.T.z(loc.aisleY);
    fl.active = true;
    fl.service = service;
    fl.phase = "to_pickup";
    fl.aisleId = this.traffic.classify(loc.sx, destZ).aisleId;
    fl.pickupAisleId = this.traffic.classify(pickupX, pickupZ).aisleId || null;
    fl.tasks = tasks;
    fl.pallet = pallet;
    fl.destX = loc.sx;
    fl.destZ = destZ;
    fl.destFacing = loc.facing || 1;
    fl.targetLiftY = liftY;
    this.setForkliftRoute(fl, pickupX, pickupZ);
    fl.elapsed = 0;
    fl.duration = duration;
  }

  assignPutaway(fl, pal) {
    const loc = pal.targetLoc;
    // Phase 7A empirical put-away handling elements (Task Interleaving, Zenodo 21469786):
    // pickup + RF scan + store for all levels, plus elevated rack lift & lower for L3-4 reserve.
    const c = this.config;
    const baseHandling = c.forkliftPickupPallet + c.forkliftRfScan + c.forkliftStorePallet;
    const highLift = pal.targetLevel >= 3 ? c.forkliftLiftTime + c.forkliftLowerTime : 0;
    this.dispatchForklift(fl, "putaway", loc, {
      pallet: pal,
      liftY: Math.max(0.45, loc.base || (pal.targetLevel >= 3 ? 2.55 : 0.45)),
      pickupX: pal.x,
      pickupZ: pal.z,
      duration: baseHandling + highLift,
    });
  }
}

module.exports = { ForkliftMethods };
