"use strict";

// The ranker receives a projection of the WMS, never physical stock, routes or the simulation.
function rankByAvailable(rows) {
  return rows.slice().sort((a,b) => (b.recorded-b.assigned) - (a.recorded-a.assigned) ||
    a.index-b.index).map(row=>row.index);
}

function orderedFaces(sim, cells) {
  if (sim.config.facePolicy !== "recorded-first" || cells.length < 2) return cells;
  const rows = cells.map((cell,index) => ({
    index, recorded: sim.wms.getSystemQty(cell), assigned: sim.reserved.get(cell) || 0
  }));
  return rankByAvailable(rows).map(index=>cells[index]);
}
module.exports = {rankByAvailable, orderedFaces};
