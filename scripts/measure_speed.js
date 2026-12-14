#!/usr/bin/env node
// Measure picker walking speeds during phase === "travel" (unblocked), leg speeds,
// and break down causes of slowdown (waypoint turn braking, accel, crowd slowdown, arrival tol).
const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const layout = buildHeadlessLayout(data, "CLASS-BASED", cad);

function summarize(arr) {
  if (!arr.length) return { count: 0, mean: 0, p5: 0, p50: 0, p95: 0 };
  const s = [...arr].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))];
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return {
    count: s.length,
    mean: +mean.toFixed(4),
    p5: +q(0.05).toFixed(4),
    p50: +q(0.5).toFixed(4),
    p95: +q(0.95).toFixed(4),
  };
}

function measure(pickerCount, hours = 4, seed = 9173) {
  const sim = new WarehouseSim({
    locs: layout.locs,
    refs: data.refs,
    demand,
    waves,
    skus,
    supportPoints: layout.supportPoints,
    T: layout.T,
    io: layout.io,
    zone: layout.zone,
    bounds: layout.bounds,
    doorZs: layout.doorZs,
    pickerCount,
    packStationCount: 4,
    forkliftCount: 2,
    realism: { enabled: true, seed },
  });

  const steps = Math.round((hours * 3600) / FIXED_DT);
  const tickSpeeds = [];
  const tickSpeedsNormal = []; // excluding new picker factor (walkFactor >= 0.8)
  const tickSpeedRatios = []; // actual / nominal baseSpeed
  const legSpeeds = [];
  const prevPos = new Map();
  const legTrack = new Map(); // id -> { dist, time, step }

  for (let t = 0; t < steps; t++) {
    for (const p of sim.pickers.slice(0, pickerCount)) {
      prevPos.set(p.id, { x: p.x, z: p.z, phase: p.phase, step: p.step, walked: p.walkedDistance });
    }
    sim.step(FIXED_DT);
    for (const p of sim.pickers.slice(0, pickerCount)) {
      const prev = prevPos.get(p.id);
      if (p.active && p.phase === "travel" && prev.phase === "travel" && !p.isBlocked) {
        const d = Math.hypot(p.x - prev.x, p.z - prev.z);
        const v = d / FIXED_DT;
        const nom = (sim.config.walkSpeedTrolley || 1.15) * p.walkFactor;
        tickSpeeds.push(v);
        if (p.walkFactor >= 0.8) tickSpeedsNormal.push(v);
        if (nom > 0) tickSpeedRatios.push(v / nom);

        let lt = legTrack.get(p.id);
        if (!lt || lt.step !== prev.step) {
          if (lt && lt.time > 0 && lt.dist > 0.2) legSpeeds.push(lt.dist / lt.time);
          lt = { dist: d, time: FIXED_DT, step: p.step };
          legTrack.set(p.id, lt);
        } else {
          lt.dist += d;
          lt.time += FIXED_DT;
        }
      } else {
        const lt = legTrack.get(p.id);
        if (lt && lt.time > 0 && lt.dist > 0.2) legSpeeds.push(lt.dist / lt.time);
        legTrack.delete(p.id);
      }
    }
  }

  const kpis = sim.getKpis();
  return {
    pickerCount,
    linesPerHour: kpis.productivity.linesPerHourPerPicker,
    waitPct: kpis.traffic.waitPct,
    blockedEvents: kpis.traffic.blockedEvents,
    travelTicks: summarize(tickSpeeds),
    travelTicksNonNew: summarize(tickSpeedsNormal),
    speedRatioToNominal: summarize(tickSpeedRatios),
    legs: summarize(legSpeeds),
  };
}

for (const n of [1, 3, 6, 8]) {
  const res = measure(n, 4, 9173);
  console.log(JSON.stringify(res));
}
