"use strict";
// The sim of a room's day (docs/design/room-in-3d.md): what lab/lib/engine.js World builds for a try in the visitor's own room, from what readDay
// gave (session/yourDay.js): the block layout of seen.floor, the room's products as the refs, no dataset demand, the day's waves and SKUs, the
// scenario's options. Pure: no three.js, no DOM; the same in Node (scripts/session.js create) and in the 3D page's room player.
const { WarehouseSim } = require("../sim");
const { engineOptions } = require("../session/scenario");
const { roomLayout } = require("../session/yourDay");

/** @param {any} initial the scenario @param {{ waves: any[], skus: string[] }} day @param {any} floor readDay's floor @param {any} [extra] more sim options (callbacks) */
function roomSim(initial, day, floor, extra = {}) {
  const { layout, data } = roomLayout(floor, initial.strategy);
  return new WarehouseSim({ ...layout, refs: data.refs, demand: {}, waves: day.waves, skus: day.skus, ...engineOptions(initial), ...extra });
}

module.exports = { roomSim };
