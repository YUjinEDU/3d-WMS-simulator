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
  createInventory,
  skuDemandAhead,
  planReplenishment,
  isFaceOnly,
  needsReceipt,
  pick,
} = require("../footwear/inventory");
const {
  OrderToteAllocator,
  planWaveRoute,
} = require("../footwear/routing");
const { nominalPlanning } = require("./planning/observe");
const { resolvePolicy } = require("./planning/dispatchPolicies");
const { TrafficGrid } = require("../footwear/TrafficGrid");
const {
  ROLES,
  DEVICE_TYPES,
  CYCLE_COUNT_STATUS,
  ADJUSTMENT_STATUS,
} = require("./constants");
const {
  buildDefaultParams,
  stockSeedOf,
  crowdSlowdown,
  classifyOrderChannel,
  sampleNormalClipped,
  samplePickComponents,
} = require("./parameters");
const { MessageBus } = require("./MessageBus");
const { InformationLayer } = require("./InformationLayer");
const { expandWaveOrders } = require("./wms/mapping");
// Methods by subsystem (src/core/sim/subsystems/): moved verbatim from this class (roadmap step 5.5) and attached to
// its prototype after it (attachMethods).
const { WALK_SPEED, BREAK_SECONDS, attachMethods } = require("./subsystems/shared");
const { KpiMethods } = require("./subsystems/kpis");
const { OutboundMethods } = require("./subsystems/outbound");
const { PackingMethods } = require("./subsystems/packing");
const { InboundMethods } = require("./subsystems/inbound");
const { ForkliftMethods } = require("./subsystems/forklifts");
const { DispatchMethods } = require("./subsystems/dispatch");

const FIXED_DT = 0.25; // Canonical fixed simulation tick (seconds) shared by browser & headless

// Random draws come from named streams (rngStreams.js, docs/rng-streams-plan.md). Legacy mode reproduces
// the original single LCG stream (makeLegacyPrng) whatever names are used.
const { createStreams, deriveSeed } = require("./rngStreams");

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
}
attachMethods(WarehouseSim, [KpiMethods, OutboundMethods, PackingMethods, InboundMethods, ForkliftMethods, DispatchMethods]);

module.exports = { WarehouseSim, WALK_SPEED, FIXED_DT };
