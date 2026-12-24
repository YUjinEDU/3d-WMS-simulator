// @ts-check
"use strict";
// Replaceable operating decisions (docs/work-rules-ko.md). A rule receives rows of allow-listed values and returns
// the order in which to try them, as a permutation of row indexes. It never receives the simulator, so it cannot
// reserve or move anything: the engine takes the first row that is feasible. "original" is the built-in order and
// calls nothing. The setting name is the key; session/scenario.js validates it, recordings carry it.
// (Which location a line is picked from has the same shape and lives in faceSelection.js: setting facePolicy.)

/** Orders of one wave; trolleys are filled in the returned order.
 * @typedef {{order:string, lines:number, side:number, firstRow:number, lastRow:number}} OrderRow */
/** Free pickers; the first one gets the next batch. @typedef {{picker:string, confirmedLines:number}} PickerRow */
/** Replenishment trips. @typedef {{aisle:number, tasks:number, shortPairs:number, faceRecorded:number}} RefillRow */
/** Orders at packing; incomplete ones are skipped by the engine.
 * @typedef {{order:string, dueAt:number, pairs:number, waitedSec:number}} PackRow */
/** Requested counts. @typedef {{count:string, location:string, recorded:number, openLines:number, waitedSec:number}} CountRow */

/** Ascending by each key in turn. Equal rows keep the built-in order.
 * @template R @param {...((row:R)=>number)} keys @returns {(rows:readonly R[])=>number[]} */
function by(...keys) {
  return (rows) => rows.map((_, i) => i).sort((a, b) => {
    for (const key of keys) { const x = key(rows[a]), y = key(rows[b]); if (x !== y) return x < y ? -1 : 1; }
    return a - b;
  });
}

/** @type {Record<string, Record<string, ((rows:readonly any[])=>number[])|null>>} */
const RULES = {
  batchRule: { original: null, "near-aisles": by((/** @type {OrderRow} */ r) => r.side, (r) => r.firstRow + r.lastRow) },
  assignRule: { original: null, "least-lines": by((/** @type {PickerRow} */ r) => r.confirmedLines) },
  refillRule: { original: null, "shortage-first": by((/** @type {RefillRow} */ r) => -r.shortPairs, (r) => r.faceRecorded) },
  packRule: { original: null, "due-first": by((/** @type {PackRow} */ r) => r.dueAt) },
  countRule: { original: null, "busy-first": by((/** @type {CountRow} */ r) => -r.openLines) },
};
/** @param {string} key */
const names = (key) => Object.keys(RULES[key]);

/** @param {unknown} order @param {number} n */
function isOrder(order, n) {
  return Array.isArray(order) && order.length === n && new Set(order).size === n &&
    order.every((i) => Number.isInteger(i) && i >= 0 && i < n);
}

/** items in the order the configured rule gives. describe builds a row; it runs only when a rule is set.
 * sim.ruleUse counts how often it had a choice, changed the order, or gave no valid order (built-in order used).
 * @template T @param {any} sim @param {string} key @param {T[]} items @param {(item:T)=>object} describe @returns {T[]} */
function ruled(sim, key, items, describe) {
  const rule = RULES[key][sim.config[key]];
  if (!rule || items.length < 2) return items;
  /** @type {number[]} */
  let order = [];
  try { order = rule(Object.freeze(items.map((x) => Object.freeze(describe(x))))); } catch { /* refused below */ }
  if (!sim.ruleUse) sim.ruleUse = {};
  const use = sim.ruleUse[key] || (sim.ruleUse[key] = { asked: 0, changed: 0, refused: 0 });
  use.asked++;
  if (!isOrder(order, items.length)) { use.refused++; return items; }
  if (order.some((x, i) => x !== i)) use.changed++;
  return order.map((i) => items[i]);
}

module.exports = { RULES, names, ruled };
