"use strict";
// The pilot's warehouse as the sim takes it (the shape of layoutData.buildHeadlessLayout): one block of shop shelving
// built from what a shop owner gives (lab/lib/layout.js compileBlock checks it), in metres, so the transform is the
// identity. The floor itself is floorPlan.js buildBlockFloor; this file adds the locations and what stands in them.
//
// Assumptions, each stated in the answer (lab/lib/layout.js blockReport):
// - A shelf of one bay holds CELLS_PER_SHELF shoe boxes side by side, one product each.
// - Every shelf is a pick face: no reserve levels. The engine calls levels 1-2 pick faces and 3-4 reserve
//   (footwear/inventory.js), so the true shelf number is kept as "shelf" and the engine level is 1 (shelves 1-2, low)
//   or 2 (higher shelves).
// - Products stand by demand: the most-demanded product in the place nearest the front of the block and I/O. Or, given a
//   placement (the visitor's own products, placed by lab/lib/roomCount.js through lab/lib/roomFill.js), where it says:
//   a product p is the ref p with no size, so its stock key is "p|".
const { buildBlockFloor, BLOCK } = require("./floorPlan");

const CELLS_PER_SHELF = 6; // a 1.2 m shelf / a shoe box of about 0.19 m across
const SHELF_Y = [0.15, 0.55, 0.95, 1.35, 1.75, 2.15]; // m, height of each shelf

const two = (n) => String(n).padStart(2, "0");

/**
 * spec: { aisles, bays, aisleWidth, levels, tables, productsPerShelf }; refs, demand: the dataset's products and their demand
 * ("REF|size" -> pairs). placement: [[place id, product], ...] in walk order, or null (then by demand); with a placement
 * refs and demand are not read. Returns the sim layout and the data the lab reads (locations, strategy cells, refs).
 */
function buildBlockLayout(spec, refs, demand, strategy = "BLOCK", placement = null) {
  const floor = buildBlockFloor(spec), d = BLOCK.faceDepth, w = spec.aisleWidth;
  const T = { x: (v) => v, z: (v) => v, len: (u) => u, bayIndex: (x) => Math.floor((x - floor.racks[0].x0) / BLOCK.bayLen) };
  const supportPoints = [];
  for (const [id, c] of [["LC", floor.corridors[0]], ["CC", floor.corridors[1]]]) c.zs.forEach((z, i) => supportPoints.push({ label: `${id}-${two(i + 1)}`, x: c.x, y: z }));
  const locs = [];
  floor.aisles.forEach((a, i) => {
    for (const side of ["N", "S"]) {
      const sz = side === "N" ? a.z0 - d / 2 : a.z1 + d / 2;
      // The rack this face belongs to: its middle, a single face against a wall is its own rack.
      const rack = floor.racks[side === "N" ? i : i + 1];
      for (let b = 0; b < spec.bays; b++) for (let s = 1; s <= spec.levels; s++) {
        const sx = a.x0 + (b + 0.5) * BLOCK.bayLen;
        locs.push({
          id: `${two(i + 1)}-${side}-${two(b + 1)}-${s}`, bay: two(b + 1), slot: 1, picks: 0, x: sx, y: sz, w: BLOCK.bayLen, level: s <= 2 ? 1 : 2, shelf: s,
          zone: String.fromCharCode(65 + i), cells: [], sx, sz, rackZ: rack.z, depth: d, sw: BLOCK.bayLen - 0.05,
          base: SHELF_Y[s - 1], height: 0.38, facing: side === "N" ? 1 : -1, aisleY: a.z, bayIndex: b,
        });
      }
    }
  });
  if (placement) {
    const byId = new Map(locs.map((l) => [l.id, l])), per = spec.productsPerShelf ?? CELLS_PER_SHELF, index = new Map(), own = [];
    for (const [id, p] of placement) {
      const l = byId.get(id);
      if (!l) throw Error(`placement: ${id} is not a place in this block`);
      if (index.has(p)) throw Error(`placement: ${p} stands in two places`);
      if (l.cells.length >= per) throw Error(`placement: more than ${per} products on shelf ${id}`);
      index.set(p, own.push(p) - 1);
      l.cells.push([index.get(p), ""]);
    }
    refs = own;
  } else {
    // Products by demand into the places nearest the front and I/O, waist-high shelves (2, 3) before the others.
    const shelfRank = (s) => [2, 3, 1, 4, 5, 6].indexOf(s);
    const places = [];
    for (const l of locs) for (let c = 0; c < CELLS_PER_SHELF; c++) places.push({ l, c, cost: (floor.aisles[0].x1 - l.sx) + Math.abs(l.aisleY - floor.io.z) });
    places.sort((a, b) => a.cost - b.cost || shelfRank(a.l.shelf) - shelfRank(b.l.shelf) || (a.l.id < b.l.id ? -1 : 1) || a.c - b.c);
    const refIndex = new Map(refs.map((r, i) => [r, i]));
    const products = Object.entries(demand).filter(([k]) => refIndex.has(k.slice(0, k.lastIndexOf("|"))))
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    // More places than products: the rest stay empty. More products than places: the least demanded are not stocked.
    for (let i = 0; i < Math.min(places.length, products.length); i++) {
      const key = products[i][0], cut = key.lastIndexOf("|");
      places[i].l.cells.push([refIndex.get(key.slice(0, cut)), Number(key.slice(cut + 1))]);
    }
  }
  const slots = Object.fromEntries(locs.map((l) => [l.id, { code: undefined, cells: l.cells.map((c) => c.slice()) }]));
  return {
    layout: { T, locs, supportPoints, io: floor.io, zone: floor.packing, bounds: floor.bounds, doorZs: floor.doorZs.slice(), floor },
    data: { refs, supportPoints, locations: locs.map(({ id, level, shelf, x, y, w, zone }) => ({ id, level, shelf, x, y, w, zone })), strategies: { [strategy]: slots } },
  };
}

module.exports = { buildBlockLayout, CELLS_PER_SHELF, SHELF_Y };
