// Procedural canvas textures (no image assets needed).
import { CanvasTexture, RepeatWrapping } from "three";

const cache = {};

function make(key, w, h, draw, repeat) {
  if (cache[key]) return cache[key];
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new CanvasTexture(c);
  if (repeat) {
    t.wrapS = t.wrapT = RepeatWrapping;
  }
  t.anisotropy = 4;
  cache[key] = t;
  return t;
}

// deterministic noise so screenshots are stable
function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// polished concrete slab; one texture = one 6 m slab with saw-cut joints on its edges
export function concreteTexture() {
  return make("concrete", 512, 512, (g, w, h) => {
    const r = rng(7);
    g.fillStyle = "#a7a9a6";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      const v = r() > 0.5 ? 235 : 70; // greyscale patches only (independent channels gave pink/cyan blobs)
      g.fillStyle = `rgba(${v},${v},${v - 4},${0.03 + r() * 0.04})`;
      g.beginPath();
      g.arc(r() * w, r() * h, 20 + r() * 90, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 9000; i++) {
      const v = 120 + Math.floor(r() * 90);
      g.fillStyle = `rgba(${v},${v},${v},0.25)`;
      g.fillRect(r() * w, r() * h, 1.5, 1.5);
    }
    // tyre marks
    g.strokeStyle = "rgba(40,40,40,0.05)";
    g.lineWidth = 10;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(r() * w, 0);
      g.bezierCurveTo(r() * w, h * 0.3, r() * w, h * 0.6, r() * w, h);
      g.stroke();
    }
    g.fillStyle = "rgba(60,60,60,0.55)";
    g.fillRect(0, 0, w, 2);
    g.fillRect(0, 0, 2, h);
    // Subtle joint bevel highlight
    g.fillStyle = "rgba(255,255,255,0.14)";
    g.fillRect(0, 2, w, 1.5);
    g.fillRect(2, 0, 1.5, h);
  }, true);
}

// Matching roughness map for polished industrial concrete (smoother sheen in patches, matte saw-cut joints)
export function concreteRoughnessTexture() {
  return make("concrete_rough", 256, 256, (g, w, h) => {
    const r = rng(19);
    g.fillStyle = "#b8b8b8";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 45; i++) {
      const v = r() > 0.45 ? 145 : 215;
      g.fillStyle = `rgba(${v},${v},${v},${0.16 + r() * 0.14})`;
      g.beginPath();
      g.arc(r() * w, r() * h, 14 + r() * 52, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "#f0f0f0"; // matte saw-cut joints
    g.fillRect(0, 0, w, 2);
    g.fillRect(0, 0, 2, h);
  }, true);
}

// neutral light cardboard; tinted per instance (kraft, black, orange ... box colours)
export function cardboardTexture() {
  return make("cardboard", 256, 256, (g, w, h) => {
    const r = rng(3);
    g.fillStyle = "#f2ede4";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = `rgba(120,100,70,${r() * 0.08})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 18, 1);
    }
    // edge shading + flap seam
    g.strokeStyle = "rgba(80,60,40,0.35)";
    g.lineWidth = 6;
    g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = "rgba(255,255,255,0.35)";
    g.fillRect(w * 0.44, 0, w * 0.12, h); // tape strip
    // printed label
    g.fillStyle = "#ffffff";
    g.fillRect(w * 0.12, h * 0.6, w * 0.3, h * 0.22);
    g.fillStyle = "#222";
    for (let i = 0; i < 8; i++) g.fillRect(w * 0.14 + i * 7, h * 0.66, 3 + (i % 3), h * 0.1);
  });
}

// galvanised wire-mesh shelf deck (alpha-tested, lower levels stay visible through it)
export function wireDeckTexture() {
  return make("wiredeck", 64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = "#c9ccce";
    g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      g.beginPath(); g.moveTo(i * 16, 0); g.lineTo(i * 16, h); g.stroke();
      g.beginPath(); g.moveTo(0, i * 16); g.lineTo(w, i * 16); g.stroke();
    }
  }, true);
}

// safety-orange step beam of one shelf bay with its white location label (a barcode on it) in the middle; repeated per bay
export function beamLabelTexture() {
  return make("beamlabel", 256, 32, (g, w, h) => {
    g.fillStyle = "#ec6d16";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(0,0,0,0.12)"; // the beam's lower lip
    g.fillRect(0, h - 5, w, 5);
    const lw = 60, lh = 20, x = (w - lw) / 2, y = 4;
    g.fillStyle = "#f7f7f2";
    g.fillRect(x, y, lw, lh);
    g.fillStyle = "#222";
    for (let i = 0; i < 10; i++) g.fillRect(x + 6 + i * 5, y + 4, 2 + (i % 3 === 0 ? 1 : 0), lh - 8);
  }, true);
}

// insulated metal wall panel with vertical ribs
export function wallPanelTexture() {
  return make("wall", 256, 256, (g, w, h) => {
    g.fillStyle = "#d9dcdf";
    g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      const grad = g.createLinearGradient(x, 0, x + 32, 0);
      grad.addColorStop(0, "rgba(0,0,0,0.10)");
      grad.addColorStop(0.15, "rgba(255,255,255,0.25)");
      grad.addColorStop(0.5, "rgba(0,0,0,0.0)");
      grad.addColorStop(1, "rgba(0,0,0,0.08)");
      g.fillStyle = grad;
      g.fillRect(x, 0, 32, h);
    }
  }, true);
}

// sectional overhead dock door
export function dockDoorTexture() {
  return make("dockdoor", 256, 256, (g, w, h) => {
    g.fillStyle = "#e3e6ea";
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 42) {
      g.fillStyle = "rgba(0,0,0,0.18)";
      g.fillRect(0, y, w, 3);
      g.fillStyle = "rgba(0,0,0,0.05)";
      for (let x = 10; x < w; x += 20) g.fillRect(x, y + 8, 2, 28);
    }
    g.fillStyle = "#7fa3c4"; // window row
    for (let x = 20; x < w - 30; x += 58) g.fillRect(x, 92, 44, 22);
  });
}

// yellow / black hazard hatching
export function hazardTexture() {
  return make("hazard", 128, 128, (g, w, h) => {
    g.fillStyle = "#f2c200";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#1b1b1b";
    for (let i = -h; i < w; i += 32) {
      g.beginPath();
      g.moveTo(i, 0); g.lineTo(i + 16, 0); g.lineTo(i + 16 + h, h); g.lineTo(i + h, h);
      g.fill();
    }
  }, true);
}

// text on a board: the hall's signs (signTexture) and the room's aisle numbers (src/core/room/roomSigns.js) paint it so
export function paintSign(g, text, { bg = "#0d3b66", fg = "#ffffff", w = 512, h = 192, font = 'bold 110px "Pretendard Variable", Arial', x = 0, y = 0 } = {}) {
  g.fillStyle = bg;
  g.fillRect(x, y, w, h);
  g.strokeStyle = fg;
  g.lineWidth = 8;
  g.strokeRect(x + 8, y + 8, w - 16, h - 16);
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = "center";
  g.textBaseline = "middle";
  let size = parseInt(font.match(/(\d+)px/)[1], 10);
  while (g.measureText(text).width > w - 50 && size > 20) {
    size -= 6;
    g.font = font.replace(/\d+px/, `${size}px`);
  }
  g.fillText(text, x + w / 2, y + h / 2 + 4);
}

// text sign
export function signTexture(text, { bg = "#0d3b66", fg = "#ffffff", w = 512, h = 192, font = 'bold 110px "Pretendard Variable", Arial' } = {}) {
  return make(`sign:${text}:${bg}:${fg}:${w}x${h}`, w, h, (g) => paintSign(g, text, { bg, fg, w, h, font }));
}
