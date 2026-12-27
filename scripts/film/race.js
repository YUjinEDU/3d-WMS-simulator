"use strict";
// The race film in one command: the runs (race_trace.js: the example answer's crews on its seeds, checked against the answer),
// then the pictures (race_draw.py: dark and light, English and Korean, animated WebP and GIF and a still PNG each).
//
//   npm run film:race                      films and docs/img/film/race.json, the numbers the README quotes
//   node scripts/film/race.js --out DIR    the films into DIR instead (to look at them first); race.json is still written
//
// Make it again whenever src/ask/answers/example.json changes: the film reads every number from the runs and the answer.
// Needs Python with Pillow and numpy (PYTHON=<path>, default python3 / python) and the pretendard package (npm ci).
// Exit 1 when the runs do not give the answer's numbers, or a film is over 2 MB or not 12 to 16 s long.
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "../..");
const args = process.argv.slice(2), at = args.indexOf("--out");
const OUT = at < 0 ? path.join(ROOT, "docs/img/film") : path.resolve(args[at + 1]);
const TRACES = path.join(__dirname, "out");
const FONTS = path.join(path.dirname(require.resolve("pretendard/package.json")), "dist/public/static");
const has = (cmd, a) => spawnSync(cmd, a, { stdio: "ignore" }).status === 0;
const PYTHON = process.env.PYTHON || ["python3", "python"].find((p) => has(p, ["-I", "-c", "import PIL, numpy"])) || null;

function run(cmd, a) {
  const r = spawnSync(cmd, a, { stdio: "inherit", cwd: ROOT });
  if (r.status !== 0) process.exit(r.status || 1);
}
if (!PYTHON) { console.error("race film: no Python with Pillow and numpy (set PYTHON)"); process.exit(1); }
run(process.execPath, [path.join(__dirname, "race_trace.js"), "--out", TRACES, "--numbers", path.join(ROOT, "docs/img/film/race.json")]);
run(PYTHON, ["-I", path.join(__dirname, "race_draw.py"), TRACES, OUT, FONTS, path.join(__dirname, "race_words.json"), "--films"]);
console.log(`race film: ${OUT}`);
