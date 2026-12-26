"use strict";
// Writes days of the public footwear dataset (data/waves.json, CC BY 4.0) as an order file a shop could export:
// one row per pair, columns order_id, sku, size, qty, order_time. Lines go to orders as the engine assigns them
// (src/core/sim/wms/mapping.js expandWaveOrders); lines the dataset gives no order get the wave's own id, as there.
// No wave column, so the people tool makes its own pick trips, as it would for any shop file.
// A few SKUs of the dataset have no pick place in the 3D warehouse (CLASS-BASED). Their lines are left out (and counted):
// with them the people tool maps every SKU by demand, or finds the shelf empty and counts short picks.
//   node src/ask/make/footwear_csv.js <out.csv> <day> [<day> ...]
// Only the lab's days (the first 3000 waves): the later part of the dataset holds study 1's validation and test days.
const fs = require("node:fs");
const path = require("node:path");
const { expandWaveOrders } = require("../../core/sim/wms/mapping");

const LAB_WAVES = 3000;
const rackSkus = () => require("../../../lab/lib/engine").floor({ strategy: "CLASS-BASED", layout: null }, {}).warehouse.face;

function rows(days, known = rackSkus()) {
  const { skus, waves } = require(path.join(__dirname, "../../../data/waves.json")), lab = waves.slice(0, LAB_WAVES);
  const out = [], left = { lines: 0, skus: new Set() };
  for (const day of days) {
    const of = lab.filter((w) => w[1].slice(0, 10) === day);
    if (!of.length) throw Error(`no lab waves on ${day}; the lab has ${lab[0][1].slice(0, 10)} up to, not including, ${waves[LAB_WAVES][1].slice(0, 10)}`);
    for (const w of of) {
      const ids = expandWaveOrders(w), time = w[1].replace("T", " ");
      w[2].forEach((idx, i) => {
        if (!known.has(skus[idx])) { left.lines++; left.skus.add(skus[idx]); return; }
        const [ref, size] = skus[idx].split("|");
        out.push([ids[i], ref, size ?? "", "1", time]);
      });
    }
  }
  return { list: out, left: { lines: left.lines, skus: left.skus.size } };
}
function csv(list) {
  const cell = (c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
  return ["order_id,sku,size,qty,order_time", ...list.map((r) => r.map(cell).join(","))].join("\n") + "\n";
}
if (require.main === module) {
  const [out, ...days] = process.argv.slice(2);
  if (!out || !days.length) throw Error("usage: node src/ask/make/footwear_csv.js <out.csv> <day> [<day> ...]");
  const { list, left } = rows(days);
  fs.writeFileSync(out, csv(list));
  console.log(`${list.length} rows, ${new Set(list.map((r) => r[0])).size} orders -> ${out}; left out ${left.lines} lines of ${left.skus} SKUs without a pick place`);
}
module.exports = { rows, csv };
