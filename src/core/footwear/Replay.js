// Browser controller & HUD bridge driving the unified WarehouseSim core (src/core/sim/WarehouseSim.js).
// Zero duplicate simulation logic: Replay calls sim.advance(dt * speed) using canonical FIXED_DT = 0.25 s ticks,
// and synchronises the 3D views (Picking, PackingStation, narrow-aisle order pickers) directly from sim state.
import { waitLabel } from "../session/labels";
import { CASE_CAPACITY, PICK_CAPACITY } from "./layout";
import { TROLLEY_CAPACITY, TROLLEY_TOTES } from "./routing";
import { PICKER_CSS } from "./Picking";
import { groupStopsForDisplay } from "./PickNumbers";
import PackingStation from "./PackingStation";
import { Recording, playTo } from "../session/recording";
import { endOf, clockOf } from "../session/yourDay";
import { engineOptions, profiles } from "../session/scenario";
import { RunLog } from "../session/runLog";
import { makeOrderPicker, makeCaseLoad } from "./assets";
import { makeSideTransfer, syncLift, liftText } from "./sideTransfer";
import { t, has } from "../words";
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
    this.noteUntil = 0; // ms: a note given while it plays stays this long
    this.watch.onchange = () => { this.watchNote.textContent = ""; };
    this.speed = 1;
    // A day of the visitor's own (src/core/OwnDay.js, docs/design/see-your-day.md): what readDay gave. It plays on a sim built with that day, which a plain
    // reset() would rebuild from the waves that came in; so Reset, Replay and Play after the end all start it again with loadScenario (startDay).
    this.day = null;
    this.dayEnded = false;
    this.onDayEnd = null; // called once with endOf(sim, day) when the try's last tick is reached
    this.onDayStart = null; // called when the day starts again (Reset, Replay)
    this.onDaySeeking = null; // called with how far the day is played to its moment (0 to 1), without drawing
    this.onDaySeen = null; // called once the day stands at its moment
    this.dayRun = 0; // which start of the day is current: a Reset while the day is still being played to its moment ends the older one
    this.seeking = false;
    this.pickerCount = profiles.browser.pickers;
    this.packStationCount = profiles.browser.packers;
    this.forkliftCount = profiles.browser.forklifts;
    this.mapWrapped = false;
    this.realismConfig = buildDefaultParams({packFlow:profiles.browser.packFlow});

    // Two narrow-aisle man-up order pickers (1.00 m wide: fit 1.47 m CAD aisles & lift to Level 4)
    this.orderPickers = [0, 1].map((idx) => {
      const op = makeOrderPicker({ operator: true, variant: idx });
      const load = makeCaseLoad({ cases: 4 });
      op.setLoad(load);
      load.visible = false;
      op.group.visible = false; // hidden when idle at t=0 -> 0 extra overview draw calls
      w.scene.add(op.group);
      return { asset: op, load, side: makeSideTransfer(op) };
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
      floor: w.floor,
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
        onPickerReturn: (sp) => w.picking.handleReturn(sp),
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
    this.log = new RunLog(this.sim);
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
      if (this.day && this.dayEnded) { this.startDay(true); return; }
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
    panel.querySelector("[data-reset]").onclick = () => (this.day ? this.startDay(false) : this.reset(true));
    panel.querySelector("[data-replay]").onclick = () => {
      if (this.day) { this.startDay(true); return; }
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
        `<p class="fw_legend_note">${t("rp.param.legend")}</p>` +
        PARAMETER_SPECS.map((s) =>
          `<p title="${t("rp.param.range", { min: s.range[0], max: s.range[1], unit: s.unit, source: s.source })}"><i class="fw_grade ${gradeClass[s.grade] || "c"}">${s.grade}</i>` +
          `<span>${has("param." + s.key) ? t("param." + s.key) : s.label}${s.role === "benchmark" ? ` <em title="${t("rp.param.referenceTip")}">${t("rp.param.reference")}</em>` : ""}</span><b>${s.value} ${s.unit}</b></p>`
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

  showPackStations(n) {
    this.packStationCount = n;
    const sel = this.panel.querySelector("[data-packers]");
    if (sel && Number(sel.value) !== n) sel.value = String(n);
  }

  setPackStationCount(n) {
    this.packStationCount = Math.max(1, Math.min(8, Math.round(Number(n) || 1)));
    if (this.sim) this.recording.issue(this.sim,"packers",this.packStationCount);
    this.showPackStations(this.packStationCount);
    // The line flow: no more than there is room for in this run; the rest comes with a reset.
    const now = this.sim && this.sim.line ? this.sim.packStationCount : this.packStationCount;
    if (now < this.packStationCount) {
      this.watchNote.textContent = t("rp.watch.benches", { now });
      this.noteUntil = performance.now() + 8000;
    }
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
    const { x: mx, z: mz } = w.mapView;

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

    // The benches of the line flow stand where their number at the start puts them: another number, another hall.
    if (!this.sim || this.sim.locs !== w.locs || (this.sim.line && this.packStationCount !== this.sim.packStationCount)) {
      this.createSim();
    } else {
      this.sim.setRealismConfig(this.realismConfig);
      this.sim.setPickerCount(this.pickerCount);
      this.sim.setPackStationCount(this.packStationCount);
      this.sim.reset();
      this.bindSimToWorkspace();
    }
    if (this.sim.packStationCount !== this.packStationCount) this.showPackStations(this.sim.packStationCount);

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
    if (initial.strategy !== this.w.meta.strategy) throw Error(t("rp.err.strategy", { strategy: initial.strategy }));
    const options = engineOptions(initial);
    this.w.nav.clearFollow();
    this.pickerCount = options.pickerCount;
    this.packStationCount = options.packStationCount;
    this.forkliftCount = options.forkliftCount;
    this.realismConfig = buildDefaultParams(options.realism);
    this.sim = null;
    this.reset(true);
    const result = file ? playTo(this.sim,file,tick,sim=>this.log.observe(sim)) : null;
    if (result) {
      this.recording.commands = result.commands;
      this.recording.background = result.background;
    }
    this.dayEnded = false;
    if (file?.day) this.recording.stopAt = file.endTick; // a day of one's own ends where its try ended, at any speed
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

  /**
   * The visitor's own day from its first tick: Reset (play false: standing at the start) and Replay (true). A day with a moment (the answer to "Why are we late?")
   * is played to that tick without drawing, in pieces so that the card can say how far it is, and stands there; it returns a promise then.
   */
  startDay(play) {
    const d = this.day, run = ++this.dayRun, moment = d.moment && d.moment.tick > 0 ? d.moment : null;
    this.seeking = false;
    this.loadScenario(d.initial, d.file, 0);
    this.paused = !play || !!moment;
    if (this.onDayStart) this.onDayStart();
    this.showPackStations(this.sim.packStationCount);
    const pickers = this.panel.querySelector("[data-pickers]");
    if (pickers) pickers.value = String(this.sim.pickerCount);
    this.display();
    if (!moment) return undefined;
    this.seeking = true;
    return this.seek(moment.tick, run).then((reached) => {
      if (!reached || run !== this.dayRun) return;
      this.seeking = false;
      this.w.picking.syncFromSim(this.sim);
      this.syncForklifts(0, 0);
      this.packing.syncFromSim(this.sim, 0, 0);
      this.w.hoverDirty = true;
      this.accTick = -1;
      this.paused = !play;
      this.display();
      if (this.onDaySeen) this.onDaySeen();
    });
  }

  /** Plays the day to `tick` with nothing drawn, about 25 ms at a time between frames; false when another start of the day came meanwhile. */
  seek(tick, run) {
    return new Promise((done) => {
      const step = () => {
        if (run !== this.dayRun) return done(false);
        const began = performance.now();
        do this.advanceObserved(Math.min(tick - this.sim.tickCount, 120) * FIXED_DT); while (this.sim.tickCount < tick && performance.now() - began < 25);
        if (this.onDaySeeking) this.onDaySeeking(Math.min(1, this.sim.tickCount / tick));
        if (this.sim.tickCount >= tick) return done(true);
        setTimeout(step, 0);
      };
      step();
    });
  }

  /** At the try's last tick: pause and say what the run ended as, once. */
  checkDayEnd() {
    if (!this.day || this.dayEnded || this.sim.tickCount < this.day.file.endTick) return;
    this.dayEnded = true;
    this.paused = true;
    this.display();
    if (this.onDayEnd) this.onDayEnd(endOf(this.sim, this.day));
  }

  manual(hit) {
    if (this.running || this.busy) { this.status.textContent = t("rp.busy"); return; }
    this.ensureMapHook();
    this.paused = false;
    this.manualActive = true;
    this.w.picking.start(hit);
    if (this.w.picking.active) {
      this.manualCell = this.w.picking.cell;
      this.recording.unsupported = t("rp.manual.unsupported");
    }
    else this.manualActive = false;
    this.display();
  }

  syncForklifts(simDt, realDt) {
    for (let i = 0; i < this.orderPickers.length; i++) {
      const fl = this.sim.forklifts[i];
      const view = this.orderPickers[i];
      if (!fl) {
        view.asset.group.visible = false;
        view.asset.setBeacon(false);
        view.load.visible = false;
        continue;
      }
      view.asset.group.visible = true;
      // Between the last tick and this one, as the pickers are drawn; a truck off duty stays where it is parked.
      const k = Math.max(0, Math.min(1, (this.sim._accum || 0) / FIXED_DT)), turn = fl.heading - fl.prevHeading;
      view.asset.group.position.set(fl.prevX + (fl.x - fl.prevX) * k, 0, fl.prevZ + (fl.z - fl.prevZ) * k);
      // OrderPicker local forward is -Z; sim heading 0 = +X -> rotation.y = heading - Math.PI/2
      view.asset.group.rotation.y = fl.prevHeading + Math.atan2(Math.sin(turn), Math.cos(turn)) * k - Math.PI / 2;
      syncLift(view,fl,this.sim,simDt,realDt);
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
    if (this.watchConfig !== sim.config) {
      this.watchConfig = sim.config;
      this.watch.querySelector('[value="rack"]').disabled = sim.config.liftRule !== "two-stop";
      this.watch.querySelector('[value="handoff"]').disabled = !sim.traffic.packLine;
      if (this.watch.selectedOptions[0]?.disabled) this.watch.value = "";
    }
    const activePickers = this.w.picking.pickers.filter((p) => p.active);
    // Prefer a picker that is inside an open wave; pickers[0] may be idle between its waves.
    const tracked = this.w.picking.pickers.find(p => p.agentId === this.w.nav.followAgent?.id);
    const primary = (tracked?.active && sim.activeWaves.has(tracked.waveId) && tracked) ||
      activePickers.find((p) => !p.manual && sim.activeWaves.has(p.waveId)) || activePickers[0] || null;
    const nextWave = this.data.waves[sim.waveCursor];
    const shownId = primary?.waveId || sim.lastWaveInfo?.waveId || (nextWave ? nextWave[0] : t("rp.done"));
    const mins = Math.floor(sim.simTime / 60);
    // the visitor's own day has no dates, only the clock of its file (none without one: the seconds below say how far it is)
    const shownDate = this.day ? (clockOf(sim.simTime / 60, this.day.origin) || "") : (primary && sim.activeWaves.get(primary.waveId)?.date) || sim.lastWaveInfo?.date || (nextWave ? nextWave[1] : "");
    this.play.textContent = (this.running || this.busy) && !this.paused ? t("rp.pause") : t("ws.play");
    const runState = this.panel.querySelector("[data-run-state]");
    const state = this.paused ? t("rp.state.paused") : (this.running || this.busy) ? t("rp.state.running") : t("ws.state.ready");
    if (runState && runState.textContent !== state) runState.textContent = state;
    this.setStat("clock", String(shownDate || "").replace("T", " ") +
      "  +" + mins + ":" + String(Math.floor(sim.simTime % 60)).padStart(2, "0"));

    const set = (k, v) => this.setStat(k, v);
    const avgDist = sim.completedWaves ? t("rp.avg", { distance: (sim.totalWaveDistance / sim.completedWaves).toFixed(0) }) : "";
    if (primary && !primary.manual && sim.activeWaves.has(primary.waveId)) {
      const tr = sim.activeWaves.get(primary.waveId);
      const done = tr.pickedLines + tr.shortLines;
      set("waveLabel", t("rp.wave", { waveId: tr.waveId }));
      set("waveLines", t("rp.wave.lines", { done, totalLines: tr.totalLines }));
      set("waveBar", tr.totalLines ? Math.round((100 * done) / tr.totalLines) : 100);
      const openWaves = sim.activeWaves.size;
      set("waveSub", t("rp.wave.sub", { pickedLines: tr.pickedLines, shortLines: tr.shortLines, count: activePickers.length, more: openWaves > 1 ? t("rp.waves.open", { count: openWaves }) : "" }));
      set("travel", `${primary.agentId} · ${primary.walkedDistance.toFixed(0)} / ${primary.plannedDistance.toFixed(0)} m${avgDist ? " · " + avgDist : ""}`);
      set("waveTime", sim.completedWaves
        ? t("rp.time.last", { actual: sim.lastWaveActual.toFixed(0), ideal: sim.lastWaveIdeal.toFixed(0) })
        : t("rp.time.now", { actual: primary.actualDuration.toFixed(0), ideal: primary.idealDuration.toFixed(0) }));
    } else if (sim.lastWaveInfo) {
      const overhead = sim.lastWaveIdeal > 0 ? Math.max(0, Math.round(100 * (sim.lastWaveActual / sim.lastWaveIdeal - 1))) : 0;
      set("waveLabel", t("rp.wave", { waveId: sim.lastWaveInfo.waveId }));
      set("waveLines", t("rp.wave.lines2", { done: sim.lastWaveInfo.done, total: sim.lastWaveInfo.total }));
      set("waveBar", 100);
      set("waveSub", t("rp.wave.done", { picked: sim.lastWaveInfo.done - sim.lastWaveInfo.short, short: sim.lastWaveInfo.short }));
      set("travel", t("rp.travel.last", { distance: sim.lastWaveDistance.toFixed(0), avg: avgDist ? " · " + avgDist : "" }));
      set("waveTime", t("rp.time.last2", { actual: sim.lastWaveActual.toFixed(0), ideal: sim.lastWaveIdeal.toFixed(0), overhead }));
    } else {
      set("waveLabel", t("rp.wave", { waveId: shownId }));
      set("waveLines", t("rp.wave.zero", { total: nextWave ? nextWave[2].length : 0 }));
      set("waveBar", 0);
      set("waveSub", t("rp.wave.before", { capacity: TROLLEY_CAPACITY, totes: TROLLEY_TOTES }));
      set("travel", "—");
      set("waveTime", "—");
    }

    const fleet = sim.traffic.getFleetSummary();
    const moving = fleet.walkTime + fleet.pickTime + fleet.waitTime > 0.05;
    set("wait", !moving ? "—" : fleet.waitTime > 0 && fleet.waitPct < 1 ? "<1%" : `${fleet.waitPct.toFixed(0)}%`);
    this.setTileState("wait", !moving ? "" : fleet.waitPct >= 30 ? "alert" : fleet.waitPct >= 15 ? "warn" : "");
    set("split", moving ? t("rp.split", { walk: fleet.walkPct.toFixed(0), pick: fleet.pickPct.toFixed(0), wait: fleet.waitPct.toFixed(0) }) : "—");
    set("blocked", t("rp.blocked", { count: fleet.blockedEvents, seconds: fleet.waitTime.toFixed(0), active: fleet.activeBlocked > 0 ? t("rp.blocked.active", { activeBlocked: fleet.activeBlocked }) : "" }));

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
    set("carts", t("rp.carts", { used: sim.trolleysInUse, total: sim.config.trolleyPoolSize || 8 }));
    // Stock & replenishment
    set("shortWhy", kpi.short
      ? t("rp.shortWhy", { waitingReplenish: kpi.shortWaitingReplenish, stockout: kpi.shortStockout, noPickFace: kpi.shortNoPickFace, unslotted: kpi.shortUnslotted })
      : t("mv.none"));
    set("refill", t("rp.refill", { openRefills, forkliftTrips: kpi.forkliftTrips }));
    set("inbound", t("rp.inbound", { receipts: kpi.receipts, stgWait, putawaysCompleted: sim.putawaysCompleted, d2s }));
    set("mhe", battStr || "—");
    set("fill", levels.map((l, i) => `L${i + 1} ${Math.round((100 * l.qty) / l.max)}%`).join(" · "));
    set("iraDetail", t("rp.ira", { pct: ira.toFixed(2), locPct: acc.locationAccuracyPct.toFixed(1), drift: acc.driftRecords ?? acc.driftBins }));
    // Packing & shipping
    set("pack", t("rp.pack", { packStationCount: sim.packStationCount, packUtil }));
    set("packed", t("rp.packed", { ecomPacked: pk.ecomPacked, b2bPacked: pk.b2bPacked }));
    set("supplies", t("rp.supplies", { cartons: pk.supplies.cartons, pallets: pk.supplies.pallets }));
    set("orders", t("rp.orders", { ordersShipped: wm.ordersShipped, ordersPacked: wm.ordersPacked, ordersPicked: wm.ordersPicked, cycleAvg, onTime }));
    set("backorders", t("rp.backorders", { boOpen, supervisorInterventions: sim.bus.counters.supervisorInterventions }));
    set("channels", t("rp.channels", { ecomOrders: ch.ecom.orders, ecomLines: ch.ecom.lines, storeOrders: ch.b2b.orders, storeLines: ch.b2b.lines }));
    set("outbound", t("rp.outbound", { cagesLoaded: ob.bayA.cagesLoaded, parcelsInCage: ob.bayA.parcelsInCage, palletsLoaded: ob.bayB.palletsLoaded, cartonsOnPallet: ob.bayB.cartonsOnPallet, trucksDeparted: ob.trucksDeparted, rolledOverCartons: ob.rolledOverCartons }));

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
        ? t("rp.fl.putaway", { id: fl.pallet.id, target: fl.pallet.targetLoc.id })
        : fl.service === "replenish" && fl.tasks.length
          ? liftText(fl)
          : fl.service === "charge"
            ? t("rp.fl.charge", { pct: Math.round(fl.batteryPct) })
            : t("rp.fl.idle", { refills: this.sim.replenishQueue.length, putaways: this.sim.putawayQueue.length });
      return {
        id: fl.id,
        label: t("rp.fl.label", { id: fl.id }),
        kind: "forklift",
        color: fl.service === "putaway" ? "#f97316" : "#eab308",
        pos: view.asset.group.position,
        heading: fl.heading,
        active: fl.active,
        visible: view.asset.group.visible,
        isBlocked: fl.active && fl.isBlocked,
        blockedReason: fl.blockedReason,
        statusText: fl.isBlocked ? `${statusText} · ${waitLabel(fl.blockedReason)}` : statusText,
        object: view.asset.group,
      };
    });
  }

  getAgents() {
    return [
      ...this.w.picking.getAgentList(),
      ...this.getForkliftAgents(),
      ...this.packing.getPackerAgents(this.sim),
      ...this.packing.getDockAgents(this.sim),
      this.packing.getDispatchAgent(this.sim),
    ];
  }

  // Watch at fixed-step boundaries even when a fast frame contains several ticks.
  // The observer never issues commands. Reproduction ends at the recorded tick.
  advanceObserved(seconds) {
    const sim = this.sim, mode = this.watch.value;
    const initialShort = sim.trueInventory.kpi.short;
    // Same clock as the seconds on screen. The engine's own counter restarts every tick of some stops.
    const wait = p => this.log.current.get(p.id)?.seconds || 0;
    const limit = Number(mode);
    const prior = limit>0 ? sim.pickers.map(wait) : null;
    let elapsed=0;
    while (elapsed < seconds) {
      const step=Math.min(seconds-elapsed,FIXED_DT);
      elapsed+=step;
      if (!this.recording.advance(sim,step,!this.running)) continue;
      this.log.observe(sim);
      if (!mode) continue;
      let reason="";
      if (mode==="handoff" || mode==="rack") {
        reason=this.observeTransfer(mode);
      } else if (!prior) {
        if (sim.trueInventory.kpi.short > initialShort) reason=t("rp.watch.short");
      } else {
        for (let i=0;i<sim.pickers.length;i++) {
          const duration=wait(sim.pickers[i]);
          if (prior[i]<limit && duration>=limit) {
            reason=t("rp.watch.wait", { id: sim.pickers[i].id, limit });
            break;
          }
          prior[i]=duration;
        }
      }
      if (reason) {
        this.paused=true;
        this.watchNote.textContent=t("rp.watch.paused", { reason, simTime: sim.simTime });
        break;
      }
    }
    return elapsed;
  }

  // Stop once per visit. A resumed run must not stop again on the same box.
  observeTransfer(mode) {
    const sim=this.sim, w=this.w;
    const point=(x,y,z)=>w.camera.position.clone().set(x,y,z);
    if (mode==="handoff") {
      const p=sim.pickers.find(p=>p.phase==="unload" && p.elapsed===0 && p.allocator.totalBoxes);
      const state=p && sim.unloadState(p);
      if (!state) return "";
      const {x,z}=sim.packStations[state.table];
      w.flyTo(point(x-3.6,2.6,z-2.6),point(x-1,.9,z-1));
      return t("rp.watch.handoff", { id: p.id, bench: state.table+1, total: state.total });
    }
    const fl=sim.forklifts.find(f=>f.rackVisit?.pickup && f.rackVisit.level>=3 && f.elapsed===0);
    if (!fl) return "";
    const r=fl.rackVisit;
    const dir=Math.cos(fl.heading)<0 ? -1 : 1;
    w.flyTo(point(fl.x+dir*3.4,r.height+.85,fl.z),point(fl.x,r.height,fl.z));
    return t("rp.watch.rack", { id: fl.id, locId: r.locId });
  }

  // Pause, then run tick by tick until test(sim) holds, at most `limit` seconds. False when it never did. An automatic
  // stop chosen under the settings ends it too.
  runUntil(test, limit) {
    let met = false;
    this.paused = false;
    for (let s = 0; s < limit && !met && !this.paused; s += FIXED_DT) {
      this.advanceObserved(FIXED_DT);
      met = test(this.sim);
    }
    this.paused = true;
    this.syncViews(FIXED_DT, FIXED_DT);
    this.display();
    return met;
  }

  // Synchronise ALL 3D views strictly from WarehouseSim state
  syncViews(simDt, dt) {
    this.w.picking.syncFromSim(this.sim);
    this.syncForklifts(simDt, dt);
    this.packing.syncFromSim(this.sim, simDt, dt);
    this.w.hoverDirty = true;
  }

  update(dt) {
    this.ensureMapHook();
    if (this.paused || this.seeking) return;
    if (this.watchNote.textContent && performance.now() > this.noteUntil) this.watchNote.textContent="";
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
          this.status.textContent = t("rp.cc08.enough");
        }
        this.display();
      }
      w.hoverDirty = true;
      return;
    }

    const hasBackgroundWork = this.running || this.busy || this.sim.packing.waitingBoxes > 0 ||
      this.sim.packStations.some((s) => s.activeJob) || this.sim.packersBusy() ||
      this.sim.outbound.bayA.truck.state !== "away" ||
      this.sim.outbound.bayB.truck.state !== "away" ||
      this.sim.outbound.bayB.shuttle.active ||
      this.sim.outbound.bayC.truck.state !== "away" ||
      // packFlow "line": cartons on the line and dock workers move on after the packers are done, trucks are called early
      Boolean(this.sim.line && (this.sim.line.belt.items.length || this.sim.line.workers.some((d) => d.phase !== "idle") ||
        [this.sim.inboundTruck, this.sim.outbound.bayB.truck, this.sim.outbound.bayC.truck].some((t) => t.phase && t.phase !== "away")));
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

    this.syncViews(simDt, dt);
    this.checkDayEnd();

    const curBlocked = this.sim.traffic.getFleetSummary().activeBlocked;
    if (this.tick !== this.sim.tickCount || curBlocked !== this.lastBlockedCount) {
      this.tick = this.sim.tickCount;
      this.lastBlockedCount = curBlocked;
      this.display();
    }
  }
}
