import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshLambertMaterial, Vector3 } from "three";
import { createInventory, chooseFace, pick, serviceSteps, replenish, receive } from "./inventory";
import { makeForklift, makePallet } from "./props";
import { cardboardTexture } from "./textures";

function receivingTruck() {
  const group = new Group();
  const box = (x, y, z, w, h, d, color) => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), new MeshLambertMaterial({ color }));
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  box(0, 1.53, 0, 4.7, 2.1, 2.2, 0xe4edf0);
  box(3.1, 1.23, 0, 1.5, 1.7, 2.18, 0x117473);
  box(3.35, 1.68, 0, 1.04, 0.65, 2.2, 0x294356);
  box(-2.36, 1.53, 0, 0.05, 1.9, 2, 0x36495a);
  for (const x of [-1.6, 2.9]) {
    const axle = new Mesh(new CylinderGeometry(0.34, 0.34, 2.25, 16), new MeshLambertMaterial({ color: 0x212933 }));
    axle.position.set(x, 0.34, 0);
    axle.rotation.x = Math.PI / 2;
    group.add(axle);
  }
  for (const z of [-0.94, 0.94]) box(-2.41, 0.7, z, 0.06, 0.19, 0.16, 0xe44a28);
  box(-2.4, 1.04, 0, 0.06, 0.78, 1.8, 0xbb905f);
  box(-2.4, 0.59, 0, 0.07, 0.12, 1.95, 0x8f693b);
  return group;
}

// Synthetic time, one trip per unit. The real line and wave order is preserved.
// Forklift travel and dock movements are time-compressed visual cues.
export default class Replay {
  constructor(w, panel, status) {
    this.w = w;
    this.data = w.meta.replay;
    this.status = status;
    this.panel = panel;
    this.speed = 1;
    this.lift = makeForklift();
    this.carriage = this.lift.getObjectByName("carriage");
    this.case = new Mesh(new BoxGeometry(0.787, 0.416, 0.47),
      new MeshLambertMaterial({ color: 0xb88755, map: cardboardTexture() }));
    this.case.position.set(0, 0.3, -1.6);
    this.pallet = makePallet();
    this.pallet.position.set(0, 0.08, -1.6);
    this.carriage.add(this.case, this.pallet);
    this.truck = receivingTruck();
    this.door = w.building.group.getObjectByName("dock-A");
    w.scene.add(this.truck, this.lift);
    this.play = panel.querySelector("[data-play]");
    this.play.onclick = () => {
      this.stepping = false;
      if (this.busy || this.running) this.paused = !this.paused;
      else { this.running = true; this.paused = false; }
      this.display();
    };
    panel.querySelector("select").onchange = e => { this.speed = Number(e.target.value); };
    panel.querySelector("[data-step]").onclick = () => {
      this.paused = false;
      this.stepping = this.running = true;
      this.display();
    };
    panel.querySelector("[data-reset]").onclick = () => this.reset();
    panel.querySelector("[data-replay]").onclick = () => {
      if (!this.manualCell) return;
      const { loc, index } = this.manualCell;
      this.reset();
      const slot = loc.cartons.find(s => s.cells[0] === index);
      if (slot) this.manual({ loc, slot });
    };
    this.reset(false);
  }

  get busy() { return this.w.picking.active || !!this.service; }

  reset(resetInventory = true) {
    const w = this.w;
    this.running = this.paused = this.stepping = false;
    this.wave = this.line = this.seconds = 0;
    this.steps = [];
    this.service = this.manualCell = null;
    this.truck.visible = this.lift.visible = false;
    this.door.visible = true;
    if (this.job) this.job.source.loc.inTransit = null;
    this.job = null;
    w.picking.reset();
    if (resetInventory) {
      w.inventory = createInventory(w.locs, w.meta.refs, this.data.demand);
      w.stock.reset();
      w.applyStyle();
    }
    this.display();
  }

  manual(hit) {
    if (this.running || this.busy) { this.status.textContent = "Finish or reset the current trip first"; return; }
    this.paused = false;
    this.w.picking.start(hit);
    if (this.w.picking.active) this.manualCell = this.w.picking.cell;
    this.display();
  }

  display() {
    const { kpi, levels } = this.w.inventory;
    const [id, date] = this.data.waves[this.wave] || ["Complete", ""];
    const mins = Math.floor(this.seconds / 60);
    this.play.textContent = (this.running || this.busy) && !this.paused ? "Pause" : "Play";
    this.panel.querySelector(".fw_clock").textContent = "#" + id + "  " + date.replace("T", " ") +
      "  +" + mins + ":" + String(Math.floor(this.seconds % 60)).padStart(2, "0");
    this.panel.querySelector(".fw_stats").innerHTML =
      "<b>" + kpi.picked + "</b> pairs &middot; " + kpi.filled + " filled &middot; <strong>" + kpi.short + " short</strong><br>" +
      kpi.replenishments + " refills &middot; " + kpi.receipts + " receipts<br>" +
      levels.map((l, i) => "L" + (i + 1) + " " + Math.round(100 * l.qty / l.max) + "%").join(" &nbsp;");
  }

  nextLine() {
    const w = this.w;
    const wave = this.data.waves[this.wave];
    if (!wave) { this.running = false; this.display(); return; }
    if (this.line === wave[2].length) {
      this.line = 0;
      this.wave++;
      if (this.stepping) this.running = this.stepping = false;
      this.display();
      return;
    }
    const key = this.data.skus[wave[2][this.line++]];
    const cell = chooseFace(w.inventory, key);
    if (!cell) {
      pick(w.inventory, null);
      this.status.textContent = "Short line: " + key.replace("|", " / ");
      this.display();
      return;
    }
    const slot = cell.loc.cartons.filter(s => s.cells[0] === cell.index)
      .sort((a, b) => b.layer - a.layer || b.column - a.column)[0];
    w.picking.start({ loc: cell.loc, slot }, false);
  }

  beginService() {
    const { source, target } = this.job;
    const w = this.w;
    this.service = this.steps.shift();
    this.elapsed = 0;
    const inbound = this.service === "receive";
    if (!inbound) {
      source.loc.inTransit = source.loc.cartons.find(s => s.cells[0] === source.index);
      w.stock.drawRow(source.loc.stockRow);
    }
    this.lift.visible = true;
    this.truck.visible = this.pallet.visible = inbound;
    this.door.visible = !inbound;
    this.case.position.y = inbound ? 0.45 : 0.3;
    const dock = new Vector3(w.building.bounds.east - 6, 0, w.building.doorZs[0]);
    const approach = l => new Vector3(l.sx, 0, w.T.z(l.aisleY));
    const start = inbound ? dock : approach(source.loc);
    const end = inbound ? approach(source.loc) : approach(target.loc);
    this.points = [start, new Vector3(w.io.x, 0, start.z), new Vector3(w.io.x, 0, end.z), end];
    if (inbound) this.points.splice(1, 1, new Vector3(dock.x, 0, end.z));
    this.moveLift(0);
    this.status.textContent = inbound ? "Inbound to " + source.loc.id : "Refill " + source.loc.id + " → " + target.loc.id;
  }

  moveLift(dt) {
    const w = this.w, { source, target } = this.job;
    const inbound = this.service === "receive";
    const t = Math.min(1, (this.elapsed += dt) / 8);
    const [dock] = this.points;
    if (inbound) {
      const offset = 4 * Math.max(0, 1 - t * 7, (t - 0.8) * 5);
      this.truck.position.set(dock.x + 4.1 + offset, 0, dock.z);
    }
    const u = Math.max(0, Math.min(3, (t - 0.22) * 5.5));
    const i = Math.min(2, Math.floor(u));
    const a = this.points[i], b = this.points[i + 1];
    this.lift.position.lerpVectors(a, b, u - i);
    this.lift.rotation.y = t < 0.22 ? (inbound ? -Math.PI / 2 : source.loc.facing < 0 ? Math.PI : 0)
      : t > 0.77 ? ((inbound ? source : target).loc.facing < 0 ? Math.PI : 0)
      : Math.atan2(a.x - b.x, a.z - b.z);
    this.carriage.position.y = 0.1 + (inbound ? 0.55 : source.loc.base) * Math.max(0, 1 - t / 0.22) +
      (inbound ? source.loc.base : target.loc.base) * Math.max(0, (t - 0.77) / 0.23);
    if (t < 1) return;
    source.loc.inTransit = null;
    if (inbound) receive(w.inventory, source);
    else replenish(w.inventory, this.job);
    w.stock.sync(source.loc);
    w.stock.sync(target.loc);
    this.truck.visible = this.lift.visible = false;
    this.door.visible = true;
    this.service = null;
    if (this.steps.length) this.beginService();
    else this.status.textContent = "Completed · " + target.loc.id;
    this.display();
  }

  update(dt) {
    if (this.paused || (!this.running && !this.busy)) return;
    const w = this.w;
    let remaining = dt * this.speed;
    while (remaining > 0 && (this.running || this.busy)) {
      const step = Math.min(0.1, remaining);
      remaining -= step;
      this.seconds += step;
      if (this.service) this.moveLift(step);
      else if (w.picking.active) {
        w.picking.update(step);
        if (!w.picking.active) {
          this.job = w.picking.job;
          this.steps = serviceSteps(this.job);
          if (this.steps.length) this.beginService();
          this.display();
        }
      } else this.nextLine();
    }
    if (this.tick !== Math.floor(this.seconds)) {
      this.tick = Math.floor(this.seconds);
      this.display();
    }
    w.hoverDirty = true;
  }
}
