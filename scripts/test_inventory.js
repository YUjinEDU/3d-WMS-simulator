const assert = require("node:assert/strict");
const { createInventory, chooseFace, pick, replenish, receive, serviceSteps } = require("../src/core/footwear/inventory");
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
