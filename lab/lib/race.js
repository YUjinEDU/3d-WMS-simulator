"use strict";
// The three rooms of the answer page: which crews and which try to show for a people answer, and the traced runs of them.
// The crews: one picker fewer than the answer, the answer, one more, each with the answer's packers. The try: one of the
// answer's seeds, the one whose finishes lie nearest to the crews' means (the answer's crew counts twice), so that the
// picture does not contradict the headline, which is the mean. A crew the answer did not try on that seed (a crew tried
// once only, to find the way) is run on it too; the picture then shows a finish the answer's table does not have.
//   const plan = raceOf(answer);                    // { seed, origin, crews: [{ pickers, packers, packedAt, mean, tried }] }
//   const job = jobOf(question, day, pickers, packers, seed)   // the people tool's job (question.js base(), spec.js freeze)
const { tracer } = require("./trace");

/** decision.rows and .others, with the packers each row ran with. */
const rowsOf = (d) => [...(d.rows || []).map((r) => ({ ...r, packers: r.packers ?? d.chartPackers ?? d.packers })), ...(d.others || [])];

function raceOf(answer) {
  const d = answer.decision, n = d && d.shown;
  if (!d || !Number.isInteger(n)) return null;
  if (d.mode === "climb") return climbRace(answer);
  const packers = d.packers ?? d.chartPackers, rows = rowsOf(d), row = (p) => rows.find((r) => r.pickers === p && r.packers === packers);
  // A neighbour not run at the answer's packers (the chart at other packers, crew.js chartPackers) is a lane too when it finished
  // at the chart's: traced fresh, without a try of its own; one that ran and did not finish is left out.
  const chartRow = (p) => rows.find((r) => r.pickers === p && r.packers === d.chartPackers);
  const crews = [n - 1, n, n + 1].filter((p) => p >= 1 && p <= 8 && (p === n || (row(p) ? !!row(p).packed : !!(chartRow(p) && chartRow(p).packed))));
  const tries = (answer.trials || []).filter((t) => t.packers === packers && t.status === "ok" && typeof t.packedAt === "number");
  const at = (p, seed) => tries.find((t) => t.pickers === p && t.seed === seed);
  const seeds = [...new Set(tries.filter((t) => t.pickers === n).map((t) => t.seed))].sort((a, b) => a - b);
  if (!seeds.length) return null;
  const off = (seed) => crews.reduce((x, p) => { const t = at(p, seed), r = row(p); return t && r && r.packed ? x + (p === n ? 2 : 1) * Math.abs(t.packedAt - r.packed.mean) : x; }, 0);
  const seed = seeds.reduce((a, b) => (off(b) < off(a) ? b : a));
  const origin = /^(\d\d):(\d\d)$/.test(d.originClock || "") ? +d.originClock.slice(0, 2) * 60 + +d.originClock.slice(3) : null;
  return { seed, origin, packers, answer: n, seeds: seeds.length,
    crews: crews.map((p) => ({ pickers: p, packers, mean: row(p) && row(p).packed ? row(p).packed.mean : null, packedAt: at(p, seed) ? at(p, seed).packedAt : null, tried: Boolean(at(p, seed)) })) };
}

// A day that climbs (crew.js climbOf): the lanes are the crews named, fewest people first, each with its own packers; the
// try is chosen the same way (the first crew named counts twice), among the seeds every crew named was tried on.
function climbRace(answer) {
  const d = answer.decision, named = d.climb ? d.climb.named : [];
  if (!named.length) return null;
  const tries = (answer.trials || []).filter((t) => t.status === "ok" && typeof t.packedAt === "number");
  const at = (c, seed) => tries.find((t) => t.pickers === c.pickers && t.packers === c.packers && t.seed === seed);
  const seeds = [...new Set(tries.map((t) => t.seed))].filter((seed) => named.every((c) => at(c, seed))).sort((a, b) => a - b);
  if (!seeds.length) return null;
  const off = (seed) => named.reduce((x, c, i) => (c.packed ? x + (i === 0 ? 2 : 1) * Math.abs(at(c, seed).packedAt - c.packed.mean) : x), 0);
  const seed = seeds.reduce((a, b) => (off(b) < off(a) ? b : a));
  const origin = /^(\d\d):(\d\d)$/.test(d.originClock || "") ? +d.originClock.slice(0, 2) * 60 + +d.originClock.slice(3) : null;
  return { seed, origin, packers: named[0].packers, answer: named[0].pickers, seeds: seeds.length, climb: true,
    crews: named.map((c) => ({ pickers: c.pickers, packers: c.packers, mean: c.packed ? c.packed.mean : null, packedAt: at(c, seed).packedAt, tried: true })) };
}

/** One crew of the plan run with the tracer: { trace, packedAt } (packedAt: crew.js summarize, minutes after minute 0). */
function traced(frozen, day, options) {
  const { runJob } = require("./engine");
  const { summarize } = require("./crew");
  const t = tracer(options), record = runJob(frozen.job, frozen.inputs, null, t.onStep), s = summarize(record, day.arrivals, day.pairsOf);
  return { trace: t.result(), packedAt: s.packedAt, status: record.status, finished: s.finished };
}

module.exports = { raceOf, traced, rowsOf };
