// @ts-check
"use strict";
const {t} = require("../words");
// What the autonomous move rule (sim/movement/autonomy.js) decided and did, in words, for the floor plan and the
// experiment table. Reads the sim, never changes it.
const {moveWhy, secs} = require("./labels");
const FRESH = 20; // s a decision stays on the plan

const name = {straight:t("mv.straight"), left:t("mv.left"), right:t("mv.right"), wait:t("mv.wait")};
// The last decision of a picker, or null. path: the way chosen, to draw.
function moveView(sim, id) {
  const {nav} = sim.traffic, view = nav && nav.views.get(id), age = view && sim.simTime-view.at;
  if (!view || age > FRESH) return null;
  return {aisle:view.place, age, path:view.path, options:view.options.map(o=>({
    name:name[o.key], chosen:o.key === view.chosen, why:!o.why ? "" : moveWhy[o.why]+(o.who ? " ("+o.who+")" : "")}))};
}
const attempts = s => [[t("mv.pass.standing"),s.passes.standing],[t("mv.pass.walking"),s.passes.walking],[t("mv.pass.cross"),s.corridor]];
// Rows of [what, begun, completed, given up], and the time held with its main reasons.
function moveCounts(stats) {
  const waits = Object.entries(stats.waits).sort((a,b)=>b[1]-a[1]), total = waits.reduce((n,[,s])=>n+s,0);
  return {rows:attempts(stats).map(([what,c])=>[what,c.tried,c.done,c.stopped]), across:stats.across,
    held:total ? secs(total)+(total < 1 ? "" : " · ")+(total < 1 ? [] : waits).slice(0,2).map(([why,s])=>moveWhy[why]+" "+secs(s)).join(", ") : t("mv.none")};
}
// One line for a whole run.
const moveLine = s => t("mv.line", { done: s.passes.standing.done, tried: s.passes.standing.tried, overtook: s.passes.walking.done+s.corridor.done, overtried: s.passes.walking.tried+s.corridor.tried, met: s.met });
module.exports = {moveView, moveCounts, moveLine};
