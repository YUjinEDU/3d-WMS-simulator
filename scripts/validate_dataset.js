#!/usr/bin/env node
// Dataset findings + pipeline invariants for the two Picking_Wave.csv fields that
// scripts/convert_waves.py now keeps: the real `locations` per line and the `operator` per wave.
// Reads only data/waves.json, data/footwear.json and data/cad_layout.json (no dataset access, no deps).
// Usage: node scripts/validate_dataset.js [--perms 20] [--seed 7]
// Findings are documented in docs/sim/dataset-findings.md; numbers printed here are the source of truth.
const assert = require("node:assert/strict");
const W = require("../data/waves.json");
const F = require("../data/footwear.json");
const { buildHeadlessLayout } = require("../src/core/sim/layoutData");
const { planWaveRoute } = require("../src/core/footwear/routing");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional, falls back to data-only geometry */ }

const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i >= 0 ? Number(process.argv[i + 1]) : d; };
const PERMS = arg("perms", 20);
const SEED = arg("seed", 7);
const STRATEGIES = ["RANDOM", "CLASS-BASED", "DEDICATED", "HYBRID"];

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pct = (x, d = 1) => (100 * x).toFixed(d) + "%";
const quant = (arr, q) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
const dist5 = (a) => `min ${Math.min(...a)} / p25 ${quant(a, 0.25)} / median ${quant(a, 0.5)} / p75 ${quant(a, 0.75)} / max ${Math.max(...a)} (mean ${mean(a).toFixed(1)}, sd ${sd(a).toFixed(1)})`;

// ---------------------------------------------------------------- decode + invariants
const locById = new Map(F.locations.map((l) => [l.id, l]));
const lines = []; // { w, wave, pos, n, sku, loc, op, date }
let failures = 0;
const check = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`); } catch (e) { failures++; console.log(`  FAIL ${name}: ${e.message}`); }
};

console.log("== Pipeline invariants (data/waves.json vs data/footwear.json)");
check("wave layout: [waveId, date, skuIdx[], orders[], locOrd[], operatorRuns[]]", () => {
  assert.ok(Array.isArray(W.locs) && Array.isArray(W.skuLocs) && Array.isArray(W.operators), "missing locs/skuLocs/operators tables");
  assert.equal(W.skuLocs.length, W.skus.length);
  for (const w of W.waves) {
    assert.equal(w.length, 6, `wave ${w[0]} has ${w.length} fields`);
    assert.equal(typeof w[0], "string");
    assert.ok(Array.isArray(w[2]) && Array.isArray(w[3]) && Array.isArray(w[4]) && Array.isArray(w[5]));
    assert.equal(w[4].length, w[2].length, `wave ${w[0]}: locOrd not parallel to skuIdx`);
  }
});
const waveStart = [];
W.waves.forEach((w, wi) => {
  waveStart.push(lines.length);
  const ops = [];
  for (const [o, n] of w[5]) for (let k = 0; k < n; k++) ops.push(o);
  w[2].forEach((s, i) => {
    const li = W.skuLocs[s][w[4][i]];
    lines.push({ w: wi, pos: i, n: w[2].length, sku: s, loc: li === undefined ? undefined : W.locs[li], op: ops[i], date: w[1] });
  });
  w.ops = ops;
});
check("line counts unchanged: Σ|skuIdx| = pickLines = footwear.report.pickLines = Σdemand", () => {
  assert.equal(lines.length, W.pickLines);
  assert.equal(lines.length, F.report.pickLines);
  assert.equal(Object.values(W.demand).reduce((s, x) => s + x, 0), W.pickLines);
});
check("every line has a location (ordinal resolves through skuLocs into locs)", () => {
  const bad = lines.filter((l) => typeof l.loc !== "string" || !l.loc);
  assert.equal(bad.length, 0, `${bad.length} lines without location`);
});
check("operator present on every line (run lengths sum to the line count, index valid)", () => {
  for (const w of W.waves) assert.equal(w.ops.length, w[2].length, `wave ${w[0]}: runs sum ${w.ops.length} != ${w[2].length}`);
  const bad = lines.filter((l) => !(typeof W.operators[l.op] === "string" && W.operators[l.op].length));
  assert.equal(bad.length, 0, `${bad.length} lines without operator`);
});
const unmappedLines = lines.filter((l) => !locById.has(l.loc));
const unmappedLocs = new Map();
for (const l of unmappedLines) unmappedLocs.set(l.loc, (unmappedLocs.get(l.loc) || 0) + 1);
check("every location resolves to CAD coordinates or is counted as unmapped (= pickLines - Σ footwear picks)", () => {
  const perLoc = new Map();
  for (const l of lines) if (locById.has(l.loc)) perLoc.set(l.loc, (perLoc.get(l.loc) || 0) + 1);
  for (const loc of F.locations) assert.equal(perLoc.get(loc.id) || 0, loc.picks, `location ${loc.id}`);
  const sumPicks = F.locations.reduce((s, l) => s + l.picks, 0);
  assert.equal(unmappedLines.length, W.pickLines - sumPicks);
  assert.deepEqual([...unmappedLocs.keys()].sort(), [...F.report.pickLocationsWithoutCoordinates].sort());
  for (const l of lines) if (locById.has(l.loc)) assert.ok(Number.isFinite(locById.get(l.loc).x) && Number.isFinite(locById.get(l.loc).y));
});
console.log(`  lines ${lines.length}, waves ${W.waves.length}, distinct real locations ${W.locs.length} ` +
  `(${W.locs.length - unmappedLocs.size} with coordinates), operators ${W.operators.length}`);
console.log(`  unmapped lines ${unmappedLines.length} (${pct(unmappedLines.length / lines.length)}): ` +
  [...unmappedLocs].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", "));

// ---------------------------------------------------------------- (a) location vs strategy
console.log("\n== (a) Real line location vs the dataset's storage-strategy files");
const mapped = lines.filter((l) => locById.has(l.loc));
const cellsAt = {}; // strategy -> Map(loc -> Set(sku key)) and Set(ref)
for (const s of STRATEGIES) {
  const m = new Map(), r = new Map(), where = new Set();
  for (const [id, { cells }] of Object.entries(F.strategies[s])) {
    m.set(id, new Set(cells.map(([ri, size]) => F.refs[ri] + "|" + size)));
    r.set(id, new Set(cells.map(([ri]) => F.refs[ri])));
    for (const [ri, size] of cells) where.add(F.refs[ri] + "|" + size);
  }
  cellsAt[s] = { m, r, where };
}
const refOf = (k) => k.slice(0, k.indexOf("|"));
const hit = (s, l) => { const set = cellsAt[s].m.get(l.loc); return Boolean(set && set.has(W.skus[l.sku])); };
const shuffledLocs = shuffle(mapped.map((l) => l.loc));
console.log("  strategy     exact SKU@loc   (mapped lines)   ref@loc any size   SKU slotted anywhere   shuffled-location baseline");
const anyHit = new Array(mapped.length).fill(false);
for (const s of STRATEGIES) {
  let exact = 0, ref = 0, anywhere = 0, base = 0;
  mapped.forEach((l, i) => {
    const key = W.skus[l.sku];
    if (hit(s, l)) { exact++; anyHit[i] = true; }
    const rs = cellsAt[s].r.get(l.loc);
    if (rs && rs.has(refOf(key))) ref++;
    if (cellsAt[s].where.has(key)) anywhere++;
    const bs = cellsAt[s].m.get(shuffledLocs[i]);
    if (bs && bs.has(key)) base++;
  });
  console.log(`  ${s.padEnd(12)} ${pct(exact / lines.length).padStart(8)} of all ${pct(exact / mapped.length).padStart(8)}       ` +
    `${pct(ref / mapped.length).padStart(8)}           ${pct(anywhere / mapped.length).padStart(8)}               ${pct(base / mapped.length, 2).padStart(8)}`);
}
console.log(`  union (line matches at least one strategy): ${pct(anyHit.filter(Boolean).length / mapped.length)} of mapped lines`);
const byMonth = new Map();
for (const l of mapped) {
  const m = l.date.slice(0, 7);
  if (!byMonth.has(m)) byMonth.set(m, { n: 0, h: Object.fromEntries(STRATEGIES.map((s) => [s, 0])) });
  const e = byMonth.get(m); e.n++;
  for (const s of STRATEGIES) if (hit(s, l)) e.h[s]++;
}
console.log("  exact match by month (mapped lines):  month    lines   " + STRATEGIES.map((s) => s.slice(0, 6).padStart(7)).join(""));
for (const [m, e] of [...byMonth].sort()) {
  console.log(`  ${"".padEnd(38)}${m} ${String(e.n).padStart(7)}   ` + STRATEGIES.map((s) => pct(e.h[s] / e.n).padStart(7)).join(""));
}
const skusPerLoc = new Map();
for (const l of mapped) { if (!skusPerLoc.has(l.loc)) skusPerLoc.set(l.loc, new Set()); skusPerLoc.get(l.loc).add(l.sku); }
const spl = [...skusPerLoc.values()].map((s) => s.size);
console.log(`  distinct SKUs picked per real location (18 cells per location): ${dist5(spl)}; ` +
  `${spl.filter((n) => n > 18).length} of ${spl.length} locations exceed 18`);
const locsPerSku = W.skuLocs.map((a) => a.length);
console.log(`  distinct real locations per SKU: ${dist5(locsPerSku)}`);
const byLevel = [0, 0, 0, 0];
for (const l of mapped) byLevel[locById.get(l.loc).level - 1]++;
console.log(`  mapped lines by rack level: ` + byLevel.map((n, i) => `L${i + 1} ${pct(n / mapped.length)}`).join(", ") +
  "  (the sim picks only from L1-L2 pick faces)");

// ---------------------------------------------------------------- (b) row order as a pick sequence
console.log("\n== (b) Is the row order within a wave a plausible pick sequence?");
const layout = buildHeadlessLayout(F, "RANDOM", cad);
const geo = new Map(layout.locs.map((l) => [l.id, l]));
const sp = layout.supportPoints;
const corr = ["LC-", "CC-", "RC-"].map((p) => layout.T.x(sp.find((q) => q.label.startsWith(p)).x));
const pt = (id) => { const l = geo.get(id); return { x: l.sx, z: layout.T.z(l.aisleY) }; };
// Shortest walk on the aisle graph: horizontal picking aisles joined by the LC/CC/RC cross-aisles.
const d = (a, b) => (Math.abs(a.z - b.z) < 1e-6 ? Math.abs(a.x - b.x)
  : Math.min(...corr.map((cx) => Math.abs(a.x - cx) + Math.abs(a.z - b.z) + Math.abs(b.x - cx))));
const tour = (pts) => { let s = 0, p = layout.io; for (const q of pts) { s += d(p, q); p = q; } return s + d(p, layout.io); };
const agg = { file: 0, router: 0, routerPoly: 0, random: 0, asc: 0 };
let used = 0, fileLeRouter = 0, fileLtRandomMean = 0, revisitWaves = 0, multiWaves = 0;
const pctls = [], ratios = [];
const rcPos = { first: 0, last: 0, middle: 0, only: 0 };
// Pairwise precedence: if the file were sorted by one fixed per-location sequence number (a static WMS
// pick path), every pair of locations would always appear in the same relative order across waves.
const pairs = { file: new Map(), router: new Map(), random: new Map() };
const addPairs = (map, order) => {
  for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
    const [a, b] = [order[i], order[j]], k = a < b ? a + "|" + b : b + "|" + a;
    if (!map.has(k)) map.set(k, [0, 0]);
    map.get(k)[a < b ? 0 : 1]++;
  }
};
const kendall = (a, b) => { // tau between two orderings of the same items
  const pos = new Map(b.map((x, i) => [x, i])); let c = 0, n = 0;
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) { n++; c += pos.get(a[i]) < pos.get(a[j]) ? 1 : -1; }
  return c / n;
};
const taus = { file: [], random: [] };
const consistency = (map) => {
  let maj = 0, tot = 0, seen2 = 0, clean = 0;
  for (const [x, y] of map.values()) { if (x + y < 2) continue; seen2++; maj += Math.max(x, y); tot += x + y; if (!x || !y) clean++; }
  return `${pct(maj / tot)} of pair observations in the majority direction, ${pct(clean / seen2)} of ${seen2} repeated pairs never flip`;
};
W.waves.forEach((w, wi) => {
  const wl = lines.slice(waveStart[wi], waveStart[wi] + w[2].length); // lines are in wave row order
  for (const l of wl) if (l.loc === "RC-01") {
    if (l.n === 1) rcPos.only++; else if (l.pos === 0) rcPos.first++; else if (l.pos === l.n - 1) rcPos.last++; else rcPos.middle++;
  }
  const seq = wl.filter((l) => geo.has(l.loc)).map((l) => l.loc);
  const distinct = [...new Set(seq)];
  if (distinct.length < 2) return;
  multiWaves++;
  const runs = seq.filter((x, i) => i === 0 || seq[i - 1] !== x).length;
  if (runs > distinct.length) revisitWaves++;
  if (distinct.length < 4) return;
  used++;
  const file = tour(distinct.map(pt)); // first-visit order: a lower bound for walking the raw rows
  const stops = distinct.map((id) => { const loc = geo.get(id); return { loc, slot: { x: loc.sx, y: 1 } }; });
  const route = planWaveRoute(stops, sp, layout.T, layout.io, null);
  const router = tour(route.orderedStops.map((s) => pt(s.loc.id)));
  let rsum = 0, shorter = 0;
  for (let k = 0; k < PERMS; k++) { const r = tour(shuffle([...distinct]).map(pt)); rsum += r; if (r < file - 1e-9) shorter++; }
  const rnd = rsum / PERMS;
  const rOrder = route.orderedStops.map((s) => s.loc.id);
  taus.file.push(Math.abs(kendall(distinct, rOrder))); taus.random.push(Math.abs(kendall(shuffle([...distinct]), rOrder)));
  addPairs(pairs.file, distinct); addPairs(pairs.router, route.orderedStops.map((s) => s.loc.id)); addPairs(pairs.random, shuffle([...distinct]));
  agg.file += file; agg.router += router; agg.routerPoly += route.totalDistance; agg.random += rnd;
  agg.asc += tour([...distinct].sort().map(pt));
  if (file <= router + 1e-6) fileLeRouter++;
  if (file < rnd) fileLtRandomMean++;
  pctls.push(shorter / PERMS); ratios.push(file / router);
});
console.log(`  waves with >= 4 distinct mapped stops: ${used} of ${W.waves.length} (unmapped stops dropped from every ordering; ` +
  `repeated rows of one location collapsed to its first visit)`);
console.log(`  total tour length, I/O (CC-08) -> stops -> I/O, same aisle-graph metric for every ordering:`);
console.log(`    router (planWaveRoute order)   ${(agg.router / 1000).toFixed(1)} km   = 1.000`);
console.log(`    file row order                 ${(agg.file / 1000).toFixed(1)} km   = ${(agg.file / agg.router).toFixed(3)} x router`);
console.log(`    random order (mean of ${PERMS})      ${(agg.random / 1000).toFixed(1)} km   = ${(agg.random / agg.router).toFixed(3)} x router`);
console.log(`    sorted by location code        ${(agg.asc / 1000).toFixed(1)} km   = ${(agg.asc / agg.router).toFixed(3)} x router (a closed tour; descending is identical)`);
console.log(`    (router's own polyline ${(agg.routerPoly / 1000).toFixed(1)} km: the metric reproduces it, so the comparison is like for like)`);
console.log(`  normalised score (random - file) / (random - router): ${((agg.random - agg.file) / (agg.random - agg.router)).toFixed(3)} ` +
  `(0 = no better than random, 1 = as good as the router)`);
console.log(`  per wave: file/router ratio ${dist5(ratios.map((r) => +r.toFixed(2)))}`);
console.log(`  per wave: file <= router in ${pct(fileLeRouter / used)}, file < random mean in ${pct(fileLtRandomMean / used)}, ` +
  `median share of random orders shorter than file ${pct(quant(pctls, 0.5))} (0% = file beats every random order)`);
console.log(`  precedence consistency across waves: file ${consistency(pairs.file)}`);
console.log(`                                       router ${consistency(pairs.router)}`);
console.log(`                                       random ${consistency(pairs.random)}`);
console.log(`  |Kendall tau| vs router order per wave (1 = same or exactly reversed sequence): file mean ${mean(taus.file).toFixed(2)}, ` +
  `median ${quant(taus.file, 0.5).toFixed(2)}, >= 0.8 in ${pct(taus.file.filter((t) => t >= 0.8).length / taus.file.length)}; ` +
  `random mean ${mean(taus.random).toFixed(2)}, >= 0.8 in ${pct(taus.random.filter((t) => t >= 0.8).length / taus.random.length)}`);
console.log(`  waves revisiting a location after leaving it: ${revisitWaves} of ${multiWaves} multi-location waves (${pct(revisitWaves / multiWaves)})`);
console.log(`  RC-01 lines by row position: first ${rcPos.first}, last ${rcPos.last}, middle ${rcPos.middle}, single-line wave ${rcPos.only}`);

// ---------------------------------------------------------------- (c) operators
console.log("\n== (c) Operators");
const opsPerWave = new Map();
for (const w of W.waves) { const k = new Set(w.ops).size; opsPerWave.set(k, (opsPerWave.get(k) || 0) + 1); }
console.log(`  distinct operators: ${W.operators.length}; operators per wave: ` +
  [...opsPerWave].sort().map(([k, n]) => `${k} -> ${n} waves`).join(", "));
const day = new Map(); // date -> Map(op -> {lines, waves:Set})
for (const l of lines) {
  const dkey = l.date.slice(0, 10);
  if (!day.has(dkey)) day.set(dkey, new Map());
  const m = day.get(dkey);
  if (!m.has(l.op)) m.set(l.op, { lines: 0, waves: new Set() });
  const e = m.get(l.op); e.lines++; e.waves.add(l.w);
}
const opsPerDay = [...day.values()].map((m) => m.size);
const effPerDay = [...day.values()].map((m) => {
  const tot = [...m.values()].reduce((s, e) => s + e.lines, 0);
  return +(1 / [...m.values()].reduce((s, e) => s + (e.lines / tot) ** 2, 0)).toFixed(1);
});
const linesPerDay = [...day.values()].map((m) => [...m.values()].reduce((s, e) => s + e.lines, 0));
const opDay = [...day.values()].flatMap((m) => [...m.values()]);
console.log(`  days (order creationDate, one per wave): ${day.size}`);
console.log(`  operators per day: ${dist5(opsPerDay)}`);
console.log(`  effective operators per day (1/HHI of line share): ${dist5(effPerDay)}`);
console.log(`  lines per day: ${dist5(linesPerDay)}`);
console.log(`  lines per operator-day: ${dist5(opDay.map((e) => e.lines))}; CV ${(sd(opDay.map((e) => e.lines)) / mean(opDay.map((e) => e.lines))).toFixed(2)}`);
const CEIL = 8 * 85; // one 8 h shift at the top of the 60-85 lines/h range in parameters.js
const over = opDay.filter((e) => e.lines > CEIL);
console.log(`  operator-days above one shift's ceiling (${CEIL} lines = 8 h x 85 lines/h): ${over.length} of ${opDay.length}, ` +
  `holding ${pct(over.reduce((s, e) => s + e.lines, 0) / lines.length)} of all lines -> creation day is not always the pick day`);
console.log(`  waves per operator-day: ${dist5(opDay.map((e) => e.waves.size))}`);
const perOp = W.operators.map((name, o) => {
  const ds = [...day.values()].map((m) => m.get(o)).filter(Boolean);
  return { name, days: ds.length, lines: ds.reduce((s, e) => s + e.lines, 0) };
});
console.log("  per operator: name  days  lines  lines/day");
for (const p of perOp) console.log(`    ${p.name.padEnd(12)} ${String(p.days).padStart(4)} ${String(p.lines).padStart(6)} ${(p.lines / p.days).toFixed(0).padStart(6)}`);
const lpd = perOp.filter((p) => p.days >= 20).map((p) => p.lines / p.days);
console.log(`  operators active >= 20 days: ${lpd.length}; their mean lines/day ${dist5(lpd.map((x) => Math.round(x)))}, ` +
  `CV ${(sd(lpd) / mean(lpd)).toFixed(2)} (workload dispersion, NOT speed: hours worked are unknown)`);
const minutes = new Map();
for (const w of W.waves) minutes.set(w[1], (minutes.get(w[1]) || 0) + 1);
const perDayMinutes = new Map();
for (const t of minutes.keys()) perDayMinutes.set(t.slice(0, 10), (perDayMinutes.get(t.slice(0, 10)) || 0) + 1);
console.log(`  time fields: Customer_Order.creationDate only (minute resolution, one value per wave); ` +
  `${minutes.size} distinct timestamps for ${W.waves.length} waves, ${dist5([...perDayMinutes.values()])} distinct minutes per day`);

console.log(`\n== RESULT: ${failures ? failures + " invariant(s) FAILED" : "all invariants hold"}`);
process.exit(failures ? 1 : 0);
