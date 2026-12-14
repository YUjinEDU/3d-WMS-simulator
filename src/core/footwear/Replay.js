// Browser controller & HUD bridge driving the unified WarehouseSim core (src/core/sim/WarehouseSim.js).
// Zero duplicate simulation logic: Replay calls sim.advance(dt * speed) using canonical FIXED_DT = 0.25 s ticks,
// and synchronises the 3D views (Picking, PackingStation, narrow-aisle order pickers) directly from sim state.
import { CASE_CAPACITY, PICK_CAPACITY } from "./layout";
import { TROLLEY_CAPACITY, TROLLEY_TOTES } from "./routing";
import { PICKER_CSS } from "./Picking";
import { groupStopsForDisplay } from "./PickNumbers";
import PackingStation from "./PackingStation";
import { makeOrderPicker, makeCaseLoad } from "./assets";
import {
  PARAMETER_SPECS,
  buildDefaultParams,
  WarehouseSim,
} from "../sim";

export default class Replay {
  constructor(w, panel, status) {
    this.w = w;
    this.data = w.meta.replay;
    this.status = status;
    this.panel = panel;
    this.speed = 1;
    this.pickerCount = 3;
    this.packStationCount = 4;
    this.mapWrapped = false;
    this.realismConfig = buildDefaultParams();

    // Two narrow-aisle man-up order pickers (1.00 m wide: fit 1.47 m CAD aisles & lift to Level 4)
    this.orderPickers = [0, 1].map((idx) => {
      const op = makeOrderPicker({ operator: true, variant: idx });
      const load = makeCaseLoad({ cases: 4 });
      op.setLoad(load);
      load.visible = false;
      op.group.visible = false; // hidden when idle at t=0 -> 0 extra overview draw calls
      w.scene.add(op.group);
      return { asset: op, load };
    });
    this.lift = this.orderPickers[0].asset.group; // backward-compatible handle

    this.packing = new PackingStation(w);
    this.sim = null;
    this.running = false;
    this.paused = false;
    this.manualActive = false;
    this.manualCell = null;
    this.lastBlockedCount = 0;
    this.cachedAcc = null;
    this.accTick = -1;
    this.tick = -1;

    this.createSim();
    this.bindUi();
    this.reset(false);
  }

  createSim() {
    const w = this.w;
    this.sim = new WarehouseSim({
      locs: w.locs,
      refs: w.meta.refs,
      demand: this.data.demand,
      waves: this.data.waves,
      skus: this.data.skus,
      supportPoints: w.meta.supportPoints,
      T: w.T,
      io: w.io,
      zone: w.building.zone,
      bounds: w.building.bounds,
      doorZs: w.building.doorZs,
      pickCapacity: PICK_CAPACITY,
      caseCapacity: CASE_CAPACITY,
      pickerCount: this.pickerCount,
      packStationCount: this.packStationCount,
      forkliftCount: 2,
      realism: this.realismConfig,
      callbacks: {
        onStockSync: (loc) => {
          if (w.stock && loc && loc.stockRow) {
            w.stock.sync(loc);
            w.hoverDirty = true;
          }
        },
        onPickerWaveStart: (sp) => w.picking.handleWaveStart(sp),
        onPickerGrab: (sp, stop) => w.picking.handleGrab(sp, stop),
        onPickerPickComplete: (sp, stop, compIdx) => w.picking.handlePickComplete(sp, stop, compIdx),
        onPickerUnloadBox: (sp, orderId) => w.picking.handleUnloadBox(sp, orderId),
        onPickerWaveComplete: (sp) => w.picking.handleWaveComplete(sp),
      },
    });
    this.bindSimToWorkspace();
  }

  bindSimToWorkspace() {
    const w = this.w;
    w.sim = this.sim;
    w.inventory = this.sim.trueInventory;
    w.traffic = this.sim.traffic;
    w.bus = this.sim.bus;
    w.wms = this.sim.wms;
    w.picking.attachSim(this.sim);
  }

  // Backward-compatible getters delegating directly to the single WarehouseSim engine
  get wave() { return this.sim ? this.sim.waveCursor : 0; }
  get seconds() { return this.sim ? this.sim.simTime : 0; }
  get lastWaveDistance() { return this.sim ? this.sim.lastWaveDistance : 0; }
  get service() {
    if (!this.sim) return null;
    const fl = this.sim.forklifts.find((f) => f.active);
    if (fl) return fl.service;
    if (this.sim.inboundTruck.state !== "away") return "receive";
    return null;
  }
  get busy() {
    if (this.manualActive || this.w.picking.active) return true;
    if (!this.sim) return false;
    return (
      this.sim.activePickerCount() > 0 ||
      this.sim.forklifts.some((f) => f.active) ||
      this.sim.replenishQueue.length > 0 ||
      this.sim.putawayQueue.length > 0 ||
      this.sim.pendingBetweenWaveReceipt ||
      this.sim.inboundTruck.state !== "away"
    );
  }

  bindUi() {
    const panel = this.panel;
    this.play = panel.querySelector("[data-play]");
    this.play.onclick = () => {
      this.sim.stepping = false;
      if (this.busy || this.running) this.paused = !this.paused;
      else { this.running = true; this.paused = false; }
      this.display();
    };
    panel.querySelector("[data-speed], select").onchange = (e) => {
      this.speed = Number(e.target.value);
      this.display();
    };
    const pickerSelect = panel.querySelector("[data-pickers]");
    if (pickerSelect) {
      this.pickerCount = Number(pickerSelect.value) || 3;
      pickerSelect.onchange = (e) => this.setPickerCount(Number(e.target.value));
    }
    const packerSelect = panel.querySelector("[data-packers]");
    if (packerSelect) {
      this.packStationCount = Number(packerSelect.value) || 4;
      packerSelect.onchange = (e) => this.setPackStationCount(Number(e.target.value));
    }
    panel.querySelector("[data-step]").onclick = () => {
      this.paused = false;
      this.sim.stepping = true;
      this.sim.stepDispatched = false;
      this.running = true;
      this.display();
    };
    panel.querySelector("[data-reset]").onclick = () => this.reset(true);
    panel.querySelector("[data-replay]").onclick = () => {
      if (!this.manualCell) return;
      const { loc, index } = this.manualCell;
      this.reset(true);
      const slot = loc.cartons.find((s) => s.cells[0] === index);
      if (slot) this.manual({ loc, slot });
    };
    const relBtn = panel.querySelector("[data-release]");
    if (relBtn) {
      relBtn.onclick = () => {
        this.paused = false;
        this.running = true;
        this.sim.releaseNextWave(this.sim.supervisor);
        this.display();
      };
    }
    const autoBox = panel.querySelector("[data-autorelease]");
    if (autoBox) {
      autoBox.onchange = (e) => {
        this.realismConfig.autoRelease = e.target.checked;
        this.sim.setRealismConfig({ autoRelease: e.target.checked });
        this.display();
      };
    }
    const realBox = panel.querySelector("[data-realism]");
    if (realBox) {
      realBox.onchange = (e) => {
        this.realismConfig.enabled = e.target.checked;
        this.sim.setRealismConfig({ enabled: e.target.checked });
        this.display();
      };
    }
    panel.querySelectorAll("[data-param]").forEach((inp) => {
      inp.oninput = (e) => {
        const key = e.target.dataset.param;
        const pct = Number(e.target.value);
        this.realismConfig[key] = pct / 100;
        this.sim.setRealismConfig({ [key]: pct / 100 });
        const label = panel.querySelector(`[data-val="${key}"]`);
        if (label) label.textContent = pct.toFixed(1) + "%";
      };
    });
    const profSel = panel.querySelector("[data-profile]");
    if (profSel) {
      profSel.onchange = (e) => {
        this.realismConfig.orderProfile = e.target.value;
        this.sim.setRealismConfig({ orderProfile: e.target.value });
        this.packing.syncFromSim(this.sim, 0, 0);
        this.display();
      };
    }
    const ecomSlider = panel.querySelector("[data-param-int='ecomMaxLines']");
    if (ecomSlider) {
      ecomSlider.oninput = (e) => {
        const v = Math.round(Number(e.target.value));
        this.realismConfig.ecomMaxLines = v;
        this.sim.setRealismConfig({ ecomMaxLines: v });
        const lbl = panel.querySelector("[data-val='ecomMaxLines']");
        if (lbl) lbl.textContent = v + "L";
      };
    }
    const accSlider = panel.querySelector("[data-param-acc='locationAccuracyTarget']");
    if (accSlider) {
      accSlider.oninput = (e) => {
        const pct = Number(e.target.value);
        const phantomInitialRate = +(1 - pct / 100).toFixed(4);
        this.realismConfig.locationAccuracyTarget = pct / 100;
        this.realismConfig.phantomInitialRate = phantomInitialRate;
        this.sim.setRealismConfig({ locationAccuracyTarget: pct / 100, phantomInitialRate });
        const lbl = panel.querySelector("[data-val='locationAccuracyTarget']");
        if (lbl) lbl.textContent = pct.toFixed(1) + "%";
      };
    }
    const paramsEl = panel.querySelector(".fw_params_list");
    if (paramsEl) {
      const badgeColor = { A: "#047857", B: "#b45309", "B-": "#d97706", C: "#475569" };
      paramsEl.innerHTML =
        `<div style="color:#475569;margin-bottom:4px">Grades: <b style="color:#047857">A</b> paper · <b style="color:#b45309">B</b> vendor/dataset · <b style="color:#d97706">B-</b> small-sample obs · <b>C</b> rule of thumb</div>` +
        PARAMETER_SPECS.map((s) =>
          `<div style="border-bottom:1px solid #edf2f5;padding:2px 0" title="${s.source}">` +
          `<span style="display:inline-block;padding:0 4px;border-radius:3px;color:#fff;font-weight:700;background:${badgeColor[s.grade] || "#475569"}">${s.grade}</span> ` +
          `<b>${s.label}</b>: ${s.value} ${s.unit} <span style="color:#64748b">[${s.range[0]}–${s.range[1]}]</span></div>`
        ).join("");
    }
  }

  setPickerCount(n) {
    this.pickerCount = Math.max(1, Math.min(8, Math.round(Number(n) || 1)));
    if (this.sim) this.sim.setPickerCount(this.pickerCount);
    const sel = this.panel.querySelector("[data-pickers]");
    if (sel && Number(sel.value) !== this.pickerCount) sel.value = String(this.pickerCount);
    this.display();
  }

  setPackStationCount(n) {
    this.packStationCount = Math.max(1, Math.min(8, Math.round(Number(n) || 1)));
    if (this.sim) this.sim.setPackStationCount(this.packStationCount);
    const sel = this.panel.querySelector("[data-packers]");
    if (sel && Number(sel.value) !== this.packStationCount) sel.value = String(this.packStationCount);
    this.packing.syncFromSim(this.sim, 0, 0);
    this.w.hoverDirty = true;
    this.display();
  }

  ensureMapHook() {
    if (this.mapWrapped || typeof this.w.drawMap !== "function") return;
    const baseDraw = this.w.drawMap;
    this.w.drawMap = () => {
      baseDraw();
      this.drawMapOverlay();
    };
    this.mapWrapped = true;
  }

  drawMapOverlay() {
    const canvas = this.panel.querySelector("canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = this.w;
    const { west, east, north, south } = w.building.bounds;
    const scale = Math.min(310 / (east - west), 330 / (south - north));
    const mx = (v) => 170 + (v - (east + west) / 2) * scale;
    const mz = (v) => 180 + (v - (north + south) / 2) * scale;

    const zoomedIn = Boolean(w.camera?.isOrthographicCamera && w.nav && w.nav.topHalfH < 28);
    for (const p of w.picking.pickers) {
      if (!p.active || p.waypoints.length < 2) continue;
      const color = PICKER_CSS[p.index % PICKER_CSS.length];
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.30;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(mx(p.waypoints[0].x), mz(p.waypoints[0].z));
      for (let i = 1; i < p.waypoints.length; i++) ctx.lineTo(mx(p.waypoints[i].x), mz(p.waypoints[i].z));
      ctx.stroke();

      const startIdx = Math.min(p.step, p.waypoints.length - 1);
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(mx(p.rig.position.x), mz(p.rig.position.z));
      for (let i = startIdx; i < p.waypoints.length; i++) ctx.lineTo(mx(p.waypoints[i].x), mz(p.waypoints[i].z));
      ctx.stroke();

      const groups = groupStopsForDisplay(p.orderedStops, p.stopCursor);
      for (const g of groups) {
        const sx = mx(g.x), sz = mz(g.z);
        if (zoomedIn) {
          ctx.globalAlpha = g.done ? 0.45 : 0.96;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(sx, sz, g.label.length > 2 ? 7.5 : 6.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.font = "bold 8px Segoe UI, Arial, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(g.label, sx, sz + 0.5);
        } else if (!g.done) {
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(sx, sz, 3.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.globalAlpha = 1;
      ctx.fillStyle = p.isBlocked ? "#dc2626" : "#ffffff";
      ctx.beginPath();
      ctx.arc(mx(p.rig.position.x), mz(p.rig.position.z), 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(mx(p.rig.position.x), mz(p.rig.position.z), 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Active narrow-aisle order pickers on mini-map
    for (const fl of this.sim.forklifts) {
      if (!fl.active) continue;
      ctx.save();
      ctx.fillStyle = fl.service === "putaway" ? "#f97316" : (fl.service === "charge" ? "#22c55e" : "#f2b400");
      ctx.strokeStyle = "#1c242b";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx(fl.x), mz(fl.z), 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  reset(resetInventory = true) {
    const w = this.w;
    this.running = false;
    this.paused = false;
    this.manualActive = false;
    this.manualCell = null;

    if (!this.sim || this.sim.locs !== w.locs) {
      this.createSim();
    } else {
      this.sim.setRealismConfig(this.realismConfig);
      this.sim.setPickerCount(this.pickerCount);
      this.sim.setPackStationCount(this.packStationCount);
      this.sim.reset();
      this.bindSimToWorkspace();
    }

    w.picking.reset();
    for (const op of this.orderPickers) {
      op.asset.group.visible = false;
      op.asset.setLift(0);
      op.asset.setBeacon(false);
      op.load.visible = false;
    }
    this.packing.reset(this.sim);

    if (resetInventory && w.stock) {
      w.stock.reset();
      w.applyStyle();
    }

    this.lastBlockedCount = 0;
    this.cachedAcc = this.sim.wms.computeInventoryAccuracy();
    this.accTick = -1;
    this.tick = -1;
    this.display();
  }

  manual(hit) {
    if (this.running || this.busy) { this.status.textContent = "Finish or reset the current trip first"; return; }
    this.ensureMapHook();
    this.paused = false;
    this.manualActive = true;
    this.w.picking.start(hit);
    if (this.w.picking.active) this.manualCell = this.w.picking.cell;
    else this.manualActive = false;
    this.display();
  }

  syncForklifts(simDt, realDt) {
    for (let i = 0; i < this.orderPickers.length; i++) {
      const fl = this.sim.forklifts[i];
      const view = this.orderPickers[i];
      if (!fl || !fl.active) {
        view.asset.group.visible = false;
        view.asset.setBeacon(false);
        view.load.visible = false;
        continue;
      }
      view.asset.group.visible = true;
      view.asset.group.position.set(fl.x, 0, fl.z);
      // OrderPicker local forward is -Z; sim heading 0 = +X -> rotation.y = heading - Math.PI/2
      view.asset.group.rotation.y = fl.heading - Math.PI / 2;
      view.asset.setLift(Math.max(0, fl.liftY - 0.25));
      view.load.visible = Boolean(fl.carrying);
      view.asset.setDriving(fl.phase === "to_pickup" || fl.phase === "to_drop" || fl.phase === "to_charger" ? 2.2 : 0);
      view.asset.setBeacon(true);
      view.asset.update(simDt, realDt);
    }
  }

  display() {
    if (this.sim.locs !== this.w.locs) {
      this.createSim();
      this.w.stock.reset();
      this.w.applyStyle();
    }
    const sim = this.sim;
    const { kpi, levels } = sim.trueInventory;
    const activePickers = this.w.picking.pickers.filter((p) => p.active);
    const primary = activePickers[0] || null;
    const nextWave = this.data.waves[sim.waveCursor];
    const shownId = primary?.waveId || sim.lastWaveInfo?.waveId || (nextWave ? nextWave[0] : "Complete");
    const shownDate = (primary && sim.activeWaves.get(primary.waveId)?.date) || sim.lastWaveInfo?.date || (nextWave ? nextWave[1] : "");
    const mins = Math.floor(sim.simTime / 60);
    this.play.textContent = (this.running || this.busy) && !this.paused ? "Pause" : "Play";
    const pickerTag = activePickers.length > 1 ? ` · ${activePickers.length} pickers` : "";
    this.panel.querySelector(".fw_clock").textContent =
      "#" + shownId + "  " + String(shownDate || "").replace("T", " ") +
      "  +" + mins + ":" + String(Math.floor(sim.simTime % 60)).padStart(2, "0") + pickerTag;

    let progHtml = "";
    if (primary && !primary.manual && sim.activeWaves.has(primary.waveId)) {
      const tr = sim.activeWaves.get(primary.waveId);
      const done = tr.pickedLines + tr.shortLines;
      const pct = tr.totalLines ? Math.round((100 * done) / tr.totalLines) : 100;
      const avg = sim.completedWaves ? (sim.totalWaveDistance / sim.completedWaves).toFixed(0) : tr.plannedDistance.toFixed(0);
      const timeCmp = sim.completedWaves
        ? `${sim.lastWaveActual.toFixed(0)}s / ${sim.lastWaveIdeal.toFixed(0)}s ideal`
        : `${primary.actualDuration.toFixed(0)}s / ${primary.idealDuration.toFixed(0)}s ideal`;
      progHtml =
        `Wave #${tr.waveId}: <b>${done} / ${tr.totalLines}</b> lines (${primary.trolley.count} on cart)<br>` +
        `<div style="height:4px;background:#cde0de;border-radius:2px;margin:2px 0 4px;overflow:hidden"><div style="height:100%;width:${pct}%;background:#007d73"></div></div>` +
        `Travel: <b>${primary.walkedDistance.toFixed(0)} / ${primary.plannedDistance.toFixed(0)} m</b> &middot; avg ${avg} m<br>` +
        `Wave time: <b>${timeCmp}</b><br>`;
    } else if (sim.lastWaveInfo) {
      const avg = sim.completedWaves ? (sim.totalWaveDistance / sim.completedWaves).toFixed(0) : "0";
      const overhead = sim.lastWaveIdeal > 0 ? Math.max(0, Math.round(100 * (sim.lastWaveActual / sim.lastWaveIdeal - 1))) : 0;
      progHtml =
        `Wave #${sim.lastWaveInfo.waveId}: <b>${sim.lastWaveInfo.done} / ${sim.lastWaveInfo.total}</b> lines<br>` +
        `Last wave: <b>${sim.lastWaveDistance.toFixed(0)} m</b> (avg ${avg} m) &middot; ${sim.lastWaveActual.toFixed(0)}s vs ${sim.lastWaveIdeal.toFixed(0)}s ideal (+${overhead}%)<br>`;
    } else {
      const firstLen = nextWave ? nextWave[2].length : 0;
      progHtml = `Wave #${shownId}: <b>0 / ${firstLen}</b> lines &middot; max ${TROLLEY_CAPACITY}/cart · ${TROLLEY_TOTES} totes<br>`;
    }

    const fleet = sim.traffic.getFleetSummary();
    const waitLabel = fleet.waitTime > 0 && fleet.waitPct < 1 ? "<1%" : `${fleet.waitPct.toFixed(0)}%`;
    const activeWaitTag = fleet.activeBlocked > 0 ? ` · <span style="color:#dc2626"><b>${fleet.activeBlocked} WAIT</b></span>` : "";
    const congLine = (fleet.walkTime + fleet.pickTime + fleet.waitTime) > 0.05
      ? `Traffic: ${fleet.walkPct.toFixed(0)}% walk &middot; ${fleet.pickPct.toFixed(0)}% pick &middot; <b>${waitLabel} wait</b> (${fleet.blockedEvents} blk · ${fleet.waitTime.toFixed(1)}s)${activeWaitTag}<br>`
      : "";

    const openRefills = sim.replenishQueue.length + sim.forklifts.reduce((s, f) => s + (f.service === "replenish" ? f.tasks.length : 0), 0);
    const shortTip = "no pick face / unslotted come from the dataset's slotting, not from stock";
    const shortDetail = kpi.short
      ? ` <span title="${shortTip}">(${kpi.shortWaitingReplenish} wait &middot; ${kpi.shortStockout} out &middot; ${kpi.shortNoPickFace} no pick face &middot; ${kpi.shortUnslotted} unslotted)</span>`
      : "";

    const secBucket = Math.floor(sim.simTime);
    if (secBucket !== this.accTick || !this.cachedAcc) {
      this.accTick = secBucket;
      this.cachedAcc = sim.wms.computeInventoryAccuracy();
    }
    const acc = this.cachedAcc;
    const wm = sim.wms.metrics;
    const cycleAvg = wm.cycleTimeCount ? `${(wm.cycleTimeSum / wm.cycleTimeCount).toFixed(0)}s` : "—";
    const onTime = wm.ordersShipped ? `${Math.round((100 * wm.ordersOnTime) / wm.ordersShipped)}%` : "100%";
    const boOpen = sim.wms.openBackordersCount();
    const ch = sim.wms.computeChannelKpis(sim.simTime);
    const pk = sim.packing;
    const ob = sim.outbound;
    const stgWait = sim.stagingPallets.filter((p) => p.status !== "done").length;
    const d2s = sim.putawaysCompleted ? `${(sim.dockToStockSum / sim.putawaysCompleted).toFixed(0)}s` : "—";
    const battStr = sim.forklifts.map((f) => `${f.id}:${Math.round(f.batteryPct)}%`).join(" ");
    const enabledPk = sim.packStations.slice(0, sim.packStationCount);
    const packUtil = sim.simTime > 0 ? Math.round((100 * enabledPk.reduce((s, x) => s + x.busyTime, 0)) / Math.max(1, sim.simTime * sim.packStationCount)) : 0;

    const truckTip = `Inbound receipts: ${kpi.received} pairs (${kpi.receivedToFace} direct to face); Staging: ${sim.stagingUnits} pairs`;
    this.panel.querySelector(".fw_stats").innerHTML =
      progHtml +
      congLine +
      `<b>${kpi.picked}</b> pairs &middot; ${kpi.filled} filled &middot; <strong title="${shortTip}">${kpi.short} short</strong>${shortDetail}<br>` +
      `Refill/Inb: <b>${openRefills}</b> open &middot; ${kpi.forkliftTrips} trips &middot; <span title="${truckTip}">${kpi.receipts} trk · ${stgWait} stg (${sim.putawaysCompleted} put, d2s ${d2s})</span><br>` +
      `MHE: ${battStr} &middot; Carts ${sim.trolleysInUse}/${sim.config.trolleyPoolSize || 8}<br>` +
      `Pack (${sim.packStationCount}PK, ${packUtil}%): <b>${pk.waitingBoxes}</b> wait · E:${pk.ecomPacked} B:${pk.b2bPacked} · sup ${pk.supplies.cartons}c/${pk.supplies.pallets}p<br>` +
      `Outbound (illus.): Bay A ${ob.bayA.cagesLoaded}cg (${ob.bayA.parcelsInCage}p) · Bay B ${ob.bayB.palletsLoaded}pl (${ob.bayB.cartonsOnPallet}/8) · ${ob.trucksDeparted} dep (${ob.rolledOverCartons} roll)<br>` +
      `WMS: <span title="Inventory record accuracy per SKU-location record (industry IRA). Bay = share of rack bays whose summed qty matches.">IRA <b>${(acc.recordAccuracyPct ?? acc.locationAccuracyPct).toFixed(2)}%</b> rec · ${acc.locationAccuracyPct.toFixed(1)}% bay (${acc.driftRecords ?? acc.driftBins} drift)</span> &middot;${wm.ordersShipped}/${wm.ordersPacked}/${wm.ordersPicked} SO (${cycleAvg}, ${onTime}) &middot; ${boOpen} BO &middot; ${sim.bus.counters.supervisorInterventions} sup<br>` +
      `Channels (inf.): E-com ${ch.ecom.orders} SO (${ch.ecom.lines}L) &middot; B2B ${ch.b2b.orders} SO (${ch.b2b.lines}L)<br>` +
      levels.map((l, i) => "L" + (i + 1) + " " + Math.round(100 * l.qty / l.max) + "%").join(" &nbsp;");

    const logCountEl = this.panel.querySelector("[data-log-count]");
    if (logCountEl) logCountEl.textContent = `(${sim.bus.counters.eventsTotal})`;
    const logListEl = this.panel.querySelector(".fw_log_list");
    if (logListEl) {
      const recent = sim.bus.recentEvents(12).reverse();
      logListEl.innerHTML = recent.length
        ? recent.map((e) => `<div><b>+${e.simTime.toFixed(0)}s</b> [${e.type}] ${e.actorId}: ${e.detail}</div>`).join("")
        : "<div style='color:#64748b'>No events yet</div>";
    }
  }

  getForkliftAgents() {
    return this.sim.forklifts.map((fl, i) => {
      const view = this.orderPickers[i];
      const statusText = fl.service === "putaway" && fl.pallet
        ? `Put-away ${fl.pallet.id} -> ${fl.pallet.targetLoc.id} (L${fl.pallet.targetLevel}) · ${Math.round(fl.batteryPct)}% batt`
        : fl.service === "replenish" && fl.tasks.length
          ? `Refill ${fl.tasks[0].source.loc.id} -> ${fl.tasks[0].target.loc.id} · ${Math.round(fl.batteryPct)}% batt`
          : fl.service === "charge"
            ? `Charging at east bay (${Math.round(fl.batteryPct)}%)`
            : `Idle (${this.sim.replenishQueue.length} refill, ${this.sim.putawayQueue.length} put-away) · ${Math.round(fl.batteryPct)}% batt`;
      return {
        id: fl.id,
        label: `Order Picker ${fl.id}`,
        kind: "forklift",
        color: fl.service === "putaway" ? "#f97316" : "#eab308",
        pos: view.asset.group.position,
        heading: fl.heading,
        active: fl.active,
        visible: view.asset.group.visible,
        isBlocked: fl.active && fl.isBlocked,
        blockedReason: fl.blockedReason,
        statusText: fl.isBlocked ? `${statusText} · WAIT (${fl.blockedReason})` : statusText,
        object: view.asset.group,
      };
    });
  }

  getAgents() {
    return [
      ...this.w.picking.getAgentList(),
      ...this.getForkliftAgents(),
      ...this.packing.getPackerAgents(this.sim),
      this.packing.getDispatchAgent(this.sim),
    ];
  }

  update(dt) {
    this.ensureMapHook();
    if (this.paused) return;
    const w = this.w;

    // 1. Lightweight manual 1-box click pick ("Pick box")
    if (this.manualActive) {
      const step = Math.min(0.25, dt * this.speed);
      w.picking.updateManual(step);
      if (!w.picking.active) {
        this.manualActive = false;
        if (w.picking.job) {
          this.sim.enqueueReplenishment(w.picking.job);
        } else {
          this.status.textContent = "CC-08 · Face still covers demand (no forklift needed)";
        }
        this.display();
      }
      w.hoverDirty = true;
      return;
    }

    const hasBackgroundWork = this.running || this.busy || this.sim.packing.waitingBoxes > 0 ||
      this.sim.packStations.some((s) => s.activeJob) ||
      this.sim.outbound.bayA.truck.state !== "away" ||
      this.sim.outbound.bayB.truck.state !== "away" ||
      this.sim.outbound.bayB.shuttle.active ||
      this.sim.outbound.bayC.truck.state !== "away";
    if (!hasBackgroundWork) return;

    const simDt = dt * this.speed;
    if (this.running) {
      this.sim.advance(simDt);
    } else {
      // Finish active forklifts/manual replenish/packing even when `running` is false
      const prevAuto = this.sim.config.autoRelease;
      this.sim.config.autoRelease = false;
      this.sim.advance(simDt);
      this.sim.config.autoRelease = prevAuto;
    }

    // End Step-wave cleanly once the single wave & its replenishments are complete
    if (
      this.sim.stepping &&
      this.sim.stepDispatched &&
      !this.sim.pendingBatches.length &&
      this.sim.activePickerCount() === 0 &&
      !this.sim.replenishQueue.length &&
      !this.sim.forklifts.some((f) => f.active)
    ) {
      this.running = false;
      this.sim.stepping = false;
      this.display();
    }

    // Synchronise ALL 3D views strictly from WarehouseSim state
    w.picking.syncFromSim(this.sim);
    this.syncForklifts(simDt, dt);
    this.packing.syncFromSim(this.sim, simDt, dt);

    const curBlocked = this.sim.traffic.getFleetSummary().activeBlocked;
    if (this.tick !== Math.floor(this.sim.simTime) || curBlocked !== this.lastBlockedCount) {
      this.tick = Math.floor(this.sim.simTime);
      this.lastBlockedCount = curBlocked;
      this.display();
    }
    w.hoverDirty = true;
  }
}
