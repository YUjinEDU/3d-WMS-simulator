// @ts-check
"use strict";
const {t} = require("../words");

// Commands apply at a tick boundary. A count changed at tick n affects tick n+1.
function metrics(sim, recording) {
  const end = sim.tickCount;
  let pickerTicks = 0, count = recording.initial.pickers, last = 0;
  for (const a of recording.commands) {
    if (a.type !== "pickers") continue;
    pickerTicks += (a.tick-last)*count;
    last = a.tick;
    count = a.value;
  }
  pickerTicks += (end-last)*count;
  const staffed = end ? pickerTicks / end * sim.simTime : 0;
  const split = sim.timeSplit;
  const active = split.travel + split.search + split.pick + split.setup + split.other + split.wait;
  const k = sim.getKpis();
  const rate = sec => sec > 0 ? +(k.inventory.picked*3600/sec).toFixed(2) : null;
  return [
    ["elapsed_s", t("met.elapsed"), sim.simTime, t("unit.s"), t("met.elapsed.tip")],
    ["picked", t("met.picked"), k.inventory.picked, t("unit.pairs"), t("met.picked.tip")],
    ["short", t("ops.col.short"), k.inventory.short, t("unit.lines"), t("met.short.tip")],
    ["active_rate_v1", t("met.active"), rate(active), t("unit.pairsPerHour"), t("met.active.tip")],
    ["staffed_rate_v1", t("met.staffed"), rate(staffed), t("unit.pairsPerHour"), t("met.staffed.tip")],
    ["wait_s", t("met.wait"), +split.wait.toFixed(2), t("unit.s"), t("met.wait.tip")],
    ["packed", t("state.order.packed"), sim.wms.metrics.ordersPacked, t("unit.orders"), t("met.packed.tip")],
    ["shipped", t("state.order.shipped"), sim.wms.metrics.ordersShipped, t("unit.orders"), t("met.shipped.tip")],
    ["drift", t("state.stock.mismatch"), sim.wms.computeInventoryAccuracy().driftRecords, t("unit.records"), t("met.drift.tip")]
  ];
}
module.exports = {metrics};
