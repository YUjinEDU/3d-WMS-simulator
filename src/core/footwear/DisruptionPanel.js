import { FIXED_DT } from "../sim";
import { kinds, states, minutes, describe } from "../session/disruptionText";
import { time } from "../session/labels";
import { t, getLang, shown } from "../words";

const TICKS = 60/FIXED_DT;
// Schedule, withdraw and end disturbances of the run on screen, or compare a run with and without one.
export function bindDisruptions(dialog, tl, {note, changed, compare}) {
  const pane = document.createElement("section");
  pane.className = "wm_compare wm_disrupt";
  pane.hidden = true;
  pane.innerHTML = `
    <h3>${t("dp.title")} <span data-now></span></h3>
    <form>
      <label>${t("dp.kind")}<select data-kind></select></label>
      <label data-target-label>${t("dp.target")}<select data-target></select></label>
      <label data-sku-label>SKU<input data-sku list="disrupt_skus" maxlength="60" size="14"><datalist id="disrupt_skus"></datalist></label>
      <label data-amount-label><span></span><input data-amount type="number"></label>
      <label>${t("dp.after")}<input data-after type="number" min="0" max="600" step="0.5" value="1" required></label>
      <label data-length-label>${t("dp.length")}<input data-length type="number" min="0.5" max="240" step="0.5" value="15"></label>
      <button class="accent">${t("dp.compare")}</button>
      <button type="button" data-apply>${t("dp.apply")}</button>
    </form>
    <p data-effect></p>
    <h3>${t("dp.list")}</h3>
    <div data-list><table><thead><tr><th>${t("dp.col.no")}</th><th>${t("dp.col.disruption")}</th><th>${t("dp.col.start")}</th><th>${t("dp.col.end")}</th><th>${t("mon.state")}</th><th>${t("dp.col.effect")}</th><th>${t("dp.col.left")}</th><th>${t("dp.col.recover")}</th><th></th></tr></thead><tbody></tbody></table></div>
    <p>${t("dp.note")}</p>
    <button data-return>${t("dp.back")}</button>`;
  const body = dialog.querySelector(".wh_session_body");
  body.after(pane);
  const q = s=>pane.querySelector(s), kind = q("[data-kind]"), target = q("[data-target]"), amount = q("[data-amount]");
  for (const [k,{name}] of Object.entries(kinds)) kind.add(new Option(name,k));
  const zone = id=>tl.w.zoneName(id);

  function targets() {
    const {sim} = tl;
    if (kind.value === "aisle") {
      const ids = new Set(sim.locs.filter(l=>Math.abs(sim.T.z(l.aisleY)-sim.io.z) > 1).map(l=>sim.traffic.aisleIdAt(l.sx,sim.T.z(l.aisleY))).filter(Boolean));
      return [...ids].map(id=>[id,zone(id)]).sort((a,b)=>a[1].localeCompare(b[1],getLang(),{numeric:true}));
    }
    const list = {picker:sim.pickers.slice(0,sim.pickerCount),forklift:sim.forklifts,station:sim.packStations.slice(0,sim.packStationCount)}[kind.value] || [];
    return list.map(a=>[a.id,a.id]);
  }
  function choices() {
    const k = kind.value, list = targets();
    target.replaceChildren(...list.map(([id,name])=>new Option(name,id)));
    q("[data-target-label]").hidden = !list.length;
    q("[data-sku-label]").hidden = k !== "stock";
    q("[data-sku]").required = k === "stock";
    q("[data-length-label]").hidden = k === "burst";
    const range = {stock:[1,36,12],burst:[1,5,2],lag:[5,900,60]}[k];
    q("[data-amount-label]").hidden = !range;
    amount.disabled = !range;
    if (range) [amount.min,amount.max,amount.value] = range;
    q("[data-amount-label] span").textContent = {stock:t("unit.pairs"),burst:t("unit.waves"),lag:t("dp.lag")}[k] || "";
    q("[data-effect]").textContent = kinds[k].rule;
  }
  kind.onchange = choices;
  function value() {
    const k = kind.value, start = tl.sim.tickCount+Math.round(q("[data-after]").valueAsNumber*TICKS);
    const v = {kind:k,start};
    if (k !== "burst") v.end = start+Math.round(q("[data-length]").valueAsNumber*TICKS);
    if (k === "stock") v.target = q("[data-sku]").value.trim(); else if (!q("[data-target-label]").hidden) v.target = target.value;
    if (!amount.disabled) v.amount = amount.valueAsNumber;
    return v;
  }
  function list() {
    q("[data-now]").textContent = t("dp.now", { time: time(tl.sim.simTime) });
    const rows = (tl.sim.disruptions?.list || []).map(e=>{
      const tr = document.createElement("tr"), at = tick=>tick == null ? "—" : "+"+time(tick*FIXED_DT);
      const cells = [e.id,describe(e,zone),at(e.startedAt ?? e.start),at(e.endedAt ?? e.end),states[e.state],
        e.startedAt == null ? "—" : kinds[e.kind].affected+" "+e.affected,e.state === "recovering" ? tl.sim.disruptionBacklog(e) : "—",
        e.recoveredAt == null ? "—" : t("common.minutes", { minutes: minutes(e.recoveredAt-e.endedAt) })];
      for (const c of cells) tr.insertCell().textContent = c;
      const act = tr.insertCell();
      if (e.state === "scheduled" || e.state === "active") {
        const b = document.createElement("button");
        b.textContent = e.state === "scheduled" ? t("dp.cancel") : t("dp.release");
        b.onclick = ()=>{ if (send("restore",e.id)) note(t(e.state === "cancelled" ? "dp.cancelled" : "dp.released", { what: describe(e,zone) })); };
        act.append(b);
      }
      return tr;
    });
    if (!rows.length) {
      const tr = document.createElement("tr"), td = tr.insertCell();
      td.colSpan = 9; td.textContent = t("dp.none");
      rows.push(tr);
    }
    q("tbody").replaceChildren(...rows);
  }
  function send(type, v) {
    try { tl.recording.issue(tl.sim,type,v); } catch (err) { note(shown(err.message)); return false; }
    changed();
    list();
    return true;
  }
  q("[data-apply]").onclick = ()=>{
    if (!q("form").reportValidity()) return;
    const v = value();
    if (send("disrupt",v)) note(t("dp.scheduled", { what: describe(v,zone), time: time(v.start*FIXED_DT) }));
  };
  q("form").onsubmit = e=>{
    e.preventDefault();
    const v = value();
    back();
    compare(v,describe(v,zone)+" · "+time(v.start*FIXED_DT)+(v.end ? " ~ "+time(v.end*FIXED_DT) : ""));
  };
  function back() { pane.hidden = true; body.hidden = false; }
  q("[data-return]").onclick = back;
  dialog.addEventListener("close",()=>{ if (!dialog.open) back(); });
  function show() {
    if (!q("datalist").childElementCount) q("datalist").append(...[...tl.sim.trueInventory.sku.keys()].sort().map(k=>new Option(k)));
    body.hidden = true;
    pane.hidden = false;
    choices(); list();
    note(t("dp.saved"));
    kind.focus();
  }
  dialog.querySelector("[data-disrupt]").onclick = show;
}
