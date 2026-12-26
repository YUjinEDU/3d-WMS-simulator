// @ts-check
"use strict";
// Every order of a run: packed, or named with the reason it is not. Reads the simulator only. "The day is done" when
// every order is packed; an answer that says so must count the rest (docs/design/unpacked-orders.md).
//   held          some of its pairs are held as an exception at packing (detail: the hold's reason), even when the
//                 rest was packed; nothing resolves such a hold. A refused carton is one of these.
//   nothing       every line resolved without a recorded pick, and no pair of it at packing (detail: "no shelf" when
//                 no product of it has a pick shelf in this layout, else "short")
//   packing       picked, not packed when the run ended
//   picking       released, some lines not picked or short yet when the run ended
//   not-released  its wave was not released when the run ended
//   other         a status this list does not know (detail: the status)
// packedShort counts packed orders with a short line: packed, but without every pair (the record's backorder waits).
const REASONS = Object.freeze(["held", "nothing", "packing", "picking", "not-released", "other"]);

/** ids: the orders to account for (default: every order the run was given). keep: how many unpacked orders to list
 * (sort is stable: within a reason, in the order of ids). */
function orderOutcomes(sim, ids = [...sim.orderLines.keys()], keep = 200) {
  const { wms, packing: pk } = sim, held = new Map();
  for (const h of sim.holds.exceptionHold) if (h.orderId != null && !held.has(String(h.orderId))) held.set(String(h.orderId), h.reason);
  const atPacking = (id) => pk.ecomQueues.has(id) || pk.b2bQueues.has(id) || sim.packStations.some((s) => String(s.activeJob?.orderId) === id) || (sim.orderAboard.get(id) || 0) > 0;
  const shelved = (key) => (sim.trueInventory.sku.get(key)?.face.length || 0) > 0;
  const byReason = Object.fromEntries(REASONS.map((r) => [r, 0])), unpacked = [];
  let packed = 0, packedShort = 0;
  for (const raw of ids) {
    const id = String(raw), so = wms.salesOrders.get(id);
    if (so && so.packedAt !== null && so.packedAt !== undefined && !held.has(id)) { packed++; if (so.shortQty > 0) packedShort++; continue; }
    let reason, detail = null;
    if (held.has(id)) [reason, detail] = ["held", held.get(id)];
    else if (!so) reason = "not-released";
    else if (so.status === "PICKED") reason = "packing";
    else if (so.status === "OPEN" && wms.isOrderResolved(so)) {
      if (so.pickedQty <= 0 && !atPacking(id)) [reason, detail] = ["nothing", so.lines.every((l) => !shelved(l.skuKey)) ? "no shelf" : "short"];
      else reason = "packing";
    }
    else if (so.status === "OPEN") reason = "picking";
    else [reason, detail] = ["other", so.status];
    byReason[reason]++;
    unpacked.push({ id, reason, detail });
  }
  // The listed ones in the order of REASONS: held and short orders first, not buried under orders never released.
  const rank = (u) => REASONS.indexOf(u.reason), listed = unpacked.sort((a, b) => rank(a) - rank(b)).slice(0, keep);
  return { total: ids.length, packed, packedShort, byReason, unpacked: listed, listed: listed.length };
}

module.exports = { orderOutcomes, REASONS };
