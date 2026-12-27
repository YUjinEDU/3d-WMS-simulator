"use strict";
// Every number the READMEs say, with the command that makes it again. Nothing in README.md or README.ko.md is typed from
// memory: a number there is one of the lines below. Run it after the answers or the race film are made again
// (node src/ask/make/answers.js, npm run film:race) and put what changed into both READMEs.
//   node scripts/readme_numbers.js          the saved answers, the race film's numbers, the tools, the room's count
//   node scripts/readme_numbers.js --run    also plays the garage of the README (people --room --deadline 16:00, two minutes, one process)
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
const RUN = process.argv.includes("--run");
const say = (what, value, how) => console.log(`${what}\n  ${value}\n  $ ${how}\n`);

// The race film: one try (its seed) of 2, 3 and 4 pickers on the example day.
const race = read("docs/img/film/race.json");
const crew = (n) => race.crews.find((c) => c.pickers === n);
say("The race (film): finish of 2, 3 and 4 pickers on the try shown", `${crew(2).finish}, ${crew(3).finish}, ${crew(4).finish}; seed ${race.seed}, start ${race.start}`, "npm run film:race   (docs/img/film/race.json)");
say("The race: what the third and the fourth picker save", `${crew(3).savedMin} min, ${crew(4).savedMin} min`, "npm run film:race   (race.json crews[].savedMin)");

// The saved answers of the page: each file keeps the command that made it.
for (const [what, file] of [["How many people (the example day)", "example"], ["By a deadline of 12:00", "late"], ["Why late, with 2 pickers and 12:30", "why"]]) {
  const a = read(`src/ask/answers/${file}.json`);
  for (const lang of ["en", "ko"]) say(`${what} [${lang}]`, a.words?.[lang]?.answer ?? a.answer, `${a.source}${lang === "ko" ? " --lang ko" : ""}   (src/ask/answers/${file}.json; all: node src/ask/make/answers.js)`);
}
const why = read("src/ask/answers/why.json");
const rows = (why.table?.rows ?? why.table ?? []).slice(0, 2);
say("Why late: where the late orders' time went (first rows)", JSON.stringify(rows), `${why.source}   (why.json table)`);

// The tools an agent sees.
const { TOOLS } = require(path.join(ROOT, "lab/lib/tools"));
say("Tools for an AI agent (MCP)", `${TOOLS.length}: ${TOOLS.map((t) => t.name).join(", ")}`, "node lab/cli.js --help   (All tools)");

// The garage of the README with the candle shop's file: a count of steps, no simulation.
const { csv, GARAGE } = require(path.join(ROOT, "src/ask/make/candles_csv"));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "readme-numbers-")), file = path.join(dir, "candles.csv");
fs.writeFileSync(file, csv());
const lab = (args) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "lab/cli.js"), ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.status !== 0) throw Error(`lab/cli.js ${args.join(" ")}: exit ${r.status}\n${r.stderr}`);
  return r.stdout;
};
const para = (text) => text.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter((p) => p && !p.startsWith("Your file was read as"));
for (const then of ["width=1.7", "aisles=5 length=3"]) {
  say(`The garage, what if ${then}`, para(lab(["rooms", file, "--now", GARAGE.room, "--then", then]))[0], `node src/ask/make/candles_csv.js candles.csv && node lab/cli.js rooms candles.csv --now "${GARAGE.room}" --then "${then}"`);
}
if (RUN) {
  for (const lang of ["en", "ko"]) say(`The garage, how many people [${lang}]`, para(lab(["people", file, "--room", GARAGE.room, "--deadline", "16:00", "--jobs", "1", "--lang", lang]))[0], `node lab/cli.js people candles.csv --room "${GARAGE.room}" --deadline 16:00${lang === "ko" ? " --lang ko" : ""}`);
} else console.log("(--run also plays the garage: people --room, about two minutes)\n");
console.log(`The garage on the page: ?file=… &room=${GARAGE.address}`);
fs.rmSync(dir, { recursive: true, force: true });
