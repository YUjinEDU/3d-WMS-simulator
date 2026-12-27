// @ts-check
"use strict";
const {t, num} = require("../words");
const {shownName} = require("./congestion");
// Labels, in the page's language, for recorded values, shared by the browser views and the Node-tested projections.
const status = {OPEN:t("state.order.open"), PICKED:t("state.picked"), PACKED:t("state.order.packed"), SHIPPED:t("state.order.shipped"),
  PENDING:t("state.task.open"), SHORT:t("state.task.short"), SKIPPED:t("state.task.skipped"), CANCELLED:t("state.task.cancelled"), WAITING_STOCK:t("state.task.waitstock")};
const stateOf = s => status[s] || s;
const time = s => s == null ? "—" : Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");
const secs = n => n < 1 ? t("time.under1") : t("time.secs", { n: num(Math.floor(n)) });
const phase = {setup:t("state.worker.preparing"),travel:t("state.worker.walking"),pick:t("state.worker.picking"),picking:t("state.worker.picking"),transfer:t("state.worker.picking"),unload:t("state.worker.unloading"),
  queue_unload:t("state.worker.unloadwait"),to_staging:t("state.worker.returning"),break:t("state.worker.break"),off_shift:t("state.worker.offshift"),idle:t("state.worker.idle")};
// Why the autonomous move rule (sim/movement/autonomy.js) holds a picker or turns a way down.
const moveWhy = {
  spot:t("move.spot"), oncoming:t("move.oncoming"), pace:t("move.pace"), beside:t("move.beside"),
  rejoin:t("move.rejoin"), mouth:t("move.mouth"), full:t("move.full"),
  ahead:t("move.ahead"), slower:t("move.slower"), taken:t("move.taken"), later:t("move.later"),
  pass:t("move.pass"), rackSide:t("move.rackSide"), keepRight:t("move.keepRight"),
  rack:t("move.rack"), person:t("move.person")
};
const waiting = {
  "give way at aisle end":t("wait.giveway"), "clear vehicle approach":t("wait.vehicle"),
  "turning in aisle":t("wait.turning"), "finding a way round":t("wait.round"), "aisle closed":t("wait.closed"), "out of service":t("wait.broken"), "packing queue":t("wait.packq"), waiting:t("wait.plain"),
  "backing off (wait cycle)":t("wait.backoff"), "yielding (backoff)":t("wait.backing"), "acknowledging yield":t("wait.ack")
};
const who = key => (_, a) => t(key, { who: shownName(a) });
function waitLabel(reason) {
  const lane = /^two-lane aisle: (\w+) \((.+)\)$/.exec(reason);
  if (lane) return moveWhy[lane[1]]+(/^[PF]/.test(lane[2]) ? " ("+lane[2]+")" : "");
  return waiting[reason] || reason.replace(/^yield to (.+)$/, who("wait.yield"))
    .replace(/^queued behind (.+)$/, who("wait.behind"))
    .replace(/^aisle queue /, t("wait.aisleQueue")).replace(/^aisle busy \((.+)\)$/, who("wait.busy"))
    .replace(/^waiting for (.+) to clear aisle$/, who("wait.clear")).replace(/^forklift (.+) in aisle$/, who("wait.fl"))
    .replace(/^aside for forklift (.+)$/, who("wait.aside")).replace(/^making room for (.+)$/, who("wait.room"))
    .replace(/^route reserved by (.+)$/, who("wait.reserved"));
}
module.exports = {stateOf, time, secs, phase, waitLabel, moveWhy};
