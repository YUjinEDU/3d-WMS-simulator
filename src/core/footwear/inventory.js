// Quantities are synthetic. Input cells are [reference index, size], never quantities.
// One pair per small carton, six per reserve case, allocated across 18 SKU cells.
// Capacity defaults are the CAD rack elevation (layout.js PICK_CAPACITY / CASE_CAPACITY): 36 small
// boxes per pick location (2 per cell) and 28 cases per reserve face (2 for cells 0-9, 1 for 10-17).
const RECEIPT_BATCH_SIZE = 6;
const MAX_TASKS_PER_TRIP = 4;

// enough (stockRule "enough"): Map SKU key -> pairs the run's orders need. Then the first pick face of each ordered SKU
// holds exactly that many (its capacity raised if needed), every other cell is empty, and nothing is ever replenished
// or received: the orders are the whole story. Without it, the synthetic fill below.
function createInventory(locs, refs, demand, seed = 9173, { pickCapacity = 36, caseCapacity = 28, enough = null } = {}) {
  seed = (seed >>> 0) || 1; // same normalisation as the run streams (changes seed 0 only)
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const sku = new Map(), locations = new Map();
  const levels = Array.from({ length: 4 }, () => ({ qty: 0, max: 0 }));
  const kpi = {
    picked: 0,
    filled: 0,
    short: 0,
    shortWaitingReplenish: 0,
    shortStockout: 0,
    shortNoPickFace: 0,
    shortUnslotted: 0,
    replenishments: 0,
    forkliftTrips: 0,
    replenishedPairs: 0,
    receipts: 0,
    received: 0,
    receivedToFace: 0,
  };
  const facePerCell = Math.max(1, Math.floor(pickCapacity / 18));
  const baseCases = Math.floor(caseCapacity / 18);
  const extraCases = caseCapacity % 18;
  for (const loc of locs) {
    const reserve = loc.level > 2;
    const cells = loc.cells.map(([r, size], index) => {
      const key = refs[r] + "|" + size;
      const max = reserve ? (baseCases + (index < extraCases ? 1 : 0)) * 6 : facePerCell;
      const heat = Math.min(1, Math.log1p(demand[key] || 0) / 7);
      const fill = 0.15 + heat * 0.45 + random() * 0.55;
      const qty = Math.min(max, Math.floor(fill * (reserve ? max / 6 + 1 : max + 1)) * (reserve ? 6 : 1));
      const cell = { key, index, loc, max, qty, initial: qty };
      if (!sku.has(key)) sku.set(key, { face: [], reserve: [] });
      sku.get(key)[reserve ? "reserve" : "face"].push(cell);
      const level = levels[loc.level - 1];
      level.max += max;
      level.qty += qty;
      return cell;
    });
    locations.set(loc.id, cells);
  }
  const state = { sku, locations, levels, kpi, pickCapacity, caseCapacity, enough: undefined };
  if (enough) stockForOrders(state, enough);
  return state;
}

function stockForOrders(state, need) {
  for (const cells of state.locations.values()) for (const c of cells) {
    state.levels[c.loc.level - 1].qty -= c.qty;
    c.qty = 0;
    c.initial = 0;
  }
  for (const [key, pairs] of need) {
    const cell = state.sku.get(key)?.face[0];
    if (!cell) continue; // no pick face: those lines stay short, as without the rule
    const level = state.levels[cell.loc.level - 1];
    level.max += Math.max(0, pairs - cell.max);
    cell.max = Math.max(cell.max, pairs);
    cell.qty = cell.initial = pairs;
    level.qty += pairs;
  }
  state.enough = true;
}

function change(state, cell, delta) {
  if (cell.qty + delta < 0 || cell.qty + delta > cell.max) throw Error("Invalid synthetic quantity");
  cell.qty += delta;
  state.levels[cell.loc.level - 1].qty += delta;
}

function totals(cells) {
  return cells.reduce((sum, c) => {
    sum.qty += c.qty;
    sum.max += c.max;
    return sum;
  }, { qty: 0, max: 0 });
}

function chooseFace(state, key) {
  const group = state.sku.get(key);
  return group && group.face.find((c) => c.qty > 0);
}

// Compute SKU demand across a window of released waves (current + next wave).
function skuDemandAhead(waves, skus, fromWave, lookahead = 2) {
  const map = new Map();
  const end = Math.min(waves.length, fromWave + lookahead);
  for (let w = fromWave; w < end; w++) {
    for (const skuIdx of waves[w][2]) {
      const k = skus[skuIdx];
      map.set(k, (map.get(k) || 0) + 1);
    }
  }
  return map;
}

// SKU-level demand-driven replenishment policy:
// Replenish ONLY when total SKU pick-face stock hits 0, OR when it cannot cover
// remaining known demand of the current/next released waves.
// Never send a forklift while pick-face stock still covers known demand.
function needsReplenishment(state, key, knownDemand = 0) {
  if (state.enough) return false;
  const group = state.sku.get(key);
  if (!group || !group.face.length || !group.reserve.length) return false;
  const face = totals(group.face);
  if (face.qty >= face.max) return false;
  return face.qty === 0 || knownDemand > face.qty;
}

// Build a SKU-level replenishment task bringing 1 reserve case (up to 6 pairs) to open face cells.
function planReplenishment(state, key, knownDemand = 0) {
  if (!needsReplenishment(state, key, knownDemand)) return null;
  const group = state.sku.get(key);
  // Prefer an already-opened partial case first, then any populated reserve cell, then empty reserve.
  const source =
    group.reserve.find((c) => c.qty > 0 && c.qty % 6 > 0) ||
    group.reserve.find((c) => c.qty > 0) ||
    group.reserve[0];
  if (!source) return null;
  const targets = group.face.filter((c) => c.qty < c.max).sort((a, b) => a.qty - b.qty);
  if (!targets.length) return null;
  return {
    key,
    source,
    target: targets[0],
    targets,
    aisleKey: source.loc.aisleY !== undefined ? source.loc.aisleY : source.loc.y,
  };
}

// True when a SKU is slotted only on pick faces (levels 1-2) with no reserve cells (levels 3-4).
function isFaceOnly(state, key) {
  const group = state.sku.get(key);
  return Boolean(group && group.face.length > 0 && group.reserve.length === 0);
}

// Inbound receipt trigger:
// - Reserve-backed SKUs: reserve is empty or at/below reorder point (1 case or 25% of reserve capacity).
// - Face-only SKUs (no reserve in this strategy): pick face is 0 or cannot cover known demand.
function needsReceipt(state, key, knownDemand = 0) {
  if (state.enough) return false;
  const group = state.sku.get(key);
  if (!group) return false;
  if (group.reserve.length > 0) {
    const res = totals(group.reserve);
    if (res.qty >= res.max) return false;
    const reorderPoint = Math.min(6, Math.max(0, Math.floor(res.max * 0.25)));
    return res.qty === 0 || res.qty <= reorderPoint;
  }
  if (group.face.length > 0) {
    const face = totals(group.face);
    if (face.qty >= face.max) return false;
    return face.qty === 0 || knownDemand > face.qty;
  }
  return false;
}

// Urgent direct-to-face receipt before a released wave:
// triggers when the wave needs a face-only SKU whose pick face is 0 or cannot cover the wave's demand (and has room).
function needsUrgentFaceReceipt(state, key, knownDemand = 0) {
  if (state.enough) return false;
  if (knownDemand <= 0 || !isFaceOnly(state, key)) return false;
  const face = totals(state.sku.get(key).face);
  return face.qty < face.max && (face.qty === 0 || knownDemand > face.qty);
}

function recordShortage(state, key, pendingReplenishKeys = null) {
  state.kpi.short++;
  const group = key ? state.sku.get(key) : null;
  if (!group) {
    state.kpi.shortUnslotted++;
    return "unslotted";
  }
  if (!group.face.length) {
    state.kpi.shortNoPickFace++;
    return "noPickFace";
  }
  const hasReserve = totals(group.reserve).qty > 0;
  const pending = Boolean(pendingReplenishKeys && key && pendingReplenishKeys.has(key));
  if (hasReserve || pending) {
    state.kpi.shortWaitingReplenish++;
    return "waitingReplenish";
  }
  state.kpi.shortStockout++;
  return "stockout";
}

// A line is one unit. Transactions stay pure for animation and tests.
// opts: { key?, knownDemand?, pendingReplenishKeys? }
function pick(state, cell, opts = {}) {
  const key = opts.key || (cell && cell.key) || null;
  if (!cell || !cell.qty) {
    recordShortage(state, key, opts.pendingReplenishKeys);
    return null;
  }
  change(state, cell, -1);
  state.kpi.filled++;
  state.kpi.picked++;
  return planReplenishment(state, cell.key, opts.knownDemand || 0);
}

// Bring down one reserve case (up to 6 pairs); put away whatever fits across the SKU's open face lanes.
// Any remainder of the opened case returns to the reserve cell (exact conservation).
function replenish(state, task) {
  const { source } = task;
  const targets = task.targets && task.targets.length ? task.targets : [task.target];
  let casePairs = Math.min(6, source.qty);
  if (casePairs <= 0) return 0;
  let putAway = 0;
  for (const target of targets) {
    if (source.key !== target.key) throw Error("SKU mismatch");
    const pairs = Math.min(casePairs, target.max - target.qty);
    if (pairs <= 0) continue;
    change(state, target, pairs);
    casePairs -= pairs;
    putAway += pairs;
    if (casePairs <= 0) break;
  }
  if (putAway > 0) {
    change(state, source, -putAway);
    state.kpi.replenishments++;
    state.kpi.replenishedPairs += putAway;
  }
  return putAway;
}

// Receive a single cell to max (used by legacy single-cell steps).
function receive(state, source) {
  const pairs = source.max - source.qty;
  if (!pairs) return 0;
  change(state, source, pairs);
  state.kpi.received += pairs;
  if (source.loc.level <= 2) state.kpi.receivedToFace += pairs;
  state.kpi.receipts++;
  return pairs;
}

// Batch inbound receiving truck: top up all reserve cells (or pick-face cells for face-only SKUs)
// for a list of SKU keys (or explicit cells) in 1 truck arrival.
function batchReceive(state, items) {
  let totalPairs = 0;
  let facePairs = 0;
  const seen = new Set();
  for (const item of items) {
    let cells;
    if (typeof item === "string") {
      const group = state.sku.get(item);
      if (!group) continue;
      cells = group.reserve.length ? group.reserve : group.face;
    } else {
      cells = [item];
    }
    for (const c of cells) {
      if (seen.has(c)) continue;
      seen.add(c);
      const add = c.max - c.qty;
      if (add > 0) {
        change(state, c, add);
        totalPairs += add;
        if (c.loc.level <= 2) facePairs += add;
      }
    }
  }
  if (totalPairs > 0) {
    state.kpi.received += totalPairs;
    state.kpi.receivedToFace += facePairs;
    state.kpi.receipts++;
  }
  return totalPairs;
}

// Group queued replenishment tasks sharing the same reserve aisle into single forklift trips.
function batchReplenishTasks(tasks, maxPerTrip = MAX_TASKS_PER_TRIP) {
  const byAisle = new Map();
  for (const t of tasks) {
    const ak = t.aisleKey !== undefined ? t.aisleKey : (t.source.loc.aisleY ?? t.source.loc.y);
    if (!byAisle.has(ak)) byAisle.set(ak, []);
    byAisle.get(ak).push(t);
  }
  const trips = [];
  for (const list of byAisle.values()) {
    for (let i = 0; i < list.length; i += maxPerTrip) {
      trips.push(list.slice(i, i + maxPerTrip));
    }
  }
  return trips;
}

// Service steps for a single replenishment task (empty reserve triggers receipt before transfer).
function serviceSteps(job, state = null) {
  if (!job) return [];
  const { source } = job;
  const targets = job.targets && job.targets.length ? job.targets : [job.target];
  const space = targets.reduce((s, t) => s + (t.max - t.qty), 0);
  if (!source.qty) return ["receive", "replenish"];
  if (state) {
    const res = totals(state.sku.get(source.key).reserve);
    const after = res.qty - Math.min(6, source.qty, space);
    const reorderPoint = Math.min(6, Math.max(0, Math.floor(res.max * 0.25)));
    return after <= reorderPoint ? ["replenish", "receive"] : ["replenish"];
  }
  return source.qty - Math.min(6, space) <= 6 ? ["replenish", "receive"] : ["replenish"];
}

module.exports = {
  RECEIPT_BATCH_SIZE,
  MAX_TASKS_PER_TRIP,
  createInventory,
  chooseFace,
  skuDemandAhead,
  needsReplenishment,
  planReplenishment,
  isFaceOnly,
  needsReceipt,
  needsUrgentFaceReceipt,
  recordShortage,
  change,
  pick,
  replenish,
  receive,
  batchReceive,
  batchReplenishTasks,
  serviceSteps,
  totals,
};
