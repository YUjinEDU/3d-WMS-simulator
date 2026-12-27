// @ts-check
"use strict";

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
    throw Error(key + " 허용 범위 " + min + " ~ " + max + (integer ? " (정수)" : ""));
  return x;
}
/** @param {string} key @param {unknown} value @param {string[]} options */
function one(key, value, options) {
  if (typeof value !== "string" || !options.includes(value)) throw Error(key + " 선택 오류");
  return value;
}
/** @param {unknown} value */
function flag(value) {
  if (typeof value !== "boolean") throw Error("true 또는 false를 입력하세요.");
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
   * replenished or received, and no reach truck is needed (inventory.js stockForOrders); the record is the shelf: no
   * unrecorded pick or unscanned box, no phantom units at the start (docs/design/unpacked-orders.md). @param {unknown} x */
  stockRule: x => one("stockRule", x, ["original","enough"]),
  /** Fixed for the run like packFlow. Absent = original (every unit a pick of its own). "visit": the units of one order
   * and SKU taken at one place are one visit, its further units cost unitSec each (subsystems/picking.js). @param {unknown} x */
  lineRule: x => one("lineRule", x, ["original","visit"]),
  /** Fixed for the run like packFlow. Absent = original (a break that is due starts only when a trip ends). "due": a
   * picker without work starts a break that is due at once, in the lull, not with the next rush (subsystems/picking.js,
   * docs/design/last-orders.md). @param {unknown} x */
  breakRule: x => one("breakRule", x, ["original","due","roster"]),
  /** Seconds a further unit of a visit takes (lineRule "visit"); absent = picking.js VISIT_UNIT_SEC, 0.9 s, measured
   * for loose pieces (0 to 1.1 s; a whole case about 4.3 s): docs/data/unit-time.md. @param {unknown} x */
  unitSec: x => range("unitSec", x, 0, 5, false),
  /** Fixed for the run. Mean seconds of one pick at waist height, search + touch + scan (absent: the engine's draws, 15.1 s
   * with the defaults): the draws keep their shape and are scaled to it; interruptions and further units of a visit are
   * not (sim/parameters.js pickScale, docs/design/pace.md). From the visitor's lines an hour: lab/lib/pace.js. @param {unknown} x */
  pickSec: x => range("pickSec", x, 1, 120, false),
  /** At most this many units on one trip (absent: the trolley's 27). @param {unknown} x */
  tripUnits: x => range("tripUnits", x, 1, 27 * 24),
  /** Fixed for the run. "space": a carton holds pieces by space (unitsPerBox) and takes a base time plus packPieceSec a
   * further piece (subsystems/packing.js); absent = original (a web parcel of up to 3, a store carton of up to 6). @param {unknown} x */
  cartonRule: x => one("cartonRule", x, ["original","space"]),
  /** Seconds each further piece adds to a carton (cartonRule "space"); absent = packing.js PACK_PIECE_SEC, 5 s (a guess). @param {unknown} x */
  packPieceSec: x => range("packPieceSec", x, 0, 30, false),
  /** Fixed for the run. How many pieces fit where one shoe box fits on the trolley (absent: 1, a shoe box). 0.5: an item
   * takes two box places. A tote compartment then holds 4 x unitsPerBox pieces of one order, a trip 27 x unitsPerBox
   * (subsystems/dispatch.js). @param {unknown} x */
  unitsPerBox: x => x === 0.5 ? 0.5 : range("unitsPerBox", x, 1, 24),
  /** At most this many visits (different order, SKU and place) on one trip (absent: no limit but tripUnits). @param {unknown} x */
  tripVisits: x => range("tripVisits", x, 1, 27),
  /** Fixed for the run like packFlow. Absent = trolley. "tote": people walk with a tote, no trolley, on the block floor
   * only (sim/movement/toteGrid.js; the pilot, docs/design/layout-study.md section 8). @param {unknown} x */
  carrier: x => one("carrier", x, ["trolley","tote"]),
  /** m/s walking with a tote (carrier "tote"); absent = toteGrid.js TOTE.speed, 1.2, a guess. @param {unknown} x */
  walkSpeedTote: x => range("walkSpeedTote", x, 0.5, 2, false),
  /** Fixed for the run (carrier "tote"). Seconds added to a pick when somebody else is in its aisle as the walk to it
   * begins; absent = 0 (people pass each other freely, layout-study.md section 9; 6 s is the slow case). @param {unknown} x */
  companySec: x => range("companySec", x, 0, 30, false),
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
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("설정 형식 오류");
  /** @type {Record<string, boolean|string|number>} */
  const result = {};
  for (const [k,v] of Object.entries(input)) {
    if (!Object.hasOwn(live,k)) throw Error("지원하지 않는 설정 " + k);
    result[k] = live[/** @type {keyof typeof live} */ (k)](v);
    if (k === "locationAccuracyTarget") result.phantomInitialRate = +(1 - Number(v)).toFixed(4);
  }
  return result;
}
/** @typedef {{strategy:string, pickers:number, packers:number, forklifts:number, seed:number, stockSeed:number, rngMode:string, dispatchPolicy:string, freezePlan:boolean, fifoBatch:boolean, settings:Record<string,unknown>}} Scenario */
/** @param {Scenario} s */
function normalize(s) {
  if (!s || typeof s !== "object") throw Error("초기 설정이 없습니다.");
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
  for (const key of Object.keys(s)) if (!Object.hasOwn(options,key)) throw Error("알 수 없는 항목 " + key);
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
