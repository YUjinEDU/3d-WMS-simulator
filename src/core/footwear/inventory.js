// Quantities are synthetic. Input cells are [reference index, size], never quantities.
// One pair per small carton, six per reserve case, allocated across 18 SKU cells.
// Capacity defaults are the CAD rack elevation (layout.js PICK_CAPACITY / CASE_CAPACITY): 36 small
// boxes per pick location (2 per cell) and 28 cases per reserve face (2 for cells 0-9, 1 for 10-17).
function createInventory(locs, refs, demand, seed = 9173, { pickCapacity = 36, caseCapacity = 28 } = {}) {
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const sku = new Map(), locations = new Map();
  const levels = Array.from({ length: 4 }, () => ({ qty: 0, max: 0 }));
  const kpi = { picked: 0, filled: 0, short: 0, replenishments: 0, receipts: 0, received: 0 };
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
  return { sku, locations, levels, kpi, pickCapacity, caseCapacity };
}

function change(state, cell, delta) {
  if (cell.qty + delta < 0 || cell.qty + delta > cell.max) throw Error("Invalid synthetic quantity");
  cell.qty += delta;
  state.levels[cell.loc.level - 1].qty += delta;
}

function chooseFace(state, key) {
  const group = state.sku.get(key);
  return group && group.face.find(c => c.qty > 0);
}

// A line is one unit in this release. Transactions are separate for animation and tests.
function pick(state, cell) {
  if (!cell || !cell.qty) {
    state.kpi.short++;
    return null;
  }
  change(state, cell, -1);
  state.kpi.filled++;
  state.kpi.picked++;
  if (cell.qty > 1) return null;
  const group = state.sku.get(cell.key);
  const source = group.reserve.find(c => c.qty > 0) || group.reserve[0];
  return source ? { source, target: cell } : null;
}

function replenish(state, { source, target }) {
  if (source.key !== target.key) throw Error("SKU mismatch");
  const pairs = Math.min(6, source.qty, target.max - target.qty);
  if (!pairs) return;
  change(state, source, -pairs);
  change(state, target, pairs);
  state.kpi.replenishments++;
}

function receive(state, source) {
  const pairs = source.max - source.qty;
  if (!pairs) return;
  change(state, source, pairs);
  state.kpi.received += pairs;
  state.kpi.receipts++;
}

// Empty reserves need a receipt before transfer. Otherwise top up after transfer.
function serviceSteps(job) {
  if (!job) return [];
  const { source, target } = job;
  if (!source.qty) return ["receive", "replenish"];
  return source.qty - (target.max - target.qty) <= 6 ? ["replenish", "receive"] : ["replenish"];
}

function totals(cells) {
  return cells.reduce((sum, c) => {
    sum.qty += c.qty;
    sum.max += c.max;
    return sum;
  }, { qty: 0, max: 0 });
}

module.exports = { createInventory, chooseFace, pick, replenish, receive, serviceSteps, totals };
