"use strict";
// The days "Show me in 3D" would leave for the causes other than the example's, made from the lab's hand-made order files with a known cause (lab/test/why_cases.js):
// one packer for eight pickers (the packing benches), and every order needing four products of one shelf (an aisle). Small: each runs in seconds, so the browser
// check (scripts/e2e/yourday.js) makes them itself, with the code it tests, and never holds a payload that is stale. Not a page's button: there the why answer is the example's.
//   node scripts/e2e/why_days.js [folder]   writes why-<cause>.json (the payloads) and why-<cause>.csv beside them, for a look
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "../..");
const CAUSES = { packing: "bench", aisle: "place" }; // cause of the stretch: the lab case that has it

/** { packing: { text, answer, moment }, aisle: {...} }: the payload text of each, the why answer it is from, and the moment it holds. */
function make(folder = fs.mkdtempSync(path.join(os.tmpdir(), "why-days-"))) {
  const { CASES } = require("../../lab/test/why_cases");
  const { buildWhy } = require("../../src/ask/make/whyday");
  const out = {};
  for (const [cause, name] of Object.entries(CAUSES)) {
    const c = CASES[name], file = path.join(folder, `why-${cause}.csv`);
    fs.writeFileSync(file, c.text);
    const args = ["lab/cli.js", "why", file, "--pickers", String(c.pickers), "--packers", String(c.packers), "--jobs", "1", "--json", ...(c.linesPerWave ? ["--linesPerWave", String(c.linesPerWave)] : []), ...(c.waveWindowMin !== undefined ? ["--waveWindowMin", String(c.waveWindowMin)] : [])];
    const answer = JSON.parse(execFileSync(process.execPath, args, { cwd: ROOT, maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }).toString());
    const text = buildWhy({ file, answer, options: { ...(c.linesPerWave && { linesPerWave: c.linesPerWave }), ...(c.waveWindowMin !== undefined && { waveWindowMin: c.waveWindowMin }) } });
    fs.writeFileSync(path.join(folder, `why-${cause}.json`), text);
    out[cause] = { text, answer, moment: JSON.parse(text).moment, file };
  }
  return out;
}

if (require.main === module) {
  const folder = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "why-days-"));
  fs.mkdirSync(folder, { recursive: true });
  const t = Date.now(), days = make(folder);
  for (const [cause, d] of Object.entries(days)) console.log(`${cause}: moment ${JSON.stringify(d.moment)}; stretch ${JSON.stringify(d.answer.decision.stretch)}`);
  console.log(`made in ${((Date.now() - t) / 1000).toFixed(1)} s into ${folder}`);
}
module.exports = { make, CAUSES };
