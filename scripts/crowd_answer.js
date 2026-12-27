#!/usr/bin/env node
"use strict";
// Does the way tote pickers get in each other's way change what the owner is told? (docs/design/layout-study.md
// section 9: the reading rule is there, written before the runs.) Four arms on the same seeds: aislePassing "free" with
// companySec 0, 2 and 6, and "single-file". Each cell = an order day x a block floor x a clear aisle width; in each,
// crews 1 to 8 on every seed, run the way `people` runs them (question.js open/base, spec.js freeze, trials.js runTrials,
// crew.js summarize/decide), with the block layout and the arm's rules added to the job.
// Usage: node scripts/crowd_answer.js --dir=<folder> [--jobs=2] [--seeds=11001,11002,11003] [--read]
//   [--day=example|peak] [--cell=peak_4x6_1.2] [--crews=1,4,8] [--arms="free 0,single file"]
//   --dir: one JSON file per cell (kept; a rerun goes on with the cells missing). --read: no runs, the reading only.
const fs = require("node:fs");
const path = require("node:path");
const { freeze, readTextInfo, sha } = require("../lab/lib/spec");
const { floor } = require("../lab/lib/engine");
const { runTrials } = require("../lab/lib/trials");
const { summarize, decide, RULE: CREW } = require("../lab/lib/crew");
const { open } = require("../lab/lib/question");
const store = require("../lab/lib/store");

const arg = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const ROOT = path.join(__dirname, "..");
const DAYS = { example: "lab/samples/orders.csv", peak: "lab/samples/people/morning_peak.csv" };
const FLOORS = [{ aisles: 4, bays: 6 }, { aisles: 8, bays: 6 }], WIDTHS = [1.2, 1.8], CREWS = [1, 2, 3, 4, 5, 6, 7, 8], PACKERS = 4;
const ARMS = [
  { arm: "free 0", rules: { aislePassing: "free", companySec: 0 } },
  { arm: "free +2", rules: { aislePassing: "free", companySec: 2 } },
  { arm: "free +6", rules: { aislePassing: "free", companySec: 6 } },
  { arm: "single file", rules: { aislePassing: "single-file" } },
];
// The reading rule (layout-study.md section 9), in numbers.
const RULE = { gapMin: 5, sameShare: 0.9, minDeadlineCases: 6 };

// One cell after the other, each written to its own file in `dir` as soon as it is done (a cell already there is kept:
// the run goes on where it stopped). only: { day, cell, crews, arms } narrow it (a smoke run).
async function runAll(seeds, jobs, dir, only) {
  const { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {});
  fs.mkdirSync(dir, { recursive: true });
  for (const [dayName, file] of Object.entries(DAYS)) {
    if (only.day && only.day !== dayName) continue;
    const info = readTextInfo(file, ROOT), q = open(info, { file }, warehouse), ask = q.asks[0], day = q.forDay(ask);
    let f = file, baseDir = ROOT;
    if (day.changed) { f = store.save(store.at("inputs", sha(day.text)), day.text); baseDir = process.cwd(); }
    const base = q.base(f, day, { packers: PACKERS });
    for (const fl of FLOORS) for (const width of WIDTHS) {
      const name = `${dayName}_${fl.aisles}x${fl.bays}_${width}`, out = path.join(dir, `${name}.json`);
      if ((only.cell && only.cell !== name) || fs.existsSync(out)) continue;
      const cell = { day: dayName, dayOf: ask?.day ?? null, lastArrivalMin: day.lastArrival, aisles: fl.aisles, bays: fl.bays, width, seeds, arms: {} }, list = [];
      for (const a of ARMS) {
        if (only.arms && !only.arms.includes(a.arm)) continue;
        cell.arms[a.arm] = [];
        for (const pickers of only.crews || CREWS) for (const seed of seeds) {
          const job = freeze({ ...base, pickers, packers: PACKERS, seed, layout: { aisles: fl.aisles, aisleLengthM: +(fl.bays * 1.2).toFixed(1), aisleWidthM: width },
            rules: { ...base.rules, ...a.rules } }, baseDir);
          list.push({ job, put: (r) => cell.arms[a.arm].push({ pickers, seed, summary: summarize(r, day.arrivals, day.pairsOf) }) });
        }
      }
      const t0 = process.hrtime.bigint();
      const done = await runTrials(list.map((j) => j.job), { jobs, timeoutSec: 1800 });
      done.records.forEach((r, i) => list[i].put(r));
      cell.version = done.version;
      cell.wallSec = Number(process.hrtime.bigint() - t0) / 1e9;
      fs.writeFileSync(out, JSON.stringify(cell));
      console.error(`${name}: ${list.length} runs, ${cell.wallSec.toFixed(0)} s wall`);
    }
  }
}
const loadCells = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));

// ---------- the reading ----------
const ok = (s) => s.status === "ok" && s.finished;
const seenOf = (rows) => rows.map((r) => ({ pickers: r.pickers, packers: PACKERS, seed: r.seed, summary: r.summary }));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function crewFinish(rows, n) {
  const own = rows.filter((r) => r.pickers === n);
  return { all: own.every((r) => ok(r.summary)), stuck: own.filter((r) => r.summary.status === "stuck").length, mean: own.every((r) => ok(r.summary)) ? mean(own.map((r) => r.summary.packedAt)) : null, at: own.map((r) => (ok(r.summary) ? r.summary.packedAt : null)) };
}
const answer = (rows, seeds, deadline) => decide({ lo: 1, hi: 8, seeds, packers: PACKERS, little: null, deadline, deadlineImpossible: false }, seenOf(rows)).recommended;

function read(cells) {
  const out = [], cases = [];
  for (const c of cells) {
    const seeds = c.seeds;
    const f0 = c.arms["free 0"];
    // Deadlines between crews: between crew n's and crew n+1's mean finish in the free 0 arm, where n+1 saves gapMin or more.
    const deadlines = [];
    for (let n = 1; n < 8; n++) {
      const a = crewFinish(f0, n), b = crewFinish(f0, n + 1);
      if (a.mean !== null && b.mean !== null && a.mean - b.mean >= RULE.gapMin && b.mean > c.lastArrivalMin) deadlines.push({ between: [n, n + 1], min: Math.round((a.mean + b.mean) / 2) });
    }
    const row = { cell: `${c.day} ${c.aisles}x${c.bays} ${c.width} m`, lastArrivalMin: c.lastArrivalMin, finish: {}, picked: {}, short: {}, stuck: {}, knee: {}, deadlines: [] };
    for (const arm of Object.keys(c.arms)) {
      row.finish[arm] = CREWS.map((n) => crewFinish(c.arms[arm], n).mean);
      const meanOf = (n, k) => { const own = c.arms[arm].filter((r) => r.pickers === n && ok(r.summary)); return own.length ? mean(own.map((r) => r.summary[k])) : null; };
      row.picked[arm] = CREWS.map((n) => meanOf(n, "pickedAt"));
      row.short[arm] = Math.max(0, ...c.arms[arm].map((r) => r.summary.shortPct ?? 0));
      row.stuck[arm] = CREWS.reduce((s, n) => s + crewFinish(c.arms[arm], n).stuck, 0);
      row.knee[arm] = answer(c.arms[arm], seeds, null);
    }
    for (const d of deadlines) {
      const by = Object.fromEntries(Object.keys(c.arms).map((arm) => [arm, answer(c.arms[arm], seeds, d.min)]));
      row.deadlines.push({ ...d, by });
      cases.push({ cell: row.cell, ...d, by });
    }
    cases.push({ cell: row.cell, between: null, min: null, by: row.knee });
    // Rule item 4: a finish later than free 0's by people's "little" or more (5 min, or 5 % of the time to the finish,
    // at most 15) is a different finish, though the crew may be the same.
    row.moved = {};
    for (const arm of Object.keys(c.arms)) {
      row.moved[arm] = [];
      CREWS.forEach((n, i) => {
        const a = row.finish[arm][i], b = row.finish["free 0"][i];
        if (a === null || b === null || Number.isNaN(a) || Number.isNaN(b)) return;
        const little = Math.min(CREW.littleMax, Math.max(CREW.littleMin, CREW.littleShare * b));
        if (Math.abs(a - b) >= little) row.moved[arm].push({ crew: n, by: Math.round(a - b), little: Math.round(little * 10) / 10 });
      });
    }
    out.push(row);
  }
  // A case where free 0 gives no crew is not a case; "none" against a crew is a different answer.
  const used = cases.filter((k) => k.by["free 0"] !== null && k.by["free 0"] !== undefined);
  const same = (a, b) => used.filter((k) => k.by[a] === k.by[b]).length;
  const n = used.length, nDeadline = used.filter((k) => k.min !== null).length;
  const verdict = {
    cases: n, deadlineCases: nDeadline, dropped: cases.length - n,
    freeSame: used.filter((k) => k.by["free 0"] === k.by["free +2"] && k.by["free 0"] === k.by["free +6"]).length,
    moved: Object.fromEntries(["free +2", "free +6", "single file"].map((arm) => [arm, out.reduce((n, r) => n + (r.moved[arm] ? r.moved[arm].length : 0), 0)])),
    finishes: out.reduce((n, r) => n + r.finish["free 0"].filter((x) => x !== null && !Number.isNaN(x)).length, 0),
    plus2Same: same("free 0", "free +2"), plus6Same: same("free 0", "free +6"), singleSame: same("free 0", "single file"),
    singleStuck: out.reduce((s, r) => s + r.stuck["single file"], 0), freeStuck: out.reduce((s, r) => s + r.stuck["free 0"] + r.stuck["free +2"] + r.stuck["free +6"], 0),
  };
  // Too few deadline cases: the rule cannot decide (it says so instead of "charge 0").
  verdict.decidable = nDeadline >= RULE.minDeadlineCases;
  verdict.chargeZero = verdict.decidable ? verdict.plus2Same >= RULE.sameShare * n : null;
  verdict.upToSix = verdict.decidable ? verdict.freeSame >= RULE.sameShare * n : null;
  verdict.singleDiffers = verdict.decidable ? verdict.singleSame < RULE.sameShare * n : null;
  return { rows: out, cases, verdict };
}

function print(r) {
  const f = (x) => (x === null ? "-" : Math.round(x));
  for (const row of r.rows) {
    console.log(`\n${row.cell}`);
    console.log(`  last order arrives at ${f(row.lastArrivalMin)} min`);
    for (const arm of Object.keys(row.finish)) {
      console.log(`  ${arm.padEnd(12)} packed (min) crews 1-8: ${row.finish[arm].map(f).join(" ")}  stuck tries ${row.stuck[arm]}  knee ${row.knee[arm] ?? "-"}  short ${row.short[arm]} %`);
      console.log(`  ${"".padEnd(12)} last pick     crews 1-8: ${row.picked[arm].map(f).join(" ")}`);
    }
    for (const [arm, m] of Object.entries(row.moved)) if (m.length) console.log(`  ${arm} finishes later than free 0 by "little" or more: ${m.map((x) => `crew ${x.crew} ${x.by > 0 ? "+" : ""}${x.by} min (little ${x.little})`).join(", ")}`);
    for (const d of row.deadlines) console.log(`  deadline ${d.min} min (between ${d.between.join(" and ")}): ${Object.entries(d.by).map(([a, v]) => `${a} ${v ?? "none"}`).join(", ")}`);
  }
  const v = r.verdict;
  console.log(`\ncases ${v.cases} (${v.deadlineCases} with a deadline; ${v.dropped} dropped: free 0 gave no crew): all three free arms same ${v.freeSame}, free +2 same as free 0 ${v.plus2Same}, free +6 ${v.plus6Same}, single file ${v.singleSame}; stuck tries: single file ${v.singleStuck}, free arms ${v.freeStuck}`);
  console.log(`rule item 4: finishes (cell x crew, ${v.finishes}) that differ from free 0 by "little" or more: ${Object.entries(v.moved).map(([a, n]) => `${a} ${n}`).join(", ")}`);
  const yn = (x) => (x === null ? "cannot decide (too few deadline cases)" : x ? "yes" : "no");
  console.log(`rule: charge 0 ${yn(v.chargeZero)}; up to 6 s changes nothing ${yn(v.upToSix)}; single file differs ${yn(v.singleDiffers)}`);
}

(async () => {
  const dir = arg("dir", null);
  if (!dir) throw Error("--dir=<folder> is needed");
  if (!process.argv.includes("--read")) {
    const list = (k) => { const v = arg(k, null); return v === null ? null : v.split(","); };
    const seeds = arg("seeds", "11001,11002,11003").split(",").map(Number);
    await runAll(seeds, Number(arg("jobs", 2)), dir, { day: arg("day", null), cell: arg("cell", null), crews: list("crews") && list("crews").map(Number), arms: list("arms") });
  }
  print(read(loadCells(dir)));
})().catch((e) => { console.error(e); process.exitCode = 1; });
