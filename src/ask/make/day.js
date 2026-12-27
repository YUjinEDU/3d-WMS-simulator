"use strict";
// Writes src/ask/days/example.json: the example answer's try as the text "Watch this day in 3D" leaves for the 3D page (src/ask/engine/watchDay.js), so that
// the button of the example works before anybody has dropped a file. The try is the one race.json shows (answers/cli/example.json through lab/lib/race.js).
// It carries the engine's versions (scripts/model_version): when the model or the data change, make it again.
//   node src/ask/make/day.js          about 10 s of CPU, one simulator process
//   node src/ask/make/day.js --check  exit 1 if example.json is not what the example answer gives (runs the same)
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "../../.."), FILE = "src/ask/examples/footwear-2023-01-12.csv";
const OUT = path.join(__dirname, "../days/example.json"), CLI = path.join(__dirname, "../answers/cli/example.json");

function build() {
  const { freeze, readTextInfo } = require("../../../lab/lib/spec");
  const { floor, runJob } = require("../../../lab/lib/engine");
  const { open } = require("../../../lab/lib/question");
  const { raceOf } = require("../../../lab/lib/race");
  const { dayFrom } = require("../engine/watchDay");
  const { model, data } = require("../../../scripts/model_version");
  const answer = JSON.parse(fs.readFileSync(CLI, "utf8")), plan = raceOf(answer);
  if (!plan) throw Error("the example answer names no crew; there is no day to watch");
  const { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {});
  const q = open(readTextInfo(FILE, ROOT), { file: FILE }, warehouse), day = q.forDay(q.asks[0]);
  const frozen = freeze({ ...q.base(FILE, day, { packers: plan.packers }), pickers: plan.answer, packers: plan.packers, seed: plan.seed }, ROOT);
  const record = runJob(frozen.job, frozen.inputs);
  if (record.status !== "ok" || !record.finished) throw Error(`the example try is ${record.status}${record.finished ? "" : ", not finished"}`);
  return dayFrom({ frozen, record, plan, answer, versions: { model, data } });
}

if (require.main === module) {
  const text = build() + "\n";
  if (process.argv.includes("--check")) {
    const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8").replace(/\r\n/g, "\n") : "";
    if (now !== text) { console.error("src/ask/days/example.json is not what the example answer gives: run node src/ask/make/day.js"); process.exit(1); }
    console.log("example.json up to date");
  } else {
    fs.writeFileSync(OUT, text);
    console.log(`example.json: ${Buffer.byteLength(text)} bytes, ${require("node:zlib").gzipSync(text).length} gzipped`);
  }
}
module.exports = { build };
