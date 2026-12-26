#!/usr/bin/env node
"use strict";
// Does the way tote pickers get in each other's way change what the owner is told? (docs/design/layout-study.md
// section 9: the reading rule is there, written before the runs.) Four arms on the same seeds: aislePassing "free" with
// companySec 0, 2 and 6, and "single-file". Each cell = an order day x a block floor x a clear aisle width; in each,
// crews 1 to 8 on every seed, run the way `people` runs them (question.js open/base, spec.js freeze, trials.js runTrials,
// crew.js summarize/decide), with the block layout and the arm's rules added to the job.
// Usage: node scripts/crowd_answer.js [--jobs=2] [--seeds=11001,11002,11003] [--out=file.json] [--read=file.json]
//   --read: no runs, only the reading of a file written before (with --out).
const fs = require("node:fs");
const path = require("node:path");
const { freeze, readTextInfo, sha } = require("../lab/lib/spec");
const { floor } = require("../lab/lib/engine");
const { runTrials } = require("../lab/lib/trials");
const { summarize, decide } = require("../lab/lib/crew");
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
const RULE = { gapMin: 5, sameShare: 0.9 };

async function runAll(seeds, jobs) {
  const { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {});
  const cells = [], jobsList = [];
  for (const [dayName, file] of Object.entries(DAYS)) {
    const info = readTextInfo(file, ROOT), q = open(info, { file }, warehouse), ask = q.asks[0], day = q.forDay(ask);
    let f = file, baseDir = ROOT;
    if (day.changed) { f = store.save(store.at("inputs", sha(day.text)), day.text); baseDir = process.cwd(); }
    const base = q.base(f, day, { packers: PACKERS });
    for (const fl of FLOORS) for (const width of WIDTHS) {
      const cell = { day: dayName, dayOf: ask?.day ?? day.day?.used ?? null, lastArrivalMin: day.lastArrival, aisles: fl.aisles, bays: fl.bays, width, arms: {} };
      cells.push(cell);
      for (const a of ARMS) {
        cell.arms[a.arm] = [];
        for (const pickers of CREWS) for (const seed of seeds) {
          const job = freeze({ ...base, pickers, packers: PACKERS, seed, layout: { aisles: fl.aisles, aisleLengthM: +(fl.bays * 1.2).toFixed(1), aisleWidthM: width },
            rules: { ...base.rules, ...a.rules } }, baseDir);
          jobsList.push({ job, put: (r) => cell.arms[a.arm].push({ pickers, seed, summary: summarize(r, day.arrivals, day.pairsOf) }) });
        }
      }
    }
  }
  const t0 = Date.now();
  const done = await runTrials(jobsList.map((j) => j.job), { jobs, timeoutSec: 1800, onProgress: (n, of) => { if (n % 50 === 0) console.error(`${n}/${of} ${((Date.now() - t0) / 1000).toFixed(0)} s`); } });
  done.records.forEach((r, i) => jobsList[i].put(r));
  return { seeds, version: done.version, cells };
}

// ---------- the reading ----------
const ok = (s) => s.status === "ok" && s.finished;
const seenOf = (rows) => rows.map((r) => ({ pickers: r.pickers, packers: PACKERS, seed: r.seed, summary: r.summary }));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function crewFinish(rows, n) {
  const own = rows.filter((r) => r.pickers === n);
  return { all: own.every((r) => ok(r.summary)), stuck: own.filter((r) => r.summary.status === "stuck").length, mean: own.every((r) => ok(r.summary)) ? mean(own.map((r) => r.summary.packedAt)) : null, at: own.map((r) => (ok(r.summary) ? r.summary.packedAt : null)) };
}
const answer = (rows, seeds, deadline) => decide({ lo: 1, hi: 8, seeds, packers: PACKERS, little: null, deadline, deadlineImpossible: false }, seenOf(rows)).recommended;

function read(res) {
  const { cells, seeds } = res, out = [], cases = [];
  for (const c of cells) {
    const f0 = c.arms["free 0"];
    // Deadlines between crews: between crew n's and crew n+1's mean finish in the free 0 arm, where n+1 saves gapMin or more.
    const deadlines = [];
    for (let n = 1; n < 8; n++) {
      const a = crewFinish(f0, n), b = crewFinish(f0, n + 1);
      if (a.mean !== null && b.mean !== null && a.mean - b.mean >= RULE.gapMin && b.mean > c.lastArrivalMin) deadlines.push({ between: [n, n + 1], min: Math.round((a.mean + b.mean) / 2) });
    }
    const row = { cell: `${c.day} ${c.aisles}x${c.bays} ${c.width} m`, finish: {}, stuck: {}, knee: {}, deadlines: [] };
    for (const arm of Object.keys(c.arms)) {
      row.finish[arm] = CREWS.map((n) => crewFinish(c.arms[arm], n).mean);
      row.stuck[arm] = CREWS.reduce((s, n) => s + crewFinish(c.arms[arm], n).stuck, 0);
      row.knee[arm] = answer(c.arms[arm], seeds, null);
    }
    for (const d of deadlines) {
      const by = Object.fromEntries(Object.keys(c.arms).map((arm) => [arm, answer(c.arms[arm], seeds, d.min)]));
      row.deadlines.push({ ...d, by });
      cases.push({ cell: row.cell, ...d, by });
    }
    cases.push({ cell: row.cell, between: null, min: null, by: row.knee });
    out.push(row);
  }
  const same = (a, b) => cases.filter((k) => k.by[a] === k.by[b]).length;
  const n = cases.length;
  const verdict = {
    cases: n,
    freeSame: cases.filter((k) => k.by["free 0"] === k.by["free +2"] && k.by["free 0"] === k.by["free +6"]).length,
    plus2Same: same("free 0", "free +2"), plus6Same: same("free 0", "free +6"), singleSame: same("free 0", "single file"),
    singleStuck: out.reduce((s, r) => s + r.stuck["single file"], 0), freeStuck: out.reduce((s, r) => s + r.stuck["free 0"] + r.stuck["free +2"] + r.stuck["free +6"], 0),
  };
  verdict.chargeZero = verdict.plus2Same >= RULE.sameShare * n;
  verdict.upToSix = verdict.freeSame >= RULE.sameShare * n;
  verdict.singleDiffers = verdict.singleSame < RULE.sameShare * n;
  return { rows: out, cases, verdict };
}

function print(r) {
  const f = (x) => (x === null ? "-" : Math.round(x));
  for (const row of r.rows) {
    console.log(`\n${row.cell}`);
    for (const arm of Object.keys(row.finish)) console.log(`  ${arm.padEnd(12)} packed (min) crews 1-8: ${row.finish[arm].map(f).join(" ")}  stuck tries ${row.stuck[arm]}  knee ${row.knee[arm] ?? "-"}`);
    for (const d of row.deadlines) console.log(`  deadline ${d.min} min (between ${d.between.join(" and ")}): ${Object.entries(d.by).map(([a, v]) => `${a} ${v ?? "none"}`).join(", ")}`);
  }
  const v = r.verdict;
  console.log(`\ncases ${v.cases}: all three free arms same ${v.freeSame}, free +2 same as free 0 ${v.plus2Same}, free +6 ${v.plus6Same}, single file ${v.singleSame}; stuck tries: single file ${v.singleStuck}, free arms ${v.freeStuck}`);
  console.log(`rule: charge 0 ${v.chargeZero ? "yes" : "no"}; up to 6 s changes nothing ${v.upToSix ? "yes" : "no"}; single file differs ${v.singleDiffers ? "yes" : "no"}`);
}

(async () => {
  const readFile = arg("read", null);
  let res;
  if (readFile) res = JSON.parse(fs.readFileSync(readFile, "utf8"));
  else {
    const seeds = arg("seeds", "11001,11002,11003").split(",").map(Number);
    res = await runAll(seeds, Number(arg("jobs", 2)));
    const outFile = arg("out", null);
    if (outFile) fs.writeFileSync(outFile, JSON.stringify(res));
  }
  print(read(res));
})().catch((e) => { console.error(e); process.exitCode = 1; });
