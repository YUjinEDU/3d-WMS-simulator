// KPI snapshot (getKpis).
// Methods of WarehouseSim, moved verbatim from WarehouseSim.js (roadmap step 5.5) and attached to its prototype there
// (subsystems/shared.js attachMethods). They run with `this` = the simulator; this class is never instantiated.
const { unitLedger } = require("../unitLedger");

class KpiMethods {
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
        vehicleCycleBackoffs: this.traffic.vehicleCycleBackoffs, forkliftRetreats: this.forkliftRetreats, forkliftGiveWays: this.forkliftGiveWays,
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
        cagesLoadedBayA: this.line ? this.line.stats.cagesLoaded : ob.bayA.cagesLoaded, // flow "line": parcel cages leave by door C
        palletsInLaneB: this.line ? this.line.lanes.B.filter((s) => s.container).length : ob.bayB.wrappedPalletsReady + (ob.bayB.cartonsOnPallet > 0 ? 1 : 0),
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
      ...(this.line ? { line: this.lineKpis() } : {}),
      unitLedger: unitLedger(this),
    };
  }
}

module.exports = { KpiMethods };
