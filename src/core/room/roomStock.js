// What stands on the room's shelves (docs/design/room-in-3d.md): the sim's own stock (sim.trueInventory), not a pattern. A product's place on
// a shelf is its cell (the form's products to a shelf side by side); it shows as many boxes, stacked, as it has pairs, up to three; a cell
// the engine left empty, or picked empty, is empty. The run's rule "enough" stocks what the day orders, so the shelves empty as it goes.
// One InstancedMesh for all boxes; only the cells that held anything at the start are watched, and it is rebuilt when one of them changed.
import { Color, InstancedMesh, MeshLambertMaterial, Object3D } from "three";
import { box } from "./roomScene";

const KRAFT = ["#b5875a", "#a87c4f", "#c79f71", "#b98d5e", "#9c7347", "#3a3a3a", "#d9792b", "#e9e4da", "#365f8c", "#7a8f5a"];
const HIGH = 3; // boxes drawn one above the other at most (a shelf is 0.4 m apart; a box 0.12 m high)

export default class RoomStock {
  constructor(root, per) {
    this.root = root;
    this.per = per;
    this.mesh = null;
    this.cells = []; // { cell, x, y, z, w, d, color, shown }
    this.o = new Object3D();
    this.c = new Color();
  }

  /** The cells of a new sim (each start of the day). */
  attach(sim) {
    this.sim = sim;
    this.cells = [];
    for (const l of sim.locs) {
      const cells = sim.trueInventory.locations.get(l.id) || [];
      const per = Math.max(this.per, cells.length), bw = (l.sw - 0.04) / per, depth = Math.min(0.32, l.depth - 0.06);
      cells.forEach((cell, k) => {
        if (!(cell.qty > 0)) return; // nothing here at the start, nothing ever (nobody refills)
        this.cells.push({ cell, x: l.sx - l.sw / 2 + 0.02 + bw * (k + 0.5), y: l.base, z: l.sz + l.facing * (l.depth / 2 - depth / 2 - 0.02),
          w: Math.max(0.02, Math.min(0.19, bw - 0.012)), d: depth, color: KRAFT[(k * 3 + (cell.index | 0) * 7) % KRAFT.length], shown: -1 });
      });
    }
    const need = Math.max(1, this.cells.length * HIGH);
    if (!this.mesh || this.mesh.instanceMatrix.count < need) {
      if (this.mesh) { this.root.remove(this.mesh); this.mesh.dispose(); }
      this.mesh = new InstancedMesh(box, new MeshLambertMaterial({ color: 0xffffff }), need);
      this.mesh.castShadow = this.mesh.receiveShadow = true;
      this.root.add(this.mesh);
    }
    this.sync(true);
  }

  /** Redraws when a watched cell's pairs changed. Returns the number of boxes drawn. */
  sync(force = false) {
    let changed = force;
    for (const s of this.cells) { const n = Math.min(HIGH, s.cell.qty); if (n !== s.shown) { s.shown = n; changed = true; } }
    if (!changed) return this.mesh.count;
    let i = 0;
    const { o, c, mesh } = this;
    for (const s of this.cells) for (let k = 0; k < s.shown; k++) {
      o.position.set(s.x, s.y + 0.065 + k * 0.125, s.z); o.scale.set(s.w, 0.115, s.d); o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, c.set(s.color)); i++;
    }
    mesh.count = i;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return i;
  }

  /** Pairs on the shelves, as the sim counts them. */
  pairs() { return this.cells.reduce((n, s) => n + s.cell.qty, 0); }
}
