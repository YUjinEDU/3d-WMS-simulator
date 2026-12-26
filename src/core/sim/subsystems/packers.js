// Handled packing flow (config packFlow: "handled"): pickers reserve an unload table, boxes stay on the shelf where
// they were unloaded, and the packer of each station walks: fetches the pairs, packs in steps, carries the finished
// cartons to the shipping bay. The default "direct" flow (packing.js) has none of this: tables are given on arrival,
// boxes are shared between the stations, and a finished carton is in the bay at once. Fixed at reset().
// Methods of WarehouseSim, attached to its prototype (subsystems/shared.js attachMethods). docs/sim/packing-flow.md.
const { WALK_SPEED } = require("./shared");
const { simPeer } = require("../movement");
const { bodyRackOverlap, racksForGrid } = require("../movement/rackClearance");
const { columnFor, shelfPlace } = require("../shelfLayout");

// Shares of the drawn pack time. Order from docs/dc-process-research.md sec. 5; the shares are an assumption (C).
const PACK_STEPS = [["box", 0.15], ["fill", 0.55], ["seal", 0.15], ["label", 0.15]];
const GRAB_SEC = 2; // per pair taken from a shelf (assumption, C)
const LOAD_SEC = 2; // per carton onto the cart (C)
const PLACE_SEC = { ecom: 3, b2b: 5 }; // per carton into the cage / onto the pallet (C)
const CART_CARTONS = { ecom: 8, b2b: 4 }; // cartons per trip to the bay (C)
const IDLE_BEFORE_TRIP = 15; // s without a ready order before a part-full cart leaves
const CUTOFF_MARGIN = 240; // s before the carrier's cut-off in which a part-full cart leaves
const QUICK = 1.4; // times the walking speed: a step out of the way of a truck
const SQUEEZE_SEC = 6; // s stood behind a person before creeping past (motion right of way)

const TRUCK_L = 1.525, TRUCK_W = 0.5, TRUCK_CENTRE = 0.225, BODY_GAP = 0.3; // half sizes of an order picker truck
const CROSS_HALF = 1.3, CROSS_LOOK = 9, CROSS_WAIT = 20; // m, m, s: crossing the forklift highway on foot

const REACH_Z = 0.8; // where a packer stands at a shelf or the outgoing cartons, south of the bench line
// The packers' lane: behind whoever works at a bench. South of the second row (stations 5-8) the trucks drive, so it is a little closer there.
const rowLane = (st, line) => st.z + (st.index < 4 || line ? 1.3 : 1.1); // the flow "line" has one row
const LANE_IN = -4.6, LANE_OUT = -3.7, BESIDE = 0.9; // m: the lane between the bays and the parked pallet jack (from the east wall), to them and back; the way back beside the way there
const OFF_LINE = 0.2; // m: how far off its line somebody beside the containers may come towards them
const BAY_WAIT = 2.6; // m from the container's line
const BENCH_X = -0.1, BENCH_Z = 0.7, INTAKE_X = [-1.4, -2.1, -0.7, 0.6], OUT_X = 1.5, GAP_X = 2.65; // from the table centre

const TURN_RATE = 4; // rad/s: a person turns round in under a second, not between two ticks
// Right round goes by the south: tables, shelves and containers are north of where a packer stands.
function faceTo(w, heading, dt, about = 2.6) {
  let d = Math.atan2(Math.sin(heading - w.heading), Math.cos(heading - w.heading));
  if (Math.abs(d) > about && Math.sin(w.heading + d / 2) > 0) d -= Math.sign(d) * 2 * Math.PI;
  const most = TURN_RATE * dt;
  w.heading = Math.abs(d) <= most ? heading : w.heading + Math.sign(d) * most;
}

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
    // flow "line" (line.js): time on foot, time and reason it waited for the line, how long it cannot get past somebody
    walkSec: undefined, waitSec: undefined, waiting: undefined, pressed: undefined,
  };
}

// One physical pair from the tote to the truck. It is one object in exactly one list: the order's shelf record, a pack
// job, a carton, or a hold. Counts beside these lists (count, units) must always equal their length.
function newPair(p, box, no, now, table, column) {
  return {
    id: box.unit || `BOX-${box.taskId ?? `${p.batchId}-${no}`}`, // the scanned box number, else the one pick task it answers
    no, // order of unloading in this run
    sku: box.cell.key, loc: box.cell.loc.id, orderId: String(box.orderId), taskId: box.taskId, batchId: p.batchId,
    picker: p.id, tote: box.toteLabel, pickedAt: box.pickedAt, unloadedAt: now,
    phantom: Boolean(box.phantom), // the model placed a box although the cell was empty (picking.js)
    table, column, // where it stands on a shelf; null once a packer has taken it
    verifiedAt: undefined, // checked and put into the carton
  };
}

class PackerMethods {
  setupPackers() {
    if (this.config.packFlow !== "handled" && !this.line) return;
    this.traffic.packLine = [];
    for (const st of this.packStations) {
      st.packer = newPacker(st);
      st.outgoing = [];
      if (this.line) { st.packer.walkSec = st.packer.waitSec = st.packer.pressed = 0; st.packer.waiting = null; }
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
      const corner = p.waypoints[p.waypoints.length - 3];
      if (T.rowLane(T.queueIndex("packing", p.id)) !== null && p.step <= p.waypoints.length - 3 && corner.x === T.ccX && corner.z === this.io.z) { // straight to the lane between the rows
        p.waypoints = [...p.waypoints.slice(0, -3), { x: T.ccX, z: spot.z, stopIndex: -1 }, { x: spot.x - 1.6, z: spot.z, stopIndex: -1 }, { x: spot.x, z: spot.z, stopIndex: -1 }];
        p.routeVersion++;
        continue;
      }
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
      if (taken.has(i) || !this.traffic.tableOpen(i)) continue;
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

  // The pairs standing on the shelf of table `i`, also those a job has claimed but nobody has fetched yet.
  pairsOnShelf(i) {
    const pk = this.packing, list = [];
    for (const map of [pk.ecomQueues, pk.b2bQueues]) for (const rec of map.values()) for (const q of rec.pairs) if (q.table === i) list.push(q);
    for (const st of this.packStations) if (st.activeJob) for (const q of st.activeJob.pairs) if (q.table === i) list.push(q);
    return list;
  }

  // Unloading takes p.unloadDuration in all, shared equally by the pairs of the trip. At its end none may be left on
  // the trolley, however short it is.
  unloadPairs(p) {
    const total = p.pickedCells.length, share = p.elapsed / p.unloadDuration, table = this.unloadTable(p);
    const left = share >= 1 ? 0 : total - Math.floor(total * share + 1e-9);
    while (p.allocator.totalBoxes > left) {
      const box = p.allocator.popNextBoxByOrder(), orderId = String(box.orderId);
      const pair = newPair(p, box, ++this.totalUnloadedBoxes, this.simTime, table, columnFor(this.pairsOnShelf(table), orderId).column);
      this.aboardAdd(orderId, -1);
      this.enqueuePackingBox(orderId, table, pair);
      if (this.callbacks.onPickerUnloadBox) this.callbacks.onPickerUnloadBox(p, box.orderId, pair);
    }
  }

  // The hand-over under way, for the screen: which box, how far (t 0..1) and where on the shelf it goes. null: none.
  unloadState(p) {
    if (!this.traffic.packLine || p.phase !== "unload" || !p.allocator.totalBoxes) return null;
    const total = p.pickedCells.length, index = total - p.allocator.totalBoxes, table = this.unloadTable(p);
    const tote = p.allocator.totes.find((t) => t.boxes.length), box = tote.boxes[tote.boxes.length - 1];
    const { column, rank } = columnFor(this.pairsOnShelf(table), String(box.orderId));
    return { table, index, total, t: Math.max(0, Math.min(1, total * p.elapsed / p.unloadDuration - index)), box,
      compartmentIndex: tote.index, slot: shelfPlace(this.packStations[table], column, rank) };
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

  // Which pairs those are: per shelf the ones unloaded last, which stand on top.
  pairsFor(rec, from) {
    const taken = [];
    for (const part of from) for (let n = part.count; n > 0; n--) {
      let i = rec.pairs.length - 1;
      while (i >= 0 && rec.pairs[i].table !== part.table) i--;
      if (i < 0) throw Error(`order ${rec.orderId}: shelf ${part.table} has fewer pairs than its count`);
      taken.push(rec.pairs.splice(i, 1)[0]);
    }
    return taken;
  }

  // A job given up while it is still the station's activeJob: fetched pairs go onto this station's shelf, the rest
  // never left theirs.
  putPairsBack(rec, job) {
    for (const q of job.pairs) {
      q.verifiedAt = undefined;
      if (q.table !== null) continue;
      const { column } = columnFor(this.pairsOnShelf(job.table), q.orderId);
      q.table = job.table;
      q.column = column;
    }
    rec.pairs.push(...job.pairs);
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
    if (this.line) for (const w of this.line.workers) {
      if (w.phase !== "idle") list.push(simPeer(w.id, w.x, w.z, w.path, w.pathIdx, w.rig ? 2 : 0, false, false, undefined, undefined));
    }
    return list;
  }

  bayFor(channel) {
    const ob = this.outbound;
    if (channel === "ecom") return ob.bayA.cagesReady >= 2 ? "C" : "A";
    return this.bayBFull() ? "C" : "B";
  }

  // Where the packer stands to hand cartons over: south of the container that takes the next one.
  bayStand(bay) {
    const ob = this.outbound;
    const at = this.floorSpot(bay === "A" ? ob.bayA.openCage : bay === "B" ? ob.bayB.openPallet : ob.bayC.lot);
    return { x: at.x, z: at.z + (bay === "A" ? 1.0 : 1.3) };
  }

  // Bench to bay: south of the tables to the end of the row, across the forklift highway beside the main aisle, then
  // the pedestrian lane. The aisle north of the tables stays free for the pickers.
  bayPath(st, bay) {
    const lane = this.bounds.east + LANE_IN, end = this.anchors.packTables[3].x + 4.5, spot = this.bayStand(bay), cross = this.io.z + 1.5;
    return [{ x: st.x + OUT_X, z: rowLane(st) }, { x: end, z: rowLane(st) }, { x: end, z: cross }, { x: lane, z: cross }, { x: lane, z: spot.z }, spot];
  }

  // And back to the bench on the other side of that way: who comes and who goes do not meet head-on.
  homePath(st, bay) {
    const lane = this.bounds.east + LANE_OUT, end = this.anchors.packTables[3].x + 4.5 + BESIDE, cross = this.io.z + 1.5 + BESIDE, row = rowLane(st) + (this.traffic.packTables.length <= 4 ? BESIDE : 0);
    return [{ x: lane, z: this.bayStand(bay).z }, { x: lane, z: cross }, { x: end, z: cross }, { x: end, z: row }, { x: st.x + BENCH_X, z: row }, { x: st.x + BENCH_X, z: st.z + BENCH_Z }];
  }

  // One at a time at the container of a bay: the next one waits in the lane, clear of who comes out. Of two who wait
  // the nearer goes first; as near, the one of the first station.
  bayTaken(st, w) {
    if (w.phase !== "carry" || w.pathIdx !== w.path.length - 2) return false;
    const at = w.path[w.pathIdx], off = Math.abs(w.z - at.z);
    if (off >= BAY_WAIT || off <= BAY_WAIT - 1) return false;
    return this.packStations.some(({ index, packer: o }) => {
      if (o === w || o.bay !== w.bay) return false;
      if (o.phase === "place" || (o.phase === "carry" && o.pathIdx === o.path.length - 1)) return true;
      const ahead = o.phase === "carry" && o.pathIdx === o.path.length - 2 ? off - Math.abs(o.z - at.z) : -1;
      return ahead > 0.5 || (ahead >= -0.5 && index < st.index);
    });
  }

  // The straight way between the east highway and an aisle west of the central corridor runs through the benches or
  // the pickers' standby area: forklifts take the free strip between the two instead. South of that the trolleys are
  // parked and columns stand: there they take the lane north of them. Either way the other one when another truck stands in it.
  aroundPackers(fromX, fromZ, pts, alternate = false) {
    const stage = this.traffic.stagingZone(), strip = stage.laneZ - 0.6, west = this.io.x, east = this.anchors.eastHighwayX, cross = this.anchors.southCrossZ, out = [];
    let a = { x: fromX, z: fromZ };
    for (const b of pts) {
      const across = Math.abs(a.z - b.z) < 0.01 && Math.min(a.x, b.x) < this.zone.x0 && Math.max(a.x, b.x) > stage.x1;
      const lane = !across ? 0 : a.z > this.io.z + 0.5 && a.z < stage.z1 ? (alternate ? cross : strip) : a.z > cross + 1 ? (alternate ? strip : cross) : 0;
      if (lane) {
        const line = [{ x: west, z: a.z }, { x: west, z: lane }, { x: east, z: lane }, { x: east, z: a.z }];
        out.push(...(a.x > b.x ? line.reverse() : line));
      }
      out.push(b);
      a = b;
    }
    // Not on along a trunk past its turn and back again.
    const back = (o, p, q) => q && Math.abs(o.x - p.x) < 0.01 && Math.abs(q.x - p.x) < 0.01 && (p.z - o.z) * (q.z - p.z) < 0;
    const way = out.filter((p, i) => !i || p.x !== out[i - 1].x || p.z !== out[i - 1].z);
    for (let i = way.length - 2; i >= 0; i--) if (back(i ? way[i - 1] : { x: fromX, z: fromZ }, way[i], way[i + 1])) way.splice(i, 1);
    return way;
  }

  // A packer never walks through a truck: touching one, it slides along the side of the truck round an end.
  roundTruck(w, x, z, goal, step) {
    for (const f of this.forklifts) {
      const c = Math.cos(-f.heading), s = Math.sin(-f.heading), dx = x - f.x, dz = z - f.z;
      const a = dx * c + dz * s - TRUCK_CENTRE, b = dz * c - dx * s;
      const pa = TRUCK_L + BODY_GAP - Math.abs(a), pb = TRUCK_W + BODY_GAP - Math.abs(b);
      if (pa <= 0 || pb <= 0) continue;
      const ga = (goal.x - x) * c + (goal.z - z) * s, gb = (goal.z - z) * c - (goal.x - x) * s;
      // Along the side it touches: towards the goal when that is on the same side of the truck, else the shorter way
      // round an end (`half` from the middle). A step that way makes it shorter still, so nobody turns back halfway.
      const along = (g, own, across, face, half) => (across * Math.sign(face) > 0.25 ? Math.max(-step, Math.min(step, g)) :
        Math.abs(half - own - g) - Math.abs(half + own + g) <= 2 * own ? step : -step);
      let na = a, nb = b;
      if (pb <= pa) { nb = Math.sign(b || 1) * (TRUCK_W + BODY_GAP); na += along(ga, a, b + gb, b || 1, TRUCK_L + BODY_GAP); }
      else { na = Math.sign(a) * (TRUCK_L + BODY_GAP); nb += along(gb, b, a + ga, a, TRUCK_W + BODY_GAP); }
      na += TRUCK_CENTRE;
      return { x: f.x + na * c - nb * s, z: f.z + na * s + nb * c };
    }
    return { x, z };
  }

  // From where the packer stands beside a table to a point (dx from the table centre) beside another.
  tablePath(w, i, dx) {
    const to = this.packStations[i], z = rowLane(to, this.line), goal = { x: to.x + dx, z: to.z + REACH_Z };
    const rowChange = Math.abs(w.z - z) > 1.5;
    if (!rowChange) return Math.abs(goal.x - w.x) > 3 ? [{ x: w.x + Math.sign(goal.x - w.x) * 0.6, z }, { x: goal.x - Math.sign(goal.x - w.x) * 0.6, z }, goal] : [goal];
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
    this.send(w, "back", from ? this.homePath(st, from) : [{ x: st.x + BENCH_X, z: st.z + BENCH_Z }]);
  }

  // The truck a person at the edge of the forklift highway lets pass: close to the crossing and under way, or
  // stopped only for a packer. A truck waiting for something else is no reason to stand there.
  truckComing(z) {
    return this.forklifts.find((f) => {
      if (Math.abs(f.x - this.anchors.eastHighwayX) > 2 || Math.abs(f.z - z) > CROSS_LOOK || !f.path || f.pathIdx >= f.path.length) return false;
      const s = this.traffic.motion.state(f.id);
      return Math.hypot(s.vx, s.vz) > 0.05 || this.packStations.some((o) => o.id === f.lastLimiter && Math.abs(o.packer.x - f.x) < CROSS_HALF) ||
        Boolean(this.line) && this.line.workers.some((o) => o.id === f.lastLimiter && Math.abs(o.x - f.x) < CROSS_HALF);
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
    if (this.bayTaken(st, w)) {
      motion.stop(st.id);
      w.stood = 0;
      w.blocker = null;
      return false;
    }
    if (crossing) peers = peers.filter((p) => !p.vehicle);
    const speed = WALK_SPEED * (w.load.length ? 0.9 : 1);
    const m = motion.step({ id: st.id, x: w.x, z: w.z, vehicle: undefined, junction: undefined, cart: undefined,
      narrow: w.z > this.io.z + 1, narrowTurn: undefined, queue: undefined, passThrough: !last, nextGoal: last ? undefined : w.path[w.pathIdx + 1],
      inStaging: undefined, load: w.load.length ? 2 : 0, turning: undefined }, peers, goal, dt, speed);
    const to = this.roundTruck(w, m.nx, m.nz, goal, speed * dt * 0.6);
    // Out of the way of a truck that swings round: a quick step, never more of one.
    const far = Math.hypot(to.x - w.x, to.z - w.z) / (QUICK * speed * dt);
    if (far > 1) { to.x = w.x + (to.x - w.x) / far; to.z = w.z + (to.z - w.z) / far; }
    // Beside the containers of the bays it stays clear of them, cart and all: in front of them, and in the lane past them.
    if (w.phase === "carry" && last || w.phase === "back" && w.pathIdx === 0 && !last) to.z = Math.max(to.z, Math.min(w.z, goal.z - OFF_LINE));
    else if (Math.abs(goal.x - this.bounds.east - LANE_IN) < 0.01 || Math.abs(goal.x - this.bounds.east - LANE_OUT) < 0.01) to.x = Math.max(to.x, Math.min(w.x, this.bounds.east + LANE_IN - OFF_LINE));
    if (bodyRackOverlap(to.x, to.z, racksForGrid(this.traffic)).pen <= 0 && !(this.line && bodyRackOverlap(to.x, to.z, this.traffic.fixtures, 0.1).pen > 0)) { w.x = to.x; w.z = to.z; }
    faceTo(w, -m.heading, dt);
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

  // Who else takes pairs from the shelf of a table, or is on the way there.
  atShelf(table, w) {
    return this.packStations.map((s) => s.packer).filter((o) => o && o !== w && o.source === table && (o.phase === "fetch" || o.phase === "grab"));
  }

  // A shelf has room for as many people as there are places in front of it. A job that would send one more there, now or
  // after another shelf, waits.
  shelfFull(rec) {
    return Object.keys(rec.at).some((t) => rec.at[t] > 0 &&
      this.packStations.filter((s) => s.activeJob && s.activeJob.from.some((f) => !f.got && f.table === +t)).length >= INTAKE_X.length);
  }

  nextShelf(st, w) {
    const part = st.activeJob.from.find((f) => !f.got);
    if (part) {
      w.source = part.table;
      // At a shelf others take pairs from as well: beside them.
      const { x } = this.packStations[part.table], there = this.atShelf(part.table, w).map((o) => o.path[o.path.length - 1].x - x);
      this.send(w, "fetch", this.tablePath(w, part.table, INTAKE_X.find((dx) => there.every((at) => Math.abs(at - dx) > 0.1)) ?? INTAKE_X[0]));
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

  // Everybody a person on foot looks out for.
  packerPeers() {
    const T = this.traffic, people = [];
    for (const p of this.pickers) if (p.active) people.push(simPeer(p.id, p.x, p.z, p.path, undefined, undefined, undefined, undefined, undefined, undefined));
    for (const fl of this.forklifts) people.push(simPeer(fl.id, fl.x, fl.z, fl.path, fl.pathIdx, 2, false, false, undefined, undefined));
    return T.motion.snapshot([...people, ...this.walkingPackers()], true);
  }

  // 2.7: after one tick (1 rad) of going the long way round, what is left is the short way (2 pi - 2.7 - 1 < 2.7).
  facePacker(w, heading, dt) { faceTo(w, heading, dt, 2.7); }

  stepPackers(dt, takeJob) {
    const peers = this.packerPeers();
    for (const st of this.packStations) {
      const w = st.packer;
      w.prevX = w.x; w.prevZ = w.z; w.prevHeading = w.heading; w.prevStride = w.stride;
      if (w.phase === "idle" || w.phase === "pack" || w.phase === "grab") faceTo(w, Math.PI / 2, dt); // the table; with a cart it stays beside it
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
      else if (w.phase === "return" && job) { w.phase = "pack"; }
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
      for (const q of job.pairs) if (q.table === part.table) { q.table = null; q.column = null; }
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
        const from = this.bayStand(w.bay), lane = this.bounds.east + LANE_OUT;
        w.bay = "C";
        const to = this.bayStand("C");
        this.send(w, "carry", [{ x: lane, z: from.z }, { x: lane, z: to.z }, to]);
        return;
      }
      const spot = this.bayStand(w.bay);
      if (Math.hypot(spot.x - w.x, spot.z - w.z) > 0.3) { this.send(w, "carry", [spot]); return; } // the next container stands elsewhere
      if (w.bay === "C" && this.lotMoving()) w.timer = 0; // not into the lot that is being pushed away, nor in its place yet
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
    st.idleSince = this.simTime;
  }

  packStep(st, job, dt) {
    if (this.isOut("WMS") && job.elapsed >= job.duration) return; // pack-verify needs an answer
    job.elapsed += dt;
    const checked = Math.floor(filledShare(job) * job.count + 1e-9);
    for (let i = 0; i < checked; i++) if (job.pairs[i].verifiedAt === undefined) job.pairs[i].verifiedAt = this.simTime;
    if (job.elapsed < job.duration || this.isOut("WMS")) return;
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

// How much of the carton is filled, 0 to 1: a pair is in it once it has been checked.
function filledShare(job) {
  const box = PACK_STEPS[0][1], fill = PACK_STEPS[1][1];
  return Math.max(0, Math.min(1, (job.elapsed / Math.max(1, job.duration) - box) / fill));
}

module.exports = { PackerMethods, packStepOf, PACK_STEPS, CART_CARTONS };
