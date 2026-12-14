// Dataset -> WMS master data. Pure and deterministic; shared by LocalWms, SentryWms and scripts/sentry.
//
// Data honesty:
// - Opening stock is SYNTHETIC (src/core/footwear/inventory.js). Its seed is the sim's stock seed
//   (config.stockSeed, defaulting to the run seed, 9173 by default); buildSeed takes opts.stockSeed or opts.seed.
// - Order -> SKU lines are SYNTHETIC. The dataset gives each wave a list of pick lines and a list of
//   [Customer_Order, quantity] pairs but does not link them. We assign lines to orders in sequence,
//   the same rule WarehouseSim uses (it calls expandWaveOrders); leftover lines go to a pseudo order "W<wave>".
// - pick_sequence is a static serpentine walk (aisle by aisle, alternating direction). The sim's own
//   route is optimised per wave, so Sentry's walk order is an approximation of it.

const { createInventory } = require("../../footwear/inventory");
const { buildDefaultParams, stockSeedOf } = require("../parameters");
const { stockMap, splitStockKey } = require("./WmsAdapter");

const RESERVE_SEQUENCE_OFFSET = 1000000; // levels 3-4 are Pickable in Sentry but walked last
const STAGING_BINS = Object.freeze([
  { id: "STG-IN-01", binType: "Staging", zone: "INB", zoneType: "RECEIVING", pickSequence: 0 },
  { id: "PACK-01", binType: "Staging", zone: "PACK", zoneType: "STAGING", pickSequence: 0 },
]);

// "REF|size" <-> Sentry SKU "REF-size" (no "|" so the SKU is URL- and CSV-safe).
const toSentrySku = (key) => key.replace("|", "-");
function fromSentrySku(sku) {
  const i = sku.lastIndexOf("-");
  return i < 0 ? sku : sku.slice(0, i) + "|" + sku.slice(i + 1);
}

// GS1 prefix 2 = restricted circulation (in-house) numbers: 2 + 10-digit index + check digit.
function upcFor(index) {
  const body = "2" + String(index + 1).padStart(10, "0");
  let sum = 0;
  for (let i = 0; i < 11; i++) sum += Number(body[i]) * (i % 2 === 0 ? 3 : 1);
  return body + ((10 - (sum % 10)) % 10);
}

function orderKey(waveId, orderId) { return `${waveId}/${orderId}`; }
function soNumber(key) { return "SO-" + key.replace("/", "-"); }

// Static walk: nearest LC aisle, serpentine by x, then level and slot. Faces first, reserve last.
function buildLocations(footwear) {
  const aisleYs = footwear.supportPoints.filter((p) => p.label.startsWith("LC")).map((p) => p.y).sort((a, b) => a - b);
  const aisleOf = (y) => aisleYs.reduce((best, ay, i) => (Math.abs(ay - y) < Math.abs(aisleYs[best] - y) ? i : best), 0);
  const ranked = footwear.locations.map((l) => ({ l, aisle: aisleOf(l.y) })).sort((a, b) => {
    if (a.aisle !== b.aisle) return a.aisle - b.aisle;
    const dir = a.aisle % 2 === 0 ? 1 : -1;
    if (a.l.x !== b.l.x) return dir * (a.l.x - b.l.x);
    if (a.l.level !== b.l.level) return a.l.level - b.l.level;
    if (a.l.slot !== b.l.slot) return a.l.slot - b.l.slot;
    return a.l.id < b.l.id ? -1 : 1;
  });
  let face = 0, reserve = 0;
  const out = ranked.map(({ l }) => {
    const isReserve = l.level > 2;
    return {
      id: l.id,
      binType: "Pickable",
      zone: isReserve ? "RSV" : l.zone,
      zoneType: "STORAGE",
      level: l.level,
      aisle: l.zone,
      row: Number(l.bay) || 0,
      reserve: isReserve,
      // unique per bin so Sentry's ORDER BY pick_sequence is deterministic
      pickSequence: isReserve ? RESERVE_SEQUENCE_OFFSET + 10 * ++reserve : 10 * ++face,
    };
  });
  return [...STAGING_BINS.map((b) => ({ ...b })), ...out];
}

function locsWithCells(footwear, strategy) {
  const cells = footwear.strategies[strategy];
  if (!cells) throw Error("Unknown strategy " + strategy);
  return footwear.locations.filter((l) => cells[l.id]).map((l) => ({ ...l, cells: cells[l.id].cells }));
}

// Physical (true) stock per (bin, sku) from an inventory.js state.
function stockFromInventory(state) {
  const rows = [];
  for (const [locId, cells] of state.locations) for (const c of cells) rows.push({ bin: locId, sku: c.key, qty: c.qty });
  return [...stockMap(rows)].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, qty]) => ({ ...splitStockKey(k), qty }));
}

// Per-line order ids for a wave (sequential assignment, see header).
function expandWaveOrders(wave) {
  const [waveId, , skuIdx, groups] = wave;
  const ids = [];
  for (const [oid, qty] of groups || []) for (let i = 0; i < qty && ids.length < skuIdx.length; i++) ids.push(String(oid));
  while (ids.length < skuIdx.length) ids.push("W" + waveId);
  return ids;
}

function ordersForWaves(waves, skus, waveList) {
  const orders = [];
  for (const wave of waveList) {
    const ids = expandWaveOrders(wave);
    const byOrder = new Map();
    wave[2].forEach((idx, i) => {
      const key = orderKey(wave[0], ids[i]);
      if (!byOrder.has(key)) byOrder.set(key, new Map());
      const lines = byOrder.get(key);
      lines.set(skus[idx], (lines.get(skus[idx]) || 0) + 1);
    });
    for (const [key, lines] of byOrder) {
      orders.push({ orderId: key, waveId: String(wave[0]), soNumber: soNumber(key), lines: [...lines].map(([sku, qty]) => ({ sku, qty })) });
    }
  }
  return orders;
}

/**
 * Full seed payload for WmsAdapter.seed.
 * @param {object} footwear data/footwear.json
 * @param {object} wavesData data/waves.json
 * @param {{strategy?: string, waveFrom?: number, waveCount?: number, date?: string, seed?: number, stockSeed?: number}} opts
 */
function buildSeed(footwear, wavesData, opts = {}) {
  const strategy = opts.strategy || "RANDOM";
  // Same rule as WarehouseSim.reset(): stockSeed, else the run seed, else the sim's default run seed.
  const invSeed = stockSeedOf({ seed: opts.seed !== undefined ? opts.seed : buildDefaultParams().seed, stockSeed: opts.stockSeed });
  const locs = locsWithCells(footwear, strategy);
  const state = createInventory(locs, footwear.refs, wavesData.demand, invSeed);
  const keys = [...wavesData.skus];
  const known = new Set(keys);
  const extra = new Set();
  for (const l of locs) for (const [r, size] of l.cells) {
    const k = footwear.refs[r] + "|" + size;
    if (!known.has(k)) extra.add(k);
  }
  keys.push(...[...extra].sort());
  const skuRows = keys.map((key, i) => ({ sku: key, upc: upcFor(i), name: `Footwear ${key.replace("|", " size ")} (synthetic item)` }));
  let waveList = wavesData.waves;
  if (opts.date) waveList = waveList.filter((w) => w[1] && w[1].startsWith(opts.date));
  const from = opts.waveFrom || 0;
  waveList = waveList.slice(from, opts.waveCount !== undefined ? from + opts.waveCount : undefined);
  return {
    meta: {
      strategy,
      inventorySeed: invSeed,
      synthetic: "Opening stock and order-to-SKU lines are synthetic simulator assumptions, not dataset facts.",
      source: footwear.source,
    },
    locations: buildLocations(footwear),
    skus: skuRows,
    orders: ordersForWaves(wavesData.waves, wavesData.skus, waveList),
    initialStock: stockFromInventory(state),
    inventoryState: state,
  };
}

module.exports = {
  RESERVE_SEQUENCE_OFFSET,
  STAGING_BINS,
  toSentrySku,
  fromSentrySku,
  upcFor,
  orderKey,
  soNumber,
  buildLocations,
  locsWithCells,
  stockFromInventory,
  expandWaveOrders,
  ordersForWaves,
  buildSeed,
};
