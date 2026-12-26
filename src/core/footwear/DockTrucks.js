// The truck of one dock door over the yard: posed by core/sim/yard/site.js driveIn / driveOut from the phase of the engine's
// truck and the seconds since it began. Doors, lamps and the indoor door panel follow from that alone, not from frame
// time, so that any playback speed (and a jump) shows the same picture.
import { driveIn, driveOut, TRUCKS } from "../sim/yard/site";
import { makeTruck, rearOf } from "./assets/trucks";
import { BoxBufferGeometry, Group, Mesh, MeshLambertMaterial } from "three";

const DOOR_SEC = 3; // s to swing the rear doors open
const DOORWAY = { half: 1.65, top: 3.7 }; // m, building.js
const rubber = new MeshLambertMaterial({ color: 0x23272c });
// The curtains of the dock shelter, seen from inside: they close the doorway round the rear end of a truck.
function curtains(kind, x, z) {
  const { width, top } = rearOf(kind), g = new Group(), side = DOORWAY.half - width / 2 + 0.04;
  const part = (h, w, y, dz) => { const m = new Mesh(new BoxBufferGeometry(0.04, h, w), rubber); m.position.set(x, y, z + dz); g.add(m); };
  part(DOORWAY.top - top, 2 * DOORWAY.half, (DOORWAY.top + top) / 2, 0);
  for (const s of [-1, 1]) part(top, side, top / 2, s * (DOORWAY.half - side / 2));
  g.visible = false;
  return g;
}
const AT_DOCK = { docked: true, work: true, closing: true, leaving: true };

export default class DockTruck {
  constructor({ scene, exterior, indoorDoor, door, cutaway = false, seed = 7 + door, color = door === 0 ? "red" : undefined }) {
    Object.assign(this, { scene, exterior, indoorDoor, door, cutaway, seed, color });
    this.kinds = {}; // kind -> {truck, in, out}
    this.current = null; // of kinds: the one that is shown
    this.key = "";
    this.docked = false;
  }

  of(kind) {
    let k = this.kinds[kind];
    if (!k) {
      const truck = makeTruck(kind, { color: this.color, seed: this.seed });
      truck.group.visible = false;
      truck.setCutaway(this.cutaway);
      this.scene.add(truck.group);
      const { site } = this.exterior, seal = curtains(kind, site.east - 0.02, site.doors[this.door]);
      this.scene.add(seal);
      k = this.kinds[kind] = { truck, seal, in: driveIn(this.exterior.site, kind, this.door), out: driveOut(this.exterior.site, kind, this.door) };
    }
    return k;
  }

  get truck() { return this.current && this.current.truck; }

  // phase: away | called | in | docked | work | closing | leaving | out; t: s since it began. True if the picture changed.
  show(kind, phase, t) {
    const there = Boolean(kind) && phase !== "away" && phase !== "called";
    const k = there ? this.of(kind) : null;
    const docked = there && Boolean(AT_DOCK[phase]);
    const key = !there ? "" : docked ? kind + " docked" : kind + " " + phase + " " + t.toFixed(3);
    let changed = false;
    if (k !== this.current) {
      if (this.current) this.current.truck.group.visible = this.current.seal.visible = false;
      this.current = k;
      changed = true;
    }
    if (docked !== this.docked) { this.docked = docked; changed = true; }
    this.exterior.setDock(this.door, docked);
    if (this.indoorDoor) this.indoorDoor.visible = !docked;
    if (key === this.key) return changed;
    this.key = key;
    if (!there) return true;
    const { truck } = k;
    truck.group.visible = true;
    k.seal.visible = docked && !this.cutaway;
    const leaving = phase === "out", way = phase === "in" ? k.in : k.out;
    const at = docked ? 0 : Math.max(0, Math.min(way.seconds, t));
    const p = way.pose(at);
    truck.pose(p);
    // The doors are opened at the stop before backing in (there is no room at the dock), and shut again once clear.
    let open = 1;
    if (phase === "in") open = Math.max(0, Math.min(1, (at - way.parts[0].time.total - 1) / DOOR_SEC));
    else if (leaving) open = Math.abs(p.x - this.exterior.site.east) < TRUCKS[kind].rear + 2.5 ? 1 : 0;
    truck.setDoors(open);
    truck.setReverse(!docked && p.reverse);
    let brake = false, turn = 0;
    if (!docked) { // braking: at rest, or slower than a moment ago
      const a = way.pose(Math.max(0, at - 0.5)), b = way.pose(Math.max(0, at - 1));
      brake = !p.moving || Math.abs(p.travel - a.travel) < Math.abs(a.travel - b.travel) - 0.02;
      turn = p.cab ? p.hitch : p.steer;
    }
    truck.setBrakeLights(brake);
    truck.setIndicator(!docked && !p.reverse && Math.abs(turn) > 0.08 ? Math.sign(turn) : 0);
    truck.group.updateMatrixWorld(true);
    return true;
  }

  // Blinks the indicators (wall clock).
  update(dt) { return Boolean(this.current) && this.current.truck.update(dt); }

  // Gives the door back to the indoor panel and hides the truck.
  clear() {
    this.show(null, "away", 0);
    this.exterior.setDock(this.door, null);
  }
}
