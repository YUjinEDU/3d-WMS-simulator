"use strict";
// Writes orders.csv: 60 made-up orders over 70 minutes, using SKUs that have a pick location in the public racks.
// Synthetic on purpose: it copies no customer's orders. Run again only to change the sample.
const fs = require("node:fs");
const path = require("node:path");
const { floor } = require("../lib/engine");
const { generator } = require("../lib/stats");
const { write } = require("../lib/csv");
const { face, demand } = floor({ strategy: "CLASS-BASED", layout: null }, {}).warehouse, next = generator(20251201);
const popular = [...face].sort((a, b) => (demand[b] || 0) - (demand[a] || 0) || (a < b ? -1 : 1)).slice(0, 240), rows = [];
for (let i = 1; i <= 60; i++) {
  const at = Math.floor((i / 60) * 70), lines = next() < 0.7 ? 1 + Math.floor(next() * 3) : 4 + Math.floor(next() * 6);
  for (let l = 0; l < lines; l++) rows.push([`SO-${String(i).padStart(4, "0")}`, popular[Math.floor(next() ** 2 * popular.length)], next() < 0.85 ? 1 : 2,
    `2025-12-01 ${String(8 + Math.floor((30 + at) / 60)).padStart(2, "0")}:${String((30 + at) % 60).padStart(2, "0")}`]);
}
fs.writeFileSync(path.join(__dirname, "orders.csv"), write(["order_id", "sku", "qty", "released_at"], rows));
