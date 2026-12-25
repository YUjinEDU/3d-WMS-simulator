"use strict";
// Settings side by side. A seed fixes orders and luck, so the paired difference per seed is what the setting did.
const { mean, round } = require("./stats");
// +1: more is better. -1: less is better. Others are reported without a judgement.
const GOOD = Object.freeze({ linesPerHour: 1, linesPerPickerHour: 1, linesPerLabourHour: 1, pickedLines: 1, ordersPacked: 1, ordersShipped: 1, shortLines: -1, shortPct: -1,
  orderLeadP50Min: -1, orderLeadP90Min: -1, waitPct: -1, waitHours: -1, labourHours: -1, plannedMetresPerLine: -1, backlogLines: -1, finishedAtMin: -1 });
const METRICS = Object.keys(GOOD);
const MEANING = Object.freeze({
  linesPerPickerHour: "pairs picked per staffed picker hour, breaks and idle time included", linesPerLabourHour: "the same per hour of pickers, packers and forklift drivers",
  orderLeadP90Min: "9 of 10 orders were packed within this long after their wave was released; waiting for the wave to close is not in it",
  shortPct: "lines that could not be picked, of all lines tried", waitPct: "share of working picker time spent waiting for someone else",
  backlogLines: "released lines not yet picked or short at the end", finishedAtMin: "when the last order was packed; empty if the run ended first",
  labourHours: "staffed hours of pickers, packers and forklifts", plannedMetresPerLine: "issued route length per pick line, whole run",
});

const summary = (values) => (values.length ? { mean: round(mean(values), 3), min: round(Math.min(...values), 3), max: round(Math.max(...values), 3) } : null);
/** arms: [{ name, records }] with records in the same seed order. The first arm is the base. */
function compare(arms, seeds, metrics = METRICS) {
  const usable = (r) => r && r.status !== "error", value = (r, m) => (usable(r) && r.metrics[m] !== null ? r.metrics[m] : undefined);
  return arms.map((arm, a) => ({
    name: arm.name, trials: arm.records.map((r, i) => ({ seed: seeds[i], id: r.key, status: r.status, ...(r.error && { error: r.error }), ...(r.stuck?.gridlock && { gridlock: true }) })),
    stuck: arm.records.filter((r) => r.status === "stuck").length, failed: arm.records.filter((r) => !usable(r)).length,
    metrics: Object.fromEntries(metrics.map((m) => {
      const own = arm.records.map((r) => value(r, m)), base = arms[0].records.map((r) => value(r, m)), row = summary(own.filter((x) => x !== undefined));
      if (!row) return [m, null];
      if (own.includes(undefined)) row.missing = own.filter((x) => x === undefined).length;
      if (a) {
        const d = own.map((x, i) => (x === undefined || base[i] === undefined ? undefined : x - base[i])).filter((x) => x !== undefined);
        if (d.length) row.change = { ...summary(d), better: d.filter((x) => x * GOOD[m] > 0).length, worse: d.filter((x) => x * GOOD[m] < 0).length, of: seeds.length };
      }
      return [m, row];
    })),
  }));
}
// All seeds on one side is the most a few seeds can say.
const verdict = (c) => (!c ? "base" : c.better === c.of ? "better on every seed" : c.worse === c.of ? "worse on every seed" : c.better || c.worse ? `better on ${c.better}, worse on ${c.worse} of ${c.of} seeds` : "no difference");
module.exports = { compare, verdict, GOOD, METRICS, MEANING };
