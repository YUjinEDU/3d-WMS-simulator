const assert = require("node:assert/strict");
const {
  RECEIPT_BATCH_SIZE,
  createInventory,
  chooseFace,
  skuDemandAhead,
  needsReplenishment,
  planReplenishment,
  isFaceOnly,
  needsReceipt,
  needsUrgentFaceReceipt,
  pick,
  replenish,
  batchReceive,
  batchReplenishTasks,
  totals,
} = require("../src/core/footwear/inventory");
const { TROLLEY_CAPACITY, TROLLEY_TOTES, OrderToteAllocator, planWaveRoute, batchStops } = require("../src/core/footwear/routing");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");

// Explicit stock fixtures keep rare branches independent of the random fill.
{
  const face = Array.from({ length: 4 }, () => [0, 42]);
  const state = createInventory([
    { id: "F", level: 1, cells: [...face, [1, 42]] },
    { id: "R", level: 3, cells: [[0, 42], [2, 42]] },
  ], ["A", "B", "C"], {});
  const targets = state.sku.get("A|42").face;
  const [source] = state.sku.get("A|42").reserve;
  for (const cells of state.locations.values()) for (const c of cells) c.qty = 0;
  for (const level of state.levels) level.qty = 0;
  function short(key, bucket, pending = false) {
    const expected = { ...state.kpi };
    expected.short++;
    expected[bucket]++;
    pick(state, null, { key, pendingReplenishKeys: new Set(pending ? [key] : []) });
    assert.deepEqual(state.kpi, expected);
  }
  short("missing", "shortUnslotted");
  short("C|42", "shortNoPickFace");
  short("B|42", "shortStockout");
  short("A|42", "shortWaitingReplenish", true);
  assert.equal(batchReceive(state, ["missing", "A|42", source]), 12);
  assert.equal(source.qty, 12);
  assert.equal(state.kpi.receivedToFace, 0);
  short("A|42", "shortWaitingReplenish");
  assert.throws(() => replenish(state, { source, target: state.sku.get("B|42").face[0] }), /SKU mismatch/);
  for (const moved of [6, 2, 0]) {
    const before = source.qty;
    assert.equal(replenish(state, { source, targets }), moved);
    assert.equal(source.qty, before - moved);
    assert.equal(source.qty + totals(targets).qty, 12);
  }
}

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

// Helper: run wave simulation with or without face-only direct receiving (for before/after comparison).
function runPolicy(locs, { faceOnlyReceiving = true, verify = true } = {}) {
  const state = createInventory(locs, data.refs, demand);
  const stock = () => state.levels.reduce((n, l) => n + l.qty, 0);
  const initial = stock();
  // Observe physical writes independently of the level and KPI counters.
  let physical = initial;
  if (verify) for (const cells of state.locations.values()) for (const cell of cells) {
    let qty = cell.qty;
    Object.defineProperty(cell, "qty", {
      get: () => qty,
      set(next) {
        assert(Number.isInteger(next) && next >= 0 && next <= cell.max);
        physical += next - qty;
        qty = next;
      },
    });
  }
  function transact(fn, ...args) {
    const result = fn(state, ...args);
    if (verify) {
      assert.equal(physical, stock());
      assert.equal(physical + state.kpi.picked, initial + state.kpi.received);
    }
    return result;
  }

  let lines = 0, count = 0;
  let maxZeroWavesAfterDue = 0;
  const pendingReceiptSkus = new Set();
  // Maps face-only SKU key -> wave index when it was at face 0 and a receipt batch was due.
  const faceZeroDueSince = new Map();

  for (let wi = 0; wi < waves.length; wi++) {
    const [, time, ids] = waves[wi];
    if (date && !time.startsWith(date)) break;
    count++;

    const demandMap = skuDemandAhead(waves, skus, wi, 2);
    const waveNeed = skuDemandAhead(waves, skus, wi, 1);
    const waveReplenishMap = new Map();

    // Between-waves inbound receiving BEFORE releasing wave wi (never mid-pick):
    // - urgent when wave wi needs a face-only SKU at face 0, OR
    // - batch size reached.
    if (faceOnlyReceiving) {
      let urgentFace = false;
      for (const [key, need] of waveNeed) {
        if (!isFaceOnly(state, key)) continue;
        if (needsUrgentFaceReceipt(state, key, need)) {
          pendingReceiptSkus.add(key);
          urgentFace = true;
        } else if (needsReceipt(state, key, need)) {
          pendingReceiptSkus.add(key);
        }
      }
      if (urgentFace || pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE) {
        transact(batchReceive, [...pendingReceiptSkus]);
        pendingReceiptSkus.clear();
        if (verify) assert.equal(stock() + state.kpi.picked, initial + state.kpi.received);
      }

      // Verify: no face-only SKU stays at face 0 for more than 1 wave after a receipt batch is due.
      if (verify) {
        for (const [k, dueWave] of [...faceZeroDueSince.entries()]) {
          const faceQty = totals(state.sku.get(k).face).qty;
          if (faceQty > 0) {
            faceZeroDueSince.delete(k);
          } else {
            const waited = wi - dueWave;
            if (waited > maxZeroWavesAfterDue) maxZeroWavesAfterDue = waited;
            assert(waited <= 1, `Face-only SKU ${k} stayed at face 0 for ${waited} waves after receipt batch was due`);
          }
        }
      }
    }

    // 0. Demand-driven pre-wave top-off for reserve-backed SKUs (between waves)
    const preTasks = [];
    for (const [key, need] of waveNeed) {
      const task = planReplenishment(state, key, need);
      if (task) {
        if (verify) {
          const faceQty = totals(state.sku.get(key).face).qty;
          assert(faceQty === 0 || need > faceQty, "Pre-wave task violated demand-driven rule");
        }
        preTasks.push(task);
      }
    }
    if (preTasks.length) {
      for (const trip of batchReplenishTasks(preTasks)) {
        const urgent = trip.filter((t) => t.source.qty === 0).map((t) => t.key);
        if (urgent.length) {
          urgent.forEach((k) => pendingReceiptSkus.add(k));
          transact(batchReceive, [...pendingReceiptSkus]);
          pendingReceiptSkus.clear();
        }
        let movedAny = false;
        for (const task of trip) {
          const before = stock();
          const moved = transact(replenish, task);
          if (verify) assert.equal(stock(), before);
          if (moved > 0) movedAny = true;
          if (needsReceipt(state, task.key)) pendingReceiptSkus.add(task.key);
        }
        if (movedAny) state.kpi.forkliftTrips++;
      }
    }

    // 1. Wave line picking (no receiving truck ever arrives mid-pick!)
    let batchBecameDueMidWave = pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE;
    for (const id of ids) {
      const key = skus[id];
      lines++;
      const remAfter = Math.max(0, (demandMap.get(key) || 1) - 1);
      demandMap.set(key, remAfter);

      const cell = chooseFace(state, key);
      const faceBefore = state.sku.has(key) ? totals(state.sku.get(key).face).qty : 0;
      const waitBefore = state.kpi.shortWaitingReplenish;
      const task = transact(pick, cell, {
        key,
        knownDemand: remAfter,
        pendingReplenishKeys: waveReplenishMap,
      });

      if (verify && state.kpi.shortWaitingReplenish > waitBefore) {
        const grp = state.sku.get(key);
        assert(grp && grp.face.length > 0, "shortWaitingReplenish line must always have a pick-face cell");
      }

      if (task) {
        if (verify) {
          const faceAfter = totals(state.sku.get(key).face).qty;
          assert(faceAfter === 0 || remAfter > faceAfter, "Forklift task violated demand-driven rule");
        }
        if (!waveReplenishMap.has(key)) waveReplenishMap.set(key, task);
      } else if (!cell && faceBefore === 0) {
        const retry = planReplenishment(state, key, remAfter);
        if (retry && !waveReplenishMap.has(key)) waveReplenishMap.set(key, retry);
      }

      if (faceOnlyReceiving && isFaceOnly(state, key) && needsReceipt(state, key, remAfter)) {
        pendingReceiptSkus.add(key);
        if (pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE) batchBecameDueMidWave = true;
      }
      if (verify) assert.equal(stock() + state.kpi.picked, initial + state.kpi.received);
    }

    // Track face-only SKUs at face 0 when a receipt batch became due during this wave
    if (faceOnlyReceiving && batchBecameDueMidWave) {
      for (const k of pendingReceiptSkus) {
        if (isFaceOnly(state, k) && totals(state.sku.get(k).face).qty === 0 && !faceZeroDueSince.has(k)) {
          faceZeroDueSince.set(k, wi);
        }
      }
    }

    // 2. Post-wave aisle-batched forklift replenishment trips (between waves)
    const tasks = [...waveReplenishMap.values()];
    const trips = batchReplenishTasks(tasks);
    for (const trip of trips) {
      const urgent = trip.filter((t) => t.source.qty === 0).map((t) => t.key);
      if (urgent.length) {
        urgent.forEach((k) => pendingReceiptSkus.add(k));
        transact(batchReceive, [...pendingReceiptSkus]);
        pendingReceiptSkus.clear();
      }
      let movedAny = false;
      for (const task of trip) {
        const before = stock();
        const moved = transact(replenish, task);
        if (verify) assert.equal(stock(), before, "Replenishment must conserve stock exactly");
        if (moved > 0) movedAny = true;
        if (needsReceipt(state, task.key)) pendingReceiptSkus.add(task.key);
      }
      if (movedAny) state.kpi.forkliftTrips++;
      if (verify) assert.equal(stock() + state.kpi.picked, initial + state.kpi.received);
    }

    // 3. Post-wave batch receiving truck (between waves)
    if (pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE) {
      transact(batchReceive, [...pendingReceiptSkus]);
      pendingReceiptSkus.clear();
      if (verify) assert.equal(stock() + state.kpi.picked, initial + state.kpi.received);
    }

    // Re-check any tracked face-only SKUs after post-wave receipt
    if (faceOnlyReceiving && verify) {
      for (const [k, dueWave] of [...faceZeroDueSince.entries()]) {
        if (totals(state.sku.get(k).face).qty > 0) {
          faceZeroDueSince.delete(k);
        } else {
          const waited = wi - dueWave;
          if (waited > maxZeroWavesAfterDue) maxZeroWavesAfterDue = waited;
          assert(waited <= 1, `Face-only SKU ${k} stayed at face 0 after post-wave receipt batch`);
        }
      }
    }
  }

  return { state, lines, count, maxZeroWavesAfterDue };
}

for (const [name, strategy] of Object.entries(data.strategies)) {
  const locs = data.locations.map((l) => ({ ...l, cells: strategy[l.id].cells }));
  const probeState = createInventory(locs, data.refs, demand);

  // Determinism & capacity checks
  const repeated = createInventory(locs, data.refs, demand);
  for (const [id, cells] of probeState.locations) {
    const expected = repeated.locations.get(id);
    assert(cells.every((cell, i) => cell.qty === expected[i].qty));
    const cases = cells.reduce((sum, c) => sum + Math.ceil(c.qty / 6), 0);
    if (cells[0].loc.level > 2) {
      assert(cases <= 28);
      assert.deepEqual(cells.map(c => c.max), [...Array(10).fill(12), ...Array(8).fill(6)]);
    }
    else assert(cells.every((c) => c.max === 2 && c.qty <= 2));
  }

  // Unit assertion: NEVER trigger replenishment when SKU pick face > 0 and covers known demand!
  {
    const probeKey = [...probeState.sku.keys()].find((k) => {
      const g = probeState.sku.get(k);
      return totals(g.face).qty >= 2 && g.reserve.length > 0;
    });
    const probeFaceQty = totals(probeState.sku.get(probeKey).face).qty;
    assert.equal(needsReplenishment(probeState, probeKey, 0), false, "Must not replenish when face > 0 and demand == 0");
    assert.equal(needsReplenishment(probeState, probeKey, probeFaceQty), false, "Must not replenish when face covers known demand");
    if (probeFaceQty < totals(probeState.sku.get(probeKey).face).max) {
      assert.equal(needsReplenishment(probeState, probeKey, probeFaceQty + 1), true, "Must replenish when demand exceeds face");
    }
  }

  // Unit assertion: face-only direct receiving refills pick face, increments receivedToFace, and conserves stock
  {
    const faceOnlyKey = [...probeState.sku.keys()].find((k) => isFaceOnly(probeState, k) && totals(probeState.sku.get(k).face).qty < totals(probeState.sku.get(k).face).max);
    assert(faceOnlyKey, "Expected a partial face-only SKU");
    const grp = probeState.sku.get(faceOnlyKey);
    const beforeFace = totals(grp.face);
    assert.equal(needsReceipt(probeState, faceOnlyKey, beforeFace.qty + 1), true);
    const beforeTotal = probeState.levels.reduce((n, l) => n + l.qty, 0);
    const added = batchReceive(probeState, [faceOnlyKey]);
    assert.equal(added, beforeFace.max - beforeFace.qty);
    assert.equal(totals(grp.face).qty, beforeFace.max);
    assert.equal(probeState.kpi.receivedToFace, added);
    assert.equal(probeState.kpi.received, added);
    assert.equal(probeState.levels.reduce((n, l) => n + l.qty, 0), beforeTotal + added);
  }

  const beforeFaceRecv = runPolicy(locs, { faceOnlyReceiving: false, verify: false });
  const { state, lines, count, maxZeroWavesAfterDue } = runPolicy(locs, { faceOnlyReceiving: true, verify: true });

  for (const cells of state.locations.values()) {
    for (const c of cells) assert(c.qty >= 0 && c.qty <= c.max);
  }
  assert.equal(count, date ? 94 : 9707);
  assert.equal(lines, date ? 2205 : 215192);
  assert.equal(state.kpi.filled + state.kpi.short, lines);
  assert.equal(
    state.kpi.shortWaitingReplenish + state.kpi.shortStockout + state.kpi.shortNoPickFace + state.kpi.shortUnslotted,
    state.kpi.short,
    "Four shortage kinds must add up to short"
  );
  assert.equal(state.levels[0].max, 846 * 36);
  assert.equal(state.levels[2].max, 300 * 28 * 6);
  if (!date) {
    assert(state.kpi.receivedToFace > 0, "Expected direct-to-face receipts across full year");
    assert(state.kpi.shortStockout < beforeFaceRecv.state.kpi.shortStockout * 0.1,
      `Expected shortStockout to fall sharply (${beforeFaceRecv.state.kpi.shortStockout} -> ${state.kpi.shortStockout})`);
  }

  const legacy = countLegacyTrips(locs);
  assert(state.kpi.forkliftTrips < legacy.trips, "Demand-driven batched policy must use fewer forklift trips than legacy");
  const reduction = ((1 - state.kpi.forkliftTrips / legacy.trips) * 100).toFixed(1);
  console.log(
    name,
    date || "all dates",
    count, "waves",
    lines, "lines",
    `short=${state.kpi.short} (wait=${state.kpi.shortWaitingReplenish}, out=${state.kpi.shortStockout}, noFace=${state.kpi.shortNoPickFace}, unslotted=${state.kpi.shortUnslotted})`,
    `stockout: ${beforeFaceRecv.state.kpi.shortStockout} -> ${state.kpi.shortStockout}`,
    `receivedToFace=${state.kpi.receivedToFace}`,
    `maxZeroAfterDue=${maxZeroWavesAfterDue}`,
    JSON.stringify(state.kpi),
    `trips: ${legacy.trips} -> ${state.kpi.forkliftTrips} (-${reduction}%)`,
    `trucks: ${legacy.receipts} -> ${state.kpi.receipts}`,
    "fill %", state.levels.map((l) => (100 * l.qty / l.max).toFixed(1))
  );
}

// Verify wave-batch support-graph routing on first 20 waves
{
  const locs = data.locations.map((l) => ({ ...l, cells: data.strategies["CLASS-BASED"][l.id].cells }));
  const M = require("../src/core/footwear/layout").X_PER_UNIT;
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
      const remaining = new Set(batch);
      let visited = 0;
      for (const wp of r1.waypoints) {
        if (wp.stopIndex < 0) continue;
        assert.equal(wp.stopIndex, visited++);
        const stop = r1.orderedStops[wp.stopIndex];
        assert(remaining.delete(stop), "missing or duplicated stop");
        assert.equal(wp.x, stop.slot.x);
        assert.equal(wp.z, T.z(stop.loc.aisleY));
      }
      assert.equal(remaining.size, 0);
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

  // Verify order-segregated trolley batching & pick-to-cart order mismatch impossibility
  const w0 = waves[0]; // wave #33168 has 24 single-item orders -> must split across <= 8 orders per trip
  const orderStops = [];
  let oi = 0;
  for (const [oid, qty] of w0[3]) {
    for (let q = 0; q < qty; q++) orderStops.push({ orderId: String(oid), loc: enriched[oi % enriched.length], slot: { x: 0 } });
    oi++;
  }
  const orderBatches = batchStops(orderStops, TROLLEY_CAPACITY, TROLLEY_TOTES);
  assert(orderBatches.length === 3, `Expected 24 single-item orders to split into 3 trips of 8 totes, got ${orderBatches.length}`);
  for (const b of orderBatches) {
    assert(b.length <= TROLLEY_CAPACITY);
    const distinct = new Set(b.map((s) => s.orderId));
    assert(distinct.size <= TROLLEY_TOTES);
    const alloc = new OrderToteAllocator();
    alloc.assignBatch(b);
    for (const s of b) {
      const peek = alloc.peekSlotFor(s.orderId);
      alloc.placeBox(s.orderId, "#b5875a", peek.compartmentIndex);
    }
    // Attempt to place an order's box into another order's tote MUST throw
    const firstOrder = alloc.totes[0].orderId;
    const secondTote = alloc.totes[1];
    assert.throws(
      () => alloc.placeBox(firstOrder, "#b5875a", secondTote.index),
      /Order mismatch/,
      "Placing a box into another order's tote must be impossible"
    );
    assert.throws(
      () => alloc.placeBox("UNASSIGNED-ORDER", "#b5875a"),
      /not assigned/,
      "Placing an unassigned order must throw"
    );
    // Unload must emit boxes strictly grouped per order (tote by tote)
    const unloadedOrders = [];
    let box;
    while ((box = alloc.popNextBoxByOrder())) unloadedOrders.push(box.orderId);
    assert.deepEqual(unloadedOrders, b.map(s => s.orderId));
  }
  console.log(`Order-tote check: 24-order wave split into ${orderBatches.length} trips (<= ${TROLLEY_TOTES} totes/trip); order mismatch rejected`);

  // Verify unified WarehouseSim dual-layer (physical TRUE stock vs WMS SYSTEM stock, cycle count & backorder lifecycle)
  const { WarehouseSim } = require("../src/core/sim");
  const rightSouthZ = Math.max(...enriched.filter((l) => l.sx > io.x).map((l) => l.sz)) + 0.8;
  const zone = { x0: io.x + 1.8, x1: io.x + 10.5, z0: Math.max(io.z, rightSouthZ) + 1.6, z1: Math.max(io.z, rightSouthZ) + 7.6 };
  const bounds = { west: T.x(Math.min(...xs)) - 3, east: T.x(Math.max(...xs)) + 18, north: T.z(Math.max(...ys)) - 4, south: T.z(Math.min(...ys)) + 10 };
  const sim = new WarehouseSim({
    locs: enriched,
    refs: data.refs,
    demand,
    waves,
    skus,
    supportPoints: data.supportPoints,
    T,
    io,
    zone,
    bounds,
    doorZs: [io.z],
    pickerCount: 3,
    forkliftCount: 2,
    realism: { enabled: true, seed: 9173 },
  });
  const simInit = sim.trueInventory.levels.reduce((n, l) => n + l.qty, 0);
  for (let i = 0; i < 2400; i++) sim.step(0.25); // 10 minutes simulated
  const simEnd = sim.trueInventory.levels.reduce((n, l) => n + l.qty, 0);
  assert.equal(simEnd + sim.stagingUnits + sim.trueInventory.kpi.picked, simInit + sim.trueInventory.kpi.received);
  const k = sim.getKpis();
  assert(k.completedTrips > 0 && k.wms.audit.eventsTotal > 0 && k.wms.audit.commandsTotal > 0);
  const acc = k.wms.inventoryAccuracy;
  assert(acc.locationAccuracyPct > 80 && acc.locationAccuracyPct <= 100);
  // Record-level IRA (per SKU-location) must be counted per cell, independently of the bay roll-up.
  let cells = 0, exact = 0;
  for (const cs of sim.trueInventory.locations.values()) for (const c of cs) { cells++; if (sim.wms.getSystemQty(c) === c.qty) exact++; }
  assert.equal(acc.totalRecords, cells, "one IRA record per SKU-location cell");
  assert.equal(acc.driftRecords, cells - exact, "record drift counts mismatching cells");
  assert(acc.driftRecords > 0, "realism on: phantom stock must create record-level drift");
  assert(acc.driftRecords >= acc.driftBins, "every drifting bay contains at least one drifting record");
  assert(acc.recordAccuracyPct > acc.locationAccuracyPct, "record IRA is finer than the bay roll-up");
  assert(k.wms.ordersPacked <= k.wms.ordersPicked, "ordersPacked must not exceed ordersPicked");
  assert(k.wms.ordersShipped <= k.wms.ordersPacked, "ordersShipped must not exceed ordersPacked");
  console.log(
    `Unified WarehouseSim check (10m, 3P): trips=${k.completedTrips} picked=${k.inventory.picked} ` +
    `events=${k.wms.audit.eventsTotal} cmds=${k.wms.audit.commandsTotal} invAcc=${k.wms.inventoryAccuracy.locationAccuracyPct}%`
  );
}

// Sentry lifecycle with no initial phantom stock or random exceptions.
{
  const { InformationLayer } = require("../src/core/sim/InformationLayer");
  const { MessageBus } = require("../src/core/sim/MessageBus");
  const stock = createInventory([{ id: "F", level: 1, cells: [[0, 42]] }], ["A"], {});
  const [cell] = stock.locations.get("F");
  batchReceive(stock, [cell]);
  const bus = new MessageBus({ maxHistory: 100 });
  const w = new InformationLayer(stock, bus, () => 0.5, { enabled: false });
  const actor = { id: "P1", deviceId: "RF1" }, supervisor = { id: "S1" };
  const release = (soId, count) => w.releaseWaveBatch({
    actor, supervisor, waveId: soId, orderIds: [soId], simTime: 0,
    stops: Array.from({ length: count }, () => ({ orderId: soId, loc: cell.loc, cell })),
  }).batchId;
  const id = release("A", 2);
  const batch = w.pickBatches.get(id), so = w.salesOrders.get("A");
  const [first, second] = batch.taskIds.map(t => w.pickTasks.get(t));
  assert.deepEqual([so.status, first.status, second.status], ["OPEN", "PENDING", "PENDING"]);
  assert.equal(w.cmdScan(actor, { expectedSku: cell.key, forceWrong: true, simTime: 1 }).ok, false);
  assert.equal(w.getSystemQty(cell), 2);
  assert.equal(w.cmdScan(actor, { expectedSku: cell.key, simTime: 2 }).ok, true);
  pick(stock, cell);
  w.cmdConfirmPick(actor, { taskId: first.id, cell, simTime: 3 });
  assert.equal(first.status, "PICKED");
  assert.equal(w.getSystemQty(cell), cell.qty);
  pick(stock, cell);
  w.noteUnrecordedPhysicalMove(actor, cell, -1, 4, "missing unit");
  assert.equal(bus.recentEvents(1)[0].type, "physical.unrecorded_move");
  w.cmdReportShort(actor, supervisor, { taskId: second.id, cell, qtyFound: 0, simTime: 5 });
  assert.equal(second.status, "SHORT");
  assert.equal(w.getSystemQty(cell) - cell.qty, 1);
  w.cmdCompleteBatch(actor, id, 6);
  assert.deepEqual([batch.status, so.status, so.pickedQty, so.shortQty], ["COMPLETED", "PICKED", 1, 1]);
  const bo = w.backorders.get("A-BO");
  assert(bo && bo.qty === 1 && bo.status === "WAITING_STOCK");
  const [cc] = w.cycleCounts.values();
  assert.equal(cc.status, "PENDING");
  w.cmdCycleCount(actor, cc.id, 7);
  assert.equal(cc.variance, -1);
  assert.equal(w.getSystemQty(cell), 1);
  const [adj] = w.adjustments.values();
  assert(w.cmdApproveAdjustment(supervisor, adj.id, 8));
  assert.equal(w.cmdApproveAdjustment(supervisor, adj.id, 9), false);
  assert.equal(w.getSystemQty(cell), cell.qty);
  w.cmdPackVerify(actor, supervisor, { soId: "A", count: 1, simTime: 10 });
  assert.equal(so.status, "PACKED");
  w.cmdShipFulfill(actor, { orderIds: ["A"], simTime: 11 });
  assert.equal(so.status, "SHIPPED");

  // Sentry preconditions (docs/sim/wms-process-reference.md): complete-batch is refused while a task
  // is PENDING, and ship-fulfill requires PACKED.
  {
    const pending = release("B", 1);
    const res = w.cmdCompleteBatch(actor, pending, 12);
    assert.equal(res && res.code, "PENDING_TASKS", "complete-batch must refuse PENDING tasks");
    assert.equal(w.nextTask(pending)?.status, "PENDING");
    assert.notEqual(w.pickBatches.get(pending).status, "COMPLETED");
    release("C", 1);
    const packRes = w.cmdPackVerify(actor, supervisor, { soId: "C", count: 1, simTime: 12.5 });
    assert.equal(packRes && packRes.code, "NOT_PICKED", "OPEN order must not pack before PICKED");
    assert.equal(w.salesOrders.get("C").status, "OPEN", "OPEN order must stay OPEN after rejected pack");
    w.cmdShipFulfill(actor, { orderIds: ["C"], simTime: 13 });
    assert.equal(w.salesOrders.get("C").status, "OPEN", "OPEN order must not ship");
    assert(w.metrics.ordersPacked <= w.metrics.ordersPicked);
    assert(w.metrics.ordersShipped <= w.metrics.ordersPacked);
  }
}
