"use strict";
// How one person tends to walk: how long to wait for a taken pick place, the gap kept to others, how wide corners are taken.
// Drawn once per picker from the run seed under its own name. It does not touch the run's streams (rngStreams.js), so
// picks, speeds and errors stay the same with or without styles, in every random mode. The spreads are assumptions (C).
const { makeEventPrng } = require("../rngStreams");

const PLAIN = Object.freeze({ patience: 1, gap: 0.25, corner: 1 });

function styleOf(seed, id) {
  const u = makeEventPrng(seed, "move.style", id, "v1");
  const spread = (lo, hi) => Math.round((lo + (hi - lo) * u()) * 100) / 100;
  return { patience: spread(0.6, 2.2), gap: spread(0.18, 0.4), corner: spread(0.75, 1.15) };
}

module.exports = { styleOf, PLAIN };
