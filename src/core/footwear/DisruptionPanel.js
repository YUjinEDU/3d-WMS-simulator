import { FIXED_DT } from "../sim";
import { kinds, states, minutes, describe } from "../session/disruptionText";
import { time } from "../session/labels";

const TICKS = 60/FIXED_DT;
// Schedule, withdraw and end disturbances of the run on screen, or compare a run with and without one.
export function bindDisruptions(dialog, t, {note, changed, compare}) {
  const pane = document.createElement("section");
  pane.className = "wm_compare wm_disrupt";
  pane.hidden = true;
  pane.innerHTML = `
    <h3>장애 실험 <span data-now></span></h3>
    <form>
      <label>종류<select data-kind></select></label>
      <label data-target-label>대상<select data-target></select></label>
      <label data-sku-label>SKU<input data-sku list="disrupt_skus" maxlength="60" size="14"><datalist id="disrupt_skus"></datalist></label>
      <label data-amount-label><span></span><input data-amount type="number"></label>
      <label>시작 (분 뒤)<input data-after type="number" min="0" max="600" step="0.5" value="1" required></label>
      <label data-length-label>지속 (분)<input data-length type="number" min="0.5" max="240" step="0.5" value="15"></label>
      <button class="accent">장애 없는 경우와 비교</button>
      <button type="button" data-apply>현재 실행에 넣기</button>
    </form>
    <p data-effect></p>
    <h3>이 실행의 장애</h3>
    <div data-list><table><thead><tr><th>번호</th><th>장애</th><th>시작</th><th>해제</th><th>상태</th><th>영향</th><th>남은 작업</th><th>회복까지</th><th></th></tr></thead><tbody></tbody></table></div>
    <p>회복까지는 해제 시점부터 이 장애로 끊긴 작업이 모두 끝날 때까지의 시간입니다. 전체 대기나 처리량이 예전 수준으로 돌아왔다는 뜻은 아닙니다. 넣지 않으면 어떤 실행에도 장애가 생기지 않습니다.</p>
    <button data-return>실험 목록으로</button>`;
  const body = dialog.querySelector(".wh_session_body");
  body.after(pane);
  const q = s=>pane.querySelector(s), kind = q("[data-kind]"), target = q("[data-target]"), amount = q("[data-amount]");
  for (const [k,{name}] of Object.entries(kinds)) kind.add(new Option(name,k));
  const zone = id=>t.w.zoneName(id);

  function targets() {
    const {sim} = t;
    if (kind.value === "aisle") {
      const ids = new Set(sim.locs.filter(l=>Math.abs(sim.T.z(l.aisleY)-sim.io.z) > 1).map(l=>sim.traffic.aisleIdAt(l.sx,sim.T.z(l.aisleY))).filter(Boolean));
      return [...ids].map(id=>[id,zone(id)]).sort((a,b)=>a[1].localeCompare(b[1],"ko",{numeric:true}));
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
    q("[data-amount-label] span").textContent = {stock:"켤레",burst:"웨이브",lag:"확정마다 늦는 시간 (초)"}[k] || "";
    q("[data-effect]").textContent = kinds[k].rule;
  }
  kind.onchange = choices;
  function value() {
    const k = kind.value, start = t.sim.tickCount+Math.round(q("[data-after]").valueAsNumber*TICKS);
    const v = {kind:k,start};
    if (k !== "burst") v.end = start+Math.round(q("[data-length]").valueAsNumber*TICKS);
    if (k === "stock") v.target = q("[data-sku]").value.trim(); else if (!q("[data-target-label]").hidden) v.target = target.value;
    if (!amount.disabled) v.amount = amount.valueAsNumber;
    return v;
  }
  function list() {
    q("[data-now]").textContent = "현재 +"+time(t.sim.simTime);
    const rows = (t.sim.disruptions?.list || []).map(e=>{
      const tr = document.createElement("tr"), at = tick=>tick == null ? "—" : "+"+time(tick*FIXED_DT);
      const cells = [e.id,describe(e,zone),at(e.startedAt ?? e.start),at(e.endedAt ?? e.end),states[e.state],
        e.startedAt == null ? "—" : kinds[e.kind].affected+" "+e.affected,e.state === "recovering" ? t.sim.disruptionBacklog(e) : "—",
        e.recoveredAt == null ? "—" : minutes(e.recoveredAt-e.endedAt)+"분"];
      for (const c of cells) tr.insertCell().textContent = c;
      const act = tr.insertCell();
      if (e.state === "scheduled" || e.state === "active") {
        const b = document.createElement("button");
        b.textContent = e.state === "scheduled" ? "예약 취소" : "지금 해제";
        b.onclick = ()=>{ if (send("restore",e.id)) note(describe(e,zone)+(e.state === "cancelled" ? " 예약을 취소했습니다." : "을(를) 해제합니다. 창을 닫고 재생하세요.")); };
        act.append(b);
      }
      return tr;
    });
    if (!rows.length) {
      const tr = document.createElement("tr"), td = tr.insertCell();
      td.colSpan = 9; td.textContent = "넣은 장애가 없습니다.";
      rows.push(tr);
    }
    q("tbody").replaceChildren(...rows);
  }
  function send(type, v) {
    try { t.recording.issue(t.sim,type,v); } catch (err) { note(err.message); return false; }
    changed();
    list();
    return true;
  }
  q("[data-apply]").onclick = ()=>{
    if (!q("form").reportValidity()) return;
    const v = value();
    if (send("disrupt",v)) note(describe(v,zone)+" 예약했습니다. 창을 닫고 재생하면 "+time(v.start*FIXED_DT)+"에 시작합니다.");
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
    if (!q("datalist").childElementCount) q("datalist").append(...[...t.sim.trueInventory.sku.keys()].sort().map(k=>new Option(k)));
    body.hidden = true;
    pane.hidden = false;
    choices(); list();
    note("현재 실행에 넣으면 저장 파일에도 남아 그대로 재현됩니다.");
    kind.focus();
  }
  dialog.querySelector("[data-disrupt]").onclick = show;
}
