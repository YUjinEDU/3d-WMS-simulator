# WMS process reference: Sentry WMS v1.37

This is the process model of [Sentry WMS](https://github.com/hightower-systems/sentry-wms) (Apache-2.0, © hightower-systems), read from its code (`api/constants.py`, `db/schema.sql`, `api/services/*`, `api/routes/*`) and docs. The simulator follows these real WMS steps and statuses. Where Sentry has gaps, the simulator adds its own rules and labels them.
No Sentry code is copied here. File paths below are relative to the Sentry repository.

## End-to-end flow
1. **Orders in.**
   - POs: `purchase_orders` / `purchase_order_lines`.
   - SOs: `sales_orders` / `sales_order_lines`, via ERP inbound, admin, CSV or POS.
   - Creating an SO reserves stock at once (`inventory.quantity_allocated`, fullest bin first).
2. **Receiving.**
   - Scan the PO, then `POST /api/receiving/receive` into a **Staging** bin.
   - This adds `item_receipts`, raises the line's `quantity_received`, and recomputes the PO status.
   - It emits `receipt.completed` and runs the backorder matcher.
   - Over-receipt is refused unless the `allow_over_receipt` setting is on.
3. **Put-away.**
   - There is no task entity. The worklist is all stock in Staging/PickableStaging bins.
   - The suggested bin is the item's preferred bin, else its default bin.
   - Confirming writes `bin_transfers(type=PUTAWAY)`.
4. **Release.**
   - There is no explicit release step. An SO is pickable once it is `OPEN` and not in an active batch.
   - `FRAUD_REVIEW` → `OPEN` happens via push-to-queue; `WAITING_STOCK` → `OPEN` via the backorder matcher.
   - Picking tickets are only a print queue.
5. **Wave or batch creation.**
   - The picker scans SOs, then `wave-create`.
   - Before creating, it cancels the picker's own open batches (the "no-resume" rule).
   - Coverage pre-flight: it locks inventory, considers only Pickable bins ordered by `pick_sequence`, and returns 409 `insufficient_coverage` with a retry that excludes the uncovered SOs.
   - It creates `pick_tasks`: one per (item, bin) for waves, or one tote `TOTE-n` per SO for plain batches.
   - Walk order = `ORDER BY pick_sequence`.
6. **Pick loop.**
   - `next` returns the lowest-sequence `PENDING` task.
   - The handheld counts the item scans; `confirm` checks the barcode (400 "Wrong item scanned") and refuses over-pick.
   - **No bin scan.**
   - Confirm decrements `on_hand` and `allocated` at once.
   - `short` marks the task `SHORT`.
   - `complete-batch` needs no `PENDING` tasks and no silent shortfall. It sets the SO to `PICKED` and emits `pick.confirmed`.
7. **Packing.**
   - Needs `PICKED`. Scan-verify per line: a wrong item, an already-verified line or over-pack returns 400.
   - `complete` sets `PACKED` and emits `pack.confirmed`. One package per order.
8. **Shipping.**
   - `fulfill` with carrier and tracking needs `PACKED`.
   - It sets `SHIPPED` and emits `ship.confirmed`.
   - Inventory does not change at ship; it already left at pick.

## Statuses
| Entity | Statuses and transitions |
|---|---|
| PO | `OPEN` → `PARTIAL` → `RECEIVED`. `CLOSED` and back to `OPEN`; `ARCHIVED`. Cancelling a receipt can go backwards. |
| SO | `OPEN` → `PICKED` → `PACKED` → `SHIPPED`. Also `CANCELLED`, `REFUNDED`, `FRAUD_REVIEW`, `WAITING_STOCK` (backorder). Admin revert goes down; a void-ship goes `SHIPPED` → `PICKED`/`PACKED`. |
| Pick batch | `OPEN` → `COMPLETED` / `CANCELLED`. `IN_PROGRESS` is defined but never written. |
| Pick task | `PENDING` → `PICKED` / `SHORT`. A revert moves `PENDING`/`SHORT` → `SKIPPED` and `PICKED` → `RELEASED`. |
| Cycle count | `PENDING` → `COMPLETED` / `VARIANCE`. A variance becomes a `PENDING` adjustment that needs approval. |
| Adjustment | `PENDING` → `APPROVED` / `REJECTED`. Reasons: `CYCLE_COUNT`, `DAMAGE`, `FOUND`, `LOST`, `CORRECTION`, `SHORT`. |
| Transfer order | `OPEN` → `PARTIALLY_PICKED` → `AWAITING_APPROVAL` → `APPROVED` → `CLOSED`, plus `CANCELLED`. Lines can be `SHORT_CLOSED`. |

## Realistic exceptions to model
- **Short pick.**
  - On-hand drops only by the units actually found, so the missing units stay as **phantom stock**.
  - There is no automatic re-allocation and no automatic count.
  - The SO ships short. The admin then partial-fulfils, which writes a `SHORT` adjustment and creates a `<so>-BO` in `WAITING_STOCK`.
  - The short-pick report lists these.
- **Silent-shortfall guard.** Complete-batch, pack and ship refuse an unexplained shortfall.
- **Wrong scan.** Returns 400, with no state change and no log.
- **Cycle count.**
  - Blind counting is optional.
  - A variance creates an adjustment that waits for approval.
  - Self-approval can be blocked.
- **Batch cancel or revert.** Picked units go back to their bins, and the operator must physically return them. The "stuck pick after revert" runbook covers a leftover allocation that leaves lines without tasks.
- **Concurrency.** Inventory rows are locked `FOR UPDATE`, there are advisory locks per (item, bin), and wave-create retries once on a deadlock.

## Roles, audit, events
- **Roles.** `ADMIN` and `USER`, with page permissions. Mobile functions (receive, putaway, pick, pack, ship, count, transfer) are enforced in the UI only. Users are scoped by warehouse.
- **Audit log.** Append-only and hash-chained. `device_id` exists but is unused.
- **Events** (outbox and webhooks): `receipt.*`, `pick.confirmed`, `pack.confirmed`, `ship.confirmed`/`voided`, `inventoryadjusted.completed`, `cycle_count.adjusted`, `inventorytransfer.completed`, `backorder.*`, `return.received`. There are no per-task pick events.

## Bins and zones
- **Bin types.** `Staging` (inbound only), `PickableStaging`, `Pickable`. There is no reserve type.
- **Zones.** Free-text labels only.
- **Path fields.** `pick_sequence` drives the walk. `aisle`, `level_num` and similar fields are stored but unused.
- **Replenishment.** `reorder_point` and `reorder_qty` feed only a dashboard. The `REPLENISH` transfer type is never written.

## What the simulator adds where Sentry has gaps
1. Reserve → pick-face replenishment, with triggers and tasks. Map levels 3-4 to reserve, as in the dataset paper.
2. A task queue with assignment, priority and interleaving, a supervisor who dispatches work, and labour times.
3. Put-away as a task, with capacity checks.
4. Order release and wave planning: cut-offs, priorities, release limits.
5. Bin-scan confirmation, location-level shorts (auto count, re-allocation) and a real `IN_PROGRESS` batch state.
6. Messaging between people (exceptions, instructions, acknowledgements) and devices (PDAs) in the audit log.
7. Cartonisation, multiple packages, dock and load staging. Implemented in `WarehouseSim` as handling
   units: tote boxes carry order, pick time and source cell; consolidation holds an order's pairs until the
   order is resolved; cartons (`{id, orderId, channel, units, packedAt, station}`, 3 pairs per ecom parcel,
   6 per b2b carton) go into cages (Bay A), pallets (Bay B) or the overflow lot (Bay C), then onto a truck
   load, and a departed truck leaves a shipped manifest. Lifecycle rules the simulator adds on top of
   Sentry's statuses:
   - An order is registered once, with its line count across every wave it spans, and is PICKED only when
     every line is picked or short (one resolution function, called from complete-batch, short report and
     wave-level short).
   - Packing starts only for a PICKED order with none of its pairs still aboard a trolley. pack-verify is
     called once per carton; the order stays PICKED until the final carton (decided physically: nothing
     left in consolidation or at another station), which moves it to PACKED. A refused pack-verify stops
     the carton in `exceptionHold`; it is never loaded.
   - ship-fulfill is called per order when its last carton has left on a departed truck, not when a
     container is loaded. Truck cut-offs per bay run on a fixed timetable (first pickup + k × interval);
     an early departure does not push the next cut-off back.
   - A batch cancel puts the picked pairs back on the shelf (or into `cancelReturnHold` if the SKU has no
     room), reverses every quantity the batch added to its orders, drops its queued delayed confirmations,
     and re-queues the batch's lines for the same wave.
   - `so.lines[].qtyPicked` / `qtyShort` are written on confirm and on short.
   These differ from `wms/LocalWms.js`, which still encodes plain Sentry v1.37 (see docs/architecture.md,
   debt 2).
8. Server-side role checks and a real supervisor role.
