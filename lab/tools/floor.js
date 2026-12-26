"use strict";
// P25 and slotting: build and check a layout; find which SKUs are ordered together and try moving them.
const { freeze, TRIAL_SCHEMA, sha } = require("../lib/spec");
const { World } = require("../lib/engine");
const { slottingCsv, planSvg, isFace } = require("../lib/layout");
const { runTrials } = require("../lib/trials");
const { compare, verdict } = require("../lib/compare");
const { patch, runArms, finish, oneSeed, SEEDS } = require("../lib/experiment");
const { round } = require("../lib/stats");
const store = require("../lib/store");

const layoutTool = {
  name: "layout", description: "Build a layout from parameters, test that the simulator can really run it, and write its plan (SVG), its slotting (CSV, editable and readable again) and its settings (JSON).",
  schema: { type: "object", additionalProperties: false, properties: { layout: TRIAL_SCHEMA.properties.layout, strategy: TRIAL_SCHEMA.properties.strategy, seeds: SEEDS } },
  async run({ layout = {}, strategy, seeds = [1, 2] }, ctx) {
    const base = { layout, ...(strategy && { strategy }) }, frozen = freeze(base, ctx.baseDir);
    let world;
    try { world = new World(frozen.job, frozen.inputs); } catch (e) { return { supported: false, reason: e.message }; }
    const { sim, refs, layoutReport } = world, folder = "layout-" + sha(JSON.stringify(frozen.job.layout) + frozen.job.strategy).slice(0, 10), file = (name, text) => store.save(store.at("layouts", folder, name), text);
    const files = { plan: file("plan.svg", planSvg(sim)), slotting: file("slotting.csv", slottingCsv(sim, refs)), settings: file("trial.json", JSON.stringify({ ...base, layout: { ...layout, ...(layout.slotting && { slotting: "slotting.csv", swaps: [], cellSwaps: [], empty: [] }) } }, null, 2)) };
    const trials = seeds.map((seed) => freeze({ ...base, seed, hours: 1, pickers: 6 }, ctx.baseDir)), { version, records } = await runTrials(trials, ctx);
    const problems = records.flatMap((r, i) => (r.status === "error" ? [`seed ${seeds[i]}: ${r.error}`] : [...(r.status === "stuck" ? [`seed ${seeds[i]}: workers got stuck`] : []), ...(r.ledgerClosure ? [`seed ${seeds[i]}: ${r.ledgerClosure} pairs unaccounted for`] : []), ...(r.metrics.pickedLines ? [] : [`seed ${seeds[i]}: nothing was picked`])]));
    return finish("layout", { layout, strategy, seeds }, { supported: !problems.length, problems, ...layoutReport,
      size: { rackAreaM: [round(sim.traffic.rcX - sim.traffic.lcX, 1), round(Math.max(...sim.traffic.aisleZs) - Math.min(...sim.traffic.aisleZs), 1)], hallM: [round(sim.bounds.east - sim.bounds.west, 1), round(sim.bounds.south - sim.bounds.north, 1)], aislesWest: sim.traffic.aisleZs.length, aislesEast: sim.traffic.rightAisleZs.length },
      tested: "One simulated hour per seed with 6 pickers and 2 reach trucks: aisle locks consistent every minute, nobody stuck for 10 min at the end, every pair accounted for. This is not proof for every load.",
      files, next: "Edit slotting.csv (columns location and sku) and pass it back as layout.slotting; use the layout in any trial as trial.layout." }, records, version);
  },
};

// How often two SKUs share an order, against how often they would by chance.
function pairs(orders, minTogether) {
  const count = new Map(), both = new Map();
  for (const lines of orders) {
    const skus = [...new Set(lines)].sort();
    for (const s of skus) count.set(s, (count.get(s) || 0) + 1);
    if (skus.length <= 60) for (let i = 0; i < skus.length; i++) for (let j = i + 1; j < skus.length; j++) { const k = skus[i] + "\0" + skus[j]; both.set(k, (both.get(k) || 0) + 1); }
  }
  const list = [...both].filter(([, n]) => n >= minTogether).map(([k, n]) => { const [a, b] = k.split("\0"); return { a, b, together: n, lift: round((n * orders.length) / (count.get(a) * count.get(b))) }; })
    .sort((x, y) => y.together - x.together || y.lift - x.lift || (x.a + x.b < y.a + y.b ? -1 : 1));
  return { count, list };
}
function ordersOf(world) {
  const orders = new Map();
  for (const [, , idx, groups] of world.orders.waves) { let i = 0; for (const [id, n] of groups) { if (!orders.has(id)) orders.set(id, []); orders.get(id).push(...idx.slice(i, i += n).map((s) => world.orders.skus[s])); } }
  return [...orders.values()];
}

// Move the pick cells of the chosen SKUs, in this order, into the given cells; what stood there takes the vacated cells.
function swapsFor(world, skus, places) {
  const key = ([r, size]) => `${world.refs[r]}|${size}`, now = new Map(), where = new Map(), out = [];
  for (const l of world.sim.locs) if (isFace(l)) l.cells.forEach((c, i) => { const at = `${l.id}\0${i}`; now.set(at, key(c)); if (!where.has(key(c))) where.set(key(c), new Set()); where.get(key(c)).add(at); });
  let p = 0;
  for (const sku of skus) for (let left = where.get(sku).size; left && p < places.length; left--) {
    const to = places[p++];
    if (now.get(to) === sku) { where.get(sku).delete(to); continue; }
    const from = [...where.get(sku)][0], other = now.get(to), [a, i] = from.split("\0"), [b, j] = to.split("\0");
    out.push([a, +i, b, +j]);
    now.set(to, sku); now.set(from, other);
    where.get(sku).delete(from); // placed cells leave the set, so they are not moved again
    where.get(other).delete(to); where.get(other).add(from);
  }
  return out;
}

const affinity = {
  name: "affinity", description: "Which SKUs are ordered together. Then re-slot the busiest ones near I/O, learned from the earlier waves only, and simulate old and new slotting on the later waves.",
  schema: { type: "object", additionalProperties: false, properties: { name: { type: "string" }, trial: TRIAL_SCHEMA, seeds: SEEDS, top: { type: "integer", minimum: 2, maximum: 200, description: "How many busy SKUs to move (40)" },
    minTogether: { type: "integer", minimum: 2, maximum: 1000, description: "Fewest shared orders for a pair to count (3)" }, learnShare: { type: "number", minimum: 0.2, maximum: 0.8, description: "Part of the waves to learn from (0.5)" }, simulate: { type: "boolean", description: "false: analysis only (true)" } } },
  async run(input, ctx) {
    const { seeds = [1, 2, 3], top = 40, minTogether = 3, learnShare = 0.5, simulate = true } = input, trial = patch({ orders: {} }, oneSeed(input.trial));
    if (trial.orders.day) throw Error("affinity learns on earlier waves and tests on later ones; a single day cannot be split. Use orders.from and orders.count");
    if (!trial.orders.file && !trial.orders.count) trial.orders = { ...trial.orders, count: 200 };
    if (trial.layout?.cellSwaps) throw Error("give a layout without cellSwaps; this tool makes them");
    const { job, inputs } = freeze(trial, ctx.baseDir), whole = new World(job, inputs), total = whole.orders.waves.length, learn = Math.floor(total * learnShare), first = trial.orders.from ?? 0;
    if (learn < 2 || total - learn < 1) throw Error(`${total} waves are too few to learn from one part and test on another`);
    const world = new World({ ...job, orders: { ...job.orders, from: first, count: learn } }, inputs), orders = ordersOf(world), { count, list } = pairs(orders, minTogether);
    const { sim } = world, stocked = world.warehouse.face, partners = new Map();
    for (const { a, b, together } of list) { for (const [x, y] of [[a, b], [b, a]]) { if (!partners.has(x)) partners.set(x, new Map()); partners.get(x).set(y, together); } }
    // Busiest first, then always the one most often ordered with those already placed.
    const rest = new Set([...count].filter(([s]) => stocked.has(s)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, top).map(([s]) => s)), chain = [];
    while (rest.size) {
      const pull = (s) => chain.slice(-5).reduce((n, c) => n + (partners.get(s)?.get(c) || 0), 0);
      let best = null, score = -1;
      for (const s of rest) if (pull(s) > score) { best = s; score = pull(s); }
      chain.push(best); rest.delete(best);
    }
    const far = (l) => Math.abs(l.sx - sim.io.x) + Math.abs(sim.T.z(l.aisleY) - sim.io.z), near = sim.locs.filter((l) => isFace(l) && l.cells.length).sort((a, b) => far(a) - far(b) || (a.id < b.id ? -1 : 1));
    const cells = (locs) => locs.flatMap((l) => l.cells.map((_, i) => `${l.id}\0${i}`)), byAisle = new Map();
    for (const l of near) { const id = sim.traffic.aisleIdAt(l.sx, sim.T.z(l.aisleY)); if (!byAisle.has(id)) byAisle.set(id, []); byAisle.get(id).push(l); }
    const aisles = [...byAisle.values()].slice(0, 6), spreadOut = Array.from({ length: Math.max(...aisles.map((a) => a.length)) }, (_, i) => aisles.map((a) => a[i]).filter(Boolean)).flat();
    const plans = [["nearest places", cells(near)], ["spread over the 6 nearest aisles", cells(spreadOut)]].map(([name, places]) => ({ name, cellSwaps: swapsFor(world, chain, places) }));
    const answer = { learnedFrom: { waves: learn, orders: orders.length }, pairs: list.slice(0, 20), pairsFound: list.length, moved: chain, plans: plans.map((p) => ({ name: p.name, cellSwaps: p.cellSwaps.length })) };
    if (!simulate) return answer;
    const later = patch(trial, { orders: { from: first + learn, count: total - learn } });
    const { version, records, arms } = await runArms([{ name: "current slotting", trial: later }, ...plans.map((p) => ({ name: p.name, trial: patch(later, { layout: { cellSwaps: p.cellSwaps } }) }))], seeds, ctx), rows = compare(arms, seeds);
    const files = plans.map((p, i) => store.save(store.at("layouts", `affinity-${sha(JSON.stringify(p)).slice(0, 10)}.json`), JSON.stringify({ name: p.name, layout: { ...trial.layout, cellSwaps: plans[i].cellSwaps } }, null, 1)));
    return finish("affinity", input, { ...answer, testedOn: { waves: total - learn, note: "waves the slotting was not learned from" }, settings: rows,
      reading: rows.slice(1).map((r) => `${r.name}: walking per line ${verdict(r.metrics.plannedMetresPerLine?.change)}, lines per picker hour ${verdict(r.metrics.linesPerPickerHour?.change)}, waiting ${verdict(r.metrics.waitPct?.change)}`), files,
      limits: ["The work of moving stock is not simulated or counted.", "Starting stock is refilled by the model per cell, so stock levels differ slightly between slottings."] }, records, version);
  },
};
module.exports = [layoutTool, affinity];
module.exports.pairs = pairs;
module.exports.swapsFor = swapsFor;
