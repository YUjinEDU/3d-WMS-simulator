import { Vector3 } from "three";
import Replay from "./Replay";
import { CASE_CAPACITY, PICK_CAPACITY, SMALL_PER_LARGE } from "./layout";
import Picking from "./Picking";

export function setupWorkspace(w) {
  const tools = document.createElement("div");
  tools.className = "fw_tools";
  tools.innerHTML = `
    <form><button type="button" data-collapse aria-label="Toggle controls" aria-expanded="true">&#9776;</button><input aria-label="Location ID" placeholder="Find location · A-14-11" maxlength="32"><button>Find</button></form>
    <div><button data-pick aria-pressed="false">Pick box</button><button data-replay>Replay</button><button data-reset>Reset</button></div>
    <section class="fw_inventory"><b>SYNTHETIC STOCK</b> &middot; 1 pair / box
      <div class="fw_clock"></div>
      <div class="fw_control"><button data-play>Play</button><button data-step>Step wave</button>
      <select data-speed aria-label="Simulation speed">${[1,5,20,60,100].map(s => `<option value="${s}">${s}x</option>`).join("")}</select>
      <select data-pickers aria-label="Picker count" title="Concurrent pickers (1-8)">${[1,2,3,4,5,6,7,8].map(n => `<option value="${n}"${n===3?" selected":""}>${n}P</option>`).join("")}</select>
      <select data-packers aria-label="Packing station count" title="Active packing stations (1-8; E-com + B2B split)">${[1,2,3,4,5,6,7,8].map(n => `<option value="${n}"${n===4?" selected":""}>${n}PK</option>`).join("")}</select></div>
      <div class="fw_stats"></div>
    </section>
    <details><summary>Dimensions (m)</summary>Bay 3.66 &times; 1.52<br>Levels 1-2 / 3-4: 1.03 / 1.79<br>Box 0.381 &times; 0.381 &times; 0.152<br>Case 0.787 &times; 0.470 &times; 0.416</details>
    <div class="fw_focus"></div>
    <output aria-live="polite"></output>
    <details class="fw_supervisor"><summary>Supervisor &amp; Realism</summary>
      <div class="fw_sup_row">
        <button type="button" data-release>Release wave</button>
        <label><input type="checkbox" data-autorelease checked> Auto-release</label>
        <label><input type="checkbox" data-realism checked> Realism</label>
      </div>
      <div class="fw_sup_params">
        <label>Channel <select data-profile aria-label="Order channel profile"><option value="omnichannel" selected>Omnichannel (inferred)</option><option value="b2b_store">B2B Store</option><option value="ecom">E-Com Parcel</option></select></label>
        <label>E-com &le; <input type="range" data-param-int="ecomMaxLines" min="1" max="6" step="1" value="3"><span data-val="ecomMaxLines">3L</span></label>
        <label>Wrong scan <input type="range" data-param="wrongScanProb" min="0" max="15" step="0.5" value="2.5"><span data-val="wrongScanProb">2.5%</span></label>
        <label>Unrecorded <input type="range" data-param="unrecordedMoveProb" min="0" max="10" step="0.4" value="0.8"><span data-val="unrecordedMoveProb">0.8%</span></label>
        <label>Loc. acc. <input type="range" data-param-acc="locationAccuracyTarget" min="98.0" max="99.5" step="0.1" value="99.0"><span data-val="locationAccuracyTarget">99.0%</span></label>
      </div>
    </details>
    <details class="fw_params"><summary>Parameters (A/B/C)</summary><div class="fw_params_list" style="max-height:150px;overflow-y:auto;font-size:10.5px;line-height:1.35"></div></details>
    <details class="fw_log"><summary>Event log <span data-log-count>(0)</span></summary><div class="fw_log_list" style="max-height:140px;overflow-y:auto;font-size:11px;line-height:1.35;font-family:monospace"></div></details>
    <details open><summary>Floor map</summary><canvas width="340" height="360"></canvas></details>`;
  w.container.appendChild(tools);
  const collapse = tools.querySelector("[data-collapse]");
  collapse.onclick = () => collapse.setAttribute("aria-expanded", String(!tools.classList.toggle("compact")));
  const status = tools.querySelector("output");
  const picking = w.picking = new Picking(w, status);
  const pick = tools.querySelector("[data-pick]");
  pick.onclick = () => {
    w.selecting = !w.selecting;
    pick.setAttribute("aria-pressed", String(w.selecting));
    status.textContent = w.selecting ? "Simulation · click a level 1 or 2 box" : "Simulation | selection off";
    if (w.selecting && w.viewMode !== "boxes") document.querySelector(".footwear_legend [data-view=boxes]").click();
  };
  const timeline = w.timeline = new Replay(w, tools, status);
  const canvas = w.renderer.domElement;
  let down;
  canvas.addEventListener("pointerdown", e => { down = e; });
  canvas.addEventListener("click", e => {
    if (!w.selecting || w.nav.mode !== "orbit" || !down || Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 5) return;
    timeline.manual(w.hitAt(e));
  });
  tools.querySelector("form").onsubmit = event => {
    event.preventDefault();
    const input = tools.querySelector("input");
    const id = input.value.trim().toUpperCase();
    const loc = w.locs.find(l => l.id === id);
    if (!loc) { status.textContent = "No mapped location for " + id; return; }
    if (w.faded(loc)) document.querySelector(".footwear_legend [data-mode=real]").click();
    input.blur();
    status.textContent = loc.id + " · level " + loc.level + (loc.id === "K-23-40" ? " (inferred)" : "");
    w.inspectLocation(loc);
  };
  const map = tools.querySelector("canvas");
  const ctx = map.getContext("2d");
  const { west, east, north, south } = w.building.bounds;
  const scale = Math.min(310 / (east - west), 330 / (south - north));
  const x = v => 170 + (v - (east + west) / 2) * scale;
  const z = v => 180 + (v - (north + south) / 2) * scale;
  const direction = new Vector3();
  return () => {
    const f = w.focus;
    tools.querySelector(".fw_focus").textContent = f ? f.id + " | " + f.pairs +
      (f.level < 3 ? ` / ${PICK_CAPACITY} pairs` : ` / ${CASE_CAPACITY * SMALL_PER_LARGE} pairs | ` + f.cartons.length + ` / ${CASE_CAPACITY} cases`) : "";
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
