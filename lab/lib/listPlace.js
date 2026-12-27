"use strict";
// The visitor's list of where products stand, read once and placed on a room: the steps people (question.js) and rooms
// --where take, in one place: partsOf and numberingOf (rooms.js), readLocations (locations.js), whereOf and placeList
// (roomWhere.js). The page's room form (src/ask/room.js, through ask/roomlab.js) reads it once a file and places it on every
// room it counts, so the form, people and rooms put each product on the same shelf.
const { readLocations } = require("./locations");
const { whereOf, placeList } = require("./roomWhere");
const { partsOf, numberingOf, RoomError, WAYS } = require("./rooms");

/**
 * The list's text against the order file's items (orders.js readTable(...).items); parts, numbering and columns as people
 * take them (--parts, --numbering, --whereColumns). -> { where (whereOf), way (how the bays run: given, or the first of
 * rooms.js WAYS), wayGiven, numbering (the way as given, null when not: rooms counts every way) }. Throws a RoomError where
 * people refuse the list or ask about it (roomWords.js errorWords words it; listForm.js gives the same as data).
 */
function listWhere(text, items, { parts, numbering, columns } = {}) {
  const places = partsOf(parts), n = numberingOf(numbering);
  const L = readLocations(text, { columns, ...(places !== undefined && { places }) });
  const where = whereOf(L, items, { gapsEmpty: n.gaps });
  if (where.refused) throw new RoomError(where.refused.code, where.refused);
  if (where.ask) throw new RoomError("listAsk", { ask: where.ask, question: where.question });
  return { where, way: n.way ?? WAYS[0], wayGiven: !!n.way, numbering: n.way ?? null };
}

/** The list on one room (roomCount's form) -> placeList's { ok, list (product -> place id), moved, scattered } or { ok: false, problem: "aisles" | "full" | "room" }. */
const listOn = (lw, room) => placeList(lw.where, room, lw.way);

module.exports = { listWhere, listOn };
