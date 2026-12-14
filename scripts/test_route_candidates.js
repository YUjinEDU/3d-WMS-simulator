// Route-candidate generator (footwear/routing.js) and shared propagation engine (sim/planning/propagate.js).
// Usage: node scripts/test_route_candidates.js [--measure]   (--measure: candidate statistics over all waves)
//
// Stop building follows WarehouseSim.releaseNextWave: expandWaveOrders, reserveFace per line, makeStop,
// then batchStops. No simulation runs, so nothing is picked or replenished; to keep every wave on a fresh
// inventory the reservations are cleared before each wave (reservations still apply within a wave).
const assert = require("node:assert/strict");
const { WarehouseSim, WALK_SPEED, buildHeadlessLayout } = require("../src/core/sim");
const { expandWaveOrders } = require("../src/core/sim/wms/mapping");
const {
  TROLLEY_CAPACITY, TROLLEY_TOTES, planWaveRoute, batchStops, enumerateRouteCandidates, validateCandidate,
} = require("../src/core/footwear/routing");
const { propagateCandidate, scoreCandidates } = require("../src/core/sim/planning/propagate");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const MEASURE = process.argv.includes("--measure");
const TEST_WAVES = 300;
const strip = ({ id, rank, ...route }) => route;

function setup(strategy) {
  const layout = buildHeadlessLayout(data, strategy, cad);
  const sim = new WarehouseSim({ ...layout, refs: data.refs, demand, waves, skus, realism: { enabled: true, seed: 9173 } });
  const classify = (x, z) => sim.traffic.classify(x, z).aisleId;
  return { sim, classify };
}

function waveBatches(sim, wave) {
  sim.reserved.clear();
  const orderIds = expandWaveOrders(wave);
  const stops = [];
  let short = 0;
  wave[2].forEach((skuId, i) => {
    const cell = sim.reserveFace(sim.skus[skuId]);
    if (cell) stops.push(sim.makeStop(cell, orderIds[i]));
    else short++;
  });
  return { batches: stops.length ? batchStops(stops, TROLLEY_CAPACITY, TROLLEY_TOTES) : [], short };
}

const geoKey = (c) => c.waypoints.map((w) => `${w.x},${w.z}`).join(";");
const visitKey = (p) => p.visits.map((v) => `${v.aisleId}/${v.entrySide}/${v.mode}`).join(" ");

// ---------------------------------------------------------------- generator and propagation on real waves
for (const strategy of ["RANDOM", "CLASS-BASED"]) {
  const { sim, classify } = setup(strategy);
  const n = sim.packStationCount;
  let batchCount = 0, shortLines = 0, candTotal = 0, notStrictMin = 0, nonMinimal = 0, unloadLegVisits = 0;
  for (let w = 0; w < TEST_WAVES; w++) {
    const { batches, short } = waveBatches(sim, waves[w]);
    shortLines += short;
    batches.forEach((batch, b) => {
      batchCount++;
      const unload = (w + b) % 2 ? null : (({ x, z }) => ({ x, z }))(sim.traffic.packingQueueSpot((w + b) % n));
      const cands = enumerateRouteCandidates(batch, sim.supportPoints, sim.T, sim.io, unload);
      const again = enumerateRouteCandidates(batch, sim.supportPoints, sim.T, sim.io, unload);
      const plan = planWaveRoute(batch, sim.supportPoints, sim.T, sim.io, unload);
      assert.deepStrictEqual(strip(cands[0]), plan, `wave ${w} batch ${b}: candidate 0 != planWaveRoute`);
      assert.deepStrictEqual(again, cands, "candidate list not deterministic");
      candTotal += cands.length;
      const keys = new Set();
      assert.equal(new Set(cands.map((c) => c.id)).size, cands.length, "ids not unique");
      cands.forEach((c, r) => {
        assert.equal(c.rank, r);
        assert.deepEqual(validateCandidate(c, batch, { io: sim.io, reference: cands[0] }), [], `wave ${w} ${c.id}`);
        const key = c.orderedStops.map((s) => batch.indexOf(s)).join(",") + "|" + JSON.stringify(c.waypoints);
        assert(!keys.has(key), `duplicate candidate ${c.id}`);
        keys.add(key);
        if (r > 1) {
          const p = cands[r - 1];
          const um = (x) => Math.round(x.totalDistance * 1e6);
          assert(um(p) < um(c) || (um(p) === um(c) && p.id < c.id), "candidates 1.. not ordered");
        }

        // Propagation with zero handling time: travel is the polyline at walking speed.
        const plain = propagateCandidate(c, { startTime: 100, speed: WALK_SPEED, classify });
        assert(Math.abs(plain.travelSec - c.totalDistance / WALK_SPEED) < 1e-9, "travel time != distance / speed");
        assert.equal(plain.pickSec, 0);
        assert.equal(plain.waitSec, 0);
        const covered = plain.visits.flatMap((v) => v.stops.map((s) => s.stopIndex));
        assert.deepEqual([...covered].sort((x, y) => x - y), batch.map((_, i) => i), "visits do not cover every stop once");
        assert.deepEqual(covered, batch.map((_, i) => i), "stops inside visits are not in route order");
        const wpAisles = [];
        for (const wp of c.waypoints) {
          if (wp.stopIndex < 0) continue;
          const a = classify(wp.x, wp.z);
          assert(a, "stop outside every aisle");
          if (wpAisles[wpAisles.length - 1] !== a) wpAisles.push(a);
        }
        assert.deepEqual(plain.visits.filter((v) => v.stops.length).map((v) => v.aisleId), wpAisles, "aisle visit order != waypoints");
        for (const v of plain.visits) {
          assert(v.exitTime >= v.entryTime && v.entryTime === v.arrivalTime);
          assert(Math.abs(v.exitTime - v.plannedExitTime) < 1e-9 && Math.abs(v.plannedExitTime - v.arrivalTime - v.insideSec) < 1e-9);
          if (!v.stops.length) {
            assert(v.onUnloadLeg, `zero-stop visit to ${v.aisleId} outside the unload leg`);
            unloadLegVisits++;
          }
          assert.equal(v.mode, v.entrySide === v.exitSide ? "return" : "traverse");
        }
        const seen = [];
        const waited = propagateCandidate(c, { startTime: 100, speed: WALK_SPEED, classify, waitAt: (v) => {
          assert(Number.isFinite(v.insideSec) && Number.isFinite(v.plannedExitTime), "waitAt sees no planned occupancy");
          seen.push(v.plannedExitTime - v.arrivalTime);
          return 7;
        } });
        plain.visits.forEach((v, i) => assert(Math.abs(seen[i] - v.insideSec) < 1e-9));
        assert.equal(waited.waitSec, 7 * plain.visits.length);
        assert(Math.abs(waited.durationSec - plain.durationSec - 7 * plain.visits.length) < 1e-9);
        assert(Math.abs(waited.endTime - plain.endTime - 7 * plain.visits.length) < 1e-9);
        const handled = propagateCandidate(c, { startTime: 0, speed: WALK_SPEED, classify, handlingTime: (s) => s.slot.y > 1 ? 3 : 2, setupSec: 30 });
        assert(Math.abs(handled.durationSec - (30 + plain.travelSec + handled.pickSec)) < 1e-9);
      });
      const others = cands.slice(1);
      const strict = others.every((c) => c.totalDistance > cands[0].totalDistance + 1e-9);
      if (!strict) notStrictMin++;
      const sc = scoreCandidates(cands, { startTime: 0, speed: WALK_SPEED, classify, handlingTime: (s) => s.slot.y > 1 ? 2.8 : 1.6 });
      // Without waits candidate 0 must win whenever it is strictly shortest, and also on distance ties
      // (ties go to the lowest rank), i.e. whenever no candidate is shorter.
      const minimal = others.every((c) => c.totalDistance >= cands[0].totalDistance - 1e-9);
      if (strict || minimal) assert.equal(sc.best.rank, 0, "argmin without waits is not candidate 0");
      else nonMinimal++;
    });
  }
  console.log(`${strategy}: ${TEST_WAVES} waves, ${batchCount} batches, ${candTotal} candidates, ${shortLines} short lines; candidate 0 tied on distance in ${notStrictMin} batches, longer than another in ${nonMinimal}; ${unloadLegVisits} zero-stop visits, all on the unload leg`);
}

// ---------------------------------------------------------------- constructed cases
const { sim, classify } = setup("CLASS-BASED");
const ccX = sim.traffic.ccX;

// Dedup: one aisle on one side gives the same route for both sweeps, so exactly one candidate.
const cells = [...sim.trueInventory.locations.values()].flat().filter((c) => c.loc && c.loc.sx < ccX - 3);
{
  const a = cells[0];
  const twin = cells.find((c) => c !== a && c.loc.aisleY === a.loc.aisleY && c.loc.sx !== a.loc.sx);
  const stops = [sim.makeStop(a, "o1"), sim.makeStop(twin, "o2")];
  const cands = enumerateRouteCandidates(stops, sim.supportPoints, sim.T, sim.io, null);
  assert.equal(cands.length, 1, "single-aisle batch must give one candidate");
  assert.equal(cands[0].id, "L");
}

// (a) Two left aisles; L+ and L- differ only in which aisle comes first. Aisle X (first in candidate 0)
// has a 600 s wait during an early window that only candidate 0 hits.
{
  const a = cells[0];
  const far = cells.filter((c) => Math.abs(c.loc.aisleY - a.loc.aisleY) > 100).pop();
  const stops = [sim.makeStop(a, "o1"), sim.makeStop(far, "o2")];
  const cands = enumerateRouteCandidates(stops, sim.supportPoints, sim.T, sim.io, null);
  assert.equal(cands.length, 2, "two-aisle batch must give two candidates");
  const base = { startTime: 0, speed: WALK_SPEED, classify, handlingTime: () => 2 };
  const p0 = propagateCandidate(cands[0], base), p1 = propagateCandidate(cands[1], base);
  const X = p0.visits.find((v) => v.stops.length).aisleId;
  const tx0 = p0.visits.find((v) => v.aisleId === X).arrivalTime;
  const tx1 = p1.visits.find((v) => v.aisleId === X).arrivalTime;
  assert(tx0 < tx1, "candidate 0 must reach X first");
  const windowEnd = (tx0 + tx1) / 2;
  assert.equal(scoreCandidates(cands, base).best.rank, 0, "no waits: shortest wins");
  const waitAt = (v) => (v.aisleId === X && v.arrivalTime < windowEnd ? 600 : 0);
  const sc = scoreCandidates(cands, { ...base, waitAt });
  assert.equal(sc.best.rank, 1, "engine must pick the candidate reaching X after the window");
  assert.equal(sc.scores[0].waitSec, 600);
  assert.equal(sc.scores[1].waitSec, 0);
  // A wait that is over before either arrives changes nothing.
  assert.equal(scoreCandidates(cands, { ...base, waitAt: (v) => (v.arrivalTime < tx0 / 2 ? 600 : 0) }).best.rank, 0);
  console.log(`case (a): ${cands.map((c) => c.id).join(" vs ")}, X=${X} reached at ${tx0.toFixed(1)} s vs ${tx1.toFixed(1)} s`);
}

// (b) Hand-built geometry: CC at x=0, outer corridor at x=10, one aisle at z=5, one stop at x=8.
// Return from CC (26 m) versus traverse entering from the outer corridor (30 m).
{
  const stop = { loc: { id: "s" }, slot: { x: 8 } };
  const wp = (x, z, stopIndex = -1) => ({ x, z, stopIndex });
  const mk = (id, rank, waypoints) => ({ orderedStops: [stop], waypoints, unloadWaypointIndex: -1, id, rank,
    totalDistance: waypoints.reduce((d, p, i) => (i ? d + Math.hypot(p.x - waypoints[i - 1].x, p.z - waypoints[i - 1].z) : 0), 0) });
  const ret = mk("return", 0, [wp(0, 0), wp(0, 5), wp(8, 5, 0), wp(0, 5), wp(0, 0)]);
  const trav = mk("traverse", 1, [wp(0, 0), wp(10, 0), wp(10, 5), wp(8, 5, 0), wp(0, 5), wp(0, 0)]);
  assert.equal(ret.totalDistance, 26);
  assert.equal(trav.totalDistance, 30);
  for (const c of [ret, trav]) assert.deepEqual(validateCandidate(c, [stop], { io: { x: 0, z: 0 }, reference: ret }), []);
  const fakeClassify = (x, z) => (x > 0.5 && x < 9.5 && Math.abs(z - 5) < 0.5 ? "A" : null);
  const ctx = { startTime: 0, speed: 1, classify: fakeClassify };
  const pr = propagateCandidate(ret, ctx), pt = propagateCandidate(trav, ctx);
  assert.deepEqual(pr.visits.map((v) => [v.aisleId, v.entrySide, v.exitSide, v.mode]), [["A", -1, -1, "return"]]);
  assert.deepEqual(pt.visits.map((v) => [v.aisleId, v.entrySide, v.exitSide, v.mode]), [["A", 1, -1, "traverse"]]);
  assert.equal(pr.visits[0].arrivalTime, 5);
  assert.equal(pt.visits[0].arrivalTime, 15);
  assert.equal(scoreCandidates([ret, trav], ctx).best.id, "return");
  const westWait = (v) => (v.entrySide === -1 ? 20 : 0);
  const sc = scoreCandidates([ret, trav], { ...ctx, waitAt: westWait });
  assert.equal(sc.best.id, "traverse", "a wait on west-side entries must flip the choice to the east entry");
  assert.deepEqual(sc.scores.map((s) => s.totalSec), [46, 30]);
  // Exact tie: equal cost goes to the lower rank.
  assert.equal(scoreCandidates([ret, trav], { ...ctx, waitAt: (v) => (v.entrySide === -1 ? 4 : 0) }).best.id, "return");
  // validateCandidate rejects broken candidates.
  assert.notDeepEqual(validateCandidate({ ...ret, orderedStops: [] }, [stop]), []);
  assert.notDeepEqual(validateCandidate({ ...ret, waypoints: [wp(0, 0), wp(0, 0), ...ret.waypoints.slice(1)] }, [stop]), []);
  assert.notDeepEqual(validateCandidate(trav, [stop], { io: { x: 1, z: 0 } }), []);
  console.log("case (b): return 26 m vs traverse 30 m; west-entry wait flips the choice");
}

// ---------------------------------------------------------------- measurement (all waves)
if (MEASURE) {
  const pct = (xs, q) => {
    if (!xs.length) return NaN;
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(q * s.length))];
  };
  for (const strategy of ["RANDOM", "CLASS-BASED"]) {
    const { sim: m, classify: cl } = setup(strategy);
    const bins = { 1: 0, 2: 0, "3-4": 0, "5-8": 0 };
    const visitBins = { 1: 0, 2: 0, "3-4": 0, "5-8": 0 };
    const bin = (k) => (k === 1 ? 1 : k === 2 ? 2 : k <= 4 ? "3-4" : "5-8");
    const extraAbs = [], extraRel = [], bestOtherAbs = [];
    let reversals = 0; const distBins = { 1: 0, 2: 0, "3-4": 0, "5-8": 0 };
    let batches = 0, cands = 0, geoDup = 0, sameStopsDiffWalk = 0, sameVisits = 0, zeroStopVisits = 0, notStrict = 0;
    for (const wave of waves) {
      for (const batch of waveBatches(m, wave).batches) {
        batches++;
        const cs = enumerateRouteCandidates(batch, m.supportPoints, m.T, m.io, null);
        cands += cs.length;
        bins[bin(cs.length)]++;
        const geos = new Set(cs.map(geoKey));
        for (const c of cs) {
          const rev = c.waypoints.map((w) => `${w.x},${w.z}`).reverse().join(";");
          if (rev !== geoKey(c) && geos.has(rev)) reversals++;
        }
        const dists = [...new Set(cs.map((c) => c.totalDistance.toFixed(6)))];
        distBins[bin(dists.length)]++;
        geoDup += cs.length - geos.size;
        const stopOrders = new Map();
        for (const c of cs) {
          const k = c.orderedStops.map((s) => batch.indexOf(s)).join(",");
          stopOrders.set(k, (stopOrders.get(k) || 0) + 1);
        }
        for (const v of stopOrders.values()) sameStopsDiffWalk += v - 1;
        const props = cs.map((c) => propagateCandidate(c, { startTime: 0, speed: WALK_SPEED, classify: cl }));
        for (const p of props) zeroStopVisits += p.visits.filter((v) => !v.stops.length).length;
        const vk = new Set(props.map(visitKey));
        sameVisits += cs.length - vk.size;
        visitBins[bin(vk.size)]++;
        if (cs.slice(1).some((c) => c.totalDistance <= cs[0].totalDistance + 1e-9)) notStrict++;
        const d0 = cs[0].totalDistance;
        for (const c of cs.slice(1)) {
          extraAbs.push(c.totalDistance - d0);
          extraRel.push((c.totalDistance - d0) / d0);
        }
        if (cs.length > 1) bestOtherAbs.push(cs[1].totalDistance - d0);
      }
    }
    const share = (b) => Object.entries(b).map(([k, v]) => `${k}: ${(100 * v / batches).toFixed(1)}%`).join(", ");
    console.log(`\n[measure ${strategy}] ${waves.length} waves, ${batches} batches, ${cands} candidates (${(cands / batches).toFixed(2)} per batch)`);
    console.log(`  distinct candidates per batch      ${share(bins)}`);
    console.log(`  distinct aisle-visit sequences      ${share(visitBins)}  (aisle, entry side, mode)`);
    console.log(`  extra distance, all non-0 candidates (n=${extraAbs.length}): median ${pct(extraAbs, 0.5).toFixed(2)} m (${(100 * pct(extraRel, 0.5)).toFixed(1)}%), p90 ${pct(extraAbs, 0.9).toFixed(2)} m (${(100 * pct(extraRel, 0.9)).toFixed(1)}%)`);
    const longer = extraAbs.filter((x) => x > 1e-6), longerRel = extraRel.filter((x) => x > 1e-9);
    console.log(`  extra distance, strictly longer candidates only (n=${longer.length}): median ${pct(longer, 0.5).toFixed(2)} m (${(100 * pct(longerRel, 0.5)).toFixed(1)}%), p90 ${pct(longer, 0.9).toFixed(2)} m (${(100 * pct(longerRel, 0.9)).toFixed(1)}%)`);
    console.log(`  extra distance, runner-up only (n=${bestOtherAbs.length}): median ${pct(bestOtherAbs, 0.5).toFixed(2)} m, p90 ${pct(bestOtherAbs, 0.9).toFixed(2)} m; runner-up within 1 m in ${bestOtherAbs.filter((x) => x < 1).length} batches`);
    console.log(`  distinct distances per batch        ${share(distBins)}`);
    console.log(`  candidates whose walk is another candidate's walk reversed: ${reversals} of ${cands}`);
    console.log(`  candidate 0 not strictly shortest: ${notStrict} batches`);
    console.log(`  candidates with the same walk as another (differ only in stop order): ${geoDup}`);
    console.log(`  candidates with the same stop order as another (differ only in walk): ${sameStopsDiffWalk}`);
    console.log(`  candidates with the same aisle-visit sequence as another: ${sameVisits}`);
    console.log(`  aisle visits with no stop, measured without unload point: ${zeroStopVisits}`);
  }
}

console.log("route candidates: PASS");
