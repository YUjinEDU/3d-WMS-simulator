const assert = require("node:assert/strict");
const {
  RECEIPT_BATCH_SIZE,
  createInventory,
  chooseFace,
  skuDemandAhead,
  needsReplenishment,
  planReplenishment,
  needsReceipt,
  pick,
  replenish,
  batchReceive,
  batchReplenishTasks,
  totals,
} = require("../src/core/footwear/inventory");
const { TROLLEY_CAPACITY, planWaveRoute, batchStops } = require("../src/core/footwear/routing");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");

const date = process.argv.includes("--all") ? "" : waves[0][1].slice(0, 10);
assert.equal(waves.reduce((sum, w) => sum + w[2].length, 0), 215192);
assert(waves.every((w, i) => !i || w[1] >= waves[i - 1][1]));

// Helper: count legacy naive per-cell (qty <= 1) forklift trips for before-vs-after comparison.
function countLegacyTrips(locs) {
  const s = createInventory(locs, data.refs, demand);
  let trips = 0, receipts = 0;
  for (const [, time, ids] of waves) {
    if (date && !time.startsWith(date)) break;
    for (const id of ids) {
      const cell = chooseFace(s, skus[id]);
      if (!cell) continue;
      cell.qty -= 1;
      s.levels[cell.loc.level - 1].qty -= 1;
      if (cell.qty <= 1) {
        const group = s.sku.get(cell.key);
        const src = group.reserve.find((c) => c.qty > 0) || group.reserve[0];
        if (src) {
          if (!src.qty) {
            const add = src.max - src.qty;
            src.qty += add;
            s.levels[src.loc.level - 1].qty += add;
            receipts++;
          }
          const mv = Math.min(6, src.qty, cell.max - cell.qty);
          src.qty -= mv;
          cell.qty += mv;
          s.levels[src.loc.level - 1].qty -= mv;
          s.levels[cell.loc.level - 1].qty += mv;
          trips++;
          if (src.qty <= 6 && src.qty < src.max) {
            const add = src.max - src.qty;
            src.qty += add;
            s.levels[src.loc.level - 1].qty += add;
            receipts++;
          }
        }
      }
    }
  }
  return { trips, receipts };
}

for (const [name, strategy] of Object.entries(data.strategies)) {
  const locs = data.locations.map((l) => ({ ...l, cells: strategy[l.id].cells }));
  const state = createInventory(locs, data.refs, demand);
  const stock = () => state.levels.reduce((n, l) => n + l.qty, 0);
  const initial = stock();

  // Determinism & capacity checks
  const repeated = createInventory(locs, data.refs, demand);
  for (const [id, cells] of state.locations) {
    const expected = repeated.locations.get(id);
    assert(cells.every((cell, i) => cell.qty === expected[i].qty));
    const cases = cells.reduce((sum, c) => sum + Math.ceil(c.qty / 6), 0);
    if (cells[0].loc.level > 2) assert(cases <= 28);
    else assert(cells.every((c) => c.max === 2 && c.qty <= 2));
  }

  // Unit assertion: NEVER trigger replenishment when SKU pick face > 0 and covers known demand!
  {
    const probeKey = [...state.sku.keys()].find((k) => {
      const g = state.sku.get(k);
      return totals(g.face).qty >= 2 && g.reserve.length > 0;
    });
    const probeFaceQty = totals(state.sku.get(probeKey).face).qty;
    assert.equal(needsReplenishment(state, probeKey, 0), false, "Must not replenish when face > 0 and demand == 0");
    assert.equal(needsReplenishment(state, probeKey, probeFaceQty), false, "Must not replenish when face covers known demand");
    if (probeFaceQty < totals(state.sku.get(probeKey).face).max) {
      assert.equal(needsReplenishment(state, probeKey, probeFaceQty + 1), true, "Must replenish when demand exceeds face");
    }
  }

  let lines = 0, count = 0;
  const pendingReceiptSkus = new Set();
  for (let wi = 0; wi < waves.length; wi++) {
    const [, time, ids] = waves[wi];
    if (date && !time.startsWith(date)) break;
    count++;

    // Remaining demand across current + next released wave
    const demandMap = skuDemandAhead(waves, skus, wi, 2);
    const waveReplenishMap = new Map();

    // 0. Demand-driven pre-wave top-off: if a SKU needed in this wave cannot cover wave demand from face, replenish before pick
    const waveNeed = skuDemandAhead(waves, skus, wi, 1);
    const preTasks = [];
    for (const [key, need] of waveNeed) {
      const task = planReplenishment(state, key, need);
      if (task) {
        const faceQty = totals(state.sku.get(key).face).qty;
        assert(faceQty === 0 || need > faceQty, "Pre-wave task violated demand-driven rule");
        preTasks.push(task);
      }
    }
    if (preTasks.length) {
      for (const trip of batchReplenishTasks(preTasks)) {
        const urgent = trip.filter((t) => t.source.qty === 0).map((t) => t.key);
        if (urgent.length) {
          urgent.forEach((k) => pendingReceiptSkus.add(k));
          batchReceive(state, [...pendingReceiptSkus]);
          pendingReceiptSkus.clear();
        }
        let movedAny = false;
        for (const task of trip) {
          const before = stock();
          const moved = replenish(state, task);
          assert.equal(stock(), before);
          if (moved > 0) movedAny = true;
          if (needsReceipt(state, task.key)) pendingReceiptSkus.add(task.key);
        }
        if (movedAny) state.kpi.forkliftTrips++;
      }
    }

    // 1. Wave line picking
    for (const id of ids) {
      const key = skus[id];
      lines++;
      const remAfter = Math.max(0, (demandMap.get(key) || 1) - 1);
      demandMap.set(key, remAfter);

      const cell = chooseFace(state, key);
      const faceBefore = state.sku.has(key) ? totals(state.sku.get(key).face).qty : 0;
      const waitBefore = state.kpi.shortWaitingReplenish;
      const task = pick(state, cell, {
        key,
        knownDemand: remAfter,
        pendingReplenishKeys: waveReplenishMap,
      });

      if (state.kpi.shortWaitingReplenish > waitBefore) {
        const grp = state.sku.get(key);
        assert(grp && grp.face.length > 0, "shortWaitingReplenish line must always have a pick-face cell");
      }

      if (task) {
        // Policy invariant: never trigger while face > 0 and face covers known demand
        const faceAfter = totals(state.sku.get(key).face).qty;
        assert(faceAfter === 0 || remAfter > faceAfter, "Forklift task violated demand-driven rule");
        if (!waveReplenishMap.has(key)) waveReplenishMap.set(key, task);
      } else if (!cell && faceBefore === 0) {
        // Short line: if reserve exists, queue replenishment for subsequent waves
        const retry = planReplenishment(state, key, remAfter);
        if (retry && !waveReplenishMap.has(key)) waveReplenishMap.set(key, retry);
      }
      assert.equal(stock() + state.kpi.picked, initial + state.kpi.received);
    }

    // 2. Execute aisle-batched forklift replenishment trips for this wave
    const tasks = [...waveReplenishMap.values()];
    const trips = batchReplenishTasks(tasks);
    for (const trip of trips) {
      // Any task whose reserve is empty triggers a batched urgent receiving truck (including pending low-reserve SKUs)
      const urgent = trip.filter((t) => t.source.qty === 0).map((t) => t.key);
      if (urgent.length) {
        urgent.forEach((k) => pendingReceiptSkus.add(k));
        batchReceive(state, [...pendingReceiptSkus]);
        pendingReceiptSkus.clear();
      }
      let movedAny = false;
      for (const task of trip) {
        const before = stock();
        const moved = replenish(state, task);
        assert.equal(stock(), before, "Replenishment must conserve stock exactly");
        if (moved > 0) movedAny = true;
        if (needsReceipt(state, task.key)) pendingReceiptSkus.add(task.key);
      }
      if (movedAny) state.kpi.forkliftTrips++;
      assert.equal(stock() + state.kpi.picked, initial + state.kpi.received);
    }

    // 3. Batch receiving truck when enough SKUs drop below reserve reorder point
    if (pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE) {
      batchReceive(state, [...pendingReceiptSkus]);
      pendingReceiptSkus.clear();
      assert.equal(stock() + state.kpi.picked, initial + state.kpi.received);
    }
  }

  for (const cells of state.locations.values()) {
    for (const c of cells) assert(c.qty >= 0 && c.qty <= c.max);
  }
  assert.equal(state.kpi.filled + state.kpi.short, lines);
  assert.equal(
    state.kpi.shortWaitingReplenish + state.kpi.shortStockout + state.kpi.shortNoPickFace + state.kpi.shortUnslotted,
    state.kpi.short,
    "Four shortage kinds must add up to short"
  );
  assert.equal(state.levels[0].max, 846 * 36);
  assert.equal(state.levels[2].max, 300 * 28 * 6);

  const legacy = countLegacyTrips(locs);
  assert(state.kpi.forkliftTrips < legacy.trips, "Demand-driven batched policy must use fewer forklift trips than legacy");
  const reduction = ((1 - state.kpi.forkliftTrips / legacy.trips) * 100).toFixed(1);
  console.log(
    name,
    date || "all dates",
    count, "waves",
    lines, "lines",
    `short=${state.kpi.short} (wait=${state.kpi.shortWaitingReplenish}, out=${state.kpi.shortStockout}, noFace=${state.kpi.shortNoPickFace}, unslotted=${state.kpi.shortUnslotted})`,
    JSON.stringify(state.kpi),
    `trips: ${legacy.trips} -> ${state.kpi.forkliftTrips} (-${reduction}%)`,
    `trucks: ${legacy.receipts} -> ${state.kpi.receipts}`,
    "fill %", state.levels.map((l) => (100 * l.qty / l.max).toFixed(1))
  );
}

// Verify wave-batch support-graph routing on first 20 waves
{
  const locs = data.locations.map((l) => ({ ...l, cells: data.strategies["CLASS-BASED"][l.id].cells }));
  const M = 3.66 / 48;
  const xs = data.locations.map((l) => l.x).concat(data.supportPoints.map((p) => p.x));
  const ys = data.locations.map((l) => l.y).concat(data.supportPoints.map((p) => p.y));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const T = { x: (x) => (x - cx) * M, z: (y) => -(y - cy) * M, len: (u) => u * M };
  const aisleYs = data.supportPoints.filter((p) => p.label.startsWith("LC")).map((p) => p.y);
  const enriched = locs.map((l) => ({
    ...l,
    sx: T.x(l.x),
    sz: T.z(l.y),
    aisleY: aisleYs.reduce((b, y) => (Math.abs(y - l.y) < Math.abs(b - l.y) ? y : b), aisleYs[0]),
  }));
  const inv = createInventory(enriched, data.refs, demand);
  const cc8 = data.supportPoints.find((p) => p.label === "CC-08");
  const io = { x: T.x(cc8.x), z: T.z(cc8.y) };

  let totalWaveDist = 0, totalSingleDist = 0, checkedWaves = 0;
  for (const [, , ids] of waves.slice(0, 20)) {
    const stops = [];
    for (const id of ids) {
      const cell = chooseFace(inv, skus[id]);
      if (cell) stops.push({ loc: cell.loc, slot: { x: cell.loc.sx }, cell });
    }
    const batches = batchStops(stops, TROLLEY_CAPACITY);
    assert(batches.every((b) => b.length <= TROLLEY_CAPACITY));
    for (const batch of batches) {
      const r1 = planWaveRoute(batch, data.supportPoints, T, io);
      const r2 = planWaveRoute(batch, data.supportPoints, T, io);
      assert.equal(r1.totalDistance, r2.totalDistance);
      assert.equal(r1.orderedStops.length, batch.length);
      for (let k = 1; k < r1.waypoints.length; k++) {
        const a = r1.waypoints[k - 1], b = r1.waypoints[k];
        assert(Math.abs(a.x - b.x) < 1e-4 || Math.abs(a.z - b.z) < 1e-4, "Route leg must stay on support graph");
      }
      totalWaveDist += r1.totalDistance;
      for (const s of batch) {
        totalSingleDist += 2 * (Math.abs(T.z(s.loc.aisleY) - io.z) + Math.abs(s.slot.x - io.x));
      }
    }
    checkedWaves++;
  }
  assert(totalWaveDist < totalSingleDist * 0.4, "Wave batching should drastically reduce travel distance");
  console.log(`Routing check (${checkedWaves} waves): wave avg ${(totalWaveDist / checkedWaves).toFixed(1)} m vs 1-by-1 avg ${(totalSingleDist / checkedWaves).toFixed(1)} m`);
}
