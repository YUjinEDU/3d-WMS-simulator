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
  const packers = d.packers ?? d.chartPackers, rows = rowsOf(d), row = (p) => rows.find((r) => r.pickers === p && r.packers === packers);
  const crews = [n - 1, n, n + 1].filter((p) => p >= 1 && p <= 8 && (p === n || (row(p) && row(p).packed)));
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

/** One crew of the plan run with the tracer: { trace, packedAt } (packedAt: crew.js summarize, minutes after minute 0). */
function traced(frozen, day, options) {
  const { runJob } = require("./engine");
  const { summarize } = require("./crew");
  const t = tracer(options), record = runJob(frozen.job, frozen.inputs, null, t.onStep), s = summarize(record, day.arrivals, day.pairsOf);
  return { trace: t.result(), packedAt: s.packedAt, status: record.status, finished: s.finished };
}

module.exports = { raceOf, traced, rowsOf };
