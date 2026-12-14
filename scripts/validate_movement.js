#!/usr/bin/env node
// Empirical pedestrian movement validator against THÖR (Zenodo 3382145, CC BY 4.0).
// Reads external THÖR Exp_*_run_*.tsv files (NEVER committed to this repo).
// Usage:
//   node scripts/validate_movement.js [path-to-thor-dir-or-tsv] [--json]
// Default data path: <repo>/external-data/thor/ (gitignored), else ~/.3d-wms-data/thor/, or THOR_DATA_DIR.
// Exits 0 cleanly with download instructions if the external dataset is absent.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { summarizeDistribution } = require("../src/core/sim/parameters");
const { TrafficGrid } = require("../src/core/footwear/TrafficGrid");

const REPO_THOR_DIR = path.join(__dirname, "..", "external-data", "thor");
const DEFAULT_THOR_DIR = process.env.THOR_DATA_DIR
  || (fs.existsSync(REPO_THOR_DIR) ? REPO_THOR_DIR : path.join(os.homedir(), ".3d-wms-data", "thor"));
const jsonOnly = process.argv.includes("--json");
const cliPath = process.argv.slice(2).find((a) => !a.startsWith("--")) || DEFAULT_THOR_DIR;

function printDownloadInstructions(targetPath) {
  const msg = [
    `[validate_movement] THÖR dataset not found at: ${targetPath}`,
    "Skipping empirical movement validation (exit 0).",
    "",
    "To run this validator, download THÖR (CC BY 4.0) from Zenodo:",
    "  https://zenodo.org/records/3382145",
    `Place one or more Exp_*_run_*.tsv files in: ${DEFAULT_THOR_DIR}`,
    "Or pass an explicit path:",
    "  node scripts/validate_movement.js /path/to/thor_dir_or_Exp_1_run_1.tsv",
    "(Do NOT commit external dataset files into the repository.)",
  ].join("\n");
  if (jsonOnly) {
    console.log(JSON.stringify({ skipped: true, reason: "THOR_DATA_MISSING", path: targetPath }));
  } else {
    console.log(msg);
  }
}

function resolveTsvFiles(targetPath) {
  if (!fs.existsSync(targetPath)) return [];
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) return targetPath.toLowerCase().endsWith(".tsv") ? [targetPath] : [];
  return fs.readdirSync(targetPath)
    .filter((f) => /^Exp_\d+_run_\d+\.tsv$/i.test(f) || f.toLowerCase().endsWith(".tsv"))
    .sort()
    .map((f) => path.join(targetPath, f));
}

// Parse a THÖR Qualisys TSV file (100 Hz, millimetres, 0.000 = occluded) into 10 Hz helmet centroids (metres).
function parseThorTsv(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);

  let freq = 100;
  let headerIdx = -1;
  for (let i = 0; i < Math.min(30, lines.length); i++) {
    const ln = lines[i];
    if (ln.startsWith("FREQUENCY\t")) {
      const f = Number(ln.split("\t")[1]);
      if (Number.isFinite(f) && f > 0) freq = f;
    }
    if (ln.startsWith("Frame\tTime\t")) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) {
    throw new Error(`Unrecognized THÖR TSV format (missing Frame\\tTime header): ${filePath}`);
  }

  const cols = lines[headerIdx].split("\t");
  // Group X/Y column indices by human helmet prefix (Helmet_2 .. Helmet_10; skip Velodyne robot / obstacles)
  const helmetCols = new Map();
  for (let c = 2; c < cols.length - 1; c++) {
    const m = /^(Helmet_\d+)\s*-\s*\d+\s+X$/i.exec(cols[c].trim());
    if (!m) continue;
    const yName = cols[c + 1] ? cols[c + 1].trim() : "";
    if (!yName.endsWith("Y")) continue;
    const id = m[1];
    if (!helmetCols.has(id)) helmetCols.set(id, []);
    helmetCols.get(id).push({ xi: c, yi: c + 1 });
  }

  const helmetIds = [...helmetCols.keys()].sort();
  const stride = Math.max(1, Math.round(freq / 10)); // downsample to ~10 Hz
  const dt = stride / freq;
  const frames = [];

  for (let i = headerIdx + 1; i < lines.length; i += stride) {
    const ln = lines[i];
    if (!ln) continue;
    const parts = ln.split("\t");
    if (parts.length < 4) continue;
    const time = Number(parts[1]);
    if (!Number.isFinite(time)) continue;

    const agents = new Map();
    for (const id of helmetIds) {
      const markers = helmetCols.get(id);
      let sx = 0, sy = 0, cnt = 0;
      for (const { xi, yi } of markers) {
        const xv = Number(parts[xi]);
        const yv = Number(parts[yi]);
        // THÖR encodes missing/occluded markers as 0.000 (or NaN)
        if (Number.isFinite(xv) && Number.isFinite(yv) && (Math.abs(xv) > 1e-3 || Math.abs(yv) > 1e-3)) {
          sx += xv;
          sy += yv;
          cnt++;
        }
      }
      if (cnt > 0) {
        agents.set(id, { x: sx / cnt / 1000, y: sy / cnt / 1000 });
      }
    }
    frames.push({ time, agents });
  }

  return {
    file: path.basename(filePath),
    freqHz: freq,
    sampledHz: +(freq / stride).toFixed(1),
    dt,
    helmetIds,
    frames,
  };
}

// Compute speed distribution (v > 0.3 m/s), minimum pairwise separation in passing encounters, and path efficiency.
function analyzeTrajectories(frames, agentIds, dt) {
  const speeds = [];
  const encounterMins = [];
  const pathEfficiencies = [];

  const prevPos = new Map(); // id -> { x, y, time }
  const curVel = new Map();  // id -> { speed, vx, vy }
  const bouts = new Map();   // id -> { startX, startY, lastX, lastY, lastTime, walked }
  const activeEncounters = new Map(); // "idA|idB" -> { minDist, hadMotion, lastTime }

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

  const flushBout = (id) => {
    const b = bouts.get(id);
    if (!b) return;
    const straight = Math.hypot(b.lastX - b.startX, b.lastY - b.startY);
    if (straight >= 2.0 && b.walked >= 2.0) {
      pathEfficiencies.push(Math.min(1.0, straight / b.walked));
    }
    bouts.delete(id);
  };

  for (const frame of frames) {
    const t = frame.time;
    curVel.clear();

    // 1. Update per-agent velocities and moving bouts
    for (const id of agentIds) {
      const pos = frame.agents.get(id);
      if (!pos) {
        const b = bouts.get(id);
        if (b && t - b.lastTime > 0.5) flushBout(id);
        prevPos.delete(id);
        continue;
      }
      if (pos.x < minX) minX = pos.x;
      if (pos.x > maxX) maxX = pos.x;
      if (pos.y < minY) minY = pos.y;
      if (pos.y > maxY) maxY = pos.y;

      const prev = prevPos.get(id);
      if (prev) {
        const stepDt = t - prev.time;
        if (stepDt > 0 && stepDt <= Math.max(0.25, dt * 2.5)) {
          const dx = pos.x - prev.x;
          const dy = pos.y - prev.y;
          const stepDist = Math.hypot(dx, dy);
          const v = stepDist / stepDt;
          // Filter occlusion marker-centroid jumps (> 3.0 m/s)
          if (v <= 3.0) {
            curVel.set(id, { speed: v, vx: dx / stepDt, vy: dy / stepDt });
            if (v > 0.3) {
              speeds.push(v);
              let b = bouts.get(id);
              if (!b || t - b.lastTime > 0.5) {
                if (b) flushBout(id);
                b = { startX: prev.x, startY: prev.y, lastX: pos.x, lastY: pos.y, lastTime: t, walked: stepDist };
                bouts.set(id, b);
              } else {
                b.walked += stepDist;
                b.lastX = pos.x;
                b.lastY = pos.y;
                b.lastTime = t;
              }
            } else {
              const b = bouts.get(id);
              if (b && t - b.lastTime > 0.5) flushBout(id);
            }
          } else {
            flushBout(id);
          }
        } else {
          flushBout(id);
        }
      }
      prevPos.set(id, { x: pos.x, y: pos.y, time: t });
    }

    // 2. Pairwise passing encounters (approach within 3.0 m while moving; close when separated > 3.5 m or missing > 2 s)
    const present = [...frame.agents.keys()].sort();
    for (let i = 0; i < present.length; i++) {
      for (let j = i + 1; j < present.length; j++) {
        const a = present[i];
        const b = present[j];
        const pa = frame.agents.get(a);
        const pb = frame.agents.get(b);
        const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
        const key = `${a}|${b}`;
        const va = curVel.get(a);
        const vb = curVel.get(b);
        const moving = (va && va.speed > 0.3) || (vb && vb.speed > 0.3);

        const enc = activeEncounters.get(key);
        if (d < 3.0) {
          if (!enc) {
            activeEncounters.set(key, { minDist: d, hadMotion: moving, lastTime: t });
          } else {
            if (d < enc.minDist) enc.minDist = d;
            if (moving) enc.hadMotion = true;
            enc.lastTime = t;
          }
        } else if (enc && d >= 3.5) {
          if (enc.hadMotion && enc.minDist > 0.05) encounterMins.push(enc.minDist);
          activeEncounters.delete(key);
        }
      }
    }

    // Close stale encounters (occlusion/exit > 2 s)
    for (const [key, enc] of activeEncounters.entries()) {
      if (t - enc.lastTime > 2.0) {
        if (enc.hadMotion && enc.minDist > 0.05) encounterMins.push(enc.minDist);
        activeEncounters.delete(key);
      }
    }
  }

  for (const id of [...bouts.keys()]) flushBout(id);
  for (const enc of activeEncounters.values()) {
    if (enc.hadMotion && enc.minDist > 0.05) encounterMins.push(enc.minDist);
  }

  const sepSummary = summarizeDistribution(encounterMins);
  sepSummary.min = encounterMins.length ? +Math.min(...encounterMins).toFixed(3) : 0;

  return {
    durationSec: frames.length > 1 ? +(frames[frames.length - 1].time - frames[0].time).toFixed(1) : 0,
    roomExtentM: Number.isFinite(minX)
      ? { widthX: +(maxX - minX).toFixed(2), lengthY: +(maxY - minY).toFixed(2) }
      : null,
    speedMps: summarizeDistribution(speeds),
    passingMinSeparationM: sepSummary,
    pathEfficiency: summarizeDistribution(pathEfficiencies),
  };
}

// Seeded deterministic PRNG (Mulberry32)
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Simulate open-area pedestrian motion in the same THÖR room footprint (8.4 m x 18.8 m) for comparison.
function runSimOpenRoomBenchmark(agentCount = 9, durationSec = 300, dt = 0.1, seed = 9173) {
  let movementModule = null;
  try {
    movementModule = require("../src/core/sim/movement");
  } catch (e) {
    if (e.code !== "MODULE_NOT_FOUND") throw e;
  }

  const roomW = 8.4;
  const roomL = 18.8;
  const rng = makeRng(seed);
  const grid = new TrafficGrid({
    supportPoints: [
      { label: "LC-1", x: -roomW / 2, y: 0 },
      { label: "CC-1", x: 0, y: 0 },
      { label: "RC-1", x: roomW / 2, y: 0 },
    ],
    T: { x: (v) => v, z: (v) => v },
    io: { x: 0, z: 0 },
    zone: { x0: -roomW / 2, x1: roomW / 2, z0: -roomL / 2, z1: roomL / 2 },
    bounds: { west: -roomW / 2, east: roomW / 2, north: -roomL / 2, south: roomL / 2 },
    doorZs: [0],
  });

  // 10 perimeter goal points mirroring THÖR's multi-goal lab room
  const goals = [
    { x: -3.4, y: -8.2 }, { x: 0.0, y: -8.4 }, { x: 3.4, y: -8.2 },
    { x: -3.5, y: -2.5 }, { x: 3.5, y: -2.5 },
    { x: -3.5, y: 2.5 }, { x: 3.5, y: 2.5 },
    { x: -3.4, y: 8.2 }, { x: 0.0, y: 8.4 }, { x: 3.4, y: 8.2 },
  ];

  const pickGoal = (curIdx) => {
    let idx = Math.floor(rng() * goals.length);
    if (idx === curIdx) idx = (idx + 1) % goals.length;
    return idx;
  };

  const agents = Array.from({ length: agentCount }, (_, i) => {
    const startIdx = i % goals.length;
    const gIdx = pickGoal(startIdx);
    const speedFactor = 0.85 + rng() * 0.30; // ±15% around base walkSpeedTrolley (1.02 m/s)
    return {
      id: `A${i + 1}`,
      active: true,
      x: goals[startIdx].x + (rng() - 0.5) * 0.4,
      z: goals[startIdx].y + (rng() - 0.5) * 0.4,
      goalIdx: gIdx,
      baseSpeed: 1.02 * speedFactor,
      dwell: 0,
    };
  });

  const motion = movementModule && movementModule.Movement ? new movementModule.Movement(seed) : null;
  const frames = [];
  const steps = Math.round(durationSec / dt);
  for (let s = 0; s <= steps; s++) {
    const t = +(s * dt).toFixed(3);
    const snap = new Map();
    for (const a of agents) snap.set(a.id, { x: a.x, y: a.z });
    frames.push({ time: t, agents: snap });

    const peers = motion ? motion.snapshot(agents) : agents;
    for (const a of agents) {
      if (a.dwell > 0) {
        if (motion) motion.stop(a.id);
        a.dwell -= dt;
        continue;
      }
      const g = goals[a.goalIdx];
      const dx = g.x - a.x;
      const dz = g.y - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.45) {
        if (motion) motion.stop(a.id);
        a.goalIdx = pickGoal(a.goalIdx);
        a.dwell = 0.5 + rng() * 1.5;
        continue;
      }
      if (motion) {
        const res = motion.step({ id: a.id, x: a.x, z: a.z }, peers, { x: g.x, z: g.y }, dt, a.baseSpeed);
        a.x = Math.max(-roomW / 2 + 0.3, Math.min(roomW / 2 - 0.3, res.nx));
        a.z = Math.max(-roomL / 2 + 0.3, Math.min(roomL / 2 - 0.3, res.nz));
      } else if (movementModule && typeof movementModule.step === "function") {
        const res = movementModule.step(a, agents, dt, { goalX: g.x, goalZ: g.y });
        const vx = res && Number.isFinite(res.vx) ? res.vx : (dx / dist) * a.baseSpeed;
        const vz = res && Number.isFinite(res.vz) ? res.vz : (dz / dist) * a.baseSpeed;
        a.x = Math.max(-roomW / 2 + 0.3, Math.min(roomW / 2 - 0.3, a.x + vx * dt));
        a.z = Math.max(-roomL / 2 + 0.3, Math.min(roomL / 2 - 0.3, a.z + vz * dt));
      } else {
        const av = grid.computeOpenAvoidance(a, dx, dz, a.baseSpeed, agents);
        a.x = Math.max(-roomW / 2 + 0.3, Math.min(roomW / 2 - 0.3, a.x + av.vx * dt));
        a.z = Math.max(-roomL / 2 + 0.3, Math.min(roomL / 2 - 0.3, a.z + av.vz * dt));
      }
    }
  }

  return {
    engine: movementModule ? "src/core/sim/movement" : "TrafficGrid.computeOpenAvoidance (movement module not yet merged)",
    movementModulePresent: Boolean(movementModule),
    agentCount,
    roomM: { widthX: roomW, lengthY: roomL },
    metrics: analyzeTrajectories(frames, agents.map((a) => a.id), dt),
  };
}

function main() {
  const files = resolveTsvFiles(cliPath);
  if (!files.length) {
    printDownloadInstructions(cliPath);
    process.exit(0);
  }

  const thorRuns = files.map((file) => {
    const parsed = parseThorTsv(file);
    const metrics = analyzeTrajectories(parsed.frames, parsed.helmetIds, parsed.dt);
    return {
      file: parsed.file,
      helmets: parsed.helmetIds.length,
      freqHz: parsed.freqHz,
      sampledHz: parsed.sampledHz,
      ...metrics,
    };
  });

  // Aggregate metrics across all supplied THÖR runs if multiple files exist
  const simBench = runSimOpenRoomBenchmark(
    Math.max(2, thorRuns[0].helmets || 9),
    300,
    0.1,
    9173
  );

  const report = {
    dataset: "THÖR (Zenodo 3382145, CC BY 4.0)",
    sourcePath: cliPath,
    thorRuns,
    simulatorBaseline: simBench,
  };

  if (jsonOnly) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log("=== Empirical Movement Validation: THÖR (Zenodo 3382145, CC BY 4.0) ===");
  for (const r of thorRuns) {
    console.log(`\nTHÖR file: ${r.file} (${r.helmets} helmets, ${r.durationSec}s @ ${r.sampledHz} Hz, extent ${r.roomExtentM?.widthX}m x ${r.roomExtentM?.lengthY}m)`);
    console.log(`  Speed (v>0.3 m/s, n=${r.speedMps.count}): p5=${r.speedMps.p5}  p50=${r.speedMps.p50}  p95=${r.speedMps.p95}  mean=${r.speedMps.mean} m/s`);
    console.log(`  Passing min separation (n=${r.passingMinSeparationM.count}): min=${r.passingMinSeparationM.min}  p5=${r.passingMinSeparationM.p5}  p50=${r.passingMinSeparationM.p50}  p95=${r.passingMinSeparationM.p95}  mean=${r.passingMinSeparationM.mean} m`);
    console.log(`  Path efficiency >=2m bouts (n=${r.pathEfficiency.count}): p5=${r.pathEfficiency.p5}  p50=${r.pathEfficiency.p50}  p95=${r.pathEfficiency.p95}  mean=${r.pathEfficiency.mean}`);
  }

  console.log(`\nSimulator open-room baseline (${simBench.engine}):`);
  if (!simBench.movementModulePresent) {
    console.log("  Note: src/core/sim/movement is not present on this branch yet — showing TrafficGrid open-area baseline only (no parameters tuned).");
  }
  const m = simBench.metrics;
  console.log(`  Room: ${simBench.roomM.widthX}m x ${simBench.roomM.lengthY}m, ${simBench.agentCount} agents, ${m.durationSec}s @ 10 Hz`);
  console.log(`  Speed (v>0.3 m/s, n=${m.speedMps.count}): p5=${m.speedMps.p5}  p50=${m.speedMps.p50}  p95=${m.speedMps.p95}  mean=${m.speedMps.mean} m/s`);
  console.log(`  Passing min separation (n=${m.passingMinSeparationM.count}): min=${m.passingMinSeparationM.min}  p5=${m.passingMinSeparationM.p5}  p50=${m.passingMinSeparationM.p50}  p95=${m.passingMinSeparationM.p95}  mean=${m.passingMinSeparationM.mean} m`);
  console.log(`  Path efficiency >=2m bouts (n=${m.pathEfficiency.count}): p5=${m.pathEfficiency.p5}  p50=${m.pathEfficiency.p50}  p95=${m.pathEfficiency.p95}  mean=${m.pathEfficiency.mean}`);
}

main();
