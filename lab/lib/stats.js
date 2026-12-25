"use strict";
const round = (x, n = 2) => (Number.isFinite(x) ? +x.toFixed(n) : null);
const mean = (a) => a.reduce((n, x) => n + x, 0) / a.length;
function quantile(values, p) {
  const s = [...values].sort((a, b) => a - b), at = (s.length - 1) * p, lo = Math.floor(at);
  return s[lo] + (s[Math.ceil(at)] - s[lo]) * (at - lo);
}
// Seeded numbers for choosing what to try; never used inside a simulation.
function generator(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
module.exports = { round, mean, quantile, generator };
