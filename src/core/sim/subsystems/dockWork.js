// Packing flow "line": the build area at the end of the take-away line, the floor lanes in front of doors B and C, and the
// dock workers between them. They take cartons off the line, fill and close cages and pallets, take them to the lane of
// their door and load the truck that stands there. Methods of WarehouseSim, attached to its prototype
// (subsystems/shared.js attachMethods). docs/sim/packing-line.md.
//
// A worker does one job at a time: a list of steps, plain data (sim_clone.js copies it). On foot they walk like the packers
// (packers.js walkPacker). With a cage or the pallet jack they are one rig that goes straight or turns on the spot.
const { WALK_SPEED } = require("./shared");
const { CARTONS_PER_PALLET } = require("./outbound");
const { slotOf } = require("./yardTrucks");
const { PLACE_X, PLACES, HALF, ROUND_Z, TRUNK_X, JACK_X, BAY_DOOR, BELT } = require("../lineLayout");

const TAKE = { ecom: 1, b2b: 2 }, PLACE = { ecom: 2, b2b: 3 }; // s off the line, and scanned into its container: 3 and 5 s together (C)
const STRAP_SEC = 5, FILM_START_SEC = 6, NEW_EMPTY_SEC = 10; // s: strap a cage; tie on the film; a new cage or pallet at the place (C)
const TURNTABLE = 0.75; // of the drawn build-and-wrap time: 90 of 120 s for a full pallet, the machine alone (Robopac, C)
const GRIP_SEC = 2, LIFT_SEC = 3; // s to take hold of a cage or let go; s for the forks to go up or down (C)
const RIG = { // grip: m from the middle of the load to who moves it; speed m/s; turn rad/s; body: the machine behind the load
  CAGE: { grip: 0.85, speed: 1.0, accel: 0.8, turn: 1.0, body: null },
  JACK: { grip: 1.6, speed: 1.3, accel: 0.65, turn: 0.9, body: { from: -1.25, to: -0.55, half: 0.36 } },
};
const LONG_QUEUE = 8, VERY_LONG = 12, SHORT_QUEUE = 2; // cartons standing on the line that a lone worker does not leave, and comes back for (C)
const BUILD_X = 26.95, END_X = BELT.x1 + 0.45, AT_PLACE_X = 27.25, EAST_OF = 0.85; // where the builder walks and stands
const TRUCK = { back: 1.3, front: 1.75, half: 0.5 }, NEAR_TRUCK = 0.2, NEAR_PERSON = 0.3; // a forklift about its centre, and the room left to it
const BESIDE_JACK = Object.freeze({ x: JACK_X + 2.1, z: 5.2 }); // on the way to its handle where it is parked
const SHOULDER = 0.24, SIDLE = 0.1; // m from the middle of a person to what they walk beside; m a tick to get there
const NORTH_OF_PLACES = PLACES[0][3] - HALF.CAGE.z - SHOULDER;
const CLEAR_OF = 1.5; // m a rig is away before a new empty is put down
const GIVE_WAY_SEC = 3, GIVE_WAY_M = 2, GIVE_WAY_MOST = 20; // a forklift and a rig that wait for each other: the rig goes back (C)
const APRON = 2.2; // m from the wall: the jack turns between the lanes and the door
const CROSS_HALF = 1.3, CROSS_WAIT = 20; // m, s: the forklift highway

const N = Math.PI / 2, E = 0, W = Math.PI, S = -Math.PI / 2; // rotation.y of who looks north, east, west, south
const dirX = (h) => Math.cos(h), dirZ = (h) => -Math.sin(h);
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

function newWorker(id, role, at) {
  return {
    id, role, x: at.x, z: at.z, heading: at.heading, prevX: at.x, prevZ: at.z, prevHeading: at.heading, stride: 0, prevStride: 0,
    phase: "idle", // idle | walk | take | put | close | drive | lift
    job: null, // build | close | move | load | home | rest
    steps: [], step: 0, // of the job
    timer: 0, path: [], pathIdx: 0, load: [], // walkPacker
    giving: null, // { id, left, sec }: back for a forklift that stands before the rig
    carton: null, rig: null, held: false, // held: the line is long, nothing else until it is short again
    place: -1, bay: null, slot: -1, // what the job is about
    stood: 0, blocker: null, walked: 0, busySec: 0, walkSec: 0,
  };
}
function newRig(kind, id, x, z, heading) {
  return { id, kind, x, z, heading, prevX: x, prevZ: z, prevHeading: heading, v: 0, up: false, load: null };
}

const walk = (...path) => ({ do: "walk", path });
const act = (phase, sec, done, h) => ({ do: "act", phase, sec, done, h }); // h: where to look
const go = (x, z, lead) => ({ do: "go", x, z, lead, long: undefined, x0: undefined, z0: undefined }); // lead 1: the load goes first, -1: the person; x0, z0: where the leg began
const turn = (h) => ({ do: "turn", h });

class DockWorkMethods {
  // After the stations: how many dock workers depends on them.
  startDock() {
    const line = this.line;
    for (const p of line.places) p.container = this.newContainer(p.kind);
    line.jack = newRig("JACK", "JACK-1", JACK_X, line.places[2].z, W);
    line.workers = [newWorker("DW1", this.packStationCount > 4 ? "build" : "all", { x: BUILD_X, z: line.belt.z - 1, heading: W })];
    if (this.packStationCount > 4) line.workers.push(newWorker("DW2", "move", { x: JACK_X + RIG.JACK.grip, z: line.jack.z, heading: W }));
  }

  stepDock(dt) {
    const line = this.line;
    this.stepPlaces();
    const peers = this.packerPeers();
    line.jack.prevX = line.jack.x; line.jack.prevZ = line.jack.z; line.jack.prevHeading = line.jack.heading;
    for (const w of line.workers) {
      w.prevX = w.x; w.prevZ = w.z; w.prevHeading = w.heading; w.prevStride = w.stride;
      if (w.rig && w.rig !== line.jack) { w.rig.prevX = w.rig.x; w.rig.prevZ = w.rig.z; w.rig.prevHeading = w.rig.heading; }
      if (w.step >= w.steps.length) this.nextDockJob(w);
      if (w.step >= w.steps.length) {
        if (w.phase !== "idle") this.traffic.motion.stop(w.id);
        w.phase = "idle";
        continue;
      }
      w.busySec += dt;
      this.dockStep(w, peers, dt);
    }
  }

  // --- Containers in the build area ----------------------------------------------------------------------------

  containerFull(p) {
    return p.container.cartons.length >= (p.kind === "CAGE" ? this.config.parcelCageCapacity : CARTONS_PER_PALLET);
  }

  setPlace(p, phase, sec = 0) {
    p.phase = phase;
    p.phaseAt = this.simTime;
    p.phaseSec = sec;
  }

  // What runs by itself: the film, and a new empty that is put down.
  stepPlaces() {
    const sup = this.packing.supplies;
    for (const p of this.line.places) {
      // Nobody puts a new empty where the jack or the cage still stands.
      if (p.phase === "empty" && this.line.workers.some((w) => w.rig && Math.hypot(w.rig.x - p.x, w.rig.z - p.z) < CLEAR_OF)) p.phaseAt = this.simTime;
      if (!p.phaseSec || this.simTime - p.phaseAt < p.phaseSec) continue;
      if (p.phase === "film") {
        sup.pallets = Math.max(0, sup.pallets - 1);
        sup.filmRolls = Math.max(0, +(sup.filmRolls - 0.15).toFixed(2));
        p.container.enteredAt = this.simTime;
        this.setPlace(p, "ready");
      } else if (p.phase === "empty") {
        p.container = this.newContainer(p.kind);
        this.setPlace(p, "open");
      }
    }
  }

  // The place that takes the next carton of a channel: the one begun, else the first empty one. -1: none.
  openPlace(channel) {
    const open = this.line.places.filter((p) => p.channel === channel && p.phase === "open");
    const p = open.find((q) => q.container.cartons.length) || open[0];
    return p ? this.line.places.indexOf(p) : -1;
  }

  // The carrier is at the gate: what is begun for this door is closed as it is, once per truck.
  closeParts(bay) {
    for (const p of this.line.places) if (p.channel === (bay === "B" ? "b2b" : "ecom") && p.phase === "open" && p.container.cartons.length) this.setPlace(p, "full");
  }

  // Closed containers of a door that are not on its truck yet.
  closedFor(bay) {
    const { places, lanes, workers, jack } = this.line, channel = bay === "B" ? "b2b" : "ecom";
    let n = 0;
    for (const p of places) if (p.channel === channel && p.container && p.phase !== "open") n++;
    for (const s of lanes[bay]) if (s.container) n++;
    const kind = bay === "B" ? "PALLET" : "CAGE";
    if (jack.load && kind === "PALLET") n++;
    for (const w of workers) if (w.rig && w.rig !== jack && w.rig.load && kind === "CAGE") n++;
    return n;
  }

  // --- What to do next -----------------------------------------------------------------------------------------

  nextDockJob(w) {
    const line = this.line, all = w.role === "all";
    w.steps = []; w.step = 0; w.timer = 0;
    w.job = null; w.place = -1; w.slot = -1; w.bay = null;
    const queue = this.lineQueue(), here = w.x < PLACE_X;
    if (w.role !== "move") {
      w.held = queue >= (here ? LONG_QUEUE : VERY_LONG) || (w.held && queue > SHORT_QUEUE);
      if (here && this.closeJob(w)) return;
      if (w.held || !all) {
        if (this.jackAway() && all && this.openPlace(this.line.belt.items[0].carton.channel) >= 0) { this.parkJob(w); return; }
        if (this.cartonJob(w)) return;
      }
    }
    if (w.role !== "build") {
      const away = this.jackAway(), bays = away ? ["B"] : ["B", "C"]; // the jack is not left standing in the way
      if (this.loadJob(w, bays) || this.moveJob(w, bays)) return;
      if (away) { this.parkJob(w); return; }
    }
    if (all && (this.closeJob(w) || this.cartonJob(w))) return;
    // Nothing to do: to the end of the line, out of the way of whoever fetches a pallet.
    if (w.role !== "move" && w.x < PLACE_X && (Math.abs(w.x - END_X) > 0.2 || Math.abs(w.z - line.belt.z) > 0.2)) this.begin(w, "rest", this.walkWest(w, END_X, line.belt.z));
  }

  begin(w, job, steps) {
    w.job = job;
    w.steps = steps;
  }

  jackAway() {
    const { jack, places } = this.line;
    return Math.abs(jack.x - JACK_X) > 0.05 || Math.abs(jack.z - places[2].z) > 0.05;
  }

  // From where the worker stands to a point in the build area (west of the containers) or east of the highway.
  walkWest(w, x, z) {
    if (w.x < PLACE_X) return Math.hypot(w.x - x, w.z - z) < 0.15 ? [] : [walk({ x, z })];
    return [walk(...this.outOfLane(w), { x: TRUNK_X, z: ROUND_Z }, { x: BUILD_X, z: ROUND_Z }, { x, z })];
  }

  // On foot from a lane or a truck to the trunk: along the way in the middle of its door.
  outOfLane(w) {
    if (w.x < TRUNK_X + 0.6) return [];
    if (w.z > 0) return [BESIDE_JACK];
    const z = this.nearDoor(w.z);
    return [{ x: w.x, z }, { x: TRUNK_X, z }];
  }

  nearDoor(z) {
    const b = this.doorZs[1], c = this.doorZs[2];
    return Math.abs(z - b) < Math.abs(z - c) ? b : c;
  }

  // To a point east of the highway.
  walkEast(w, to) {
    const door = to.z < 0 ? this.nearDoor(to.z) : null, path = [];
    if (to.x < TRUNK_X && door === null) { // beside a container, on this side of the highway
      path.push(...(w.x < PLACE_X ? [{ x: BUILD_X, z: ROUND_Z }] : [...this.outOfLane(w), { x: TRUNK_X, z: ROUND_Z }]), { x: to.x, z: ROUND_Z }, to);
      return [walk(...path)];
    }
    if (w.x < PLACE_X) path.push({ x: BUILD_X, z: ROUND_Z }, { x: TRUNK_X, z: ROUND_Z });
    else if (door !== null && w.z < 0 && this.nearDoor(w.z) === door) return [walk({ x: w.x, z: door }, { x: to.x, z: door }, to)];
    else path.push(...this.outOfLane(w));
    if (door !== null) path.push({ x: TRUNK_X, z: door }, { x: to.x, z: door });
    else path.push({ x: TRUNK_X, z: ROUND_Z }, BESIDE_JACK);
    path.push(to);
    return [walk(...path.filter((p, i) => !i || Math.hypot(p.x - path[i - 1].x, p.z - path[i - 1].z) > 0.3))];
  }

  cartonJob(w) {
    const front = this.lineFront();
    if (!front) return false;
    const i = this.openPlace(front.carton.channel);
    if (i < 0) return false;
    w.place = i;
    this.begin(w, "build", [...this.walkWest(w, END_X, this.line.belt.z), act("take", TAKE[front.carton.channel], "take", W)]);
    return true;
  }

  closeJob(w) {
    const i = this.line.places.findIndex((p) => p.phase === "full");
    if (i < 0) return false;
    const p = this.line.places[i], cage = p.kind === "CAGE";
    w.place = i;
    this.begin(w, "close", [...this.walkWest(w, AT_PLACE_X, p.z), act("close", cage ? STRAP_SEC : FILM_START_SEC, "closed", E)]);
    return true;
  }

  // A free floor place in the lanes of a door: in the emptier lane, the nearest to the door.
  freeLane(bay) {
    const lanes = this.line.lanes[bay], n = (side) => lanes.filter((s) => s.side === side && s.container).length;
    const first = n(1) < n(-1) ? 1 : -1;
    for (const side of [first, -first]) {
      const i = lanes.findIndex((s) => s.side === side && !s.container);
      if (i >= 0) return i;
    }
    return -1;
  }

  // The rig's way to the trunk and along it to `z`. It is on the axis of a door, in front of a place, or parked.
  trunkWay(r, z, lead) {
    const steps = [], h = lead > 0 === z < r.z ? N : S; // which way the load lies from the person on the way there
    if (Math.abs(r.x - TRUNK_X) > 0.05) {
      if (Math.abs(dirZ(r.heading)) > 0.1) steps.push(turn(W));
      steps.push(go(TRUNK_X, r.z, dirX(r.heading) * (TRUNK_X - r.x) > 0 ? 1 : -1));
    }
    if (Math.abs(r.z - z) > 0.05) steps.push(turn(h), go(TRUNK_X, z, lead));
    return steps;
  }

  handle(r) { return { x: r.x - RIG[r.kind].grip * dirX(r.heading), z: r.z - RIG[r.kind].grip * dirZ(r.heading) }; }

  // To the handle of the jack, and hold of it.
  toJack(w) {
    const { jack } = this.line, at = this.handle(jack);
    return [...(Math.hypot(w.x - at.x, w.z - at.z) < 0.15 ? [] : this.walkEast(w, at)), act("lift", GRIP_SEC, "holdJack", jack.heading)];
  }

  // A closed container to the lane of its door. The truck that stands there first.
  moveJob(w, bays) {
    const { places, jack } = this.line, ob = this.outbound;
    const ready = places.map((p, i) => i).filter((i) => places[i].phase === "ready");
    const at = (i) => (places[i].kind === "PALLET" ? ob.bayB : ob.bayC).truck.phase === "work";
    ready.sort((a, b) => at(b) - at(a) || places[a].phaseAt - places[b].phaseAt || a - b);
    for (const i of ready) {
      const p = places[i], bay = p.kind === "PALLET" ? "B" : "C", slot = this.freeLane(bay);
      if (slot < 0 || !bays.includes(bay)) continue;
      const to = this.line.lanes[bay][slot], door = this.doorZs[BAY_DOOR[bay]], into = to.side < 0 ? N : S;
      w.place = i; w.bay = bay; w.slot = slot;
      if (bay === "C") {
        this.begin(w, "move", [...this.walkEast(w, { x: PLACE_X + EAST_OF, z: p.z }), act("lift", GRIP_SEC, "gripCage", W),
          go(TRUNK_X, p.z, -1), turn(N), go(TRUNK_X, door, 1), turn(E), go(to.x, door, 1), turn(into), go(to.x, to.z, 1), act("lift", GRIP_SEC, "park")]);
      } else {
        this.begin(w, "move", [...this.toJack(w), ...this.trunkWay(jack, p.z, 1), turn(W), go(PLACE_X, p.z, 1), act("lift", LIFT_SEC, "liftPallet"),
          go(TRUNK_X, p.z, -1), turn(S), go(TRUNK_X, door, -1), turn(W), go(to.x, door, -1), turn(into), go(to.x, to.z, 1), act("lift", LIFT_SEC, "park"), go(to.x, door, -1), act("lift", 0, "leaveJack")]);
      }
      return true;
    }
    return false;
  }

  // The next container from the lane into the truck at the door, front of the lane first.
  loadJob(w, bays) {
    const { lanes, jack } = this.line, ob = this.outbound;
    for (const bay of bays) {
      const tr = ob["bay" + bay].truck;
      if (tr.phase !== "work" || tr.load.containers.length >= slotOf(tr.kind, 0).capacity) continue;
      const to = slotOf(tr.kind, tr.load.containers.length), door = this.doorZs[BAY_DOOR[bay]], want = to.z < 0 ? -1 : 1;
      let i = lanes[bay].findIndex((s) => s.container && s.side === want);
      if (i < 0) i = lanes[bay].findIndex((s) => s.container);
      if (i < 0) continue;
      const from = lanes[bay][i], into = from.side < 0 ? N : S, line = door + to.z, x = this.bounds.east + to.x;
      w.bay = bay; w.slot = i;
      if (bay === "C") {
        const stand = { x: from.x, z: from.z - from.side * RIG.CAGE.grip };
        this.begin(w, "load", [...this.walkEast(w, stand), act("lift", GRIP_SEC, "gripLane", into), go(from.x, line, -1), turn(E), go(x, line, 1), act("lift", GRIP_SEC, "aboard")]);
      } else {
        const near = jack.z < -1 && this.nearDoor(jack.z) === door, steps = near ? [] : [...this.trunkWay(jack, door, -1), turn(W)];
        this.begin(w, "load", [...this.toJack(w), ...steps, ...this.alongAxis(near ? jack : { x: TRUNK_X, z: door, heading: W }, from.x, line),
          turn(into), go(from.x, from.z, 1), act("lift", LIFT_SEC, "liftLane"), go(from.x, line, -1), turn(E), go(x, line, 1), act("lift", LIFT_SEC, "aboard"),
          go(this.bounds.east - APRON, line, -1), act("lift", 0, "leaveJack")]);
      }
      return true;
    }
    return false;
  }

  // On the way into the truck, to the height of a place in the lane. Out of a truck it first goes over to the side of the
  // next place, or whoever holds it would turn into the lane behind.
  alongAxis(r, x, line) {
    if (r.x > this.bounds.east - APRON - 0.1 && Math.abs(r.z - line) > 0.1) {
      return [turn(N), go(r.x, line, line < r.z ? 1 : -1), turn(W), go(x, line, 1)];
    }
    if (Math.abs(r.x - x) < 0.05) return [];
    const steps = Math.abs(dirZ(r.heading)) > 0.1 ? [turn(W)] : [], h = steps.length ? W : r.heading;
    return [...steps, go(x, r.z, dirX(h) * (x - r.x) > 0 ? 1 : -1)];
  }

  parkJob(w) {
    const { jack, places } = this.line, z = places[2].z;
    this.begin(w, "home", [...this.toJack(w), ...this.trunkWay(jack, z, 1), turn(W), go(JACK_X, z, -1), act("lift", 0, "leaveJack")]);
  }

  // --- Steps ---------------------------------------------------------------------------------------------------

  dockStep(w, peers, dt) {
    const s = w.steps[w.step];
    if (s.do === "walk") {
      if (w.path !== s.path) { this.send(w, "walk", s.path); }
      w.walkSec += dt;
      if (this.turnsFirst(w, w, dt)) return;
      // Round the corner of the containers before it turns east, not from as far as it can cut it.
      if (w.pathIdx && w.x < PLACE_X && w.z > NORTH_OF_PLACES + 0.02 && w.path[w.pathIdx].x > PLACE_X) w.pathIdx--;
      const there = this.walkPacker(w, w, peers, dt);
      this.keepOff(w);
      if (there) this.stepDone(w);
    } else if (s.do === "act") {
      w.phase = s.phase;
      const p = w.place >= 0 ? this.line.places[w.place] : null;
      const h = s.h !== undefined ? s.h : w.rig ? w.rig.heading : undefined, before = w.steps[w.step - 1];
      if (h !== undefined) this.facePacker(w, h, dt);
      if (!w.rig && before && before.do === "walk") this.stepUpTo(w, before.path[before.path.length - 1]);
      if (s.done === "closed" && p.phase === "full") this.setPlace(p, "closing", s.sec);
      w.timer += dt;
      if (w.timer >= s.sec && this.dockDone(w, s.done)) this.stepDone(w);
    } else if (this.driveRig(w, s, peers, dt)) this.stepDone(w);
  }

  // Shoulders clear of the end of the line and of the containers, whichever way round someone else it walks.
  keepOff(w) {
    const { belt } = this.line, west = PLACE_X - HALF.PALLET.x - SHOULDER;
    let x = w.x, z = w.z;
    if (z > belt.z - belt.width / 2 - SHOULDER && x < belt.x1 + SHOULDER) x = belt.x1 + SHOULDER;
    else if (z > NORTH_OF_PLACES && x > west && x < PLACE_X + HALF.CAGE.x + SHOULDER) {
      if (z < NORTH_OF_PLACES + 0.3) z = NORTH_OF_PLACES;
      else if (x < PLACE_X) x = west;
    }
    w.x += Math.max(-SIDLE, Math.min(SIDLE, x - w.x));
    w.z += Math.max(-SIDLE, Math.min(SIDLE, z - w.z));
  }

  // The last hand's breadth to where the work is.
  stepUpTo(w, at) {
    const d = Math.hypot(at.x - w.x, at.z - w.z), f = d > 0.04 ? 0.04 / d : 1;
    w.x += (at.x - w.x) * f; w.z += (at.z - w.z) * f;
  }

  stepDone(w) {
    this.traffic.motion.stop(w.id);
    w.step++;
    w.timer = 0;
    w.path = []; w.pathIdx = 0;
    w.stood = 0; w.blocker = null;
  }

  // The end of something done by hand. False: not possible yet, it goes on standing there.
  dockDone(w, what) {
    const line = this.line, p = w.place >= 0 ? line.places[w.place] : null, slot = w.slot >= 0 ? line.lanes[w.bay][w.slot] : null, ob = this.outbound;
    const motion = this.traffic.motion.state(w.id);
    if (what === "take") {
      const o = line.belt.items.shift();
      w.carton = o.carton;
      w.steps.push(walk({ x: AT_PLACE_X, z: p.z }), act("put", PLACE[o.carton.channel], "put", E));
    } else if (what === "put") {
      // Marked for the truck meanwhile (closeParts): this carton still goes in, whoever fills it also closes it.
      if (!p.container.cartons.length) p.container.enteredAt = this.simTime;
      p.container.cartons.push(w.carton);
      ob[w.carton.channel === "b2b" ? "bayB" : "bayC"].cartonsTotal++;
      w.carton = null;
      if (this.containerFull(p)) this.setPlace(p, "full");
    } else if (what === "closed") {
      if (p.kind === "CAGE") { p.container.enteredAt = this.simTime; this.setPlace(p, "ready"); }
      else this.setPlace(p, "film", p.container.wrapSec = TURNTABLE * this.sampleWrapTime(p.container.cartons.length / CARTONS_PER_PALLET));
    } else if (what === "gripCage" || what === "gripLane") {
      const from = what === "gripCage" ? p : slot;
      w.rig = newRig("CAGE", from.container.id, from.x, from.z, what === "gripCage" ? W : from.side < 0 ? N : S);
      this.pickUp(w.rig, from);
    } else if (what === "holdJack") {
      w.rig = line.jack;
    } else if (what === "liftPallet" || what === "liftLane") {
      this.pickUp(w.rig, what === "liftPallet" ? p : slot);
      w.rig.up = true;
    } else if (what === "park") {
      slot.container = w.rig.load;
      this.putDown(w);
    } else if (what === "aboard") {
      const tr = ob["bay" + w.bay].truck;
      this.loadOnTruck(tr, w.rig.load);
      tr.onBoard = tr.load.containers.length;
      if (w.bay === "B") { ob.bayB.palletsLoaded++; this.packing.palletsShipped++; tr.loadedThisTrip++; } else line.stats.cagesLoaded++;
      this.putDown(w);
    } else if (what === "leaveJack") w.rig = null;
    if (!w.rig) motion.trolley = undefined;
    return true;
  }

  pickUp(rig, from) {
    rig.load = from.container;
    from.container = null;
    if (from.phase) this.setPlace(from, "empty", NEW_EMPTY_SEC);
    rig.load.enteredAt = this.simTime;
  }

  putDown(w) {
    w.rig.load.enteredAt = this.simTime;
    w.rig.load = null;
    w.rig.up = false;
    if (w.rig.kind === "CAGE") w.rig = null;
  }

  // --- The rig: a cage or the pallet jack, and who moves it ------------------------------------------------------

  // One tick of a leg (go) or a turn on the spot. True when it is done.
  driveRig(w, s, peers, dt) {
    const r = w.rig, R = RIG[r.kind];
    w.phase = "drive";
    if (w.giving) { this.giveWay(w, s, peers, dt); return false; }
    let x = r.x, z = r.z, heading = r.heading, v = r.v, done = false;
    if (s.do === "turn") {
      const d = turnTo(heading, s.h), most = R.turn * dt;
      done = Math.abs(d) <= most;
      heading = done ? s.h : heading + Math.sign(d) * most;
      v = 0;
    } else {
      const left = Math.hypot(s.x - x, s.z - z);
      if (s.x0 === undefined) { s.x0 = x; s.z0 = z; }
      if (r.v === 0 && this.highwayAhead(w, r, s) && w.stood < CROSS_WAIT) {
        const truck = this.truckComing(z);
        if (truck) { this.rigStands(w, truck.id, dt); return false; }
      }
      v = Math.min(R.speed, v + R.accel * dt, Math.sqrt(2 * R.accel * left) + 0.02);
      const step = Math.min(left, v * dt);
      done = left - step < 1e-6;
      if (left > 0) { x += (s.x - x) / left * step; z += (s.z - z) / left * step; }
      if (done) { x = s.x; z = s.z; v = 0; }
    }
    const who = this.rigMeets(w, r, x, z, heading, peers);
    if (who) {
      r.v = 0;
      this.rigStands(w, who, dt);
      const f = this.forklifts.find((o) => o.id === who);
      if (s.do === "go" && f && f.isBlocked && w.stood >= GIVE_WAY_SEC) w.giving = { id: who, left: GIVE_WAY_M, sec: 0 };
      return false;
    }
    // Pulling the jack a longer way the person walks ahead and looks there; else the eyes are on the load.
    if (s.do === "go" && s.long === undefined) s.long = r.kind === "JACK" && s.lead < 0 && Math.hypot(s.x - x, s.z - z) > 3;
    this.rigTo(w, x, z, heading, v, s.long, dt);
    return done;
  }

  // Back along the leg, and there until the forklift is gone.
  giveWay(w, s, peers, dt) {
    const r = w.rig, g = w.giving, f = this.forklifts.find((o) => o.id === g.id), d = Math.hypot(s.x0 - r.x, s.z0 - r.z);
    g.sec += dt;
    if (g.sec > GIVE_WAY_MOST || Math.hypot(f.x - r.x, f.z - r.z) > 4) { w.giving = null; r.v = 0; return; }
    const step = Math.min(0.5 * dt, g.left, d), x = d ? r.x + (s.x0 - r.x) / d * step : r.x, z = d ? r.z + (s.z0 - r.z) / d * step : r.z;
    const who = step > 1e-6 ? this.rigMeets(w, r, x, z, r.heading, peers) : g.id;
    if (who) { this.rigStands(w, who, dt); return; }
    g.left -= step;
    this.rigTo(w, x, z, r.heading, 0, false, dt);
  }

  // The rig to its next pose, and who moves it along with it.
  rigTo(w, x, z, heading, v, ahead, dt) {
    const r = w.rig, motion = this.traffic.motion.state(w.id);
    const px = w.x, pz = w.z;
    r.x = x; r.z = z; r.heading = heading; r.v = v;
    ({ x: w.x, z: w.z } = this.handle(r));
    const moved = Math.hypot(w.x - px, w.z - pz);
    this.facePacker(w, ahead ? heading + Math.PI : heading, dt);
    w.stride += moved; w.walked += moved; w.walkSec += dt;
    w.stood = 0; w.blocker = null;
    motion.vx = (w.x - px) / dt; motion.vz = (w.z - pz) / dt; motion.heading = -heading;
    // What the forklifts see of it: a box as wide as a pallet across its way over the highway.
    motion.trolley = { x: r.x, z: r.z, heading: Math.PI / 2, parked: false };
  }

  rigStands(w, who, dt) {
    this.traffic.motion.stop(w.id);
    w.stood += dt;
    w.blocker = who;
  }

  highwayAhead(w, r, s) {
    const at = this.anchors.eastHighwayX;
    return Math.abs(s.x - r.x) > CROSS_HALF && (r.x - at) * (s.x - at) < 0;
  }

  // Forklift or person the rig would touch in its next pose, if that brings it nearer than it is.
  rigMeets(w, r, x, z, heading, peers) {
    const gap = (px, pz, h, o) => this.rigGap(r, px, pz, h, o);
    for (const f of this.forklifts) {
      if (Math.abs(f.x - x) > 5 || Math.abs(f.z - z) > 5) continue;
      const g = this.truckRigGap(r, x, z, heading, f);
      if (g < NEAR_TRUCK && g < this.truckRigGap(r, r.x, r.z, r.heading, f) - 1e-6) return f.id;
    }
    for (const p of [...peers.filter((q) => !q.vehicle), ...this.line.workers]) {
      if (p.id === w.id || Math.abs(p.x - x) > 4 || Math.abs(p.z - z) > 4) continue;
      const g = gap(x, z, heading, p) - 0.28;
      if (g < NEAR_PERSON && g < gap(r.x, r.z, r.heading, p) - 0.28 - 1e-6) return p.id;
    }
    return null;
  }

  // The boxes of a rig in a pose: { from, to, half } along its heading from the middle of the load.
  rigBoxes(r) {
    const { grip, body } = RIG[r.kind], load = r.kind === "CAGE" ? HALF.CAGE : r.load ? HALF.PALLET : { x: 0.57, z: 0.34 };
    const boxes = [{ from: -load.x, to: load.x, half: Math.max(load.z, r.kind === "CAGE" ? load.x : 0) }, { from: -grip - 0.25, to: -grip + 0.25, half: 0.28 }];
    if (body) boxes.push(body);
    return boxes;
  }

  // m from the outline of a rig to a point.
  rigGap(r, x, z, h, p) {
    const c = dirX(h), s = dirZ(h), a = (p.x - x) * c + (p.z - z) * s, b = (p.z - z) * c - (p.x - x) * s;
    let least = Infinity;
    for (const o of this.rigBoxes(r)) least = Math.min(least, Math.hypot(Math.max(o.from - a, a - o.to, 0), Math.max(Math.abs(b) - o.half, 0)));
    return least;
  }

  // m between a rig and a forklift, by the corners and middles of the sides of each.
  truckRigGap(r, x, z, h, f) {
    const c = Math.cos(f.heading), s = -Math.sin(f.heading), hc = dirX(h), hs = dirZ(h);
    let least = Infinity;
    for (const a of [-TRUCK.back, -0.9, 0, TRUCK.front]) for (const b of [-TRUCK.half, TRUCK.half]) least = Math.min(least, this.rigGap(r, x, z, h, { x: f.x + a * c - b * s, z: f.z + a * s + b * c }));
    for (const o of this.rigBoxes(r)) for (const a of [o.from, (o.from + o.to) / 2, o.to]) for (const b of [-o.half, 0, o.half]) {
      const dx = x + a * hc - b * hs - f.x, dz = z + a * hs + b * hc - f.z, u = dx * c + dz * s, v = dz * c - dx * s;
      least = Math.min(least, Math.hypot(Math.max(-TRUCK.back - u, u - TRUCK.front, 0), Math.max(Math.abs(v) - TRUCK.half, 0)));
    }
    return least;
  }
}

module.exports = { DockWorkMethods, RIG };
