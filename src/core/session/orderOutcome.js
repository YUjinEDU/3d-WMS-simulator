// @ts-check
"use strict";
// Every order of a run: packed, or named with the reason it is not. Reads the simulator only. "The day is done" when
// every order is packed; an answer that says so must count the rest (docs/design/unpacked-orders.md).
//   held          held as an exception at packing (detail: the hold's reason), and nothing resolves such a hold
//   nothing       every line resolved without a recorded pick (short or not found), and no pair of it at packing
//   packing       picked, not packed when the run ended
//   picking       released, some lines not picked or short yet when the run ended
//   not-released  its wave was not released when the run ended
//   other         a status this list does not know (detail: the status)
const REASONS = Object.freeze(["held", "nothing", "packing", "picking", "not-released", "other"]);

/** ids: the orders to account for (default: every order the run was given). keep: how many unpacked orders to list. */
function orderOutcomes(sim, ids = [...sim.orderLines.keys()], keep = 200) {
  const { wms, packing: pk } = sim, held = new Map();
  for (const h of sim.holds.exceptionHold) if (h.orderId != null && !held.has(String(h.orderId))) held.set(String(h.orderId), h.reason);
  const atPacking = (id) => pk.ecomQueues.has(id) || pk.b2bQueues.has(id) || sim.packStations.some((s) => String(s.activeJob?.orderId) === id) || (sim.orderAboard.get(id) || 0) > 0;
  const byReason = Object.fromEntries(REASONS.map((r) => [r, 0])), unpacked = [];
  let packed = 0;
  for (const raw of ids) {
    const id = String(raw), so = wms.salesOrders.get(id);
    if (so && so.packedAt !== null && so.packedAt !== undefined) { packed++; continue; }
    let reason, detail = null;
    if (held.has(id)) [reason, detail] = ["held", held.get(id)];
    else if (!so) reason = "not-released";
    else if (so.status === "PICKED") reason = "packing";
    else if (so.status === "OPEN" && wms.isOrderResolved(so)) reason = so.pickedQty <= 0 && !atPacking(id) ? "nothing" : "packing";
    else if (so.status === "OPEN") reason = "picking";
    else [reason, detail] = ["other", so.status];
    byReason[reason]++;
    if (unpacked.length < keep) unpacked.push({ id, reason, detail });
  }
  return { total: ids.length, packed, byReason, unpacked, listed: unpacked.length };
}

module.exports = { orderOutcomes, REASONS };
