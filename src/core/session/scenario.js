// @ts-check
"use strict";
const {t} = require("../words");

const {names} = require("../sim/planning/workRules");
// This boundary contains only serializable settings. Study arms/tapes stay in their runner.
const profiles = Object.freeze({
  browser: Object.freeze({pickers: 3, packers: 4, forklifts: 2, packFlow: "line"}),
  headless: Object.freeze({pickers: 6, packers: 4, forklifts: 2, strategy: "CLASS-BASED", hours: 4, warmupMin: 0}),
  study1: Object.freeze({pickers: 6, packers: 4, forklifts: 2, strategy: "RANDOM", hours: 4, warmupMin: 20})
});
/** @param {string} key @param {unknown} x @param {number} min @param {number} max @param {boolean} [integer] */
function range(key, x, min, max, integer = true) {
  if (typeof x !== "number" || !Number.isFinite(x) || (integer && !Number.isInteger(x)) || x < min || x > max)
    throw Error(t("scn.err.range", { key, min, max, int: integer ? t("scn.err.integer") : "" }));
  return x;
}
/** @param {string} key @param {unknown} value @param {string[]} options */
function one(key, value, options) {
  if (typeof value !== "string" || !options.includes(value)) throw Error(t("scn.err.choice", { key }));
  return value;
}
/** @param {unknown} value */
function flag(value) {
  if (typeof value !== "boolean") throw Error(t("scn.err.bool"));
  return value;
}
/** @param {unknown} value */
function seed(value) { return range("seed", value, 0, 4294967295); }
const live = {
  /** @param {unknown} x */
  facePolicy: x => one("facePolicy", x, ["original","recorded-first"]),
  /** @param {unknown} x */
  batchRule: x => one("batchRule", x, names("batchRule")),
  /** @param {unknown} x */
  assignRule: x => one("assignRule", x, names("assignRule")),
  /** @param {unknown} x */
  refillRule: x => one("refillRule", x, names("refillRule")),
  /** @param {unknown} x */
  packRule: x => one("packRule", x, names("packRule")),
  /** @param {unknown} x */
  countRule: x => one("countRule", x, names("countRule")),
  /** Fixed for the run (WarehouseSim.reset); recording.js refuses it as a change. Absent = direct. @param {unknown} x */
  packFlow: x => one("packFlow", x, ["direct","handled","line"]),
  /** Fixed for the run like packFlow. Absent = original. @param {unknown} x */
  moveRule: x => one("moveRule", x, ["original","autonomous","autonomous-styles"]),
  /** Fixed for the run like packFlow. Absent = original. @param {unknown} x */
  scanRule: x => one("scanRule", x, ["original","physical"]),
  /** Fixed for the run like packFlow. Absent = original. "enough": every ordered pair is on its shelf, nothing is
   * replenished or received, and no reach truck is needed (inventory.js stockForOrders). @param {unknown} x */
  stockRule: x => one("stockRule", x, ["original","enough"]),
  /** @param {unknown} x */
  liftRule: x => one("liftRule", x, ["original","two-stop"]),
  autoRelease: flag, enabled: flag,
  /** @param {unknown} x */
  orderProfile: x => one("orderProfile", x, ["omnichannel","b2b_store","ecom"]),
  /** @param {unknown} x */
  ecomMaxLines: x => range("ecomMaxLines", x, 1, 6),
  /** @param {unknown} x */
  wrongScanProb: x => range("wrongScanProb", x, 0, .15, false),
  /** @param {unknown} x */
  unrecordedMoveProb: x => range("unrecordedMoveProb", x, 0, .1, false),
  /** @param {unknown} x */
  locationAccuracyTarget: x => range("locationAccuracyTarget", x, .98, .995, false)
};
/** @param {unknown} input */
function settings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error(t("scn.err.format"));
  /** @type {Record<string, boolean|string|number>} */
  const result = {};
  for (const [k,v] of Object.entries(input)) {
    if (!Object.hasOwn(live,k)) throw Error(t("scn.err.setting", { k }));
    result[k] = live[/** @type {keyof typeof live} */ (k)](v);
    if (k === "locationAccuracyTarget") result.phantomInitialRate = +(1 - Number(v)).toFixed(4);
  }
  return result;
}
/** @typedef {{strategy:string, pickers:number, packers:number, forklifts:number, seed:number, stockSeed:number, rngMode:string, dispatchPolicy:string, freezePlan:boolean, fifoBatch:boolean, settings:Record<string,unknown>}} Scenario */
/** @param {Scenario} s */
function normalize(s) {
  if (!s || typeof s !== "object") throw Error(t("scn.err.initial"));
  const options = {
    strategy: one("strategy", s.strategy, ["RANDOM","CLASS-BASED","DEDICATED","HYBRID"]),
    pickers: range("pickers", s.pickers, 1, 8),
    packers: range("packers", s.packers, 1, 8),
    forklifts: range("forklifts", s.forklifts, s.settings?.stockRule === "enough" ? 0 : 1, 2),
    seed: seed(s.seed), stockSeed: seed(s.stockSeed),
    rngMode: one("rngMode", s.rngMode, ["isolated","legacy"]),
    dispatchPolicy: one("dispatchPolicy", s.dispatchPolicy, ["shipped","frozen-shortest"]),
    freezePlan: flag(s.freezePlan), fifoBatch: flag(s.fifoBatch),
    settings: settings(s.settings)
  };
  for (const key of Object.keys(s)) if (!Object.hasOwn(options,key)) throw Error(t("scn.err.item", { key }));
  delete options.settings.phantomInitialRate;
  return options;
}
/** @param {Scenario} input */
function engineOptions(input) {
  const s = normalize(input);
  const {seed, stockSeed, rngMode, dispatchPolicy, fifoBatch, freezePlan} = s;
  return {
    pickerCount:s.pickers, packStationCount:s.packers, forkliftCount:s.forklifts,
    realism:{...settings(s.settings), seed, stockSeed, rngMode, dispatchPolicy, fifoBatch, freezePlan}
  };
}
module.exports = { profiles, normalize, engineOptions, settings, range, live };
