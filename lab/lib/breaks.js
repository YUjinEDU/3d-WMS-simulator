"use strict";
// What the engine does about rest breaks, read from its own constants (never typed into a sentence): a picker rests BREAK_SECONDS about every
// 4 h * BREAK_SECONDS / legalBreakPer4h (WarehouseSim.breakIntervalSec). With the people tools' breakRule "due" the break is taken in a quiet moment.
const { BREAK_SECONDS } = require("../../src/core/sim/subsystems/shared");
const { PARAMETER_SPECS } = require("../../src/core/sim/parameters");
const legal = PARAMETER_SPECS.find((p) => p.key === "legalBreakPer4h").value;
const BREAK_MIN = BREAK_SECONDS / 60, EVERY_H = Math.round(((4 * 3600 * BREAK_SECONDS) / Math.max(BREAK_SECONDS, legal) / 3600) * 10) / 10;
module.exports = { BREAK_MIN, EVERY_H };
