// The trace of a run for the answer page's three rooms (lab/lib/trace.js) changes nothing and stays small:
//   - the example day (src/ask/examples/footwear-2023-01-12.csv) as the people answer runs it, for one crew and one try,
//     run twice by the engine, once with the tracer reading every step: the state digests at the end are the same, and so
//     are the finish and the record
//   - the trace read back: one sample every few seconds, every picker on the floor, the orders packed at the end are the
//     run's own count
//   - its size, and what that makes for a day of 8 hours and 8 pickers
// One simulator process, two runs of the example day (about 20 s of CPU).
//   node scripts/test_race.js [--pickers 3] [--seed 1]
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const zlib = require("node:zlib");

const ROOT = path.resolve(__dirname, "..");
const FILE = "src/ask/examples/footwear-2023-01-12.csv";
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : Number(args[i + 1]); };

/** The job the people answer runs for this file, crew and try (lab/tools/people.js: question.js base(), spec.js freeze). */
function jobFor(pickers, packers, seed) {
  const { freeze, readTextInfo } = require("../lab/lib/spec");
  const { floor } = require("../lab/lib/engine");
  const { open } = require("../lab/lib/question");
  const { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {});
  const q = open(readTextInfo(FILE, ROOT), { file: FILE }, warehouse), day = q.forDay(q.asks[0]);
  return { frozen: freeze({ ...q.base(FILE, day, { packers }), pickers, packers, seed }, ROOT), day };
}

function main() {
  const { runJob } = require("../lab/lib/engine");
  const { stateDigest } = require("./research/sim_clone");
  const { summarize } = require("../lab/lib/crew");
  const { tracer, readTrace } = require("../lab/lib/trace");
  const pickers = opt("pickers", 3), packers = opt("packers", 4), seed = opt("seed", 1);
  const { frozen, day } = jobFor(pickers, packers, seed);
  const run = (onStep) => { let digest = null, sim = null; const record = runJob(frozen.job, frozen.inputs, (w) => { digest = stateDigest(w.sim).all; sim = w.sim; }, onStep); return { record, digest, sim }; };
  const cpu0 = process.cpuUsage();
  const bare = run(), t = tracer(), traced = run(t.onStep), trace = t.result();
  const cpu = process.cpuUsage(cpu0);
  let checks = 0;
  const ok = (c, m) => { assert.ok(c, m); checks++; };
  ok(bare.digest === traced.digest, `the state digest with the tracer differs: ${bare.digest} and ${traced.digest}`);
  const a = summarize(bare.record, day.arrivals, day.pairsOf), b = summarize(traced.record, day.arrivals, day.pairsOf);
  ok(a.packedAt === b.packedAt && a.packedAt !== null, `the finish differs: ${a.packedAt} and ${b.packedAt}`);
  assert.deepEqual(JSON.parse(JSON.stringify(traced.record)), JSON.parse(JSON.stringify(bare.record)), "the record with the tracer differs"); checks++;

  const r = readTrace(trace), endSec = r.at(trace.frames - 1);
  ok(trace.people.length === pickers && trace.people.every((p) => p.s.length === trace.frames && p.x.length === trace.frames), "a sample of every picker at every step of the trace");
  ok(r.packed.at(-1) === traced.sim.wms.metrics.ordersPacked && r.came.at(-1) === trace.total, `orders packed ${r.packed.at(-1)} of ${trace.total}, the run packed ${traced.sim.wms.metrics.ordersPacked}`);
  ok(trace.floor.racks.length > 20 && trace.floor.tables.length === packers, `the floor: ${trace.floor.racks.length} racks, ${trace.floor.tables.length} benches`);
  // within the racks' own extent, a few metres round (the start and the benches lie beside the racks)
  const box = trace.floor.racks.reduce((b, [x0, z0, x1, z1]) => [Math.min(b[0], x0, x1), Math.min(b[1], z0, z1), Math.max(b[2], x0, x1), Math.max(b[3], z0, z1)], [Infinity, Infinity, -Infinity, -Infinity]).map((v) => v / 10);
  const xs = r.people.flatMap((p) => p.x), zs = r.people.flatMap((p) => p.z), seen = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
  ok(seen[0] > box[0] - 8 && seen[1] > box[1] - 8 && seen[2] < box[2] + 8 && seen[3] < box[3] + 8, `positions ${seen.map((v) => v.toFixed(1))} on the floor of the racks ${box.map((v) => v.toFixed(1))} (m)`);
  console.log(`floor: racks ${box.map((v) => v.toFixed(1)).join(", ")} m; pickers seen ${seen.map((v) => v.toFixed(1)).join(", ")} m`);
  ok(r.people.some((p) => p.s.includes("1")) && r.people.every((p) => p.s.includes("0")), "every picker is on a trip some time, and someone waits");

  const json = JSON.stringify(trace), raw = Buffer.byteLength(json), packed = zlib.gzipSync(json, { level: 9 }).length;
  const perPickerHour = packed / pickers / (endSec / 3600);
  console.log(`trace: ${pickers} pickers, ${trace.frames} samples every ${trace.everySec} s over ${(endSec / 3600).toFixed(1)} h: ${raw} bytes, ${packed} gzipped`);
  console.log(`a day of 8 hours and 8 pickers: about ${Math.round((perPickerHour * 8 * 8) / 1024)} kB gzipped, ${Math.round((raw / pickers / (endSec / 3600)) * 64 / 1024)} kB as it is`);
  console.log(`CPU ${((cpu.user + cpu.system) / 1e6).toFixed(1)} s for two runs; test_race: ${checks} checks passed`);
}
main();
