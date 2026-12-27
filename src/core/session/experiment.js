// @ts-check
"use strict";
const {t} = require("../words");
// Reads the runs of findings.repeat() as an experiment: one row per condition, and its difference from the base
// condition seed by seed. A seed fixes the orders and the draws, so the paired difference is what the condition did;
// the plain means also carry the spread between seeds.
const {levelOf} = require("./findings");
/** @type {readonly [string, string, string, number][]} */
const MEASURES = [["picked",t("exp.picked"),t("unit.pairs"),1],["shipped",t("ops.col.shipped"),t("unit.cases"),1],["short",t("ops.col.short"),t("unit.lines"),-1],["wait",t("exp.wait"),"%",-1]];

function stats(values) {
  const mean = values.reduce((a,b)=>a+b,0)/values.length;
  return {mean, min:Math.min(...values), max:Math.max(...values)};
}
function experiment(result) {
  const {initial, runs, spec:{pickers, seeds, factor}} = result, own = factor && levelOf(initial,factor.key);
  const levels = factor ? factor.values : [undefined];
  const at = (n, level, seed) => runs.find(r=>r.pickers === n && r.level === level && r.seed === seed);
  const value = (run, key) => key === "wait" ? run.wait*100 : run[key];
  // The open run's own condition, or the first one when it is not among those tried.
  const base = {pickers:pickers.includes(initial.pickers) ? initial.pickers : pickers[0], level:levels.includes(own) ? own : levels[0]};
  const rows = pickers.flatMap(n=>levels.map(level=>{
    const isBase = n === base.pickers && level === base.level, cells = {};
    for (const [key,,,good] of MEASURES) {
      const values = seeds.map(s=>value(at(n,level,s),key));
      const diffs = seeds.map((s,i)=>values[i]-value(at(base.pickers,base.level,s),key));
      cells[key] = {...stats(values), diff:isBase ? null : {...stats(diffs), better:diffs.filter(d=>d*good > 0).length, worse:diffs.filter(d=>d*good < 0).length}};
    }
    return {pickers:n, level, base:isBase, cells};
  }));
  return {rows, base, seeds:seeds.length};
}
// "Every seed agrees" is the strongest thing a handful of seeds can say; anything else stays open.
function verdict(diff, seeds) {
  if (!diff) return "base";
  if (diff.better === seeds) return "better";
  if (diff.worse === seeds) return "worse";
  return diff.better || diff.worse ? "mixed" : "same";
}
module.exports = {experiment, verdict, MEASURES};
