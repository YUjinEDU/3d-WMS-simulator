// Overhead agent badges (upright readable ID badges + rotating heading pointer) for Top-View mode.
// Positioned above RACK_TOP so moving pickers, forklifts, and packers remain legible when zoomed out.
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { RACK_TOP } from "./layout";

const badgeGeo = new PlaneGeometry(2.3, 2.3);
badgeGeo.rotateX(-Math.PI / 2);

function makeArrowTexture(color) {
  const c = document.createElement("canvas");
  c.width = 192;
  c.height = 192;
  const g = c.getContext("2d");
  const cx = 96, cy = 96;
  // Heading pointer triangle on +X
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.moveTo(cx + 90, cy);
  g.lineTo(cx + 46, cy - 30);
  g.lineTo(cx + 46, cy + 30);
  g.closePath();
  g.fill();
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(cx + 82, cy);
  g.lineTo(cx + 50, cy - 21);
  g.lineTo(cx + 50, cy + 21);
  g.closePath();
  g.fill();
  const tex = new CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

function makeBadgeTexture(id, color, kind) {
  const c = document.createElement("canvas");
  c.width = 192;
  c.height = 192;
  const g = c.getContext("2d");
  const cx = 96, cy = 96;

  // Soft shadow halo
  g.fillStyle = "rgba(15, 24, 34, 0.35)";
  g.beginPath();
  g.arc(cx, cy + 4, 62, 0, Math.PI * 2);
  g.fill();

  // Main badge shape: diamond for forklifts, circle for human pickers/packer
  g.fillStyle = color;
  g.strokeStyle = "#ffffff";
  g.lineWidth = 10;
  g.beginPath();
  if (kind === "forklift") {
    const r = 56;
    g.moveTo(cx, cy - r);
    g.lineTo(cx + r, cy);
    g.lineTo(cx, cy + r);
    g.lineTo(cx - r, cy);
    g.closePath();
  } else {
    g.arc(cx, cy, 56, 0, Math.PI * 2);
  }
  g.fill();
  g.stroke();

  // Crisp upright label
  g.fillStyle = kind === "forklift" ? "#141d26" : "#ffffff";
  g.font = 'bold 48px "Pretendard Variable", Segoe UI, Arial, sans-serif';
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(id, cx, cy + 2);

  const tex = new CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

export default class AgentMarkers {
  constructor(scene) {
    this.group = new Group();
    this.group.renderOrder = 12;
    this.items = new Map();
    scene.add(this.group);
  }

  ensure(agent) {
    if (this.items.has(agent.id)) return this.items.get(agent.id);
    const holder = new Group();
    const arrow = new Mesh(badgeGeo, new MeshBasicMaterial({
      map: makeArrowTexture(agent.color),
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }));
    arrow.renderOrder = 12;

    const badge = new Mesh(badgeGeo, new MeshBasicMaterial({
      map: makeBadgeTexture(agent.id, agent.color, agent.kind),
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }));
    badge.position.y = 0.02;
    badge.renderOrder = 13;
    badge.userData.agentId = agent.id;

    holder.add(arrow, badge);
    this.group.add(holder);
    const rec = { holder, arrow, badge };
    this.items.set(agent.id, rec);
    return rec;
  }

  update(agents, show, scaleFactor = 1.1) {
    this.group.visible = show;
    if (!show) return;
    const seen = new Set();
    for (const a of agents) {
      const rec = this.ensure(a);
      seen.add(a.id);
      const visible = a.active || a.visible !== false;
      rec.holder.visible = visible;
      if (!visible) continue;
      rec.holder.position.set(a.pos.x, RACK_TOP + 0.45, a.pos.z);
      rec.holder.scale.setScalar(scaleFactor);
      rec.arrow.rotation.y = a.heading || 0; // pointer rotates with heading
      rec.badge.rotation.y = 0;              // label stays upright (north-up)
      rec.badge.userData.agentId = a.id;
    }
    for (const [id, rec] of this.items) {
      if (!seen.has(id)) rec.holder.visible = false;
    }
  }

  pickableMeshes() {
    return [...this.items.values()].filter((r) => r.holder.visible).map((r) => r.badge);
  }
}
