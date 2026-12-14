# WMS adapter (Phase 6B)

| File | Role |
|---|---|
| `WmsAdapter.js` | Contract and typed error codes. Implements the InformationLayer-shaped seam once, on top of core methods. Holds the reconciliation helper. |
| `LocalWms.js` | Pure in-memory WMS following Sentry v1.37 rules. Synchronous, deterministic, Node or browser. |
| `SentryWms.js` | HTTP client for Sentry: JWT per picker, request queue (concurrency + rate cap), retries, id mapping, import payloads. |
| `mapping.js` | Dataset → bins, items, UPCs, `pick_sequence`, orders, synthetic opening stock. |

**Seed from the sim's inventory.** `buildSeed` regenerates opening stock with default capacities (seed 9173). When the sim runs with other capacities or another seed, replace `initialStock` with `stockFromInventory(state)` as shown below, or reconciliation will show differences from the very first tick.

Statuses come from `../constants.js` (`SO_STATUS`, `BATCH_STATUS`, `TASK_STATUS`, `PO_STATUS`).

## Wiring into InformationLayer

The seam methods have the same names and argument shapes as the block at the end of `InformationLayer.js`, so it can delegate without changes:

```js
const { LocalWms } = require("./wms/LocalWms");           // or SentryWms
this.wms = new LocalWms();
const seed = mapping.buildSeed(data, waves, { strategy });
seed.initialStock = mapping.stockFromInventory(inventoryState); // the sim's inventory.js state, not buildSeed's defaults
this.wms.seed(seed);                                         // once, at reset
// seam
createWave(args)                     { return this.wms.createWave(args); }   // {waveId, orderIds, stops, actor, supervisor, simTime} -> {batchId, stopTaskMap}
nextTask(batchId)                    { return this.wms.nextTask(batchId); }
confirmPick(actor, args)             { return this.wms.confirmPick(actor, args); }          // {taskId, qty, simTime, barcode?}
reportShort(actor, supervisor, args) { return this.wms.reportShort(actor, supervisor, args); } // {taskId, qtyFound, simTime}
transfer(actor, args)                { return this.wms.transfer(actor, args); }             // {source, targetDeltas, simTime}
receive(receiver, args)              { return this.wms.receive(receiver, args); }           // {skuPairs, varianceShort, simTime}
packVerify(packer, supervisor, args) { return this.wms.packVerify(packer, supervisor, args); }
packComplete(packer, supervisor, args) { return this.wms.packComplete(packer, supervisor, args); }
ship(shipper, args)                  { return this.wms.ship(shipper, args); }               // {orderIds, carrier, simTime}
```

The seam also adds `completeBatch(actor, batchId, simTime)`, `cancelBatch(actor, supervisor, batchId, cells, simTime)`, `putaway(actor, {cellsAndAdds, simTime})`, `scan(actor, {taskId, barcode, simTime})`, `divergences()`, `wmsOrderId(soId)` and `drain()`.

How it behaves:

- **Ids.** `createWave` mints `B-n` / `T-n` ids at once: one unit task per stop, as InformationLayer does. It then creates the SOs (`<wave>/<order>`) and a Sentry-style wave. The WMS makes one task per (item, bin), so the seam maps each unit onto the WMS task with the same SKU and bin.
- **Confirms.** The WMS confirm or short is sent once all units of that WMS task have been reported. `completeBatch` shorts any unit that was never reported.
- **Bin mismatches.** If the sim picked from a bin the WMS did not assign, the seam records a `bin_mismatch` divergence. WMS stock then drops at the WMS bin, not the physical one. Best practice: build the picker's stops from `result.tasks` (the WMS bins) when a WMS backend is active.
- **Sync vs async.** `LocalWms` is synchronous, so results are plain objects and the sim's tick can use them directly. `SentryWms` returns `{ok, queued: true, batchId, stopTaskMap, done: Promise}` at once and runs the seam calls in one FIFO chain, in call order, so un-awaited calls (wave, confirms, complete, pack, ship) still land in order. Inside a call the request queue runs HTTP requests concurrently under the rate cap. The sim never blocks at 10-60x speed. Use `done` or `await wms.drain()` when a result is needed, e.g. for a KPI snapshot.
- **Sim time.** Every call carries `simTime`. Sentry stamps its own wall clock, so `SentryWms.requestLog` keeps the `simTime` behind each HTTP request.
- **Reconciliation.** `wms.reconcile(trueStock)` compares physical stock with WMS on-hand per (bin, sku). Use `mapping.stockFromInventory(state)` for the physical side. A short pick shows up as `phantom` units until a count or adjustment.

## Picking a backend

Node: `WMS=sentry` plus `SENTRY_URL`, `SENTRY_USERNAME`, `SENTRY_PASSWORD`, `SENTRY_PICKERS` (JSON), `SENTRY_WAREHOUSE_ID`, `SENTRY_WAREHOUSE_CODE`. `scripts/sentry/setup_live.js` writes these to a file outside the repo.

Browser: `?wms=sentry&wmsUrl=...`, with credentials or a token supplied at runtime.

Default: `LocalWms`. See `scripts/sentry/README.md`.

## Typed errors

Every failure is `{ok:false, code, message, simTime}`:

- Business results: `WRONG_ITEM`, `INSUFFICIENT_COVERAGE` (`details.unpickable`, retry with `ctx.excludeOrderIds`), `ALREADY_IN_BATCH`, `PENDING_TASKS`, `SILENT_SHORTFALL`, `OVER_PICK`, `PARTIAL_CONFIRM`, `OVER_PACK`, `ALREADY_VERIFIED`, `NOT_ON_ORDER`, `UNVERIFIED_ITEMS`, `INSUFFICIENT_STOCK`, `OVER_RECEIPT`, `INVALID_STATE`, `NOT_FOUND`, `VALIDATION`.
- Transport results (Sentry only): `UNAUTHORIZED`, `PASSWORD_CHANGE_REQUIRED`, `RATE_LIMITED`, `UNKNOWN_OUTCOME`, `NETWORK`, `SERVER_ERROR`.
