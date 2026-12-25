// @ts-check
"use strict";
// Single source of truth for Sentry v1.37 WMS status guards and transitions,
// shared by InformationLayer (sim core) and wms/LocalWms (WmsAdapter backend).
const { SO_STATUS, PO_STATUS, BATCH_STATUS, TASK_STATUS } = require("../constants");

/** @param {string | undefined} status */
const isActiveBatchStatus = (status) => status === BATCH_STATUS.OPEN || status === BATCH_STATUS.IN_PROGRESS;

/** @param {string | undefined} status */
const isClosedBatchStatus = (status) => status === BATCH_STATUS.COMPLETED || status === BATCH_STATUS.CANCELLED;

/** @param {{ status?: string } | null | undefined} task */
const isPendingTask = (task) => Boolean(task && task.status === TASK_STATUS.PENDING);

/** @param {string | undefined} status */
const hasRecordedPick = (status) => status === TASK_STATUS.PICKED || status === TASK_STATUS.SHORT;

/** Status a task moves to when its batch is cancelled. @param {string | undefined} priorStatus */
const cancelledTaskStatus = (priorStatus) =>
  priorStatus === TASK_STATUS.PICKED ? TASK_STATUS.RELEASED : TASK_STATUS.SKIPPED;

/** @param {{ status?: string, pickedQty?: number } | null | undefined} so @param {boolean} allResolved */
const canMarkOrderPicked = (so, allResolved) =>
  Boolean(so && so.status === SO_STATUS.OPEN && (so.pickedQty || 0) > 0 && allResolved);

/** @param {string | undefined} status */
const canPackOrderStatus = (status) => status === SO_STATUS.PICKED;

/** @param {string | undefined} status @param {boolean} [requirePacking=true] */
const canShipOrderStatus = (status, requirePacking = true) =>
  requirePacking ? status === SO_STATUS.PACKED : (status === SO_STATUS.PICKED || status === SO_STATUS.PACKED);

/** @param {string | undefined} status */
const canReceivePoStatus = (status) => status === PO_STATUS.OPEN || status === PO_STATUS.PARTIAL;

/** @param {{ received: number, ordered: number }[]} lines */
const nextPoStatus = (lines) =>
  lines.every((x) => x.received >= x.ordered) ? PO_STATUS.RECEIVED : PO_STATUS.PARTIAL;

module.exports = {
  isActiveBatchStatus,
  isClosedBatchStatus,
  isPendingTask,
  hasRecordedPick,
  cancelledTaskStatus,
  canMarkOrderPicked,
  canPackOrderStatus,
  canShipOrderStatus,
  canReceivePoStatus,
  nextPoStatus,
};
