import { roles, roleView } from "../session/roleView";
import { exportRows } from "./csv";
import { t, num, shown } from "../words";

// A separate workspace drawn only from roleView(). While it is open the researcher screens are not shown or updated,
// so nothing here depends on hiding single fields.
const LIMIT = 200;
export function bindRoles(w, root, el, reopen, onRoleChange) {
  const select = document.createElement("select");
  select.dataset.role = "";
  select.setAttribute("aria-label",t("role.label"));
  select.append(...Object.entries(roles).map(([k,name])=>new Option(name,k)));
  el.querySelector("[data-home]").before(select);
  const pane = document.createElement("section");
  pane.className = "wm_role";
  pane.innerHTML = `
    <div class="role_bar"><strong></strong><label data-who>${t("kind.picker")} <select aria-label="${t("role.picker.label")}"></select></label>
      <button data-role-run></button><button data-role-back>${t("role.back")}</button><button data-role-restore hidden>${t("role.restore")}</button><span data-role-time></span><button data-role-csv>${t("mon.csv")}</button></div>
    <div class="role_tabs" role="group" aria-label="${t("role.tabs")}"></div>
    <div class="role_find"><label>${t("mon.search")} <input type="search" maxlength="80"></label><span role="status"></span></div>
    <p class="role_note"></p>
    <div class="role_rows" tabindex="0" aria-label="${t("role.results")}"><table><thead></thead><tbody></tbody></table></div>`;
  el.append(pane);
  const q = s=>pane.querySelector(s), who = q("[data-who] select"), find = q("input"), session = w.timeline.session;
  let role = "researcher", subject = "P1", tab, focus = null, tableNow, lastTick, lastSim, lastDraw = 0, drawn;

  function draw() {
    const {sim} = w;
    lastSim = sim; lastTick = sim.tickCount; lastDraw = performance.now();
    const count = Math.max(sim.pickerCount,...sim.pickers.map((p,i)=>p.active ? i+1 : 0));
    if (who.length !== count) who.replaceChildren(...sim.pickers.slice(0,count).map(p=>new Option(p.id,p.id)));
    if (![...who.options].some(o=>o.value === subject)) subject = "P1";
    who.value = subject;
    q("[data-who]").hidden = role !== "picker";
    const view = roleView(sim,role,subject);
    tableNow = view.tables.find(t=>t.id === tab) || view.tables[0];
    tab = tableNow.id;
    const term = find.value.trim().toLowerCase();
    const rows = tableNow.rows.filter(r=>!term || r.values.join(" ").toLowerCase().includes(term));
    const known = !focus ? "" : view.tables.some(t=>t.rows.some(r=>r.task === focus)) ? t("role.focus.in", { focus }) : t("role.focus.out", { focus });
    q("strong").textContent = t("role.screen", { role: roles[role] });
    q("[data-role-time]").textContent = "+"+time(view.time);
    q("[data-role-back]").disabled = !sim.tickCount;
    q("[data-role-restore]").hidden = !session.canRestore();
    q(".role_note").textContent = tableNow.note;
    q("[role=status]").textContent = t("role.count", { count: rows.length, more: rows.length > LIMIT ? t("role.limit", { limit: LIMIT }) : "", known });
    const next = JSON.stringify([role,subject,tab,focus,rows.slice(0,LIMIT)]);
    if (next === drawn) return;
    drawn = next;
    const pressed = q(".role_tabs").contains(document.activeElement);
    q(".role_tabs").replaceChildren(...view.tables.map(t=>{
      const b = document.createElement("button");
      b.type = "button"; b.dataset.roleTab = t.id;
      b.textContent = t.title+" "+(["me","summary"].includes(t.id) ? "" : num(t.rows.length));
      b.setAttribute("aria-pressed",String(t === tableNow));
      b.onclick = ()=>{ tab = t.id; find.value = ""; q(".role_rows").scrollTop = 0; draw(); };
      return b;
    }));
    if (pressed) q(".role_tabs [aria-pressed=true]").focus();
    const cells = (tag,values)=>{ const tr = document.createElement("tr"); for (const v of values) { const c = document.createElement(tag); c.textContent = v; tr.append(c); } return tr; };
    q("thead").replaceChildren(cells("th",tableNow.columns));
    q("tbody").replaceChildren(...rows.slice(0,LIMIT).map(r=>{
      const tr = cells("td",r.values);
      if (r.task && r.task === focus) tr.setAttribute("aria-selected","true");
      return tr;
    }));
    if (!rows.length) q("tbody").replaceChildren(cells("td",[t("role.empty")]));
  }
  const time = s=>t("role.time", { min: Math.floor(s/60), sec: String(Math.floor(s%60)).padStart(2,"0") });
  function open(next, task = null, actor = null) {
    if (task) focus = task;
    if (actor) subject = actor;
    role = select.value = next;
    const on = role !== "researcher";
    root.classList.toggle("role_view",on);
    onRoleChange();
    for (const child of root.children) if (child !== el) child.inert = on;
    drawn = null;
    find.value = "";
    if (on) { if (task) tab = role === "picker" ? "list" : role === "operator" ? "tasks" : "exceptions"; draw(); q("tr[aria-selected]")?.scrollIntoView({block:"nearest"}); }
    else { focus = null; reopen(); }
  }
  select.onchange = ()=>open(select.value);
  who.onchange = ()=>{ subject = who.value; onRoleChange(); draw(); };
  find.oninput = draw;
  const play = w.timeline.panel.querySelector("[data-play]");
  q("[data-role-run]").onclick = ()=>play.click();
  const jump = fn => ()=>{ try { fn(); draw(); } catch (err) { q("[role=status]").textContent = shown(err.message); } };
  q("[data-role-back]").onclick = jump(()=>session.back(60));
  q("[data-role-restore]").onclick = jump(()=>session.restore());
  q("[data-role-csv]").onclick = ()=>exportRows(role+"-"+tableNow.id+"-"+lastTick,[tableNow.columns,...tableNow.rows.map(r=>r.values)]);
  // Returns true while a role view is open: the caller must not update anything else.
  return {open, current:()=>({role,subject}), update() {
    if (role === "researcher") return false;
    if (q("[data-role-run]").textContent !== play.textContent) q("[data-role-run]").textContent = play.textContent;
    if (lastSim !== w.sim || (lastTick !== w.sim.tickCount && (w.timeline.paused || performance.now()-lastDraw > 750))) draw();
    return true;
  }};
}
