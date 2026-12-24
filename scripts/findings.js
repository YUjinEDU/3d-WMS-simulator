"use strict";
// Recompute the findings of a saved run or evidence file.  npm run findings -- file.json [--minutes 60] [--repeat]
//   --minutes N   look at the last N minutes (an evidence file keeps its own window; 0 = everything)
//   --repeat      an evidence file that holds repeated seeds: run those again too
const fs = require("node:fs");
const {create} = require("./session");
const {playTo, validate} = require("../src/core/session/recording");
const {RunLog} = require("../src/core/session/runLog");
const {bundle, repeat, staffing, definitions, FORMAT} = require("../src/core/session/findings");
const version = require("./model_version");

function recompute(input, {minutes, again} = {}) {
  const saved = input.format === FORMAT ? input : null, run = validate(saved ? saved.run : input,version);
  const sim = create(run.initial), log = new RunLog(sim);
  const {matched} = playTo(sim,run,undefined,s=>log.observe(s));
  const file = bundle(run,sim,log,minutes ?? saved?.result.window.minutes ?? 0,
    again && saved?.repeat ? repeat(saved.repeat.initial,saved.repeat.spec,create,RunLog) : saved?.repeat);
  // Another window than the saved one is a new question, not a check.
  const same = saved && (minutes === undefined || minutes === saved.result.window.minutes) ? JSON.stringify(file) === JSON.stringify(saved) : undefined;
  return {matched, same, file};
}
if (require.main === module) {
  const name = process.argv[2], at = process.argv.indexOf("--minutes");
  if (!name) throw Error("npm run findings -- run.json [--minutes 60] [--repeat]");
  const {matched, same, file} = recompute(JSON.parse(fs.readFileSync(name,"utf8")),{minutes:at < 0 ? undefined : Number(process.argv[at+1]),again:process.argv.includes("--repeat")});
  const status = {found:"후보",clear:"기준 미달",insufficient:"자료 부족"}, {window, missing, findings} = file.result;
  console.log("관측 "+window.from+"~"+window.to+"초",...missing);
  for (const f of [...findings,...(file.repeat ? staffing(file.repeat) : [])]) {
    console.log("["+status[f.status]+"] "+definitions[f.id].name+" · "+f.subject+" · "+f.value+" ("+f.numerator+" / "+f.denominator+")");
    for (const c of f.counter) console.log("    "+c);
  }
  console.log("실행 재현 일치 "+matched+(same === undefined ? "" : " · 저장된 탐색 결과와 일치 "+same));
  if (matched === false || same === false) process.exitCode = 1;
}
module.exports = {recompute};
