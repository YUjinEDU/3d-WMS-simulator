// Illustrative order consolidation, cartonization (up to 6 shoe boxes per shipping carton,
// matching the paper's large box), outbound palletization, stretch-wrapping, and dock dispatch.
// Note: CAD layout has no packing benches; this area is an illustrative visual workflow driven by
// real Customer_Order.csv wave order groupings.
import {
  BoxGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4,
  Mesh, MeshLambertMaterial, MeshPhongMaterial, Vector3,
} from "three";
import { LARGE_BOX, SMALL_PER_LARGE } from "./layout";
import { createHumanPicker } from "./human";
import { cardboardTexture } from "./textures";
import { instancedBoxes } from "./util3d";

const CARTONS_PER_PALLET = 8; // 2 layers x 4 large shipping cartons (up to 48 pairs)
const MAX_WAITING_VISUAL = 144;
const SHOE_BOX = { w: 0.34, h: 0.145, d: 0.27 };
const shoeGeo = new BoxGeometry(SHOE_BOX.w, SHOE_BOX.h, SHOE_BOX.d);
const cartonGeo = new BoxGeometry(0.58, 0.40, 0.48); // fits 2x2 cleanly on 1.2 x 1.0 m pallet
const tmpMat = new Matrix4();
const tmpCol = new Color();

// Lightweight dynamic electric pallet shuttle (3 instanced draw calls, dedicated materials)
function createDispatchShuttle() {
  const g = new Group();
  const bodyItems = [
    { x: 0, y: 0.28, z: 0.62, sx: 0.72, sy: 0.48, sz: 0.56 },
    { x: -0.22, y: 0.08, z: -0.18, sx: 0.16, sy: 0.07, sz: 1.18 },
    { x: 0.22, y: 0.08, z: -0.18, sx: 0.16, sy: 0.07, sz: 1.18 },
  ];
  const darkItems = [
    { x: 0, y: 0.78, z: 0.80, sx: 0.07, sy: 0.76, sz: 0.07 },
    { x: 0, y: 1.15, z: 0.80, sx: 0.42, sy: 0.06, sz: 0.09 },
    { x: 0, y: 0.68, z: 0.42, sx: 0.74, sy: 0.48, sz: 0.05 }, // load backrest
  ];
  const wheelGeo = new CylinderGeometry(0.09, 0.09, 0.08, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheels = [
    { x: -0.28, y: 0.09, z: 0.62, sx: 1, sy: 1, sz: 1 },
    { x: 0.28, y: 0.09, z: 0.62, sx: 1, sy: 1, sz: 1 },
  ];
  g.add(instancedBoxes(new MeshLambertMaterial({ color: 0xe67618 }), bodyItems));
  g.add(instancedBoxes(new MeshLambertMaterial({ color: 0x222830 }), darkItems));
  g.add(instancedBoxes(new MeshLambertMaterial({ color: 0x161616 }), wheels, { geometry: wheelGeo }));
  return g;
}

// Lightweight dynamic wooden pallet (1 instanced draw call, dedicated material)
function createDynamicPallet() {
  const items = [];
  for (let i = 0; i < 5; i++) items.push({ x: 0, y: 0.133, z: -0.43 + i * 0.215, sx: 1.2, sy: 0.022, sz: 0.13 });
  for (const x of [-0.55, 0, 0.55]) items.push({ x, y: 0.083, z: 0, sx: 0.1, sy: 0.078, sz: 1.0 });
  for (const z of [-0.43, 0, 0.43]) items.push({ x: 0, y: 0.033, z, sx: 1.2, sy: 0.022, sz: 0.13 });
  return instancedBoxes(new MeshLambertMaterial({ color: 0xb48c5c }), items);
}

export default class PackingStation {
  constructor(sim, { onPackOrder = null, onShipPallet = null } = {}) {
    this.sim = sim;
    this.onPackOrder = onPackOrder;
    this.onShipPallet = onShipPallet;
    const z = sim.building.zone;
    const B = sim.building.bounds;
    const bayBZ = sim.building.doorZs[1] !== undefined ? sim.building.doorZs[1] : sim.building.doorZs[0];

    // 3 packing workstations from building.js
    this.tables = [0, 1, 2].map((i) => ({
      index: i,
      x: z.x0 + 1.6 + i * 2.6,
      z: z.z0 + 1.2,
      workY: 0.92,
      boxes: [],
    }));

    // Dynamic outbound staging pallet sits in Shipping Bay B's open staging slot (lane=0, j=1 -> fill===4 in building.js)
    this.palletBuildPos = new Vector3(B.east - 5.7, 0, bayBZ - 0.8);
    this.dockDropPos = new Vector3(B.east - 1.4, 0, bayBZ);
    this.dockDoor = sim.building.group.getObjectByName("dock-B");

    this.group = new Group();
    sim.scene.add(this.group);

    // 1. Instanced waiting shoe boxes accumulated across all 3 packing tables (1 draw call)
    this.waitingMesh = new InstancedMesh(
      shoeGeo,
      new MeshLambertMaterial({ map: cardboardTexture() }),
      MAX_WAITING_VISUAL
    );
    this.waitingMesh.setColorAt(0, new Color(0xffffff));
    this.waitingMesh.count = 0;
    this.waitingMesh.castShadow = true;
    this.waitingMesh.receiveShadow = true;
    this.waitingMesh.frustumCulled = false;
    this.group.add(this.waitingMesh);

    // 2. Packer human figure (reuses human.js SkinnedMesh, 1 draw call)
    this.packer = createHumanPicker(2);
    this.packerRig = new Group();
    this.packerRig.add(this.packer.group);
    this.packerRig.position.set(this.tables[1].x, 0, z.z0 + 1.98);
    this.packerRig.rotation.y = Math.PI / 2; // faces -Z toward packing table
    this.group.add(this.packerRig);

    // 3. Active shipping carton being packed & labeled on table (1 draw call)
    this.activeCarton = new Mesh(
      new BoxGeometry(LARGE_BOX.d * 0.75, LARGE_BOX.h * 0.82, LARGE_BOX.w * 0.62),
      new MeshLambertMaterial({ color: 0xb88b58, map: cardboardTexture() })
    );
    this.activeCarton.castShadow = true;
    this.activeCarton.visible = false;
    this.group.add(this.activeCarton);

    // 4. Outbound dynamic pallet group (moves with shuttle when full & wrapped)
    this.palletGroup = new Group();
    this.palletGroup.position.copy(this.palletBuildPos);
    this.palletGroup.rotation.y = Math.PI / 2;
    this.palletGroup.add(createDynamicPallet());

    this.palletCartons = new InstancedMesh(
      cartonGeo,
      new MeshLambertMaterial({ color: 0xb88b58, map: cardboardTexture() }),
      CARTONS_PER_PALLET
    );
    this.palletCartons.setColorAt(0, new Color(0xb88b58));
    this.palletCartons.count = 0;
    this.palletCartons.castShadow = true;
    this.palletCartons.receiveShadow = true;
    this.palletCartons.frustumCulled = false;
    this.palletGroup.add(this.palletCartons);

    this.palletWrap = new Mesh(
      new BoxGeometry(1.24, 0.86, 1.04),
      new MeshPhongMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, shininess: 95, depthWrite: false })
    );
    this.palletWrap.position.set(0, 0.144 + 0.43, 0);
    this.palletWrap.visible = false;
    this.palletGroup.add(this.palletWrap);
    this.group.add(this.palletGroup);

    // 5. Animated outbound dispatch shuttle (moves wrapped full pallet to Shipping Bay B dock door)
    this.shuttle = createDispatchShuttle();
    this.shuttle.visible = false;
    this.group.add(this.shuttle);

    this.reset();
  }

  reset() {
    this.tables.forEach((t) => { t.boxes = []; });
    this.orderQueues = new Map(); // orderId -> { orderId, tableIdx, items: [{ color }] }
    this.orderOrder = []; // FIFO orderIds
    this.activeJob = null; // { orderId, tableIdx, count, elapsed, duration }
    this.packerTargetX = this.tables[1].x;
    this.packerStride = 0;
    this.packerRig.position.set(this.tables[1].x, 0, this.sim.building.zone.z0 + 1.98);
    this.packerRig.rotation.y = Math.PI / 2;
    this.packer.updatePose({ mode: "idle" });
    this.activeCarton.visible = false;

    this.waitingBoxes = 0;
    this.cartonsPacked = 0;
    this.cartonsOnPallet = 0;
    this.palletOrders = new Set();
    this.palletsShipped = 0;
    this.currentOrder = null;

    this.palletGroup.visible = true;
    this.palletGroup.position.copy(this.palletBuildPos);
    this.palletGroup.rotation.y = Math.PI / 2;
    this.palletCartons.count = 0;
    this.palletWrap.visible = false;
    this.dispatch = null; // { phase, t, startPos }
    this.shuttle.visible = false;
    if (this.dockDoor) this.dockDoor.visible = true;

    this.syncWaitingVisuals();
    this.syncPalletVisuals();
  }

  // Enqueue an unloaded shoe box from a picker trolley onto its customer order's packing table.
  receiveBox(color, orderId = "ORD") {
    const id = String(orderId || "ORD");
    let rec = this.orderQueues.get(id);
    if (!rec) {
      // Assign order to the table with the fewest currently waiting boxes (deterministic tie-break)
      const tableIdx = this.tables.reduce((best, t, i) => (t.boxes.length < this.tables[best].boxes.length ? i : best), 0);
      rec = { orderId: id, tableIdx, items: [] };
      this.orderQueues.set(id, rec);
      this.orderOrder.push(id);
    }
    const item = { color: color.clone(), orderId: id };
    rec.items.push(item);
    this.tables[rec.tableIdx].boxes.push(item);
    this.waitingBoxes++;
    this.syncWaitingVisuals();
  }

  syncWaitingVisuals() {
    let n = 0;
    for (const table of this.tables) {
      for (let i = 0; i < table.boxes.length && n < MAX_WAITING_VISUAL; i++) {
        const b = table.boxes[i];
        let x, y, z;
        if (i < 18) {
          // Stacked neatly on the packing tabletop (3 cols x 6 layers along front/center of bench)
          const col = i % 3;
          const layer = Math.floor(i / 3);
          x = table.x + (col - 1) * 0.37;
          y = table.workY + SHOE_BOX.h / 2 + layer * (SHOE_BOX.h + 0.004);
          z = table.z + 0.14;
        } else {
          // Overflow floor stack right beside/in front of the bench when backlog grows
          const k = i - 18;
          const col = k % 4;
          const layer = Math.floor(k / 4) % 8;
          x = table.x + (col - 1.5) * 0.37;
          y = SHOE_BOX.h / 2 + layer * (SHOE_BOX.h + 0.004);
          z = table.z - 0.62;
        }
        tmpMat.makeTranslation(x, y, z);
        this.waitingMesh.setMatrixAt(n, tmpMat);
        this.waitingMesh.setColorAt(n, tmpCol.copy(b.color));
        n++;
      }
    }
    this.waitingMesh.count = n;
    this.waitingMesh.instanceMatrix.needsUpdate = true;
    if (this.waitingMesh.instanceColor) this.waitingMesh.instanceColor.needsUpdate = true;
  }

  syncPalletVisuals() {
    const count = Math.min(CARTONS_PER_PALLET, this.cartonsOnPallet);
    const colors = [0xb88b58, 0xa77b4f, 0xc49a6c, 0xb0844f];
    for (let i = 0; i < count; i++) {
      const layer = Math.floor(i / 4);
      const slot = i % 4;
      const cx = -0.30 + (slot % 2) * 0.60;
      const cz = -0.25 + Math.floor(slot / 2) * 0.50;
      const cy = 0.144 + 0.20 + layer * 0.41;
      tmpMat.makeTranslation(cx, cy, cz);
      this.palletCartons.setMatrixAt(i, tmpMat);
      this.palletCartons.setColorAt(i, tmpCol.setHex(colors[i % colors.length]));
    }
    this.palletCartons.count = count;
    this.palletCartons.instanceMatrix.needsUpdate = true;
    if (this.palletCartons.instanceColor) this.palletCartons.instanceColor.needsUpdate = true;
  }

  startNextPackingJob() {
    if (this.dispatch && this.cartonsOnPallet >= CARTONS_PER_PALLET) return;
    while (this.orderOrder.length) {
      const id = this.orderOrder[0];
      const rec = this.orderQueues.get(id);
      if (!rec || !rec.items.length) {
        this.orderQueues.delete(id);
        this.orderOrder.shift();
        continue;
      }
      // Pack up to SMALL_PER_LARGE (6) shoe boxes of this customer order into one shipping carton
      const take = Math.min(SMALL_PER_LARGE, rec.items.length);
      this.activeJob = {
        orderId: id,
        tableIdx: rec.tableIdx,
        count: take,
        elapsed: 0,
        duration: 1.8 + take * 1.35, // slower than multi-picker inflow so backlog visibly accumulates
      };
      this.currentOrder = id;
      this.packerTargetX = this.tables[rec.tableIdx].x;
      return;
    }
    this.currentOrder = null;
  }

  completePackingJob() {
    const job = this.activeJob;
    this.activeJob = null;
    this.activeCarton.visible = false;
    const rec = this.orderQueues.get(job.orderId);
    const table = this.tables[job.tableIdx];
    let removed = 0;
    if (rec) {
      const batch = rec.items.splice(0, job.count);
      removed = batch.length;
      const batchSet = new Set(batch);
      table.boxes = table.boxes.filter((b) => !batchSet.has(b));
      if (!rec.items.length) {
        this.orderQueues.delete(job.orderId);
        const idx = this.orderOrder.indexOf(job.orderId);
        if (idx >= 0) this.orderOrder.splice(idx, 1);
      }
    }
    this.waitingBoxes = Math.max(0, this.waitingBoxes - removed);
    this.cartonsPacked++;
    this.cartonsOnPallet++;
    this.palletOrders.add(job.orderId);
    if (this.onPackOrder) this.onPackOrder(job.orderId, removed);
    this.syncWaitingVisuals();
    this.syncPalletVisuals();

    // When outbound pallet fills up, stretch-wrap it and dispatch shuttle to Shipping Bay B dock door
    if (this.cartonsOnPallet >= CARTONS_PER_PALLET && !this.dispatch) {
      this.palletWrap.visible = true;
      this.dispatch = { phase: "wrap", elapsed: 0 };
    }
  }

  updateDispatch(dt) {
    if (!this.dispatch) return;
    const d = this.dispatch;
    d.elapsed += dt;
    if (d.phase === "wrap") {
      if (d.elapsed >= 1.6) {
        d.phase = "move";
        d.elapsed = 0;
        this.shuttle.visible = true;
        if (this.dockDoor) this.dockDoor.visible = false;
      }
      return;
    }
    if (d.phase === "move") {
      const t = Math.min(1, d.elapsed / 5.5);
      // Smooth L-path from Bay B staging slot to Bay B dock apron
      const mid = new Vector3(this.palletBuildPos.x, 0, this.dockDropPos.z);
      if (t < 0.3) {
        this.palletGroup.position.lerpVectors(this.palletBuildPos, mid, t / 0.3);
        this.shuttle.rotation.y = this.dockDropPos.z >= this.palletBuildPos.z ? Math.PI : 0;
      } else {
        this.palletGroup.position.lerpVectors(mid, this.dockDropPos, (t - 0.3) / 0.7);
        this.shuttle.rotation.y = -Math.PI / 2; // forks facing +X toward dock door
      }
      this.shuttle.position.copy(this.palletGroup.position);
      // Place shuttle body behind the pallet along its local +Z axis so forks sit cleanly underneath
      const ry = this.shuttle.rotation.y;
      this.shuttle.position.x += Math.sin(ry) * 0.42;
      this.shuttle.position.z += Math.cos(ry) * 0.42;
      if (t >= 1) {
        d.phase = "load";
        d.elapsed = 0;
      }
      return;
    }
    if (d.phase === "load") {
      if (d.elapsed >= 1.4) {
        this.palletsShipped++;
        if (this.onShipPallet) this.onShipPallet([...this.palletOrders]);
        this.palletOrders.clear();
        this.cartonsOnPallet = 0;
        this.palletWrap.visible = false;
        this.palletGroup.position.copy(this.palletBuildPos);
        this.syncPalletVisuals();
        if (this.dockDoor) this.dockDoor.visible = true;
        this.shuttle.visible = false;
        this.dispatch = null;
      }
    }
  }

  update(dt) {
    this.updateDispatch(dt);

    // Move packer smoothly along the packing table row
    const dx = this.packerTargetX - this.packerRig.position.x;
    if (Math.abs(dx) > 0.04) {
      const step = Math.sign(dx) * Math.min(Math.abs(dx), dt * 1.5);
      this.packerRig.position.x += step;
      this.packerRig.rotation.y = dx > 0 ? 0 : Math.PI;
      this.packerStride += Math.abs(step);
      this.packer.updatePose({ mode: "walk", stride: this.packerStride });
      return;
    }

    this.packerRig.rotation.y = Math.PI / 2; // face north (-Z) toward packing table
    if (!this.activeJob) {
      this.startNextPackingJob();
      if (!this.activeJob) {
        this.packer.updatePose({ mode: "idle" });
        this.activeCarton.visible = false;
        return;
      }
    }

    const job = this.activeJob;
    job.elapsed += dt;
    const t = Math.min(1, job.elapsed / job.duration);
    this.packer.updatePose({ mode: "unload", unloadT: job.elapsed * 0.85 });

    const table = this.tables[job.tableIdx];
    this.activeCarton.visible = true;
    this.activeCarton.position.set(table.x + 0.52, table.workY + 0.17, table.z - 0.10);
    const scale = 0.6 + 0.4 * Math.min(1, t * 2);
    this.activeCarton.scale.set(scale, scale, scale);

    if (t >= 1) {
      this.completePackingJob();
    }
  }

  getPackerAgent() {
    const task = this.activeJob
      ? `Packing Order #${this.activeJob.orderId} (${this.activeJob.count} boxes) · ${this.waitingBoxes} waiting · ${this.cartonsPacked} cartons`
      : `Idle at packing · ${this.waitingBoxes} waiting · ${this.cartonsPacked} cartons · ${this.palletsShipped} pallets`;
    return {
      id: "PK",
      label: "Packer PK",
      kind: "packer",
      color: "#0e8a7d",
      pos: this.packerRig.position,
      heading: this.packerRig.rotation.y,
      active: this.waitingBoxes > 0 || !!this.activeJob,
      statusText: task,
      object: this.packerRig,
    };
  }

  getDispatchAgent() {
    return {
      id: "DS",
      label: "Dispatch Shuttle DS",
      kind: "forklift",
      color: "#e67618",
      pos: this.shuttle.position,
      heading: this.shuttle.rotation.y + Math.PI / 2,
      active: !!this.dispatch && this.shuttle.visible,
      visible: this.shuttle.visible,
      statusText: `Shipping wrapped pallet (${CARTONS_PER_PALLET} cartons) to Bay B · ${this.palletsShipped} shipped`,
      object: this.shuttle,
    };
  }
}
