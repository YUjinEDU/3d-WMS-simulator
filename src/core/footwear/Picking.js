import { BoxGeometry, Group, Mesh, MeshLambertMaterial, SphereGeometry, Vector3 } from "three";
import { pick } from "./inventory";
import { FACE_DEPTH } from "./layout";
import { makeTrolley } from "./props";
import { cardboardTexture } from "./textures";

function picker() {
  const rig = new Group();
  const cart = makeTrolley();
  cart.position.x = 0.85;
  rig.add(cart);
  const part = (color, x, y, z, w, h, d, round = false) => {
    const geometry = round ? new SphereGeometry(w, 12, 10) : new BoxGeometry(w, h, d);
    const mesh = new Mesh(geometry, new MeshLambertMaterial({ color }));
    mesh.position.set(x, y, z);
    rig.add(mesh);
    return mesh;
  };
  part(0xff8126, 0, 1.15, 0, 0.29, 0.6, 0.43);
  part(0xdde7de, 0, 1.12, 0, 0.30, 0.065, 0.44);
  part(0xb97e59, 0.02, 1.59, 0, 0.145, 0, 0, true);
  part(0x18354c, 0.01, 1.69, 0, 0.155, 0, 0, true).scale.y = 0.63;
  part(0x18354c, 0.14, 1.69, 0, 0.21, 0.025, 0.26);
  const legs = [], arms = [];
  for (const side of [-1, 1]) {
    const leg = part(0x20364b, 0, 0.89, side * 0.113, 0.17, 0.8, 0.17);
    leg.geometry.translate(0, -0.4, 0);
    const shoe = part(0x162433, 0.05, -0.82, 0, 0.29, 0.13, 0.18);
    leg.add(shoe);
    legs.push(leg);
    const arm = part(0x24475b, 0, 1.37, side * 0.24, 0.12, 0.52, 0.12);
    arm.geometry.translate(0, -0.26, 0);
    arm.rotation.z = 0.69;
    arm.add(part(0xb97e59, 0, -0.52, 0, 0.075, 0, 0, true));
    arms.push(arm);
  }
  return { rig, legs, arms };
}

// A single manual selection per trip. Only the instance matrix changes.
// The source cells and recorded pick history stay immutable.
export default class Picking {
  constructor(sim, status) {
    this.sim = sim;
    this.status = status;
    Object.assign(this, picker());
    this.parcel = new Mesh(new BoxGeometry(0.369, 0.146, 0.369), new MeshLambertMaterial({ map: cardboardTexture() }));
    sim.scene.add(this.rig, this.parcel);
    this.reset();
  }

  reset() {
    this.active = this.parcel.visible = false;
    this.rig.visible = true;
    this.rig.position.set(this.sim.io.x, 0, this.sim.io.z);
    this.rig.rotation.y = 0;
    this.legs.forEach(leg => { leg.rotation.z = 0; });
    this.arms.forEach(arm => { arm.rotation.z = 0.69; });
    this.last = null;
    this.job = null;
    this.status.textContent = "Pick a box on level 1 or 2";
    this.sim.hoverDirty = true;
  }

  start(hit, manual = true) {
    if (this.active) return;
    const w = this.sim;
    if (!hit || hit.loc.level > 2 || (manual && w.viewMode !== "boxes")) {
      this.status.textContent = "Choose a shoe box on level 1 or 2 in Boxes view";
      return;
    }
    const { loc, slot } = hit;
    this.cell = w.inventory.locations.get(loc.id)[slot.cells[0]];
    this.last = { loc, slot: { ...slot, cells: [...slot.cells] }, k: this.cell.index };
    this.job = null;
    this.active = this.rig.visible = true;
    this.phase = "outbound";
    this.stride = 0;
    this.rig.position.set(w.io.x, 0, w.io.z);
    // Follow consecutive CC nodes, then the horizontal LC–CC or CC–RC edge.
    const z = w.T.z(loc.aisleY);
    const direction = Math.sign(z - w.io.z);
    this.route = w.meta.supportPoints.filter(p => p.label.startsWith("CC-"))
      .map(p => new Vector3(w.T.x(p.x), 0, w.T.z(p.y)))
      .filter(p => (p.z - w.io.z) * direction > 0 && (z - p.z) * direction >= 0)
      .sort((a, b) => direction * (a.z - b.z));
    this.route.unshift(this.rig.position.clone());
    this.route.push(new Vector3(slot.x, 0, z));
    // Leave the support line for the last metre beside the rack.
    this.route.push(new Vector3(slot.x, 0, loc.rackZ + loc.facing * (FACE_DEPTH + 0.45)));
    this.step = 1;
    this.status.textContent = "Picking " + loc.id + " · simulated";
    this.parcel.material.color.copy(w.cartonColor(loc, slot, this.cell.index));
    if (manual) w.inspectLocation(loc, true);
  }

  update(dt) {
    if (!this.active) return;
    const { rig, sim, last: { slot } } = this;
    if (this.phase === "transfer") {
      this.elapsed += dt;
      const t = Math.min(1, this.elapsed / 2);
      const reach = Math.sin(Math.PI * t);
      this.arms.forEach(arm => { arm.rotation.z = 0.69 + reach * 0.82; });
      const dest = rig.localToWorld(new Vector3(0.85, 0.99, 0));
      this.parcel.position.set(slot.x, slot.y, slot.z).lerp(dest, t);
      this.parcel.position.y += reach * 0.34;
      if (t === 1) {
        this.phase = "return";
        this.step -= 1;
        this.status.textContent = "Returning to CC-08 · simulated";
      }
      return;
    }
    const delta = this.route[this.step].clone().sub(rig.position);
    const distance = delta.length();
    const travel = Math.min(distance, dt * 1.65);
    if (distance > 0) {
      rig.rotation.y = Math.atan2(-delta.z, delta.x);
      rig.position.addScaledVector(delta, travel / distance);
    }
    this.stride += travel;
    this.legs.forEach((leg, i) => { leg.rotation.z = Math.sin(this.stride * 5 + i * Math.PI) * 0.4; });
    if (this.phase === "return") this.parcel.position.copy(rig.localToWorld(new Vector3(0.85, 0.99, 0)));
    if (travel < distance) return;
    this.legs.forEach(leg => { leg.rotation.z = 0; });
    if (this.phase === "return") {
      if (--this.step < 0) {
        this.active = this.parcel.visible = false;
        this.status.textContent = "CC-08 · " + sim.inventory.kpi.picked + " simulated picks";
        sim.hoverDirty = true;
      }
    } else if (this.step === this.route.length - 1) {
      rig.rotation.y = this.last.loc.sx > sim.io.x ? 0 : Math.PI;
      this.phase = "transfer";
      this.elapsed = 0;
      this.job = pick(sim.inventory, this.cell);
      sim.stock.sync(this.cell.loc, slot);
      this.parcel.visible = true;
      this.parcel.position.set(slot.x, slot.y, slot.z);
      sim.hoverDirty = true;
    } else this.step += 1;
  }
}
