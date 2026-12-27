"use strict";
// Writes src/ask/days/why.json: the example's "Why are we late?" try as the text "Show me in 3D" leaves for the 3D page (docs/design/why-late.md, "The 3D view"): the
// try the answer's longest stretch is on (answers/cli/why.json decision.stretch: its seed, the crew of the question), with the moment to show from. It carries the
// engine's versions (scripts/model_version): when the model or the data change, make it again.
//   node src/ask/make/whyday.js          writes days/why.json (one simulator process, about 10 s of CPU)
//   node src/ask/make/whyday.js --check  exit 1 if days/why.json is not what the saved answer gives
//   buildWhy({ file, answer, deadline }) the text for another file and its why answer (scripts/e2e/days/, the pictures of the other causes: node scripts/e2e/make_why_days.js)
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "../../.."), FILE = "src/ask/examples/footwear-2023-01-12.csv";
const OUT = path.join(__dirname, "../days/why.json"), CLI = path.join(__dirname, "../answers/cli/why.json");

/** file: the order file (a path under ROOT or absolute); answer: its why output (node lab/cli.js why ... --json); deadline: as given to the why tool ("12:30"), or undefined;
 *  options: what else the question was asked with ({ linesPerWave, waveWindowMin }). */
function buildWhy({ file, answer, deadline, options = {} }) {
  const { freeze, readTextInfo } = require("../../../lab/lib/spec");
  const { floor, runJob } = require("../../../lab/lib/engine");
  const { open } = require("../../../lab/lib/question");
  const { patch } = require("../../../lab/lib/experiment");
  const { summarize, lateOf } = require("../../../lab/lib/why");
  const { whyDayFrom } = require("../engine/watchDay");
  const { model, data } = require("../../../scripts/model_version");
  const question = answer.ctx.question, st = answer.decision.stretch;
  if (!st) throw Error("the answer has no stretch");
  const { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {});
  const q = open(readTextInfo(file, ROOT), { file, pickers: question.pickers, packers: question.packers, ...(deadline && { deadline }), ...options }, warehouse), day = q.forDay(q.asks.at(-1));
  if (day.changed) throw Error("a file of several days is not shown: the why tool saves the day it took");
  const frozen = freeze({ ...patch(q.base(file, day, { packers: question.packers, pickers: question.pickers }), {}), seed: st.seed }, ROOT);
  const record = runJob(frozen.job, frozen.inputs);
  if (record.status !== "ok" || !record.finished) throw Error(`the try is ${record.status}${record.finished ? "" : ", not finished"}`);
  // the try is the answer's: the same orders late on it
  const late = lateOf(question, summarize(record)).late.length, said = answer.decision.tries.find((t) => t.seed === st.seed).late;
  if (late !== said) throw Error(`this try has ${late} late orders, the answer says ${said} on seed ${st.seed}: it is not the answer's try (made again with other code?)`);
  return whyDayFrom({ why: answer, frozen, record, origin: day.origin, versions: { model, data } });
}

if (require.main === module) {
  const text = buildWhy({ file: FILE, answer: JSON.parse(fs.readFileSync(CLI, "utf8")), deadline: "12:30" }) + "\n";
  if (process.argv.includes("--check")) {
    const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8").replace(/\r\n/g, "\n") : "";
    if (now !== text) { console.error("src/ask/days/why.json is not what the saved why answer gives: run node src/ask/make/whyday.js"); process.exit(1); }
    console.log("why.json up to date");
  } else {
    fs.writeFileSync(OUT, text);
    console.log(`why.json: ${Buffer.byteLength(text)} bytes, ${require("node:zlib").gzipSync(text).length} gzipped`);
  }
}
module.exports = { buildWhy };
