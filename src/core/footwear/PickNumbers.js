// Single-draw-call instanced floor pick-number markers using a 16x8 canvas texture atlas.
// Shows visiting order (1..N) coloured per picker, combines shared locations ("3,4"),
// dims and ticks picked stops, stays legible at eye level and scales with ortho zoom in Top-View.
import {
  CanvasTexture, Color, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, Mesh, PlaneBufferGeometry, ShaderMaterial,
} from "three";
import { RACK_TOP } from "./layout";

const COLS = 16;
const ROWS = 8;
const TILE_PX = 64;
const MAX_INSTANCES = 256;

// Group stops that share the same physical floor coordinate (< 0.45 m apart) into combined labels like "3,4".
export function groupStopsForDisplay(orderedStops, stopCursor) {
  const groups = [];
  for (let i = 0; i < orderedStops.length; i++) {
    const s = orderedStops[i];
    const x = s.slot.x;
    const z = s.aisleZ;
    let found = null;
    for (const g of groups) {
      if (Math.hypot(g.x - x, g.z - z) < 0.45) {
        found = g;
        break;
      }
    }
    if (!found) {
      found = { x, z, indices: [], pickedCount: 0 };
      groups.push(found);
    }
    found.indices.push(i + 1); // 1-based visiting order
    if (i < stopCursor) found.pickedCount++;
  }

  for (const g of groups) {
    const nums = g.indices;
    if (nums.length === 1) {
      g.label = String(nums[0]);
    } else if (nums.length === 2) {
      g.label = `${nums[0]},${nums[1]}`;
    } else {
      const consecutive = nums.every((n, idx) => idx === 0 || n === nums[idx - 1] + 1);
      g.label = consecutive ? `${nums[0]}-${nums[nums.length - 1]}` : `${nums[0]},${nums[1]}+`;
    }
    g.done = g.pickedCount >= nums.length;
  }
  return groups;
}

export default class PickNumbers {
  constructor(scene) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = COLS * TILE_PX;
    this.canvas.height = ROWS * TILE_PX;
    this.ctx = this.canvas.getContext("2d");
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    this.tileMap = new Map(); // cacheKey -> tileIndex
    this.nextDynamicTile = 64;

    // Pre-render 1..32 unpicked (0..31) and picked/ticked (32..63)
    for (let n = 1; n <= 32; n++) {
      this.drawTile(n - 1, String(n), false);
      this.tileMap.set(`${n}|0`, n - 1);
      this.drawTile(32 + n - 1, String(n), true);
      this.tileMap.set(`${n}|1`, 32 + n - 1);
    }

    this.texture = new CanvasTexture(this.canvas);
    this.texture.minFilter = LinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.flipY = false;
    this.texture.needsUpdate = true;

    const base = new PlaneBufferGeometry(1, 1);
    base.rotateX(-Math.PI / 2); // flat on XZ plane, north (-Z) is top of text
    const geo = new InstancedBufferGeometry();
    geo.index = base.index;
    geo.attributes.position = base.attributes.position;
    geo.attributes.uv = base.attributes.uv;
    base.dispose();

    this.posScaleArr = new Float32Array(MAX_INSTANCES * 4);
    this.uvRectArr = new Float32Array(MAX_INSTANCES * 4);
    this.colorArr = new Float32Array(MAX_INSTANCES * 3);
    this.alphaArr = new Float32Array(MAX_INSTANCES);

    this.aPosScale = new InstancedBufferAttribute(this.posScaleArr, 4);
    this.aUvRect = new InstancedBufferAttribute(this.uvRectArr, 4);
    this.aColor = new InstancedBufferAttribute(this.colorArr, 3);
    this.aAlpha = new InstancedBufferAttribute(this.alphaArr, 1);

    geo.setAttribute("aPosScale", this.aPosScale);
    geo.setAttribute("aUvRect", this.aUvRect);
    geo.setAttribute("aColor", this.aColor);
    geo.setAttribute("aAlpha", this.aAlpha);
    geo.instanceCount = 0;

    this.material = new ShaderMaterial({
      uniforms: {
        uAtlas: { value: this.texture },
      },
      vertexShader: `
        attribute vec4 aPosScale;
        attribute vec4 aUvRect;
        attribute vec3 aColor;
        attribute float aAlpha;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec3 p = position * aPosScale.w + aPosScale.xyz;
          vUv = aUvRect.xy + vec2(uv.x, 1.0 - uv.y) * aUvRect.zw;
          vColor = aColor;
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uAtlas;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uAtlas, vUv);
          if (tex.a < 0.05) discard;
          // R = filled badge mask, G = white border + crisp number/tick mask
          vec3 col = mix(vColor * 0.25, vColor, tex.r);
          col = mix(col, vec3(1.0), tex.g);
          gl_FragColor = vec4(col, tex.a * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: DoubleSide,
    });

    this.mesh = new Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.tmpColor = new Color();
  }

  // Draw a single tile encoding disc interior in R, white border+label+tick in G, opacity in A.
  drawTile(tileIdx, label, done) {
    const col = tileIdx % COLS;
    const row = Math.floor(tileIdx / COLS);
    const ox = col * TILE_PX;
    const oy = row * TILE_PX;
    const cx = ox + TILE_PX / 2;
    const cy = oy + TILE_PX / 2;
    const ctx = this.ctx;

    ctx.clearRect(ox, oy, TILE_PX, TILE_PX);

    // Outer white ring (G=255, A=255)
    ctx.fillStyle = "rgba(0, 255, 0, 1)";
    ctx.beginPath();
    ctx.arc(cx, cy, 28, 0, Math.PI * 2);
    ctx.fill();

    // Inner colored disc mask (R=255, G=0, A=255)
    ctx.fillStyle = "rgba(255, 0, 0, 1)";
    ctx.beginPath();
    ctx.arc(cx, cy, 23.5, 0, Math.PI * 2);
    ctx.fill();

    // Crisp label text (G=255 -> rendered pure white)
    ctx.fillStyle = "rgba(0, 255, 0, 1)";
    const fontSize = label.length <= 2 ? 28 : label.length === 3 ? 21 : 16;
    ctx.font = `bold ${fontSize}px Segoe UI, Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, cx, cy + (done ? 3 : 1));

    // Subtle checkmark indicator in top-right when picked
    if (done) {
      ctx.strokeStyle = "rgba(0, 255, 0, 1)";
      ctx.lineWidth = 4.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(cx + 9, cy - 15);
      ctx.lineTo(cx + 14, cy - 10);
      ctx.lineTo(cx + 22, cy - 20);
      ctx.stroke();
    }
  }

  ensureTile(label, done) {
    const key = `${label}|${done ? 1 : 0}`;
    if (this.tileMap.has(key)) return this.tileMap.get(key);
    const idx = this.nextDynamicTile < COLS * ROWS ? this.nextDynamicTile++ : 64;
    if (this.nextDynamicTile >= COLS * ROWS) this.nextDynamicTile = 64;
    this.drawTile(idx, label, done);
    this.tileMap.set(key, idx);
    this.texture.needsUpdate = true;
    return idx;
  }

  update(pickers, isTop = false, orthoHalfH = 26) {
    let n = 0;
    const markerScale = isTop
      ? Math.max(0.75, Math.min(2.1, orthoHalfH / 16))
      : 0.62;
    const markerY = isTop ? RACK_TOP + 0.25 : 0.055;
    this.material.depthTest = !isTop;

    const uSpan = 1 / COLS;
    const vSpan = 1 / ROWS;

    for (const p of pickers) {
      if (!p.active || !p.orderedStops || !p.orderedStops.length) continue;
      const groups = groupStopsForDisplay(p.orderedStops, p.stopCursor);
      for (const g of groups) {
        if (n >= MAX_INSTANCES) break;
        const tile = this.ensureTile(g.label, g.done);
        const tc = tile % COLS;
        const tr = Math.floor(tile / COLS);

        const p4 = n * 4;
        this.posScaleArr[p4] = g.x;
        this.posScaleArr[p4 + 1] = markerY;
        this.posScaleArr[p4 + 2] = g.z;
        this.posScaleArr[p4 + 3] = markerScale;

        this.uvRectArr[p4] = tc * uSpan;
        this.uvRectArr[p4 + 1] = tr * vSpan;
        this.uvRectArr[p4 + 2] = uSpan;
        this.uvRectArr[p4 + 3] = vSpan;

        this.tmpColor.setHex(g.done ? (p.mutedHex || 0x7b8c94) : p.colorHex);
        const c3 = n * 3;
        this.colorArr[c3] = this.tmpColor.r;
        this.colorArr[c3 + 1] = this.tmpColor.g;
        this.colorArr[c3 + 2] = this.tmpColor.b;

        this.alphaArr[n] = g.done ? 0.52 : 0.96;
        n++;
      }
    }

    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.aPosScale.needsUpdate = true;
      this.aUvRect.needsUpdate = true;
      this.aColor.needsUpdate = true;
      this.aAlpha.needsUpdate = true;
    }
  }
}
