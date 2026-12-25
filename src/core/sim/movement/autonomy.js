"use strict";
// The autonomous move rule (config moveRule, docs/sim/autonomous-movement-ko.md): what a picker may decide by itself
// between two points of its route. The route, the picks and their order are never touched.
//
// Two-lane aisles (space.js). Each lane is claimed by stretches of the aisle axis, and two claims of different pickers
// never overlap. A picker standing holds its body and trolley; one walking holds in addition the floor it needs to
// stop; one changing lanes holds the whole way to the place where it is back in a lane it may stand in. So a pass
// starts only when it can also end, and nobody waits for another in the middle of one. Walking keeps right; picking
// is done in the lane next to the rack of the pick, the same 0.74 m from its face as in a one-lane aisle.
// Decisions use what can be seen: where people are and how they move. Never when a pick ends.
//
// Pickers decide one after the other in the order they are stepped (P1 first), each on the claims as they are then.
const { TROLLEY_HALF_L, TROLLEY_HALF_W, TROLLEY_OFFSET, BODY_RADIUS } = require("./rackClearance");
const { measureAisles, EDGE } = require("./space");
const { styleOf, PLAIN } = require("./styles");
const { Corners } = require("./corners");

const LONG = TROLLEY_OFFSET + TROLLEY_HALF_L; // m from the picker to the far end of the trolley
const CELL = 0.25; // m between the places a plan looks at
const CHANGE = 7; // cells walked while changing lanes (1.75 m)
const LAG = 4; // cells after it in which body or trolley may still reach into the lane left
const SIDEWAYS = 4; // m of walking that a sideways push over to the other lane is worth avoiding
const CREW = 3; // pickers in a two-lane aisle at once: with three, one lane always holds at most one (C)
const TOUCH = TROLLEY_HALF_W + 0.55; // m: a trolley this near a lane's middle takes part of the lane
const STOP_ROOM = 1.5; // m claimed ahead of someone walking: braking from 1.4 m/s at 1.25 m/s2, and one tick
const LOOK = 5; // m ahead in which someone standing matters
const SWING = LONG + 0.6; // m from the corridor line that a trolley turning in sweeps
const CROSS = 3.9; // m the same, when it comes in along the middle and moves over to its lane inside
const MOUTH = 0.9; // m from the corridor line: the floor every trolley turns on at an aisle end
const PATIENCE = 8; // s beside an occupied pick place before picking from the other lane
const REPLAN = 0.5; // s between two plans that found no way
const ENTER_IN = 15; // s to walk in once let in
const TURN_IN = 2.6; // m from the aisle line at which a picker turns to an aisle instead of its end point
const ALIGN = 0.8; // m from the corridor line within which routeStep.js still lines a picker up with the aisle
const PASS_MEMORY = 1.5; // s an overtake is remembered while it is not possible
const SEEN = 0.15; // m/s from which a person is seen to walk

const newCount = () => ({ tried: 0, done: 0, stopped: 0 });
// What one picker did. tried = begun, stopped = given up; those still under way are in neither done nor stopped.
const newTally = () => ({
  passes: { standing: newCount(), walking: newCount() }, // round someone standing / someone slower
  across: 0, // picks made from the far lane because the near place stayed taken
  waits: {}, // seconds held, by reason
  curves: { ...newCount(), radius: {} }, // corners walked as a curve
  corridor: newCount(), // overtakes in the corridors (index.js)
});
const add = (to, from) => {
  for (const [k, v] of Object.entries(from)) if (typeof v === "object") add(to[k] || (to[k] = {}), v); else to[k] = (to[k] || 0) + v;
  return to;
};

class Autonomy {
  constructor(grid, { seed, styled = false, work = null, ids = [] }) {
    this.grid = grid;
    this.aisles = measureAisles(grid, work);
    // Codes (TrafficGrid.aisleCode) and floor of the two-lane aisles: their lanes reach past the 0.78 m from the aisle
    // line that count as aisle elsewhere.
    this.wide = [...this.aisles.values()].filter((a) => a.lanes).map((a) => (
      { code: Number(a.id.slice(2)) * 2 + (a.id[0] === "R" ? 1 : 0), z0: a.z0, z1: a.z1 }));
    this.styles = new Map(ids.map((id) => [id, styled ? styleOf(seed, id) : PLAIN]));
    this.units = new Map(); // picker id -> its place in a two-lane aisle
    this.sides = new Map(); // "P1|P2" -> which of the two is further east, to see them go past each other
    this.views = new Map(); // picker id -> its last decision, for the floor plan
    this.corners = new Corners(this);
    this.tallies = new Map(ids.map((id) => [id, newTally()]));
    this.pairs = {
      past: 0, // walked past somebody standing, with or without a change of lane
      met: 0, // two pickers walked past each other in opposite directions
      beside: 0, // s two pickers walked side by side the same way
      together: 0, // s with two or more pickers in a two-lane aisle
    };
    grid.motion.passing = new Map();
  }

  tally(id) {
    if (!this.tallies.has(id)) this.tallies.set(id, newTally());
    return this.tallies.get(id);
  }
  // Everyone's counts together.
  get stats() { return { ...[...this.tallies.values()].reduce(add, newTally()), ...this.pairs }; }

  style(id) { return this.styles.get(id) || PLAIN; }
  // The aisle when pickers may meet in it, else null.
  shared(aisleId) {
    const a = aisleId && this.aisles.get(aisleId);
    return a && a.lanes ? a : null;
  }
  crew(aisleId) { return [...this.units.values()].filter((u) => u.aisle.id === aisleId); }

  // --- Places and claims -----------------------------------------------------------------------------------------

  // How far body and trolley reach west and east of the picker. foot: without a trolley.
  static reach(x, trolley, foot, dir) {
    if (foot) return [-BODY_RADIUS, BODY_RADIUS];
    const side = trolley && Math.abs(trolley.x - x) > 0.3 ? Math.sign(trolley.x - x) : dir;
    return side > 0 ? [-BODY_RADIUS, LONG] : [-LONG, BODY_RADIUS];
  }

  join(id, aisle, x, z, trolley, foot, dir) {
    const lane = Math.abs(z - aisle.lanes[0]) <= Math.abs(z - aisle.lanes[1]) ? 0 : 1;
    const u = {
      id, aisle, foot, x, z, dir, lane, reach: Autonomy.reach(x, trolley, foot, dir),
      state: "inside", // "entering" | "inside" | "leaving" | "out" (in the corridor, still turning at the mouth)
      end: 0, // the aisle end it is passing, -1 west or 1 east
      path: null, // [{ x, lane }] while changing lanes or passing an aisle end
      pass: null, // { over: [{ id, walking }], extra } while walking round somebody
      pushed: 0, // index in path of the last sideways push done
      run: 0, // m claimed ahead in its lane
      turned: false, // in line with the aisle, on the way in
      turnZ: undefined, // the line it turns in on (corners.js line)
      claims: [], speed: 0, goalX: null, crossed: false, planAt: 0, held: 0, outFor: 0, leaves: 0,
    };
    this.units.set(id, u);
    this.claim(u);
    return u;
  }

  release(id) {
    const u = this.units.get(id);
    if (!u) return;
    this.endPass(u, false);
    this.units.delete(id);
  }

  // Claims follow from the state, so they can be laid down again at any time.
  claim(u) {
    const { aisle, path, x, z } = u, [lo, hi] = u.reach, out = [];
    const add = (lane, a, b) => out.push({ lane, x0: Math.min(a, b) + lo, x1: Math.max(a, b) + hi });
    if (u.state !== "out") for (const lane of [0, 1]) if (Math.abs(z - aisle.lanes[lane]) < TOUCH) add(lane, x, x);
    if (path) {
      // A push sideways still to come is ahead even when the picker stands a little past its place.
      const push = this.push(u), ahead = path.filter((k, i) => (k.x - x) * u.dir > 0 || (push > 0 && i >= push));
      let from = { x, lane: path[path.length - ahead.length - 1]?.lane ?? u.lane };
      for (const k of ahead) {
        const over = k.lane !== from.lane;
        const last = path[path.length - 1].x, before = path[path.indexOf(k) - 1], sideways = before && Math.abs(k.x - before.x) < 0.01;
        const late = over && !sideways ? Math.min(LAG * CELL, Math.abs(last - k.x)) : 0;
        add(from.lane, from.x, k.x + u.dir * late);
        if (over) add(k.lane, from.x, k.x);
        from = k;
      }
      if (!ahead.length) add(from.lane, x, x);
    } else if (u.run) add(u.lane, x, x + u.dir * u.run);
    u.claims = out;
  }

  // Everyone else's claims in the aisle.
  others(u) { return this.crew(u.aisle.id).filter((o) => o !== u); }

  // Who holds the floor at an aisle end: someone on the way in or out, or a trolley sticking out of its bay. Of two
  // that stick out and both want to leave here, the first in id order goes.
  atMouth(u, end, others = this.others(u)) {
    const line = end > 0 ? u.aisle.east : u.aisle.west;
    return others.find((o) => (o.state === "entering" || o.state === "leaving" || o.state === "out") && o.end === end) ||
      others.find((o) => !(o.leaves === end && u.id < o.id) && o.claims.some((c) => (end > 0 ? c.x1 > line - MOUTH : c.x0 < line + MOUTH)));
  }

  // --- Planning --------------------------------------------------------------------------------------------------

  // Claims never overlap, so one in this picker's own lane is wholly in front of it or wholly behind.
  aheadOf(u, c, dir) { return dir > 0 ? c.x0 > u.x + u.reach[1] - 0.05 : c.x1 < u.x + u.reach[0] + 0.05; }

  // Stretches of each lane where this picker's body cannot be, given everyone else. skip: leave these out.
  blocked(u, others, gap, speed, skip = () => false) {
    const [lo, hi] = u.reach, out = [[], []];
    for (const o of others) {
      if (skip(o)) continue;
      const inFront = (o.x - u.x) * u.dir > 0;
      for (const c of o.claims) {
        let { x0, x1 } = c;
        if (c.lane === u.lane && !this.aheadOf(u, c, u.dir)) continue; // behind this picker: not in its way
        // Somebody walking will be further on. The same way: until this picker is past. Towards it: for as long as
        // the other lane would be needed.
        if (inFront && o.speed > SEEN) {
          const same = o.dir === u.dir;
          const far = same ? (Math.abs(o.x - u.x) + 2 * LONG) * o.speed / Math.max(0.01, speed - o.speed) :
            o.speed * Math.min(9, (Math.abs(o.x - u.x) / 2 + 2 * LONG + CHANGE * CELL) / Math.max(0.3, speed));
          if (o.dir > 0) x1 += far; else x0 -= far;
        }
        out[c.lane].push({ a: x0 - hi - gap, b: x1 - lo + gap, o });
      }
    }
    return out;
  }

  // The cheapest way along the aisle to goalX in lane `want` (null: either), as places where the lane changes. Null when
  // there is none. A metre costs 1, a metre on the left 1.25, a change of lane 0.8: keep right, few and short changes.
  route(u, goalX, want, blocked) {
    const dir = Math.sign(goalX - u.x) || u.dir, right = dir > 0 ? 1 : 0;
    const n = Math.max(1, Math.ceil(Math.abs(goalX - u.x) / CELL)), at = (i) => (i >= n ? goalX : u.x + dir * CELL * i);
    const free = (lane, i) => i === 0 && lane === u.lane ? true : !blocked[lane].some((b) => at(i) > b.a && at(i) < b.b);
    const brake = u.speed * u.speed / 2.5 + 0.3; // m to stand still in
    const span = Math.min(CHANGE, n), cost = [], back = [];
    for (let i = 0; i <= n; i++) { cost.push([Infinity, Infinity]); back.push([null, null]); }
    cost[0][u.lane] = 0;
    for (let i = 0; i <= n; i++) for (const lane of cost[i][0] <= cost[i][1] ? [0, 1] : [1, 0]) {
      if (cost[i][lane] === Infinity) continue;
      const relax = (j, to, c) => { if (c < cost[j][to] - 1e-9) { cost[j][to] = c; back[j][to] = { i, lane }; } };
      // Without room to walk over at an angle: push the trolley across sideways, on the spot.
      if ((i ? i * CELL >= brake : u.speed < SEEN) && free(1 - lane, i) && free(lane, i)) relax(i, 1 - lane, cost[i][lane] + SIDEWAYS);
      if (i === n) continue;
      if (free(lane, i + 1)) relax(i + 1, lane, cost[i][lane] + CELL * (lane === right ? 1 : 1.25));
      if (i + span > n) continue;
      let clear = true;
      for (let k = i; clear && k <= Math.min(n, i + span + LAG); k++) clear = (k > i + span || free(1 - lane, k)) && free(lane, k);
      if (clear) relax(i + span, 1 - lane, cost[i][lane] + span * CELL * 1.125 + 0.8);
    }
    const end = want === null ? (cost[n][right] <= cost[n][1 - right] ? right : 1 - right) : want;
    if (cost[n][end] === Infinity) return null;
    const knots = [];
    for (let i = n, lane = end; back[i][lane];) {
      const b = back[i][lane];
      knots.unshift({ x: at(i), lane, from: at(b.i), turn: b.lane !== lane });
      i = b.i; lane = b.lane;
    }
    return knots;
  }

  // What to do about the way ahead: a path to commit to, or why there is none.
  plan(u, goalX, want, speed) {
    const st = this.style(u.id), others = this.others(u), dir = Math.sign(goalX - u.x) || u.dir;
    const right = dir > 0 ? 1 : 0;
    const wall = this.blocked(u, others, st.gap, speed);
    const knots = this.route(u, goalX, want, wall);
    if (!knots) {
      // Name what is in the way: leave it out and see whether a way appears.
      const inWay = (l) => wall[l].filter((b) => (b.b - u.x) * dir > 0 && (b.a - goalX) * dir < 0 || (b.a < goalX && b.b > goalX));
      const nearest = (l) => inWay(l).sort((p, q) => Math.abs(p.o.x - u.x) - Math.abs(q.o.x - u.x))[0]?.o;
      const without = (skip) => this.route(u, goalX, want, this.blocked(u, others, st.gap, speed, skip));
      const spot = want !== null && wall[want].find((b) => b.a < goalX && b.b > goalX);
      if (spot) return { why: "spot", who: spot.o.id };
      const coming = others.find((o) => o.speed > SEEN && o.dir !== dir && (o.x - u.x) * dir > 0);
      if (coming && without((o) => o === coming)) return { why: "oncoming", who: coming.id };
      const ahead = nearest(u.lane), beside = nearest(1 - u.lane);
      if (ahead && ahead.speed > SEEN && ahead.dir === dir) return { why: "pace", who: ahead.id };
      if (beside && beside !== ahead && without((o) => o === beside)) return { why: "beside", who: beside.id };
      return { why: "rejoin", who: (ahead || beside || others[0])?.id };
    }
    // Commit up to the first place it may stay: back on the right, or in the lane it wants, with no change to come.
    const first = knots.findIndex((k) => k.turn);
    if (first < 0) return { straight: true };
    if (Math.abs(knots[first].from - u.x) > 1) return { straight: true };
    let last = first;
    for (let i = first + 1; i < knots.length; i++) {
      if (knots[i].turn) last = i;
      else if (knots[last].lane === right && Math.abs(knots[i].x - knots[last].x) > 1) break;
    }
    if (knots[last].lane !== right && knots[last].lane !== want) last = knots.length - 1;
    const path = [];
    for (let i = 0; i <= last; i++) {
      if (knots[i].turn) path.push({ x: knots[i].from, lane: 1 - knots[i].lane }, { x: knots[i].x, lane: knots[i].lane });
      else if (i === last) path.push({ x: knots[i].x, lane: knots[i].lane });
    }
    const end = path[path.length - 1].x;
    const over = others.filter((o) => (o.x - u.x) * dir > 0 && (o.x - end) * dir < 0 && o.state === "inside" && o.dir * o.speed * dir > -SEEN);
    return { path, over: over.map((o) => ({ id: o.id, walking: o.speed > SEEN })), left: knots[first].lane !== right };
  }

  endPass(u, finished) {
    if (!u.pass) return;
    for (const p of u.pass.over) {
      const o = this.units.get(p.id), count = this.tally(u.id).passes[p.walking ? "walking" : "standing"];
      // Done: this picker is further on than the other now, or the other has left the aisle behind it.
      if (finished && (!o || (u.x - o.x) * u.dir > 0)) count.done++; else count.stopped++;
    }
    u.pass = null;
  }

  // --- Aisle ends ------------------------------------------------------------------------------------------------

  // May this picker walk in now? Null when it may (it then holds its way in), else who or what it waits for. The
  // arrival queue, closures and forklifts are checked by the caller.
  enter(id, aisle, x, z, dir, goalX, foot, pull) {
    const crew = this.crew(aisle.id), end = -dir, line = end > 0 ? aisle.east : aisle.west;
    if (crew.length >= CREW) return { why: "full", who: crew[0].id };
    // Out before in: whoever is close to this end and on the way out goes first.
    const out = crew.find((o) => o.leaves === end && Math.abs(o.x - line) < LOOK);
    if (out) return { why: "mouth", who: out.id };
    const lane = dir > 0 ? 1 : 0;
    const u = this.join(id, aisle, x, z, null, foot, pull ? -dir : dir);
    u.dir = dir; u.lane = lane; u.state = "entering"; u.end = end;
    // Far enough in for body and trolley to be clear of the turning floor, or up to its first pick.
    const deep = line + dir * (MOUTH + (pull ? LONG : BODY_RADIUS) + STOP_ROOM);
    const stop = goalX !== null && (goalX - deep) * dir < 0 ? goalX : deep;
    u.path = [{ x: line, lane }, { x: stop, lane }];
    // The trolley swings over the end of the other lane as well.
    u.turnZ = this.corners.line(id, z, { x: dir, z: 0 }, aisle, lane, pull);
    const swing = line + dir * (u.turnZ === aisle.lanes[lane] && Math.abs(z - aisle.mid) > 0.3 ? SWING : CROSS);
    u.claims = [{ lane, x0: Math.min(line, stop) + u.reach[0], x1: Math.max(line, stop) + u.reach[1] },
      { lane: 1 - lane, x0: Math.min(line, swing), x1: Math.max(line, swing) }];
    const other = this.atMouth(u, end);
    const hit = other && other.state !== "inside" ? other : crew.find((o) => o.claims.some((c) =>
      u.claims.some((d) => c.lane === d.lane && c.x0 < d.x1 + 0.1 && c.x1 > d.x0 - 0.1)));
    if (!hit) return null;
    this.units.delete(id);
    return { why: "mouth", who: hit.id };
  }

  // --- Walking ---------------------------------------------------------------------------------------------------

  // One tick inside. me: { x, z, trolley, foot }; goal: { x, lane, exit } with exit -1 / 1 for the end it leaves by.
  // Returns where to walk: { x, z } or hold with why and who, and arrived.
  drive(u, me, goal, dt, speed) {
    const { aisle } = u, now = this.grid.now;
    u.x = me.x; u.z = me.z;
    const line = goal.exit > 0 ? aisle.east : aisle.west;
    if (u.path) {
      const end = u.path[u.path.length - 1];
      if ((end.x - me.x) * u.dir <= 0.12 && Math.abs(aisle.lanes[end.lane] - me.z) <= 0.12) {
        u.lane = end.lane;
        u.path = null;
        if (u.state === "entering") u.state = "inside";
        this.endPass(u, true);
      }
    }
    u.leaves = goal.exit;
    if (u.goalX !== goal.x) { u.goalX = goal.x; u.held = 0; u.crossed = false; }
    if (!u.path) {
      u.dir = Math.sign(goal.x - me.x) || u.dir;
      u.reach = Autonomy.reach(me.x, me.trolley, me.foot, u.dir);
      const front = u.dir > 0 ? u.reach[1] : -u.reach[0];
      // On the way out the last place to stand is short of the turning floor.
      const gate = goal.exit ? line - goal.exit * (MOUTH + front + 0.15) : goal.x;
      // Kept from its place this long, it takes the place across from it.
      const long = u.why === "spot" && u.held >= PATIENCE * this.style(u.id).patience;
      const passed = goal.exit && (gate - me.x) * goal.exit <= 0;
      let target = passed ? me.x : gate, want = goal.exit || long ? null : goal.lane;
      u.run = 0;
      this.claim(u);
      if (goal.exit && Math.abs(gate - me.x) * (passed ? 0 : 1) < STOP_ROOM) {
        const by = this.atMouth(u, goal.exit) || this.inLane(u, line)?.o;
        if (!by) {
          u.path = [{ x: line - goal.exit * 0.75, lane: u.lane }];
          u.state = "leaving"; u.end = goal.exit;
          this.claim(u);
          return this.follow(u, me);
        }
        if (passed || Math.abs(gate - me.x) < 0.1) return this.hold(u, me, dt, { why: "mouth", who: by.id });
      }
      if (!goal.exit) {
        if (Math.abs(goal.x - me.x) <= 0.14 && Math.abs(me.z - aisle.lanes[u.lane]) <= 0.14 &&
          (u.lane === goal.lane || long)) {
          // The sim may still refuse to begin (TrafficGrid.tryStepPicker): `held` stays, so that it asks again.
          if (u.lane !== goal.lane && !u.crossed) { u.crossed = true; this.tally(u.id).across++; }
          return { arrived: true, x: me.x, z: me.z };
        }
      }
      // Someone in the way, a pick in the other lane, or the left lane to get out of: look for a way round. Somebody
      // walking on as fast as this picker is not in the way.
      const right = u.dir > 0 ? 1 : 0, ahead = this.inLane(u, me.x + Math.sign(target - me.x) * Math.min(LOOK, Math.abs(target - me.x)));
      const slow = ahead && !(ahead.o.speed > SEEN && ahead.o.dir === u.dir && ahead.o.speed > speed - 0.1);
      let plan = null;
      if ((slow || (want !== null && want !== u.lane) || (goal.exit && u.lane !== right)) && Math.abs(target - me.x) > 0.02 || (want !== null && want !== u.lane)) {
        if (now >= u.planAt) {
          plan = this.plan(u, target, want, speed);
          u.last = plan;
          if (plan.path) {
            u.path = plan.path; u.pushed = 0;
            this.commit(u, plan);
            return this.follow(u, me);
          }
          u.planAt = now + (plan.why ? REPLAN : 0);
        } else plan = u.last;
      } else u.last = null;
      // Otherwise on in this lane, as far as it is free.
      const limit = ahead ? ahead.at : target, dir = Math.sign(target - me.x);
      const to = (limit - target) * dir < 0 ? limit : target, room = Math.max(0, (to - me.x) * dir);
      this.look(u, plan, ahead);
      if (room > 0.05) {
        u.run = Math.min(room, STOP_ROOM);
        this.claim(u);
        u.held = 0;
        return { x: me.x + dir * Math.min(room, 0.9), z: aisle.lanes[u.lane] };
      }
      const why = plan && plan.why ? plan : { why: ahead ? "ahead" : "spot", who: ahead?.o.id };
      return this.hold(u, me, dt, why);
    }
    this.claim(u);
    return this.follow(u, me);
  }

  // The first claim in this picker's lane between it and x: { o, at } with `at` the last place before it.
  inLane(u, x) {
    const dir = Math.sign(x - u.x) || u.dir, gap = this.style(u.id).gap, [lo, hi] = u.reach;
    let best = null;
    for (const o of this.others(u)) for (const c of o.claims) {
      if (c.lane !== u.lane || !this.aheadOf(u, c, dir)) continue;
      const at = dir > 0 ? c.x0 - hi - gap : c.x1 - lo + gap;
      if ((at - x) * dir >= 0) continue; // past x
      if (!best || (at - best.at) * dir < 0) best = { o, at };
    }
    return best;
  }

  commit(u, plan) {
    this.claim(u);
    u.held = 0;
    if (plan.over.length) {
      u.pass = { over: plan.over };
      for (const p of plan.over) this.tally(u.id).passes[p.walking ? "walking" : "standing"].tried++;
    }
    this.look(u, plan, null);
  }

  // Index in the path of the next sideways push (two places at the same x), or -1.
  push(u) {
    return u.path.findIndex((k, i) => i > u.pushed && k.lane !== u.path[i - 1].lane && Math.abs(k.x - u.path[i - 1].x) < 0.01);
  }

  // On the committed way: a point a little ahead on it, moving over smoothly between two lanes.
  follow(u, me) {
    const { path, aisle, dir } = u, end = path[path.length - 1];
    const push = this.push(u);
    if (push > 0 && (path[push].x - me.x) * dir < 0.9) {
      const to = path[push];
      if (Math.abs(to.x - me.x) < 0.15 && Math.abs(me.z - aisle.lanes[to.lane]) <= 0.12) u.pushed = push;
      else return { x: to.x, z: aisle.lanes[Math.abs(to.x - me.x) < 0.15 ? to.lane : path[push - 1].lane], leaving: false };
    }
    let x = me.x + dir * 0.9;
    if ((x - end.x) * dir > 0) x = end.x;
    let from = null, to = path[0];
    if (Math.abs(end.x - me.x) < 0.05) from = to = end;
    else for (const k of path) { to = k; if (k === end || (k.x - x) * dir > 1e-6) break; from = k; }
    const a = from ? aisle.lanes[from.lane] : aisle.lanes[to.lane], b = aisle.lanes[to.lane];
    const t = from && Math.abs(to.x - from.x) > 1e-6 ? Math.max(0, Math.min(1, (x - from.x) / (to.x - from.x))) : 1;
    return { x, z: a + (b - a) * t * t * (3 - 2 * t), leaving: u.state === "leaving" };
  }

  hold(u, me, dt, { why, who }) {
    u.held += dt;
    u.why = why;
    const { waits } = this.tally(u.id);
    waits[why] = (waits[why] || 0) + dt;
    return { hold: true, x: me.x, z: me.z, why, who };
  }

  // --- What the floor plan shows ------------------------------------------------------------------------------------

  // The ways a picker compared, in the order straight on, the other side, waiting. Kept until its next decision.
  look(u, plan, ahead) {
    if (!plan && !ahead) return;
    const right = u.dir > 0 ? 1 : 0, side = u.lane === right ? "left" : "right", go = Boolean(plan && plan.path);
    const blocker = ahead ? ahead.o.id : plan?.over?.[0]?.id ?? null;
    // Why it goes over: round somebody, to the rack of its pick, or back to the right.
    const reason = !go ? null : plan.over.length ? "pass" : side === "left" ? "rackSide" : "keepRight";
    const lanes = u.aisle.lanes, from = { x: u.x, z: u.z };
    this.views.set(u.id, {
      at: this.grid.now, place: u.aisle.id, kind: "aisle", chosen: go ? side : ahead && Math.abs(ahead.at - u.x) < 0.05 ? "wait" : "straight",
      options: [
        { key: "straight", ok: !blocker && !go, why: blocker ? (ahead?.o.speed > SEEN ? "slower" : "taken") : reason, who: blocker },
        { key: side, ok: go || Boolean(plan && plan.straight), why: go ? reason : plan?.why ?? (plan?.straight ? "later" : "pace"), who: go ? plan.over[0]?.id ?? null : plan?.who ?? null },
        { key: "wait", ok: true, why: null, who: null },
      ],
      path: go ? [from, ...plan.path.map((k) => ({ x: k.x, z: lanes[k.lane] }))] : [from, { x: ahead ? ahead.at : u.x, z: lanes[u.lane] }],
    });
  }

  // --- Once a tick, before anyone moves -------------------------------------------------------------------------------

  begin(pickers, dt) {
    for (const p of pickers) {
      const u = this.units.get(p.id);
      if (!u) continue;
      u.run = Math.max(0, u.run - Math.abs(p.x - u.x)); // the floor already walked
      const s = this.grid.motion.state(p.id);
      u.speed = Math.hypot(s.vx, s.vz);
      u.x = p.x; u.z = p.z;
      if (u.state === "out") {
        // Off the turning floor once it has walked along the corridor, or after a while in any case: from then on it
        // is one of the people in the corridor.
        u.outFor += dt;
        if (Math.abs(p.z - u.outZ) > 0.6 || u.outFor > 4) this.units.delete(p.id);
        continue;
      }
      const line = u.end > 0 ? u.aisle.east : u.aisle.west;
      if (u.state === "leaving" && Math.abs(p.x - line) <= EDGE) { this.left(u); continue; }
      if (u.state === "entering" && Math.abs(p.x - line) <= EDGE) {
        // Let in but kept in the corridor by other people: give the place up and queue again.
        if ((u.outFor += dt) > ENTER_IN) this.units.delete(p.id);
        continue;
      }
      if (u.state !== "entering") u.reach = Autonomy.reach(p.x, s.trolley, u.foot, u.dir);
      this.claim(u);
    }
    for (const p of pickers) if (!p.active || p.phase !== "travel") this.corners.end(p.id, false);
    this.overtakes(pickers);
    this.measure(dt);
  }

  // Overtakes in the corridors: begun in Movement.step, over when the other is behind, or when it has not been tried for
  // a while (the other turned off or sped up, or somebody came the other way).
  overtakes(pickers) {
    const { motion } = this.grid;
    for (const [id, o] of motion.passing) {
      const a = pickers.find((p) => p.id === id), b = pickers.find((p) => p.id === o.who), s = motion.state(id), count = this.tally(id).corridor;
      if (!a || !b) { motion.passing.delete(id); continue; }
      if (!o.began) { o.began = true; count.tried++; }
      const along = (b.x - a.x) * s.ux + (b.z - a.z) * s.uz, gone = !a.active || !b.active || this.grid.aisleIdAt(a.x, a.z) !== null;
      if (along >= -0.3 && !gone && s.clock - o.seen < PASS_MEMORY) continue;
      count[along < -0.3 && Math.hypot(b.x - a.x, b.z - a.z) < 4 ? "done" : "stopped"]++;
      motion.passing.delete(id);
    }
  }


  // A route point at an aisle end that is only there to turn at, once this picker need not walk to it any more: it has
  // come out of a two-lane aisle there, or the next leg goes into one close by.
  passed(id, x, z, route, step) {
    const wp = route[step], next = route[step + 1];
    if (!wp || !next || wp.stopIndex >= 0) return false;
    const grid = this.grid, u = this.units.get(id), at = grid.classify(wp.x, wp.z);
    if (at.kind !== "corridor" || grid.classify(x, z).kind !== "corridor" || Math.abs(wp.x - x) > EDGE) return false;
    if (Math.abs(wp.x - x) > ALIGN) return Boolean(u && u.state === "out" && Math.abs(wp.z - u.aisle.cz) < 0.5);
    if (u && u.state === "out" && Math.abs(wp.z - u.aisle.cz) < 0.5) return true;
    const to = grid.classify(next.x, next.z);
    const id2 = to.kind === "aisle" ? to.aisleId : Math.abs(next.x - wp.x) > 3 ? grid.classify((wp.x + next.x) / 2, next.z).aisleId : null;
    const a = this.shared(id2);
    return Boolean(a) && Math.abs(next.z - wp.z) < 0.5 && Math.abs(z - a.cz) < TURN_IN;
  }

  // Counts what people did, from where they are and not from what they planned.
  measure(dt) {
    const inside = [...this.units.values()].filter((u) => u.state === "inside" || u.state === "leaving");
    const seen = new Set();
    for (let i = 0; i < inside.length; i++) for (let j = i + 1; j < inside.length; j++) {
      const a = inside[i], b = inside[j];
      if (a.aisle !== b.aisle) continue;
      const key = `${a.id}|${b.id}`, side = Math.sign(a.x - b.x), before = this.sides.get(key);
      seen.add(key);
      if (before && side && side !== before) {
        if (a.speed > SEEN && b.speed > SEEN) { if (a.dir !== b.dir) this.pairs.met++; } else this.pairs.past++;
      }
      if (side) this.sides.set(key, side);
      if (a.speed > SEEN && b.speed > SEEN && a.dir === b.dir && Math.abs(a.x - b.x) < LONG) this.pairs.beside += dt;
    }
    for (const key of this.sides.keys()) if (!seen.has(key)) this.sides.delete(key);
    for (const a of this.aisles.values()) if (a.lanes && inside.filter((u) => u.aisle === a).length > 1) this.pairs.together += dt;
  }

  // The body has reached the corridor.
  left(u) {
    this.endPass(u, true);
    u.state = "out"; u.outZ = u.z; u.outFor = 0; u.path = null; u.run = 0; u.claims = [];
  }

  // Overlapping claims of two pickers, which must never exist (tests).
  conflicts() {
    const out = [], list = [...this.units.values()];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (list[i].aisle === list[j].aisle)
      for (const c of list[i].claims) for (const d of list[j].claims)
        if (c.lane === d.lane && Math.min(c.x1, d.x1) - Math.max(c.x0, d.x0) > 0.01) out.push([list[i].id, list[j].id, c.lane]);
    return out;
  }
}

module.exports = { Autonomy, CREW };
