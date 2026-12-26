"use strict";
// P25: layouts as parameters. Every layout is the real warehouse with rack rows and bays taken away or repeated, plus
// slotting edits, so it always keeps what the engine requires: three corridors (west, centre, east), I/O on the centre
// corridor, picking aisles between them, three dock doors. Anything else is refused, never approximated.
const { parse, pickColumns, write } = require("./csv");

const CAD = Object.freeze({ northAisles: 9, southAisles: 7, westBays: 6, eastBays: 6, reserveLevels: 2 });
// eastBays counts the bay above the centre aisle (levels 3-4 only), as the CAD plan's 6 do: n east bays leave n - 1 on
// the floor. From 2 (one floor bay): the old stalls at 2-4 (a bench or staging point read as the endless east
// corridor) are gone since the movement rebuild, and a moved layout reads corridors as regions that end at their racks
// (sim/floorPlan.js, docs/design/layout-study.md). 1 stays refused: it leaves no east bay on the floor, a one-block
// hall the engine does not build yet (step 2 of the layout plan). scripts/test_layouts.js sweeps the range.
const RANGE = Object.freeze({ northAisles: [2, 14], southAisles: [1, 7], westBays: [2, 10], eastBays: [2, 10], reserveLevels: [1, 2] });
const UNSUPPORTED = {
  aisleWidthM: "the engine models 1.47 m aisles, where two trolleys cannot pass; wider or narrower aisles need the movement work of phases 10-16",
  crossAisles: "routes and traffic control know exactly three corridors (west, centre, east)",
  ioPosition: "I/O and packing are tied to the centre corridor at row 8 of the CAD plan",
  dockDoors: "receiving and shipping use the three dock doors of the CAD plan",
  obstacles: "the floor has no obstacle map; routes follow corridors and aisles only",
};
const CELLS = 18, ROW = 90, BAY = 50, BAY_M = 147.6 * 0.0254, PITCH_M = 118 * 0.0254, IO_ROW = 8, TOP_ROW = 17;
const isFace = (l) => l.level <= 2;

function normalizeLayout(input = {}) {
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
  const out = [], t = sim.traffic, B = sim.bounds;
  const lost = sim.locs.filter((l) => l.level <= 2 && !t.aisleIdAt(l.sx, sim.T.z(l.aisleY)));
  if (lost.length) out.push(`${lost.length} pick locations are not reached by any aisle, e.g. ${lost[0].id}`);
  if (sim.locs.some((l) => l.sx < B.west || l.sx > B.east || l.rackZ < B.north || l.rackZ > B.south)) out.push("racks stand outside the hall");
  if (!t.aisleZs.some((z) => Math.abs(z - sim.io.z) < 0.01)) out.push("no aisle row at I/O");
  if (!t.rightAisleZs.some((z) => Math.abs(z - sim.io.z) < 0.01)) out.push("no east aisle row at I/O");
  if (Math.max(...sim.anchors.packTables.map((k) => k.x)) > sim.anchors.eastHighwayX + 6) out.push("packing tables reach the dock lane");
  return out;
}

const slottingCsv = (sim, refs) => write(["location", "level", "aisle", "x_m", "z_m", "cell", "sku"], sim.locs.flatMap((l) =>
  (l.cells.length ? l.cells : [null]).map((c, i) => [l.id, l.level, sim.traffic.aisleIdAt(l.sx, sim.T.z(l.aisleY)) || "", +l.sx.toFixed(2), +l.sz.toFixed(2), i, c ? `${refs[c[0]]}|${c[1]}` : ""])));

function planSvg(sim) {
  const B = sim.bounds, s = 12, X = (x) => ((x - B.west) * s + 20).toFixed(1), Z = (z) => ((z - B.north) * s + 20).toFixed(1);
  const box = (x, z, w, d, fill, title) => `<rect x="${X(x - w / 2)}" y="${Z(z - d / 2)}" width="${(w * s).toFixed(1)}" height="${(d * s).toFixed(1)}" fill="${fill}" stroke="#667"><title>${title}</title></rect>`;
  const W = (B.east - B.west) * s + 40, H = (B.south - B.north) * s + 40;
  const line = (x1, z1, x2, z2) => `<line x1="${X(x1)}" y1="${Z(z1)}" x2="${X(x2)}" y2="${Z(z2)}" stroke="#7aa7d9" stroke-dasharray="4 4"/>`;
  const zs = sim.traffic.aisleZs, t = sim.traffic;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" font-family="sans-serif" font-size="12"><rect width="100%" height="100%" fill="#fff"/>` +
    `<rect x="20" y="20" width="${(W - 40).toFixed(0)}" height="${(H - 40).toFixed(0)}" fill="none" stroke="#333"/>` +
    sim.locs.filter((l) => l.level === 1).map((l) => box(l.sx, l.sz, l.sw, l.depth, l.cells.length ? "#d9dee6" : "#fff", l.id)).join("") +
    [t.lcX, t.ccX, t.rcX].map((x) => line(x, x === t.rcX ? t.rightAisleZs[0] : zs[0], x, x === t.rcX ? t.rightAisleZs.at(-1) : zs.at(-1))).join("") + zs.map((z) => line(t.lcX, z, t.ccX, z)).join("") + t.rightAisleZs.map((z) => line(t.ccX, z, t.rcX, z)).join("") +
    sim.anchors.packTables.slice(0, sim.packStationCount).map((k, i) => box(k.x, k.z, 1.6, 0.9, "#f3d9a4", "PK" + (i + 1))).join("") +
    `<circle cx="${X(sim.io.x)}" cy="${Z(sim.io.z)}" r="6" fill="#1b6e3c"><title>I/O</title></circle>` +
    sim.doorZs.map((z, i) => `<text x="${X(B.east) - 46}" y="${Z(z)}">Dock ${"ABC"[i]}</text>`).join("") + "</svg>\n";
}
module.exports = { compileLayout, normalizeLayout, geometryProblems, slottingCsv, planSvg, CAD, RANGE, UNSUPPORTED, isFace };
