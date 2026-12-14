"use strict";

// Coordinates are metres in Three's x,z floor plane. Right of +x is +z.
const RIGHT = 1;
const HORIZON = 3.4;
const CLEARANCE = 1.25;
const PITCH = 1.04;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const angle = a => Math.atan2(Math.sin(a), Math.cos(a));

function queueSpot(i) {
  return { x: i * PITCH, z: .14 * Math.sin(i * 1.6) };
}

class Movement {
  constructor(seed = 9173) {
    this.seed = seed;
    this.states = new Map();
    this.epoch = 0;
    this.horns = 0;
    this.alerts = 0;
  }

  state(id) {
    if (!this.states.has(id)) {
      let h = this.seed;
      for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
      this.states.set(id, { vx: 0, vz: 0, clock: 0, phase: (h >>> 0) / 4294967296 * 6.28 });
    }
    return this.states.get(id);
  }

  stop(id) {
    const s = this.state(id);
    s.vx = s.vz = 0;
  }

  // Freeze velocities before iterating the fleet so iteration order cannot confer priority.
  snapshot(peers) {
    this.epoch++;
    return peers.map(p => {
      const s = this.state(p.id);
      return { vx: s.vx, vz: s.vz, arrival: s.arrival, vehicle: /^FL/.test(p.id), ...p };
    });
  }

  step(a, peers, goal, dt, pace = 1.15) {
    const s = this.state(a.id);
    const dx = goal.x - a.x, dz = goal.z - a.z;
    const distance = Math.hypot(dx, dz);
    const ux = dx / (distance || 1), uz = dz / (distance || 1);
    const vehicle = a.vehicle, cart = a.cart;
    const accel = vehicle ? .65 : cart ? 1.25 : 1.65;
    const turn = vehicle ? .72 : cart ? 1.45 : 2.4;
    const old = Math.hypot(s.vx, s.vz);
    s.clock += dt;
    let speed = pace * (1 + .025 * Math.sin(s.phase));
    let lateral = .025 * Math.sin(.8 * s.clock + s.phase);
    let crowd = 0, alarm = false, signal = false;
    s.ttc = Infinity;
    if (a.junction && !s.junction) this.horns += Number(!!vehicle);
    s.junction = a.junction;
    let lane = 0;
    for (const b of peers) {
      if (b.id === a.id || b.active === false) continue;
      const x = b.x - a.x, z = b.z - a.z;
      const d = Math.hypot(x,z);
      if (d > 9) continue;
      if (d < 2.2) crowd++;
      const along = x*ux + z*uz, side = z*ux - x*uz;
      const relative = pace - b.vx*ux - b.vz*uz;
      const t = along / Math.max(.01, relative);
      const cross = b.vz*ux - b.vx*uz;
      if (vehicle || b.vehicle) {
        const safe = 1.75 + .28 + CLEARANCE;
        if (vehicle && d < safe && old > .01) alarm = true;
        if (d < 6) speed = Math.min(speed, .72);
        if (along > 0 && Math.abs(side) < safe && d < 7) {
          signal = true;
          if (vehicle || b.vx || b.vz) speed = Math.min(speed, Math.max(0, (d-safe)*.75));
          if (!vehicle) lane = RIGHT * .52;
          s.ttc = Math.min(s.ttc,t);
        }
        continue;
      }
      if (a.queue && d > distance || a.narrow && !b.parked || along < -.8 || t > HORIZON) continue;
      if (b.parked && !cart && Math.abs(side) < .85) {
        lane = (side < 0 ? 1 : -1) * Math.max(0, .76 - Math.abs(side));
      } else if (Math.abs(cross) > .6 && Math.abs(side + t*cross) < 1.6) {
        // First into the conflict zone wins. Through traffic then stable ID break ties.
        const theirs = b.arrival ?? Infinity;
        const ours = a.arrival ?? s.arrival ?? Infinity;
        if (theirs < ours || (theirs === ours && (b.priority || 0) > (a.priority || 0)) ||
            (theirs === ours && b.priority === a.priority && b.id < a.id)) {
          speed = Math.min(speed, Math.max(0, (along-1.15)*.85));
        }
      } else if ((relative > pace * 1.35 || Math.hypot(b.vx,b.vz) < .15) && Math.abs(side) < 1.15) {
        lane = RIGHT * clamp(1.06 + RIGHT * side, 0, .58);
      } else if (along > 0 && Math.abs(side) < .65 && relative > .01) {
        const gap = cart && !a.queue ? 2.05 : .94;
        speed = Math.min(speed, Math.max(0, pace-relative + (along-gap)*.8));
      } else continue;
      s.ttc = Math.min(s.ttc,t);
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
    speed /= 1 + .055*crowd;
    lateral = a.narrow && cart || vehicle || a.queue ? 0 : (lane || lateral) * Math.min(1, distance/1.3);
    const target = Math.atan2(uz,ux) + Math.atan(lateral);
    if (s.heading == null) s.heading = target;
    const delta = angle(target - s.heading);
    // Brake into the turn, then pivot at walking pace. Budget vector acceleration
    // for rotation first and spend the remainder on tangential acceleration.
    const budget = accel*dt;
    const omega = Math.min(turn*dt, old ? .72*budget/old : Infinity);
    const yaw = clamp(delta,-omega,omega);
    if (distance > .001) s.heading = angle(s.heading + yaw);
    const remaining = Math.max(0,distance - .001);
    speed = Math.min(speed * Math.max(0,Math.cos(delta)), remaining/dt,
      Math.sqrt(2*accel*remaining + budget*budget/4)-budget/2);
    const radius = Math.sqrt(Math.max(0,budget*budget - (old*Math.sin(yaw))**2));
    const mid = old*Math.cos(yaw);
    const v = clamp(speed, Math.max(0,mid-radius), mid+radius);
    // Quantise the integrator state to remove platform-specific libm roundoff.
    s.heading = Math.round(s.heading*1e10)/1e10;
    s.vx = Math.round(v*Math.cos(s.heading)*1e10)/1e10;
    s.vz = Math.round(v*Math.sin(s.heading)*1e10)/1e10;
    return { nx: a.x+s.vx*dt, nz: a.z+s.vz*dt, travel: v*dt, heading:s.heading, ttc:s.ttc };
  }
}

module.exports = { Movement, queueSpot };
