// Sentry WMS v1.37 aligned entity statuses, actor roles, device channels, and default realism parameters.
// Reference: docs/wms-process-reference.md.
// All exception rates and human-factor values below are illustrative simulation assumptions (seeded RNG).

const PO_STATUS = Object.freeze({
  OPEN: "OPEN",
  PARTIAL: "PARTIAL",
  RECEIVED: "RECEIVED",
  CLOSED: "CLOSED",
  ARCHIVED: "ARCHIVED",
});

const SO_STATUS = Object.freeze({
  OPEN: "OPEN",
  PICKED: "PICKED",
  PACKED: "PACKED",
  SHIPPED: "SHIPPED",
  CANCELLED: "CANCELLED",
  REFUNDED: "REFUNDED",
  FRAUD_REVIEW: "FRAUD_REVIEW",
  WAITING_STOCK: "WAITING_STOCK",
});

const BATCH_STATUS = Object.freeze({
  OPEN: "OPEN",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
});

const TASK_STATUS = Object.freeze({
  PENDING: "PENDING",
  PICKED: "PICKED",
  SHORT: "SHORT",
  SKIPPED: "SKIPPED",
  RELEASED: "RELEASED",
});

const CYCLE_COUNT_STATUS = Object.freeze({
  PENDING: "PENDING",
  COMPLETED: "COMPLETED",
  VARIANCE: "VARIANCE",
});

const ADJUSTMENT_STATUS = Object.freeze({
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
});

const ADJUSTMENT_REASON = Object.freeze({
  CYCLE_COUNT: "CYCLE_COUNT",
  DAMAGE: "DAMAGE",
  FOUND: "FOUND",
  LOST: "LOST",
  CORRECTION: "CORRECTION",
  SHORT: "SHORT",
});

const TRANSFER_STATUS = Object.freeze({
  OPEN: "OPEN",
  PARTIALLY_PICKED: "PARTIALLY_PICKED",
  AWAITING_APPROVAL: "AWAITING_APPROVAL",
  APPROVED: "APPROVED",
  CLOSED: "CLOSED",
  CANCELLED: "CANCELLED",
});

const ROLES = Object.freeze({
  PICKER: "picker",
  REPLENISHER: "replenisher",
  RECEIVER: "receiver",
  PACKER: "packer",
  SHIPPER: "shipper",
  SUPERVISOR: "supervisor",
});

const DEVICE_TYPES = Object.freeze({
  RF_HANDHELD: "rf_handheld",
  RING_SCANNER: "ring_scanner",
  VEHICLE_TERMINAL: "vehicle_terminal",
  PACK_PC: "pack_pc",
  SUPERVISOR_DESKTOP: "supervisor_desktop",
  PAPER_LIST: "paper_list",
  VOICE_RADIO: "voice_radio",
});

// Illustrative default exception & human-factor assumptions (toggleable and adjustable in UI / CLI).
const DEFAULT_REALISM_CONFIG = Object.freeze({
  enabled: true,
  seed: 9173,
  // Physical vs Information layer divergence (creates real inventory accuracy drift until cycle-counted)
  phantomInitialRate: 0.008,    // 0.8% of populated pick bins start with +1 phantom system unit
  unrecordedMoveProb: 0.012,    // 1.2% physical move / quick fix-up without scanning
  batchConfirmProb: 0.14,       // 14% of picks confirmed in delayed batch at end of aisle
  paperFallbackProb: 0.035,     // 3.5% trips experience low battery / RF drop -> paper pick list keyed in later
  verbalReportOnlyProb: 0.25,   // 25% of voice/radio exception reports require supervisor manual entry
  // Operational exceptions
  wrongScanProb: 0.035,         // 3.5% wrong-item scan (400 error + 2.4 s retry delay)
  misPickProb: 0.008,           // 0.8% physical mis-pick caught at packing verify -> returned/re-picked
  damageProb: 0.004,            // 0.4% damaged carton discovered -> DAMAGE adjustment
  receivingVarianceProb: 0.06,  // 6% inbound PO receipt under-delivery variance
  lateTruckProb: 0.08,          // 8% inbound truck late arrival delay (+25 s)
  batchCancelProb: 0.003,       // 0.3% mid-wave batch cancel/revert -> physical put-back
  // Human factors
  humanVariance: true,          // per-picker walk/pick speed variance (incl. slower trainee picker) + short breaks
  // Supervisor release control
  autoRelease: true,            // scripted supervisor releases waves automatically; false = manual UI release
  supervisorReleaseLimit: 8,    // max active/queued waves released simultaneously
  orderSlaSeconds: 900,         // 15-minute target order cycle SLA for on-time ship %
});

module.exports = {
  PO_STATUS,
  SO_STATUS,
  BATCH_STATUS,
  TASK_STATUS,
  CYCLE_COUNT_STATUS,
  ADJUSTMENT_STATUS,
  ADJUSTMENT_REASON,
  TRANSFER_STATUS,
  ROLES,
  DEVICE_TYPES,
  DEFAULT_REALISM_CONFIG,
};
