"use strict";
// The visitor's own products on the shelves of a block room (docs/design/two-rooms.md step 2, decisions 1 and 2). Every
// product of the whole file stands in the room, also those the day answered does not order, placed by roomCount.js's own
// rules through countRoom itself: best sellers by the file's other days (never the day answered), scattered by a seed,
// or a given list. One placing, not two copies: the engine gets the places the count walks to, as data.
//
//   const fill = fillRoom(room, wholeFileText, { day: "2010-12-06", places: { rule: "sellers" }, read: { columns, dateOrder }, start, cutoff });
//   (day: a day of work as question.js open() cuts it; start and cutoff in minutes, as open() has them: q.start, q.cutoff)
//   job.layout = fill.layout;     // block keys (lab/lib/layout.js) with placement: [[place id, product], ...] in walk order
//   fill.count                    // countRoom's answer for the same room and day: fit, walking, the products that carry the day
//   fill.warehouse                // { all, face, demand } of the file's products, for readOrders / question.js open()
//   productsWarehouse(text, read) // the same before the day is known (question.js open() needs it first)
//
// room: roomCount's form (normalizeRoom): aisles, aisleLengthM, aisleWidthM, levels, productsPerShelf, and optionally
// productsKept, buildingWidthM/buildingDepthM, packing ("middle", "left", "right": the engine's front-middle, -left, -right),
// packingAt. The engine builds packing where the pilot has it, so packingAt "middle" is refused here. The building is the count's business (fit); the engine's floor is the block and its strip.
const { readTable } = require("./orders");
const { countRoom, carryInto, dayInputs, prepareDay, placesOf } = require("./roomCount");

function tableOf(text, read) {
  const table = readTable(text, read);
  if (table.errors.length) throw Error("orders: " + table.errors.slice(0, 3).join("; "));
  return table;
}
const warehouseOf = (products) => { const all = new Set(products); return { all, face: all, demand: {} }; };

/** The file's products as the engine's warehouse of a room filled with them. */
function productsWarehouse(text, read = {}) {
  return warehouseOf(dayInputs(tableOf(text, read).items).products);
}

/**
 * -> { layout, count, warehouse, products, day }; throws one sentence naming what is wrong. day: the day answered, "YYYY-MM-DD";
 * null for a file of one day (its one day is used). toteUnits: the shoe boxes one person carries on a trip (roomCount's 4 when not given).
 * from: { room (the room now, roomCount's form), keep, target } when room is a changed one: places are the room now's, and the
 * products are carried into room as the rooms tool carries them (roomCount carryInto); then before is the room now's
 * { count, day } and kept says the table moved and the products stayed on their shelves.
 */
function fillRoom(room, text, { day = null, places = { rule: "sellers" }, read = {}, start = null, cutoff = null, toteUnits, from = null } = {}) {
  if (!room || typeof room !== "object") throw Error("room: give the room as aisles, aisleLengthM, aisleWidthM, levels and productsPerShelf");
  if (room.packingAt !== undefined && room.packingAt !== "pilot") throw Error(`room: packingAt ${JSON.stringify(room.packingAt)}; the simulation builds packing at the front, level with the middle aisle ("pilot"), so the count must use the same`);
  const inputs = dayInputs(tableOf(text, read).items, { start, cutoff }); // the shop's day of work, as people cuts it (orderDay.js)
  if (day === null && inputs.days.length > 1) throw Error(`orders: the file has orders on ${inputs.days.length} days; say which day is answered`);
  const answered = day ?? inputs.days[0].day, day0 = prepareDay(inputs, answered, { ...(toteUnits !== undefined && { toteUnits }) });
  const c = from ? carryInto(from.room, room, day0, places, from) : null, count = c ? c.b : countRoom(room, day0, places);
  if (!count.ok) throw Error("room: " + (count.problems.length ? count.problems.join("; ") : "the count could not place the products"));
  const r = count.room, pl = placesOf(r, count.geometry), per = r.productsPerShelf;
  const placement = [...count.slotOf].sort((a, b) => a[1] - b[1]).map(([product, k]) => [pl.locs[Math.floor(k / per)].id, product]);
  const products = placement.map(([, p]) => p);
  return {
    layout: { aisles: r.aisles, aisleLengthM: r.aisleLengthM, aisleWidthM: r.aisleWidthM, levels: r.levels, packing: "front-" + r.packing, productsPerShelf: per, placement },
    count, products, warehouse: warehouseOf(products), day: day0, ...(c && { before: { count: c.a, day: day0 }, kept: c.kept }),
  };
}

module.exports = { fillRoom, productsWarehouse };
