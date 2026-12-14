const assert = require("node:assert/strict");
const { createInventory, chooseFace, pick, replenish, receive, serviceSteps } = require("../src/core/footwear/inventory");
const { TROLLEY_CAPACITY, planWaveRoute, batchStops } = require("../src/core/footwear/routing");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
const date = process.argv.includes("--all") ? "" : waves[0][1].slice(0, 10);
assert.equal(waves.reduce((sum, w) => sum + w[2].length, 0), 215192);
assert(waves.every((w, i) => !i || w[1] >= waves[i-1][1]));
for (const [name, strategy] of Object.entries(data.strategies)) {
  const locs = data.locations.map(l => ({ ...l, cells: strategy[l.id].cells }));
  const state = createInventory(locs, data.refs, demand);
  const stock = () => state.levels.reduce((n, l) => n + l.qty, 0);
  const initial = stock();
  const repeated = createInventory(locs, data.refs, demand);
  for (const [id,cells] of state.locations) {
    const expected = repeated.locations.get(id);
    assert(cells.every((cell,i) => cell.qty === expected[i].qty));
    const cases = cells.reduce((sum,c) => sum + Math.ceil(c.qty/6), 0);
    if (cells[0].loc.level > 2) assert(cases <= 28);
  }
  let lines = 0, count = 0;
  for (const [, time, ids] of waves) {
    if (!time.startsWith(date)) break;
    count++;
    for (const id of ids) {
      lines++;
      const job = pick(state, chooseFace(state, skus[id]));
      for (const step of serviceSteps(job)) {
        if (step === "receive") receive(state, job.source);
        else {
          const before = stock();
          replenish(state, job);
          assert.equal(stock(), before);
        }
      }
      assert.equal(stock() + state.kpi.picked, initial + state.kpi.received);
    }
  }
  for (const cells of state.locations.values())
    for (const c of cells) assert(c.qty >= 0 && c.qty <= c.max);
  assert.equal(state.kpi.filled + state.kpi.short, lines);
  assert.equal(state.levels[0].max, 846 * 36);
  assert.equal(state.levels[2].max, 300 * 28 * 6);
  console.log(name, date || "all dates", count, "waves", lines, "lines", JSON.stringify(state.kpi),
    "fill %", state.levels.map(l => (100*l.qty/l.max).toFixed(1)));
}

// Verify CAD-capacity parameterization (36 small / 28 reserve cases) and wave-batch routing.
{
  const locs = data.locations.map(l => ({ ...l, cells: data.strategies["CLASS-BASED"][l.id].cells }));
  const cadState = createInventory(locs, data.refs, demand, 9173, { pickCapacity: 36, caseCapacity: 28 });
  assert.equal(cadState.levels[0].max, 846 * 36);
  assert.equal(cadState.levels[2].max, 300 * 28 * 6);
  for (const cells of cadState.locations.values()) {
    const cases = cells.reduce((sum, c) => sum + Math.ceil(c.qty / 6), 0);
    if (cells[0].loc.level > 2) assert(cases <= 28);
    else assert(cells.every(c => c.max === 2 && c.qty <= 2));
  }

  // Wave-batch support-graph routing check on first 20 waves
  const M = 3.66 / 48;
  const xs = data.locations.map(l => l.x).concat(data.supportPoints.map(p => p.x));
  const ys = data.locations.map(l => l.y).concat(data.supportPoints.map(p => p.y));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const T = { x: x => (x - cx) * M, z: y => -(y - cy) * M, len: u => u * M };
  const aisleYs = data.supportPoints.filter(p => p.label.startsWith("LC")).map(p => p.y);
  const enriched = locs.map(l => ({
    ...l,
    sx: T.x(l.x),
    sz: T.z(l.y),
    aisleY: aisleYs.reduce((b, y) => Math.abs(y - l.y) < Math.abs(b - l.y) ? y : b, aisleYs[0]),
  }));
  const inv = createInventory(enriched, data.refs, demand);
  const cc8 = data.supportPoints.find(p => p.label === "CC-08");
  const io = { x: T.x(cc8.x), z: T.z(cc8.y) };

  let totalWaveDist = 0, totalSingleDist = 0, checkedWaves = 0;
  for (const [, , ids] of waves.slice(0, 20)) {
    const stops = [];
    for (const id of ids) {
      const cell = chooseFace(inv, skus[id]);
      if (cell) stops.push({ loc: cell.loc, slot: { x: cell.loc.sx }, cell });
    }
    const batches = batchStops(stops, TROLLEY_CAPACITY);
    assert(batches.every(b => b.length <= TROLLEY_CAPACITY));
    for (const batch of batches) {
      const r1 = planWaveRoute(batch, data.supportPoints, T, io);
      const r2 = planWaveRoute(batch, data.supportPoints, T, io);
      assert.equal(r1.totalDistance, r2.totalDistance); // deterministic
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
