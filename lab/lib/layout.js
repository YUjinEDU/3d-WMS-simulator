"use strict";
// P25: layouts as parameters. Every layout is the real warehouse with rack rows and bays taken away or repeated, plus
// slotting edits, so it always keeps what the engine requires: three corridors (west, centre, east), I/O on the centre
// corridor, picking aisles between them, three dock doors. Anything else is refused, never approximated.
const { parse, pickColumns, write } = require("./csv");
const { LIMITS } = require("./roomCount"); // the form's range, written once
const { PACKING } = require("../../src/core/sim/floorPlan"); // where the tables stand: the floor's own list

const CAD = Object.freeze({ northAisles: 9, southAisles: 7, westBays: 6, eastBays: 6, reserveLevels: 2 });
// eastBays counts the bay above the centre aisle (levels 3-4 only), as the CAD plan's 6 do: n east bays leave n - 1 on
// the floor. From 2 (one floor bay): the old stalls at 2-4 (a bench or staging point read as the endless east
// corridor) are gone since the movement rebuild, and a moved layout reads corridors as regions that end at their racks
// (sim/floorPlan.js, docs/design/layout-study.md). 1 stays refused: it leaves no east bay on the floor, a one-block
// hall the engine does not build yet (step 2 of the layout plan). scripts/test_layouts.js sweeps the range.
const RANGE = Object.freeze({ northAisles: [2, 14], southAisles: [1, 7], westBays: [2, 10], eastBays: [2, 10], reserveLevels: [1, 2] });
const UNSUPPORTED = {
  aisleWidthM: "the CAD warehouse has 1.47 m aisles, where two trolleys cannot pass; other widths come with a block of shop shelving (keys aisles, aisleLengthM, aisleWidthM, levels, packing)",
  crossAisles: "routes and traffic control know exactly three corridors (west, centre, east)",
  ioPosition: "I/O and packing are tied to the centre corridor at row 8 of the CAD plan",
  dockDoors: "receiving and shipping use the three dock doors of the CAD plan",
  obstacles: "the floor has no obstacle map; routes follow corridors and aisles only",
};
const CELLS = 18, ROW = 90, BAY = 50, BAY_M = 147.6 * 0.0254, PITCH_M = 118 * 0.0254, IO_ROW = 8, TOP_ROW = 17;
const isFace = (l) => l.level <= 2;

// The pilot's own warehouse (docs/design/layout-study.md section 8): one block of shop shelving, a cross aisle at the
// back and one at the front, packing at the front in the middle, pickers with a tote. Written as a shop owner would
// fill it in; any of these keys makes the layout a block, and then the CAD keys above do not apply.
const BLOCK_KEYS = Object.freeze({
  aisles: `how many picking aisles, whole number ${LIMITS.aisles[0]} to ${LIMITS.aisles[1]}`,
  aisleLengthM: `how long each aisle is in metres, ${(LIMITS.bays[0] * 1.2).toFixed(1)} to ${LIMITS.bays[1] * 1.2} (shelf bays of 1.2 m: ${LIMITS.bays[0]} to ${LIMITS.bays[1]} bays)`,
  aisleWidthM: "metres clear between the shelves of an aisle, 1.2 to 2.4",
  levels: "shelves one above the other, 1 to 6, every one a pick shelf (no reserve above)",
  packing: '"front-middle" (default), "front-left" or "front-right": the packing tables against the front wall, in the middle or at the end level with aisle 1 (left) or the last aisle (right), seen from above with packing at the bottom',
  productsPerShelf: "how many different products stand on one shelf of 1.2 m, 1 to 40 (default 6)",
  placement: "the file's own products in their places, [[place id, product], ...], as lab/lib/roomFill.js gives them; absent: the dataset's footwear by demand",
});
const BLOCK_DEFAULT = Object.freeze({ aisles: 6, aisleLengthM: 9.6, aisleWidthM: 1.5, levels: 4, packing: "front-middle" });
const BAY_LEN_M = 1.2;
// What a block run is held to, each with its reason: the rules it sets and the crews it takes.
const BLOCK_RULES = Object.freeze({ carrier: "tote", stockRule: "enough", lineRule: "visit", tripUnits: 4 });
const isBlock = (input) => Boolean(input) && Object.keys(input).some((k) => k in BLOCK_KEYS);

/** A block layout as a shop owner writes it -> { aisles, bays, aisleWidth, levels, packing }, or an error in words. */
function normalizeBlock(input) {
  const wrong = [];
  for (const k of Object.keys(input)) if (!(k in BLOCK_KEYS)) wrong.push(`${k} is not a block layout key (${k in RANGE || k in UNSUPPORTED ? "it belongs to the CAD warehouse, not to a block" : "unknown"}); the keys are ${Object.keys(BLOCK_KEYS).join(", ")}`);
  const v = { ...BLOCK_DEFAULT, ...input }, num = (k) => typeof v[k] === "number" && Number.isFinite(v[k]);
  if (!Number.isInteger(v.aisles) || v.aisles < LIMITS.aisles[0] || v.aisles > LIMITS.aisles[1]) wrong.push(`aisles is ${JSON.stringify(v.aisles)}; it must be ${BLOCK_KEYS.aisles}`);
  const bays = num("aisleLengthM") ? Math.round(v.aisleLengthM / BAY_LEN_M) : NaN;
  if (!num("aisleLengthM")) wrong.push(`aisleLengthM is ${JSON.stringify(v.aisleLengthM)}; it must be ${BLOCK_KEYS.aisleLengthM}`);
  else if (Math.abs(bays * BAY_LEN_M - v.aisleLengthM) > 1e-6) wrong.push(`aisleLengthM ${v.aisleLengthM} m is not a whole number of 1.2 m shelf bays (${(v.aisleLengthM / BAY_LEN_M).toFixed(2)}); say ${(Math.floor(v.aisleLengthM / BAY_LEN_M) * BAY_LEN_M).toFixed(1)} or ${(Math.ceil(v.aisleLengthM / BAY_LEN_M) * BAY_LEN_M).toFixed(1)} m`);
  else if (bays < LIMITS.bays[0] || bays > LIMITS.bays[1]) wrong.push(`aisleLengthM ${v.aisleLengthM} m is ${bays} bays; it must be ${BLOCK_KEYS.aisleLengthM}`);
  if (!num("aisleWidthM") || v.aisleWidthM < 1.2 || v.aisleWidthM > 2.4) wrong.push(`aisleWidthM is ${JSON.stringify(v.aisleWidthM)}; it must be ${BLOCK_KEYS.aisleWidthM} (narrower than 1.2 m a person with a tote cannot turn round; wider than 2.4 m is not checked)`);
  if (!Number.isInteger(v.levels) || v.levels < 1 || v.levels > 6) wrong.push(`levels is ${JSON.stringify(v.levels)}; it must be ${BLOCK_KEYS.levels}`);
  if (!PACKING.includes(v.packing)) wrong.push(`packing is ${JSON.stringify(v.packing)}; it must be ${BLOCK_KEYS.packing}`);
  const per = v.productsPerShelf ?? 6;
  if (!Number.isInteger(per) || per < 1 || per > 40) wrong.push(`productsPerShelf is ${JSON.stringify(v.productsPerShelf)}; it must be ${BLOCK_KEYS.productsPerShelf}`);
  // A placement is the list, or (in a frozen job, spec.js freeze) the hash of its text among the inputs.
  const placement = v.placement;
  if (placement !== undefined && typeof placement !== "string" && !(Array.isArray(placement) && placement.every((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === "string" && typeof x[1] === "string" && x[1])))
    wrong.push(`placement must be ${BLOCK_KEYS.placement}`);
  if (v.productsPerShelf !== undefined && placement === undefined) wrong.push("productsPerShelf needs a placement: without one the shelves hold the dataset's footwear, 6 to a shelf");
  if (wrong.length) throw Error("layout: " + wrong.join("; "));
  return { aisles: v.aisles, bays, aisleWidth: v.aisleWidthM, levels: v.levels, packing: v.packing, productsPerShelf: per, placement: placement ?? null };
}

/** The crews and rules a block run takes, checked in words (job: pickers, packers, forklifts, rules). */
function blockJobProblems(job) {
  const out = [];
  if (job.forklifts) out.push(`forklifts ${job.forklifts}: a block of shop shelving has no reach truck and no reserve shelves; set forklifts 0`);
  if (job.pickers > 8) out.push(`pickers ${job.pickers}: the pilot is checked for 1 to 8`);
  for (const [k, want] of Object.entries(BLOCK_RULES)) {
    const has = job.rules && job.rules[k];
    if (has !== undefined && has !== want && !(k === "tripUnits")) out.push(`rules.${k} ${JSON.stringify(has)}: a block layout runs with ${JSON.stringify(want)} (${{ carrier: "pickers walk with a tote; trolleys are not built for this floor", stockRule: "nobody refills, so every shelf holds what the orders need", lineRule: "a row is one visit to a shelf" }[k]})`);
  }
  return out;
}

/** The block as the sim takes it, with a report of what was assumed. placement: the list itself when input.placement is a hash. */
function compileBlock(refs, demand, strategy, input, staffed, placement = null) {
  const spec = normalizeBlock(input), own = placement ?? (Array.isArray(spec.placement) ? spec.placement : null);
  if (spec.placement !== null && !own) throw Error("layout: placement names an input that is not there");
  const { buildBlockLayout, CELLS_PER_SHELF } = require("../../src/core/sim/blockLayout");
  const { layout, data } = buildBlockLayout({ ...spec, tables: staffed }, refs, demand, strategy, own);
  const f = layout.floor, stocked = layout.locs.filter((l) => l.cells.length).length;
  const { placement: _list, ...shown } = input;
  return {
    layout, data, report: {
      parameters: { ...shown, bays: spec.bays, ...(own && { placedProducts: own.length }) }, changed: Object.keys(shown), pickLocations: layout.locs.length, reserveLocations: 0, addedLocations: 0, editedLocations: 0,
      hallM: { long: +(f.walls.east - f.walls.west).toFixed(2), deep: +(f.walls.south - f.walls.north).toFixed(2) },
      notes: [
        `One block: ${spec.aisles} aisles of ${spec.bays} shelf bays (${(spec.bays * BAY_LEN_M).toFixed(1)} m), ${spec.aisleWidth} m clear, ${spec.levels} shelves, a 1.5 m cross aisle at the back and a 2.5 m one at the front, packing against the front wall ${{ "front-middle": "in the middle", "front-left": "at the left end, level with aisle 1", "front-right": `at the right end, level with aisle ${spec.aisles}` }[spec.packing]}.`,
        own ? `The shelves hold the ${own.length} products of your file, up to ${spec.productsPerShelf} on a shelf, in the places the count gives them (lab/lib/roomCount.js); ${stocked} of ${layout.locs.length} shelves hold a product.`
          : `A shelf of one bay holds ${CELLS_PER_SHELF} shoe boxes, one product each; ${stocked} of ${layout.locs.length} shelves hold a product, the most-demanded nearest the front (a guess, not the dataset's slotting).`,
        "Pickers walk with a tote of 4 shoe-box places at 1.2 m/s (guesses; settings tripUnits and walkSpeedTote); people pass each other freely and nothing is charged for it (setting companySec, default 0); walls, racks and tables stay solid.",
      ] },
  };
}

function normalizeLayout(input = {}) {
  if (isBlock(input)) return { block: true, ...normalizeBlock(input) };
  const out = { ...CAD };
  const edits = { swaps: [], cellSwaps: [], empty: [], slotting: null };
  for (const [k, v] of Object.entries(input)) {
    if (k in UNSUPPORTED) throw Error(`layout.${k} is not supported: ${UNSUPPORTED[k]}`);
    if (k in RANGE) {
      if (!Number.isInteger(v) || v < RANGE[k][0] || v > RANGE[k][1]) throw Error(`layout.${k} must be a whole number from ${RANGE[k].join(" to ")} (the CAD plan has ${CAD[k]})`);
      out[k] = v;
    } else if (k in edits) {
      if (k !== "slotting" && !Array.isArray(v)) throw Error(`layout.${k} must be a list`);
      edits[k] = v;
    } else throw Error(`layout.${k} is unknown. Known: ${[...Object.keys(RANGE), ...Object.keys(edits)].join(", ")}`);
  }
  return { ...out, ...edits };
}

/** data/cad: the repository's files, never written. slotting: CSV text (location, sku) replacing the listed locations. */
function compileLayout(data, cad, strategy, demand, input) {
  const p = normalizeLayout(input), cells = data.strategies[strategy];
  const west = CAD.westBays - p.westBays, east = CAD.eastBays - p.eastBays; // > 0 taken away, < 0 repeated
  const centre = data.supportPoints.find((s) => s.label === "CC-08"), first = Math.min(...data.supportPoints.map((s) => s.x));
  const lastX = Math.max(...data.locations.map((l) => l.x)), topY = 1440 - ROW * (CAD.northAisles - p.northAisles);
  const southY = ROW * (CAD.southAisles - p.southAisles);
  const bayEdge = first + 12; // west face of the outermost west bay (data units)
  const keep = (l) => l.y <= topY && l.y >= southY && l.level <= 2 + p.reserveLevels &&
    (l.x > centre.x ? l.x < lastX + 8 - BAY * east : l.x === centre.x || l.x > bayEdge + BAY * west);

  const locations = [], slots = {};
  const add = (l, content) => { locations.push(l); slots[l.id] = { code: cells[l.id]?.code, cells: content }; };
  const isNew = [];
  // Repeat whole columns outward first, then whole rows northward, so corners are filled too.
  let plan = data.locations.filter(keep).map((l) => ({ ...l, from: l.id }));
  const repeat = (n, tag, pick, move) => {
    const source = plan.filter(pick);
    for (let i = 1; i <= n; i++) for (const l of source) plan.push({ ...l, ...move(l, i), id: `${tag}${i}.${l.id}`, isNew: true });
  };
  repeat(-west, "W", (l) => l.x < bayEdge + BAY, (l, i) => ({ x: l.x - BAY * i }));
  repeat(-east, "E", (l) => l.x > lastX + 8 - BAY, (l, i) => ({ x: l.x + BAY * i }));
  const extraRows = Math.max(0, p.northAisles - CAD.northAisles);
  repeat(extraRows, "N", (l) => l.y >= 1408, (l, i) => ({ y: l.y + ROW * i }));
  for (const { from, isNew: fresh, ...l } of plan) {
    add(l, fresh ? [] : cells[from].cells.map((c) => c.slice()));
    if (fresh) isNew.push(l);
  }
  fillNew(isNew, slots, data.refs, demand, locations);

  const supportPoints = data.supportPoints.filter((s) => s.y <= topY + 31 && s.y >= southY - 29);
  for (let i = 1; i <= extraRows; i++) for (const c of ["LC", "CC", "RC"]) {
    const s = data.supportPoints.find((q) => q.label === `${c}-${TOP_ROW}`);
    supportPoints.push({ ...s, label: `${c}-${TOP_ROW + i}`, y: s.y + ROW * i });
  }
  const points = supportPoints.map((s) => ({ ...s, x: s.x + (s.label.startsWith("LC") ? BAY * west : s.label.startsWith("RC") ? -BAY * east : 0) }));

  // Rack centres run south to north, one per rack pair; the row at I/O has a wider gap, so take them from the plan.
  const rackCentresY = cad.rackCentresY.slice(CAD.southAisles - p.southAisles, CAD.southAisles + Math.min(p.northAisles, CAD.northAisles));
  for (let i = 1; i <= extraRows; i++) rackCentresY.push(+(cad.rackCentresY.at(-1) + PITCH_M * i).toFixed(3));
  const grow = (n) => Math.max(0, -n) * BAY_M;
  // Racks moved or repeated: the floor is read as regions (sim/floorPlan.js profile "generated"); the CAD geometry
  // (slotting and reserve edits only) keeps the profile the golden runs use.
  const moved = ["northAisles", "southAisles", "westBays", "eastBays"].some((k) => p[k] !== CAD[k]);
  const newCad = { ...cad, floorProfile: moved ? "generated" : cad.floorProfile, rackCentresY, rackX: [cad.rackX[0] + west * BAY_M, cad.rackX[1] - east * BAY_M],
    hall: { ...cad.hall, west: cad.hall.west - grow(west), east: cad.hall.east + grow(east), north: cad.hall.north + extraRows * PITCH_M } };

  const edited = applyEdits(p, locations, slots, data.refs);
  const refs = edited.refs;
  const count = (f) => locations.filter(f).length;
  return {
    data: { ...data, refs, locations, supportPoints: points, strategies: { [strategy]: slots } }, cad: newCad,
    report: { parameters: Object.fromEntries(Object.keys(CAD).map((k) => [k, p[k]])), changed: Object.keys(CAD).filter((k) => p[k] !== CAD[k]),
      pickLocations: count(isFace), reserveLocations: count((l) => !isFace(l)), addedLocations: isNew.length, editedLocations: edited.touched,
      notes: [
        ...(isNew.length ? [`${isNew.length} added locations hold the SKUs with the most demand per existing pick cell (or reserve cell); that slotting is generated, not from the dataset.`] : []),
        ...(Object.keys(CAD).some((k) => p[k] < CAD[k]) ? ["SKUs that lived only in removed racks are gone; their lines will be short. check_orders lists them."] : []),
      ] },
  };
}

// Give every new cell to the SKU with the highest demand per cell it already has at that kind of level.
function fillNew(fresh, slots, refs, demand, locations) {
  if (!fresh.length) return;
  for (const face of [true, false]) {
    const count = new Map();
    for (const l of locations) if (isFace(l) === face) for (const [r, size] of slots[l.id].cells) count.set(`${refs[r]}|${size}`, { r, size, n: (count.get(`${refs[r]}|${size}`)?.n || 0) + 1 });
    const queue = [...count].map(([key, c]) => ({ key, ...c, need: demand[key] || 0 }));
    for (const l of fresh) {
      if (isFace(l) !== face) continue;
      const got = [];
      for (let i = 0; i < CELLS; i++) {
        let best = queue[0];
        for (const q of queue) if (q.need / q.n > best.need / best.n) best = q;
        best.n++;
        got.push([best.r, best.size]);
      }
      slots[l.id].cells = got;
    }
  }
}

function applyEdits(p, locations, slots, refs) {
  const byId = new Map(locations.map((l) => [l.id, l])), touched = new Set();
  const loc = (id) => { if (!byId.has(id)) throw Error(`layout: location ${id} does not exist in this layout`); touched.add(id); return byId.get(id); };
  const sameKind = (a, b) => { if (isFace(loc(a)) !== isFace(loc(b))) throw Error(`layout: ${a} and ${b} cannot swap; one is a pick location (levels 1-2), the other reserve`); };
  let outRefs = refs;
  if (p.slotting) {
    const { header, rows } = parse(p.slotting), at = pickColumns(header, { location: ["location", "loc", "위치"], sku: ["sku", "상품코드"] });
    if (at.location === undefined || at.sku === undefined) throw Error("slotting CSV needs the columns location and sku");
    const known = new Map(refs.map((r, i) => [r, i])), next = new Map();
    outRefs = refs.slice();
    for (const { line, cells } of rows) {
      const id = cells[at.location], sku = cells[at.sku] || "", cut = sku.lastIndexOf("|");
      loc(id);
      if (!next.has(id)) next.set(id, []);
      if (!sku) continue; // a listed location without a SKU is emptied
      const ref = sku.slice(0, cut), size = Number(sku.slice(cut + 1));
      if (cut < 1 || !Number.isFinite(size) || String(size) !== sku.slice(cut + 1)) throw Error(`slotting line ${line}: "${sku}" must look like REF|size, e.g. 8N10W9|9`);
      if (!known.has(ref)) { known.set(ref, outRefs.length); outRefs.push(ref); }
      if (next.get(id).push([known.get(ref), size]) > CELLS) throw Error(`slotting line ${line}: ${id} has more than ${CELLS} cells`);
    }
    for (const [id, list] of next) slots[id].cells = list;
  }
  for (const id of p.empty) { loc(id); slots[id].cells = []; }
  for (const pair of p.swaps) {
    if (!Array.isArray(pair) || pair.length !== 2) throw Error('layout.swaps takes pairs: [["H-10-22","A-14-11"]]');
    const [a, b] = pair;
    sameKind(a, b);
    [slots[a].cells, slots[b].cells] = [slots[b].cells, slots[a].cells];
  }
  for (const s of p.cellSwaps) {
    if (!Array.isArray(s) || s.length !== 4) throw Error("layout.cellSwaps takes [location, cell, location, cell]");
    const [a, i, b, j] = s;
    sameKind(a, b);
    const x = slots[a].cells, y = slots[b].cells;
    if (!x[i] || !y[j]) throw Error(`layout: no cell ${a}#${i} or ${b}#${j}`);
    [x[i], y[j]] = [y[j], x[i]];
  }
  return { touched: touched.size, refs: outRefs };
}

// What the engine silently assumes, checked on the built layout. Returns the reasons it would not hold.
function geometryProblems(sim) {
  const out = [], t = sim.traffic, B = sim.bounds, block = sim.floor.profile === "block";
  const lost = sim.locs.filter((l) => l.level <= 2 && !t.aisleIdAt(l.sx, sim.T.z(l.aisleY)));
  if (lost.length) out.push(`${lost.length} pick locations are not reached by any aisle, e.g. ${lost[0].id}`);
  if (sim.locs.some((l) => l.sx < B.west || l.sx > B.east || l.rackZ < B.north || l.rackZ > B.south)) out.push("racks stand outside the hall");
  if (!t.aisleZs.some((z) => Math.abs(z - sim.io.z) < 0.01)) out.push("no aisle row at I/O");
  if (!block && !t.rightAisleZs.some((z) => Math.abs(z - sim.io.z) < 0.01)) out.push("no east aisle row at I/O");
  if (!block && Math.max(...sim.anchors.packTables.map((k) => k.x)) > sim.anchors.eastHighwayX + 6) out.push("packing tables reach the dock lane");
  return out;
}

const slottingCsv = (sim, refs) => write(["location", "level", "aisle", "x_m", "z_m", "cell", "sku"], sim.locs.flatMap((l) =>
  (l.cells.length ? l.cells : [null]).map((c, i) => [l.id, l.level, sim.traffic.aisleIdAt(l.sx, sim.T.z(l.aisleY)) || "", +l.sx.toFixed(2), +l.sz.toFixed(2), i, c ? (c[1] === "" ? refs[c[0]] : `${refs[c[0]]}|${c[1]}`) : ""]))); // a file's own product (layout.placement) has no size

function planSvg(sim) {
  const B = sim.bounds, s = 12, X = (x) => ((x - B.west) * s + 20).toFixed(1), Z = (z) => ((z - B.north) * s + 20).toFixed(1);
  const box = (x, z, w, d, fill, title) => `<rect x="${X(x - w / 2)}" y="${Z(z - d / 2)}" width="${(w * s).toFixed(1)}" height="${(d * s).toFixed(1)}" fill="${fill}" stroke="#667"><title>${title}</title></rect>`;
  const W = (B.east - B.west) * s + 40, H = (B.south - B.north) * s + 40;
  const line = (x1, z1, x2, z2) => `<line x1="${X(x1)}" y1="${Z(z1)}" x2="${X(x2)}" y2="${Z(z2)}" stroke="#7aa7d9" stroke-dasharray="4 4"/>`;
  const zs = sim.traffic.aisleZs, t = sim.traffic;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" font-family="sans-serif" font-size="12"><rect width="100%" height="100%" fill="#fff"/>` +
    `<rect x="20" y="20" width="${(W - 40).toFixed(0)}" height="${(H - 40).toFixed(0)}" fill="none" stroke="#333"/>` +
    sim.locs.filter((l) => l.level === 1).map((l) => box(l.sx, l.sz, l.sw, l.depth, l.cells.length ? "#d9dee6" : "#fff", l.id)).join("") +
    [t.lcX, t.ccX, t.rcX].filter(Number.isFinite).map((x) => line(x, x === t.rcX ? t.rightAisleZs[0] : zs[0], x, x === t.rcX ? t.rightAisleZs.at(-1) : zs.at(-1))).join("") + zs.map((z) => line(t.lcX, z, t.ccX, z)).join("") + t.rightAisleZs.map((z) => line(t.ccX, z, t.rcX, z)).join("") +
    sim.anchors.packTables.slice(0, sim.packStationCount).map((k, i) => box(k.x, k.z, 1.6, 0.9, "#f3d9a4", "PK" + (i + 1))).join("") +
    `<circle cx="${X(sim.io.x)}" cy="${Z(sim.io.z)}" r="6" fill="#1b6e3c"><title>I/O</title></circle>` +
    sim.doorZs.map((z, i) => `<text x="${X(B.east) - 46}" y="${Z(z)}">Dock ${"ABC"[i]}</text>`).join("") + "</svg>\n";
}
module.exports = { compileLayout, compileBlock, normalizeBlock, blockJobProblems, isBlock, BLOCK_KEYS, BLOCK_RULES, normalizeLayout, geometryProblems, slottingCsv, planSvg, CAD, RANGE, UNSUPPORTED, isFace };
