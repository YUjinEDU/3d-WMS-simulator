// Browser controller & HUD bridge driving the unified WarehouseSim core (src/core/sim/WarehouseSim.js).
// Zero duplicate simulation logic: Replay calls sim.advance(dt * speed) using canonical FIXED_DT = 0.25 s ticks,
// and synchronises the 3D views (Picking, PackingStation, narrow-aisle order pickers) directly from sim state.
import { CASE_CAPACITY, PICK_CAPACITY } from "./layout";
import { TROLLEY_CAPACITY, TROLLEY_TOTES } from "./routing";
import { PICKER_CSS } from "./Picking";
import { groupStopsForDisplay } from "./PickNumbers";
import PackingStation from "./PackingStation";
import { Recording, playTo } from "../session/recording";
import { engineOptions, profiles } from "../session/scenario";
import { makeOrderPicker, makeCaseLoad } from "./assets";
import {
  FIXED_DT,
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
    this.watch = panel.querySelector("[data-watch]");
    this.watchNote = panel.querySelector("[data-watch-note]");
    this.watch.onchange = () => { this.watchNote.textContent = ""; };
    this.speed = 1;
    this.pickerCount = profiles.browser.pickers;
    this.packStationCount = profiles.browser.packers;
    this.forkliftCount = profiles.browser.forklifts;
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
      forkliftCount: this.forkliftCount,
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
      this.sim.inboundTruck.state !== "away"
    );
  }

  bindUi() {
    const panel = this.panel;
    this.play = panel.querySelector("[data-play]");
    this.play.onclick = () => {
      if (this.sim.stepping) this.recording.issue(this.sim,"continuous");
      if (this.busy || this.running) this.paused = !this.paused;
      else { this.running = true; this.paused = false; }
      this.display();
    };
    panel.querySelector("[data-speed]").onchange = (e) => {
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
      this.recording.issue(this.sim,"step");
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
        this.recording.issue(this.sim,"release");
        this.display();
      };
    }
    const autoBox = panel.querySelector("[data-autorelease]");
    if (autoBox) {
      autoBox.onchange = (e) => {
        this.realismConfig.autoRelease = e.target.checked;
        this.recording.issue(this.sim,"settings",{ autoRelease: e.target.checked });
        this.display();
      };
    }
    const realBox = panel.querySelector("[data-realism]");
    if (realBox) {
      realBox.onchange = (e) => {
        this.realismConfig.enabled = e.target.checked;
        this.recording.issue(this.sim,"settings",{ enabled: e.target.checked });
        this.display();
      };
    }
    panel.querySelectorAll("[data-param]").forEach((inp) => {
      inp.oninput = (e) => {
        const key = e.target.dataset.param;
        const pct = Number(e.target.value);
        this.realismConfig[key] = pct / 100;
        this.recording.issue(this.sim,"settings",{ [key]: pct / 100 });
        const label = panel.querySelector(`[data-val="${key}"]`);
        if (label) label.textContent = pct.toFixed(1) + "%";
      };
    });
    const profSel = panel.querySelector("[data-profile]");
    if (profSel) {
      profSel.onchange = (e) => {
        this.realismConfig.orderProfile = e.target.value;
        this.recording.issue(this.sim,"settings",{ orderProfile: e.target.value });
        this.packing.syncFromSim(this.sim, 0, 0);
        this.display();
      };
    }
    const ecomSlider = panel.querySelector("[data-param-int='ecomMaxLines']");
    if (ecomSlider) {
      ecomSlider.oninput = (e) => {
        const v = Math.round(Number(e.target.value));
        this.realismConfig.ecomMaxLines = v;
        this.recording.issue(this.sim,"settings",{ ecomMaxLines: v });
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
        this.recording.issue(this.sim,"settings",{ locationAccuracyTarget: pct / 100 });
        const lbl = panel.querySelector("[data-val='locationAccuracyTarget']");
        if (lbl) lbl.textContent = pct.toFixed(1) + "%";
      };
    }
    const paramsEl = panel.querySelector(".fw_params_list");
    if (paramsEl) {
      const gradeClass = { A: "a", B: "b", "B-": "bm", C: "c" };
      paramsEl.innerHTML =
        `<p class="fw_legend_note">Source grade: <i class="fw_grade a">A</i> paper <i class="fw_grade b">B</i> vendor/dataset <i class="fw_grade bm">B-</i> small sample <i class="fw_grade c">C</i> rule of thumb</p>` +
        PARAMETER_SPECS.map((s) =>
          `<p title="Range ${s.range[0]}–${s.range[1]} ${s.unit} · ${s.source}"><i class="fw_grade ${gradeClass[s.grade] || "c"}">${s.grade}</i>` +
          `<span>${s.label}${s.role === "benchmark" ? ` <em title="Reference only: not used by the model; compare the simulated output with it by hand">reference only</em>` : ""}</span><b>${s.value} ${s.unit}</b></p>`
        ).join("");
    }
  }

  setPickerCount(n) {
    this.pickerCount = Math.max(1, Math.min(8, Math.round(Number(n) || 1)));
    if (this.sim) this.recording.issue(this.sim,"pickers",this.pickerCount);
    const sel = this.panel.querySelector("[data-pickers]");
    if (sel && Number(sel.value) !== this.pickerCount) sel.value = String(this.pickerCount);
    this.display();
  }

  setPackStationCount(n) {
    this.packStationCount = Math.max(1, Math.min(8, Math.round(Number(n) || 1)));
    if (this.sim) this.recording.issue(this.sim,"packers",this.packStationCount);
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
    this.watchNote.textContent = "";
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

    this.recording = new Recording(this.sim,w.meta.strategy);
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

  loadScenario(initial, file, tick) {
    if (initial.strategy !== this.w.meta.strategy) throw Error("FOOTWEAR-" + initial.strategy + " 창고에서 열어 주세요.");
    const options = engineOptions(initial);
    this.w.nav.clearFollow();
    this.pickerCount = options.pickerCount;
    this.packStationCount = options.packStationCount;
    this.forkliftCount = options.forkliftCount;
    this.realismConfig = buildDefaultParams(options.realism);
    this.sim = null;
    this.reset(true);
    const result = file ? playTo(this.sim,file,tick) : null;
    if (result) {
      this.recording.commands = result.commands;
      this.recording.background = result.background;
    }
    this.realismConfig = {...this.sim.config};
    this.pickerCount = this.sim.pickerCount;
    this.packStationCount = this.sim.packStationCount;
    this.running = !!file;
    this.paused = true;
    this.w.picking.syncFromSim(this.sim);
    this.syncForklifts(0,0);
    this.packing.syncFromSim(this.sim,0,0);
    this.w.hoverDirty = true;
    this.accTick = -1;
    this.display();
    return result;
  }

  manual(hit) {
    if (this.running || this.busy) { this.status.textContent = "Finish or reset the current trip first"; return; }
    this.ensureMapHook();
    this.paused = false;
    this.manualActive = true;
    this.w.picking.start(hit);
    if (this.w.picking.active) {
      this.manualCell = this.w.picking.cell;
      this.recording.unsupported = "수동 상자 피킹은 재현할 수 없습니다. 관찰 기록을 사용하세요.";
    }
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
    // Prefer a picker that is inside an open wave; pickers[0] may be idle between its waves.
    const tracked = this.w.picking.pickers.find(p => p.agentId === this.w.nav.followAgent?.id);
    const primary = (tracked?.active && sim.activeWaves.has(tracked.waveId) && tracked) ||
      activePickers.find((p) => !p.manual && sim.activeWaves.has(p.waveId)) || activePickers[0] || null;
    const nextWave = this.data.waves[sim.waveCursor];
    const shownId = primary?.waveId || sim.lastWaveInfo?.waveId || (nextWave ? nextWave[0] : "Complete");
    const shownDate = (primary && sim.activeWaves.get(primary.waveId)?.date) || sim.lastWaveInfo?.date || (nextWave ? nextWave[1] : "");
    const mins = Math.floor(sim.simTime / 60);
    this.play.textContent = (this.running || this.busy) && !this.paused ? "일시 정지" : "재생";
    const runState = this.panel.querySelector("[data-run-state]");
    const state = this.paused ? "일시 정지" : (this.running || this.busy) ? "재생 중" : "준비";
    if (runState && runState.textContent !== state) runState.textContent = state;
    this.setStat("clock", String(shownDate || "").replace("T", " ") +
      "  +" + mins + ":" + String(Math.floor(sim.simTime % 60)).padStart(2, "0"));

    const set = (k, v) => this.setStat(k, v);
    const avgDist = sim.completedWaves ? `avg ${(sim.totalWaveDistance / sim.completedWaves).toFixed(0)} m` : "";
    if (primary && !primary.manual && sim.activeWaves.has(primary.waveId)) {
      const tr = sim.activeWaves.get(primary.waveId);
      const done = tr.pickedLines + tr.shortLines;
      set("waveLabel", `웨이브 #${tr.waveId}`);
      set("waveLines", `${done} / ${tr.totalLines} 라인`);
      set("waveBar", tr.totalLines ? Math.round((100 * done) / tr.totalLines) : 100);
      const openWaves = sim.activeWaves.size;
      set("waveSub", `피킹 ${tr.pickedLines} · 부족 ${tr.shortLines} · 작업 중 ${activePickers.length}명` +
        (openWaves > 1 ? ` · ${openWaves}개 웨이브 진행 중` : ""));
      set("travel", `${primary.agentId} · ${primary.walkedDistance.toFixed(0)} / ${primary.plannedDistance.toFixed(0)} m${avgDist ? " · " + avgDist : ""}`);
      set("waveTime", sim.completedWaves
        ? `${sim.lastWaveActual.toFixed(0)} s / ${sim.lastWaveIdeal.toFixed(0)} s ideal (last)`
        : `${primary.actualDuration.toFixed(0)} s / ${primary.idealDuration.toFixed(0)} s ideal`);
    } else if (sim.lastWaveInfo) {
      const overhead = sim.lastWaveIdeal > 0 ? Math.max(0, Math.round(100 * (sim.lastWaveActual / sim.lastWaveIdeal - 1))) : 0;
      set("waveLabel", `웨이브 #${sim.lastWaveInfo.waveId}`);
      set("waveLines", `${sim.lastWaveInfo.done} / ${sim.lastWaveInfo.total} 라인`);
      set("waveBar", 100);
      set("waveSub", `피킹 ${sim.lastWaveInfo.done - sim.lastWaveInfo.short} · 부족 ${sim.lastWaveInfo.short} · 완료`);
      set("travel", `${sim.lastWaveDistance.toFixed(0)} m last wave${avgDist ? " · " + avgDist : ""}`);
      set("waveTime", `${sim.lastWaveActual.toFixed(0)} s / ${sim.lastWaveIdeal.toFixed(0)} s ideal (+${overhead}%)`);
    } else {
      set("waveLabel", `웨이브 #${shownId}`);
      set("waveLines", `0 / ${nextWave ? nextWave[2].length : 0} 라인`);
      set("waveBar", 0);
      set("waveSub", `시작 전 · 카트당 최대 ${TROLLEY_CAPACITY}켤레 · 토트 ${TROLLEY_TOTES}개`);
      set("travel", "—");
      set("waveTime", "—");
    }

    const fleet = sim.traffic.getFleetSummary();
    const moving = fleet.walkTime + fleet.pickTime + fleet.waitTime > 0.05;
    set("wait", !moving ? "—" : fleet.waitTime > 0 && fleet.waitPct < 1 ? "<1%" : `${fleet.waitPct.toFixed(0)}%`);
    this.setTileState("wait", !moving ? "" : fleet.waitPct >= 30 ? "alert" : fleet.waitPct >= 15 ? "warn" : "");
    set("split", moving ? `${fleet.walkPct.toFixed(0)}% 이동 · ${fleet.pickPct.toFixed(0)}% 피킹 · ${fleet.waitPct.toFixed(0)}% 대기` : "—");
    set("blocked", `${fleet.blockedEvents}건 · ${fleet.waitTime.toFixed(0)} s${fleet.activeBlocked > 0 ? ` · ${fleet.activeBlocked}명 대기 중` : ""}`);

    const openRefills = sim.replenishQueue.length + sim.forklifts.reduce((s, f) => s + (f.service === "replenish" ? f.tasks.length : 0), 0);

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

    const ira = acc.recordAccuracyPct ?? acc.locationAccuracyPct;

    // Headline tiles
    set("picked", kpi.picked);
    set("short", kpi.short);
    this.setTileState("short", kpi.short > 0 ? "warn" : "");
    set("shipped", wm.ordersShipped);
    set("ira", `${ira.toFixed(1)}%`);
    set("packq", pk.waitingBoxes);

    // Picking & traffic
    set("carts", `${sim.trolleysInUse} / ${sim.config.trolleyPoolSize || 8} 사용 중`);
    // Stock & replenishment
    set("shortWhy", kpi.short
      ? `${kpi.shortWaitingReplenish} 보충 대기 · ${kpi.shortStockout} 품절 · ${kpi.shortNoPickFace} 피킹 위치 없음 · ${kpi.shortUnslotted} 미배치`
      : "none");
    set("refill", `${openRefills}건 · 지게차 ${kpi.forkliftTrips}회`);
    set("inbound", `${kpi.receipts}대 · ${stgWait} 팔레트 대기 · ${sim.putawaysCompleted} 적치 완료 · 입고→적치 ${d2s}`);
    set("mhe", battStr || "—");
    set("fill", levels.map((l, i) => `L${i + 1} ${Math.round((100 * l.qty) / l.max)}%`).join(" · "));
    set("iraDetail", `${ira.toFixed(2)}% records · ${acc.locationAccuracyPct.toFixed(1)}% bays · ${acc.driftRecords ?? acc.driftBins} drifted`);
    // Packing & shipping
    set("pack", `${sim.packStationCount}대 · 가동률 ${packUtil}%`);
    set("packed", `${pk.ecomPacked} e-com · ${pk.b2bPacked} B2B`);
    set("supplies", `${pk.supplies.cartons} 상자 · 팔레트 ${pk.supplies.pallets}개`);
    set("orders", `${wm.ordersShipped} 출고 / ${wm.ordersPacked} 포장 / ${wm.ordersPicked} 피킹 · 소요 ${cycleAvg} · ${onTime} on time`);
    set("backorders", `${boOpen}건 · 관리자 조치 ${sim.bus.counters.supervisorInterventions}건`);
    set("channels", `E-com ${ch.ecom.orders} orders (${ch.ecom.lines} lines) · B2B ${ch.b2b.orders} (${ch.b2b.lines})`);
    set("outbound", `A: ${ob.bayA.cagesLoaded} cages (${ob.bayA.parcelsInCage} parcels) · B: ${ob.bayB.palletsLoaded} pallets (${ob.bayB.cartonsOnPallet}/8) · ${ob.trucksDeparted} departed, ${ob.rolledOverCartons} rolled over`);

    set("logCount", `(${sim.bus.counters.eventsTotal})`);
  }

  // Writes a [data-k] display hook only when its value changed (display() runs every frame).
  setStat(k, value) {
    if (!this.statCache) { this.statCache = new Map(); this.statEls = new Map(); }
    if (this.statCache.get(k) === value) return;
    this.statCache.set(k, value);
    let el = this.statEls.get(k);
    if (!el) this.statEls.set(k, (el = this.panel.querySelector(k === "clock" ? ".fw_clock" : k === "logCount" ? "[data-log-count]" : `[data-k="${k}"]`)));
    if (!el) return;
    if (k === "waveBar") el.style.width = value + "%";
    else el.textContent = value;
  }

  setTileState(k, state) {
    const tile = this.panel.querySelector(`[data-tile="${k}"]`);
    if (tile && tile.dataset.state !== state) tile.dataset.state = state;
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

  // Watch at fixed-step boundaries even when a fast frame contains several ticks.
  // The observer never issues commands. Reproduction ends at the recorded tick.
  advanceObserved(seconds) {
    const sim = this.sim, mode = this.watch.value;
    if (!mode) {
      this.recording.advance(sim,seconds,!this.running);
      return seconds;
    }
    const initialShort = sim.trueInventory.kpi.short;
    const wait = p => p.active && p.isBlocked ? sim.traffic.waitState.get(p.id)?.blockedFor || 0 : 0;
    const limit = Number(mode);
    const prior = mode==="short" ? null : sim.pickers.map(wait);
    let elapsed=0;
    while (elapsed < seconds) {
      const step=Math.min(seconds-elapsed,FIXED_DT);
      elapsed+=step;
      if (!this.recording.advance(sim,step,!this.running)) continue;
      let reason="";
      if (!prior) {
        if (sim.trueInventory.kpi.short > initialShort) reason="피킹 부족 발생";
      } else {
        for (let i=0;i<sim.pickers.length;i++) {
          const duration=wait(sim.pickers[i]);
          if (prior[i]<limit && duration>=limit) {
            reason=sim.pickers[i].id+" 교통 대기 "+limit+"초";
            break;
          }
          prior[i]=duration;
        }
      }
      if (reason) {
        this.paused=true;
        this.watchNote.textContent=reason+" · "+sim.simTime+"초에 자동 정지";
        break;
      }
    }
    return elapsed;
  }

  update(dt) {
    this.ensureMapHook();
    if (this.paused) return;
    if (this.watchNote.textContent) this.watchNote.textContent="";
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

    const simDt = this.advanceObserved(dt * this.speed);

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
      this.recording.issue(this.sim,"continuous");
      this.display();
    }

    // Synchronise ALL 3D views strictly from WarehouseSim state
    w.picking.syncFromSim(this.sim);
    this.syncForklifts(simDt, dt);
    this.packing.syncFromSim(this.sim, simDt, dt);

    const curBlocked = this.sim.traffic.getFleetSummary().activeBlocked;
    if (this.tick !== this.sim.tickCount || curBlocked !== this.lastBlockedCount) {
      this.tick = this.sim.tickCount;
      this.lastBlockedCount = curBlocked;
      this.display();
    }
    w.hoverDirty = true;
  }
}
