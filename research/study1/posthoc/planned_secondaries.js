// Post hoc: planned secondary summaries of the confirmatory run that the first report left out (independent review of
// 2026-12-27). Reads the sealed records only; nothing is simulated.
//   node research/study1/posthoc/planned_secondaries.js <repo holding research/study1/out/confirm>
// Lead times are Kaplan-Meier quantiles per run with open trips censored at the window end (run_arm.runSummary),
// averaged over the runs in which the quantile is reached; `n/200` is the number of such runs.
const fs = require("fs"), path = require("path");
const REPO = path.resolve(__dirname, "../../..");
const { runSummary, runFailure } = require(path.join(REPO, "scripts/research/run_arm"));
const reg = require(path.join(REPO, "scripts/research/study1_registry"));
const dir = path.join(process.argv[2] || REPO, "research/study1/out/confirm");
const units = reg.ROLES.test.units;
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const reached = (a) => a.filter((x) => x != null && Number.isFinite(x));
const km = (a) => { const v = reached(a); return `${mean(v).toFixed(0)} (${v.length}/${a.length})`; };
const rows = [];
for (const arm of ["F0", "M1-L1", "M2-L1", "M3-L1"]) {
  const rs = units.map((u) => JSON.parse(fs.readFileSync(path.join(dir, `${arm}__normal__test__s${u.seed}.json`), "utf8")));
  const S = rs.map(runSummary), F = rs.map(runFailure);
  // Spread between the pickers of one run: SD over pickers of the stops of trips completed in the window.
  const spread = rs.map((r) => {
    const w = r.endpoints.window, by = {};
    for (const t of r.endpoints.trips) { by[t.picker] = by[t.picker] || 0; if (t.end != null && t.end > w.start && t.end <= w.end && !t.cancelled) by[t.picker] += Array.isArray(t.stops) ? t.stops.length : t.stops; }
    const v = Object.values(by), m = mean(v);
    return { m, sd: Math.sqrt(v.reduce((n, x) => n + (x - m) ** 2, 0) / (v.length - 1)) };
  });
  const eps = (det) => rs.flatMap((r) => (r.stalls[det] || []).filter((x) => /^P/.test(x.agent)));
  const blk = (e) => `${e.filter((x) => /^P/.test(x.blocker || "")).length} / ${e.filter((x) => /^FL/.test(x.blocker || "")).length} / ${e.filter((x) => !x.blocker).length}`;
  const xy = eps("xy"), watch = eps("watch");
  rows.push({ arm,
    "trip lead median s": km(S.map((s) => s.tripLeadMedian)), "trip lead p90 s": km(S.map((s) => s.tripLeadP90)),
    "trips open / dispatched": `${S.reduce((n, s) => n + s.tripsCensored, 0)} / ${S.reduce((n, s) => n + s.tripsDispatched, 0)}`,
    "requests open / made": `${S.reduce((n, s) => n + s.replenCensored, 0)} / ${S.reduce((n, s) => n + s.replenRequests, 0)}`,
    "runs with no request done": S.filter((s) => s.replenRequests > 0 && s.replenCensored === s.replenRequests).length,
    "lines open start -> end": `${mean(S.map((s) => s.wipLinesStart)).toFixed(1)} -> ${mean(S.map((s) => s.wipLinesEnd)).toFixed(1)}`,
    "stops per picker, SD between pickers": `${mean(spread.map((s) => s.m)).toFixed(1)}, ${mean(spread.map((s) => s.sd)).toFixed(1)}`,
    "picker stalls, position (blocker P/FL/none)": `${xy.length} (${blk(xy)})`, "open": F.reduce((n, f) => n + f.xyPickerCensored, 0),
    "picker stalls, watch": watch.length, "open ": F.reduce((n, f) => n + f.watchPickerCensored, 0), "G1 runs / unrecovered": `${rs.filter((r) => r.stalls.g1).length} / ${F.filter((f) => f.g1Unrecovered).length}`,
    "runs with forklift stall open": F.filter((f) => f.watchForkliftCensored > 0).length,
  });
}
const keys = Object.keys(rows[0]);
console.log(`| ${keys.map((k) => k.trim()).join(" | ")} |\n|${keys.map(() => "---").join("|")}|`);
for (const r of rows) console.log(`| ${keys.map((k) => r[k]).join(" | ")} |`);
