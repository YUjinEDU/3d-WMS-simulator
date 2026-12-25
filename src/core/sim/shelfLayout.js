"use strict";
// Receiving shelf beside each pack table (handled packing flow): where every unloaded pair stands. Pure geometry,
// used by the engine (which column a pair goes to), by the picker's hand-over animation and by the packing view.
// Local frame: origin at the table centre, +x along the bench, +z towards the packer. Pickers load from the north
// side (-z), the packer takes from the south side (+z).
const PAIR = { w: 0.33, h: 0.12, d: 0.19 }; // one shoe box: along x, up, along z (m)
const SHELF = { x: -1.4, z: -0.15, width: 0.7, depth: 1.02, decks: [0.3, 0.85, 1.4], across: 2, rows: 5, stack: 4, top: 1.95 };
const COLUMNS = SHELF.decks.length * SHELF.across * SHELF.rows;
const CAPACITY = COLUMNS * SHELF.stack;
const OVERFLOW = -1; // more pairs than the shelf holds: counted on the shelf's sign, never drawn as if they fitted

// Middle deck first (waist height), then the top, then the bottom; from the packer's side backwards.
const DECK_ORDER = [1, 2, 0];

/** World place of the pair `rank` (0 = lowest) in a column of the shelf at `table` ({x, z}). */
function shelfPlace(table, column, rank) {
  if (column === OVERFLOW) return { x: table.x + SHELF.x, y: SHELF.top + PAIR.h / 2, z: table.z + SHELF.z, overflow: true };
  const deck = DECK_ORDER[Math.floor(column / (SHELF.across * SHELF.rows))], c = column % (SHELF.across * SHELF.rows);
  const row = Math.floor(c / SHELF.across), side = c % SHELF.across;
  return {
    x: table.x + SHELF.x + (side - 0.5) * (PAIR.w + 0.01),
    y: SHELF.decks[deck] + PAIR.h * (rank + 0.5),
    z: table.z + SHELF.z + ((SHELF.rows - 1) / 2 - row) * (PAIR.d + 0.01),
    overflow: false,
  };
}

/** The column for the next pair of an order: beside its own pairs, else an empty column, else any with room. */
function columnFor(units, orderId) {
  const n = new Array(COLUMNS).fill(0), own = new Array(COLUMNS).fill(false);
  for (const u of units) if (u.column !== OVERFLOW) { n[u.column]++; if (u.orderId === orderId) own[u.column] = true; }
  let column = n.findIndex((k, i) => own[i] && k < SHELF.stack);
  if (column < 0) column = n.indexOf(0);
  if (column < 0) column = n.findIndex((k) => k < SHELF.stack);
  return column < 0 ? { column: OVERFLOW, rank: 0 } : { column, rank: n[column] };
}

module.exports = { PAIR, SHELF, COLUMNS, CAPACITY, OVERFLOW, shelfPlace, columnFor };
