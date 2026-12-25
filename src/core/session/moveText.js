// @ts-check
"use strict";
// What the autonomous move rule (sim/movement/autonomy.js) decided and did, in words, for the floor plan and the
// experiment table. Reads the sim, never changes it.
const {moveWhy, secs} = require("./labels");
const FRESH = 20; // s a decision stays on the plan

const name = (key, size) => key.startsWith("curve ") ? "반경 "+(+key.slice(6)*size).toFixed(2)+"m로 돌기" :
  {straight:"가던 줄로 직진", left:"왼쪽 줄로 옮기기", right:"오른쪽 줄로 옮기기", wait:"뒤에서 기다리기", turn:"제자리에서 돌기"}[key];
// The last decision of a picker, or null. path: the way chosen, to draw.
function moveView(sim, id) {
  const {nav} = sim.traffic, view = nav && nav.views.get(id), age = view && sim.simTime-view.at;
  if (!view || age > FRESH) return null;
  const size = nav.style(id).corner;
  return {aisle:view.place, age, path:view.path, options:view.options.map(o=>({
    name:name(o.key,size), chosen:o.key === view.chosen, why:!o.why ? "" : moveWhy[o.why]+(o.who ? " ("+o.who+")" : "")}))};
}
const attempts = s => [["멈춘 피커 지나가기",s.passes.standing],["느린 피커 앞지르기",s.passes.walking],["가로 통로에서 앞지르기",s.corridor],["곡선으로 돌기",s.curves]];
// Rows of [what, begun, completed, given up], and the time held with its main reasons.
function moveCounts(stats) {
  const waits = Object.entries(stats.waits).sort((a,b)=>b[1]-a[1]), total = waits.reduce((n,[,s])=>n+s,0);
  return {rows:attempts(stats).map(([what,c])=>[what,c.tried,c.done,c.stopped]), across:stats.across,
    held:total ? secs(total)+(total < 1 ? "" : " · ")+(total < 1 ? [] : waits).slice(0,2).map(([why,s])=>moveWhy[why]+" "+secs(s)).join(", ") : "없음"};
}
// One line for a whole run.
const moveLine = s => "지나감 "+s.passes.standing.done+"/"+s.passes.standing.tried+" · 앞지름 "+(s.passes.walking.done+s.corridor.done)+"/"+(s.passes.walking.tried+s.corridor.tried)+
  " · 마주 지나감 "+s.met+" · 곡선 "+s.curves.done+"/"+s.curves.tried;
module.exports = {moveView, moveCounts, moveLine};
