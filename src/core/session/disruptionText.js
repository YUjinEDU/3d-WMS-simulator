// @ts-check
"use strict";
const {t} = require("../words");
// Wording for disturbances. What the engine does with each is in sim/subsystems/disruptions.js.
const kinds = {
  aisle:{name:t("dis.aisle.name"), affected:t("dis.affected.lines"), rule:t("dis.aisle.rule")},
  picker:{name:t("dis.picker.name"), affected:t("dis.affected.lines"), rule:t("dis.picker.rule")},
  forklift:{name:t("dis.forklift.name"), affected:t("dis.affected.jobs"), rule:t("dis.forklift.rule")},
  station:{name:t("dis.station.name"), affected:t("dis.affected.returned"), rule:t("dis.station.rule")},
  stock:{name:t("dis.stock.name"), affected:t("dis.affected.missing"), unit:t("unit.pairs"), rule:t("dis.stock.rule")},
  burst:{name:t("dis.burst.name"), affected:t("dis.affected.waves"), unit:t("unit.waves"), rule:t("dis.burst.rule")},
  wms:{name:t("dis.wms.name"), affected:t("dis.affected.held"), rule:t("dis.wms.rule")},
  lag:{name:t("dis.lag.name"), affected:t("dis.affected.late"), unit:t("unit.s"), rule:t("dis.lag.rule")}
};
const states = {scheduled:t("dis.state.scheduled"), active:t("dis.state.active"), recovering:t("dis.state.recovering"), recovered:t("dis.state.recovered"), cancelled:t("state.task.cancelled")};
const minutes = ticks => +(ticks/240).toFixed(1);
// v is a command value or an event from the engine.
function describe(v, zoneName = x=>x) {
  const k = kinds[v.kind], target = v.kind === "aisle" ? zoneName(v.target) : v.target;
  return k.name+(target ? " "+target : "")+(v.amount ? " "+v.amount+k.unit : "");
}
module.exports = {kinds, states, minutes, describe};
