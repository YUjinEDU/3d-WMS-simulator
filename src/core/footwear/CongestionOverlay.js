// Floor congestion heatmap overlay (1 instanced draw call when enabled) +
// floating "WAIT" indicator badges above blocked agents (1 instanced draw call when active).
import {
  CanvasTexture, Color, DoubleSide, InstancedMesh, Matrix4, MeshBasicMaterial,
  PlaneGeometry, Quaternion, Vector3,
} from "three";
import { RACK_TOP } from "./layout";

const MAX_HEAT_CELLS = 768;
const MAX_WAIT_BADGES = 16;

function makeWaitTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d");
  // Rounded amber pill with dark border + bold "WAIT" label
  g.fillStyle = "#dc2626";
  g.strokeStyle = "#ffffff";
  g.lineWidth = 10;
  const r = 34, x = 14, y = 18, w = 228, h = 92;
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
  g.fill();
  g.stroke();

  g.fillStyle = "#ffffff";
  g.font = 'bold 54px "Pretendard Variable", Segoe UI, Arial, sans-serif';
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("WAIT", 128, 66);

  const tex = new CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

export default class CongestionOverlay {
  constructor(scene) {
    this.enabled = false;
    this.lastVersion = -1;

    // 1. Floor congestion heatmap (1 instanced draw call, hidden when disabled)
    const tileGeo = new PlaneGeometry(1.52, 1.52);
    tileGeo.rotateX(-Math.PI / 2);
    const tileMat = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: DoubleSide,
    });
    this.heatMesh = new InstancedMesh(tileGeo, tileMat, MAX_HEAT_CELLS);
    this.heatMesh.setColorAt(0, new Color(0xfde047));
    this.heatMesh.count = 0;
    this.heatMesh.frustumCulled = false;
    this.heatMesh.renderOrder = 9;
    this.heatMesh.visible = false;
    scene.add(this.heatMesh);

    // 2. Floating "WAIT" indicator above blocked agents (1 instanced draw call when any agent waits)
    const waitGeo = new PlaneGeometry(1.05, 0.52);
    const waitMat = new MeshBasicMaterial({
      map: makeWaitTexture(),
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: DoubleSide,
    });
    this.waitMesh = new InstancedMesh(waitGeo, waitMat, MAX_WAIT_BADGES);
    this.waitMesh.count = 0;
    this.waitMesh.frustumCulled = false;
    this.waitMesh.renderOrder = 15;
    this.waitMesh.visible = false;
    scene.add(this.waitMesh);

    this.tmpMat = new Matrix4();
    this.tmpPos = new Vector3();
    this.tmpScale = new Vector3(1, 1, 1);
    this.tmpQuat = new Quaternion();
    this.tmpColor = new Color();
    this.topQuat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (!this.enabled) {
      this.heatMesh.visible = false;
    } else {
      this.lastVersion = -1; // force refresh on next update
    }
  }

  update(traffic, agents, camera, isTop = false, orthoHalfH = 26) {
    // Update floor congestion heatmap when enabled
    if (this.enabled && traffic) {
      const heatY = isTop ? RACK_TOP + 0.08 : 0.04;
      const modeChanged = this.lastIsTop !== isTop;
      if (traffic.heatmapVersion !== this.lastVersion || modeChanged) {
        this.lastVersion = traffic.heatmapVersion;
        this.lastIsTop = isTop;
        this.heatMesh.material.depthTest = !isTop;
        this.heatMesh.material.opacity = isTop ? 0.78 : 0.68;
        let maxWait = 2.0;
        for (const rec of traffic.heatmap.values()) {
          if (rec.waitSeconds > maxWait) maxWait = rec.waitSeconds;
        }
        const entries = [...traffic.heatmap.values()]
          .filter((r) => r.waitSeconds >= 0.08)
          .sort((a, b) => b.waitSeconds - a.waitSeconds)
          .slice(0, MAX_HEAT_CELLS);

        for (let i = 0; i < entries.length; i++) {
          const r = entries[i];
          const t = Math.min(1, Math.log1p(r.waitSeconds) / Math.log1p(Math.max(8, maxWait)));
          // Yellow (hue 0.14) -> Orange (0.07) -> Deep Red (0.0)
          this.tmpColor.setHSL(0.14 * (1 - t), 0.96, 0.56 - 0.14 * t);
          this.tmpMat.makeTranslation(r.cx, heatY, r.cz);
          this.heatMesh.setMatrixAt(i, this.tmpMat);
          this.heatMesh.setColorAt(i, this.tmpColor);
        }
        this.heatMesh.count = entries.length;
        this.heatMesh.instanceMatrix.needsUpdate = true;
        if (this.heatMesh.instanceColor) this.heatMesh.instanceColor.needsUpdate = true;
      }
      this.heatMesh.visible = this.heatMesh.count > 0;
    } else {
      this.heatMesh.visible = false;
    }

    // Update floating "WAIT" indicator above blocked agents
    let n = 0;
    const scale = isTop ? Math.max(1.1, Math.min(2.6, orthoHalfH / 12)) : 0.92;
    for (const a of agents) {
      if (!a.active || !a.isBlocked || n >= MAX_WAIT_BADGES) continue;
      if (isTop) {
        this.tmpPos.set(a.pos.x, RACK_TOP + 0.58, a.pos.z - 1.35 * (scale / 1.4));
        this.tmpQuat.copy(this.topQuat);
      } else {
        const y = a.kind === "forklift" ? 2.85 : 2.22;
        this.tmpPos.set(a.pos.x, y, a.pos.z);
        this.tmpQuat.copy(camera.quaternion);
      }
      this.tmpScale.set(scale, scale, scale);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.waitMesh.setMatrixAt(n++, this.tmpMat);
    }
    this.waitMesh.count = n;
    this.waitMesh.visible = n > 0;
    if (n > 0) this.waitMesh.instanceMatrix.needsUpdate = true;
  }
}
