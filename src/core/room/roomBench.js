// The packing benches of the visitor's room (docs/design/room-in-3d.md): the hall's bench (footwear/assets/packing.js: its frame, top, lower
// and upper shelf, light bar, monitor, scanner, tape and label printer, mailers and polybags) built to the staffed table's own footprint,
// 1.6 m along the front wall and 0.8 m deep, so it stands nowhere else (roomProps.js). The goods on it are the sim's: an open carton
// while the station packs, filling with the job's pairs as the job goes (packStations[k].activeJob), and under the bench the totes of the
// orders waiting to be packed (the sim's packing queues, spread over the staffed tables).
import { Group, MeshLambertMaterial } from "three";
import { Kit, C, instanced as pool, setInstance, commit, bodyMat } from "../footwear/assets/kit";
import { bench, monitor, scanner, labelPrinter, tapeDispenser } from "../footwear/assets/packing";
import { cardboardTexture } from "../footwear/textures";
import { SHOEBOX_COLORS } from "../footwear/palette";
import { hashString } from "../footwear/util3d";

const W = 1.6, D = 0.8, TOP = 0.92; // the bench along the table (local x = the engine's z), its depth (local -z towards the wall), its top
const CARTON = { x: 0.32, z: 0.1, w: 0.5, d: 0.36, h: 0.26 }; // the open carton in front of the packer (who stands at local x 0.45)
const PAIR = { w: 0.155, h: 0.11, d: 0.32 };
const TOTE = { w: 0.6, h: 0.24, d: 0.4 }, TOTES = [[-0.38, 0], [0.38, 0], [-0.38, 1], [0.38, 1]]; // under the bench, two side by side, two high

function openCarton() {
  const k = new Kit(), { w, d, h } = CARTON;
  k.box(w, 0.01, d, 0, 0.005, 0, C.kraft);
  for (const s of [-1, 1]) {
    k.box(w, h, 0.008, 0, h / 2, s * d / 2, C.kraft);
    k.box(0.008, h, d, s * w / 2, h / 2, 0, C.kraft);
    k.box(w, 0.008, d / 2, 0, h + 0.07, s * (d / 2 + 0.06), C.kraftLight, { rx: s * 1.1 });
  }
  const m = k.mesh(bodyMat());
  m.position.set(CARTON.x, TOP, CARTON.z);
  m.visible = false;
  return m;
}

function furniture() {
  const k = new Kit();
  bench(k, { w: W, d: D });
  monitor(k, -0.45);
  scanner(k, -0.08);
  tapeDispenser(k, 0.14);
  labelPrinter(k, 0.55, true);
  for (let i = 0; i < 3; i++) k.box(0.28, 0.12, 0.2, -0.62 + i * 0.3, 1.63, -0.24, C.kraft); // mailers on the upper shelf
  for (let i = 0; i < 4; i++) k.box(0.3, 0.012, 0.24, 0.5, 1.575 + i * 0.012, -0.24, 0x7f8c99); // polybags
  for (let i = 0; i < 6; i++) k.box(1.2, 0.02, 0.18, 0, 0.29 + i * 0.022, -0.25, C.kraftLight); // flat carton blanks behind the totes
  return k.mesh(bodyMat());
}

export default class RoomBenches {
  /** root: the room's group (engine coordinates); f: the block floor. One bench on each staffed table. */
  constructor(root, f) {
    this.tables = f.tables.slice(0, f.staffed);
    this.benches = this.tables.map((tb) => {
      const g = new Group(), carton = openCarton();
      g.add(furniture(), carton);
      g.position.set(tb.x, 0, tb.z);
      g.rotation.y = -Math.PI / 2; // the bench's x along the table (the engine's z), its back to the front wall (+x)
      root.add(g);
      return { group: g, carton, table: tb, shown: -1, waiting: -1 };
    });
    this.pairs = pool(new MeshLambertMaterial({ color: 0xffffff, map: cardboardTexture() }), 6 * this.benches.length);
    this.totes = pool(new MeshLambertMaterial({ color: 0xffffff }), TOTES.length * this.benches.length);
    root.add(this.pairs, this.totes);
  }

  get cartons() { return this.benches.map((b) => b.carton); }

  attach(sim) { this.sim = sim; for (const b of this.benches) { b.shown = -1; b.waiting = -1; } this.update(true); }

  /** The goods as the sim has them now: the pairs packed so far into each open carton, the totes waiting. */
  update(force = false) {
    const sim = this.sim, n = this.benches.length;
    if (!sim || !n) return;
    const pk = sim.packing, waiting = (pk ? pk.ecomQueues.size + pk.b2bQueues.size : 0);
    let changed = force;
    this.benches.forEach((b, k) => {
      const job = sim.packStations[k] && sim.packStations[k].activeJob;
      const shown = job ? Math.min(6, Math.max(1, Math.ceil((job.count || 1) * Math.min(1, (job.elapsed || 0) / Math.max(1, job.duration || 1))))) : 0;
      const wait = Math.min(TOTES.length, Math.floor((waiting + n - 1 - k) / n));
      if (shown !== b.shown || wait !== b.waiting) changed = true;
      b.shown = shown; b.waiting = wait; b.job = job;
    });
    if (!changed) return;
    let p = 0, t = 0;
    for (const b of this.benches) {
      const tb = b.table, at = (lx, lz) => [tb.x - lz, tb.z + lx]; // the bench's local x, z in the engine's
      for (let i = 0; i < b.shown; i++) {
        const [x, z] = at(CARTON.x + (i % 3 - 1) * (PAIR.w + 0.005), CARTON.z);
        const color = SHOEBOX_COLORS[hashString(String(b.job.orderId) + i) % SHOEBOX_COLORS.length];
        setInstance(this.pairs, p++, x, TOP + 0.012 + PAIR.h * (Math.floor(i / 3) + 0.5), z, PAIR.d, PAIR.h - 0.004, PAIR.w, color);
      }
      for (let i = 0; i < b.waiting; i++) {
        const [lx, layer] = TOTES[i], [x, z] = at(lx, 0.08);
        setInstance(this.totes, t++, x, 0.265 + TOTE.h * (layer + 0.5) + layer * 0.01, z, TOTE.d, TOTE.h, TOTE.w, i % 3 === 2 ? 0x3d7a4a : 0x2c5f8a);
      }
    }
    commit(this.pairs, p);
    commit(this.totes, t);
  }
}
