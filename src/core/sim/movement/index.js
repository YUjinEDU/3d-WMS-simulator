"use strict";

const { evaluateFollowingAndOvertake } = require("./following");
const { ensureCart } = require("./cart");

// Coordinates are metres in Three's x,z floor plane. Right of +x is +z.
const { buildDefaultParams, crowdSlowdown } = require("../parameters");
const RIGHT = 1;
const HORIZON = 3.9;
// Two 28 cm body radii plus a surface buffer. Reserve an extra few cm
// for a changing approach angle during braking.
const PERSONAL_SPACE = .55;
const SEPARATION = 2 * .28 + PERSONAL_SPACE;
const CLEARANCE = 1.25;
const PITCH = 1.18;
// Speed floor a right-of-way grant leaves against the named peer (step 2.5a, C: a slow creep).
const ROW_CRAWL = .35;
// m from a picker to one standing ahead of it in a narrow aisle under the move rule "autonomous": the trolley reaches
// 1.62 m, a body 0.28 m. The original 1.65 m lets the trolley touch the other's legs.
const NOSE = 1.95;
const FACE_RATE = 2.4; // rad/s: a body turning on the spot
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const angle = a => Math.atan2(Math.sin(a), Math.cos(a));

function queueSpot(i) {
  return { x: i * PITCH, z: .1 * Math.sin(i * 1.6) };
}

// Aim tangent to the predicted occupied slot. When a neighbour will reach
// their destination first, extrapolating beyond it cuts the corner too soon.
function queueTangent(a, b, distance, pace, ux, uz) {
  const look = Math.min(2.2, distance / pace);
  const stop = b.destination;
  const stopping = stop && Math.hypot(stop.x-b.x, stop.z-b.z) < pace*look + .45;
  const bx = stopping ? stop.x-a.x : b.x-a.x + b.vx*look;
  const bz = stopping ? stop.z-a.z : b.z-a.z + b.vz*look;
  const ahead = bx*ux + bz*uz, offset = bz*ux - bx*uz;
  if (ahead <= 0 || ahead >= distance || Math.abs(offset) >= SEPARATION) return 0;
  const tangent = Math.asin(Math.min(1, SEPARATION / Math.hypot(bx,bz)));
  return (offset < 0 ? 1 : -1) * (tangent - Math.atan2(Math.abs(offset), ahead));
}

function shouldYield(a, state, b) {
  const theirs = b.arrival ?? Infinity, ours = state.arrival ?? Infinity;
  if (theirs !== ours) return theirs < ours;
  // Loaded trolley has right of way over empty/less-loaded picker.
  const loadA = a.load || 0, loadB = b.load || 0;
  if (loadA !== loadB) return loadB > loadA;
  // Picker already mid-turn clears the corner first.
  const turnA = a.turning ? 1 : 0, turnB = b.turning ? 1 : 0;
  if (turnA !== turnB) return turnB > turnA;
  // Default through route runs along X.
  const ownPriority = a.priority ?? Number(Math.abs(state.ux) > Math.abs(state.uz));
  const peerPriority = b.priority ?? Number(Math.abs(b.ux) > Math.abs(b.uz));
  if (peerPriority !== ownPriority) return peerPriority > ownPriority;
  // Right-of-way from the right (right of +X is +Z) breaks asymmetric ties.
  const x = b.x - a.x, z = b.z - a.z;
  const bFromRight = x * (-state.uz) + z * state.ux > 0.25;
  const aFromRight = (-x) * (-b.uz) + (-z) * b.ux > 0.25;
  if (bFromRight !== aFromRight) return bFromRight;
  return b.id < a.id;
}

// Every field of a motion state, in one fixed order, so all states share one hidden class (the per-tick code
// that reads them stays optimised). A field that is not set yet is undefined, which reads, tests (== null,
// ??, ||) and digests (scripts/research/sim_clone.js) the same as an absent one.
function newMotionState(phase) {
  return {
    vx: 0, vz: 0, clock: 0, phase,
    ux: undefined, uz: undefined, destination: undefined, ttc: undefined, junction: undefined, heading: undefined,
    overtaking: undefined, alarm: undefined, signal: undefined, pause: undefined, arrival: undefined, row: undefined,
    entry: undefined, clearFor: undefined, rev: undefined, tmode: undefined, over: 0, overAt: undefined, overDir: 0, heldBy: undefined, heldFor: 0, heldRank: 0, wish: undefined, idle: undefined, given: undefined, drift: undefined, still: undefined, prevHeading: undefined, stuckFor: 0, noPlace: -1, noWay: -1, tried: undefined, truckFor: 0, out: undefined, inRow: false, walkedAt: -1, turned: undefined, backs: undefined, leg: undefined, swing: undefined, course: undefined, roomAt: -1,
    trolley: undefined, prevTrolley: undefined, trolleyFresh: undefined,
  };
}

class Movement {
  constructor(seed = 9173) {
    this.seed = seed;
    this.states = new Map();
    this.epoch = 0;
    this.horns = 0;
    this.alerts = 0;
    this.crowdSlowdown = crowdSlowdown(buildDefaultParams()); // WarehouseSim sets it from its config
    this.overtakes = 0;
    // Move rule "autonomous": picker id -> { who, dir, seen }, whom it is overtaking in a corridor and on which side.
    this.passing = undefined;
  }

  state(id) {
    if (!this.states.has(id)) {
      let h = this.seed;
      for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
      this.states.set(id, newMotionState((h >>> 0) / 4294967296 * 6.28));
    }
    return this.states.get(id);
  }

  // A picker who starts to work stands behind its trolley from the first moment: nobody else takes that place.
  takeTrolley({ id, x, z, heading }) {
    ensureCart(this.state(id), x, z, -heading);
  }

  stop(id) {
    const s = this.state(id);
    s.vx = s.vz = 0;
  }

  // The picker is done with what it did: nothing of its walk is left but how it stands with its trolley.
  settle(id) {
    const old = this.states.get(id);
    if (!old) return;
    this.states.delete(id);
    const s = this.state(id);
    s.heading = old.heading; s.tmode = old.tmode; s.trolley = old.trolley;
  }

  // The picker turns its body to `heading` where it stands, the trolley stays. Returns the heading it has now.
  face(id, heading, dt) {
    const s = this.state(id), d = angle(heading - (s.heading ?? heading)), most = FACE_RATE * dt;
    s.heading = Math.round(angle((s.heading ?? heading) + clamp(d, -most, most)) * 1e10) / 1e10;
    return s.heading;
  }

  // WarehouseSim refused the step routeStep proposed (cell lock, queue): the body stays, so the trolley pose
  // computed for that step is undone (routeStep.finalizeStep keeps the previous one in prevTrolley).
  rejectStep(id, heading) { // the heading the picker keeps (`heading` when it has none yet)
    const s = this.state(id);
    s.vx = s.vz = 0;
    if (s.prevTrolley !== undefined && s.trolleyFresh) { s.trolley = s.prevTrolley; s.heading = s.prevHeading; }
    s.trolleyFresh = false;
    return s.heading ?? heading;
  }

  // Freeze velocities before iterating the fleet so iteration order cannot confer priority.
  // `fixed`: every peer is a simPeer() (below); the copy then has one hidden class and the same values as the
  // general form, whose spread lets any own key of the peer override (the movement scenes pass whole agents).
  snapshot(peers, fixed = false) {
    this.epoch++;
    const n = peers.length;
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = peers[i];
      const s = this.state(p.id);
      const id = p.id;
      const isVehicle = typeof id === "string" && id.charCodeAt(0) === 70 && id.charCodeAt(1) === 76;
      if (fixed) {
        // A simPeer's undefined vx / vz is a key the spread would not have copied: the state's velocity stands.
        out[i] = {
          vx: p.vx === undefined ? s.vx : p.vx, vz: p.vz === undefined ? s.vz : p.vz, ux: s.ux, uz: s.uz,
          destination: s.destination, arrival: s.arrival, vehicle: isVehicle, pull: s.tmode === "pull",
          id, x: p.x, z: p.z, path: p.path, pathIdx: p.pathIdx, load: p.load, turning: p.turning, offRoute: p.offRoute,
        };
        continue;
      }
      out[i] = {
        vx: s.vx, vz: s.vz, ux: s.ux, uz: s.uz, destination: s.destination,
        arrival: s.arrival, vehicle: isVehicle, pull: s.tmode === "pull", ...p,
      };
    }
    return out;
  }

  step(a, peers, goal, dt, pace = 1.15) {
    const s = this.state(a.id);
    const dx = goal.x - a.x, dz = goal.z - a.z;
    const distance = Math.hypot(dx, dz);
    const ux = dx / (distance || 1), uz = dz / (distance || 1);
    s.ux = ux; s.uz = uz; s.destination = goal;
    const vehicle = a.vehicle, cart = a.cart;
    const accel = vehicle ? .65 : cart ? 1.25 : 1.65;
    const turn = vehicle ? .72 : cart ? (a.narrowTurn && Math.hypot(s.vx, s.vz) < .35 ? 2.4 : 1.45) : 2.4;
    const old = Math.hypot(s.vx, s.vz);
    s.clock += dt;
    let speed = pace * (1 + .025 * Math.sin(s.phase));
    let lateral = .025 * Math.sin(.8 * s.clock + s.phase);
    let crowd = 0, alarm = false, signal = false;
    s.ttc = Infinity;
    if (a.junction && !s.junction) this.horns += Number(!!vehicle);
    s.junction = a.junction;
    const passing = this.passing && cart ? this.passing.get(a.id) : undefined;
    let passDir = 0;
    let lane = 0, bend = 0, spacing = 0, activeOvertakeId = null, stoppedBehind = null;
    // limiter: the peer that last lowered the speed cap, i.e. the binding one; reported when the agent
    // ends up standing so every stop names what it waits for. A right-of-way grant from the deadlock
    // guard (TrafficGrid.grantRightOfWay) lets this walker creep past one named peer for a few seconds:
    // that peer may not cap its speed below ROW_CRAWL, but lateral avoidance still applies.
    let limiter = null;
    const row = s.row && s.clock < s.row.until ? s.row : null;
    for (const b of peers) {
      const capBefore = speed;
      try {
      if (b.id === a.id || b.active === false) continue;
      if (b.offRoute && !a.inStaging) continue;
      const x = b.x - a.x, z = b.z - a.z;
      const d = Math.hypot(x,z);
      if (d > 9) continue;
      if (d < 2.2 && !b.parked && !b.offRoute) crowd++;
      const along = x*ux + z*uz, side = z*ux - x*uz;
      const relative = pace - b.vx*ux - b.vz*uz;
      const t = along / Math.max(.01, relative);
      if (vehicle || b.vehicle) {
        const safe = 1.75 + .28 + CLEARANCE;
        // Somebody who stands beside its way (aside.js): past at walking pace.
        if (vehicle && Math.hypot(b.vx, b.vz) < .05 && Math.abs(side) > .5 + .28 + .25) {
          if (d < 3.5) speed = Math.min(speed, .72);
          continue;
        }
        if (vehicle && d < safe && old > .01) alarm = true;
        // Fork overhang is longitudinal. Test the swept width through
        // the current leg, including a walker entering before the rear clears.
        const strip = .5 + .28 + CLEARANCE;
        const lateralSpeed = b.vz*ux - b.vx*uz;
        const look = Math.min(HORIZON, (distance+1.3)/pace, (along+1.3)/Math.max(.01,relative));
        const enters = side*lateralSpeed < 0 && Math.abs(side)-Math.abs(lateralSpeed)*look < strip;
        const conflict = along > 0 && (vehicle
          ? along < distance+safe && (Math.abs(side) < strip || enters)
          : Math.abs(side) < safe);
        const beside = along > -1.3 && along <= 0 && Math.abs(side) < strip;
        if (d < 6 && (!vehicle || conflict || beside)) speed = Math.min(speed, .72);
        if (conflict && d < 7) {
          signal = true;
          // A truck creeps up to somebody who stands, as far as there is room (vehicles.js inTheWay measures it).
          const creep = vehicle && Math.hypot(b.vx,b.vz) < .05 ? .3 : 0;
          if (vehicle || Math.hypot(b.vx,b.vz) > .01) speed = Math.min(speed, Math.max(creep, (d-safe)*.75));
          if (!vehicle) lane = RIGHT * .52;
          s.ttc = Math.min(s.ttc,t);
        }
        continue;
      }
      if (along < -.8) continue;
      if (b.offRoute && a.inStaging) {
        if (d < 1.5 && Math.abs(side) < .85) {
          const dir = Math.abs(side) < .1 ? RIGHT : side < 0 ? 1 : -1;
          lane = clamp(lane + dir * clamp(1.2 - Math.abs(side), 0, .75), -1.1, 1.1);
        }
        continue;
      }
      const open = !a.narrow && !a.queue && !cart && !vehicle;
      const followRes = evaluateFollowingAndOvertake(a, b, peers, {
        along, side, ux, uz, pace, relative, open, SEPARATION, RIGHT, speed, lane, ttc: s.ttc,
        keep: passing && passing.who === b.id ? passing.dir : 0, nose: this.passing ? NOSE : 0, accel, dt,
      });
      if (followRes.handled) {
        speed = followRes.speed;
        lane = followRes.lane;
        s.ttc = followRes.ttc;
        if (followRes.overtakeId) { activeOvertakeId = followRes.overtakeId; passDir = followRes.passDir; }
        if (followRes.blockedByStopped) stoppedBehind = followRes.blockedByStopped;
        continue;
      }
      // Close-range open-floor repulsion so unloaded walkers curve around nearby/dwelling peers.
      if (open && !b.parked && d > .01 && d < 1.55 && along > -.2) {
        const dir = Math.abs(side) < .1 ? RIGHT : side < 0 ? 1 : -1;
        lane = clamp(lane + dir * clamp((1.55 - d) * 1.5, 0, 1.35), -1.35, 1.35);
      }
      // Bound closing speed in the direction of the neighbour, including for
      // parallel followers whose small relative speed makes TTC unreliable.
      if (!b.parked && !a.narrow && (a.queue || along > 0) && d > 0 && d < 2.6) {
        const radial = (x*b.vx + z*b.vz) / d;
        const following = relative < pace * .8 && Math.abs(side) < .85;
        if (a.queue && d > .01) {
          // Side-by-side approaches may converge before either reaches the
          // assigned slot. Share the correction along the queue frontage.
          const closing = pace*along/d - radial;
          if (Math.abs(side) > .5 && closing > 0) {
            spacing -= Math.sign(side)*clamp(SEPARATION + .6*closing - d, 0, .25);
          }
          const deflection = queueTangent(a, b, distance, pace, ux, uz);
          if (Math.abs(deflection) > Math.abs(bend)) bend = deflection;
        }
        if (following && !a.queue) {
          const limit = (radial + (d-SEPARATION)*1.35) * d/along;
          speed = Math.min(speed, Math.max(0,limit));
        }
      }
      // Intersect intended paths, retaining right of way even while a worker
      // brakes or turns. Comparing actual velocities alone reverses priority
      // when a yielding walker slows to a stop.
      const crossing = b.uz*ux - b.ux*uz;
      if (!a.queue && !b.parked && Math.abs(crossing) > .78) {
        const otherDistance = -side/crossing;
        const here = along + otherDistance*(ux*b.ux + uz*b.uz);
        if (here > 0 && here < pace*HORIZON && otherDistance > -SEPARATION &&
            otherDistance < pace*HORIZON && !(otherDistance > 1.55 && Math.hypot(b.vx, b.vz) < .08)) {
          if (shouldYield(a, s, b)) {
            speed = Math.min(speed, Math.max(0, (here-1.25*SEPARATION)*.82));
            if (open) {
              const behind = -Math.sign(crossing) * clamp((pace*HORIZON - here) / (pace*HORIZON) * .95, 0, .95);
              lane = clamp(lane + behind, -1.35, 1.35);
            }
          }
          s.ttc = Math.min(s.ttc,here/pace);
        }
        continue;
      }
      // Anticipatory open-floor avoidance for oblique non-collinear encounters
      // (Karamouzas et al. 2014): curve proactively around predicted close passes.
      if (open && !b.parked && Math.abs(crossing) > .2) {
        const rvx = b.vx - pace*ux, rvz = b.vz - pace*uz;
        const rv2 = rvx*rvx + rvz*rvz;
        const tau = rv2 > .04 ? -(x*rvx + z*rvz) / rv2 : -1;
        if (tau > 0 && tau < HORIZON) {
          const cx = x + rvx*tau, cz = z + rvz*tau;
          const miss = Math.hypot(cx, cz);
          if (miss < 1.5*SEPARATION) {
            const cSide = cz*ux - cx*uz;
            const dir = Math.abs(cSide) < .15 ? RIGHT : cSide < 0 ? 1 : -1;
            lane = clamp(lane + dir * clamp((1.5*SEPARATION - miss) * 1.1, 0, 1.35), -1.35, 1.35);
            s.ttc = Math.min(s.ttc, tau);
          }
        }
      }
      if ((a.queue && d > distance) || t > HORIZON) continue;
      const maxCartLane = a.narrow ? .54 : .82;
      if (b.parked && !cart && Math.abs(side) < .85) {
        lane = (side < 0 ? 1 : -1) * Math.max(0, .76 - Math.abs(side));
      } else if (relative > pace * 1.35 && Math.abs(side) < (open ? 1.4 : 1.3)*SEPARATION) {
        const avoid = RIGHT * clamp((open ? 1.4 : 1.25)*SEPARATION + RIGHT * side, 0, open ? .85 : maxCartLane);
        lane = open ? clamp(lane + avoid, -1.35, 1.35) : avoid;
      } else if (Math.hypot(b.vx,b.vz) < .15 && Math.abs(side) < 1.3*SEPARATION) {
        if (open) {
          const dir = Math.abs(side) < .15 ? RIGHT : side < 0 ? 1 : -1;
          lane = clamp(lane + dir * clamp(1.3*SEPARATION - Math.abs(side), 0, 1.1), -1.35, 1.35);
        } else {
          lane = RIGHT * clamp(1.25*SEPARATION + RIGHT * side, 0, maxCartLane);
        }
      } else if (along > 0 && Math.abs(side) < .65 && relative > .01) {
        const gap = cart && !a.queue ? 2.05 : SEPARATION;
        speed = Math.min(speed, Math.max(0, pace-relative + (along-gap)*.8));
      } else continue;
      s.ttc = Math.min(s.ttc,t);
      } finally {
        if (speed < capBefore) {
          if (row && b.id === row.id && !vehicle && !b.vehicle) speed = Math.max(speed, Math.min(capBefore, ROW_CRAWL));
          else limiter = b.id;
        }
      }
    }
    if (activeOvertakeId && s.overtaking !== activeOvertakeId) this.overtakes++;
    s.overtaking = activeOvertakeId;
    if (this.passing && cart && activeOvertakeId) {
      if (!passing) this.passing.set(a.id, { who: activeOvertakeId, dir: passDir, seen: s.clock, began: false });
      else if (passing.who === activeOvertakeId) { passing.dir = passDir; passing.seen = s.clock; }
    }
    if (alarm && !s.alarm) this.alerts++;
    s.alarm = alarm;
    if (signal && !s.signal && !vehicle) s.pause = .65 + .1*Math.sin(s.phase);
    s.signal = signal;
    if (s.pause > 0 || a.wait) {
      s.pause = Math.max(0,(s.pause || 0)-dt);
      speed = 0;
    }
    if (s.ttc < Infinity) s.arrival ??= this.epoch;
    else s.arrival = undefined;
    speed /= 1 + this.crowdSlowdown*crowd;
    lateral = a.narrow && cart || vehicle || a.queue ? 0 : (lane || lateral) * Math.min(1, distance/(a.narrow || cart ? 1.3 : .6));
    const target = Math.atan2(uz,ux) + Math.atan(lateral) + bend + spacing;
    if (s.heading == null) s.heading = target;
    const delta = angle(target - s.heading);
    // Pivot from rest before accelerating into a new vehicle leg. Driving
    // while facing across a short leg can otherwise orbit the waypoint.
    if (vehicle && Math.abs(delta) > .18) speed = 0;
    // Brake into the turn, then pivot at walking pace. Budget vector acceleration
    // for rotation first and spend the remainder on tangential acceleration.
    const budget = accel*dt;
    const yawFrac = (a.passThrough || (cart && distance > 1.2)) && !vehicle ? .88 : .72;
    const omega = Math.min(turn*dt, old ? yawFrac*budget/old : Infinity);
    const yaw = clamp(delta,-omega,omega);
    if (distance > .001) s.heading = angle(s.heading + yaw);
    const remaining = Math.max(0,distance - .001);
    const turnScale = a.narrowTurn && !vehicle
      ? (Math.abs(delta) <= .42 ? 1 : Math.max(0, Math.cos(delta)))
      : (a.passThrough || (cart && distance > 1.2)) && !vehicle
        ? (Math.abs(delta) < .25 ? 1 : Math.max(.55, Math.cos(delta * .6)))
        : Math.max(0, Math.cos(delta));
    let cornerScale = 1;
    if (a.passThrough && a.nextGoal && distance < 0.85) {
      const ndx = a.nextGoal.x - goal.x, ndz = a.nextGoal.z - goal.z;
      const nd = Math.hypot(ndx, ndz);
      if (nd > .01) {
        const dot = (ux * ndx + uz * ndz) / nd;
        if (dot < .5) cornerScale = .82 + .18 * Math.max(0, dot);
      }
    }
    const stopLimit = a.passThrough
      ? Infinity
      : Math.min(remaining/dt, Math.sqrt(2*accel*remaining + budget*budget/4)-budget/2);
    speed = Math.min(speed * turnScale * cornerScale, stopLimit);
    const radius = Math.sqrt(Math.max(0,budget*budget - (old*Math.sin(yaw))**2));
    const mid = old*Math.cos(yaw);
    const v = clamp(speed, Math.max(0,mid-radius), mid+radius);
    // Quantise the integrator state to remove platform-specific libm roundoff.
    s.heading = Math.round(s.heading*1e10)/1e10;
    s.vx = Math.round(v*Math.cos(s.heading)*1e10)/1e10;
    s.vz = Math.round(v*Math.sin(s.heading)*1e10)/1e10;
    // Same keys and order as every result routeStep.js returns (one hidden class for the callers).
    return { nx: a.x+s.vx*dt, nz: a.z+s.vz*dt, travel: v*dt, heading:s.heading, ttc:s.ttc, stoppedBehind, limiter,
      trolley: undefined, yielding: undefined, reversing: undefined, arrived: undefined };
  }
}

// A peer as the simulator hands it to snapshot(..., true): every key, in one order (undefined where a kind of
// peer has none).
function simPeer(id, x, z, path, pathIdx, load, turning, offRoute, vx, vz) {
  return { id, x, z, path, pathIdx, load, turning, offRoute, vx, vz };
}

module.exports = { Movement, queueSpot, simPeer };
