"use strict";
// The handheld scanner of the setting scanRule "physical" (docs/sim/pda-scan-ko.md): the codes on the boxes, and when a
// scanner can read one. Pure: no three.js, no sim state. pdaGeometry.js holds the offset the 3D view uses too, so the
// picture and the decision have one pose.
//
// Axes seen from the picker: x forward to the rack, y up, z to the right; metres. All limits are assumptions (C), wide
// enough for the pose of handling.js and too narrow for a label turned away or still on the shelf.
const { SCANNER_FROM_LABEL } = require("./pdaGeometry");
const LABEL_HELD = Object.freeze({ x: 0.43, y: 1.21, z: -0.09 }); // label of a box in front of the chest
const RACK_FACE = 0.74; // m from the picker to the rack face (sim/movement: where it stands to pick)
const RANGE = Object.freeze([0.08, 0.45]); // m from lens to label
const MAX_ANGLE = Math.PI / 3; // between the beam and the label's normal
const AIM = 0.04; // m the beam may miss the middle of the label by

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a) => Math.sqrt(dot(a, a));

// Does the segment a-b pass through the box { min, max }?
function crosses(a, b, { min, max }) {
  let t0 = 0, t1 = 1;
  for (const k of ["x", "y", "z"]) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-9) { if (a[k] < min[k] || a[k] > max[k]) return false; continue; }
    const p = (min[k] - a[k]) / d, q = (max[k] - a[k]) / d;
    t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
    if (t0 > t1) return false;
  }
  return true;
}

// pose: { lens, aim, label, normal, solids }. aim: the point the scanner is pointed at. Null when the label can be read,
// else why not: "range", "facing", "aim" or "hidden".
function unreadable({ lens, aim, label, normal, solids = [] }) {
  const to = sub(label, lens), d = len(to), beam = sub(aim, lens), b = len(beam) || 1;
  if (d < RANGE[0] || d > RANGE[1]) return "range";
  if (-dot(to, normal) / d < Math.cos(MAX_ANGLE)) return "facing";
  const along = dot(to, beam) / b;
  if (along <= 0 || Math.sqrt(Math.max(0, d * d - along * along)) > AIM) return "aim";
  return solids.some((s) => crosses(lens, label, s)) ? "hidden" : null;
}
const readable = (pose) => unreadable(pose) === null;

// Everything behind the rack face at this bay. A box still on the shelf has its label in there.
const RACK = { min: { x: RACK_FACE, y: 0, z: -2 }, max: { x: RACK_FACE + 1, y: 4, z: 2 } };
// The pose at the moment of the scan. pulled: 0 on the shelf, 1 in front of the chest. turned: label side down.
function scanPose({ pulled = 1, turned = false } = {}) {
  const label = { ...LABEL_HELD, x: RACK_FACE + 0.2 + (LABEL_HELD.x - RACK_FACE - 0.2) * pulled };
  const o = SCANNER_FROM_LABEL, lens = { x: label.x + o.x, y: label.y + o.y, z: label.z + o.z };
  return { lens, aim: label, label, normal: { x: 0, y: turned ? -1 : 1, z: 0 }, solids: [RACK] };
}

// --- Codes -------------------------------------------------------------------------------------------------------------

// The dataset has no barcodes. Each SKU gets a made-up EAN-13 from the range 200-299 kept for use inside a company
// (GS1), numbered in the order of the sorted SKU keys. Boxes of one SKU carry the same code; a location carries another
// kind, which is never taken for a product.
function checkDigit(digits) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (i % 2 ? 3 : 1);
  return (10 - sum % 10) % 10;
}
function barcodeBook(skuKeys) {
  const codes = new Map(), products = new Map();
  [...skuKeys].sort().forEach((key, i) => {
    const digits = "200" + String(i + 1).padStart(9, "0"), code = digits + checkDigit(digits);
    codes.set(key, code);
    products.set(code, key);
  });
  return { codes, products };
}
const locationCode = (locId) => "LOC:" + locId;

module.exports = { SCANNER_FROM_LABEL, LABEL_HELD, RACK_FACE, unreadable, readable, scanPose, barcodeBook, checkDigit, locationCode };
