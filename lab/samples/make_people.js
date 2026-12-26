"use strict";
// Writes people/*.csv: four made-up order files of different shape, to try the people tool as a stranger would.
// Synthetic on purpose (no customer's orders). Run again only to change them: node lab/samples/make_people.js
const fs = require("node:fs");
const path = require("node:path");
const { floor } = require("../lib/engine");
const { generator } = require("../lib/stats");
const { write } = require("../lib/csv");
const { face, demand } = floor({ strategy: "CLASS-BASED", layout: null }, {}).warehouse;
const popular = [...face].sort((a, b) => (demand[b] || 0) - (demand[a] || 0) || (a < b ? -1 : 1)).slice(0, 400);
const out = path.join(__dirname, "people"), clock = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(Math.floor(min % 60)).padStart(2, "0")}`;
fs.mkdirSync(out, { recursive: true });
const sku = (next) => popular[Math.floor(next() ** 2 * popular.length)];

// A small web shop: its own SKUs, a Shopify-like export of two days, orders through the night and the morning.
{
  const next = generator(1), rows = [], own = Array.from({ length: 60 }, (_, i) => `TEA-${String(i + 1).padStart(3, "0")}`);
  let n = 1000;
  for (const [day, count] of [["2026-11-02", 90], ["2026-11-03", 55]]) for (let i = 0; i < count; i++) {
    const at = 20 + Math.floor(next() * 760), lines = 1 + Math.floor(next() ** 2 * 3), name = `#${++n}`; // 00:20 to 13:00
    for (let l = 0; l < lines; l++) rows.push([name, l ? "" : `${day} ${clock(at)}:00 +0900`, 1 + Math.floor(next() ** 4 * 2), own[Math.floor(next() ** 1.5 * own.length)]]);
  }
  fs.writeFileSync(path.join(out, "webshop.csv"), write(["Name", "Created at", "Lineitem quantity", "Lineitem sku"], rows));
}
// A large morning peak: most orders between 07:00 and 08:30, the rest until 11:00.
{
  const next = generator(2), rows = [];
  for (let i = 1; i <= 260; i++) {
    const at = next() < 0.8 ? 420 + next() * 90 : 510 + next() * 150, lines = 2 + Math.floor(next() * 5);
    for (let l = 0; l < lines; l++) rows.push([`MP-${String(i).padStart(4, "0")}`, sku(next), 1, `2026-11-02 ${clock(at)}`]);
  }
  fs.writeFileSync(path.join(out, "morning_peak.csv"), write(["order_id", "sku", "qty", "order_time"], rows));
}
// Many one-line orders and no times at all.
{
  const next = generator(3), rows = [];
  for (let i = 1; i <= 400; i++) rows.push([`S${i}`, sku(next), 1]);
  fs.writeFileSync(path.join(out, "single_lines.csv"), write(["order", "sku", "quantity"], rows));
}
// Few long orders: 16 shop replenishments of 30 to 60 pairs each, within one hour.
{
  const next = generator(4), rows = [];
  for (let i = 1; i <= 16; i++) {
    const at = 480 + Math.floor(next() * 60), lines = 30 + Math.floor(next() * 31);
    for (let l = 0; l < lines; l++) rows.push([`STORE-${i}`, sku(next), 1, `2026-11-02 ${clock(at)}`]);
  }
  fs.writeFileSync(path.join(out, "long_orders.csv"), write(["order_id", "sku", "qty", "released_at"], rows));
}
