// Unified deterministic discrete-event / fixed-step warehouse simulation core (Phase 6A + 6C).
// Pure JS (zero Three.js dependency): runs identically headless in Node (sim_headless.js,
// test_congestion.js) and directly behind the 3D browser renderer (Replay.js / Picking.js / PackingStation.js).
//
// Two-layer architecture:
//   1. Physical layer: TRUE stock (inventory.js + physical Staging bin), physical walking/picking/totes/traffic
//      (TrafficGrid.js), finite trolley pool, physical inbound truck -> Staging -> QC -> pallet-by-pallet put-away,
//      narrow-aisle reach vehicles with battery drain & charging, multi-packer stations of 2 types (E-com + B2B)
//      with consumable supplies, and omnichannel outbound chain to Shipping Bays A/B/C with carrier trucks.
//   2. Information layer: WMS SYSTEM stock & Sentry-aligned entities/statuses (InformationLayer.js),
//      device-channel commands (RF handheld, ring scanner, VMT, pack PC, supervisor desktop, paper, radio),
//      and typed actor/supervisor messaging + audit log (MessageBus.js).

const {
  RECEIPT_BATCH_SIZE,
  createInventory,
  skuDemandAhead,
  planReplenishment,
  isFaceOnly,
  needsReceipt,
  needsUrgentFaceReceipt,
  pick,
  replenish,
  batchReplenishTasks,
} = require("../footwear/inventory");
const {
  TROLLEY_CAPACITY,
  TROLLEY_TOTES,
  OrderToteAllocator,
  planWaveRoute,
  enumerateRouteCandidates,
  batchStops,
} = require("../footwear/routing");
const { candidateViews, nominalPlanning, makeIssuedPlan, observe } = require("./planning/observe");
const { resolvePolicy } = require("./planning/dispatchPolicies");
const { TrafficGrid } = require("../footwear/TrafficGrid");
const {
  ROLES,
  DEVICE_TYPES,
  SO_STATUS,
  CYCLE_COUNT_STATUS,
  ADJUSTMENT_STATUS,
} = require("./constants");
const {
  buildDefaultParams,
  stockSeedOf,
  crowdSlowdown,
  classifyOrderChannel,
  sampleTriangular,
  sampleNormalClipped,
  samplePickComponents,
} = require("./parameters");
const { MessageBus } = require("./MessageBus");
const { InformationLayer } = require("./InformationLayer");
const { expandWaveOrders } = require("./wms/mapping");
// Methods by subsystem (src/core/sim/subsystems/): moved verbatim from this class (roadmap step 5.5) and attached to
// its prototype after it (attachMethods).
const { WALK_SPEED, BREAK_SECONDS, attachMethods } = require("./subsystems/shared");

const FIXED_DT = 0.25; // Canonical fixed simulation tick (seconds) shared by browser & headless
const TRAILER_PALLET_SLOTS = 26; // 53 ft dry van, single-stacked 48x40 pallets (standard floor count)
const CARTONS_PER_PALLET = 8; // 2 layers x 4 shipping cartons per B2B store pallet
const SMALL_PER_LARGE = 6; // 6 shoe boxes per B2B master carton
const CARRIER_BY_BAY = { A: "PARCEL-CARRIER-A", B: "STORE-CARRIER-B", C: "LTL-OVERFLOW-C" };

// Random draws come from named streams (rngStreams.js, docs/rng-streams-plan.md). Legacy mode reproduces
// the original single LCG stream (makeLegacyPrng) whatever names are used.
const { createStreams, deriveSeed } = require("./rngStreams");

const { drivePath, driveDock, advanceVehicle } = require("./movement/vehicles");
const { routeShape, shapesConflict, aislesAt, aislesAhead, pointAlong, worldHeading, STOP_SHORT, PIVOT_R } = require("./movement/forkliftTraffic");
// A forklift stopped this long by pickers asks the one stopping it to clear the route (C: about one reaction time
// plus the picker's acknowledgement pause, so a picker merely walking past is not diverted).
const FORKLIFT_CLEAR_AFTER = 1.0;
const FORKLIFT_BACKOFF_SECONDS = 20; // C: pause of a forklift backed off by the wait-cycle backstop
const RETREAT_MIN_M = 3.0; // C: a retreat point at least a truck length (2.5 m) plus margin from where it stands
const TRAIL_POINTS = 6; // path points each forklift remembers for a retreat
const FORKLIFT_DRIVE = new Set(["to_pickup", "to_drop", "to_charger", "to_home"]);
const { unitLedger } = require("./unitLedger");

// Policy-owned draws (stepDispatch): an isolated, event-keyed stream under the "policy." namespace. The
// legacy stream mode has a single shared generator, so a policy draw there would move every other draw.
function policyDraw(streams, name, pickerId, tripKey) {
  if (typeof name !== "string" || !/^[a-z][\w.-]*$/i.test(name)) throw new Error(`policy draw needs a stream name, got ${name}`);
  if (streams.mode !== "isolated") throw new Error("a policy draw needs isolated random streams (rngMode isolated)");
  return streams.event("policy." + name, pickerId, tripKey)();
}

class WarehouseSim {
  constructor({
    locs,
    refs,
    demand,
    waves,
    skus,
    supportPoints,
    T,
    io,
    zone,
    bounds,
    doorZs,
    pickCapacity = 36,
    caseCapacity = 28,
    pickerCount = 3,
    packStationCount,
    forkliftCount = 2,
    realism = {},
    callbacks = {},
    dispatchPolicy = null,
  }) {
    this.locs = locs;
    this.refs = refs;
    this.demand = demand;
    this.waves = waves;
    this.skus = skus;
    this.supportPoints = supportPoints;
    this.T = T;
    this.io = io;
    this.zone = zone;
    this.bounds = bounds;
    this.doorZs = doorZs && doorZs.length >= 3
      ? doorZs
      : [io.z - 20, io.z - 14, io.z - 8];
    this.pickCapacity = pickCapacity;
    this.caseCapacity = caseCapacity;
    this.pickerCount = Math.max(1, Math.min(8, pickerCount));
    this.config = buildDefaultParams(realism);
    this.packStationCount = Math.max(1, Math.min(8, packStationCount ?? this.config.packStationsCount));
    this.forkliftCount = Math.max(1, Math.min(2, forkliftCount));
    this.callbacks = callbacks || {};
    // Route decision at dispatch (planning/dispatchPolicies.js): a policy object, or a built-in name; the
    // default (config.dispatchPolicy unset) is "shipped", today's behaviour.
    this.dispatchPolicy = resolvePolicy(dispatchPolicy || this.config.dispatchPolicy);

    this.traffic = new TrafficGrid({ supportPoints, T, io, zone, bounds, doorZs: this.doorZs });
    this.planning = this.makePlanning();
    this.bus = new MessageBus({ maxHistory: 350 });

    // Precompute true total line count per real Customer_Order.csv order across all waves (for omnichannel classification)
    this.orderTotalLines = new Map();
    for (const w of waves) {
      const og = w[3] || [];
      for (const [oid, qty] of og) {
        const k = String(oid);
        this.orderTotalLines.set(k, (this.orderTotalLines.get(k) || 0) + qty);
      }
    }
    // Lines the simulator actually generates per order across every wave (expandWaveOrders). This, not
    // orderTotalLines (dataset quantities, used for channel classification only), is the whole-order
    // count registered with the WMS: an order resolves only when every generated line is picked or short.
    this.orderLines = new Map();
    for (const w of waves) {
      for (const oid of expandWaveOrders(w)) {
        const k = String(oid);
        this.orderLines.set(k, (this.orderLines.get(k) || 0) + 1);
      }
    }

    // Derive physical zone anchors purely from CAD bounds/io/zone/doorZs (never hard-coded metres)
    this.anchors = this.computeAnchors();
    this.reset();
  }

  computeAnchors() {
    const B = this.bounds;
    const z = this.zone;
    const bayAZ = this.doorZs[0];
    const bayBZ = this.doorZs[1];
    const bayCZ = this.doorZs[2];
    const offZ0 = B.south - 7.2;
    const seZ0 = Math.max(z.z0, this.io.z + 2.4);
    const seZ1 = offZ0 - 2.8;
    const chgZ0 = seZ0 + (seZ1 - seZ0) * 0.56 + 1.6;

    // 8 dynamic receiving staging slots right north of Dock A (open apron, zero static prop overlap)
    const stagingSlots = [];
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        stagingSlots.push({
          x: B.east - 4.0 - col * 1.7,
          z: bayAZ - 0.8 - row * 1.9,
        });
      }
    }

    // 4 parcel roll-cage positions in Bay A south lane
    const bayACageSlots = [0, 1, 2, 3].map((j) => ({
      x: B.east - 4.0 - j * 1.7,
      z: bayAZ + 0.85,
    }));

    // 8 packing station coordinates (4 primary across the north packing bay: 2 E-com + 2 B2B, + 4 south overflow)
    const packTables = [
      { x: z.x0 + 2.4, z: z.z0 + 1.4 },
      { x: z.x0 + 7.2, z: z.z0 + 1.4 },
      { x: z.x0 + 12.6, z: z.z0 + 1.4 },
      { x: z.x0 + 17.8, z: z.z0 + 1.4 },
      { x: z.x0 + 2.4, z: z.z0 + 4.4 },
      { x: z.x0 + 7.2, z: z.z0 + 4.4 },
      { x: z.x0 + 12.6, z: z.z0 + 4.4 },
      { x: z.x0 + 17.8, z: z.z0 + 4.4 },
    ];

    // Battery charger slots in east south-wing charging bay
    const chargerSlots = [
      { x: B.east - 8.4, z: chgZ0 + 2.0 },
      { x: B.east - 8.4, z: chgZ0 + 5.2 },
    ];

    return {
      dockA: { x: B.east - 1.5, z: bayAZ },
      dockB: { x: B.east - 1.5, z: bayBZ },
      dockC: { x: B.east - 1.5, z: bayCZ },
      stagingSlots,
      bayACageSlots,
      bayBPalletBuild: { x: B.east - 5.7, z: bayBZ - 0.8 },
      packTables,
      chargerSlots,
      eastHighwayX: B.east - 11.2,
    };
  }

  // The shared legacy stream, for scripts that draw from the sim directly. No sim code uses it; every draw
  // names its stream. A getter, not a stored closure, so a cloned sim draws from its own streams.
  get rng() {
    return this.streams ? this.streams.get("legacy") : undefined;
  }

  // Build + stretch-wrap time for a pallet filled to `fill` (0-1). Full pallets centre on
  // palletWrapTime; a partial pallet at cut-off wraps a shorter stack, but turntable setup,
  // film tie-on and labelling stay, so it never drops below half (scaling inferred, C).
  sampleWrapTime(fill) {
    const w = this.config.palletWrapTime * Math.max(0.5, Math.min(1, fill));
    return sampleTriangular(this.streams.get("outbound.wrap", "B"), 0.5 * w, w, 1.5 * w); // D2: one stream, both callers
  }

  // Seconds between break starts so that breaks total legalBreakPer4h per 4 h of work.
  breakIntervalSec() {
    return (4 * 3600 * BREAK_SECONDS) / Math.max(BREAK_SECONDS, this.config.legalBreakPer4h);
  }

  channelForOrder(orderId) {
    const total = this.orderTotalLines.get(String(orderId)) || 1;
    return classifyOrderChannel(total, this.config);
  }

  // Channel pinned when the order was registered, so a mid-run orderProfile switch cannot split one
  // order's units across the ecom and b2b queues.
  orderChannelOf(orderId) {
    return this.orderChannel.get(String(orderId)) || this.channelForOrder(orderId);
  }

  // True when some enabled station would pull this channel's queue.
  channelHasStation(ch) {
    return this.packStations.some((st) => st.enabled &&
      (st.stationType === "mixed" || (st.reassignedTo || st.stationType) === ch));
  }

  // Nominal planning helpers for issued plans and scored policies: config walk speed, mean pick time at
  // speed factor 1, and the aisle id at a point (static geometry).
  makePlanning() {
    const traffic = this.traffic;
    return nominalPlanning(this.config, (x, z) => traffic.classify(x, z).aisleId, WALK_SPEED);
  }

  // Effective dispatch flags: config flags ORed with what the policy declares.
  dispatchFlags() {
    const pol = this.dispatchPolicy;
    return {
      freezePlan: Boolean(this.config.freezePlan || pol.freezePlan),
      fifoBatch: Boolean(this.config.fifoBatch || pol.fifoBatch),
    };
  }

  setRealismConfig(patch) {
    this.config = { ...this.config, ...patch };
    this.planning = this.makePlanning();
    if (this.wms) this.wms.config = this.config;
    this.traffic.motion.crowdSlowdown = crowdSlowdown(this.config);
    if (patch.orderProfile !== undefined) this.refreshPackStationTypes();
  }

  // Lowering the count takes no picker off the floor: a picker beyond it that is out on a trip, in setup or
  // on break is still stepped (pickerLoopEnd) until it is back at staging and idle; only dispatch is limited
  // to the count (stepDispatch, activePickerCount).
  setPickerCount(n) {
    this.pickerCount = Math.max(1, Math.min(8, Math.round(Number(n) || 1)));
  }

  // End of the picker loops: the first pickerCount pickers, and every picker beyond them still active (on a
  // trip or in setup) or on break.
  pickerLoopEnd() {
    for (let i = this.pickers.length - 1; i >= this.pickerCount; i--) {
      const p = this.pickers[i];
      if (p.active || p.phase === "break") return i + 1;
    }
    return this.pickerCount;
  }

  setPackStationCount(n) {
    this.packStationCount = Math.max(1, Math.min(8, Math.round(Number(n) || 1)));
    this.refreshPackStationTypes();
  }

  refreshPackStationTypes() {
    if (!this.packStations) return;
    const n = this.packStationCount;
    this.traffic.packTables = this.anchors.packTables.slice(0, n);
    const queue = this.traffic.queues.get("packing") || [];
    for (const [id, index] of this.traffic.tables) {
      if (index >= n || queue.indexOf(id) >= n) this.traffic.tables.delete(id);
    }
    const mode = this.config.orderProfile;
    const ecomCount = mode === "ecom" ? n : mode === "b2b_store" ? 0 : (n === 1 ? 0 : Math.ceil(n / 2));
    for (let i = 0; i < this.packStations.length; i++) {
      const st = this.packStations[i];
      st.enabled = i < n;
      if (mode === "ecom") st.stationType = "ecom";
      else if (mode === "b2b_store") st.stationType = "b2b";
      else if (n === 1) st.stationType = "mixed";
      else st.stationType = i < ecomCount ? "ecom" : "b2b";
      st.reassignedTo = null;
      // A station closed mid-job hands its unfinished carton back to consolidation (and the empty carton
      // to supplies) instead of freezing it: the order's final carton is decided by the stations that run.
      if (!st.enabled && st.activeJob) {
        this.returnJobToConsolidation(st.activeJob);
        st.activeJob = null;
        this.packing.supplies.cartons++;
      }
    }
  }

  returnJobToConsolidation(job) {
    const pk = this.packing;
    const map = job.channel === "ecom" ? pk.ecomQueues : pk.b2bQueues;
    const arr = job.channel === "ecom" ? pk.ecomOrder : pk.b2bOrder;
    let rec = map.get(job.orderId);
    if (!rec) {
      rec = { orderId: job.orderId, count: 0, channel: job.channel, since: job.since };
      map.set(job.orderId, rec);
      arr.unshift(job.orderId);
    }
    rec.count += job.count;
  }

  reset() {
    this.simTime = 0;
    this._accum = 0;
    this.tickCount = 0;
    const stockSeed = stockSeedOf(this.config); // initial stock and phantom stock (D3); defaults to the run seed
    // Isolated named streams by default (stage 2); rngMode "legacy" reproduces the pre-stage-2 single stream.
    this.streams = createStreams(this.config.seed, { mode: this.config.rngMode || "isolated", stockSeed });
    this.traffic.reset();
    this.forkliftRetreats = 0; // backstop back-offs against another forklift driven as a retreat (retreatForklift)
    this.traffic.motion.crowdSlowdown = crowdSlowdown(this.config); // reset() builds a fresh Movement
    // D5: gait phase hashes (motion seed, agent id); isolated mode derives the motion seed from the run seed so
    // replications differ in gait too. Set before any motion.state() call caches a phase. Legacy keeps 9173.
    if (this.streams.mode === "isolated") this.traffic.motion.seed = deriveSeed(this.config.seed, "motion.phase");
    this.bus.reset();

    // Physical Layer TRUE stock (racks + physical Staging bin)
    this.trueInventory = createInventory(this.locs, this.refs, this.demand, stockSeed, {
      pickCapacity: this.pickCapacity,
      caseCapacity: this.caseCapacity,
    });
    this.stagingUnits = 0; // Exact pairs physically sitting in Receiving Staging (conserved!)
    this.incomingReserved = new Map(); // cell -> pairs manifested on truck/staging not yet placed on shelf

    // Information Layer WMS SYSTEM stock & Sentry entities
    this.wms = new InformationLayer(this.trueInventory, this.bus, this.streams, this.config);

    // Actors with roles & devices
    this.supervisor = { id: "SUP1", role: ROLES.SUPERVISOR, deviceId: "SUP-PC-1", deviceType: DEVICE_TYPES.SUPERVISOR_DESKTOP };
    this.receiver = { id: "RCV1", role: ROLES.RECEIVER, deviceId: "RF-RCV-1", deviceType: DEVICE_TYPES.RF_HANDHELD };
    this.shipper = { id: "SHP1", role: ROLES.SHIPPER, deviceId: "PACK-PC-SHP", deviceType: DEVICE_TYPES.PACK_PC };

    // Finite trolley pool at I/O
    this.trolleysInUse = 0;
    this.trolleyWaits = 0;

    // 8 picker agents (up to pickerCount active concurrently)
    this.pickers = Array.from({ length: 8 }, (_, i) => {
      const isNewPicker = this.config.includeNewPicker && (i === 3 || i === 7);
      const speedFactor = this.config.humanVariance
        ? (isNewPicker
          ? this.config.newPickerFactor
          : sampleNormalClipped(this.streams.get("picker.speed", "P" + (i + 1)), 1.0, this.config.pickerSpeedSd || 0.10, 0.80, 1.20))
        : 1.0;
      const dev = i % 2 === 0 ? DEVICE_TYPES.RF_HANDHELD : DEVICE_TYPES.RING_SCANNER;
      const spot = this.traffic.stagingSpot(i);
      return {
        id: "P" + (i + 1),
        index: i,
        role: ROLES.PICKER,
        deviceId: `PDA-P${i + 1}`,
        deviceType: dev,
        activeChannel: dev,
        isNewPicker,
        walkFactor: speedFactor,
        pickFactor: speedFactor,
        active: false,
        phase: "idle", // "idle" | "setup" | "travel" | "transfer" | "queue_unload" | "unload" | "to_staging" | "break" | "off_shift"
        x: spot.x,
        z: spot.z,
        heading: spot.heading,
        prevX: spot.x,
        prevZ: spot.z,
        prevHeading: spot.heading,
        prevStride: 0,
        stride: 0,
        returnWaypoints: [],
        returnStep: 0,
        postReturnPhase: null,
        routeVersion: 0,
        resequencedCount: 0,
        walkedDistance: 0,
        plannedDistance: 0,
        waypoints: [],
        orderedStops: [],
        step: 0,
        stopCursor: 0,
        elapsed: 0,
        setupDuration: 0,
        pickDuration: 12.0,
        pickComponents: { search: 6, touch: 3.5, scan: 2.5 },
        unloadDuration: 10.0,
        pickedCurrent: false,
        retryPending: false,
        isBlocked: false,
        blockedReason: "",
        nextBreakAt: this.breakIntervalSec() / 2 + i * 260,
        breakCount: 0,
        breakRemaining: 0,
        waveId: null,
        waveTotalLines: 0,
        waveShortCount: 0,
        batchId: null,
        stopTaskMap: null,
        pickedCells: [],
        idealDuration: 0,
        actualDuration: 0,
        stalledSeconds: 0,
        allocator: new OrderToteAllocator(),
      };
    });

    // de Koster (2007) time breakdown accumulators
    this.timeSplit = {
      travel: 0,
      search: 0,
      pick: 0,
      setup: 0,
      other: 0,
      wait: 0,
      breakTime: 0,
    };
    this.routeDeviations = 0;
    // Issued plans (pickerId -> [{ plan: IssuedPlan, taskIds }]) read by observations, and a per-trip
    // dispatch log (issued and executed order, deviation, picks as walked) that no observation reads.
    this.issuedPlans = new Map();
    this.dispatchLog = [];

    // 2 narrow-aisle replenishment / put-away vehicles with battery drain & charging
    this.forklifts = Array.from({ length: this.forkliftCount }, (_, i) => {
      const home = this.anchors.chargerSlots[i % this.anchors.chargerSlots.length];
      return {
        id: "FL" + (i + 1),
        index: i,
        role: ROLES.REPLENISHER,
        deviceId: `VMT-FL${i + 1}`,
        deviceType: DEVICE_TYPES.VEHICLE_TERMINAL,
        active: false,
        service: null, // null | "replenish" | "putaway" | "charge"
        phase: "idle", // "idle" | "to_pickup" | "to_drop" | "lift" | "to_charger" | "charging" | "to_home"
        tasks: [],
        pallet: null,
        aisleId: null,
        lockedAisles: new Set(),
        routeAisles: new Set(), // aisles the granted route enters (claimed against the other forklift)
        intentAisles: new Set(), // standing in an aisle wait: aisles the rest of its path enters (forklift grants only)
        waitSince: null, // sim time the current aisle wait began (tie-break between two waiting forklifts)
        routeGranted: false, // route to the next stop reserved (TrafficGrid.reserveVehicleRoute)
        pathOptions: null, // [primary, alternative via] until a route is granted
        trail: [], // last TRAIL_POINTS path points reached (retreatForklift)
        retreat: null, // { resume: job stop } while retreating from a forklift-forklift cycle
        waitingAisle: null,
        lastLimiter: null,
        x: home.x,
        z: home.z,
        heading: Math.PI,
        liftY: 0.12,
        targetLiftY: 0.12,
        carrying: null, // null | "case" | "pallet"
        path: [],
        pathIdx: 0,
        elapsed: 0,
        duration: 4.0,
        isBlocked: false,
        blockedReason: "",
        batteryPct: i === 0 ? 100 : 74, // staggered start so opportunity charging occurs naturally
        energyUsedPct: 0, // battery points actually drained (KPI; charging does not reduce it)
        tripsDone: 0,
        putawaysDone: 0,
        chargingEvents: 0,
      };
    });

    // Inbound truck & physical Receiving Staging pallets (Sentry "Staging" bin)
    this.stagingPallets = []; // active pallets sitting in staging or in transit
    this.putawayQueue = []; // staging pallets that passed QC and await FL put-away
    this.nextPalletId = 1;
    this.putawaysCompleted = 0;
    this.dockToStockSum = 0;
    this.inboundTruck = {
      id: "IN-A",
      state: "away", // "away" | "docking" | "unloading" | "departing"
      x: this.bounds.east + 16,
      z: this.anchors.dockA.z,
      elapsed: 0,
      unloadTimer: 0,
      pendingPallets: [],
      palletsTotal: 0,
      palletsUnloaded: 0,
      poId: null,
      late: false,
      urgentFace: false,
    };

    // Wave & replenishment queues
    this.waveCursor = 0;
    this.releasedWaves = 0;
    this.pendingBatches = [];
    this.activeWaves = new Map();
    this.reserved = new Map();
    this.replenishQueue = [];
    this.pendingReceiptSkus = new Set();
    this.supervisorTimer = 0;
    this.stepping = false;
    this.stepDispatched = false;

    // Multi-packer staffed area (up to 8 stations, 2 types: E-com parcel vs B2B store carton)
    this.packStations = Array.from({ length: 8 }, (_, i) => {
      const tbl = this.anchors.packTables[i];
      return {
        id: "PK" + (i + 1),
        index: i,
        role: ROLES.PACKER,
        deviceId: `PACK-PC-${i + 1}`,
        deviceType: DEVICE_TYPES.PACK_PC,
        enabled: i < this.packStationCount,
        stationType: "b2b", // set by refreshPackStationTypes()
        reassignedTo: null,
        x: tbl.x,
        z: tbl.z,
        activeJob: null, // { orderId, channel, count, elapsed, duration, rework }
        idleSince: 0,
        busyTime: 0,
        ordersPacked: 0,
        unitsPacked: 0,
      };
    });
    this.refreshPackStationTypes();

    // Handling units: every pair downstream of the pack station sits in a carton with an id, every carton
    // in exactly one container (cage, pallet, Bay C lot, truck load) or a departed-truck manifest.
    // The old carton/order counters are getters derived from these entities (same KPI names).
    this.handlingSeq = 0;
    const ordersOf = (container) => (container ? [...new Set(container.cartons.map((c) => c.orderId))] : []);
    this.ordersOf = ordersOf;

    // Packing queues (consolidation records per order) separated by omnichannel stream + consumable supplies
    this.packing = {
      ecomQueues: new Map(), // orderId -> { orderId, count, channel: "ecom", since }
      ecomOrder: [],
      b2bQueues: new Map(),  // orderId -> { orderId, count, channel: "b2b", since }
      b2bOrder: [],
      get waitingBoxes() {
        let n = 0;
        for (const r of this.ecomQueues.values()) n += r.count;
        for (const r of this.b2bQueues.values()) n += r.count;
        return n;
      },
      ecomPacked: 0,
      b2bPacked: 0,
      cartonsPacked: 0,
      palletsShipped: 0,
      supplies: {
        cartons: this.config.supplyCartonsInit,
        pallets: this.config.supplyPalletsInit,
        filmRolls: 12,
        refills: 0,
        refillTimer: 0,
      },
    };

    // Omnichannel Outbound Chain: Bay A (E-com parcel roll cages), Bay B (B2B store pallets + trailer), Bay C (overflow)
    this.outbound = {
      bayA: {
        openCage: this.newContainer("CAGE"),
        readyCages: [],
        get parcelsInCage() { return this.openCage.cartons.length; },
        get cageOrders() { return new Set(ordersOf(this.openCage)); },
        get cagesReady() { return this.readyCages.length; },
        get readyCageOrders() { return this.readyCages.map((c) => new Set(ordersOf(c))); },
        cagesLoaded: 0,
        cartonsTotal: 0,
        nextPickupAt: 1200, // illustrative periodic carrier A pickup
        pickupInterval: 2400,
        truck: { id: "OUT-A", state: "away", x: this.bounds.east + 16, z: this.anchors.dockA.z, elapsed: 0, loadingCount: 0, late: false, trip: 0, load: null },
      },
      bayB: {
        openPallet: this.newContainer("PALLET"), // keeps accepting cartons while it is being wrapped
        readyPallets: [], // wrapped, waiting for the shuttle
        get cartonsOnPallet() { return this.openPallet.cartons.length; },
        get palletOrders() { return new Set(ordersOf(this.openPallet)); },
        wrapTimer: 0,
        wrapping: false,
        get wrappedPalletsReady() { return this.readyPallets.length; },
        get readyPalletOrders() { return this.readyPallets.map((p) => new Set(ordersOf(p))); },
        palletsLoaded: 0,
        cartonsTotal: 0,
        nextPickupAt: 1500, // illustrative periodic store delivery carrier B
        pickupInterval: 2700,
        shuttle: {
          id: "JACK-B",
          active: false,
          phase: "idle", // "idle" | "move" | "load" | "return"
          elapsed: 0,
          x: this.anchors.bayBPalletBuild.x,
          z: this.anchors.bayBPalletBuild.z,
          heading: -Math.PI / 2,
          load: null, // the wrapped pallet on the jack
          get carryingOrders() { return ordersOf(this.load); },
        },
        truck: { id: "OUT-B", state: "away", x: this.bounds.east + 16, z: this.anchors.dockB.z, elapsed: 0, loadedThisTrip: 0, late: false, trip: 0, load: null },
      },
      bayC: {
        lot: this.newContainer("LOT"), // overflow cartons waiting for the LTL carrier
        get itemsWaiting() { return this.lot.cartons.length; },
        get waitingOrders() { return new Set(ordersOf(this.lot)); },
        cartonsTotal: 0,
        loadsShipped: 0,
        nextPickupAt: 2100,
        pickupInterval: 3000,
        truck: { id: "OUT-C", state: "away", x: this.bounds.east + 16, z: this.anchors.dockC.z, elapsed: 0, late: false, trip: 0, load: null },
      },
      manifests: [], // { truckId, bay, trip, departedAt, containers[] } per departed truck
      trucksDeparted: 0,
      onTimeDepartures: 0,
      rolledOverCartons: 0,
    };

    // Aggregate timing metrics
    this.completedTrips = 0;
    this.completedWaves = 0;
    this.totalWaveDistance = 0;
    this.lastWaveDistance = 0;
    this.totalIdealTime = 0;
    this.totalActualTime = 0;
    this.lastWaveIdeal = 0;
    this.lastWaveActual = 0;
    this.lastWaveInfo = null;
    this.totalUnloadedBoxes = 0;
    this.maxStall = 0;
    this.lastProgressTime = 0;

    // Order lifecycle bookkeeping (physical side): whole-order registration once, the channel pinned at
    // registration, pairs still aboard a trolley per order, and cartons per order not yet departed.
    this.registeredOrders = new Set();
    this.orderChannel = new Map();
    this.orderAboard = new Map();
    this.orderCartonsOpen = new Map();
    // Named exception stages: units are parked here with a logged event instead of being deleted.
    // Entries: { units, orderId, reason, since, ... }. Nothing drains them automatically.
    this.holds = { exceptionHold: [], cancelReturnHold: [], receivingHold: [] };

    // Unit ledger counters (see src/core/sim/unitLedger.js).
    this.unitFlow = {
      initialStock: this.trueInventory.levels.reduce((n, l) => n + l.qty, 0),
      received: 0, // gross pairs unloaded into Receiving Staging
      sources: { phantomPickOnEmptyCell: 0 },
      cancelReturnedToRack: 0, // transfer trolley -> racks on a batch cancel (informational)
      cancelReturnedPhantom: 0, // of which phantom boxes (kpi.picked was never raised for them)
    };
  }

  aboardAdd(orderId, d) {
    const id = String(orderId);
    const n = (this.orderAboard.get(id) || 0) + d;
    if (n < 0) throw Error(`orderAboard for ${id} went negative`);
    if (n === 0) this.orderAboard.delete(id);
    else this.orderAboard.set(id, n);
  }

  // Park units in a named exception stage with a logged event (never a silent deletion).
  hold(stage, entry) {
    this.holds[stage].push({ ...entry, since: this.simTime });
    this.bus.logEvent({
      simTime: this.simTime,
      type: "units.held",
      layer: "physical",
      entityType: "exception",
      entityId: entry.orderId || entry.skuKey || stage,
      actorId: "SUP1",
      detail: `${entry.units} pair(s) -> ${stage}: ${entry.reason}`,
    });
  }

  // taskKey: intrinsic identity of the pick line (wave and line index, "/r" per re-issue after a batch
  // cancel), fixed before routing and dispatch. Pick-time and interruption draws are keyed by picker and
  // taskKey (rngStreams event draws), so a forked run that routes or dispatches differently gives the same
  // task the same pick time. Not the WMS task id: that is a counter assigned in dispatch order.
  makeStop(cell, orderId, taskKey) {
    return {
      loc: cell.loc,
      slot: { x: cell.loc.sx, y: cell.loc.level === 1 ? 0.65 : 1.75 },
      cell,
      orderId,
      taskKey,
      aisleZ: this.T.z(cell.loc.aisleY),
    };
  }

  // A put-back target for a cancelled pair: its own cell if it has room, else another cell of the same SKU.
  returnCellFor(cell) {
    if (cell.qty < cell.max) return cell;
    const group = this.trueInventory.sku.get(cell.key);
    if (!group) return null;
    return group.face.find((c) => c.qty < c.max) || group.reserve.find((c) => c.qty < c.max) || null;
  }

  // Batch cancel: clear the totes now (each pair back to a rack cell, or to cancelReturnHold if the SKU
  // has no room), reverse the batch in the WMS, then re-queue every line of the batch as a new pending
  // batch for the same wave tracker so the orders can still resolve and the wave can complete.
  cancelPickTrip(p) {
    const returns = [];
    const synced = new Set();
    let boxes = 0;
    for (const tote of p.allocator.totes) {
      for (const box of tote.boxes) {
        boxes++;
        this.aboardAdd(box.orderId, -1);
        const cell = this.returnCellFor(box.cell);
        if (!cell) {
          this.hold("cancelReturnHold", { units: 1, orderId: box.orderId, skuKey: box.cell.key, phantom: Boolean(box.phantom), reason: `no rack room for ${box.cell.key} after batch cancel` });
          continue;
        }
        cell.qty++;
        this.trueInventory.levels[cell.loc.level - 1].qty++;
        this.unitFlow.cancelReturnedToRack++;
        if (box.phantom) this.unitFlow.cancelReturnedPhantom++;
        else {
          this.trueInventory.kpi.picked--;
          this.trueInventory.kpi.filled--;
        }
        synced.add(cell.loc);
        returns.push({ cell, taskId: box.taskId });
      }
    }
    p.allocator.reset();
    for (const loc of synced) if (this.callbacks.onStockSync) this.callbacks.onStockSync(loc);
    this.wms.cmdCancelBatch(p, this.supervisor, p.batchId, returns, this.simTime);
    for (let r = p.stopCursor; r < p.orderedStops.length; r++) this.releaseReservation(p.orderedStops[r].cell);

    const item = p.pendingItem;
    const tr = item.tracker;
    if (tr) tr.pickedLines -= boxes;
    const stops = [];
    const pendingKeys = this.pendingReplenishKeys();
    for (const s of p.orderedStops) {
      const key = s.cell.key;
      const cell = this.reserveFace(key);
      if (cell) {
        stops.push(this.makeStop(cell, s.orderId, `${s.taskKey}/r`));
        continue;
      }
      // No face stock left for the re-pick: the line becomes a wave-level short (no rng draw here).
      pick(this.trueInventory, null, { key, pendingReplenishKeys: pendingKeys });
      const retry = planReplenishment(this.trueInventory, key, 1);
      if (retry) this.enqueueReplenishment(retry);
      const grp = this.trueInventory.sku.get(key);
      this.wms.recordWaveShortLine({
        waveId: item.waveId,
        soId: s.orderId,
        skuKey: key,
        cell: grp && grp.face.length ? grp.face[0] : null,
        actor: p,
        supervisor: this.supervisor,
        simTime: this.simTime,
        verbalOnly: false,
        channel: this.orderChannelOf(s.orderId),
      });
      if (tr) tr.shortLines++;
    }
    if (stops.length) this.pendingBatches.unshift({ ...item, stops, tripKey: `${item.tripKey}/r` });
    else if (tr) this.finishWaveTrip(tr);
  }

  // Close out a wave tracker once its last trip is done (unloaded or cancelled with nothing to re-pick).
  finishWaveTrip(tr) {
    tr.pendingTrips--;
    if (tr.pendingTrips > 0) return;
    this.activeWaves.delete(tr.waveId);
    this.completedWaves++;
    this.totalWaveDistance += tr.plannedDistance;
    this.lastWaveDistance = tr.plannedDistance;
    this.lastWaveIdeal = tr.idealTime;
    this.lastWaveActual = tr.actualTime;
    this.lastWaveInfo = {
      waveId: tr.waveId,
      date: tr.date,
      done: tr.pickedLines + tr.shortLines,
      total: tr.totalLines,
      short: tr.shortLines,
      dist: tr.plannedDistance,
      ideal: tr.idealTime,
      actual: tr.actualTime,
    };
  }

  newContainer(kind) {
    return { id: `${kind}-${++this.handlingSeq}`, kind, cartons: [], enteredAt: null };
  }

  // Put a carton into an open container (the container's stage entry time is its first carton).
  addCarton(container, carton) {
    if (!container.cartons.length) container.enteredAt = this.simTime;
    container.cartons.push(carton);
  }

  // Put a full container on the truck at the dock; the load is created when the truck is called.
  loadOnTruck(tr, container) {
    if (!tr.load) throw Error(`truck ${tr.id} loading without a load record`);
    if (!tr.load.containers.length) tr.load.enteredAt = this.simTime;
    tr.load.containers.push(container);
  }

  // Advance by arbitrary elapsed time using canonical FIXED_DT = 0.25 s ticks (bit-exact browser/headless parity).
  advance(dt) {
    if (dt <= 0) return 0;
    this._accum += dt;
    let ticks = 0;
    while (this._accum >= FIXED_DT - 1e-9) {
      this._accum = Math.max(0, this._accum - FIXED_DT);
      this.step(FIXED_DT);
      ticks++;
    }
    return ticks;
  }

  reserveFace(key) {
    const group = this.trueInventory.sku.get(key);
    if (!group) return null;
    for (const cell of group.face) {
      const taken = this.reserved.get(cell) || 0;
      if (cell.qty - taken > 0) {
        this.reserved.set(cell, taken + 1);
        return cell;
      }
    }
    return null;
  }

  releaseReservation(cell) {
    const taken = this.reserved.get(cell) || 0;
    if (taken <= 1) this.reserved.delete(cell);
    else this.reserved.set(cell, taken - 1);
  }

  pendingReplenishKeys() {
    const keys = new Set();
    for (const t of this.replenishQueue) keys.add(t.key);
    for (const fl of this.forklifts) {
      if (fl.service === "replenish") for (const t of fl.tasks) keys.add(t.key);
    }
    return keys;
  }

  enqueueReplenishment(task) {
    if (!task) return;
    if (this.replenishQueue.some((t) => t.key === task.key)) return;
    for (const fl of this.forklifts) {
      if (fl.service === "replenish" && fl.tasks.some((t) => t.key === task.key)) return;
    }
    this.replenishQueue.push(task);
  }

  checkBetweenWaveReceipt() {
    const nextWave = this.waves[this.waveCursor];
    let urgentFace = false;
    if (nextWave) {
      const nextNeed = skuDemandAhead(this.waves, this.skus, this.waveCursor, 1);
      for (const [key, need] of nextNeed) {
        if (!isFaceOnly(this.trueInventory, key)) continue;
        // Skip if a pallet for this SKU is already on the truck or in staging
        const inPipe = this.stagingPallets.some((p) => p.skuKey === key && p.status !== "done") ||
          this.inboundTruck.pendingPallets.some((p) => p.skuKey === key);
        if (inPipe) {
          urgentFace = true;
          continue;
        }
        if (needsUrgentFaceReceipt(this.trueInventory, key, need)) {
          this.pendingReceiptSkus.add(key);
          urgentFace = true;
        } else if (needsReceipt(this.trueInventory, key, need)) {
          this.pendingReceiptSkus.add(key);
        }
      }
    }
    return { needed: urgentFace || this.pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE, urgentFace };
  }

  // Explicit Supervisor Order Release hook (called automatically if config.autoRelease, or manually from UI).
  releaseNextWave(supervisorActor = this.supervisor) {
    if (this.waveCursor >= this.waves.length) return false;
    const wave = this.waves[this.waveCursor];
    const [waveId, date, lineSkuIds] = wave;
    const orderIds = expandWaveOrders(wave);
    const waveNeed = skuDemandAhead(this.waves, this.skus, this.waveCursor, 2);
    this.waveCursor++;
    this.releasedWaves++;

    for (const [key, need] of waveNeed) {
      const task = planReplenishment(this.trueInventory, key, need);
      if (task) this.enqueueReplenishment(task);
      if (isFaceOnly(this.trueInventory, key) && needsReceipt(this.trueInventory, key, need)) {
        this.pendingReceiptSkus.add(key);
      }
    }

    const pendingKeys = this.pendingReplenishKeys();
    const stops = [];
    let shortCount = 0;

    // Register each order ONCE, the first time it appears in a released wave, with its line count across
    // every wave, and pin its channel. An order that spans waves stays OPEN until all its lines resolve.
    for (let i = 0; i < lineSkuIds.length; i++) {
      const oid = String(orderIds[i]);
      if (this.registeredOrders.has(oid)) continue;
      this.registeredOrders.add(oid);
      const ch = this.channelForOrder(oid);
      this.orderChannel.set(oid, ch);
      this.wms.registerOrderExpectedLines(oid, this.orderLines.get(oid) || 0, { waveId, channel: ch, simTime: this.simTime });
    }

    for (let i = 0; i < lineSkuIds.length; i++) {
      const key = this.skus[lineSkuIds[i]];
      const orderId = orderIds[i];
      const cell = this.reserveFace(key);
      if (!cell) {
        pick(this.trueInventory, null, { key, pendingReplenishKeys: pendingKeys });
        const retry = planReplenishment(this.trueInventory, key, waveNeed.get(key) || 1);
        if (retry) this.enqueueReplenishment(retry);
        if (isFaceOnly(this.trueInventory, key) && needsReceipt(this.trueInventory, key, waveNeed.get(key) || 1)) {
          this.pendingReceiptSkus.add(key);
        }
        const grp = this.trueInventory.sku.get(key);
        const faceCell = grp && grp.face.length ? grp.face[0] : null;
        const verbalOnly = this.config.enabled && Boolean(faceCell) && this.streams.get("wave.verbalShort")() < this.config.verbalReportOnlyProb;
        this.wms.recordWaveShortLine({
          waveId,
          soId: orderId,
          skuKey: key,
          cell: faceCell,
          actor: supervisorActor,
          supervisor: this.supervisor,
          simTime: this.simTime,
          verbalOnly,
          channel: this.orderChannelOf(orderId),
        });
        shortCount++;
        continue;
      }
      stops.push(this.makeStop(cell, orderId, `W${waveId}.L${i}`));
    }

    const totalLines = lineSkuIds.length;
    if (!stops.length) {
      this.completedWaves++;
      this.lastWaveDistance = 0;
      this.lastWaveInfo = { waveId, date, done: totalLines, total: totalLines, short: shortCount, dist: 0, ideal: 0, actual: 0 };
      return true;
    }

    const batches = batchStops(stops, TROLLEY_CAPACITY, TROLLEY_TOTES);
    const tracker = {
      waveId,
      date,
      totalLines,
      pickedLines: 0,
      shortLines: shortCount,
      plannedDistance: 0,
      idealTime: 0,
      actualTime: 0,
      pendingTrips: batches.length,
    };
    this.activeWaves.set(waveId, tracker);
    // tripKey: intrinsic identity of the trip (wave and batch index), keyed with the picker for the setup,
    // route-deviation and paper-fallback draws.
    batches.forEach((batch, b) => {
      this.pendingBatches.push({ waveId, date, totalLines, shortCount, tracker, stops: batch, tripKey: `W${waveId}.B${b}` });
    });
    return true;
  }

  activePickerCount() {
    let n = 0;
    const end = this.pickerLoopEnd();
    for (let i = 0; i < end; i++) {
      if (this.pickers[i].active) n++;
    }
    return n;
  }

  // Advance the entire unified warehouse simulation by `dt` seconds (pure deterministic fixed step).
  step(dt) {
    this.tickCount++;
    this.simTime += dt;
    this.traffic.now = this.simTime;
    this.traffic.forkliftBound = new Set();
    for (const fl of this.forklifts) {
      for (const a of fl.lockedAisles) this.traffic.forkliftBound.add(a);
      for (const a of fl.routeAisles) this.traffic.forkliftBound.add(a);
      if (fl.active && fl.aisleId) this.traffic.forkliftBound.add(fl.aisleId);
      if (fl.active && fl.pickupAisleId) this.traffic.forkliftBound.add(fl.pickupAisleId);
    }

    // 1. Supervisor loop: acks, verbal radio entry, cycle counts, adjustments & dynamic packer rebalancing
    this.stepSupervisor(dt);

    // 2. Inbound truck docking & pallet-by-pallet unloading onto Receiving Staging + QC timer
    this.stepInbound(dt);

    // 3. Dispatch released wave batches to idle pickers (finite trolley pool + urgent face-receipt guard)
    this.stepDispatch();

    // 4. Narrow-aisle vehicles: interleaved Staging put-away, demand-driven replenishment & battery charging
    this.stepForklifts(dt);

    // 5. Advance physical & information layers for all active pickers
    this.stepPickers(dt);

    // 6. Multi-packer staffed stations (E-com parcel + B2B carton) + consumable supplies
    this.stepPacking(dt);

    // 7. Omnichannel Outbound chain (Bay A parcel roll cages, Bay B store pallets + trailer, Bay C overflow)
    this.stepOutbound(dt);

    // 8. Deterministic deadlock guard
    this.traffic.detectAndResolveDeadlocks();
    // Wait-cycle backstop: forklifts the grid chose to back off (TrafficGrid.vehicleBackoffRequests).
    for (const r of this.traffic.vehicleBackoffRequests.splice(0)) this.backOffForklift(r.id, r.others);
  }

  stepSupervisor(dt) {
    this.supervisorTimer += dt;
    if (this.supervisorTimer < 12.0) return;
    this.supervisorTimer = 0;

    for (const msg of [...this.bus.pendingMessages.values()]) {
      if (msg.toActor === this.supervisor.id && this.simTime - msg.simTime >= 5.0) {
        this.bus.ackMessage(msg.id, this.supervisor.id, this.simTime);
      }
    }

    if (this.wms.verbalPending.length) {
      const item = this.wms.verbalPending.shift();
      if (item.cell) this.wms.createCycleCount(item.cell, this.simTime, item.msgId);
      this.bus.recordSupervisorIntervention(
        this.simTime,
        this.supervisor.id,
        "enter_radio_report",
        `Entered radio short at ${item.cell?.loc?.id || item.skuKey} and queued cycle count`
      );
    }

    let countsDone = 0;
    for (const cc of this.wms.cycleCounts.values()) {
      if (cc.status !== CYCLE_COUNT_STATUS.PENDING) continue;
      this.wms.cmdCycleCount(this.supervisor, cc.id, this.simTime);
      if (++countsDone >= 2) break;
    }

    let approved = 0;
    for (const adj of this.wms.adjustments.values()) {
      if (adj.status !== ADJUSTMENT_STATUS.PENDING) continue;
      this.wms.cmdApproveAdjustment(this.supervisor, adj.id, this.simTime);
      if (++approved >= 3) break;
    }

    // Dynamic supervisor rebalancing between E-com and B2B packing stations when one queue builds
    const pk = this.packing;
    if (this.packStationCount >= 2 && this.config.orderProfile === "omnichannel") {
      const ecomQ = pk.ecomOrder.length;
      const b2bQ = pk.b2bOrder.length;
      for (const st of this.packStations) {
        if (!st.enabled || st.activeJob) continue;
        if (st.stationType === "ecom" && ecomQ === 0 && b2bQ >= 4 && st.reassignedTo !== "b2b" && this.simTime - st.idleSince >= 15) {
          st.reassignedTo = "b2b";
          this.bus.recordSupervisorIntervention(
            this.simTime,
            this.supervisor.id,
            "rebalance_packer",
            `Reassigned ${st.id} (E-com -> B2B) to clear ${b2bQ}-order backlog`
          );
        } else if (st.stationType === "b2b" && b2bQ === 0 && ecomQ >= 4 && st.reassignedTo !== "ecom" && this.simTime - st.idleSince >= 15) {
          st.reassignedTo = "ecom";
          this.bus.recordSupervisorIntervention(
            this.simTime,
            this.supervisor.id,
            "rebalance_packer",
            `Reassigned ${st.id} (B2B -> E-com) to clear ${ecomQ}-order backlog`
          );
        } else if (st.reassignedTo && ((st.stationType === "ecom" && ecomQ > 0) || (st.stationType === "b2b" && b2bQ > 0))) {
          st.reassignedTo = null;
        }
      }
    }
  }

  // Build physical inbound pallets for a truck manifest and dock at Dock A.
  startInboundTruck(keys, urgentFace = false) {
    if (this.inboundTruck.state !== "away") return false;
    const pallets = [];
    const manifestSkuPairs = [];

    // Put face-only SKUs first so urgent pick faces get stocked before reserve put-aways
    const orderedKeys = [...keys].sort((a, b) => {
      const fa = isFaceOnly(this.trueInventory, a) ? 0 : 1;
      const fb = isFaceOnly(this.trueInventory, b) ? 0 : 1;
      return fa - fb;
    });

    for (const k of orderedKeys) {
      const g = this.trueInventory.sku.get(k);
      if (!g) continue;
      const faceOnly = isFaceOnly(this.trueInventory, k);
      const targets = faceOnly ? g.face : g.reserve;
      let cells = [];
      let sum = 0;
      const flushPallet = () => {
        pallets.push({
          id: "STG-" + (this.nextPalletId++),
          skuKey: k,
          cells,
          totalQty: sum,
          isFaceOnly: faceOnly,
          targetLoc: cells[0].cell.loc,
          targetLevel: cells[0].cell.loc.level,
          status: "on_truck",
          arrivedAt: 0,
          qcRemaining: 0,
          slotIdx: -1,
          x: this.anchors.dockA.x,
          z: this.anchors.dockA.z,
        });
        manifestSkuPairs.push({ skuKey: k, qty: sum });
        cells = [];
        sum = 0;
      };
      for (const c of targets) {
        const res = this.incomingReserved.get(c) || 0;
        const avail = c.max - c.qty - res;
        if (avail <= 0) continue;
        this.incomingReserved.set(c, res + avail);
        cells.push({ cell: c, qty: avail });
        sum += avail;
        // Split very large receipts into <= 36-pair physical pallets
        if (sum >= 36) {
          flushPallet();
        }
      }
      if (sum > 0) flushPallet();
    }

    this.pendingReceiptSkus.clear();
    if (!pallets.length) return false;

    const late = this.config.enabled && this.streams.get("inbound.truckLate")() < this.config.truckLateProb;
    if (late) this.wms.metrics.lateTrucks++;
    const varianceShort = this.config.enabled && this.streams.get("inbound.asnMismatch")() < this.config.asnMismatchProb ? 1 : 0;
    const po = this.wms.cmdReceivePo(this.receiver, { skuPairs: manifestSkuPairs, varianceShort, simTime: this.simTime });
    this.trueInventory.kpi.receipts++;

    this.inboundTruck = {
      id: "IN-A",
      state: "docking",
      x: this.bounds.east + 14,
      z: this.anchors.dockA.z,
      elapsed: 0,
      unloadTimer: 0,
      pendingPallets: pallets,
      palletsTotal: pallets.length,
      palletsUnloaded: 0,
      poId: po.id,
      late,
      urgentFace,
    };
    return true;
  }

  allocateStagingSlot() {
    const used = new Set(this.stagingPallets.filter((p) => p.status !== "done").map((p) => p.slotIdx));
    for (let i = 0; i < this.anchors.stagingSlots.length; i++) {
      if (!used.has(i)) return i;
    }
    return this.stagingPallets.length % this.anchors.stagingSlots.length;
  }

  stepInbound(dt) {
    const tr = this.inboundTruck;
    const dockX = this.bounds.east + 3.2;

    if (tr.state === "docking") {
      tr.elapsed += dt;
      if ((!tr.late || tr.elapsed >= 10) && driveDock(this.traffic, tr, dockX, 2.4, dt)) {
        tr.state = "unloading";
        tr.elapsed = 0;
        tr.unloadTimer = 0;
      }
    } else if (tr.state === "unloading") {
      tr.x = dockX;
      tr.unloadTimer += dt;
      // Unload pallet by pallet into Receiving Staging at the calibrated crew rate (pallets/h).
      const secPerPallet = 3600 / Math.max(1, this.config.inboundUnloadRate);
      if (tr.unloadTimer >= secPerPallet && tr.pendingPallets.length) {
        tr.unloadTimer = 0;
        const pal = tr.pendingPallets.shift();
        const slotIdx = this.allocateStagingSlot();
        const slot = this.anchors.stagingSlots[slotIdx];
        pal.slotIdx = slotIdx;
        pal.x = slot.x;
        pal.z = slot.z;
        pal.arrivedAt = this.simTime;
        pal.status = "qc";
        pal.qcRemaining = pal.isFaceOnly ? 6.0 : sampleTriangular(this.streams.get("inbound.qc"), 10.0, 18.0, 32.0);

        // Exact conservation: stock physically enters Staging (shelf qty NOT yet modified!)
        this.trueInventory.kpi.received += pal.totalQty;
        this.stagingUnits += pal.totalQty;
        this.unitFlow.received += pal.totalQty; // ledger source: received
        this.stagingPallets.push(pal);
        tr.palletsUnloaded++;

        this.bus.logEvent({
          simTime: this.simTime,
          type: "staging.unloaded",
          layer: "physical",
          entityType: "pallet",
          entityId: pal.id,
          actorId: this.receiver.id,
          detail: `${pal.id} (${pal.totalQty} pairs of ${pal.skuKey}) unloaded to Staging for QC -> ${pal.targetLoc.id}`,
        });
      }
      if (!tr.pendingPallets.length) {
        tr.state = "departing";
        tr.elapsed = 0;
      }
    } else if (tr.state === "departing") {
      tr.elapsed += dt;
      if (driveDock(this.traffic, tr, dockX + 14, 14/6, dt)) {
        tr.state = "away";
        tr.urgentFace = false;
          }
    }

    // Advance QC/LPN inspection timer on pallets waiting in Receiving Staging
    for (const pal of this.stagingPallets) {
      if (pal.status !== "qc") continue;
      pal.qcRemaining -= dt;
      if (pal.qcRemaining <= 0) {
        pal.status = "ready";
        this.putawayQueue.push(pal);
        this.bus.logEvent({
          simTime: this.simTime,
          type: "staging.qc_passed",
          layer: "info",
          entityType: "pallet",
          entityId: pal.id,
          actorId: this.receiver.id,
          detail: `${pal.id} QC/LPN passed -> queued for put-away to ${pal.targetLoc.id} (L${pal.targetLevel})`,
        });
      }
    }
    // Prune completed pallets
    if (this.stagingPallets.length > 16) {
      this.stagingPallets = this.stagingPallets.filter((p) => p.status !== "done");
    }
  }

  nearestCorridorX(x) {
    const lc = this.traffic.lcX, cc = this.traffic.ccX, rc = this.traffic.rcX;
    const dl = Math.abs(x - lc), dc = Math.abs(x - cc), dr = Math.abs(x - rc);
    if (dl <= dc && dl <= dr) return lc;
    return dc <= dr ? cc : rc;
  }

  firstAisleOfStops(stops) {
    if (!stops || !stops.length) return null;
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      if (!s || !s.loc) continue;
      const cl = this.traffic.classify(s.loc.sx, s.aisleZ);
      if (cl.aisleId) return cl.aisleId;
    }
    return null;
  }

  firstAisleOfWaypoints(waypoints, fromStep = 0) {
    if (!waypoints) return null;
    for (let i = fromStep; i < waypoints.length; i++) {
      const cl = this.traffic.classify(waypoints[i].x, waypoints[i].z);
      if (cl.aisleId) return cl.aisleId;
    }
    return null;
  }

  // Count how many active pickers are currently in or heading first to `aisleId`.
  aisleContentionScore(aisleId, excludeId = null) {
    if (!aisleId) return 0;
    let score = 0;
    const aisle = this.traffic.aisles.get(aisleId);
    if (aisle) {
      if (aisle.forklift || aisle.forkliftWaiters.size > 0) score += 3;
      score += aisle.pickers.size * 2;
    }
    for (let i = 0, end = this.pickerLoopEnd(); i < end; i++) {
      const other = this.pickers[i];
      if (!other.active || other.id === excludeId) continue;
      if (other.firstAisleId === aisleId && (other.phase === "setup" || (other.phase === "travel" && other.stopCursor === 0))) {
        score += 1;
      }
    }
    return score;
  }

  stepDispatch() {
    // Picking continues during inbound (decided 2026-12-15): wave release and trip dispatch never wait for a
    // truck, Staging or put-away. Safety is physical: a forklift locks only the aisle it works in.
    const limit = this.stepping ? 1 : this.pickerCount;
    const poolMax = this.config.trolleyPoolSize || 8;

    while (this.activePickerCount() < limit) {
      if (!this.pendingBatches.length) {
        if (this.stepping && this.stepDispatched) break;
        if (!this.stepping && !this.config.autoRelease) break;
        // A receipt the next wave needs calls the truck at once; the wave is released anyway, and a line whose
        // face is empty now is short (backorder) exactly as before.
        const chk = this.checkBetweenWaveReceipt();
        if (chk.needed && this.inboundTruck.state === "away" && this.pendingReceiptSkus.size > 0) {
          this.startInboundTruck([...this.pendingReceiptSkus], chk.urgentFace);
        }
        if (!this.releaseNextWave(this.supervisor)) break;
        if (this.stepping) this.stepDispatched = true;
        if (!this.pendingBatches.length) {
          if (this.stepping) break;
          continue;
        }
      }

      const p = this.pickers.slice(0, limit).find((x) => !x.active && (x.phase === "idle" || x.phase === "off_shift"));
      if (!p) break;

      // Finite trolley pool check at staging/I/O
      if (this.trolleysInUse >= poolMax) {
        this.trolleyWaits++;
        break;
      }

      // Aisle-aware batch selection: when multiple batches are pending, prefer one whose first aisle
      // has the lowest current contention (deterministic FIFO tie-break) to prevent platoon formation.
      // fifoBatch bypasses it (the score reads true aisle occupancy, which no information level allows).
      const flags = this.dispatchFlags();
      let batchIdx = 0;
      if (this.pendingBatches.length > 1 && !flags.fifoBatch) {
        let bestScore = Infinity;
        for (let b = 0; b < this.pendingBatches.length; b++) {
          const aid = this.firstAisleOfStops(this.pendingBatches[b].stops);
          const sc = this.aisleContentionScore(aid, p.id);
          if (sc < bestScore) {
            bestScore = sc;
            batchIdx = b;
            if (sc === 0) break;
          }
        }
      }
      const pendingItem = this.pendingBatches.splice(batchIdx, 1)[0];
      const { waveId, totalLines, shortCount, tracker, stops, tripKey } = pendingItem;
      const drop = this.traffic.packingQueueSpot(p.index % this.packStationCount);
      // Route decision (policy seam): candidate 0 is planWaveRoute's route. The policy sees allow-listed
      // copies only and returns an index; the sim keeps the real candidates (they hold live stop objects).
      const candidates = enumerateRouteCandidates(stops, this.supportPoints, this.T, this.io, { x: drop.x, z: drop.z });
      const policy = this.dispatchPolicy;
      const views = candidateViews(candidates, stops);
      const choice = policy.choose({
        candidates: views.candidates,
        observation: observe(this, policy.level, p.id),
        picker: Object.freeze({ id: p.id, index: p.index }),
        batch: views.batch,
        now: this.simTime,
        planning: this.planning,
        // A policy's own random draw: draw(name) -> [0, 1) from the named stream "policy.<name>" keyed by
        // picker and trip. Created only when called, so a policy that never draws registers no stream and
        // the default run is unchanged; never one of the simulator's streams.
        draw: (name) => policyDraw(this.streams, name, p.id, tripKey),
      });
      if (!Number.isInteger(choice) || choice < 0 || choice >= candidates.length) {
        throw new Error(`dispatch policy ${policy.name} returned ${choice} for ${candidates.length} candidates`);
      }
      const chosen = candidates[choice];
      const tripSeq = (this.issuedPlans.get(p.id) || []).length + 1;
      // The issued plan is copied before the deviation swap below, so it is what the system issued.
      const issuedPlan = makeIssuedPlan({
        pickerId: p.id, pickerIndex: p.index, tripSeq, tripKey, waveId, dispatchTime: this.simTime,
        candidate: chosen, nCandidates: candidates.length, policy: policy.name, planning: this.planning, config: this.config,
      });
      const route = {
        orderedStops: chosen.orderedStops.slice(),
        waypoints: chosen.waypoints.map((w) => ({ x: w.x, z: w.z, stopIndex: w.stopIndex })),
        unloadWaypointIndex: chosen.unloadWaypointIndex,
        totalDistance: chosen.totalDistance,
      };

      // ~5% of tours deviate slightly from planned sequence (Leroy et al. 2025, grade B)
      let deviationPair = null;
      if (this.config.enabled && route.orderedStops.length >= 3 && this.streams.event("dispatch.routeDeviation", p.id, tripKey)() < (this.config.routeDeviationProb || 0)) {
        // The picker swaps the first two consecutive stops of one aisle (same z and same side of CC; a pair
        // straddling the left and right sides cannot be swapped by walking). The walk follows the swap: the
        // two stop waypoints exchange positions, so the picker stands at the cell it picks.
        const ccX = this.traffic.ccX;
        for (let k = 0; k < route.orderedStops.length - 1; k++) {
          const a = route.orderedStops[k], b = route.orderedStops[k + 1];
          if (a.aisleZ !== b.aisleZ || (a.loc.sx < ccX) !== (b.loc.sx < ccX)) continue;
          route.orderedStops[k] = b;
          route.orderedStops[k + 1] = a;
          const wa = route.waypoints.find((w) => w.stopIndex === k), wb = route.waypoints.find((w) => w.stopIndex === k + 1);
          const x = wa.x, z = wa.z;
          wa.x = wb.x; wa.z = wb.z;
          wb.x = x; wb.z = z;
          deviationPair = k;
          this.routeDeviations++;
          break;
        }
      }
      const approach = this.traffic.stagingApproachWaypoints(p.index);
      let approachDist = 0;
      for (let k = 1; k < approach.length; k++) {
        approachDist += Math.hypot(approach[k].x - approach[k - 1].x, approach[k].z - approach[k - 1].z);
      }
      const fullWaypoints = approach.concat(route.waypoints.slice(1));

      // Seeded paper-list fallback when handheld battery/signal drops
      const paperFallback = this.config.enabled && this.streams.event("dispatch.paperFallback", p.id, tripKey)() < (this.config.paperFallbackProb || 0);
      p.activeChannel = paperFallback ? DEVICE_TYPES.PAPER_LIST : p.deviceType;
      if (paperFallback) {
        this.wms.metrics.paperFallbacks++;
        this.bus.sendMessage({
          simTime: this.simTime,
          fromActor: p.id,
          toActor: this.supervisor.id,
          deviceId: p.deviceId,
          channel: DEVICE_TYPES.VOICE_RADIO,
          type: "battery_low_paper_fallback",
          subject: `${p.id} battery/RF drop on Wave #${waveId} — switching to paper pick list`,
        });
      }

      const { batchId, stopTaskMap } = this.wms.releaseWaveBatch({
        waveId,
        orderIds: route.orderedStops.map((s) => s.orderId),
        stops: route.orderedStops,
        actor: p,
        supervisor: this.supervisor,
        simTime: this.simTime,
        channelForOrder: (oid) => this.orderChannelOf(oid),
      });
      // Register the issued plan with the WMS task of each issued stop (by stop identity: the WMS tasks follow
      // the executed order), so L2 scan records are reported in issued-plan stop indices.
      const execIndex = new Map(route.orderedStops.map((st, j) => [st, j]));
      const taskIds = Object.freeze(chosen.orderedStops.map((st) => stopTaskMap.get(execIndex.get(st)) || null));
      if (!this.issuedPlans.has(p.id)) this.issuedPlans.set(p.id, []);
      this.issuedPlans.get(p.id).push({ plan: issuedPlan, taskIds, batchId });
      p.tripSeq = tripSeq;
      p.tripLog = {
        pickerId: p.id, tripSeq, tripKey, dispatchTime: this.simTime, policy: policy.name, choice,
        nCandidates: candidates.length, candidateId: chosen.id,
        issuedOrder: chosen.orderedStops.map((st) => st.taskKey),
        executedOrder: route.orderedStops.map((st) => st.taskKey),
        deviationPair,
        picks: [],
      };
      this.dispatchLog.push(p.tripLog);

      const scaleFrac = Math.min(1, Math.max(0.4, route.orderedStops.length / 18));
      let setupSec = sampleTriangular(this.streams.event("dispatch.waveSetup", p.id, tripKey), 60, this.config.waveSetupTime || 80, 150) * scaleFrac / p.pickFactor;
      const firstAisleId = this.firstAisleOfWaypoints(fullWaypoints, 1);
      // Stagger staging departures when another picker in setup is scheduled to leave within 10 s,
      // preventing 2-3 picker trains from leaving staging onto the corridor together.
      if (this.pickerCount > 1) {
        let departAt = this.simTime + setupSec;
        for (let pass = 0; pass < 4; pass++) {
          let conflict = false;
          for (let j = 0, end = this.pickerLoopEnd(); j < end; j++) {
            const other = this.pickers[j];
            if (!other.active || other.id === p.id || other.phase !== "setup") continue;
            const otherDepart = this.simTime + Math.max(0, other.setupDuration - other.elapsed);
            const minGap = other.firstAisleId === firstAisleId ? 14 : 9;
            if (Math.abs(departAt - otherDepart) < minGap) {
              departAt = otherDepart + minGap;
              conflict = true;
            }
          }
          if (!conflict) break;
        }
        setupSec = Math.min(165, Math.max(setupSec, departAt - this.simTime));
      }
      const walkBase = (this.config.walkSpeedTrolley || WALK_SPEED) * p.walkFactor;
      const avgStopSec = ((this.config.searchTime || 7.5) + (this.config.touchTimeMid || 3.5) + (this.config.scanConfirmTime || 2.8)) / p.pickFactor;
      const distinctTotes = new Set(route.orderedStops.map((s) => s.orderId)).size;
      const unloadEst = Math.max(8, distinctTotes * (this.config.unloadPerTote || 6.5));

      const totalRouteDist = route.totalDistance + approachDist;
      this.trolleysInUse++;
      p.active = true;
      p.phase = "setup";
      p.setupDuration = setupSec;
      p.prevX = p.x;
      p.prevZ = p.z;
      p.prevHeading = p.heading;
      p.prevStride = 0;
      p.stride = 0;
      p.walkedDistance = 0;
      p.plannedDistance = totalRouteDist;
      p.waypoints = fullWaypoints;
      p.orderedStops = route.orderedStops;
      p.step = 1;
      p.stopCursor = 0;
      p.elapsed = 0;
      p.pickedCurrent = false;
      p.retryPending = false;
      p.isBlocked = false;
      p.blockedReason = "";
      p.stalledSeconds = 0;
      p.waveId = waveId;
      p.waveTotalLines = totalLines;
      p.waveShortCount = shortCount;
      p.tracker = tracker;
      p.batchId = batchId;
      p.stopTaskMap = stopTaskMap;
      p.pickedCells = [];
      p.returnWaypoints = [];
      p.returnStep = 0;
      p.postReturnPhase = null;
      p.resequencedCount = 0;
      p.firstAisleId = firstAisleId;
      p.routeVersion = (p.routeVersion || 0) + 1;
      p.pendingItem = pendingItem; // kept so a batch cancel can re-queue the same lines for this tracker
      // assignBatch resets the totes; they must be empty here (unload and batch cancel both clear them).
      if (p.allocator.totalBoxes) throw Error(`${p.id} starts a batch with ${p.allocator.totalBoxes} pairs aboard`);
      p.allocator.assignBatch(route.orderedStops);
      p.idealDuration = setupSec + totalRouteDist / walkBase + route.orderedStops.length * avgStopSec + unloadEst;
      p.actualDuration = 0;
      if (tracker) tracker.plannedDistance += totalRouteDist;

      if (this.callbacks.onPickerWaveStart) this.callbacks.onPickerWaveStart(p);
    }
  }

  // Aisle locks follow the body (movement/forkliftTraffic.js): keep every aisle the body is in and every
  // aisle the look-ahead `ahead` (aisleId -> path distance) still needs; release the rest, and drop a waiter
  // registration for an aisle the forklift no longer waits for, so it does not shut pickers out for nothing.
  syncForkliftLocks(fl, ahead = null) {
    const T = this.traffic;
    const body = aislesAt(T, fl.x, fl.z, worldHeading(fl));
    for (const aid of [...fl.lockedAisles]) {
      if (body.has(aid) || (ahead && ahead.has(aid))) continue;
      T.releaseForkliftAisle(fl.id, aid);
      fl.lockedAisles.delete(aid);
    }
    for (const [aid, a] of T.aisles) {
      if (aid !== fl.waitingAisle && a.forkliftWaiters.has(fl.id)) a.forkliftWaiters.delete(fl.id);
    }
  }

  // Route from (fromX, fromZ) to (toX, toZ) along a vehicle trunk: the central corridor (I/O x) or the east
  // highway. `alternate` swaps the trunk; it is tried only when the first route is blocked by a parked forklift.
  buildForkliftPath(fromX, fromZ, toX, toZ, alternate = false) {
    const hwyX = this.anchors.eastHighwayX;
    const pts = [];
    // Route via east highway / central corridor so vehicles travel cleanly along lanes
    let viaX = Math.abs(fromX - this.io.x) < Math.abs(fromX - hwyX) && toX < this.io.x + 8
      ? this.io.x
      : (fromX > this.io.x + 12 || toX > this.io.x + 12 ? hwyX : this.io.x);
    if (alternate) viaX = viaX === hwyX ? this.io.x : hwyX;
    pts.push({ x: viaX, z: fromZ });
    pts.push({ x: viaX, z: toZ });
    pts.push({ x: toX, z: toZ });
    return pts;
  }

  setForkliftRoute(fl, toX, toZ) {
    // A forklift redirected while driving (new work on the way home) keeps its current leg to the next
    // corner, where it slows to turn anyway: a route from where it is now would ask it to turn at speed.
    const st = this.traffic.motion.states.get(fl.id);
    const moving = st && Math.hypot(st.vx, st.vz) > 0.05 && fl.path && fl.pathIdx < fl.path.length;
    const via = moving ? fl.path[fl.pathIdx] : null;
    const from = via || fl;
    const build = (alt) => (via ? [via] : []).concat(this.buildForkliftPath(from.x, from.z, toX, toZ, alt));
    fl.path = build(false);
    fl.pathOptions = [fl.path, build(true)];
    fl.pathIdx = 0;
    fl.routeGranted = false;
    fl.routeAisles = new Set();
    fl.holdWait = null;
    fl.intentAisles = new Set(); fl.waitSince = null;
    fl.routeVia = via; // dropped once the truck comes to rest without a granted route (driveForklift)
    fl.routeTo = { x: toX, z: toZ };
    fl.retreat = null; // a new route ends a retreat
  }

  // One tick of forklift travel along fl.path (step 2.5a). Returns true on arrival at the end of the path.
  // 1. Reserve the whole route to the next stop before leaving (forklift against forklift). Blocked by a
  //    parked forklift, try the other trunk; otherwise wait where it stands.
  // 2. Hold the lock of every aisle the body will enter within the look-ahead; when a lock is refused,
  //    stop STOP_SHORT before the first pose that would enter that aisle (and stay registered as its waiter,
  //    which closes the aisle to new pickers).
  // 3. Drive one kernel step; a stop forced by a peer is recorded as a motion wait naming that peer.
  // Wait-cycle backstop (TrafficGrid.vehicleCycleBackstop): the forklift gives up its aisle wait and route,
  // stands for FORKLIFT_BACKOFF_SECONDS holding only its footprint (no aisle waiter, so pickers may pass and
  // enter), then plans its route again from where it stands.
  // Against another forklift the truck backs off by retreating (retreatForklift): standing and asking for the same
  // route from the same place only meets the same refusal (study F0 seed 11035: 161 back-offs, no progress).
  backOffForklift(id, others = []) {
    const fl = this.forklifts.find((f) => f.id === id);
    if (!fl) return;
    for (const a of this.traffic.aisles.values()) a.forkliftWaiters.delete(fl.id);
    fl.waitingAisle = null; fl.holdWait = null;
    fl.routeGranted = false; fl.routeAisles = new Set(); fl.intentAisles = new Set(); fl.waitSince = null;
    this.traffic.clearWait(fl.id);
    if (others.length && this.retreatForklift(fl)) return;
    // Backed off again while retreating: the stand re-plans to the job stop, not to the retreat point.
    if (fl.retreat) { fl.routeTo = { ...fl.retreat.resume }; fl.retreat = null; }
    fl.backoffUntil = this.simTime + FORKLIFT_BACKOFF_SECONDS;
  }

  // Retreat of a forklift backed off in a cycle with another forklift: back along its own trail (the path points
  // it last reached, newest first) to the nearest one at least RETREAT_MIN_M away, else an older one, else home
  // by either trunk; the first of these options its route reservation grants is driven. On arrival it plans its
  // job route again from there (fl.retreat.resume). The other truck, the earlier waiter, keeps its place.
  retreatForklift(fl) {
    if (!fl.routeTo) return false;
    const trail = fl.trail || [];
    const opts = [];
    for (let k = trail.length - 1; k >= 0; k--) {
      if (Math.hypot(trail[k].x - fl.x, trail[k].z - fl.z) < RETREAT_MIN_M) continue;
      const back = trail.slice(k).reverse().filter((q) => Math.hypot(q.x - fl.x, q.z - fl.z) > 0.5);
      if (back.length) opts.push(back.map((q) => ({ x: q.x, z: q.z })));
    }
    const home = this.anchors.chargerSlots[fl.index % this.anchors.chargerSlots.length];
    if (Math.hypot(home.x - fl.x, home.z - fl.z) >= RETREAT_MIN_M) {
      for (const alt of [false, true]) opts.push(this.buildForkliftPath(fl.x, fl.z, home.x, home.z, alt));
    }
    if (!opts.length) return false;
    // A truck backed off again while retreating keeps the job stop it set out for, not the retreat point.
    fl.retreat = { resume: fl.retreat ? { ...fl.retreat.resume } : { x: fl.routeTo.x, z: fl.routeTo.z } };
    fl.path = opts[0]; fl.pathOptions = opts; fl.pathIdx = 0; fl.routeVia = null;
    const end = opts[0][opts[0].length - 1];
    fl.routeTo = { x: end.x, z: end.z };
    this.forkliftRetreats++;
    return true;
  }

  // A path point reached: remembered on the trail a retreat drives back along.
  reachPathPoint(fl) {
    const q = fl.path[fl.pathIdx];
    (fl.trail || (fl.trail = [])).push({ x: q.x, z: q.z });
    if (fl.trail.length > TRAIL_POINTS) fl.trail.shift();
    fl.pathIdx++;
  }

  driveForklift(fl, speed, dt, people) {
    const T = this.traffic;
    if (fl.backoffUntil) {
      if (this.simTime < fl.backoffUntil) {
        T.motion.stop(fl.id);
        fl.isBlocked = true;
        fl.blockedReason = "backing off (wait cycle)";
        this.syncForkliftLocks(fl);
        T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), [], 0));
        return false;
      }
      fl.backoffUntil = null;
      if (fl.routeTo) this.setForkliftRoute(fl, fl.routeTo.x, fl.routeTo.z);
    }
    // Phases whose arrival turns the body in place (lift faces the rack; home and charger face west).
    const finalPivot = !fl.retreat && (fl.phase === "to_drop" || fl.phase === "to_home" || fl.phase === "to_charger");
    if (!fl.routeGranted) {
      // The via corner of a redirect (setForkliftRoute) only spares a moving truck a turn at speed. Once it
      // has come to rest without a granted route it plans both trunks again from where it stands.
      const st = T.motion.states.get(fl.id);
      if (fl.routeVia && !fl.holdWait && (!st || Math.hypot(st.vx, st.vz) <= 0.05)) {
        const build = (alt) => this.buildForkliftPath(fl.x, fl.z, fl.routeTo.x, fl.routeTo.z, alt);
        fl.path = build(false); fl.pathOptions = [fl.path, build(true)]; fl.pathIdx = 0; fl.routeVia = null;
      }
      let blocker = null;
      const options = fl.pathOptions && fl.pathOptions.length ? fl.pathOptions : [fl.path];
      for (let i = 0; i < options.length; i++) {
        // Never reserve a route into an aisle another forklift is in or has a route through: neither could
        // leave past the other. A granted route claims the aisles it enters (fl.routeAisles).
        const enters = new Set(aislesAhead(T, fl.x, fl.z, worldHeading(fl), options[i], 0, Infinity).keys());
        let res = null;
        for (const o of this.forklifts) {
          if (o === fl) continue;
          for (const aid of enters) {
            if (o.lockedAisles.has(aid) || o.routeAisles.has(aid) || o.waitingAisle === aid) { res = { ok: false, blockedBy: o.id }; break; }
          }
          if (res) break;
          // Intent of a forklift standing in an aisle wait (step 2.5b-1): no route may END in an aisle the rest
          // of its path enters, or in the aisle it waits for (it could not leave past the waiter). A route that
          // only passes through is reserved whole against the waiter's hold and leaves. Between two waiting
          // forklifts the earlier waiter (waitSince, then index) ignores the later one's intent. Pickers and
          // forkliftBound never read it.
          if (o.intentAisles.size && !(fl.waitSince !== null && o.waitSince !== null &&
              (fl.waitSince < o.waitSince || (fl.waitSince === o.waitSince && fl.index < o.index)))) {
            const route = options[i], end = route[route.length - 1];
            const prev = route.length > 1 ? route[route.length - 2] : fl;
            if (end) for (const aid of aislesAt(T, end.x, end.z, Math.atan2(end.z - prev.z, end.x - prev.x))) {
              if (o.intentAisles.has(aid) || o.holdWait === aid) { res = { ok: false, blockedBy: o.id }; break; }
            }
            // Nor may it end where it would stand in the waiter's way: its end pose (footprint, and the turn in
            // place of a lift or a park) must keep clear of the waiter's whole remaining route, its own end
            // turn included. Aisle ids alone miss a stand in the next row whose turn discs overlap the waiter's
            // (study F0 seed 11035: FL1 lifted in L:16 beside FL2's drop pivot in L:15, then neither could move).
            if (!res && end) {
              const endStand = routeShape(end.x, end.z, Math.atan2(end.z - prev.z, end.x - prev.x), [], 0, finalPivot);
              const oPivot = !o.retreat && (o.phase === "to_drop" || o.phase === "to_home" || o.phase === "to_charger");
              if (shapesConflict(endStand, routeShape(o.x, o.z, worldHeading(o), o.path, o.pathIdx, oPivot))) res = { ok: false, blockedBy: o.id };
            }
          }
          if (res) break;
        }
        res = res || T.reserveVehicleRoute(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), options[i], 0, finalPivot));
        if (res.ok) {
          fl.path = options[i]; fl.pathIdx = 0; fl.routeGranted = true; fl.pathOptions = null; fl.routeAisles = enters; fl.routeVia = null;
          fl.intentAisles = new Set(); fl.waitSince = null;
          break;
        }
        blocker = blocker || res.blockedBy;
        const other = this.forklifts.find((f) => f.id === res.blockedBy);
        // A holder that is driving will clear: wait for the shorter route. One standing (parked, working, or
        // waiting itself) may not: try the other trunk.
        if (!other || other.routeGranted) break;
      }
      if (!fl.routeGranted) {
        // A forklift in an aisle wait has only the rest of its old path as an option. Refused by a forklift
        // that is standing (parked, working or waiting) it plans both trunks again from where it stands,
        // as the rest re-plan above does for a via corner, and tries both next tick.
        const holder = this.forklifts.find((f) => f.id === blocker);
        if (fl.holdWait && fl.routeTo && options.length === 1 && holder && !holder.routeGranted) {
          const build = (alt) => this.buildForkliftPath(fl.x, fl.z, fl.routeTo.x, fl.routeTo.z, alt);
          fl.pathOptions = [build(false), build(true)];
        }
        T.motion.stop(fl.id);
        // A forklift that shrank its hold in an aisle wait (fl.holdWait) stays that aisle's waiter.
        fl.waitingAisle = fl.holdWait || null;
        T.recordWait(fl.id, fl.x, fl.z, dt, blocker, `route reserved by ${blocker}`);
        fl.isBlocked = true;
        fl.blockedReason = `route reserved by ${blocker}`;
        this.syncForkliftLocks(fl);
        T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), fl.holdWait ? fl.holdPath : [], 0));
        return false;
      }
    }

    const ahead = aislesAhead(T, fl.x, fl.z, worldHeading(fl), fl.path, fl.pathIdx);
    let stopAt = Infinity, lockWait = null;
    fl.waitingAisle = null;
    for (const [aid, at] of [...ahead].sort((p, q) => p[1] - q[1])) {
      if (fl.lockedAisles.has(aid)) continue;
      const res = T.requestForkliftAisle(fl.id, aid, fl.x, fl.z, dt);
      if (res.allowed) { fl.lockedAisles.add(aid); continue; }
      stopAt = Math.max(0, at - STOP_SHORT);
      lockWait = res;
      fl.waitingAisle = aid;
      // Do not start a corridor crossing it cannot complete: if the body would still be in the aisle it is
      // in now when it stops short of the refused one, it waits where it is instead of straddling the
      // corridor with that aisle behind it.
      const cap = stopAt > 0.05 ? pointAlong(fl.x, fl.z, fl.path, fl.pathIdx, stopAt) : null;
      if (cap) {
        const prev = cap.idx > fl.pathIdx ? fl.path[cap.idx - 1] : fl;
        const q = fl.path[cap.idx];
        const behind = aislesAt(T, fl.x, fl.z, worldHeading(fl));
        for (const y of aislesAt(T, cap.x, cap.z, Math.atan2(q.z - prev.z, q.x - prev.x))) {
          if (y !== aid && behind.has(y)) { stopAt = 0; break; }
        }
      }
      break;
    }

    const x0 = fl.x, z0 = fl.z, h0 = fl.heading;
    fl.lastLimiter = null;
    if (stopAt > 0.05) {
      const cap = stopAt < Infinity ? pointAlong(fl.x, fl.z, fl.path, fl.pathIdx, stopAt) : null;
      while (fl.pathIdx < fl.path.length) {
        const capped = Boolean(cap && cap.idx === fl.pathIdx);
        const goal = capped ? cap : fl.path[fl.pathIdx];
        const distance = Math.hypot(goal.x - fl.x, goal.z - fl.z);
        if (distance > 0.10) {
          const junction = !capped && distance < 2.5 && fl.pathIdx < fl.path.length - 1;
          if (advanceVehicle(T, fl, goal, speed, dt, people, junction) && !capped) this.reachPathPoint(fl);
          break;
        }
        if (capped) break;
        this.reachPathPoint(fl);
      }
    } else {
      T.motion.stop(fl.id);
    }

    const moved = Math.hypot(fl.x - x0, fl.z - z0) > 1e-4 || fl.heading !== h0;
    if (lockWait) {
      fl.isBlocked = true;
      fl.blockedReason = lockWait.reason;
    } else if (!moved && fl.lastLimiter && fl.pathIdx < fl.path.length) {
      T.recordMotionWait(fl.id, fl.x, fl.z, dt, fl.lastLimiter, `yield to ${fl.lastLimiter}`);
      // Stopped by pickers for more than FORKLIFT_CLEAR_AFTER (whichever picker limits it now): the picker
      // that stops it is asked to clear its route.
      fl.yieldTime = (fl.yieldTime || 0) + dt;
      if (fl.yieldTime > FORKLIFT_CLEAR_AFTER && this.pickers.some((p) => p.id === fl.lastLimiter)) T.requestClear(fl.lastLimiter, fl.id);
      fl.isBlocked = true;
      fl.blockedReason = `yield to ${fl.lastLimiter}`;
    } else {
      T.clearWait(fl.id);
      fl.isBlocked = false;
      fl.blockedReason = "";
    }
    if (moved || lockWait) fl.yieldTime = 0;
    if (lockWait && !moved) {
      // Standing in an aisle wait (step 2.5a-3): hold only the footprint (at rest the braking envelope is
      // empty) and the stretch of path from it into the mouth of the aisle it waits for (fl.holdPath), release
      // the rest of the route reservation and the look-ahead locks, stay the aisle's waiter, and re-reserve
      // the rest of the path before moving on. No other forklift is granted a route through that hold, the
      // aisle the body is in, or the aisle it waits for.
      fl.holdWait = fl.waitingAisle;
      const mouth = pointAlong(fl.x, fl.z, fl.path, fl.pathIdx, ahead.get(fl.holdWait) || 0);
      fl.holdPath = mouth ? [...fl.path.slice(fl.pathIdx, mouth.idx), { x: mouth.x, z: mouth.z }] : [];
      fl.path = fl.path.slice(fl.pathIdx); fl.pathIdx = 0; fl.pathOptions = [fl.path];
      fl.routeGranted = false; fl.routeAisles = new Set();
      fl.intentAisles = new Set(aislesAhead(T, fl.x, fl.z, worldHeading(fl), fl.path, 0, Infinity).keys());
      if (fl.waitSince === null) fl.waitSince = this.simTime;
      this.syncForkliftLocks(fl);
      T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), fl.holdPath, 0));
      return false;
    }
    fl.holdWait = null;
    this.syncForkliftLocks(fl, ahead);
    const done = fl.pathIdx >= fl.path.length;
    if (done) { fl.routeGranted = false; fl.routeAisles = new Set(); }
    if (done && fl.retreat) {
      // Retreat point reached: plan the job route again from here; this is not the job's arrival.
      const r = fl.retreat;
      fl.retreat = null;
      this.setForkliftRoute(fl, r.resume.x, r.resume.z);
      T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), [], 0));
      return false;
    }
    else if (fl.routeAisles.size) {
      // The route claim shrinks with the route: an aisle the body has left and the rest of the path does not
      // re-enter is no longer claimed (aisle-exclusive dispatch and forkliftBound read routeAisles).
      const keep = aislesAhead(T, fl.x, fl.z, worldHeading(fl), fl.path, fl.pathIdx, Infinity);
      const body = aislesAt(T, fl.x, fl.z, worldHeading(fl));
      for (const aid of [...fl.routeAisles]) if (!keep.has(aid) && !body.has(aid)) fl.routeAisles.delete(aid);
    }
    // On arrival the caller turns the body this same tick: keep the turn disc until the next tick's hold.
    T.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), done ? [] : fl.path, fl.pathIdx, finalPivot));
    return done;
  }

  stepForklifts(dt) {
    const travelSpeed = this.config.forkliftTravelSpeed; // measured reach-truck travel speed (B-)
    const lowBatt = this.config.vehicleBatteryLowPct;
    const chargePerSec = this.config.vehicleChargeRatePerMin / 60;

    // Forklifts brake for the active pickers. Not for each other: two forklifts are kept apart by their
    // route reservations (rule 2, forkliftTraffic.js), whose shapes contain the moving body at every tick; the
    // pedestrian braking envelope (3.28 m ahead) would stop a granted route short of a truck it clears.
    const people = this.traffic.motion.snapshot(
      this.pickers.filter((p) => p.active).map(({ id, x, z }) => ({ id, x, z })),
    );
    // 1. Advance forklifts
    for (const fl of this.forklifts) {
      if (fl.phase === "charging") {
        fl.batteryPct = Math.min(95, fl.batteryPct + chargePerSec * dt);
        if (fl.batteryPct >= 95) {
          fl.active = false;
          fl.service = null;
          fl.phase = "idle";
          this.bus.logEvent({
            simTime: this.simTime,
            type: "vehicle.charging_completed",
            layer: "physical",
            entityType: "vehicle",
            entityId: fl.id,
            actorId: fl.id,
            detail: `${fl.id} charged to ${fl.batteryPct.toFixed(0)}% and returned to duty`,
          });
        }
        this.traffic.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), [], 0));
        continue;
      }

      if (!FORKLIFT_DRIVE.has(fl.phase) && fl.phase !== "lift") {
        // Parked (idle): hold the footprint and the lock of any aisle the body is in.
        this.syncForkliftLocks(fl);
        this.traffic.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), [], 0));
        continue;
      }

      // Drain battery while actively working (not on the way to the charger or home)
      if (fl.active && fl.phase !== "to_charger") this.drainBattery(fl, (this.config.vehicleDrainPctPerActiveHour / 3600) * dt);

      if (FORKLIFT_DRIVE.has(fl.phase)) {
        if (!this.driveForklift(fl, travelSpeed, dt, people)) continue;
        if (fl.phase === "to_charger") {
          fl.phase = "charging";
          this.turnForklift(fl, Math.PI);
          fl.liftY = 0.12;
          fl.chargingEvents++;
          this.bus.logEvent({
            simTime: this.simTime,
            type: "vehicle.charging_started",
            layer: "physical",
            entityType: "vehicle",
            entityId: fl.id,
            actorId: fl.id,
            detail: `${fl.id} docked at east charger (${fl.batteryPct.toFixed(0)}% -> 95%)`,
          });
        } else if (fl.phase === "to_home") {
          fl.phase = "idle";
          this.turnForklift(fl, Math.PI);
        } else if (fl.phase === "to_pickup") {
          fl.carrying = fl.service === "putaway" ? "pallet" : "case";
          if (fl.pallet) fl.pallet.status = "in_transit";
          fl.phase = "to_drop";
          fl.pickupAisleId = null;
          fl.elapsed = 0;
          this.setForkliftRoute(fl, fl.destX, fl.destZ);
        } else if (fl.phase === "to_drop") {
          fl.phase = "lift";
          fl.elapsed = 0;
          this.turnForklift(fl, fl.destFacing < 0 ? Math.PI / 2 : -Math.PI / 2);
        }
        continue;
      }

      if (fl.phase === "lift") {
        // Facing the rack; it turns back out on this spot, so it keeps its turn disc.
        this.traffic.setVehicleHold(fl.id, routeShape(fl.x, fl.z, worldHeading(fl), [], 0, true));
        fl.elapsed += dt;
        const t = Math.min(1, fl.elapsed / fl.duration);
        const liftPeak = fl.targetLiftY;
        fl.liftY = t < 0.55
          ? 0.12 + (liftPeak - 0.12) * Math.min(1, t / 0.45)
          : liftPeak - (liftPeak - 0.12) * Math.min(1, (t - 0.55) / 0.45);
        if (t < 1) continue;

        // Complete physical placement and update BOTH trueInventory & InformationLayer WMS!
        const syncedLocs = new Set();
        if (fl.service === "putaway" && fl.pallet) {
          const pal = fl.pallet;
          const cellsAndAdds = [];
          for (const item of pal.cells) {
            const c = item.cell;
            const prevRes = this.incomingReserved.get(c) || 0;
            this.incomingReserved.set(c, Math.max(0, prevRes - item.qty));
            const add = Math.min(item.qty, c.max - c.qty);
            if (add > 0) {
              if (add > this.stagingUnits) throw Error(`putaway of ${add} pairs with only ${this.stagingUnits} in staging`);
              this.stagingUnits -= add;
              c.qty += add;
              this.trueInventory.levels[c.loc.level - 1].qty += add;
              if (c.loc.level <= 2) this.trueInventory.kpi.receivedToFace += add;
              cellsAndAdds.push({ cell: c, add });
              syncedLocs.add(c.loc);
            }
            // If the cell had less room (incomingReserved should prevent it), the excess leaves staging into
            // the named receivingHold (logged) instead of being discarded.
            if (add < item.qty) {
              const excess = item.qty - add;
              if (excess > this.stagingUnits) throw Error(`putaway excess of ${excess} pairs with only ${this.stagingUnits} in staging`);
              this.stagingUnits -= excess;
              this.hold("receivingHold", { units: excess, skuKey: c.key, reason: `cell ${c.loc.id} had no room at putaway` });
            }
          }
          if (cellsAndAdds.length) {
            this.wms.cmdPutaway(fl, { cellsAndAdds, simTime: this.simTime });
          }
          pal.status = "done";
          this.putawaysCompleted++;
          this.dockToStockSum += Math.max(0, this.simTime - pal.arrivedAt);
          fl.putawaysDone++;
        } else if (fl.service === "replenish") {
          let movedAny = false;
          for (const task of fl.tasks) {
            const targets = task.targets && task.targets.length ? task.targets : [task.target];
            const beforeQtys = targets.map((x) => x.qty);
            const moved = replenish(this.trueInventory, task);
            if (moved > 0) {
              movedAny = true;
              const targetDeltas = targets.map((x, idx) => ({ target: x, pairs: x.qty - beforeQtys[idx] }));
              this.wms.cmdReplenishTransfer(fl, { source: task.source, targetDeltas, simTime: this.simTime });
              syncedLocs.add(task.source.loc);
              targets.forEach((x) => syncedLocs.add(x.loc));
            }
            if (needsReceipt(this.trueInventory, task.key)) this.pendingReceiptSkus.add(task.key);
          }
          if (movedAny) this.trueInventory.kpi.forkliftTrips++;
        }
        if (this.callbacks.onStockSync) for (const loc of syncedLocs) this.callbacks.onStockSync(loc);

        this.drainBattery(fl, this.config.vehicleDrainPctPerTrip);
        this.syncForkliftLocks(fl); // keeps the lock of the aisle it still stands in until it drives out
        fl.active = false;
        fl.service = null;
        fl.phase = "idle";
        fl.aisleId = null;
        fl.tasks = [];
        fl.pallet = null;
        fl.carrying = null;
        fl.liftY = 0.12;
        fl.tripsDone++;
      }
    }

    // 2. Assign work to idle forklifts (battery check -> urgent face put-away -> ready Staging put-away -> demand replenish)
    for (const fl of this.forklifts) {
      if (fl.active) continue;

      // Priority 0: Low battery -> supervisor instructs vehicle to go to east charger bay
      if (fl.batteryPct <= lowBatt) {
        const slot = this.anchors.chargerSlots[fl.index % this.anchors.chargerSlots.length];
        fl.active = true;
        fl.service = "charge";
        fl.phase = "to_charger";
        this.setForkliftRoute(fl, slot.x, slot.z);
        this.bus.sendMessage({
          simTime: this.simTime,
          fromActor: this.supervisor.id,
          toActor: fl.id,
          deviceId: this.supervisor.deviceId,
          channel: DEVICE_TYPES.VEHICLE_TERMINAL,
          type: "go_to_charger",
          subject: `${fl.id} battery low (${fl.batteryPct.toFixed(0)}%) — go to charger bay`,
        });
        continue;
      }

      // Priority A: call the inbound truck as soon as the receipt batch is ready, whether or not pickers are out.
      if (this.inboundTruck.state === "away" && !this.replenishQueue.length && this.pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE) {
        const chk = this.checkBetweenWaveReceipt();
        this.startInboundTruck([...this.pendingReceiptSkus], chk.urgentFace);
      }

      // Aisle-exclusive dispatch: no task whose pickup or drop aisle another forklift is in or is bound for.
      // A forklift cannot pass another inside an aisle, so two trucks working one aisle, or each bound for
      // the aisle the other stands in, could only wait for each other.
      const busy = this.forkliftBusyAisles(fl);
      const free = (x, z) => { const a = this.traffic.classify(x, z).aisleId; return !a || !busy.has(a); };
      // Nor a pickup whose stop meets another forklift's current hold (forkliftStopFree).
      const stopFree = (x, z) => this.forkliftStopFree(fl, x, z);
      const palletFree = (p) => free(p.x, p.z) && stopFree(p.x, p.z) && free(p.targetLoc.sx, this.T.z(p.targetLoc.aisleY));

      // Priority B: Urgent face-only put-away from Staging (interleaved first)
      const faceIdx = this.putawayQueue.findIndex((p) => p.isFaceOnly && palletFree(p));
      if (faceIdx >= 0) {
        const pal = this.putawayQueue.splice(faceIdx, 1)[0];
        this.assignPutaway(fl, pal);
        continue;
      }

      // Priority C: Ready Staging put-away to L3-4 reserve (interleave with replenish so Staging drains!)
      const hasUrgentReplenish = this.replenishQueue.some((t) => t.source.qty > 0 && t.target.qty === 0);
      const palIdx = this.putawayQueue.findIndex((p) => palletFree(p));
      if (palIdx >= 0 && (!hasUrgentReplenish || fl.index === 1)) {
        const pal = this.putawayQueue.splice(palIdx, 1)[0];
        this.assignPutaway(fl, pal);
        continue;
      }

      // Priority D: Real demand-driven aisle-batched replenishment trips
      if (!this.replenishQueue.length) continue;
      const batches = batchReplenishTasks(this.replenishQueue);
      const batchFree = (b) => free(b[0].source.loc.sx, this.T.z(b[0].source.loc.aisleY)) &&
        stopFree(b[0].source.loc.sx, this.T.z(b[0].source.loc.aisleY)) &&
        free(b[0].target.loc.sx, this.T.z(b[0].target.loc.aisleY));
      // A batch with an empty reserve source is taken only to call the truck for it (when the truck is free): it
      // goes to the front of the queue for after the receipt. If there is nothing to receive (its space is already
      // incoming), the forklift takes a stocked batch instead of choosing the same batch again every tick.
      const stocked = (b) => b.every((t) => t.source.qty > 0);
      const truckFree = this.inboundTruck.state === "away";
      let chosen = batches.find((b) => batchFree(b) && (truckFree || stocked(b)));
      if (chosen && !stocked(chosen)) {
        const chosenSet = new Set(chosen);
        this.replenishQueue = this.replenishQueue.filter((t) => !chosenSet.has(t));
        this.replenishQueue.unshift(...chosen);
        chosen.filter((t) => t.source.qty === 0).forEach((t) => this.pendingReceiptSkus.add(t.key));
        if (this.startInboundTruck([...this.pendingReceiptSkus], false)) continue;
        chosen = batches.find((b) => batchFree(b) && stocked(b));
      }
      if (!chosen) continue;

      const chosenSet = new Set(chosen);
      this.replenishQueue = this.replenishQueue.filter((t) => !chosenSet.has(t));

      const srcLoc = chosen[0].source.loc;
      this.dispatchForklift(fl, "replenish", chosen[0].target.loc, {
        tasks: chosen,
        liftY: Math.max(0.4, (srcLoc.base || 2.5)),
        pickupX: srcLoc.sx,
        pickupZ: this.T.z(srcLoc.aisleY),
        duration: 5.5 + (chosen.length - 1) * 1.8,
      });
    }

    // 3. A forklift with no work parks at its home bay (the charger slot it started from) instead of standing
    //    in the aisle of its last drop, where it would keep that aisle locked. New work redirects it at once.
    for (const fl of this.forklifts) {
      if (fl.active || fl.phase !== "idle") continue;
      const home = this.anchors.chargerSlots[fl.index % this.anchors.chargerSlots.length];
      if (Math.hypot(home.x - fl.x, home.z - fl.z) < 0.2) continue;
      fl.phase = "to_home";
      this.setForkliftRoute(fl, home.x, home.z);
    }
  }

  drainBattery(fl, pct) {
    const next = Math.max(5, fl.batteryPct - pct); // 5 % floor: BMS cut-off
    fl.energyUsedPct += fl.batteryPct - next;
    fl.batteryPct = next;
  }

  // Turn a forklift in place on arrival (charger, home, facing the rack). The motion kernel keeps its own
  // heading; it must turn too, or the next departure starts from the old heading.
  turnForklift(fl, heading) {
    fl.heading = heading;
    this.traffic.motion.state(fl.id).heading = -heading;
  }

  // A pickup stop (the truck turns there: PIVOT_R disc) is free for `fl` when it meets no other forklift's
  // current hold. The staging pallets are closer together than two trucks, and a truck sent next to one
  // standing there could only wait for it (CLASS-BASED 6P seeds 56 and 63, 8P seed 96).
  forkliftStopFree(fl, x, z) {
    const stop = [{ ax: x, az: z, bx: x, bz: z, r: PIVOT_R }];
    return !this.forklifts.some((o) => o !== fl && shapesConflict(stop, this.traffic.vehicleHolds.get(o.id) || []));
  }

  // Aisles other forklifts are in, or will pick up or drop in on their current task.
  forkliftBusyAisles(fl) {
    const busy = new Set();
    for (const o of this.forklifts) {
      if (o === fl) continue;
      for (const a of o.lockedAisles) busy.add(a);
      for (const a of o.routeAisles) busy.add(a);
      if (o.active && o.phase !== "to_charger" && o.phase !== "charging") {
        if (o.pickupAisleId) busy.add(o.pickupAisleId);
        if (o.aisleId) busy.add(o.aisleId);
      }
    }
    return busy;
  }

  // Send an idle forklift to pick up at (pickupX, pickupZ) and work at rack location `loc`.
  dispatchForklift(fl, service, loc, { tasks = [], pallet = null, liftY, pickupX, pickupZ, duration }) {
    const destZ = this.T.z(loc.aisleY);
    fl.active = true;
    fl.service = service;
    fl.phase = "to_pickup";
    fl.aisleId = this.traffic.classify(loc.sx, destZ).aisleId;
    fl.pickupAisleId = this.traffic.classify(pickupX, pickupZ).aisleId || null;
    fl.tasks = tasks;
    fl.pallet = pallet;
    fl.destX = loc.sx;
    fl.destZ = destZ;
    fl.destFacing = loc.facing || 1;
    fl.targetLiftY = liftY;
    this.setForkliftRoute(fl, pickupX, pickupZ);
    fl.elapsed = 0;
    fl.duration = duration;
  }

  assignPutaway(fl, pal) {
    const loc = pal.targetLoc;
    // Phase 7A empirical put-away handling elements (Task Interleaving, Zenodo 21469786):
    // pickup + RF scan + store for all levels, plus elevated rack lift & lower for L3-4 reserve.
    const c = this.config;
    const baseHandling = c.forkliftPickupPallet + c.forkliftRfScan + c.forkliftStorePallet;
    const highLift = pal.targetLevel >= 3 ? c.forkliftLiftTime + c.forkliftLowerTime : 0;
    this.dispatchForklift(fl, "putaway", loc, {
      pallet: pal,
      liftY: Math.max(0.45, loc.base || (pal.targetLevel >= 3 ? 2.55 : 0.45)),
      pickupX: pal.x,
      pickupZ: pal.z,
      duration: baseHandling + highLift,
    });
  }

  resequenceNextAisle(p, lockedAisleId, curX) {
    // Identify contiguous same-corridor U-turn blocks from p.step before returning to I/O.
    const blocks = [];
    let i = p.step;
    while (i < p.waypoints.length - 1) {
      const w = p.waypoints[i];
      const next = p.waypoints[i + 1];
      const nextCl = this.traffic.classify(next.x, next.z);
      if (w.stopIndex < 0 && next.stopIndex >= 0 && nextCl.kind === "aisle") {
        let j = i + 1;
        while (j < p.waypoints.length && p.waypoints[j].stopIndex >= 0) j++;
        if (j < p.waypoints.length) {
          const entryX = w.x, exitX = p.waypoints[j].x;
          blocks.push({
            entryIdx: i,
            exitIdx: j,
            aisleId: nextCl.aisleId,
            sameCorrUturn: Math.abs(entryX - curX) < 0.35 && Math.abs(exitX - curX) < 0.35,
          });
          i = j + 1;
          continue;
        }
      }
      i++;
    }
    if (blocks.length < 2) return false;
    const b1 = blocks[0];
    if (b1.aisleId !== lockedAisleId || !b1.sameCorrUturn) return false;
    // Check the next 1-2 same-corridor U-turn blocks for a free aisle (preserving contiguous stop order).
    let b2 = null;
    for (let bi = 1; bi < Math.min(blocks.length, 3); bi++) {
      const cand = blocks[bi];
      if (!cand.sameCorrUturn || cand.aisleId === b1.aisleId) break;
      const prevExit = blocks[bi - 1].exitIdx;
      let sameCorrBetween = true;
      for (let k = prevExit + 1; k < cand.entryIdx; k++) {
        if (p.waypoints[k].stopIndex >= 0 || Math.abs(p.waypoints[k].x - curX) >= 0.35) {
          sameCorrBetween = false;
          break;
        }
      }
      if (!sameCorrBetween) break;
      const aCand = this.traffic.aisles.get(cand.aisleId);
      const busy = aCand && (aCand.forklift || aCand.forkliftWaiters.size > 0 || aCand.pickers.size > 0 || aCand.pickerQueue.length > 0);
      if (!busy) {
        // Only swap adjacent block b2=blocks[1] directly to keep waypoint splicing exact and minimal.
        if (bi === 1) b2 = cand;
        break;
      }
    }
    if (!b2) return false;

    const slice1 = p.waypoints.slice(b1.entryIdx, b1.exitIdx + 1).map((pt) => ({ ...pt }));
    const slice2 = p.waypoints.slice(b2.entryIdx, b2.exitIdx + 1).map((pt) => ({ ...pt }));
    const stopIndices1 = slice1.filter((pt) => pt.stopIndex >= 0).map((pt) => pt.stopIndex);
    const stopIndices2 = slice2.filter((pt) => pt.stopIndex >= 0).map((pt) => pt.stopIndex);
    if (!stopIndices1.length || !stopIndices2.length) return false;
    const baseStopIdx = stopIndices1[0];
    // Ensure stop indices across b1..b2 are contiguous before swapping.
    const allOld = stopIndices1.concat(stopIndices2);
    for (let k = 0; k < allOld.length; k++) {
      if (allOld[k] !== baseStopIdx + k) return false;
    }

    const reorderedStops = stopIndices2.concat(stopIndices1).map((idx) => p.orderedStops[idx]);
    const reorderedTasks = p.stopTaskMap
      ? stopIndices2.concat(stopIndices1).map((idx) => p.stopTaskMap.get(idx))
      : null;
    for (let k = 0; k < reorderedStops.length; k++) {
      p.orderedStops[baseStopIdx + k] = reorderedStops[k];
      if (reorderedTasks) p.stopTaskMap.set(baseStopIdx + k, reorderedTasks[k]);
    }
    let cursor = baseStopIdx;
    for (const pt of slice2) if (pt.stopIndex >= 0) pt.stopIndex = cursor++;
    for (const pt of slice1) if (pt.stopIndex >= 0) pt.stopIndex = cursor++;

    p.waypoints.splice(b1.entryIdx, b2.exitIdx - b1.entryIdx + 1, ...slice2, ...slice1);
    p.resequencedCount = (p.resequencedCount || 0) + 1;
    p.routeVersion = (p.routeVersion || 0) + 1;
    this.routeDeviations++;
    return true;
  }

  // After an allowed step: a picker the motion kernel left standing (no move, no turn) because a peer capped
  // its speed records a motion wait naming that peer (TrafficGrid.recordMotionWait); time stays booked as
  // travel, as before, so the wait % KPI keeps its meaning. Otherwise its wait is cleared.
  noteMotionStop(p, m, dt) {
    const stood = Math.hypot(m.nx - p.x, m.nz - p.z) < 1e-4 && -m.heading === p.heading;
    if (stood && m.limiter) {
      this.traffic.recordMotionWait(p.id, p.x, p.z, dt, m.limiter, `yield to ${m.limiter}`);
      p.isBlocked = true;
      p.blockedReason = `yield to ${m.limiter}`;
    } else {
      // An in-aisle reversal (routeStep, push/pull coupling) stands while the body turns and re-grips: named for
      // the wait decomposition; not blocked, so the renderer keeps interpolating the turn; booked as travel.
      p.isBlocked = false;
      p.blockedReason = m.reversing ? "turning in aisle" : "";
    }
  }

  stepPickers(dt) {
    const nPickers = this.pickerLoopEnd();
    const motionStates = this.traffic.motion.states;
    const peerList = [];
    for (let i = 0; i < nPickers; i++) {
      const a = this.pickers[i];
      if (a.active && a.phase !== "setup" && a.phase !== "break" && a.phase !== "idle" && a.phase !== "off_shift") {
        const st = motionStates.get(a.id);
        let turning = false;
        if (st && st.ux !== undefined) {
          const diff = Math.atan2(st.uz, st.ux) - (st.heading ?? 0);
          turning = Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff))) > 0.25;
        }
        peerList.push({
          id: a.id, x: a.x, z: a.z, path: a.path,
          load: a.phase === "to_staging" ? 0 : (a.stopCursor > 0 ? 2 : 1),
          turning,
          offRoute: false,
        });
      }
    }
    // Every forklift is a peer, parked ones included (a stopped vehicle is still in the way).
    for (let i = 0; i < this.forklifts.length; i++) {
      const a = this.forklifts[i];
      peerList.push({ id: a.id, x: a.x, z: a.z, path: a.path, pathIdx: a.pathIdx, load: 2, turning: false, offRoute: false });
    }
    for (let i = 0; i < nPickers; i++) {
      const a = this.pickers[i];
      if (a.phase === "setup" || a.phase === "break" || a.phase === "idle") {
        peerList.push({ id: a.id, x: a.x, z: a.z, vx: 0, vz: 0, offRoute: true });
      }
    }
    const peers = this.traffic.motion.snapshot(peerList);

    for (let pi = 0; pi < nPickers; pi++) {
      const p = this.pickers[pi];
      p.prevX = p.x;
      p.prevZ = p.z;
      p.prevHeading = p.heading;
      p.prevStride = p.stride;
      if (p.phase === "break") {
        p.breakRemaining -= dt;
        this.timeSplit.breakTime += dt;
        if (p.breakRemaining <= 0) {
          const hasMore = this.pendingBatches.length > 0 ||
            (this.config.autoRelease && !this.stepping && this.waveCursor < this.waves.length);
          p.phase = hasMore ? "idle" : "off_shift";
          p.breakCount++;
          p.nextBreakAt = this.simTime + this.breakIntervalSec() - BREAK_SECONDS;
        }
        continue;
      }
      if (!p.active) continue;

      // Return-to-staging walk (after unload/cancel -> off_shift, idle, or break)
      if (p.phase === "to_staging") {
        if (p.returnStep >= p.returnWaypoints.length) {
          this.traffic.motion.stop(p.id);
          this.traffic.releaseAgent(p.id);
          const spot = this.traffic.stagingSpot(p.index);
          p.heading = spot.heading;
          p.prevHeading = spot.heading;
          p.active = false;
          p.isBlocked = false;
          p.blockedReason = "";
          if (p.postReturnPhase === "break") {
            p.phase = "break";
            p.breakRemaining = BREAK_SECONDS;
          } else {
            const hasMore = this.pendingBatches.length > 0 ||
              (this.config.autoRelease && !this.stepping && this.waveCursor < this.waves.length);
            p.phase = hasMore ? "idle" : "off_shift";
          }
          continue;
        }
        const rwp = p.returnWaypoints[p.returnStep];
        const rdist = Math.hypot(rwp.x - p.x, rwp.z - p.z);
        const returnSpeed = (this.config.walkSpeedTrolley || WALK_SPEED) * p.walkFactor;
        const m = this.traffic.walk(p.id, p.x, p.z, rwp, peers, dt, returnSpeed, false, p.returnWaypoints, p.returnStep, { load: 0 });
        if (m.yielding) {
          // Stepping aside for a forklift (routeStep refuge): a named wait, as on the way out.
          const moved = Math.hypot(m.nx - p.x, m.nz - p.z);
          p.x = m.nx; p.z = m.nz; p.heading = -m.heading;
          p.stride += moved; p.walkedDistance += moved;
          p.isBlocked = moved < 1e-5;
          p.blockedReason = this.traffic.waitState.get(p.id).reason;
          this.timeSplit.wait += dt;
          continue;
        }
        const stepRes = this.traffic.tryStepPicker(p.id, p.x, p.z, m.nx, m.nz, null, 0, dt, { hasTrolley: false });
        if (!stepRes.allowed) {
          this.traffic.motion.rejectStep(p.id);
          p.isBlocked = true;
          p.blockedReason = stepRes.reason || "waiting";
          this.timeSplit.wait += dt;
          continue;
        }
        this.noteMotionStop(p, m, dt);
        this.timeSplit.travel += dt;
        p.heading = -m.heading;
        const moved = Math.hypot(m.nx - p.x, m.nz - p.z);
        if (moved > 1e-5) {
          p.stride += moved;
          p.walkedDistance += moved;
        }
        p.x = m.nx;
        p.z = m.nz;
        const isLast = p.returnStep >= p.returnWaypoints.length - 1;
        const tol = isLast ? 0.14 : 0.45;
        const passed = !isLast && rdist < 0.75 &&
          ((rwp.x - p.prevX) * (rwp.x - p.x) + (rwp.z - p.prevZ) * (rwp.z - p.z)) <= 0;
        if (Math.hypot(rwp.x - p.x, rwp.z - p.z) <= tol || passed || m.travel >= rdist - 1e-5) {
          p.returnStep++;
        }
        continue;
      }

      p.actualDuration += dt;

      // 0. Wave setup phase at I/O
      if (p.phase === "setup") {
        p.elapsed += dt;
        this.timeSplit.setup += dt;
        this.traffic.ensureStats(p.id).pickTime += dt;
        if (p.elapsed >= p.setupDuration) {
          p.phase = "travel";
          p.elapsed = 0;
        }
        continue;
      }

      // 1. Shelf pick transfer (Search + Touch/Reach + Scan/Confirm)
      if (p.phase === "transfer") {
        this.traffic.holdForPick(p.id, p.x, p.z, dt);
        p.isBlocked = false;
        p.blockedReason = "";
        p.stalledSeconds = 0;
        // Order within one pick: search the bin, then any interruption (re-search, size check),
        // then reach + grab (touch), then scan/confirm; a wrong-scan retry extends the end.
        p.elapsed += dt;
        const c = p.pickComponents;
        const lookEnd = c.search + (c.interruption || 0);
        if (p.elapsed <= c.search) this.timeSplit.search += dt;
        else if (p.elapsed <= lookEnd) this.timeSplit.other += dt;
        else if (p.elapsed <= lookEnd + c.touch + c.scan) this.timeSplit.pick += dt;
        else this.timeSplit.other += dt;

        const stop = p.orderedStops[p.stopCursor];
        if (!p.pickedCurrent && p.elapsed >= lookEnd + 0.5 * c.touch) {
          p.pickedCurrent = true;
          if (this.callbacks.onPickerGrab) this.callbacks.onPickerGrab(p, stop);
        }
        if (p.elapsed < p.pickDuration) continue;

        const taskId = p.stopTaskMap ? p.stopTaskMap.get(p.stopCursor) : null;

        // Seeded wrong-item scan retry delay (400 error on handheld)
        if (!p.retryPending && this.config.enabled && p.activeChannel !== DEVICE_TYPES.PAPER_LIST && this.streams.get("pick.wrongScan", p.id)() < (this.config.wrongScanProb || 0)) {
          const scanRes = this.wms.cmdScan(p, { expectedSku: stop.cell.key, forceWrong: true, simTime: this.simTime });
          p.retryPending = true;
          p.pickDuration += scanRes.retryDelay;
          continue;
        }
        p.retryPending = false;
        p.pickedCurrent = false;

        this.releaseReservation(stop.cell);
        const remDemand = skuDemandAhead(this.waves, this.skus, this.waveCursor, 1).get(stop.cell.key) || 0;
        const qtyBeforePick = stop.cell.qty;
        const job = pick(this.trueInventory, stop.cell, {
          key: stop.cell.key,
          knownDemand: remDemand,
          pendingReplenishKeys: this.pendingReplenishKeys(),
        });
        if (this.callbacks.onStockSync) this.callbacks.onStockSync(stop.cell.loc);

        if (job) this.enqueueReplenishment(job);
        if (isFaceOnly(this.trueInventory, stop.cell.key) && needsReceipt(this.trueInventory, stop.cell.key, remDemand)) {
          this.pendingReceiptSkus.add(stop.cell.key);
        }

        // Physical vs Information layer realistic exceptions
        const unrecorded = this.config.enabled && this.streams.get("pick.unrecordedMove", p.id)() < (this.config.unrecordedMoveProb || 0);
        if (unrecorded) {
          // Physical box moved without RF scan -> creates system vs true stock drift until cycle count;
          // resolve pick task as SHORT (0 found) so batch completion satisfies Sentry's no-PENDING rule.
          this.wms.noteUnrecordedPhysicalMove(p, stop.cell, -1, this.simTime, `Picked ${stop.cell.key} without RF scan`);
          if (taskId) {
            this.wms.cmdReportShort(p, this.supervisor, {
              taskId,
              qtyFound: 0,
              cell: stop.cell,
              skuKey: stop.cell.key,
              simTime: this.simTime,
            });
          }
        } else {
          this.wms.cmdScan(p, { expectedSku: stop.cell.key, forceWrong: false, simTime: this.simTime });
          const delayed = this.config.enabled && (p.activeChannel === DEVICE_TYPES.PAPER_LIST || this.streams.get("pick.batchConfirm", p.id)() < (this.config.batchConfirmProb || 0));
          this.wms.cmdConfirmPick(p, { taskId, qty: 1, cell: stop.cell, simTime: this.simTime, delayed });
        }

        if (this.config.enabled && this.streams.get("pick.damage", p.id)() < (this.config.damageProb || 0)) {
          this.wms.cmdDamageAdjustment(p, this.supervisor, stop.cell, this.simTime);
        }
        if (this.config.enabled && this.streams.get("pick.misPick", p.id)() < (this.config.misPickProb || 0)) {
          const so = this.wms.salesOrders.get(String(stop.orderId));
          if (so) so.misPicked = true;
        }

        const peek = p.allocator.peekSlotFor(stop.orderId);
        const placed = p.allocator.placeBox(stop.orderId, "#b5875a", peek.compartmentIndex);
        // One tote box = one pair. It carries its order, pick time, source cell and task so a batch cancel
        // can put it back and the ledger can age it. If pick() removed nothing (empty cell -> shortage),
        // the box is still placed: that pair is created from nothing (source phantomPickOnEmptyCell).
        const box = placed.tote.boxes[placed.slotInTote];
        box.pickedAt = this.simTime;
        box.cell = stop.cell;
        box.taskId = taskId;
        if (stop.cell.qty === qtyBeforePick) {
          box.phantom = true;
          this.unitFlow.sources.phantomPickOnEmptyCell++;
        }
        this.aboardAdd(stop.orderId, 1);
        p.pickedCells.push(stop.cell);
        if (p.tracker) p.tracker.pickedLines++;
        if (this.callbacks.onPickerPickComplete) this.callbacks.onPickerPickComplete(p, stop, peek.compartmentIndex);
        p.stopCursor++;
        p.step++;

        // Rare mid-wave batch cancel/revert: the totes are cleared now (pairs back to the racks) and the
        // batch's lines are re-queued for the same wave tracker (see cancelPickTrip).
        if (this.config.enabled && p.stopCursor === 2 && p.orderedStops.length > 4 && this.streams.get("pick.batchCancel", p.id)() < (this.config.batchCancelProb || 0)) {
          this.cancelPickTrip(p);
          this.traffic.releaseAgent(p.id);
          this.trolleysInUse = Math.max(0, this.trolleysInUse - 1);
          const hasMore = this.pendingBatches.length > 0 ||
            (this.config.autoRelease && !this.stepping && this.waveCursor < this.waves.length);
          const curAisle = this.traffic.classify(p.x, p.z);
          const ret = this.traffic.stagingReturnWaypoints(p.index, this.io.x, curAisle.aisleId ? curAisle.cz : p.z);
          if (curAisle.aisleId) ret.unshift({ x: this.io.x, z: curAisle.cz, stopIndex: -1 });
          p.postReturnPhase = hasMore ? "idle" : "off_shift";
          p.returnWaypoints = ret;
          p.returnStep = 0;
          p.phase = "to_staging";
          p.active = true;
          if (this.callbacks.onPickerWaveComplete) this.callbacks.onPickerWaveComplete(p, { ideal: p.idealDuration, actual: p.actualDuration, cancelled: true });
          continue;
        }

        p.phase = "travel";
        continue;
      }

      // 2. Waiting in packing unload queue
      if (p.phase === "queue_unload") {
        const qIdx = this.traffic.queueIndex("packing", p.id);
        const drop = this.traffic.packingQueueSpot(Math.max(0, qIdx));
        if (Math.hypot(drop.x-p.x, drop.z-p.z) > .08) {
          const m = this.traffic.walk(p.id, p.x, p.z, drop, peers, dt, WALK_SPEED, true);
          this.noteMotionStop(p, m, dt);
          p.x = m.nx;
          p.z = m.nz;
          p.heading = -m.heading;
          p.stride += m.travel;
          p.walkedDistance += m.travel;
          this.timeSplit.travel += dt;
          continue;
        }
        this.traffic.motion.stop(p.id);
        if (drop.isActiveSlot) {
          p.heading = -Math.PI / 2;
          this.traffic.clearWait(p.id);
          p.isBlocked = false;
          p.blockedReason = "";
          p.phase = "unload";
          p.elapsed = 0;
          p.unloadDuration = Math.max(6.0, Math.max(1, p.allocator.orderOrder.length) * (this.config.unloadPerTote || 6.5));
          p.stalledSeconds = 0;
        } else {
          const blocker = this.traffic.queues.get("packing")?.[0] || "packing";
          this.traffic.recordWait(p.id, p.x, p.z, dt, blocker, "packing queue");
          p.isBlocked = true;
          p.blockedReason = "packing queue";
          p.stalledSeconds += dt;
        }
        continue;
      }

      // 3. Unload tote-by-tote into Multi-Packer queues + complete batch in WMS
      if (p.phase === "unload") {
        p.isBlocked = false;
        p.blockedReason = "";
        p.stalledSeconds = 0;
        p.elapsed += dt;
        this.timeSplit.other += dt;
        this.traffic.ensureStats(p.id).pickTime += dt;
        const dur = p.unloadDuration || 8.0;
        if (p.elapsed < dur) continue;

        let box;
        while ((box = p.allocator.popNextBoxByOrder())) {
          this.aboardAdd(box.orderId, -1);
          this.enqueuePackingBox(box.orderId);
          this.totalUnloadedBoxes++;
          if (this.callbacks.onPickerUnloadBox) this.callbacks.onPickerUnloadBox(p, box.orderId);
        }
        this.wms.cmdCompleteBatch(p, p.batchId, this.simTime);
        this.traffic.releaseAgent(p.id);
        this.trolleysInUse = Math.max(0, this.trolleysInUse - 1);
        this.completedTrips++;
        this.lastProgressTime = this.simTime;
        this.totalIdealTime += p.idealDuration;
        this.totalActualTime += p.actualDuration;

        if (p.tracker) {
          p.tracker.idealTime += p.idealDuration;
          p.tracker.actualTime += p.actualDuration;
          this.finishWaveTrip(p.tracker);
        }

        const needBreak = this.config.humanVariance && this.simTime >= p.nextBreakAt;
        const hasMoreWork = this.pendingBatches.length > 0 ||
          (this.config.autoRelease && !this.stepping && this.waveCursor < this.waves.length);
        p.postReturnPhase = needBreak ? "break" : (hasMoreWork ? "idle" : "off_shift");
        p.returnWaypoints = this.traffic.stagingReturnWaypoints(p.index, p.x, p.z);
        p.returnStep = 0;
        p.phase = "to_staging";
        p.elapsed = 0;
        p.active = true;
        if (this.callbacks.onPickerWaveComplete) this.callbacks.onPickerWaveComplete(p, { ideal: p.idealDuration, actual: p.actualDuration });
        continue;
      }

      // 4. Walking along support graph with TrafficGrid reservations & open-area free movement
      if (p.step >= p.waypoints.length) {
        this.traffic.releaseAisleCells(p.id);
        this.traffic.enqueueShared("packing", p.id);
        p.phase = "queue_unload";
        p.elapsed = 0;
        continue;
      }

      let wp = p.waypoints[p.step];
      const curCell = this.traffic.classify(p.x, p.z);
      const baseSpeed = (this.config.walkSpeedTrolley || WALK_SPEED) * p.walkFactor;
      let effectiveSpeed = baseSpeed;

      // Look ahead for a locked or long-dwell aisle: re-sequence if another same-corridor aisle is free, or ease down early.
      if (curCell.kind === "corridor" && p.step < p.waypoints.length - 1) {
        const wpCell = this.traffic.classify(wp.x, wp.z);
        const nxt = p.waypoints[p.step + 1];
        const nxtCell = nxt ? this.traffic.classify(nxt.x, nxt.z) : null;
        const targetAisleId = wpCell.aisleId || (nxtCell && nxtCell.aisleId) || null;
        if (targetAisleId) {
          const aisle = this.traffic.aisles.get(targetAisleId);
          const nextPt = wpCell.aisleId ? wp : nxt;
          const entryDir = Math.sign(nextPt.x - p.x);
          let longPickAhead = false;
          if (aisle && aisle.pickers.size > 0 && !aisle.pickers.has(p.id)) {
            for (let oi = 0; oi < nPickers; oi++) {
              const other = this.pickers[oi];
              if (aisle.pickers.has(other.id) && other.phase === "transfer" && (other.pickDuration - other.elapsed) > 15) {
                longPickAhead = true;
                break;
              }
            }
          }
          const locked = aisle && (aisle.forklift || aisle.forkliftWaiters.size > 0 ||
            (aisle.pickers.size > 0 && !aisle.pickers.has(p.id) && (aisle.mode === "uturn" || aisle.dir !== entryDir)));
          if (locked || longPickAhead) {
            const curCorrX = this.nearestCorridorX(p.x);
            if (this.config.enabled && !this.dispatchFlags().freezePlan && !p.resequencedCount && this.resequenceNextAisle(p, targetAisleId, curCorrX)) {
              wp = p.waypoints[p.step];
            } else if (locked) {
              const mouthDist = Math.hypot(wp.x - p.x, wp.z - p.z);
              if (mouthDist < 2.5) {
                effectiveSpeed = baseSpeed * Math.max(0.70, Math.min(1, mouthDist / 2.5));
              }
            }
          }
        }
      }

      const dx = wp.x - p.x;
      const dz = wp.z - p.z;
      const dist = Math.hypot(dx, dz);
      const stSelf = motionStates.get(p.id);
      let selfTurning = false;
      if (stSelf && stSelf.ux !== undefined) {
        const diff = Math.atan2(stSelf.uz, stSelf.ux) - (stSelf.heading ?? 0);
        selfTurning = Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff))) > 0.25;
      }
      const walked = this.traffic.walk(
        p.id, p.x, p.z, wp, peers, dt, effectiveSpeed, false, p.waypoints, p.step,
        { load: p.stopCursor > 0 ? 2 : 1, turning: selfTurning }
      );
      const { nx, nz, travel, heading, yielding, stoppedBehind } = walked;
      p.park = this.traffic.motion.state(p.id).park;
      p.heading = -heading;
      if (yielding) {
        p.x = nx;
        p.z = nz;
        p.stride += travel;
        p.walkedDistance += travel;
        p.isBlocked = travel < 1e-5;
        p.blockedReason = this.traffic.waitState.get(p.id).reason;
        this.timeSplit.wait += dt;
        continue;
      }

      if (stoppedBehind && travel < 0.02) {
        this.traffic.motion.rejectStep(p.id);
        this.traffic.recordWait(p.id, p.x, p.z, dt, stoppedBehind, `queued behind ${stoppedBehind}`);
        p.isBlocked = true;
        p.blockedReason = `queued behind ${stoppedBehind}`;
        p.stalledSeconds += dt;
        this.timeSplit.wait += dt;
        if (p.stalledSeconds > this.maxStall) this.maxStall = p.stalledSeconds;
        continue;
      }

      const stepRes = this.traffic.tryStepPicker(p.id, p.x, p.z, nx, nz, p.waypoints, p.step, dt);
      if (!stepRes.allowed) {
        this.traffic.motion.rejectStep(p.id);
        p.isBlocked = true;
        p.blockedReason = stepRes.reason || "waiting";
        p.stalledSeconds += dt;
        this.timeSplit.wait += dt;
        if (p.stalledSeconds > this.maxStall) this.maxStall = p.stalledSeconds;
        continue;
      }

      this.noteMotionStop(p, walked, dt);
      p.stalledSeconds = 0;
      this.timeSplit.travel += dt;
      const moved = Math.hypot(nx - p.x, nz - p.z);
      if (moved > 1e-5) {
        p.stride += moved;
        p.walkedDistance += moved;
      }
      const prevKind = curCell.kind;
      p.x = nx;
      p.z = nz;
      if (prevKind === "aisle" && stepRes.cell && stepRes.cell.kind !== "aisle" && p.activeChannel !== DEVICE_TYPES.PAPER_LIST) {
        this.wms.flushDelayedConfirmations(p, this.simTime);
      }

      const nextWp = p.waypoints[p.step + 1];
      const nextIsAisle = Boolean(nextWp && this.traffic.classify(nextWp.x, nextWp.z).kind === "aisle");
      const isCorner = wp.stopIndex < 0 && p.step < p.waypoints.length - 1 && curCell.kind !== "aisle" && !nextIsAisle;
      const isPassThrough = wp.stopIndex < 0 && p.step < p.waypoints.length - 1;
      const arriveTol = isCorner
        ? (0.85 + Math.abs(this.traffic.laneBiasFor(p.id)) * 0.45)
        : isPassThrough ? 0.30 : 0.14;
      const passedMid = isPassThrough && Math.hypot(wp.x - p.x, wp.z - p.z) < 0.65 &&
        ((wp.x - p.prevX) * (wp.x - p.x) + (wp.z - p.prevZ) * (wp.z - p.z)) <= 0;
      if (Math.hypot(wp.x - p.x, wp.z - p.z) <= arriveTol || passedMid || travel >= dist - 1e-5) {
        if (wp.stopIndex >= 0) {
          const stop = p.orderedStops[wp.stopIndex];
          if (p.tripLog) p.tripLog.picks.push({ stopIndex: wp.stopIndex, taskKey: stop.taskKey, locId: stop.loc.id, standX: wp.x, standZ: wp.z, cellX: stop.slot.x, cellZ: stop.aisleZ, t: this.simTime });
          // Keyed by picker AND pick task (event draws). D1: interruptions get their own stream in isolated
          // mode; legacy keeps them on the pick stream.
          const interruptionRng = this.streams.mode === "legacy" ? null : this.streams.event("pick.interruption", p.id, stop.taskKey);
          const comp = samplePickComponents(this.streams.event("pick.time", p.id, stop.taskKey), stop.slot.y, this.config, p.pickFactor, interruptionRng);
          p.pickComponents = comp;
          p.pickDuration = comp.total;
          p.phase = "transfer";
          p.elapsed = 0;
          p.pickedCurrent = false;
          p.retryPending = false;
        } else {
          p.step++;
        }
      }
    }
  }

  enqueuePackingBox(orderId) {
    const id = String(orderId || "ORD");
    const ch = this.orderChannelOf(id);
    const pk = this.packing;
    const map = ch === "ecom" ? pk.ecomQueues : pk.b2bQueues;
    const arr = ch === "ecom" ? pk.ecomOrder : pk.b2bOrder;
    let rec = map.get(id);
    if (!rec) {
      rec = { orderId: id, count: 0, channel: ch, since: this.simTime }; // since: ledger dwell only
      map.set(id, rec);
      arr.push(id);
    }
    rec.count++;
  }

  // `st` is the station that takes the job; its pack time draws from that station's stream (D7).
  pullNextPackingJob(channel, st) {
    const pk = this.packing;
    const map = channel === "ecom" ? pk.ecomQueues : pk.b2bQueues;
    const arr = channel === "ecom" ? pk.ecomOrder : pk.b2bOrder;
    for (let i = 0; i < arr.length; i++) {
      const id = arr[i];
      const rec = map.get(id);
      if (!rec || rec.count <= 0) {
        map.delete(id);
        arr.splice(i, 1);
        i--;
        continue;
      }
      // Consolidation: an order's pairs wait here until the order is resolved (SO PICKED: every line of
      // every wave picked or short) and none of its pairs is still aboard a trolley. Only then is it packed.
      const so = this.wms.salesOrders.get(id);
      const aboard = this.orderAboard.get(id) || 0;
      const ready = Boolean(so) && so.status === SO_STATUS.PICKED && aboard === 0;
      if (!ready) {
        let reason = null;
        if (!so) reason = "no sales order";
        else if (so.status === SO_STATUS.OPEN) {
          // Resolved with no recorded pick (every line unrecorded or short) but pairs physically here.
          if (aboard === 0 && so.pickedQty === 0 && this.wms.isOrderResolved(so)) reason = "no recorded pick";
        } else if (so.status !== SO_STATUS.PICKED) reason = `SO is ${so.status}`;
        if (reason) {
          this.hold("exceptionHold", { units: rec.count, orderId: id, reason: `pack queue: ${reason}` });
          map.delete(id);
          arr.splice(i, 1);
          i--;
        }
        continue;
      }
      const take = Math.min(channel === "ecom" ? 3 : SMALL_PER_LARGE, rec.count);
      rec.count -= take;
      if (rec.count <= 0) {
        map.delete(id);
        arr.splice(i, 1);
      }

      const rework = Boolean(so && so.misPicked);
      const packRng = this.streams.get("pack.time", st.id);
      const duration = rework
        ? sampleTriangular(packRng, 120, this.config.packTimeRework, 180)
        : (channel === "ecom"
          ? sampleTriangular(packRng, 45, this.config.packTimeSimple, 90)
          : sampleTriangular(packRng, 40, 58, 82) + take * 4.5);
      return { orderId: id, channel, count: take, elapsed: 0, duration, rework, since: this.simTime };
    }
    return null;
  }

  stepPacking(dt) {
    const pk = this.packing;
    const sup = pk.supplies;

    // Consumable supply replenishment from Pallet & Carton Storage
    if (sup.refillTimer > 0) {
      sup.refillTimer -= dt;
      if (sup.refillTimer <= 0) {
        sup.cartons += 100;
        sup.pallets += 16;
        sup.filmRolls += 8;
        sup.refills++;
        this.bus.logEvent({
          simTime: this.simTime,
          type: "supplies.refilled",
          layer: "physical",
          entityType: "supplies",
          entityId: "PACK-MAT",
          actorId: "SUP1",
          detail: `Refilled packing consumables (+100 ctns, +16 pallets, +8 film rolls)`,
        });
      }
    } else if (sup.cartons <= 20 || sup.pallets <= 4 || sup.filmRolls <= 2) {
      sup.refillTimer = 24.0;
    }

    // Advance all active packing stations (2 types: E-com parcel vs B2B store carton)
    for (const st of this.packStations) {
      if (!st.enabled) continue;

      if (!st.activeJob) {
        if (sup.cartons <= 0) continue; // wait for carton/mailer supply refill
        let job = null;
        if (st.stationType === "mixed") {
          job = this.pullNextPackingJob("ecom", st) || this.pullNextPackingJob("b2b", st);
        } else {
          const targetCh = st.reassignedTo || st.stationType;
          job = this.pullNextPackingJob(targetCh, st);
          // A channel with no station of its own (e.g. after a mid-run orderProfile switch) is drained by
          // any idle enabled station, so its queued pairs are not stranded.
          const otherCh = targetCh === "ecom" ? "b2b" : "ecom";
          if (!job && !this.channelHasStation(otherCh)) job = this.pullNextPackingJob(otherCh, st);
        }
        if (job) {
          st.activeJob = job;
          sup.cartons = Math.max(0, sup.cartons - 1);
        }
        continue;
      }

      st.busyTime += dt;
      st.activeJob.elapsed += dt;
      if (st.activeJob.elapsed < st.activeJob.duration) continue;

      const job = st.activeJob;
      st.activeJob = null;
      st.idleSince = this.simTime;
      st.ordersPacked++;
      st.unitsPacked += job.count;
      pk.cartonsPacked++;
      if (job.channel === "ecom") pk.ecomPacked++;
      else pk.b2bPacked++;

      const so = this.wms.salesOrders.get(job.orderId);
      const misPicked = Boolean(so && so.misPicked);
      if (so) so.misPicked = false;
      // The physical side decides the final carton: no pairs of the order left in consolidation and no
      // other station still cartonising it (stations of one order may work in parallel).
      const final = !pk.ecomQueues.has(job.orderId) && !pk.b2bQueues.has(job.orderId) &&
        !this.packStations.some((o) => o.activeJob && o.activeJob.orderId === job.orderId);
      const verify = this.wms.cmdPackVerify(st, this.supervisor, {
        soId: job.orderId,
        count: job.count,
        misPicked,
        simTime: this.simTime,
        final,
      });

      const carton = { id: `CTN-${++this.handlingSeq}`, orderId: job.orderId, channel: job.channel, units: job.count, packedAt: this.simTime, station: st.id };
      if (!verify.ok) {
        // A carton the WMS refuses is stopped at the station: it is never loaded.
        this.hold("exceptionHold", { units: carton.units, orderId: carton.orderId, cartonId: carton.id, reason: `pack-verify refused (${verify.code})` });
        continue;
      }
      // Route the packed parcel/carton to its omnichannel outbound bay (A, B, or C overflow)
      this.orderCartonsOpen.set(carton.orderId, (this.orderCartonsOpen.get(carton.orderId) || 0) + 1);
      this.sortToOutbound(carton);
    }
  }

  sortToOutbound(carton) {
    const ob = this.outbound;
    const cageCap = this.config.parcelCageCapacity;

    if (carton.channel === "ecom") {
      // Bay A: Parcel roll cages (overflow to Bay C when >=2 full cages already staged)
      if (ob.bayA.cagesReady >= 2) {
        this.overflowToBayC(carton);
        return;
      }
      if (ob.bayA.truck.state === "departing") ob.rolledOverCartons++;
      ob.bayA.cartonsTotal++;
      this.addCarton(ob.bayA.openCage, carton);
      if (ob.bayA.parcelsInCage >= cageCap) {
        ob.bayA.openCage.enteredAt = this.simTime; // stage entry time of the ready cage
        ob.bayA.readyCages.push(ob.bayA.openCage);
        ob.bayA.openCage = this.newContainer("CAGE");
      }
    } else {
      // Bay B: B2B store cartons -> pallet build (overflow to Bay C when >=2 wrapped pallets waiting)
      if (ob.bayB.wrappedPalletsReady >= 2) {
        this.overflowToBayC(carton);
        return;
      }
      if (ob.bayB.truck.state === "departing") ob.rolledOverCartons++;
      ob.bayB.cartonsTotal++;
      this.addCarton(ob.bayB.openPallet, carton);
      if (ob.bayB.cartonsOnPallet >= CARTONS_PER_PALLET && !ob.bayB.wrapping) {
        ob.bayB.wrapping = true;
        ob.bayB.wrapTimer = this.sampleWrapTime(1);
      }
    }
  }

  overflowToBayC(carton) {
    const c = this.outbound.bayC;
    c.cartonsTotal++;
    this.addCarton(c.lot, carton);
  }

  // Outbound carrier truck lifecycle shared by Bays A/B/C: away -> docking -> loading -> departing -> away.
  callTruck(tr) {
    tr.state = "docking";
    tr.elapsed = 0;
    tr.x = this.bounds.east + 15;
    tr.late = this.config.enabled && this.streams.get("outbound.truckLate", tr.id)() < 0.15;
    tr.trip = (tr.trip || 0) + 1;
    tr.load = { truckId: tr.id, trip: tr.trip, containers: [], enteredAt: null };
  }

  dockTruck(tr, dockX, dt) {
    tr.elapsed += dt;
    if (driveDock(this.traffic, tr, dockX, 2.4, dt)) { tr.state = "loading"; tr.elapsed = 0; }
  }

  releaseTruck(bay) {
    bay.truck.state = "departing";
    bay.truck.elapsed = 0;
    // Carrier cut-offs run on a fixed schedule. An early departure (full cage, wrapped pallet) keeps the
    // next cut-off; one at or after it moves to the next scheduled cut-off after now. (Pushing it one
    // interval per departure ran it hours ahead, so a partial cage/pallet waited until it filled.)
    if (this.simTime >= bay.nextPickupAt) {
      bay.nextPickupAt += bay.pickupInterval * (Math.floor((this.simTime - bay.nextPickupAt) / bay.pickupInterval) + 1);
    }
  }

  departTruck(tr, exitX, speed, dt) {
    tr.elapsed += dt;
    if (driveDock(this.traffic, tr, exitX, speed, dt)) {
      tr.state = "away";
      // Everything on the load has left the building: it becomes this trip's shipped manifest.
      const bay = tr === this.outbound.bayA.truck ? "A" : tr === this.outbound.bayB.truck ? "B" : "C";
      if (tr.load) {
        this.outbound.manifests.push({ truckId: tr.id, bay, trip: tr.load.trip, departedAt: this.simTime, containers: tr.load.containers });
        // An order ships when its last carton has left the building and it is PACKED (all cartonised).
        const leaving = new Set();
        for (const c of tr.load.containers) {
          for (const ctn of c.cartons) {
            const open = this.orderCartonsOpen.get(ctn.orderId) - 1;
            if (open > 0) this.orderCartonsOpen.set(ctn.orderId, open);
            else this.orderCartonsOpen.delete(ctn.orderId);
            leaving.add(ctn.orderId);
          }
        }
        const shipNow = [...leaving].filter((oid) => !this.orderCartonsOpen.has(oid) &&
          this.wms.salesOrders.get(oid)?.status === SO_STATUS.PACKED);
        if (shipNow.length) this.wms.cmdShipFulfill(this.shipper, { orderIds: shipNow, carrier: CARRIER_BY_BAY[bay], simTime: this.simTime });
        tr.load = null;
      }
      this.outbound.trucksDeparted++;
      if (!tr.late) this.outbound.onTimeDepartures++;
    }
  }

  stepOutbound(dt) {
    const ob = this.outbound;
    const dockX = this.bounds.east + 3.2;

    // --- Bay A: Parcel Carrier Roll-Cage Truck ---
    {
      const bay = ob.bayA;
      const tr = bay.truck;
      const hasCargo = bay.cagesReady > 0 || bay.parcelsInCage > 0;
      const due = this.simTime >= bay.nextPickupAt;
      if (tr.state === "away" && (bay.cagesReady >= 1 || (due && hasCargo)) && this.inboundTruck.state === "away") {
        this.callTruck(tr);
        tr.loadingCount = 0;
      } else if (tr.state === "docking") {
        this.dockTruck(tr, dockX, dt);
      } else if (tr.state === "loading") {
        tr.x = dockX;
        tr.elapsed += dt;
        if (tr.elapsed >= 12.0) {
          tr.elapsed = 0;
          let cage = null;
          if (bay.readyCages.length) {
            cage = bay.readyCages.shift();
          } else if (due && bay.parcelsInCage > 0) {
            // Partial cage departs at cut-off
            cage = bay.openCage;
            bay.openCage = this.newContainer("CAGE");
          }
          if (cage) {
            bay.cagesLoaded++;
            tr.loadingCount++;
            this.loadOnTruck(tr, cage);
          }
          if (!bay.readyCages.length && (!due || bay.parcelsInCage === 0)) {
            this.releaseTruck(bay);
          }
        }
      } else if (tr.state === "departing") {
        this.departTruck(tr, dockX + 16, 16/10, dt);
      }
    }

    // --- Bay B: B2B Store Delivery Pallet Wrap, Shuttle Load & Trailer Departure ---
    {
      const bay = ob.bayB;
      const tr = bay.truck;
      const sh = bay.shuttle;
      const due = this.simTime >= bay.nextPickupAt;

      // Wrap full pallet (or partial pallet at carrier cut-off)
      if (!bay.wrapping && due && bay.cartonsOnPallet > 0 && bay.wrappedPalletsReady === 0) {
        bay.wrapping = true;
        bay.wrapTimer = this.sampleWrapTime(bay.cartonsOnPallet / CARTONS_PER_PALLET);
      }
      if (bay.wrapping) {
        bay.wrapTimer -= dt;
        if (bay.wrapTimer <= 0) {
          bay.wrapping = false;
          bay.openPallet.enteredAt = this.simTime; // stage entry time of the wrapped pallet
          bay.readyPallets.push(bay.openPallet);
          bay.openPallet = this.newContainer("PALLET");
          this.packing.supplies.pallets = Math.max(0, this.packing.supplies.pallets - 1);
          this.packing.supplies.filmRolls = Math.max(0, +(this.packing.supplies.filmRolls - 0.15).toFixed(2));
        }
      }

      if (tr.state === "away" && bay.wrappedPalletsReady > 0) {
        this.callTruck(tr);
        tr.loadedThisTrip = 0;
      } else if (tr.state === "docking") {
        this.dockTruck(tr, dockX, dt);
      } else if (tr.state === "loading") {
        tr.x = dockX;
        if (!sh.active && bay.readyPallets.length) {
          sh.active = true;
          sh.phase = "move";
          sh.path = [{x:sh.x, z:this.anchors.dockB.z}, this.anchors.dockB];
          sh.pathIdx = 0;
          sh.elapsed = 0;
          sh.load = bay.readyPallets.shift();
          sh.load.enteredAt = this.simTime;
        } else if (sh.active) {
          sh.elapsed += dt;
          const build = this.anchors.bayBPalletBuild;
          if (sh.phase === "move" || sh.phase === "return") {
            const arrived = drivePath(this.traffic, sh, 1.3, dt, []);
            sh.heading -= Math.PI/2; // jack mesh faces -Z
            if (arrived) {
              sh.active = sh.phase === "move";
              sh.phase = sh.active ? "load" : "idle";
              sh.elapsed = 0;
            }
          } else if (sh.phase === "load") {
            if (sh.elapsed >= this.config.trailerLoadTime / TRAILER_PALLET_SLOTS) {
              bay.palletsLoaded++;
              this.packing.palletsShipped++;
              tr.loadedThisTrip++;
              if (sh.load) this.loadOnTruck(tr, sh.load);
              sh.load = null;
              sh.phase = "return";
              sh.path = [{x:build.x, z:sh.z}, build];
              sh.pathIdx = 0;
            }
          }
        } else {
          // No more ready pallets -> trailer departs from Bay B!
          tr.elapsed += dt;
          if (tr.elapsed >= 2.0) {
            this.releaseTruck(bay);
          }
        }
      } else if (tr.state === "departing") {
        this.departTruck(tr, dockX + 18, 18/12, dt);
      }
    }

    // --- Bay C: Overflow / LTL Carrier ---
    {
      const bay = ob.bayC;
      const tr = bay.truck;
      if (tr.state === "away" && bay.itemsWaiting > 0 && (this.simTime >= bay.nextPickupAt || bay.itemsWaiting >= 8)) {
        this.callTruck(tr);
      } else if (tr.state === "docking") {
        this.dockTruck(tr, dockX, dt);
      } else if (tr.state === "loading") {
        tr.x = dockX;
        tr.elapsed += dt;
        if (tr.elapsed >= 10.0) {
          const lot = bay.lot;
          bay.lot = this.newContainer("LOT");
          if (lot.cartons.length) this.loadOnTruck(tr, lot);
          bay.loadsShipped++;
          this.releaseTruck(bay);
        }
      } else if (tr.state === "departing") {
        this.departTruck(tr, dockX + 16, 16/10, dt);
      }
    }
  }

  getKpis() {
    const fleet = this.traffic.getFleetSummary();
    const acc = this.wms.computeInventoryAccuracy();
    const m = this.wms.metrics;
    const flTrips = this.forklifts.reduce((s, f) => s + f.tripsDone, 0);
    const ts = this.timeSplit;
    const activeWorkSec = ts.travel + ts.search + ts.pick + ts.setup + ts.other + ts.wait;
    const totalShiftSec = Math.max(1, this.simTime * this.pickerCount);
    const utilizationPct = +((100 * activeWorkSec) / totalShiftSec).toFixed(1);
    const activePickerHours = Math.max(1e-6, activeWorkSec / 3600);
    const linesPerHourPerPicker = +(this.trueInventory.kpi.picked / activePickerHours).toFixed(1);
    const errorCount = m.wrongScans + m.misPicksCaught + m.damageEvents + m.unrecordedMoves;
    const errorRatePct = this.trueInventory.kpi.picked > 0 ? +((100 * errorCount) / this.trueInventory.kpi.picked).toFixed(2) : 0;
    const splitPct = (v) => (activeWorkSec > 0 ? +((100 * v) / activeWorkSec).toFixed(1) : 0);

    const enabledStations = this.packStations.slice(0, this.packStationCount);
    const totalPackBusy = enabledStations.reduce((s, st) => s + st.busyTime, 0);
    const packUtilPct = this.simTime > 0
      ? +((100 * totalPackBusy) / Math.max(1, this.simTime * this.packStationCount)).toFixed(1)
      : 0;
    const stagingWaiting = this.stagingPallets.filter((p) => p.status !== "done").length;
    const ob = this.outbound;
    const onTimeDepPct = ob.trucksDeparted ? +((100 * ob.onTimeDepartures) / ob.trucksDeparted).toFixed(1) : 100;

    return {
      simTime: +this.simTime.toFixed(1),
      orderProfile: this.config.orderProfile,
      pickerCount: this.pickerCount,
      packStationCount: this.packStationCount,
      forkliftCount: this.forkliftCount,
      wavesReleased: this.releasedWaves,
      completedTrips: this.completedTrips,
      totalUnloadedBoxes: this.totalUnloadedBoxes,
      productivity: {
        linesPerHourPerPicker,
        utilizationPct,
        errorRatePct,
        routeDeviations: this.routeDeviations,
        timeSplitPct: {
          travel: splitPct(ts.travel),
          search: splitPct(ts.search),
          pick: splitPct(ts.pick),
          setup: splitPct(ts.setup),
          other: splitPct(ts.other),
          wait: splitPct(ts.wait),
        },
      },
      inventory: { ...this.trueInventory.kpi },
      inbound: {
        stagingUnits: this.stagingUnits,
        stagingPalletsWaiting: stagingWaiting,
        putawaysCompleted: this.putawaysCompleted,
        dockToStockAvg: this.putawaysCompleted ? +(this.dockToStockSum / this.putawaysCompleted).toFixed(1) : 0,
        truckState: this.inboundTruck.state,
      },
      resources: {
        trolleysInUse: this.trolleysInUse,
        trolleyPoolSize: this.config.trolleyPoolSize,
        trolleyWaits: this.trolleyWaits,
        chargingEvents: this.forklifts.reduce((s, f) => s + f.chargingEvents, 0),
        vehicles: this.forklifts.map((f) => ({
          id: f.id,
          batteryPct: +f.batteryPct.toFixed(1),
          energyUsedPct: +f.energyUsedPct.toFixed(2),
          phase: f.phase,
          service: f.service,
          tripsDone: f.tripsDone,
          putawaysDone: f.putawaysDone,
        })),
      },
      forkliftTrips: this.trueInventory.kpi.forkliftTrips,
      forkliftExecutions: flTrips,
      traffic: {
        walkPct: +fleet.walkPct.toFixed(1),
        pickPct: +fleet.pickPct.toFixed(1),
        waitPct: +fleet.waitPct.toFixed(1),
        waitTime: +fleet.waitTime.toFixed(1),
        blockedEvents: fleet.blockedEvents,
        deadlocksResolved: fleet.deadlocksResolved,
        pickerVehicleYields: this.traffic.pickerVehicleYields,
        vehicleCycleBackoffs: this.traffic.vehicleCycleBackoffs, forkliftRetreats: this.forkliftRetreats,
        maxBackoffStreak: this.traffic.maxBackoffStreak,
        forcedBackoffs: this.traffic.vehicleCycleBackoffs, // the name the study harness reads (run_arm forcedBackoffsOf)
        avgIdeal: this.completedTrips ? +(this.totalIdealTime / this.completedTrips).toFixed(1) : 0,
        avgActual: this.completedTrips ? +(this.totalActualTime / this.completedTrips).toFixed(1) : 0,
        maxStall: +this.maxStall.toFixed(1),
        hotCells: this.traffic.heatmap.size,
      },
      packing: {
        stationCount: this.packStationCount,
        queueOrders: this.packing.ecomOrder.length + this.packing.b2bOrder.length,
        ecomQueueOrders: this.packing.ecomOrder.length,
        b2bQueueOrders: this.packing.b2bOrder.length,
        waitingBoxes: this.packing.waitingBoxes,
        ecomPacked: this.packing.ecomPacked,
        b2bPacked: this.packing.b2bPacked,
        cartonsPacked: this.packing.cartonsPacked,
        palletsShipped: this.packing.palletsShipped,
        stationUtilPct: packUtilPct,
        supplies: { ...this.packing.supplies },
      },
      outbound: {
        cartonsPerLane: { A: ob.bayA.cartonsTotal, B: ob.bayB.cartonsTotal, C: ob.bayC.cartonsTotal },
        cagesInLaneA: ob.bayA.cagesReady + (ob.bayA.parcelsInCage > 0 ? 1 : 0),
        parcelsInCurrentCageA: ob.bayA.parcelsInCage,
        cagesLoadedBayA: ob.bayA.cagesLoaded,
        palletsInLaneB: ob.bayB.wrappedPalletsReady + (ob.bayB.cartonsOnPallet > 0 ? 1 : 0),
        palletsLoadedBayB: ob.bayB.palletsLoaded,
        overflowWaitingC: ob.bayC.itemsWaiting,
        trucksDeparted: ob.trucksDeparted,
        onTimeDeparturesPct: onTimeDepPct,
        rolledOverCartons: ob.rolledOverCartons,
        bayStates: { A: ob.bayA.truck.state, B: ob.bayB.truck.state, C: ob.bayC.truck.state },
      },
      wms: {
        ordersReleased: m.ordersReleased,
        ordersPicked: m.ordersPicked,
        ordersPacked: m.ordersPacked,
        ordersShipped: m.ordersShipped,
        orderCycleTimeAvg: m.cycleTimeCount ? +(m.cycleTimeSum / m.cycleTimeCount).toFixed(1) : 0,
        onTimeShipPct: m.ordersShipped ? +((100 * m.ordersOnTime) / m.ordersShipped).toFixed(1) : 100,
        channels: this.wms.computeChannelKpis(this.simTime),
        backordersOpen: this.wms.openBackordersCount(),
        backordersCreated: m.backordersCreated,
        backordersReleased: m.backordersReleased,
        inventoryAccuracy: acc,
        supervisorInterventions: this.bus.counters.supervisorInterventions,
        exceptions: {
          wrongScans: m.wrongScans,
          unrecordedMoves: m.unrecordedMoves,
          delayedConfirmations: m.delayedConfirmations,
          paperFallbacks: m.paperFallbacks,
          misPicksCaught: m.misPicksCaught,
          damageEvents: m.damageEvents,
          batchCancels: m.batchCancels,
          receivingVariances: m.receivingVariances,
          lateTrucks: m.lateTrucks,
          cycleCountsCompleted: m.cycleCountsCompleted,
          adjustmentsApproved: m.adjustmentsApproved,
        },
        audit: { ...this.bus.counters },
      },
      unitLedger: unitLedger(this),
    };
  }
}
attachMethods(WarehouseSim, []);

module.exports = { WarehouseSim, WALK_SPEED, FIXED_DT };
