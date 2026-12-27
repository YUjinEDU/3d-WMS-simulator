"use strict";
// Writes src/ask/answers/race.json: the three rooms of the example answer (answers/cli/example.json), traced, so that the
// page moves in its first seconds before anybody has dropped a file. The crews and the try come from lab/lib/race.js
// raceOf; each is run by the engine with the people tool's own job (question.js base(), spec.js freeze) and the tracer
// (lab/lib/trace.js). A crew the answer tried on that seed must end at the answer's minute, or this stops: make the
// answer again first (lab/cli.js people, then src/ask/make/answers.js), then this.
//   node src/ask/make/race.js          about 15 s of CPU, one simulator process
//   node src/ask/make/race.js --check  exit 1 if race.json is not what the example answer gives (runs the same)
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "../../.."), FILE = "src/ask/examples/footwear-2023-01-12.csv";
const OUT = path.join(__dirname, "../answers/race.json"), CLI = path.join(__dirname, "../answers/cli/example.json");

function build() {
  const { freeze, readTextInfo } = require("../../../lab/lib/spec");
  const { floor } = require("../../../lab/lib/engine");
  const { open } = require("../../../lab/lib/question");
  const { raceOf, traced } = require("../../../lab/lib/race");
  const answer = JSON.parse(fs.readFileSync(CLI, "utf8")), plan = raceOf(answer);
  if (!plan) throw Error("the example answer names no crew; there is no race to show");
  const { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {});
  const q = open(readTextInfo(FILE, ROOT), { file: FILE }, warehouse), day = q.forDay(q.asks[0]);
  const crews = plan.crews.map((c) => {
    const frozen = freeze({ ...q.base(FILE, day, { packers: c.packers }), pickers: c.pickers, packers: c.packers, seed: plan.seed }, ROOT);
    const run = traced(frozen, day);
    if (run.status !== "ok" || !run.finished) throw Error(`${c.pickers} pickers: the run is ${run.status}${run.finished ? "" : ", not finished"}`);
    if (c.tried && Math.abs(run.packedAt - c.packedAt) > 0.01) throw Error(`${c.pickers} pickers, try ${plan.seed}: the answer's minute ${c.packedAt}, this run ${run.packedAt}`);
    return { ...c, packedAt: Math.round(run.packedAt * 100) / 100, trace: run.trace };
  });
  return { _: "Written by src/ask/make/race.js from answers/cli/example.json; never typed.", source: answer.answer, origin: plan.origin, seed: plan.seed, seeds: plan.seeds,
    answer: plan.answer, packers: plan.packers, crews };
}

if (require.main === module) {
  const text = JSON.stringify(build()) + "\n";
  if (process.argv.includes("--check")) {
    const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8").replace(/\r\n/g, "\n") : "";
    if (now !== text) { console.error("src/ask/answers/race.json is not what the example answer gives: run node src/ask/make/race.js"); process.exit(1); }
    console.log("race.json up to date");
  } else {
    fs.writeFileSync(OUT, text);
    console.log(`race.json: ${Buffer.byteLength(text)} bytes, ${require("node:zlib").gzipSync(text).length} gzipped`);
  }
}
module.exports = { build };
