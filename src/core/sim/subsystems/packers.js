// Handled packing flow (config packFlow: "handled"): pickers reserve an unload table, boxes stay on the shelf where
// they were unloaded, and the packer of each station walks: fetches the pairs, packs in steps, carries the finished
// cartons to the shipping bay. The default "direct" flow (packing.js) has none of this: tables are given on arrival,
// boxes are shared between the stations, and a finished carton is in the bay at once. Fixed at reset().
// Methods of WarehouseSim, attached to its prototype (subsystems/shared.js attachMethods). docs/sim/packing-flow.md.
const { WALK_SPEED } = require("./shared");
const { simPeer } = require("../movement");
const { bodyRackOverlap, racksForGrid } = require("../movement/rackClearance");

// Shares of the drawn pack time. Order from docs/dc-process-research.md sec. 5; the shares are an assumption (C).
const PACK_STEPS = [["box", 0.15], ["fill", 0.55], ["seal", 0.15], ["label", 0.15]];
const GRAB_SEC = 2; // per pair taken from a shelf (assumption, C)
const LOAD_SEC = 2; // per carton onto the cart (C)
const PLACE_SEC = { ecom: 3, b2b: 5 }; // per carton into the cage / onto the pallet (C)
const CART_CARTONS = { ecom: 8, b2b: 4 }; // cartons per trip to the bay (C)
const IDLE_BEFORE_TRIP = 15; // s without a ready order before a part-full cart leaves
const CUTOFF_MARGIN = 240; // s before the carrier's cut-off in which a part-full cart leaves
const SQUEEZE_SEC = 6; // s stood behind a person before creeping past (motion right of way)

const TRUCK_L = 1.525, TRUCK_W = 0.5, TRUCK_CENTRE = 0.225, BODY_GAP = 0.3; // half sizes of an order picker truck
const CROSS_HALF = 1.3, CROSS_LOOK = 9, CROSS_WAIT = 20; // m, m, s: crossing the forklift highway on foot

const ROW_LANE = 0.9; // the packers' lane, south of the bench line
const BENCH_X = -0.1, BENCH_Z = 0.7, INTAKE_X = -1.4, OUT_X = 1.5, GAP_X = 2.65; // from the table centre

function newPacker(table) {
  const x = table.x + BENCH_X, z = table.z + BENCH_Z, heading = Math.PI / 2;
  return {
    x, z, heading, prevX: x, prevZ: z, prevHeading: heading, stride: 0, prevStride: 0,
    phase: "idle", // idle | fetch | grab | return | pack | collect | load | carry | place | back
    timer: 0, path: [], pathIdx: 0,
    source: -1, // station whose shelf it walks to
    load: [], // cartons on the cart
    bay: null, // "A" | "B" | "C"
    stood: 0, blocker: null, walked: 0, trips: 0, carried: 0,
  };
}

class PackerMethods {
  setupPackers() {
    if (this.config.packFlow !== "handled") return;
    this.traffic.packLine = [];
    for (const st of this.packStations) {
      st.packer = newPacker(st);
      st.outgoing = [];
    }
  }

  // --- Unload tables -------------------------------------------------------------------------------------------

  // A picker asks for a table when its last line is picked. Tables are given in the order of asking; whoever gets
  // none walks to the waiting line. The table changes the last two points of the route, never the picks.
  stepReservations() {
    const T = this.traffic, line = T.packLine;
    for (const p of this.pickers) {
      if (!p.active || T.tables.has(p.id) || line.includes(p.id)) continue;
      if (p.phase === "queue_unload" || (p.phase === "travel" && p.stopCursor >= p.orderedStops.length)) line.push(p.id);
    }
    while (line.length) {
      const p = this.pickers.find((q) => q.id === line[0]);
      const table = this.bestTable(p);
      if (table < 0) break;
      T.tables.set(line.shift(), table);
    }
    for (const p of this.pickers) {
      if (!p.active || p.phase !== "travel" || p.stopCursor < p.orderedStops.length || p.step > p.waypoints.length - 2) continue;
      const spot = T.packingQueueSpot(T.queueIndex("packing", p.id)), last = p.waypoints[p.waypoints.length - 1];
      if (last.x === spot.x && last.z === spot.z) continue;
      p.waypoints = [...p.waypoints.slice(0, -2), { x: spot.x, z: this.io.z, stopIndex: -1 }, { x: spot.x, z: spot.z, stopIndex: -1 }];
      p.routeVersion++;
    }
  }

  // The free table with most to do with the trip: the shelf that already holds pairs of the same orders, then a
  // staffed station of the pairs' channel, then the emptiest shelf.
  bestTable(p) {
    const taken = new Set(this.traffic.tables.values()), pk = this.packing;
    const boxes = p.allocator.totes.flatMap((t) => t.boxes).filter(Boolean);
    let best = -1, top = -Infinity;
    for (let i = 0; i < this.packStationCount; i++) {
      if (taken.has(i)) continue;
      const st = this.packStations[i], channel = st.reassignedTo || st.stationType;
      let score = st.enabled ? 0 : -1000;
      for (const b of boxes) {
        const id = String(b.orderId), ch = this.orderChannelOf(id);
        const rec = (ch === "ecom" ? pk.ecomQueues : pk.b2bQueues).get(id);
        if (rec && rec.at[i]) score += 3;
        if (channel === "mixed" || channel === ch) score += 1;
      }
      score -= this.shelfPairs(i) / 1000;
      if (score > top) { top = score; best = i; }
    }
    return best;
  }

  // The table a picker unloads at. A table closed under it (fewer stations) still has the shelf beside it.
  unloadTable(p) {
    const held = this.traffic.tables.get(p.id);
    if (held !== undefined) return held;
    let best = 0, near = Infinity;
    this.anchors.packTables.forEach((t, i) => {
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < near) { near = d; best = i; }
    });
    return best;
  }

  shelfPairs(i) {
    const pk = this.packing;
    let n = 0;
    for (const map of [pk.ecomQueues, pk.b2bQueues]) for (const rec of map.values()) n += rec.at[i] || 0;
    return n;
  }

  // Which shelves the pairs of a new job come from: the packer's own first, then the nearest.
  takeFromShelves(rec, count, st) {
    const from = [];
    const near = Object.keys(rec.at).map(Number).sort((a, b) => {
      const d = (i) => Math.hypot(this.packStations[i].x - st.x, this.packStations[i].z - st.z);
      return d(a) - d(b) || a - b;
    });
    for (const i of near) {
      const n = Math.min(count, rec.at[i]);
      if (n <= 0) continue;
      from.push({ table: i, count: n, got: false });
      rec.at[i] -= n;
      if (!rec.at[i]) delete rec.at[i];
      count -= n;
      if (!count) break;
    }
    if (count) throw Error(`order ${rec.orderId}: ${count} pairs are on no shelf`);
    return from;
  }

  // --- Packers -------------------------------------------------------------------------------------------------

  // People on foot in the open: also the packers' peers. A packer at the bench or a shelf is out of the way.
  walkingPackers() {
    const list = [];
    if (!this.traffic.packLine) return list;
    for (const st of this.packStations) {
      const w = st.packer;
      if (w.phase === "idle" || w.phase === "pack") continue;
      list.push(simPeer(st.id, w.x, w.z, w.path, w.pathIdx, w.load.length ? 2 : 0, false, false, undefined, undefined));
    }
    return list;
  }

  bayFor(channel) {
    const ob = this.outbound;
    if (channel === "ecom") return ob.bayA.cagesReady >= 2 ? "C" : "A";
    return ob.bayB.wrappedPalletsReady >= 2 ? "C" : "B";
  }

  // Where the packer stands to hand cartons over: beside the open cage, south of the pallet build, at the Bay C lot.
  bayStand(bay) {
    const a = this.anchors, lane = this.bounds.east - 4; // the marked pedestrian lane (footwear/zones.js)
    if (bay === "A") return { x: a.bayACageSlots[1].x + 0.85, z: a.bayACageSlots[1].z + 1.25 };
    if (bay === "B") return { x: a.bayBPalletBuild.x, z: a.bayBPalletBuild.z + 1.3 };
    return { x: lane, z: a.dockC.z };
  }

  // Bench to bay: south of the tables to the end of the row, across the forklift highway beside the main aisle, then
  // the pedestrian lane. The aisle north of the tables stays free for the pickers.
  bayPath(st, bay) {
    const lane = this.bounds.east - 4, end = this.anchors.packTables[3].x + 4.5, spot = this.bayStand(bay), cross = this.io.z + 1.5;
    const pts = [{ x: end, z: st.z + ROW_LANE }, { x: end, z: cross }, { x: lane, z: cross }];
    if (bay !== "C") pts.push({ x: lane, z: spot.z });
    pts.push(spot);
    return pts;
  }

  // The straight way between the east highway and an aisle west of the central corridor runs through the benches or
  // the pickers' standby area. With people at work there, forklifts take the free strip between the two instead.
  aroundPackers(fromX, fromZ, pts) {
    const stage = this.traffic.stagingZone(), strip = stage.laneZ - 0.6, west = this.io.x, out = [];
    let a = { x: fromX, z: fromZ };
    for (const b of pts) {
      const across = Math.abs(a.z - b.z) < 0.01 && Math.min(a.x, b.x) < this.zone.x0 && Math.max(a.x, b.x) > stage.x1;
      if (across && a.z > this.io.z + 0.5 && a.z < stage.z1) {
        const line = [{ x: west, z: a.z }, { x: west, z: strip }, { x: this.anchors.eastHighwayX, z: strip }];
        if (a.x > b.x) line.reverse();
        out.push(...line);
        if (a.x < b.x) out.push(b);
      }
      out.push(b);
      a = b;
    }
    return out.filter((p, i) => !i || p.x !== out[i - 1].x || p.z !== out[i - 1].z);
  }

  // A packer never walks through a truck: touching one, it slides along the side of the truck round the near corner.
  roundTruck(w, x, z, goal, step) {
    for (const f of this.forklifts) {
      const c = Math.cos(-f.heading), s = Math.sin(-f.heading), dx = x - f.x, dz = z - f.z;
      const a = dx * c + dz * s - TRUCK_CENTRE, b = dz * c - dx * s;
      const pa = TRUCK_L + BODY_GAP - Math.abs(a), pb = TRUCK_W + BODY_GAP - Math.abs(b);
      if (pa <= 0 || pb <= 0) continue;
      const ga = (goal.x - x) * c + (goal.z - z) * s, gb = (goal.z - z) * c - (goal.x - x) * s;
      // Along the side it touches: towards the goal when that is on the same side of the truck, else to the near end.
      const along = (g, own, across, face) => (across * Math.sign(face) > 0.25 ? Math.max(-step, Math.min(step, g)) :
        step * Math.sign(Math.abs(g) > 1 ? g : own || 1));
      let na = a, nb = b;
      if (pb <= pa) { nb = Math.sign(b || 1) * (TRUCK_W + BODY_GAP); na += along(ga, a, b + gb, b || 1); }
      else { na = Math.sign(a) * (TRUCK_L + BODY_GAP); nb += along(gb, b, a + ga, a); }
      na += TRUCK_CENTRE;
      return { x: f.x + na * c - nb * s, z: f.z + na * s + nb * c };
    }
    return { x, z };
  }

  // From where the packer stands beside a table to a point (dx from the table centre) beside another.
  tablePath(w, i, dx) {
    const to = this.packStations[i], z = to.z + ROW_LANE, goal = { x: to.x + dx, z };
    const rowChange = Math.abs(w.z - z) > 1.5;
    if (!rowChange) return Math.abs(goal.x - w.x) > 3 ? [{ x: w.x + Math.sign(goal.x - w.x) * 0.6, z }, goal] : [goal];
    return [{ x: to.x + GAP_X, z: w.z }, { x: to.x + GAP_X, z }, goal];
  }

  send(w, phase, path) {
    w.phase = phase;
    w.path = path;
    w.pathIdx = 0;
    w.timer = 0;
    w.stood = 0;
  }

  sendHome(st, w, from) {
    const home = { x: st.x + BENCH_X, z: st.z + BENCH_Z };
    this.send(w, "back", from ? [...this.bayPath(st, from).reverse().slice(1), { x: st.x + OUT_X, z: st.z + ROW_LANE }, home] : [home]);
  }

  // The truck a person at the edge of the forklift highway lets pass: close to the crossing and under way, or
  // stopped only for a packer. A truck waiting for something else is no reason to stand there.
  truckComing(z) {
    return this.forklifts.find((f) => {
      if (Math.abs(f.x - this.anchors.eastHighwayX) > 2 || Math.abs(f.z - z) > CROSS_LOOK || !f.path || f.pathIdx >= f.path.length) return false;
      const s = this.traffic.motion.state(f.id);
      return Math.hypot(s.vx, s.vz) > 0.05 || this.packStations.some((o) => o.id === f.lastLimiter && Math.abs(o.packer.x - f.x) < CROSS_HALF);
    });
  }

  walkPacker(st, w, peers, dt) {
    const motion = this.traffic.motion, goal = w.path[w.pathIdx], last = w.pathIdx === w.path.length - 1;
    // The highway is crossed in one go: wait at the edge for a truck, and once on it the truck brakes.
    const off = w.x - this.anchors.eastHighwayX, crossing = Math.abs(off) < CROSS_HALF + 0.6;
    if (crossing && Math.abs(off) >= CROSS_HALF && (goal.x - w.x) * off < 0 && Math.abs(goal.x - w.x) > 2 * CROSS_HALF && w.stood < CROSS_WAIT) {
      const truck = this.truckComing(w.z);
      if (truck) {
        motion.stop(st.id);
        w.stood += dt;
        w.blocker = truck.id;
        return false;
      }
    }
    if (crossing) peers = peers.filter((p) => !p.vehicle);
    const speed = WALK_SPEED * (w.load.length ? 0.9 : 1);
    const m = motion.step({ id: st.id, x: w.x, z: w.z, vehicle: undefined, junction: undefined, cart: undefined,
      narrow: w.z > this.io.z + 1, narrowTurn: undefined, queue: undefined, passThrough: !last, nextGoal: last ? undefined : w.path[w.pathIdx + 1],
      inStaging: undefined, load: w.load.length ? 2 : 0, turning: undefined }, peers, goal, dt, speed);
    const to = this.roundTruck(w, m.nx, m.nz, goal, speed * dt * 0.6);
    if (bodyRackOverlap(to.x, to.z, racksForGrid(this.traffic)).pen <= 0) { w.x = to.x; w.z = to.z; }
    w.heading = -m.heading;
    w.stride += m.travel;
    w.walked += m.travel;
    if (m.travel < 1e-3) {
      w.stood += dt;
      w.blocker = m.limiter || null;
      if (w.stood >= SQUEEZE_SEC && m.limiter && !this.forklifts.some((f) => f.id === m.limiter)) {
        this.traffic.grantRightOfWay(st.id, m.limiter);
        w.stood = 0;
      }
    } else { w.stood = 0; w.blocker = null; }
    const d = Math.hypot(goal.x - w.x, goal.z - w.z);
    const passed = !last && d < 1.2 && (goal.x - w.prevX) * (goal.x - w.x) + (goal.z - w.prevZ) * (goal.z - w.z) <= 0;
    if (d <= (last ? 0.12 : 0.4) || passed) w.pathIdx++;
    if (w.pathIdx < w.path.length) return false;
    motion.stop(st.id);
    w.blocker = null;
    return true;
  }

  // Put finished cartons on the cart? Full cart, nothing to pack, or the carrier is about to leave.
  wantsTrip(st) {
    const out = st.outgoing;
    if (!out.length) return false;
    const channel = out[0].channel, n = out.filter((c) => c.channel === channel).length;
    if (n >= CART_CARTONS[channel] || !st.enabled) return true;
    const ob = this.outbound, bay = { A: ob.bayA, B: ob.bayB, C: ob.bayC }[this.bayFor(channel)];
    return bay.nextPickupAt - this.simTime < CUTOFF_MARGIN;
  }

  // A closed station has nobody to carry its cartons: the first free packer takes them along.
  leftBehind() {
    return this.packStations.find((s) => !s.enabled && s.packer.phase === "idle" && s.outgoing.length &&
      !this.packStations.some((o) => o.packer.phase === "collect" && o.packer.source === s.index));
  }

  startJob(st, job) {
    st.activeJob = job;
    this.nextShelf(st, st.packer);
  }

  nextShelf(st, w) {
    const part = st.activeJob.from.find((f) => !f.got);
    if (part) {
      w.source = part.table;
      this.send(w, "fetch", this.tablePath(w, part.table, INTAKE_X));
      return;
    }
    w.source = -1;
    const home = { x: st.x + BENCH_X, z: st.z + BENCH_Z };
    this.send(w, "return", [...this.tablePath(w, st.index, BENCH_X), home]);
  }

  startLoading(st, w, source) {
    w.source = source;
    this.send(w, source === st.index ? "load" : "collect", this.tablePath(w, source, OUT_X));
  }

  stepPackers(dt, takeJob) {
    const T = this.traffic, people = [];
    for (const p of this.pickers) if (p.active) people.push(simPeer(p.id, p.x, p.z, p.path, undefined, undefined, undefined, undefined, undefined, undefined));
    for (const fl of this.forklifts) people.push(simPeer(fl.id, fl.x, fl.z, fl.path, fl.pathIdx, 2, false, false, undefined, undefined));
    const peers = T.motion.snapshot([...people, ...this.walkingPackers()], true);
    for (const st of this.packStations) {
      const w = st.packer;
      w.prevX = w.x; w.prevZ = w.z; w.prevHeading = w.heading; w.prevStride = w.stride;
      if (w.phase === "idle") {
        if (!st.enabled) continue;
        if (this.wantsTrip(st)) { this.startLoading(st, w, st.index); continue; }
        const job = takeJob(st);
        if (job) { this.startJob(st, job); continue; }
        if (this.simTime - st.idleSince < IDLE_BEFORE_TRIP) continue;
        const left = st.outgoing.length ? st : this.leftBehind();
        if (left) this.startLoading(st, w, left.index);
        continue;
      }
      if (w.phase === "pack" && !st.activeJob) { w.phase = "idle"; st.idleSince = this.simTime; continue; }
      st.busyTime += dt;
      this.stepPacker(st, w, peers, dt);
    }
  }

  stepPacker(st, w, peers, dt) {
    const job = st.activeJob;
    if (w.path.length > w.pathIdx) {
      if (!this.walkPacker(st, w, peers, dt)) return;
      // The station closed on the way: the job is back on the shelves, so there is nothing to fetch.
      if (w.phase === "fetch") w.phase = "grab";
      else if (w.phase === "collect") w.phase = "load";
      else if (w.phase === "carry") w.phase = "place";
      else if (w.phase === "return" && job) { w.phase = "pack"; w.heading = Math.PI / 2; }
      else if (w.phase === "return" || w.phase === "back") this.packerHome(st, w);
      w.timer = 0;
      return;
    }
    if (w.phase === "pack") { this.packStep(st, job, dt); return; }
    w.timer += dt;
    if (w.phase === "grab") {
      if (!job) { this.sendHome(st, w); return; }
      const part = job.from.find((f) => !f.got);
      if (w.timer < part.count * GRAB_SEC) return;
      part.got = true;
      this.nextShelf(st, w);
    } else if (w.phase === "load") {
      const shelf = this.packStations[w.source].outgoing, first = w.load[0] || shelf[0];
      const next = first && w.load.length < CART_CARTONS[first.channel] ? shelf.findIndex((c) => c.channel === first.channel) : -1;
      if (next < 0) {
        if (!w.load.length) { this.sendHome(st, w); return; } // someone else took them
        w.bay = this.bayFor(first.channel);
        w.source = -1;
        this.send(w, "carry", this.bayPath(st, w.bay));
      } else if (w.timer >= LOAD_SEC) {
        w.load.push(shelf.splice(next, 1)[0]);
        w.timer = 0;
      }
    } else if (w.phase === "place") {
      if (!w.load.length) {
        w.trips++;
        this.sendHome(st, w, w.bay);
        w.bay = null;
        return;
      }
      const carton = w.load[0];
      if (w.bay !== "C" && this.bayFor(carton.channel) !== w.bay) { // the bay filled up on the way
        const from = this.bayStand(w.bay), lane = this.bounds.east - 4;
        w.bay = "C";
        this.send(w, "carry", [{ x: lane, z: from.z }, this.bayStand("C")]);
        return;
      }
      if (w.timer < PLACE_SEC[carton.channel]) return;
      w.load.shift();
      w.timer = 0;
      w.carried++;
      if (w.bay === "C") this.overflowToBayC(carton);
      else this.sortToOutbound(carton);
    }
  }

  packerHome(st, w) {
    w.phase = "idle";
    w.heading = Math.PI / 2;
    st.idleSince = this.simTime;
  }

  packStep(st, job, dt) {
    if (this.isOut("WMS") && job.elapsed >= job.duration) return; // pack-verify needs an answer
    job.elapsed += dt;
    if (job.elapsed < job.duration) return;
    this.finishPacking(st);
    st.packer.phase = "idle";
  }

  // Cartons packed but not yet in a bay, and whether any packer is still away from the bench.
  packersBusy() {
    return Boolean(this.traffic.packLine) && this.packStations.some((s) => s.packer.phase !== "idle" || s.outgoing.length > 0);
  }
}

// The packing step a job is in: { key, share } with share = progress of that step, 0 to 1.
function packStepOf(job) {
  let f = Math.min(1, job.elapsed / Math.max(1, job.duration));
  for (const [key, part] of PACK_STEPS) {
    if (f < part) return { key, share: f / part };
    f -= part;
  }
  return { key: PACK_STEPS[PACK_STEPS.length - 1][0], share: 1 };
}

module.exports = { PackerMethods, packStepOf, PACK_STEPS, CART_CARTONS };
