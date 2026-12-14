// Unit test for src/core/sim/rngStreams.js: determinism, independence, stability, legacy compatibility.
const assert = require("node:assert/strict");
const {
  createStreams,
  makeLegacyPrng,
  makeIsolatedPrng,
  makeSfc32,
  deriveSeed,
  streamKey,
  setTraceHook,
} = require("../src/core/sim/rngStreams");

const take = (fn, n) => Array.from({ length: n }, () => fn());

function pearson(a, b) {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma, db = b[i] - mb;
    sab += da * db; saa += da * da; sbb += db * db;
  }
  return sab / Math.sqrt(saa * sbb);
}

// Chi-square over equal-width bins; with 19 dof the 0.999 quantile is 43.8.
function chiSquare(values, bins = 20) {
  const counts = new Array(bins).fill(0);
  for (const v of values) {
    assert(v >= 0 && v < 1, `value out of [0,1): ${v}`);
    counts[Math.floor(v * bins)]++;
  }
  const expected = values.length / bins;
  return counts.reduce((s, c) => s + (c - expected) ** 2 / expected, 0);
}
const CHI_LIMIT = 43.8;

// 1. Determinism: same (seed, name, entity) gives the same sequence, across instances.
{
  const a = createStreams(9173), b = createStreams(9173);
  assert.deepEqual(take(a.get("pick.time", "P3"), 500), take(b.get("pick.time", "P3"), 500));
  assert.deepEqual(take(a.get("outbound.wrap"), 500), take(b.get("outbound.wrap"), 500));
  assert.deepEqual(take(makeIsolatedPrng(9173, "outbound.wrap"), 50), take(createStreams(9173).get("outbound.wrap"), 50));
  // get() returns the same live stream for the same key, it does not restart it.
  const s = createStreams(1);
  const first = s.get("inbound.qc")();
  assert.notEqual(s.get("inbound.qc")(), first);
  assert.equal(s.counts()["inbound.qc"], 2);
  // Different seeds, names and entities give different sequences.
  assert.notDeepEqual(take(createStreams(1).get("x"), 20), take(createStreams(2).get("x"), 20));
  assert.notDeepEqual(take(createStreams(1).get("x"), 20), take(createStreams(1).get("y"), 20));
  assert.notDeepEqual(take(createStreams(1).get("x", "P1"), 20), take(createStreams(1).get("x", "P2"), 20));
  assert.notDeepEqual(take(createStreams(1).get("x"), 20), take(createStreams(1).get("x", ""), 20));
}

// 1b. Golden values: a change to the hash, warm-up, key encoding or generator step changes every isolated
// run, so it must show up here, not as a silent KPI shift.
{
  const u32 = (fn, n) => take(fn, n).map((v) => Math.round(v * 4294967296));
  // sfc32 in the PractRand reference order: first output from state (1,2,3,4) is a + b + counter = 7.
  assert.deepEqual(u32(makeSfc32(1, 2, 3, 4), 3), [7, 34, 56623200]);
  assert.deepEqual(u32(makeIsolatedPrng(9173, "pick.time", "P3"), 3), [1559462869, 2385664113, 2680003332]);
  assert.deepEqual(u32(createStreams(1).get("outbound.wrap"), 3), [3607930567, 2658741143, 2455582363]);
  assert.equal(deriveSeed(9173, "stock.initial"), 2319223240);
}

// 2. Key encoding is unambiguous.
{
  assert.equal(streamKey("pick", "P3"), "pick#P3");
  assert.equal(streamKey("pick"), "pick");
  assert.throws(() => streamKey("pick#P3"), /may not contain/);
  assert.throws(() => createStreams(1).get(""), /name required/);
  assert.notDeepEqual(take(makeIsolatedPrng(1, "pickP", "3"), 10), take(makeIsolatedPrng(1, "pick", "P3"), 10));
  assert.notDeepEqual(take(makeIsolatedPrng(1, "ab", "c"), 10), take(makeIsolatedPrng(1, "a", "bc"), 10));
  assert.notDeepEqual(take(makeIsolatedPrng(12, "3"), 10), take(makeIsolatedPrng(1, "23"), 10));
}

// 3. Distribution and independence: each stream uniform; streams uncorrelated pairwise and at lags.
{
  const N = 20000;
  const s = createStreams(9173);
  const names = ["pick.time", "pack.time", "inbound.qc", "outbound.wrap", "pick.damage"];
  const seqs = names.map((n) => take(s.get(n), N));
  const picker = ["P1", "P2", "P3", "P4"].map((p) => take(s.get("pick.time", p), N));
  const all = seqs.concat(picker);
  let maxR = 0;
  for (const v of all) {
    assert(chiSquare(v) < CHI_LIMIT, "stream not uniform");
    const mean = v.reduce((x, y) => x + y, 0) / N;
    assert(Math.abs(mean - 0.5) < 0.01, `mean ${mean}`);
  }
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      maxR = Math.max(maxR, Math.abs(pearson(all[i], all[j])));
      maxR = Math.max(maxR, Math.abs(pearson(all[i].slice(1), all[j].slice(0, -1)))); // lag 1
    }
  }
  // |r| for independent uniforms with N = 20000 has sd ~0.007; 0.035 is a five-sigma bound.
  assert(maxR < 0.035, `max |correlation| between streams ${maxR.toFixed(4)}`);
}

// 4. First draws across many names and adjacent seeds are uniform (weak hash mixing shows up here).
{
  const firstByName = Array.from({ length: 5000 }, (_, i) => createStreams(9173).get("s" + i)());
  const firstByEntity = Array.from({ length: 5000 }, (_, i) => createStreams(9173).get("pick.time", "P" + i)());
  const firstBySeed = Array.from({ length: 5000 }, (_, i) => createStreams(i).get("pick.time")());
  for (const v of [firstByName, firstByEntity, firstBySeed]) assert(chiSquare(v) < CHI_LIMIT, "first draws not uniform");
  // Adjacent seeds' first draws are not correlated with each other.
  assert(Math.abs(pearson(firstBySeed.slice(1), firstBySeed.slice(0, -1))) < 0.06);
  const derived = Array.from({ length: 2000 }, (_, i) => deriveSeed(i, "stock"));
  assert.equal(new Set(derived).size, derived.length, "derived seeds collide");
}

// 5. Stability: requesting new names or drawing other streams more never moves an existing stream.
{
  const ref = take(createStreams(42).get("pick.time", "P1"), 300);
  const s = createStreams(42);
  const p1 = s.get("pick.time", "P1");
  const got = [];
  for (let i = 0; i < 300; i++) {
    got.push(p1());
    s.get("pick.time", "P" + (i + 2))(); // a new picker appears every step
    for (let k = 0; k < i % 7; k++) s.get("pack.time")(); // another subsystem draws a varying amount
  }
  assert.deepEqual(got, ref);
  // Order of first request does not matter either.
  const t = createStreams(42);
  take(t.get("zzz"), 1000);
  assert.deepEqual(take(t.get("pick.time", "P1"), 300), ref);
}

// 6. Counters.
{
  const s = createStreams(5);
  take(s.get("a"), 3);
  take(s.get("b", "P1"), 4);
  s.get("c"); // requested, never drawn
  assert.deepEqual(s.counts(), { a: 3, "b#P1": 4, c: 0 });
  assert.deepEqual(s.names(), ["a", "b#P1", "c"]);
}

// 7. Legacy mode is exactly the simulator's original single stream, whatever names are used.
{
  // Literal copy of WarehouseSim.js makePrng (that file is not exported and must not change in stage 1).
  function warehouseSimMakePrng(seed = 9173) {
    let s = (seed >>> 0) || 1;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }
  for (const seed of [9173, 1, 0, 2 ** 32 + 5, -3, 123456789]) {
    const ref = take(warehouseSimMakePrng(seed), 2000);
    assert.deepEqual(take(makeLegacyPrng(seed), 2000), ref, `makeLegacyPrng(${seed})`);
    const s = createStreams(seed, { mode: "legacy" });
    const names = [["pick.time", "P1"], ["pack.time"], ["inbound.qc"], ["pick.time", "P2"], ["outbound.wrap", "B"]];
    const got = ref.map((_, i) => s.get(...names[i % names.length])());
    assert.deepEqual(got, ref, `legacy streams(${seed})`);
    assert.equal(Object.values(s.counts()).reduce((a, b) => a + b, 0), 2000);
    assert.equal(s.counts()["pick.time#P1"], 400);
  }
  // Pinned golden values (seed 9173; first = (9173 * 1664525 + 1013904223) mod 2^32, checked by hand) so a change to the formula itself is caught too.
  assert.deepEqual(take(makeLegacyPrng(9173), 3).map((v) => Math.round(v * 4294967296)), [3397690160, 1306549455, 2785354722]);
  assert.throws(() => createStreams(1, { mode: "other" }), /unknown mode/);
}

// 8. Trace hook sees every draw with its key and value; it does not change the values.
{
  const seen = [];
  const s = createStreams(7, { onDraw: (k, v) => seen.push([k, v]) });
  const v1 = s.get("a")(), v2 = s.get("b", "E")();
  assert.deepEqual(seen, [["a", v1], ["b#E", v2]]);
  assert.equal(v1, makeIsolatedPrng(7, "a")());
  const global = [];
  setTraceHook((k) => global.push(k));
  createStreams(7).get("c")();
  setTraceHook(null);
  createStreams(7).get("d")();
  assert.deepEqual(global, ["c"]);
}

console.log("rng streams test: PASS");
