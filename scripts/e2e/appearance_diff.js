"use strict";
// node scripts/e2e/appearance_diff.js <folder before> <folder after>
// Compares two runs of appearance.js: every computed property and box of every element, and every screenshot pixel by pixel.
// Exit 1 if anything differs (it prints what: element path, property, both values; image name and number of pixels).
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

function png(buf) { // 8-bit RGB(A) non-interlaced PNG -> { width, height, bpp, data }
  let p = 8, width, height, bpp, idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8), body = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { width = body.readUInt32BE(0); height = body.readUInt32BE(4); bpp = body[9] === 6 ? 4 : body[9] === 2 ? 3 : 0; if (body[8] !== 8 || !bpp || body[12]) throw Error("unsupported PNG"); }
    if (type === "IDAT") idat.push(body);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = width * bpp, data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? data[y * stride + x - bpp] : 0, b = y ? data[(y - 1) * stride + x] : 0, c = x >= bpp && y ? data[(y - 1) * stride + x - bpp] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      data[y * stride + x] = (line[x] + (f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : (pa <= pb && pa <= pc ? a : pb <= pc ? b : c))) & 255;
    }
  }
  return { width, height, bpp, data };
}

const [before, after] = process.argv.slice(2);
if (!before || !after) { console.error("usage: appearance_diff.js <before> <after>"); process.exit(2); }
let differ = 0;
const a = JSON.parse(fs.readFileSync(path.join(before, "styles.json"), "utf8")), b = JSON.parse(fs.readFileSync(path.join(after, "styles.json"), "utf8"));
// An element is found again by its path of tags, ids and positions; the classes are left out of the key, so that a stylesheet
// change that gives an element a class of its own does not make it another element.
const strip = (rows) => Object.fromEntries(Object.entries(rows).map(([k, v]) => [k.replace(/\.[^>\[]*(?=\[)/g, ""), v]));
for (const state of new Set([...Object.keys(a), ...Object.keys(b)])) {
  const x = strip(a[state] || {}), y = strip(b[state] || {});
  const groups = new Map(); // "property: before -> after" -> elements
  let n = 0;
  for (const el of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (!x[el] || !y[el]) { n++; const g = `element only ${x[el] ? "before" : "after"}`; (groups.get(g) || groups.set(g, []).get(g)).push(el); continue; }
    for (const p of Object.keys(x[el])) if (x[el][p] !== y[el][p]) { n++; const g = `${p}: ${x[el][p]}  ->  ${y[el][p]}`; (groups.get(g) || groups.set(g, []).get(g)).push(el); }
  }
  console.log(`${state}: ${Object.keys(x).length} elements, ${n} difference(s)`);
  for (const [g, els] of [...groups].sort((p, q) => q[1].length - p[1].length).slice(0, 25)) console.log(`    ${els.length} x ${g}\n        e.g. ${els[0].split(">").slice(-2).join(">")}`);
  differ += n;
}
for (const f of fs.readdirSync(before).filter((n) => n.endsWith(".png"))) {
  if (!fs.existsSync(path.join(after, f))) { console.log(f, "missing after"); differ++; continue; }
  const p = png(fs.readFileSync(path.join(before, f))), q = png(fs.readFileSync(path.join(after, f)));
  if (p.width !== q.width || p.height !== q.height) { console.log(f, "size differs"); differ++; continue; }
  let px = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; // bounding box of the pixels that differ
  for (let i = 0; i < p.data.length; i += p.bpp) if (p.data[i] !== q.data[i] || p.data[i + 1] !== q.data[i + 1] || p.data[i + 2] !== q.data[i + 2]) {
    px++; const x = (i / p.bpp) % p.width, y = Math.floor(i / p.bpp / p.width);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  console.log(`${f}: ${px} of ${p.width * p.height} pixels differ` + (px ? `, inside x ${x0}-${x1}, y ${y0}-${y1}` : ""));
  differ += px ? 1 : 0;
}
process.exit(differ ? 1 : 0);
