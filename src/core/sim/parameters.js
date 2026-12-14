// Canonical grounded DC process parameters for the footwear warehouse simulator.
// Source: docs/dc-process-research.md.
// Source grades:
//   A = checked directly in peer-reviewed paper PDF (de Koster 2007, Batt & Gallino 2018)
//   B = industry article / vendor documentation / snippet (not peer-reviewed)
//   C = rule of thumb or derived formula (simulator default assumption)

const PARAMETER_SPECS = [
  // --- Picking & Walking ---
  {
    key: "walkSpeedTrolley",
    group: "Picking",
    label: "Walk speed (with trolley)",
    value: 1.02,
    range: [1.0, 1.4],
    unit: "m/s",
    grade: "B",
    source: "Cleverence / Batt & Gallino (~1.46 m/s effective incl. stops)",
  },
  {
    key: "walkSpeedCrowded",
    group: "Picking",
    label: "Walk speed (crowded)",
    value: 0.90,
    range: [0.8, 1.1],
    unit: "m/s",
    grade: "B",
    source: "Cleverence benchmark model",
  },
  {
    key: "searchTime",
    group: "Picking",
    label: "Search time at bin (shoe size lookup)",
    value: 9.5,
    range: [3.0, 15.0],
    unit: "s",
    grade: "A",
    source: "de Koster 2007 (~20% of time); Batt & Gallino 2018",
  },
  {
    key: "touchTimeMid",
    group: "Picking",
    label: "Touch/reach time (waist/chest)",
    value: 4.0,
    range: [3.0, 5.0],
    unit: "s",
    grade: "B",
    source: "Cleverence benchmark (touch ~4 s)",
  },
  {
    key: "touchTimeLow",
    group: "Picking",
    label: "Touch/reach time (low crouch <0.85 m)",
    value: 4.8,
    range: [3.8, 6.0],
    unit: "s",
    grade: "C",
    source: "Ergonomic crouch penalty over waist baseline",
  },
  {
    key: "touchTimeHigh",
    group: "Picking",
    label: "Touch/reach time (high reach >1.55 m)",
    value: 5.2,
    range: [4.0, 6.5],
    unit: "s",
    grade: "C",
    source: "Overhead reach penalty over waist baseline",
  },
  {
    key: "scanConfirmTime",
    group: "Picking",
    label: "Scan & RF confirm time",
    value: 3.0,
    range: [2.0, 4.0],
    unit: "s",
    grade: "B",
    source: "Cleverence benchmark (confirm ~3 s)",
  },
  {
    key: "waveSetupTime",
    group: "Picking",
    label: "Wave setup (list, trolley, PDA login)",
    value: 110,
    range: [60, 180],
    unit: "s",
    grade: "A",
    source: "de Koster 2007 (~10% setup share)",
  },
  {
    key: "unloadPerTote",
    group: "Picking",
    label: "Unload time per order tote",
    value: 6.5,
    range: [4.0, 12.0],
    unit: "s/tote",
    grade: "C",
    source: "Derived manual tote unload assumption",
  },
  {
    key: "pickerSpeedSd",
    group: "People",
    label: "Picker speed spread N(1, sd) clipped ±20%",
    value: 0.10,
    range: [0.0, 0.20],
    unit: "sd",
    grade: "A",
    source: "Batt & Gallino 2018 (90% within ±20%, -4.2% per exp doubling)",
  },
  {
    key: "newPickerFactor",
    group: "People",
    label: "New/trainee picker speed multiplier",
    value: 0.68,
    range: [0.60, 0.75],
    unit: "x",
    grade: "B",
    source: "Vendor KPI guide (35-50 vs 60-85 lines/h; 25-40% slower)",
  },
  {
    key: "routeDeviationProb",
    group: "Picking",
    label: "Tour route-sequence deviation rate",
    value: 0.05,
    range: [0.0, 0.15],
    unit: "prob",
    grade: "B",
    source: "Leroy et al. 2025 C&IE (~5% of tours deviate)",
  },

  // --- Inventory Accuracy & Exceptions ---
  {
    key: "locationAccuracyTarget",
    group: "Inventory",
    label: "Location accuracy target (derives phantom rate)",
    value: 0.990,
    range: [0.980, 0.995],
    unit: "ratio",
    grade: "B",
    source: "Yale/WERC 2024 (>=99.2% best) & TechTarget (>=98%)",
  },
  {
    key: "unrecordedMoveProb",
    group: "Exceptions",
    label: "Unrecorded physical fix-up / move",
    value: 0.008,
    range: [0.0, 0.05],
    unit: "prob",
    grade: "C",
    source: "Physical vs WMS information-layer drift assumption",
  },
  {
    key: "wrongScanProb",
    group: "Exceptions",
    label: "Wrong-item scan error (400 + retry)",
    value: 0.025,
    range: [0.0, 0.10],
    unit: "prob",
    grade: "C",
    source: "RF handheld scan retry assumption (Sentry 400 error)",
  },
  {
    key: "batchConfirmProb",
    group: "Exceptions",
    label: "Delayed aisle-end batch confirmation",
    value: 0.14,
    range: [0.0, 0.40],
    unit: "prob",
    grade: "C",
    source: "Operator batch-confirming at aisle end",
  },
  {
    key: "paperFallbackProb",
    group: "Exceptions",
    label: "PDA battery/RF drop -> paper fallback",
    value: 0.035,
    range: [0.0, 0.15],
    unit: "prob",
    grade: "C",
    source: "Device outage assumption",
  },
  {
    key: "misPickProb",
    group: "Exceptions",
    label: "Physical mis-pick caught at packing verify",
    value: 0.005,
    range: [0.001, 0.02],
    unit: "prob",
    grade: "B",
    source: "Honeywell/WERC 2018 (99.3% median order accuracy) & London Drugs",
  },
  {
    key: "damageProb",
    group: "Exceptions",
    label: "Damaged carton rate (DAMAGE adj)",
    value: 0.008,
    range: [0.005, 0.02],
    unit: "prob",
    grade: "C",
    source: "DC research Sec. 1 (0.5-2% outer-carton damage)",
  },
  {
    key: "shortHandlingDelay",
    group: "Exceptions",
    label: "Short re-search & lead check delay",
    value: 210,
    range: [180, 600],
    unit: "s",
    grade: "C",
    source: "DC research Sec. 7 (3-10 min re-search + lead check)",
  },
  {
    key: "radioResponseDelay",
    group: "People",
    label: "Radio / supervisor response delay",
    value: 60,
    range: [30, 180],
    unit: "s",
    grade: "C",
    source: "DC research Sec. 7 (0.5-3 min radio response)",
  },

  // --- Inbound, Replenishment, Packing & Outbound ---
  {
    key: "emergencyReplenishEta",
    group: "Replenishment",
    label: "Emergency replenishment ETA",
    value: 480,
    range: [300, 900],
    unit: "s",
    grade: "C",
    source: "DC research Sec. 2 (5-15 min emergency reach truck)",
  },
  {
    key: "putawayCycleTime",
    group: "Inbound",
    label: "Narrow-aisle L3-4 put-away cycle",
    value: 330,
    range: [240, 480],
    unit: "s/pallet",
    grade: "C",
    source: "DC research Sec. 1 (4-8 min/pallet incl. lift & RF)",
  },
  {
    key: "inboundUnloadRate",
    group: "Inbound",
    label: "Palletized truck unload rate (2p+lift)",
    value: 24,
    range: [18, 30],
    unit: "pallets/h",
    grade: "B",
    source: "Racklify / Container News",
  },
  {
    key: "asnMismatchProb",
    group: "Inbound",
    label: "ASN carton quantity mismatch rate",
    value: 0.035,
    range: [0.02, 0.05],
    unit: "prob",
    grade: "C",
    source: "DC research Sec. 1 (2-5% ASN mismatch)",
  },
  {
    key: "truckLateProb",
    group: "Inbound",
    label: "Inbound truck late arrival probability",
    value: 0.30,
    range: [0.20, 0.40],
    unit: "prob",
    grade: "C",
    source: "DC research Sec. 1 (-30..+90 min; 20-40% late)",
  },
  {
    key: "ecomMaxLines",
    group: "Omnichannel",
    label: "E-com channel threshold (inferred; <=N lines = e-com, >N = B2B store)",
    value: 3,
    range: [1, 6],
    unit: "lines",
    grade: "C",
    source: "Inferred split on real Customer_Order.csv sizes (<=3 lines = 63% e-com; >3 = 37% B2B store)",
  },
  {
    key: "packTimeSimple",
    group: "Packing",
    label: "Simple order pack time",
    value: 65,
    range: [45, 90],
    unit: "s/order",
    grade: "B",
    source: "ShipHero (47 orders/h = ~77 s/order)",
  },
  {
    key: "packTimeRework",
    group: "Packing",
    label: "Rework / verify-error pack time",
    value: 150,
    range: [120, 180],
    unit: "s/order",
    grade: "C",
    source: "DC research Sec. 5 (2-3 min with rework)",
  },
  {
    key: "palletWrapTime",
    group: "Outbound",
    label: "Outbound pallet build & stretch wrap",
    value: 120,
    range: [60, 180],
    unit: "s/pallet",
    grade: "C",
    source: "DC research Sec. 6 (1-3 min/pallet)",
  },
  {
    key: "trailerLoadTime",
    group: "Outbound",
    label: "53ft trailer forklift loading time",
    value: 2400,
    range: [1800, 3600],
    unit: "s/truck",
    grade: "B",
    source: "otrucking guide (30-60 min)",
  },
  {
    key: "legalBreakPer4h",
    group: "People",
    label: "Legal rest break per 4 h shift block",
    value: 1800,
    range: [1800, 3600],
    unit: "s",
    grade: "C",
    source: "Korean Labour Standards Act (30 min / 4 h, 1 h / 8 h)",
  },
  {
    key: "utilizationTarget",
    group: "People",
    label: "Direct labour utilization target",
    value: 0.82,
    range: [0.80, 0.85],
    unit: "ratio",
    grade: "B",
    source: "Deposco (80-85% good; not 100%)",
  },
  // --- Phase 6C: Finite Resources, Multi-Packer, Battery & Outbound ---
  {
    key: "trolleyPoolSize",
    group: "Resources",
    label: "Finite picking trolley pool at I/O",
    value: 8,
    range: [4, 12],
    unit: "carts",
    grade: "C",
    source: "Operational fleet assumption matching max 8 concurrent pickers",
  },
  {
    key: "packStationsCount",
    group: "Packing",
    label: "Active packing stations (E-com + B2B split)",
    value: 4,
    range: [1, 8],
    unit: "stations",
    grade: "C",
    source: "Omnichannel staffing split (default 2 E-com + 2 B2B, UI-adjustable 1-8)",
  },
  {
    key: "parcelCageCapacity",
    group: "Outbound",
    label: "Bay A parcel roll-cage capacity",
    value: 12,
    range: [8, 24],
    unit: "parcels",
    grade: "C",
    source: "Standard courier roll-container assumption (illustrative Bay A)",
  },
  {
    key: "vehicleBatteryLowPct",
    group: "Resources",
    label: "Reach-truck battery charge threshold",
    value: 25,
    range: [15, 35],
    unit: "%",
    grade: "C",
    source: "Li-ion/lead-acid warehouse MHE opportunity-charge rule of thumb",
  },
  {
    key: "vehicleChargeRatePerMin",
    group: "Resources",
    label: "Charger bay recharge rate",
    value: 3.5,
    range: [2.0, 5.0],
    unit: "%/min",
    grade: "C",
    source: "Fast-charger opportunity charging assumption (25->95% in ~20 min)",
  },
  {
    key: "supplyCartonsInit",
    group: "Resources",
    label: "Initial packing carton/mailer supply buffer",
    value: 120,
    range: [40, 300],
    unit: "ctns",
    grade: "C",
    source: "Consumables buffer refilled from Pallet & Carton Storage",
  },
  {
    key: "supplyPalletsInit",
    group: "Resources",
    label: "Initial empty EUR pallet buffer at outbound",
    value: 20,
    range: [8, 50],
    unit: "pallets",
    grade: "C",
    source: "Consumables buffer refilled from Pallet & Carton Storage",
  },
];

// Omnichannel order channels (inferred from real Customer_Order.csv order size; NOT a dataset field).
const ORDER_PROFILES = Object.freeze({
  omnichannel: {
    id: "omnichannel",
    label: "Omnichannel (E-com <=3L + B2B >3L, inferred)",
    note: "Classifies real orders by line count: <=3 lines -> E-com parcel (Bay A); >3 lines -> B2B store cartons/pallets (Bay B)",
  },
  b2b_store: {
    id: "b2b_store",
    label: "B2B Store Only (6-box cartons)",
    note: "All orders treated as store replenishment (2-3 pickers per pack station)",
  },
  ecom: {
    id: "ecom",
    label: "E-Commerce Parcel Only",
    note: "All orders treated as small parcel (~1 packer per picker)",
  },
});

function classifyOrderChannel(orderTotalLines, params = {}) {
  const mode = params.orderProfile || "omnichannel";
  if (mode === "ecom") return "ecom";
  if (mode === "b2b_store") return "b2b";
  const threshold = params.ecomMaxLines !== undefined ? params.ecomMaxLines : 3;
  return orderTotalLines <= threshold ? "ecom" : "b2b";
}

const WAVE_SCHEDULE = ["08:30", "11:00", "13:30", "15:30"]; // illustrative (C)
const CARRIER_CUTOFFS = [
  { bay: "A", channel: "ecom", carrier: "Parcel Carrier A (cages)", times: ["15:00", "18:00"] },
  { bay: "B", channel: "b2b", carrier: "Store Delivery Trucks B (pallets)", times: ["17:00"] },
  { bay: "C", channel: "overflow", carrier: "Parcel / LTL Overflow C", times: ["18:30"] },
];

// Build flat default numeric map from PARAMETER_SPECS
function buildDefaultParams(overrides = {}) {
  const out = {
    enabled: true,
    seed: 9173,
    orderProfile: "omnichannel",
    includeNewPicker: true,
    humanVariance: true,
    autoRelease: true,
    supervisorReleaseLimit: 8,
    orderSlaSeconds: 1800,
    batchCancelProb: 0.003,
    verbalReportOnlyProb: 0.25,
    shiftStartHour: 8.5, // 08:30
  };
  for (const spec of PARAMETER_SPECS) out[spec.key] = spec.value;
  // Derive phantomInitialRate from locationAccuracyTarget (98-99.5% -> 0.5-2.0% initial bin drift)
  out.phantomInitialRate = +(1 - out.locationAccuracyTarget).toFixed(4);
  Object.assign(out, overrides);
  if (overrides.locationAccuracyTarget !== undefined && overrides.phantomInitialRate === undefined) {
    out.phantomInitialRate = +(1 - out.locationAccuracyTarget).toFixed(4);
  }
  return out;
}

// Seeded distribution helpers (never Math.random!)
function sampleUniform(rng, min, max) {
  return min + rng() * (max - min);
}

function sampleTriangular(rng, min, mode, max) {
  const u = rng();
  const f = (mode - min) / Math.max(1e-9, max - min);
  if (u < f) return min + Math.sqrt(u * (max - min) * (mode - min));
  return max - Math.sqrt((1 - u) * (max - min) * (max - mode));
}

// Box-Muller normal sample clipped to [lo, hi]
function sampleNormalClipped(rng, mean, sd, lo, hi) {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return Math.max(lo, Math.min(hi, mean + z * sd));
}

// Sample realistic component pick time at a shelf slot: { search, touch, scan, total }.
function samplePickComponents(rng, slotY, params, speedFactor = 1.0) {
  const touchBase = slotY < 0.85
    ? params.touchTimeLow
    : slotY > 1.55
      ? params.touchTimeHigh
      : params.touchTimeMid;
  const search = sampleTriangular(rng, 3.0, params.searchTime, 15.0) / speedFactor;
  const touch = sampleTriangular(rng, touchBase * 0.82, touchBase, touchBase * 1.22) / speedFactor;
  const scan = sampleTriangular(rng, 2.0, params.scanConfirmTime, 4.0) / speedFactor;
  return { search, touch, scan, total: search + touch + scan };
}

module.exports = {
  PARAMETER_SPECS,
  ORDER_PROFILES,
  classifyOrderChannel,
  WAVE_SCHEDULE,
  CARRIER_CUTOFFS,
  buildDefaultParams,
  sampleUniform,
  sampleTriangular,
  sampleNormalClipped,
  samplePickComponents,
};
