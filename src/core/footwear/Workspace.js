import { Vector3 } from "three";
import Replay from "./Replay";
import { CASE_CAPACITY, PICK_CAPACITY, SMALL_PER_LARGE } from "./layout";
import Picking from "./Picking";
import { bindObservation } from "./Observation";
import { bindInspector } from "./Inspector";
import { bindSession } from "./SessionPanel";
import { bindMonitor } from "./Monitor";
import { planView, zoneNames } from "../session/floorPlan";
import { t } from "../words";

export function setupWorkspace(w) {
  const tools = document.createElement("div");
  tools.className = "fw_tools";
  // Display hooks: Replay.display() fills every [data-k] by key; the markup is built once so open
  // sections and hover tooltips survive each refresh.
  const row = (k, label, tip = "") => `<dt${tip ? ` title="${tip}"` : ""}>${label}</dt><dd data-k="${k}"></dd>`;
  const tile = (k, label, tip) => `<div class="fw_tile" data-tile="${k}" title="${tip}"><b data-k="${k}">–</b><span>${label}</span></div>`;
  const options = (values, selected, fmt) => values.map(v => `<option value="${v}"${v === selected ? " selected" : ""}>${fmt(v)}</option>`).join("");
  tools.innerHTML = `
    <header class="studio_strip"><span data-run-state>${t("ws.state.ready")}</span><span class="fw_clock"></span></header>
    <section class="fw_control">
      <button data-play class="fw_primary">${t("ws.play")}</button><button data-reset title="${t("ws.reset.tip")}">${t("ws.reset")}</button>
      <label>${t("ws.speed")}<select data-speed aria-label="${t("ws.speed")}">${options([0.25, 1, 5, 20, 60, 100], 1, s => s + "×")}</select></label>
      <label>${t("ws.pickers")}<select data-pickers aria-label="${t("ws.pickers")}">${options([1, 2, 3, 4, 5, 6, 7, 8], 3, String)}</select></label>
      <label title="${t("ws.benches")}">${t("ws.benches.short")}<select data-packers aria-label="${t("ws.benches")}">${options([1, 2, 3, 4, 5, 6, 7, 8], 4, String)}</select></label>
    </section>
    <div role="status" data-watch-note></div>
    <section class="fw_run">
      <section class="fw_wave">
        <p><span data-k="waveLabel"></span><b data-k="waveLines"></b></p>
        <span class="fw_bar"><i data-k="waveBar"></i></span>
        <small data-k="waveSub"></small>
        <section class="fw_follow_row">
          <label>${t("ws.follow")} <select data-track-picker aria-label="${t("ws.follow")}"></select></label>
          <button type="button" data-track-top disabled>${t("ws.top")}</button>
        </section>
        <small data-picker-progress></small>
        <button type="button" data-next-bin hidden title="${t("ws.nextbin.tip")}"></button>
        <button type="button" data-next-order hidden>${t("ws.nextorder")}</button>
      </section>
      <section class="fw_stats">
        ${tile("picked", t("ws.tile.picked"), t("ws.tile.picked.tip"))}
        ${tile("wait", t("ws.tile.wait"), t("ws.tile.wait.tip"))}
        ${tile("short", t("ws.tile.short"), t("ws.tile.short.tip"))}
        ${tile("shipped", t("ws.tile.shipped"), t("ws.tile.shipped.tip"))}
        ${tile("ira", t("ws.tile.ira"), t("ws.tile.ira.tip"))}
        ${tile("packq", t("ws.tile.packq"), t("ws.tile.packq.tip"))}
      </section>
    </section>
    <section class="fw_find">
      <form><button type="button" data-collapse aria-label="${t("ws.panel.collapse")}" aria-expanded="true">&#9776;</button><input aria-label="${t("ws.find.label")}" placeholder="${t("ws.find.placeholder")}" maxlength="32"><button>${t("ws.find.go")}</button></form>
      <output aria-live="polite"></output>
      <button type="button" data-find-drift title="${t("ws.drift.tip")}">${t("ws.drift")}</button>
      <button type="button" data-session>${t("ws.session")}</button>
      <div class="fw_focus"></div>
      <details class="fw_sec fw_cells" hidden>
        <summary></summary>
        <small>${t("ws.cells.note")}</small>
        <button type="button" data-only-drift aria-pressed="false">${t("ws.cells.only")}</button>
        <div><table><thead><tr><th>SKU</th><th>${t("ws.cells.real")}</th><th>WMS</th><th title="${t("ws.cells.reserved.tip")}">${t("ws.cells.reserved")}</th><th title="${t("ws.cells.replen.tip")}">${t("ws.cells.replen")}</th></tr></thead><tbody></tbody></table></div>
      </details>
    </section>
    <details class="fw_sec fw_observe"><summary>${t("ws.obs.title")}</summary>
      <button type="button" data-capture>${t("ws.obs.capture")}</button>
      <button type="button" data-copy disabled>${t("ws.obs.copy")}</button>
      <small role="status" data-copy-note>${t("ws.obs.note")}</small>
      <textarea data-observation hidden readonly rows="8" aria-label="${t("ws.obs.title")}"></textarea>
    </details>
    <details class="fw_sec" data-sec="pick"><summary>${t("ws.sec.pick")}</summary><dl>
      ${row("travel", t("ws.row.travel"), t("ws.row.travel.tip"))}
      ${row("waveTime", t("ws.row.waveTime"), t("ws.row.waveTime.tip"))}
      ${row("split", t("ws.row.split"), t("ws.row.split.tip"))}
      ${row("blocked", t("ws.row.blocked"), t("ws.row.blocked.tip"))}
      ${row("carts", t("ws.row.carts"), t("ws.row.carts.tip"))}
    </dl></details>
    <details class="fw_sec" data-sec="stock"><summary>${t("ws.sec.stock")}</summary><dl>
      ${row("shortWhy", t("ws.row.shortWhy"), t("ws.row.shortWhy.tip"))}
      ${row("refill", t("ws.row.refill"), t("ws.row.refill.tip"))}
      ${row("inbound", t("ws.row.inbound"), t("ws.row.inbound.tip"))}
      ${row("mhe", t("ws.row.mhe"), t("ws.row.mhe.tip"))}
      ${row("fill", t("ws.row.fill"), t("ws.row.fill.tip"))}
      ${row("iraDetail", t("ws.row.iraDetail"), t("ws.row.iraDetail.tip"))}
    </dl></details>
    <details class="fw_sec" data-sec="ship"><summary>${t("ws.sec.ship")}</summary><dl>
      ${row("pack", t("ws.row.pack"), t("ws.row.pack.tip"))}
      ${row("packed", t("ws.row.packed"), t("ws.row.packed.tip"))}
      ${row("supplies", t("ws.row.supplies"), t("ws.row.supplies.tip"))}
      ${row("orders", t("ws.row.orders"), t("ws.row.orders.tip"))}
      ${row("backorders", t("ws.row.backorders"), t("ws.row.backorders.tip"))}
      ${row("channels", t("ws.row.channels"), t("ws.row.channels.tip"))}
      ${row("outbound", t("ws.row.outbound"), t("ws.row.outbound.tip"))}
    </dl></details>
    <details class="fw_sec" open><summary>${t("ws.sec.plan")}</summary><canvas width="340" height="360"></canvas></details>
    <details class="fw_sec fw_supervisor"><summary>${t("ws.sec.settings")}</summary>
      <label class="wm_watch">${t("ws.watch")}
        <select data-watch>
          <option value="">${t("ws.watch.off")}</option>
          <option value="short">${t("ws.watch.short")}</option>
          <option value="handoff">${t("ws.watch.handoff")}</option>
          <option value="rack">${t("ws.watch.rack")}</option>
          <option value="10">${t("ws.watch.wait10")}</option>
          <option value="30">${t("ws.watch.wait30")}</option>
        </select>
      </label>
      <div class="fw_sup_row">
        <button type="button" data-release>${t("ws.release")}</button><button data-step title="${t("ws.step.tip")}">${t("ws.step")}</button>
        <label><input type="checkbox" data-autorelease checked> ${t("ws.autorelease")}</label>
        <label><input type="checkbox" data-realism checked> ${t("ws.realism")}</label>
      </div>
      <div class="fw_sup_params">
        <label>${t("ws.profile")} <select data-profile aria-label="${t("ws.profile")}"><option value="omnichannel" selected>${t("ws.profile.omni")}</option><option value="b2b_store">${t("ws.profile.store")}</option><option value="ecom">${t("ws.profile.ecom")}</option></select></label>
        <label>${t("ws.param.ecomMaxLines")} <input type="range" data-param-int="ecomMaxLines" min="1" max="6" step="1" value="3"><span data-val="ecomMaxLines">3L</span></label>
        <label>${t("ws.param.wrongScan")} <input type="range" data-param="wrongScanProb" min="0" max="15" step="0.5" value="2.5"><span data-val="wrongScanProb">2.5%</span></label>
        <label>${t("ws.param.unrecorded")} <input type="range" data-param="unrecordedMoveProb" min="0" max="10" step="0.4" value="0.8"><span data-val="unrecordedMoveProb">0.8%</span></label>
        <label>${t("ws.param.accuracy")} <input type="range" data-param-acc="locationAccuracyTarget" min="98.0" max="99.5" step="0.1" value="99.0"><span data-val="locationAccuracyTarget">99.0%</span></label>
      </div>
    </details>
    <button data-events>${t("ws.events")} <span data-log-count>(0)</span></button>
    <details class="fw_sec fw_more"><summary>${t("ws.sec.more")}</summary>
      <p class="fw_row"><button data-pick aria-pressed="false" title="${t("ws.pick.tip")}">${t("ws.pick")}</button><button data-replay title="${t("ws.replay.tip")}">${t("ws.replay")}</button></p>
      <details class="fw_params"><summary>${t("ws.params")}</summary><div class="fw_params_list"></div></details>
      <details><summary>${t("ws.dims")}</summary>${t("ws.dims.bay")}<br>${t("ws.dims.levels")}<br>${t("ws.dims.shoe")}<br>${t("ws.dims.large")}</details>
    </details>`;
  w.container.appendChild(tools);
  const collapse = tools.querySelector("[data-collapse]");
  collapse.onclick = () => collapse.setAttribute("aria-expanded", String(!tools.classList.toggle("compact")));
  const status = tools.querySelector("output");
  const picking = w.picking = new Picking(w, status);
  const pick = tools.querySelector("[data-pick]");
  pick.onclick = () => {
    w.selecting = !w.selecting;
    pick.setAttribute("aria-pressed", String(w.selecting));
    status.textContent = w.selecting ? t("ws.pick.hint") : "";
    if (w.selecting && w.viewMode !== "boxes") document.querySelector(".footwear_legend [data-view=boxes]").click();
  };
  const timeline = w.timeline = new Replay(w, tools, status);
  w.zoneName = zoneNames(w.sim);
  bindObservation(tools, timeline, w.nav);
  bindSession(tools, timeline);
  const inspect = bindInspector(tools, w);
  const monitor = bindMonitor(w,tools);
  w.updateMonitor = () => {inspect(w.focus);monitor();};
  const canvas = w.renderer.domElement;
  let down;
  canvas.addEventListener("pointerdown", e => { down = e; });
  canvas.addEventListener("click", e => {
    if (!w.selecting || w.nav.mode !== "orbit" || !down || Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 5) return;
    timeline.manual(w.hitAt(e));
  });
  tools.querySelector("form").onsubmit = event => {
    event.preventDefault();
    const input = tools.querySelector("form input");
    const id = input.value.trim().toUpperCase();
    const loc = w.locs.find(l => l.id === id);
    if (!loc) { status.textContent = t("ws.find.unknown", { id }); return; }
    if (w.faded(loc)) document.querySelector(".footwear_legend [data-mode=real]").click();
    input.blur();
    status.textContent = t("ws.find.found", { id: loc.id, level: loc.level, v: loc.id === "K-23-40" ? t("ws.find.estimated") : "" });
    w.inspectLocation(loc);
  };
  const map = tools.querySelector("canvas");
  const ctx = map.getContext("2d");
  const { west, east, north, south } = w.building.bounds;
  const { scale, x, z } = w.mapView = planView(w.building.bounds, 340, 360);
  const direction = new Vector3();
  return () => {
    const f = w.focus;
    w.updateMonitor();
    tools.querySelector(".fw_focus").textContent = f ? f.id + " | " + f.pairs +
      (f.level < 3 ? t("ws.focus.small", { capacity: PICK_CAPACITY }) : t("ws.focus.large", { capacity: CASE_CAPACITY * SMALL_PER_LARGE, cartons: f.cartons.length, cartonCapacity: CASE_CAPACITY })) : "";
    ctx.clearRect(0, 0, 340, 360);
    ctx.fillStyle = "#e1e9ec";
    ctx.fillRect(x(west), z(north), (east - west) * scale, (south - north) * scale);
    ctx.fillStyle = "#698294";
    w.bays.forEach(b => ctx.fillRect(x(b.x0), z(b.z) - 2, (b.x1 - b.x0) * scale, 4));
    ctx.fillStyle = "#00867d";
    ctx.fillRect(x(w.io.x) - 5, z(w.io.z) - 5, 10, 10);
    ctx.font = "bold 19px Arial";
    ctx.fillText("I/O", x(w.io.x) + 9, z(w.io.z) + 17);
    if (picking.active || timeline.service) {
      const p = timeline.service ? timeline.lift.position : picking.rig.position;
      ctx.fillStyle = "#ef7e18";
      ctx.beginPath(); ctx.arc(x(p.x), z(p.z), 8, 0, Math.PI * 2); ctx.fill();
    }
    const pos = w.camera.position;
    if (w.camera.isOrthographicCamera) {
      const cx = x(pos.x), cz = z(pos.z);
      const rw = (w.camera.right - w.camera.left) * scale;
      const rh = (w.camera.top - w.camera.bottom) * scale;
      ctx.save();
      ctx.strokeStyle = "#0069da";
      ctx.fillStyle = "rgba(0, 105, 218, 0.12)";
      ctx.lineWidth = 2.5;
      ctx.fillRect(cx - rw / 2, cz - rh / 2, rw, rh);
      ctx.strokeRect(cx - rw / 2, cz - rh / 2, rw, rh);
      ctx.restore();
    } else {
      w.camera.getWorldDirection(direction);
      ctx.save();
      ctx.translate(Math.max(10, Math.min(330, x(pos.x))), Math.max(12, Math.min(348, z(pos.z))));
      ctx.rotate(Math.atan2(direction.x, -direction.z));
      ctx.fillStyle = "#0069da";
      ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(10, 10); ctx.lineTo(0, 6); ctx.lineTo(-10, 10); ctx.fill();
      ctx.restore();
    }
  };
}
