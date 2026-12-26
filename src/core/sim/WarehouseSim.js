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
//
// This file keeps construction, reset(), the tick (step), staffing and realism settings, and the supervisor. The
// subsystem methods live in src/core/sim/subsystems/ (inbound, dispatch, picking, forklifts, packing, outbound,
// kpis) and are attached to WarehouseSim.prototype below the class (attachMethods).

const {
  createInventory,
} = require("../footwear/inventory");
const {
  OrderToteAllocator,
  planWaveRoute,
  TOTAL_COMPARTMENTS,
  TOTE_CAPACITY,
} = require("../footwear/routing");
const { nominalPlanning } = require("./planning/observe");
const { resolvePolicy } = require("./planning/dispatchPolicies");
const { ruled } = require("./planning/workRules");
const { TrafficGrid } = require("../footwear/TrafficGrid");
const { ToteGrid, TOTE } = require("./movement/toteGrid");
const { buildFloor } = require("./floorPlan");
const { truckLanes } = require("../footwear/layout");
const { Autonomy } = require("./movement/autonomy");
const {
  ROLES,
  DEVICE_TYPES,
  CYCLE_COUNT_STATUS,
  TASK_STATUS,
  ADJUSTMENT_STATUS,
} = require("./constants");
const {
  buildDefaultParams,
  stockSeedOf,
  crowdSlowdown,
  classifyOrderChannel,
  sampleNormalClipped,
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
const { PickingMethods } = require("./subsystems/picking");
const { DisruptionMethods } = require("./subsystems/disruptions");
const { PackerMethods } = require("./subsystems/packers");
const { ScanningMethods } = require("./subsystems/scanning");
const { LineMethods } = require("./subsystems/line");
const { DockWorkMethods } = require("./subsystems/dockWork");
const { YardTruckMethods } = require("./subsystems/yardTrucks");
const { lineTables } = require("./lineLayout");

// An outbound truck, every field declared in one order so the three bays' trucks share one hidden class. Bay A
// counts cages (loadingCount), Bay B pallets (loadedThisTrip); the other's counter stays undefined (digests as
// absent). heading and lastLimiter are set by movement/vehicles.js advance.
function newOutboundTruck(id, x, z, loadingCount, loadedThisTrip) {
  return { id, state: "away", x, z, elapsed: 0, loadingCount, loadedThisTrip, late: false, trip: 0, load: null, heading: undefined, lastLimiter: undefined,
    kind: undefined, door: undefined, phase: undefined, phaseAt: undefined, phaseSec: undefined, dueAt: undefined, early: undefined, onBoard: undefined }; // flow "line" (subsystems/yardTrucks.js)
}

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
    floor = null, // floorPlan.js; built from the other inputs when not given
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
    // stockRule "enough" needs no reach truck, so it accepts none; otherwise at least one.
    this.forkliftCount = Math.max(this.config.stockRule === "enough" ? 0 : 1, Math.min(2, forkliftCount));
    this.callbacks = callbacks || {};
    // Route decision at dispatch (planning/dispatchPolicies.js): a policy object, or a built-in name; the
    // default (config.dispatchPolicy unset) is "shipped", today's behaviour.
    this.dispatchPolicy = resolvePolicy(dispatchPolicy || this.config.dispatchPolicy);

    // The floor model (floorPlan.js): an input like locs and io (sim_clone.js INPUT_FIELDS), the one place that says
    // where corridors, blocks, I/O, packing and doors are.
    this.floor = floor || buildFloor({ supportPoints, T, io, zone, bounds, doorZs: this.doorZs });
    // Setting carrier "tote" (the pilot, block floor only): people walk with a tote, on movement/toteGrid.js.
    this.traffic = new (this.config.carrier === "tote" ? ToteGrid : TrafficGrid)({ supportPoints, T, io, zone, bounds, doorZs: this.doorZs, floor: this.floor });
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
    const lanes = truckLanes(B, z, this.io);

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
    // Bench x from the floor model (zone.x0 + 2.4, 7.2, 12.6, 17.8 m).
    const bx = this.floor.benchX;
    const packTables = [
      { x: bx[0], z: z.z0 + 1.4 },
      { x: bx[1], z: z.z0 + 1.4 },
      { x: bx[2], z: z.z0 + 1.4 },
      { x: bx[3], z: z.z0 + 1.4 },
      { x: bx[0], z: z.z0 + 4.4 },
      { x: bx[1], z: z.z0 + 4.4 },
      { x: bx[2], z: z.z0 + 4.4 },
      { x: bx[3], z: z.z0 + 4.4 },
    ];

    if (this.config.packFlow === "line") packTables.splice(0, 8, ...lineTables(z, this.packStationCount)); // one row
    if (this.floor.profile === "block") packTables.splice(0, 8, ...this.floor.tables.map((t) => ({ ...t }))); // against the front wall

    // Battery charger slots in east south-wing charging bay
    const chargerSlots = lanes.slots.map((slotZ) => ({ x: B.east - 8.4, z: slotZ }));

    return {
      dockA: { x: B.east - 1.5, z: bayAZ },
      dockB: { x: B.east - 1.5, z: bayBZ },
      dockC: { x: B.east - 1.5, z: bayCZ },
      stagingSlots,
      bayACageSlots,
      bayBPalletBuild: { x: B.east - 5.7, z: bayBZ - 0.8 },
      packTables,
      chargerSlots,
      eastHighwayX: lanes.east,
      southCrossZ: lanes.cross,
    };
  }

  // The floor the packing area takes north of its tables: the row of unload spots, and the waiting places beside the
  // central corridor. TrafficGrid.packingQueueSpot, waitSpot.
  packingFront() {
    const T = this.traffic, tables = this.anchors.packTables.slice(0, 4), spot = T.packingQueueSpot(0), wait = T.packingQueueSpot(T.packTables.length), half = 0.33;
    return {
      front: { x0: this.zone.x0, x1: tables[3].x + 1.7, z: tables[0].z - (T.packTables[0].z - spot.z) - half },
      line: { x0: wait.x - half, x1: wait.x + half, z0: this.io.z + 2.2 - half, z1: this.io.z + 7.3 + half },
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
    for (const p of this.pickers.slice(0, this.pickerCount)) this.traffic.motion.takeTrolley(p);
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
    const asked = Math.max(1, Math.min(8, Math.round(Number(n) || 1)));
    this.packStationCount = this.line ? Math.min(asked, this.line.mostStations) : asked;
    if (asked > this.packStationCount) this.logClamp(asked);
    this.refreshPackStationTypes();
  }

  // Pairs per SKU over every wave the run was given (stockRule "enough": the opening stock).
  orderedPairs() {
    const need = new Map();
    for (const w of this.waves) for (const i of w[2]) need.set(this.skus[i], (need.get(this.skus[i]) || 0) + 1);
    return need;
  }

  reset() {
    this.simTime = 0;
    this._accum = 0;
    this.tickCount = 0;
    const stockSeed = stockSeedOf(this.config); // initial stock and phantom stock (D3); defaults to the run seed
    // Isolated named streams by default (stage 2); rngMode "legacy" reproduces the pre-stage-2 single stream.
    this.streams = createStreams(this.config.seed, { mode: this.config.rngMode || "isolated", stockSeed });
    this.traffic.reset();
    this.forkliftGiveWays = 0; // trucks that backed up or stood back for people with nowhere to go
    this.forkliftRetreats = 0; // backstop back-offs against another forklift driven as a retreat (retreatForklift)
    this.traffic.motion.crowdSlowdown = crowdSlowdown(this.config); // reset() builds a fresh Movement
    // D5: gait phase hashes (motion seed, agent id); isolated mode derives the motion seed from the run seed so
    // replications differ in gait too. Set before any motion.state() call caches a phase. Legacy keeps 9173.
    if (this.streams.mode === "isolated") this.traffic.motion.seed = deriveSeed(this.config.seed, "motion.phase");
    if (["autonomous", "autonomous-styles"].includes(this.config.moveRule)) this.traffic.nav = new Autonomy(this.traffic, {
      seed: this.config.seed, styled: this.config.moveRule === "autonomous-styles", work: this.packingFront(), ids: Array.from({ length: 8 }, (_, i) => "P" + (i + 1)),
    });
    this.bus.reset();

    // The flow "line" has its own row of tables, and that depends on their number.
    if (this.line || this.config.packFlow === "line") this.anchors = this.computeAnchors();
    this.line = undefined;
    this.traffic.fixtures = undefined;
    if (this.config.packFlow === "line") this.setupLine();

    // Physical Layer TRUE stock (racks + physical Staging bin)
    this.trueInventory = createInventory(this.locs, this.refs, this.demand, stockSeed, {
      pickCapacity: this.pickCapacity,
      caseCapacity: this.caseCapacity,
      enough: this.config.stockRule === "enough" ? this.orderedPairs() : null,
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
        visitDue: undefined, // lineRule "visit": the clock time the current visit's last unit should end (subsystems/picking.js)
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
        // unitsPerBox (fixed at reset): pieces in one shoe-box place, so a compartment holds 4 x that of one order.
        allocator: new OrderToteAllocator(TOTAL_COMPARTMENTS, TOTE_CAPACITY * (this.config.unitsPerBox ?? 1)),
        // Set at dispatch (stepDispatch); declared here so every picker keeps one
        // hidden class (undefined reads and digests as absent).
        tripSeq: undefined,
        tripLog: undefined,
        tracker: undefined,
        firstAisleId: undefined,
        pendingItem: undefined,
        pda: undefined, // the terminal's screen and
        held: undefined, // the box in the hand, both only with scanRule "physical" (subsystems/scanning.js)
      };
    });

    for (const p of this.pickers.slice(0, this.pickerCount)) this.traffic.motion.takeTrolley(p);
    if (this.traffic.carrier === "tote") { // each one's speed factor, and the speed with a tote
      this.traffic.people = new Map(this.pickers.map((p) => [p.id, p]));
      this.traffic.walkSpeed = this.config.walkSpeedTote ?? TOTE.speed;
      this.traffic.passing = this.traffic.canPass && this.config.aislePassing === "lanes"; // opt-in: not yet live (sweep_tote.js)
      this.traffic.free = this.config.aislePassing === "free"; // opt-in: nobody blocks anybody (layout-study.md section 9)
      this.traffic.companySec = this.traffic.free ? this.config.companySec ?? 0 : 0;
    }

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
        asked: new Set(), // aisles in use it has shut to newcomers until it goes
        waitSince: null, // sim time the current aisle wait began (tie-break between two waiting forklifts)
        routeGranted: false, // route to the next stop reserved (TrafficGrid.reserveVehicleRoute)
        pathOptions: null, // every way there, the usual one first, until a route is granted
        trail: [], // last TRAIL_POINTS path points reached (retreatForklift)
        retreat: null, // { resume: job stop } while retreating from a forklift-forklift cycle
        waitingAisle: null, gave: undefined, // where it last stood before people it could not pass, and how often
        lastLimiter: null,
        x: home.x,
        z: home.z,
        heading: Math.PI,
        prevX: home.x, // where it was a tick ago (drawing between two ticks)
        prevZ: home.z,
        prevHeading: Math.PI,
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
        // Set by job assignment, routing and back-off (subsystems/forklifts.js); declared here so both forklifts
        // keep one hidden class (undefined reads and digests as absent).
        pickupAisleId: undefined,
        destX: undefined,
        destZ: undefined,
        destFacing: undefined, // the rack side it works on, -1 or 1
        back: false, // driving backwards (movement/vehicles.js)
        holdWait: undefined,
        holdPath: undefined,
        rackVisit: undefined, // the two-stop lift at a rack cell and what it carries (rackLift.js)
        rackCargo: undefined,
        routeVia: undefined,
        routeTo: undefined,
        yieldTime: undefined,
        backoffUntil: undefined,
        reversing: undefined, // { x, z } while it backs out without turning (reverseForklift)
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
      kind: undefined, door: undefined, phase: undefined, phaseAt: undefined, phaseSec: undefined, // flow "line" (subsystems/yardTrucks.js)
      heading: undefined, // set by movement/vehicles.js advance, as lastLimiter
      lastLimiter: undefined,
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
        packer: undefined, // handled flow only (packers.js): the person, and the cartons waiting to be carried
        outgoing: undefined,
      };
    });
    this.setupPackers();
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
        truck: newOutboundTruck("OUT-A", this.bounds.east + 16, this.anchors.dockA.z, 0, undefined),
      },
      bayB: {
        openPallet: this.newContainer("PALLET"), // keeps accepting cartons while it is being wrapped
        readyPallets: [], // wrapped, waiting for the shuttle
        get cartonsOnPallet() { return this.openPallet.cartons.length; },
        get palletOrders() { return new Set(ordersOf(this.openPallet)); },
        wrapTimer: 0,
        wrapping: false,
        wrapPallet: undefined, // handled flow: the closed pallet in the film, while openPallet takes the next cartons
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
          path: undefined, // set when it moves (stepOutbound); declared for one hidden class
          pathIdx: undefined,
          lastLimiter: undefined, // set by movement/vehicles.js advance
          get carryingOrders() { return ordersOf(this.load); },
        },
        truck: newOutboundTruck("OUT-B", this.bounds.east + 16, this.anchors.dockB.z, undefined, 0),
      },
      bayC: {
        lot: this.newContainer("LOT"), // overflow cartons waiting for the LTL carrier
        get itemsWaiting() { return this.lot.cartons.length; },
        get waitingOrders() { return new Set(ordersOf(this.lot)); },
        cartonsTotal: 0,
        loadsShipped: 0,
        nextPickupAt: 2100,
        pickupInterval: 3000,
        truck: newOutboundTruck("OUT-C", this.bounds.east + 16, this.anchors.dockC.z, undefined, undefined),
      },
      manifests: [], // { truckId, bay, trip, departedAt, containers[] } per departed truck
      trucksDeparted: 0,
      onTimeDepartures: 0,
      rolledOverCartons: 0,
    };
    if (this.line) { this.startDock(); this.setupYardTrucks(); }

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

    this.pda = this.config.scanRule === "physical" ? this.startScanning() : undefined;
    this.ruleUse = undefined; // per setting, once a work rule is set (planning/workRules.js)
    this.disruptions = undefined; // set by the first scheduled disturbance (subsystems/disruptions.js)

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

    // 0. Scheduled disturbances (none by default). While the WMS does not answer, nothing is approved or dispatched.
    if (this.disruptions) this.stepDisruptions();
    const online = !this.isOut("WMS");

    // 1. Supervisor loop: acks, verbal radio entry, cycle counts, adjustments & dynamic packer rebalancing
    if (online) this.stepSupervisor(dt);

    // 2. Inbound truck docking & pallet-by-pallet unloading onto Receiving Staging + QC timer
    this.stepInbound(dt);

    // 3. Dispatch released wave batches to idle pickers (finite trolley pool + urgent face-receipt guard)
    if (online) this.stepDispatch();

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
    for (const r of this.traffic.vehicleBackoffRequests.splice(0)) this.backOffForklift(r.id, r.others, r.streak);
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
    // A location with confirmations under way is counted after they land, or they would lower the corrected record again.
    const requested = [...this.wms.cycleCounts.values()].filter((cc) => cc.status === CYCLE_COUNT_STATUS.PENDING &&
      !this.wms.confirmationsUnderWay((c) => c.cell === cc.cell) &&
      !(this.pda && this.pickers.some((p) => p.held && p.held.cell === cc.cell))); // the box in somebody's hand is still on record
    for (const cc of ruled(this, "countRule", requested, (cc) => {
      let openLines = 0;
      for (const t of this.wms.pickTasks.values()) if (t.status === TASK_STATUS.PENDING && t.locId === cc.locId) openLines++;
      return { count: cc.id, location: cc.locId, recorded: this.wms.getSystemQty(cc.cell), openLines, waitedSec: this.simTime - cc.createdAt };
    })) {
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
}
attachMethods(WarehouseSim, [KpiMethods, OutboundMethods, PackingMethods, InboundMethods, ForkliftMethods, DispatchMethods, PickingMethods, DisruptionMethods, PackerMethods, ScanningMethods, LineMethods, DockWorkMethods, YardTruckMethods]);

module.exports = { WarehouseSim, WALK_SPEED, FIXED_DT };
