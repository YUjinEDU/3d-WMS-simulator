"use strict";
// What scripts/room_days.js and scripts/room_changes.js share: an order file (or "footwear", the repository's own days in
// data/waves.json) read into roomCount's inputs, the days chosen by a fixed rule, and the room now of the winner table.
const path = require("node:path");
const { readTextInfo } = require("../../lab/lib/spec");
const { readTable } = require("../../lab/lib/orders");
const rc = require("../../lab/lib/roomCount");

/** items of a file; "footwear": a wave's lines with their order numbers as the engine expands them, one shoe box a line. */
function load(file, { products = "all", boxes = "given" } = {}) {
  let items, note = null;
  if (file === "footwear") {
    const f = require("../../data/waves.json");
    items = [];
    for (const w of f.waves) {
      const [waveId, at, skuIdx, groups] = w, ids = [];
      for (const [oid, qty] of groups || []) for (let i = 0; i < qty && ids.length < skuIdx.length; i++) ids.push(String(oid));
      while (ids.length < skuIdx.length) ids.push("W" + waveId);
      const t = Number(at.slice(11, 13)) * 60 + Number(at.slice(14, 16));
      skuIdx.forEach((k, i) => items.push({ order: ids[i], sku: f.skus[k], qty: 1, time: t, day: at.slice(0, 10) }));
    }
  } else {
    const info = readTextInfo(path.resolve(file), process.cwd());
    note = info.note ?? null;
    const table = readTable(info.text, { keepBig: true });
    if (table.errors.length) throw Error(table.errors.slice(0, 3).join("\n"));
    items = table.items;
  }
  if (products === "stock") items = items.filter((it) => /^\d/.test(it.sku));
  if (boxes === "row") items = items.map((it) => ({ ...it, qty: 1 }));
  return { inputs: rc.dayInputs(items), note };
}

/** Every day but the first and the last, `n` of them evenly spaced (index round((k + 0.5) * days / n)); a file of one or two days: all. */
function chooseDays(inputs, n) {
  const dated = inputs.days.filter((d) => d.day !== null), inner = dated.length > 2 ? dated.slice(1, -1) : inputs.days;
  return { dated, chosen: inner.length <= n ? inner : Array.from({ length: n }, (_, k) => inner[Math.min(inner.length - 1, Math.round((k + 0.5) * inner.length / n))]) };
}

/** The room now: `aisles` aisles of `bays` bays, 1.5 m clear, 6 products a shelf, the fewest shelves (up to 6) that hold every product; then more products a shelf. */
function nowRoom(products, aisles = 8, bays = 10) {
  let per = 6, levels = 1;
  while (aisles * 2 * bays * levels * per < products) { if (levels < 6) levels++; else per++; }
  return { aisles, aisleLengthM: +(bays * 1.2).toFixed(1), aisleWidthM: 1.5, levels, productsPerShelf: per };
}
/** The fewest bays (3 to 10) with which `aisles` aisles of room hold the products, or null. */
function baysToHold(room, aisles, products) {
  for (let b = 3; b <= 10; b++) if (aisles * 2 * b * room.levels * room.productsPerShelf >= products) return b;
  return null;
}
const placesOf = (r) => r.aisles * 2 * Math.round(r.aisleLengthM / 1.2) * r.levels * r.productsPerShelf;

module.exports = { load, chooseDays, nowRoom, baysToHold, placesOf };
