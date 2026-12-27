"use strict";
const fs = require("node:fs");
const {WarehouseSim, buildHeadlessLayout} = require("../src/core/sim");
const {engineOptions} = require("../src/core/session/scenario");
const {playTo, validate, checkpoint} = require("../src/core/session/recording");
const data = require("../data/footwear.json");
const {demand,waves,skus} = require("../data/waves.json");
const cad = require("../data/cad_layout.json");

// day: a day of one's own (recording.js normalizeDay, src/core/session/yourDay.js) instead of the dataset's waves; the demand that
// slots the racks stays the dataset's, as in the lab.
function create(initial, day, floor) {
  // the visitor's own room (session/yourDay.js readDay floor); required here so that a run of the hall loads only what the model hash covers
  if (floor) return require("../src/core/room/roomSim").roomSim(initial, day, floor);
  const options = engineOptions(initial);
  return new WarehouseSim({...buildHeadlessLayout(data,initial.strategy,cad),refs:data.refs,demand,waves:day ? day.waves : waves,skus:day ? day.skus : skus,...options});
}
function reproduce(input, tick) {
  const file = validate(input,require("./model_version"));
  const sim = create(file.initial,file.day);
  const {matched} = playTo(sim,file,tick);
  return {matched,result:checkpoint(sim), kpis:sim.getKpis()};
}
if (require.main === module) {
  const [, , filename, tick] = process.argv;
  if (!filename) throw Error("npm run reproduce -- run.json [tick]");
  const report = reproduce(JSON.parse(fs.readFileSync(filename,"utf8")),tick === undefined ? undefined : Number(tick));
  console.log(JSON.stringify(report,null,2));
  if (report.matched === false) process.exitCode = 1;
}
module.exports = {create,reproduce};
