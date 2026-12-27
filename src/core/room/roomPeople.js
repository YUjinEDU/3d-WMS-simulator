// The people of the room (docs/design/room-in-3d.md): the 3D page's own figure (footwear/human.js) for every picker and packer, posed each
// frame from the sim, nothing decided here. A picker walks between the last two ticks (positions and heading blended by the sim's leftover part
// of a tick, as Picking.js does), reaches to the shelf of the line it picks, unloads at the table; it carries a tote, or pushes the 3D page's
// picking trolley when a trip takes more than 8 boxes (the run's tripUnits; the engine's carrier on a block is always the tote). People pass
// each other as the engine lets them; the picture does not move anybody aside. A packer stands at a staffed table and packs while its
// station has a job.
import { Group, Mesh, MeshLambertMaterial, Vector3 } from "three";
import { createHumanPicker } from "../footwear/human";
import { makePickingTrolley } from "../footwear/props";
import { reachPalm } from "../footwear/handling";
import { FIXED_DT } from "../sim";
import { box, sign } from "./roomScene";
import { Kit, bodyMat } from "../footwear/assets/kit";
import { cardboardTexture } from "../footwear/textures";

const CART_FROM = 9; // boxes on one trip from which a person pushes a cart
const WALK = new Set(["travel", "queue_unload", "to_staging"]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const tmpL = new Vector3(), tmpR = new Vector3();

// The hall's tote (props.js makeToteStack, the trolley's order totes): open, blue, a darker rim; shoe boxes in it once it has picked.
let toteGeometry = null, loadMaterial = null;
function tote() {
  if (!toteGeometry) {
    const k = new Kit(), w = 0.42, d = 0.3, h = 0.2, t = 0.012;
    k.box(w, t, d, 0, -h / 2 + t / 2, 0, 0x2c5f8a);
    for (const s of [-1, 1]) { k.box(w, h, t, 0, 0, s * (d / 2 - t / 2), 0x2c5f8a); k.box(t, h, d, s * (w / 2 - t / 2), 0, 0, 0x2c5f8a); }
    for (const s of [-1, 1]) { k.box(w + 0.02, 0.02, 0.025, 0, h / 2, s * d / 2, 0x1d3f5c); k.box(0.025, 0.02, d + 0.02, s * w / 2, h / 2, 0, 0x1d3f5c); }
    toteGeometry = k.geometry();
    loadMaterial = new MeshLambertMaterial({ color: 0xffffff, map: cardboardTexture() });
  }
  const g = new Group(), shell = new Mesh(toteGeometry, bodyMat()), load = new Group();
  shell.castShadow = true;
  for (const [x, color] of [[-0.1, 0xb5875a], [0.1, 0x2f2f2f]]) {
    const b = new Mesh(box, loadMaterial.clone());
    b.material.color.set(color);
    b.scale.set(0.18, 0.11, 0.26); b.position.set(x, -0.03, 0); b.castShadow = true;
    load.add(b);
  }
  g.add(shell, load);
  g.position.set(0.34, 0.9, 0);
  return { group: g, load };
}

export default class RoomPeople {
  /** root: the room's group; carry: boxes on one trip; tags: a name over each head. */
  constructor(root, carry, { tags = true } = {}) {
    this.root = root;
    this.cart = carry >= CART_FROM;
    this.tags = tags;
    this.pickers = [];
    this.packers = [];
  }

  attach(sim, packers) {
    for (const u of this.pickers) this.root.remove(u.rig);
    this.sim = sim;
    this.packers = packers;
    this.pickers = sim.pickers.slice(0, sim.pickerCount).map((sp, i) => {
      const rig = new Group(), human = createHumanPicker(i), carrier = this.cart ? makePickingTrolley() : tote();
      rig.add(human.group, carrier.group);
      if (this.cart) carrier.group.position.set(1.02, 0, 0);
      let tag = null;
      if (this.tags) { tag = sign(sp.id, { size: 0.16, bg: "#0b5394" }); tag.position.set(0, 2.05, 0); rig.add(tag); }
      this.root.add(rig);
      return { sp, rig, human, carrier, tag, turn: 0 };
    });
  }

  /** Poses every figure for this frame. */
  update() {
    const sim = this.sim, alpha = Math.max(0, Math.min(1, (sim._accum || 0) / FIXED_DT));
    for (const u of this.pickers) {
      const sp = u.sp, blend = sp.prevX !== undefined;
      const x = blend ? sp.prevX + (sp.x - sp.prevX) * alpha : sp.x, z = blend ? sp.prevZ + (sp.z - sp.prevZ) * alpha : sp.z;
      const h = blend ? sp.prevHeading + wrap(sp.heading - sp.prevHeading) * alpha : sp.heading;
      u.rig.visible = sp.active || sp.phase !== "off_shift";
      u.rig.position.set(x, 0, z);
      u.rig.rotation.y = h;
      u.human.group.position.set(0, 0, 0);
      u.human.group.rotation.y = 0;
      const moving = WALK.has(sp.phase) && !sp.isBlocked && blend;
      const stop = sp.orderedStops?.[sp.stopCursor];
      if (!this.cart) u.carrier.load.visible = sp.stopCursor > 0 && sp.phase !== "to_staging" && sp.phase !== "idle";
      if (moving) {
        const stride = sp.prevStride !== undefined ? sp.prevStride + (sp.stride - sp.prevStride) * alpha : sp.stride;
        u.turn = u.turn * 0.72 + (wrap(sp.heading - sp.prevHeading) / FIXED_DT) * 0.28;
        u.human.updatePose({ mode: "walk", stride, turnRate: u.turn, blend: 0.42 });
        if (this.cart) this.hands(u);
      } else if (sp.phase === "transfer" && stop) {
        const l = stop.loc, side = wrap(Math.atan2(-(l.sz - z), l.sx - x) - h), c = sp.pickComponents || {};
        const look = (c.search || 0) + (c.interruption || 0), elapsed = Math.max(0, sp.elapsed - FIXED_DT * (1 - alpha));
        const reach = elapsed < look ? 0 : Math.min(0.999, (elapsed - look) / Math.max(0.5, (sp.pickDuration || 1) - look));
        u.human.updatePose(elapsed < look ? { mode: "search", reach: elapsed, targetY: l.base + 0.1, shelfSide: side, blend: 0.5 } : { mode: "pick", reach, targetY: l.base + 0.1, shelfSide: side, blend: 0.5 });
      } else if (sp.phase === "unload") {
        u.human.updatePose({ mode: "unload", unloadT: sp.elapsed * 0.9, blend: 0.5 });
      } else {
        u.human.updatePose({ mode: "idle", blend: 0.3 });
      }
    }
    for (const p of this.packers) {
      const st = sim.packStations[p.index], job = st && st.activeJob;
      p.carton.visible = Boolean(job);
      if (job) p.human.updatePose({ mode: "pick", reach: ((job.elapsed || 0) / Math.max(1, job.duration || 1) * 3) % 1, targetY: 0.95, shelfSide: 0, blend: 0.5 });
      else p.human.updatePose({ mode: "idle", blend: 0.3 });
    }
  }

  // Both hands on the cart's push bar while walking (Picking.js holds the same bar at -0.59 m, 1.02 m high).
  hands(u) {
    u.rig.updateMatrixWorld(true);
    tmpL.set(-0.59, 1.02, -0.19).applyMatrix4(u.carrier.group.matrixWorld);
    tmpR.set(-0.59, 1.02, 0.19).applyMatrix4(u.carrier.group.matrixWorld);
    reachPalm(u.human, "L", tmpL);
    reachPalm(u.human, "R", tmpR);
  }

  /** Where a person is, for the camera that follows: engine x, z and heading. */
  poseOf(k) {
    const u = this.pickers[k];
    return u && { x: u.rig.position.x, z: u.rig.position.z, h: u.rig.rotation.y, id: u.sp.id, phase: u.sp.phase };
  }
}
