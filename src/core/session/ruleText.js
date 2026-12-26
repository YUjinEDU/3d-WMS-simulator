// @ts-check
"use strict";
const {t} = require("../words");
// Wording for the replaceable work rules: planning/workRules.js, and faceSelection.js for facePolicy.
// fixed: chosen when a run starts and never changed in it.
const original = "original";
const rules = {
  facePolicy:{name:t("rule.face.name"), options:{[original]:t("rule.face.original"),"recorded-first":t("rule.face.recorded")},
    text:t("rule.face.text")},
  batchRule:{name:t("rule.batch.name"), options:{[original]:t("rule.batch.original"),"near-aisles":t("rule.batch.near")},
    text:t("rule.batch.text")},
  assignRule:{name:t("rule.assign.name"), options:{[original]:t("rule.assign.original"),"least-lines":t("rule.assign.least")},
    text:t("rule.assign.text")},
  refillRule:{name:t("rule.refill.name"), options:{[original]:t("rule.order.request"),"shortage-first":t("rule.refill.shortage")},
    text:t("rule.refill.text")},
  packRule:{name:t("rule.pack.name"), options:{[original]:t("rule.pack.original"),"due-first":t("rule.pack.due")},
    text:t("rule.pack.text")},
  countRule:{name:t("rule.count.name"), options:{[original]:t("rule.order.request"),"busy-first":t("rule.count.busy")},
    text:t("rule.count.text")},
  moveRule:{name:t("rule.move.name"), fixed:true, options:{[original]:t("rule.move.original"),autonomous:t("rule.move.auto"),"autonomous-styles":t("rule.move.styles")},
    text:t("rule.move.text")},
  liftRule:{name:t("rule.lift.name"), fixed:true, options:{[original]:t("rule.lift.original"),"two-stop":t("rule.lift.twostop")},
    text:t("rule.lift.text")},
  scanRule:{name:t("rule.scan.name"), fixed:true, options:{[original]:t("scan.mode.orig"),physical:t("rule.scan.pda")},
    text:t("rule.scan.text")}
};
const isRule = key => Object.hasOwn(rules,key);
// How often the rule mattered in the measured arm. A rule that never had two candidates cannot make a difference.
function useText(use) {
  if (!use) return t("rule.use.none");
  return t("rule.use", { asked: use.asked, changed: use.changed, note: use.refused ? t("rule.use.refused", { count: use.refused }) : "" });
}
module.exports = {rules, isRule, useText, original};
