// Movement liveness and visibility watch, shared by scripts/test_unit_conservation.js (G1, G1b) and
// scripts/test_liveness.js (all checks). Observation only: reads sim state after each tick.
//
//   G1   gridlock: no picker or forklift made route progress for gridlockSec while one of them was in a
//        motion phase. Route progress is a change of phase, waypoint, stop or return step (pickers) or of
//        phase, path index or task count (forklifts); position alone does not count, so an agent orbiting a
//        waypoint is caught too.
//   G1b  picker stall: one active picker in a motion phase without route progress for gridlockSec.
//   G1f  forklift stall: one forklift outside idle / lift / charging without route progress for
//        gridlockSec (wait phases included, so a hang moved into a named wait is still a stall).
//   LO   long occupancy wait (not a finding): an agent gridlockSec without route progress whose wait is,
//        now, a wait for an aisle in which a picker is working (that picker made pick progress within the
//        last OCCUPANCY_PICK_SEC: advanced its route (new waypoint or stop), or was picking (phase transfer,
//        for at most the drawn pick duration + TRANSFER_SLACK; one realism pick can last over 120 s)),
//        while itself queued for that aisle (picker: a member of its pickerQueue, i.e. the head or behind
//        it in arrival order; forklift: registered as its waiter) and blocked (waitState.blockedBy) by that
//        working picker or, for a picker, by a queue member ahead of it or the aisle's waiting forklift; or, for a
//        picker, by the truck that has the aisle and is itself in such a wait for the next one.
//        Ticks spent in such a wait do not count towards G1b / G1f: a stall is gridlockSec of waiting that is
//        not a long-occupancy wait (an LO episode whose remaining stall time reaches gridlockSec becomes one).
//   O    overtake: a picker enters aisle X while a picker that queued for X earlier still waits for it (also
//        after a lapse from the queue; rule F, TrafficGrid; w.overtakes, w.overtakeExamples). The foot-only
//        return walk to staging is not counted: WarehouseSim lets it into aisle cells without rule F.
//   W    silent stop: an agent in a motion or wait phase that neither moves nor turns and reports no
//        blockedReason for longer than silentSec. Every wait must name what it waits for.
//   L    forklift aisle lock: a forklift whose body is inside aisle X holds X's lock (aisle.forklift === its
//        id), on every tick, idle or not. "Inside" = one of three points on the body axis, 1.0 m behind,
//        0.225 m and 1.45 m ahead of the reference point (rear, box centre, near the fork tips; about 0.3 m
//        inside each end of the 3.05 m body), is classified into the aisle. Not inside: one end alone reaches over
//        the mouth while the truck itself is in a corridor (it turns there); then rule P is what counts.
//   P    forklift against people: the truck's footprint never overlaps a picker's body or trolley by more than 2 cm.
//   V    forklift against forklift: the two 1.0 x 3.05 m footprints never overlap.
//   C    people against people: two pickers, their trolleys included, never overlap by more than 2 cm.
//   K    racks, packing tables, walls: no body and no trolley of a picker is more than 2 cm in one.
//   J    jump: from one tick to the next nobody moves further than JUMP (picker, its trolley, forklift) or turns a trolley
//        or a forklift further than JUMP.turn, JUMP.truckTurn, and nobody at work is without its trolley.
//   X    nobody is outside the building.
//   D    to and fro: within DITHER.sec no trolley changes direction, rolling or turning, DITHER.times times or more.
//   S    nobody starts to pick or to unload further than REACH from the point of its route for it.
//
// off: checks switched off by name (only "C" may be: tote pickers (toteGrid.js) pass each other and their bodies may overlap by design;
// w.off lists them so that a runner prints what it did not check).
//
// Pickers watched: the first pickerCount, plus any picker beyond it that is still active (taken off shift
// while out on a trip: it must finish or hand back its trip, see WarehouseSim.setPickerCount).
const { solidsForGrid, bodyRackOverlap, trolleyRackOverlap } = require("../../src/core/sim/movement/rackClearance");
const MOTION_PHASES = new Set(["travel", "to_staging", "queue_unload", "to_pickup", "to_drop", "to_charger", "to_home"]);
const PICKER_MOVE = new Set(["travel", "to_staging", "queue_unload"]);
const FORKLIFT_WAIT = new Set(["to_pickup", "wait_aisle", "to_drop", "to_charger", "to_home"]);
const FORKLIFT_EXEMPT = new Set(["idle", "lift", "charging"]);
const progressKey = (a) => ("stopCursor" in a
  ? `${a.phase}|${a.step}|${a.stopCursor}|${a.returnStep}`
  : `${a.phase}|${a.pathIdx}|${a.tasks ? a.tasks.length : 0}`);

// Order-picker footprint (src/core/footwear/assets/vehicles.js): width 1.0 m, power unit 1.30 m behind and
// fork tips 1.75 m ahead of the reference point; world forward = (cos(-heading), sin(-heading)).
const FL_HALF_L = 1.525, FL_HALF_W = 0.5, FL_CENTRE = 0.225;
function forkliftBox(fl) {
  const h = -fl.heading, c = Math.cos(h), s = Math.sin(h);
  return { x: fl.x + FL_CENTRE * c, z: fl.z + FL_CENTRE * s, c, s, hl: FL_HALF_L, hw: FL_HALF_W };
}
// Separating-axis penetration depth of two oriented rectangles (0 when they do not overlap).
function overlapDepth(A, B) {
  const dx = B.x - A.x, dz = B.z - A.z;
  let min = Infinity;
  for (const [ax, az] of [[A.c, A.s], [-A.s, A.c], [B.c, B.s], [-B.s, B.c]]) {
    const rA = A.hl * Math.abs(A.c * ax + A.s * az) + A.hw * Math.abs(-A.s * ax + A.c * az);
    const rB = B.hl * Math.abs(B.c * ax + B.s * az) + B.hw * Math.abs(-B.s * ax + B.c * az);
    const pen = rA + rB - Math.abs(dx * ax + dz * az);
    if (pen <= 0) return 0;
    min = Math.min(min, pen);
  }
  return min;
}
function forkliftAisles(grid, fl) {
  const h = -fl.heading, cs = Math.cos(h), sn = Math.sin(h), n = new Map();
  for (const k of [-1.0, 0.225, 1.45]) {
    const c = grid.classify(fl.x + k * cs, fl.z + k * sn);
    if (c.kind === "aisle") n.set(c.aisleId, (n.get(c.aisleId) || 0) + 1);
  }
  const turning = grid.classify(fl.x, fl.z).kind === "corridor";
  return new Set([...n.keys()].filter((id) => !turning || n.get(id) > 1));
}

const OCCUPANCY_PICK_SEC = 120;
// A pick in course counts as pick progress for at most its drawn duration (p.pickDuration, set when the
// transfer starts) plus this slack, so an occupant hung in transfer stops excusing its waiters.
const TRANSFER_SLACK = 2;

// Is agent a, now, in a long-occupancy wait? Its recorded blocker (waitState.blockedBy) must be a picker
// working in the aisle a is queued for, or (pickers) a member of that aisle's queue ahead of a, or the
// aisle's waiting forklift, while some occupant is working; or, for a picker inside an aisle, a working
// occupant of that aisle ahead of it, directly or behind others who wait for it there (nobody passes in an aisle).
// Returns { aisle, occupant } or null.
function occupancyWait(sim, a, t, lastPickAt) {
  const T = sim.traffic;
  const ws = T.waitState.get(a.id);
  const blocker = ws && ws.blockedBy;
  if (!blocker) return null;
  let aid = null, ahead = [];
  const working = (pid) => pid !== a.id && t - (lastPickAt.get(pid) ?? -Infinity) <= OCCUPANCY_PICK_SEC;
  // Kept out by a truck that stands in the aisle until somebody has done their work in the one it goes to next.
  const truck = "stopCursor" in a && sim.forklifts.find((f) => f.id === blocker);
  if (truck && T.agentQueuedAisle.get(a.id) && T.aisles.get(T.agentQueuedAisle.get(a.id)).forklift === blocker) return occupancyWait(sim, truck, t, lastPickAt);
  if ("stopCursor" in a) {
    // Inside an aisle, held behind a working occupant of it (a traverse platoon in arrival order).
    for (const [id, ai] of T.aisles) {
      if (!ai.pickers.has(a.id)) continue;
      // Down the line of those who stand in it, each held by the next, to somebody at work; nobody twice (a ring is a stall).
      for (let by = blocker, seen = new Set([a.id]); ai.pickers.has(by) && !seen.has(by); by = (T.waitState.get(by) || {}).blockedBy) {
        if (working(by)) return { aisle: id, occupant: by };
        seen.add(by);
      }
      return null;
    }
    aid = T.agentQueuedAisle.get(a.id) || null;
    const q = aid ? T.aisles.get(aid).pickerQueue : [];
    const i = q.indexOf(a.id);
    if (i < 0) return null;
    ahead = q.slice(0, i);
  } else {
    for (const [id, ai] of T.aisles) if (ai.forkliftWaiters.has(a.id) && (aid === null || ai.pickers.has(blocker))) aid = id;
  }
  if (!aid) return null;
  const aisle = T.aisles.get(aid);
  if (aisle.pickers.has(blocker)) return working(blocker) ? { aisle: aid, occupant: blocker } : null;
  // A forklift registered as the aisle's waiter goes in before any queued picker (TrafficGrid: no picker
  // enters an aisle a forklift waits for), so for a picker it is ahead in the order too.
  if (!ahead.includes(blocker) && !("stopCursor" in a && aisle.forkliftWaiters.has(blocker))) return null;
  for (const pid of aisle.pickers) if (working(pid)) return { aisle: aid, occupant: pid };
  return null;
}

// How deep a truck is in a picker or its trolley (0: not).
const BODY_R = 0.28, TROLLEY = { hl: 0.6, hw: 0.33 };
function truckInPerson(fl, p, cart) {
  const A = forkliftBox(fl), dx = p.x - A.x, dz = p.z - A.z;
  const u = Math.abs(dx * A.c + dz * A.s) - A.hl, v = Math.abs(dz * A.c - dx * A.s) - A.hw;
  const body = BODY_R - (u > 0 || v > 0 ? Math.hypot(Math.max(0, u), Math.max(0, v)) : Math.max(u, v));
  return Math.max(0, body, cart ? overlapDepth(A, { x: cart.x, z: cart.z, c: Math.cos(cart.heading), s: Math.sin(cart.heading), ...TROLLEY }) : 0);
}

// How deep two pickers are in each other: trolley and trolley, body and body, body and trolley.
const discIn = (p, t) => {
  const dx = p.x - t.x, dz = p.z - t.z, c = Math.cos(t.heading), s = Math.sin(t.heading);
  return BODY_R - Math.hypot(Math.max(0, Math.abs(dx * c + dz * s) - TROLLEY.hl), Math.max(0, Math.abs(dz * c - dx * s) - TROLLEY.hw));
};
const boxOf = (t) => ({ x: t.x, z: t.z, c: Math.cos(t.heading), s: Math.sin(t.heading), ...TROLLEY });
const pairDepth = (p, T, q, U) => Math.max(2 * BODY_R - Math.hypot(p.x - q.x, p.z - q.z), T && U ? overlapDepth(boxOf(T), boxOf(U)) : 0, U ? discIn(p, U) : 0, T ? discIn(q, T) : 0);
const SHALLOW = 0.02, JUMP = { walk: 0.55, cart: 0.55, truck: 0.75, turn: 0.34, truckTurn: 0.25 }; // m, rad in a tick of 0.25 s
const REACH = 1.2; // m
const DITHER = { times: 12, sec: 20, roll: 0.05, turn: 0.15 }; // s, m, rad: less than that back is putting it straight

const samePose = (u, v) => u === v || (u !== u && v !== v);
const watchedPickers = (sim) => sim.pickers.filter((p, i) => i < sim.pickerCount || p.active);

function createMovementWatch({ gridlockSec = 600, silentSec = Infinity, checkLocks = false, checkForkliftGap = false, checkPlaces = false, off = [] } = {}) {
  for (const c of off) if (c !== "C") throw new Error(`movementWatch: check ${c} cannot be switched off`);
  const offC = off.includes("C");
  const w = {
    off: [...off],
    pos: new Map(), lastMoveAt: 0, g1: null, stalls: new Map(), episodes: [],
    flStalls: new Map(), forkliftEpisodes: [],
    occupancyEpisodes: [], lastPickAt: new Map(), lastStop: new Map(), keyAt: new Map(), prevT: null,
    queueJoin: new Map(), inAisle: new Set(), overtakes: 0, overtakeExamples: [],
    silent: new Map(), silentEpisodes: [], silentMax: 0, silentHist: new Map(),
    lockViolations: [], lockViolationTicks: 0, gapViolations: [], gapViolationTicks: 0,
    personHits: [], personHitTicks: 0, places: new Map(), found: { C: { ticks: 0, first: null }, K: { ticks: 0, first: null }, J: { ticks: 0, first: null }, X: { ticks: 0, first: null }, D: { ticks: 0, first: null }, S: { ticks: 0, first: null } },
  };

  // A reset() restarts the gridlock clock (simTime goes back to 0); per-agent stall records are kept, their
  // keys change with the new phases.
  w.restart = (sim) => {
    w.pos.clear(); w.lastMoveAt = sim.simTime; w.silent.clear(); w.prevT = null; w.queueJoin.clear(); w.inAisle = new Set();
  };

  // Two clocks per agent since its last route progress: the total, and the stall time = total minus the
  // ticks spent in a long-occupancy wait. A stall (G1b / G1f) is gridlockSec of stall time; a wait that has
  // gone gridlockSec in all and is an occupancy wait now is listed as LO. An LO episode whose stall time
  // later reaches gridlockSec ends and becomes a stall.
  function trackStall(sim, map, a, t, inScope, out, dt, key) {
    let st = map.get(a.id);
    if (!st) { st = { key: null, lastAt: t, stallSec: 0, current: null, episodes: [], occWith: null }; map.set(a.id, st); }
    if (key !== st.key) {
      st.key = key; st.lastAt = t; st.stallSec = 0; st.occWith = null;
      if (st.current) { st.current.end = t; st.current = null; }
      return;
    }
    const occ = inScope ? occupancyWait(sim, a, t, w.lastPickAt) : null;
    if (occ) st.occWith = occ; else st.stallSec += dt;
    if (!inScope) return;
    const ep = (kind, at, extra) => ({ agent: a.id, at, end: null, reason: a.blockedReason || a.phase, kind, phase: a.phase, ...extra });
    if (!st.current) {
      if (st.stallSec >= gridlockSec) {
        st.current = ep("stall", st.lastAt, {});
        st.episodes.push(st.current); out.push(st.current);
      } else if (occ && t - st.lastAt >= gridlockSec) {
        st.current = ep("occupancy", st.lastAt, { aisle: occ.aisle, occupant: occ.occupant });
        st.episodes.push(st.current); w.occupancyEpisodes.push(st.current);
      }
    } else if (st.current.kind === "occupancy" && st.stallSec >= gridlockSec) {
      st.current.end = t;
      st.current = ep("stall", st.lastAt, { after: "long occupancy" });
      st.episodes.push(st.current); out.push(st.current);
    }
  }

  function trackSilent(a, t, inScope, dt) {
    // Still = the pose is the one of the previous tick. Compared as numbers, not as a "x|z|heading" string:
    // the same outcome (number strings are equal exactly when the numbers are ===, -0 and 0 alike, or both
    // NaN), without formatting three numbers per agent per tick.
    let s = w.silent.get(a.id);
    if (!s) { s = { x: a.x, z: a.z, h: a.heading, run: 0 }; w.silent.set(a.id, s); }
    const still = samePose(a.x, s.x) && samePose(a.z, s.z) && samePose(a.heading, s.h);
    s.x = a.x; s.z = a.z; s.h = a.heading;
    if (inScope && still && !a.blockedReason) {
      s.run += dt;
      if (s.run > w.silentMax) w.silentMax = s.run;
      if (s.run > silentSec && !s.flagged) {
        s.flagged = { agent: a.id, at: t - s.run, phase: a.phase, x: a.x, z: a.z };
        w.silentEpisodes.push(s.flagged);
      }
    } else {
      if (s.run > 0) {
        const b = Math.min(60, Math.ceil(s.run));
        w.silentHist.set(b, (w.silentHist.get(b) || 0) + 1);
      }
      s.run = 0; s.flagged = null;
    }
  }

  // Overtake (O): a picker enters aisle X (appears in X.pickers) while another picker that joined X's queue
  // before the entrant did still waits for X (an entrant never queued joins now). A join time is kept
  // through a queue lapse while X is still the next aisle on that picker's route and it has not entered, so a
  // waiter that lost its place (lapsed) and was passed counts too. Rule F makes this impossible for
  // trolley pickers. Exempt: the foot-only return walk to staging (WarehouseSim, tryStepPicker with
  // hasTrolley false), which enters aisle cells without the rule F check: a known gap outside movement/.
  // w.queueJoin: aisle id -> (picker id -> sim time it joined that aisle's queue), each inner map in insertion
  // order (the order the checks below and the examples list see, as one flat map filtered by aisle would give).
  function trackOvertakes(sim, t) {
    const T = sim.traffic;
    const byId = new Map(sim.pickers.map((p) => [p.id, p]));
    // The next aisle on its route: the point it walks to, or the one after the corner it turns at.
    const headingFor = (p) => {
      for (let i = p && p.waypoints ? p.step : Infinity; p && i < Math.min(p.step + 3, p.waypoints ? p.waypoints.length : 0); i++) {
        const id = T.classify(p.waypoints[i].x, p.waypoints[i].z).aisleId;
        if (id) return id;
      }
      return null;
    };
    const nowIn = new Set();
    for (const [aid, aisle] of T.aisles) {
      if (!aisle.pickers.size) continue;
      const joins = w.queueJoin.get(aid);
      for (const pid of aisle.pickers) {
        nowIn.add(`${aid} ${pid}`); // one that comes out of an aisle may have the next one kept for it already
        const p = byId.get(pid);
        if (w.inAisle.has(`${aid} ${pid}`) || (p && p.phase === "to_staging")) continue;
        if (!joins) continue;
        const joinedAt = joins.get(pid) ?? t;
        const let1 = T.wentAhead && T.wentAhead.get(pid), late = let1 && let1.aisleId === aid && joinedAt <= let1.at ? let1.at : -1; // told to go first
        for (const [m, mj] of joins) {
          if (mj <= late) continue;
          if (T.placeWait && t - (T.placeWait.get(m) ?? -Infinity) < 5) continue; // somebody works at its place: later ones with a free one go in
          if (m === pid || aisle.pickers.has(m) || !(mj < joinedAt) || headingFor(byId.get(m)) !== aid) continue; // gone elsewhere meanwhile
          w.overtakes++;
          if (w.overtakeExamples.length < 20) w.overtakeExamples.push({ t, aisle: aid, entrant: pid, overtaken: m, waitingSince: mj, queued: aisle.pickerQueue.includes(m) });
        }
      }
    }
    w.inAisle = nowIn;
    for (const [aid, aisle] of T.aisles) {
      if (!aisle.pickerQueue.length) continue;
      let joins = w.queueJoin.get(aid);
      if (!joins) { joins = new Map(); w.queueJoin.set(aid, joins); }
      for (const m of aisle.pickerQueue) if (!joins.has(m)) joins.set(m, t);
    }
    for (const [aid, joins] of w.queueJoin) {
      const aisle = T.aisles.get(aid);
      if (!aisle) { w.queueJoin.delete(aid); continue; } // aisle records are rebuilt on demand after a reset
      for (const m of [...joins.keys()]) {
        if (aisle.pickerQueue.includes(m)) continue;
        if (!aisle.pickers.has(m) && headingFor(byId.get(m)) === aid) continue;
        joins.delete(m);
      }
      if (!joins.size) w.queueJoin.delete(aid);
    }
  }

  const note = (code, what) => { const f = w.found[code]; f.ticks++; f.first ||= what; };
  // The last way the trolley rolled and turned, and when it changed to the opposite one.
  function dithers(was, C, t) {
    const x = C.x - was.C.x, z = C.z - was.C.z, h = Math.atan2(Math.sin(C.heading - was.C.heading), Math.cos(C.heading - was.C.heading)), l = Math.hypot(x, z);
    const dir = was.dir ? { ...was.dir } : { x: 0, z: 0, h: 0, rolled: 0, turned: 0 }, at = (was.at || []).filter((s) => t - s < DITHER.sec);
    // rolled, turned: how far it has gone against its last way.
    if (l > 1e-3) {
      dir.rolled = x * dir.x + z * dir.z < -0.7 * l ? dir.rolled + l : 0;
      if (dir.rolled >= DITHER.roll) at.push(t);
      if (dir.rolled >= DITHER.roll || !dir.rolled) { dir.x = x / l; dir.z = z / l; dir.rolled = 0; }
    }
    if (Math.abs(h) > 1e-3) {
      dir.turned = h * dir.h < 0 ? dir.turned + Math.abs(h) : 0;
      if (dir.turned >= DITHER.turn) at.push(t);
      if (dir.turned >= DITHER.turn || !dir.turned) { dir.h = Math.sign(h); dir.turned = 0; }
    }
    return { dir, at };
  }
  // C, D, K, J, X from positions alone; S from the route as well.
  function trackPlaces(sim, pickers, t) {
    const T = sim.traffic, b = T.bounds, solids = solidsForGrid(T), men = pickers.filter((p) => p.phase !== "off_shift");
    const tote = T.carrier === "tote"; // carrier "tote" (movement/toteGrid.js): a body and its tote, no trolley to check
    const cartOf = (p) => T.motion.states.get(p.id)?.trolley || null, carts = men.map(cartOf);
    men.forEach((p, i) => {
      const C = carts[i], was = w.places.get(p.id), at = { t, id: p.id, phase: p.phase, x: +p.x.toFixed(2), z: +p.z.toFixed(2) };
      if (p.active && !C && !tote) note("J", { ...at, trolley: "none" }); // it would come out of nothing at the first step
      const turns = was && t - was.t < 0.3 && C && was.C ? dithers(was, C, t) : null;
      if (was && t - was.t < 0.3) {
        const walk = Math.hypot(p.x - was.x, p.z - was.z), roll = C && was.C ? Math.hypot(C.x - was.C.x, C.z - was.C.z) : 0, turn = C && was.C ? Math.abs(Math.atan2(Math.sin(C.heading - was.C.heading), Math.cos(C.heading - was.C.heading))) : 0;
        if (walk > JUMP.walk || roll > JUMP.cart || turn > JUMP.turn) note("J", { ...at, walk: +walk.toFixed(2), roll: +roll.toFixed(2), turn: +turn.toFixed(2) });
      }
      const wp = (p.phase === "transfer" || p.phase === "unload") && was && was.phase !== p.phase && p.waypoints ? p.waypoints[Math.min(p.step, p.waypoints.length - 1)] : null;
      if (wp && Math.hypot(wp.x - p.x, wp.z - p.z) > REACH) note("S", { ...at, place: [+wp.x.toFixed(2), +wp.z.toFixed(2)] });
      w.places.set(p.id, { t, phase: p.phase, x: p.x, z: p.z, C: C && { x: C.x, z: C.z, heading: C.heading }, dir: turns ? turns.dir : null, at: turns ? turns.at : [] });
      if (turns && turns.at.length >= DITHER.times) note("D", { ...at, times: turns.at.length });
      if (b && (p.x < b.west || p.x > b.east || p.z < b.north || p.z > b.south)) note("X", at);
      if ((C || tote) && Math.max(bodyRackOverlap(p.x, p.z, solids, BODY_R).pen, C ? trolleyRackOverlap(C.x, C.z, C.heading, solids).pen : 0) > SHALLOW) note("K", at);
      if (!offC) for (let j = 0; j < i; j++) {
        if (Math.abs(men[j].x - p.x) > 3.5 || Math.abs(men[j].z - p.z) > 3.5) continue;
        const d = pairDepth(p, C, men[j], carts[j]);
        if (d > SHALLOW) note("C", { ...at, other: men[j].id, theirs: men[j].phase, depth: +d.toFixed(3) });
      }
    });
    for (const fl of sim.forklifts) {
      const was = w.places.get(fl.id);
      if (was && t - was.t < 0.3 && (Math.hypot(fl.x - was.x, fl.z - was.z) > JUMP.truck || Math.abs(Math.atan2(Math.sin(fl.heading - was.h), Math.cos(fl.heading - was.h))) > JUMP.truckTurn)) note("J", { t, id: fl.id, phase: fl.phase, x: +fl.x.toFixed(2), z: +fl.z.toFixed(2) });
      w.places.set(fl.id, { t, phase: fl.phase, x: fl.x, z: fl.z, h: fl.heading, C: null });
    }
  }

  w.tick = (sim, dtArg) => {
    const t = sim.simTime;
    // Time since the previous observed tick (callers pass FIXED_DT; derived here so a missing argument
    // cannot turn the stall clock into NaN).
    const dt = w.prevT === null || t < w.prevT ? (Number(dtArg) || 0) : t - w.prevT;
    w.prevT = t;
    const pickers = watchedPickers(sim);
    const watchedIds = new Set(pickers.map((p) => p.id));
    const agents = [...pickers, ...sim.forklifts];
    // progressKey once per agent per tick (nothing below changes an agent): the movement check, the pick
    // clock and trackStall read the same key.
    const keys = new Map();
    const keyOf = (a) => { let k = keys.get(a); if (k === undefined) { k = progressKey(a); keys.set(a, k); } return k; };
    let moved = false, inMotion = false;
    for (const a of agents) {
      const key = keyOf(a);
      if (w.pos.get(a.id) !== key) { w.pos.set(a.id, key); moved = true; }
      if (MOTION_PHASES.has(a.phase)) inMotion = true;
    }
    // A picker taken off shift and back at staging restarts its clock when it comes back.
    for (const [id, st] of w.stalls) {
      if (watchedIds.has(id)) continue;
      if (st.current) st.current.end = t;
      w.stalls.delete(id);
    }
    for (const p of sim.pickers) {
      const k = keyOf(p);
      if (w.lastStop.get(p.id) !== k) { w.lastStop.set(p.id, k); w.keyAt.set(p.id, t); w.lastPickAt.set(p.id, t); }
      else if (p.phase === "transfer" && t - w.keyAt.get(p.id) <= (p.pickDuration || 0) + TRANSFER_SLACK) w.lastPickAt.set(p.id, t);
    }
    trackOvertakes(sim, t);
    if (checkPlaces) trackPlaces(sim, pickers, t);
    for (const p of pickers) {
      trackStall(sim, w.stalls, p, t, MOTION_PHASES.has(p.phase), w.episodes, dt, keyOf(p));
      trackSilent(p, t, p.active && PICKER_MOVE.has(p.phase), dt);
    }
    for (const fl of sim.forklifts) {
      trackStall(sim, w.flStalls, fl, t, !FORKLIFT_EXEMPT.has(fl.phase), w.forkliftEpisodes, dt, keyOf(fl));
      trackSilent(fl, t, FORKLIFT_WAIT.has(fl.phase), dt);
    }
    if (moved) {
      w.lastMoveAt = t;
      if (w.g1 && w.g1.recoveredAt === null) w.g1.recoveredAt = t;
    }
    if (!w.g1 && inMotion && t - w.lastMoveAt >= gridlockSec) {
      w.g1 = {
        at: w.lastMoveAt, detectedAt: t, recoveredAt: null,
        agents: agents.map((a) => `${a.id}:${a.phase}${a.blockedReason ? `(${a.blockedReason})` : ""}`),
      };
    }
    if (checkLocks) {
      let bad = false;
      for (const fl of sim.forklifts) {
        for (const aid of forkliftAisles(sim.traffic, fl)) {
          const a = sim.traffic.aisles.get(aid);
          if (a && a.forklift === fl.id) continue;
          bad = true;
          if (w.lockViolations.length < 20) {
            w.lockViolations.push({ t, fl: fl.id, phase: fl.phase, aisle: aid, holder: a ? a.forklift : null, pickers: a ? [...a.pickers] : [] });
          }
        }
      }
      if (bad) w.lockViolationTicks++;
    }
    if (checkForkliftGap) for (const fl of sim.forklifts) for (const p of pickers) {
      if (p.phase === "off_shift" || Math.abs(p.x - fl.x) > 5 || Math.abs(p.z - fl.z) > 5) continue;
      const depth = truckInPerson(fl, p, sim.traffic.motion.state(p.id).trolley);
      if (depth <= 0.02) continue;
      w.personHitTicks++;
      if (w.personHits.length < 20) w.personHits.push({ t, fl: fl.id, picker: p.id, depth: +depth.toFixed(3), phase: p.phase });
    }
    if (checkForkliftGap && sim.forklifts.length > 1) {
      const d = overlapDepth(forkliftBox(sim.forklifts[0]), forkliftBox(sim.forklifts[1]));
      if (d > 0) {
        w.gapViolationTicks++;
        if (w.gapViolations.length < 20) {
          w.gapViolations.push({ t, depth: +d.toFixed(3), a: `${sim.forklifts[0].phase}@${sim.forklifts[0].x.toFixed(1)},${sim.forklifts[0].z.toFixed(1)}`, b: `${sim.forklifts[1].phase}@${sim.forklifts[1].x.toFixed(1)},${sim.forklifts[1].z.toFixed(1)}` });
        }
      }
    }
  };
  return w;
}

module.exports = { createMovementWatch, occupancyWait, OCCUPANCY_PICK_SEC, TRANSFER_SLACK, MOTION_PHASES, progressKey, forkliftBox, overlapDepth, forkliftAisles };
