#!/usr/bin/env node
// Research data logger (read-only on the sim): records what a dispatch-time planner could know and what
// then actually happened in the aisles, so an aisle-occupancy predictor can be trained and evaluated.
//
// One JSON-lines file per run:
//   {"type":"meta", ...}                                   run configuration and the aisle list
//   {"type":"dispatch", t, picker, trip, stops:[{aisle,x}], aisles:[...], plannedDist, waveId}
//       the plan handed to a picker (issued plans = information level L1)
//   {"type":"pick", t, picker, trip, stop, aisle}          scan event at a confirmed pick (level L2)
//   {"type":"tripEnd", t, picker, trip, cancelled}
//   {"type":"occ", t, a:{aisleId:[pickerIds]}, f:{aisleId:forkliftId}, pos:{pickerId:[x,z,aisleId|null,phase]}}
//       ground truth every --sample seconds (true positions = level L3), plus forklift aisle locks
//
// Usage:
//   node scripts/research/log_occupancy.js --strategy RANDOM --pickers 6 --seed 9173 --hours 4 --out <dir>
//   node scripts/research/log_occupancy.js --matrix --seeds 1-40 --pickers 3,4,6,8 --strategies RANDOM --jobs 16 --out <dir>
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { fork } = require("node:child_process");

const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
};
const flag = (name) => process.argv.includes("--" + name);
const list = (s) => String(s).split(",").map((x) => x.trim()).filter(Boolean);
function seedList(s) {
  const out = [];
  for (const part of list(s)) {
    const m = /^(\d+)-(\d+)$/.exec(part);
    if (m) for (let k = Number(m[1]); k <= Number(m[2]); k++) out.push(k);
    else out.push(Number(part));
  }
  return out;
}

const outDir = path.resolve(arg("out", path.join(os.tmpdir(), "wms-research", "occupancy")));

function runOne({ strategy, pickers, seed, hours, sample, realism }) {
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../../src/core/sim");
  const data = require("../../data/footwear.json");
  const { demand, waves, skus } = require("../../data/waves.json");
  let cad = null;
  try { cad = require("../../data/cad_layout.json"); } catch (e) { /* optional */ }

  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `occ_${strategy}_${pickers}P_s${seed}_${hours}h.jsonl`);
  const lines = [];
  const emit = (o) => lines.push(JSON.stringify(o));
  const r2 = (v) => Math.round(v * 100) / 100;

  const trips = new Map(); // picker id -> trip counter
  let sim = null;
  const aisleOf = (x, z) => sim.traffic.classify(x, z).aisleId || null;
  const stopAisle = (s) => aisleOf(s.slot.x, s.aisleZ);

  const callbacks = {
    onPickerWaveStart: (p) => {
      const trip = (trips.get(p.id) || 0) + 1;
      trips.set(p.id, trip);
      const stops = p.orderedStops.map((s) => ({ aisle: stopAisle(s), x: r2(s.slot.x) }));
      const aisles = [];
      for (const s of stops) if (aisles[aisles.length - 1] !== s.aisle) aisles.push(s.aisle);
      emit({ type: "dispatch", t: sim.simTime, picker: p.id, trip, waveId: p.waveId, stops, aisles,
        plannedDist: r2(p.plannedDistance), setup: r2(p.setupDuration), ideal: r2(p.idealDuration) });
    },
    onPickerPickComplete: (p, stop) => {
      emit({ type: "pick", t: sim.simTime, picker: p.id, trip: trips.get(p.id) || 0, stop: p.stopCursor, aisle: stopAisle(stop) });
    },
    onPickerWaveComplete: (p, info) => {
      emit({ type: "tripEnd", t: sim.simTime, picker: p.id, trip: trips.get(p.id) || 0, cancelled: Boolean(info && info.cancelled),
        actual: r2(p.actualDuration) });
    },
  };

  sim = new WarehouseSim({
    ...buildHeadlessLayout(data, strategy, cad),
    refs: data.refs, demand, waves, skus,
    pickerCount: pickers, packStationCount: 4, forkliftCount: 2,
    realism: { enabled: realism, seed },
    callbacks,
  });

  // Aisle list with centre lines, from the locations (stable across runs of one layout).
  const aisleMeta = new Map();
  for (const loc of sim.locs) {
    if (loc.level !== 1) continue;
    const z = sim.T.z(loc.aisleY);
    const id = aisleOf(loc.sx, z);
    if (!id) continue;
    const m = aisleMeta.get(id) || { id, z: r2(z), x0: Infinity, x1: -Infinity };
    m.x0 = Math.min(m.x0, r2(loc.sx));
    m.x1 = Math.max(m.x1, r2(loc.sx));
    aisleMeta.set(id, m);
  }
  emit({ type: "meta", strategy, pickers, seed, hours, sample, realism, tick: FIXED_DT,
    io: { x: r2(sim.io.x), z: r2(sim.io.z) }, aisles: [...aisleMeta.values()] });

  const steps = Math.round((hours * 3600) / FIXED_DT);
  const every = Math.max(1, Math.round(sample / FIXED_DT));
  for (let i = 0; i < steps; i++) {
    sim.step(FIXED_DT);
    if (i % every) continue;
    const a = {}, pos = {}, f = {};
    for (const p of sim.pickers.slice(0, pickers)) {
      const id = p.active ? aisleOf(p.x, p.z) : null;
      pos[p.id] = [r2(p.x), r2(p.z), id, p.phase];
      if (id) (a[id] = a[id] || []).push(p.id);
    }
    for (const [id, st] of sim.traffic.aisles) if (st.forklift) f[id] = st.forklift;
    emit({ type: "occ", t: sim.simTime, a, f, pos });
  }
  const k = sim.getKpis();
  emit({ type: "end", picked: k.inventory.picked, trips: k.completedTrips, waitPct: k.traffic.waitPct,
    closure: k.unitLedger ? k.unitLedger.closure : null });
  fs.writeFileSync(file, lines.join("\n") + "\n");
  return { file, lines: lines.length, picked: k.inventory.picked };
}

async function runMatrix() {
  const strategies = list(arg("strategies", "RANDOM"));
  const pickerCounts = list(arg("pickers", "3,4,6,8")).map(Number);
  const seeds = seedList(arg("seeds", "1-20"));
  const hours = Number(arg("hours", 4));
  const sample = Number(arg("sample", 5));
  const realism = String(arg("realism", "on")) !== "off";
  const jobs = Math.max(1, Number(arg("jobs", Math.max(1, os.cpus().length - 4))));
  const queue = [];
  for (const strategy of strategies) for (const pickers of pickerCounts) for (const seed of seeds) {
    queue.push({ strategy, pickers, seed, hours, sample, realism });
  }
  const total = queue.length;
  let done = 0, failed = 0;
  const t0 = Date.now();
  await new Promise((resolve) => {
    const next = () => {
      const job = queue.shift();
      if (!job) { if (done + failed === total) resolve(); return; }
      const child = fork(__filename, ["--child", JSON.stringify(job), "--out", outDir], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
      child.on("exit", (code) => {
        if (code === 0) done++; else { failed++; console.error("FAILED", JSON.stringify(job)); }
        if ((done + failed) % 20 === 0 || done + failed === total) {
          console.log(`${done + failed}/${total} runs (${failed} failed) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
        }
        next();
      });
    };
    for (let i = 0; i < Math.min(jobs, total); i++) next();
  });
  console.log(`wrote ${done} files to ${outDir}`);
  process.exit(failed ? 1 : 0);
}

if (flag("child")) {
  runOne(JSON.parse(arg("child")));
} else if (flag("matrix")) {
  runMatrix();
} else {
  const res = runOne({
    strategy: String(arg("strategy", "RANDOM")).toUpperCase(), pickers: Number(arg("pickers", 6)), seed: Number(arg("seed", 9173)),
    hours: Number(arg("hours", 4)), sample: Number(arg("sample", 5)), realism: String(arg("realism", "on")) !== "off",
  });
  console.log(`${res.file}: ${res.lines} lines, ${res.picked} picked`);
}
