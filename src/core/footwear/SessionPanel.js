import { bindComparison } from "./ComparisonPanel";
import { bindDisruptions } from "./DisruptionPanel";
import { bindRepeat } from "./RepeatPanel";
import { FORMAT } from "../session/findings";
import { validate, initialOf } from "../session/recording";
import { normalize } from "../session/scenario";
import { rules } from "../session/ruleText";
import { metrics } from "../session/metrics";
import { FIXED_DT } from "../sim";
import { t, num, shown } from "../words";

function download(name, text, type) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([text], {type}));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function syncControls(tl) {
  const c = tl.sim.config, panel = tl.panel;
  panel.querySelector("[data-pickers]").value = tl.pickerCount;
  panel.querySelector("[data-packers]").value = tl.packStationCount;
  panel.querySelector("[data-realism]").checked = c.enabled;
  panel.querySelector("[data-autorelease]").checked = c.autoRelease;
  panel.querySelector("[data-profile]").value = c.orderProfile;
  for (const el of panel.querySelectorAll("[data-param],[data-param-int],[data-param-acc]")) {
    const key = el.dataset.param || el.dataset.paramInt || el.dataset.paramAcc;
    const pct = !el.dataset.paramInt;
    el.value = c[key] * (pct ? 100 : 1);
    panel.querySelector('[data-val="' + key + '"]').textContent = pct ? (c[key]*100).toFixed(1)+"%" : c[key]+"L";
  }
}

const tabs = {record:t("ses.tab.record"), lab:t("ses.tab.lab"), metric:t("ses.tab.metric"), fresh:t("ses.tab.fresh")};
const commandNames = {pickers:t("ws.pickers"), packers:t("ws.benches"), settings:t("ses.cmd.settings"), release:t("ws.release"), disrupt:t("ses.cmd.disrupt")};
export function bindSession(panel,tl) {
  const dialog = document.createElement("dialog");
  dialog.className = "wh_session";
  dialog.setAttribute("aria-label",t("ses.dialog"));
  dialog.innerHTML = `
    <header><div><h2>${t("ses.title")}</h2><p data-context></p></div>
      <button data-close aria-label="${t("ses.close.label")}">${t("ses.close")}</button></header>
    <div class="wh_tabs" role="navigation" aria-label="${t("ses.tabs")}">${Object.entries(tabs).map(([k,name])=>'<button data-pane-tab="'+k+'">'+name+'</button>').join("")}</div>
    <div class="wh_session_body">
      <section data-pane="record">
        <div class="wh_actions">
          <button data-save-run class="accent">${t("ses.save")}</button>
          <button data-open-run>${t("ses.open")}</button>
          <input type="file" accept=".json" data-file hidden>
        </div>
        <h3>${t("ses.seek.title")} <span data-time></span></h3>
        <input data-seek type="range" min="0" step="1" aria-label="${t("ses.seek.label")}">
        <div class="wh_actions"><button data-back>${t("ses.back30")}</button><button data-forward>${t("ses.fwd30")}</button>
        <button data-jump>${t("ses.jump")}</button><button data-restore hidden>${t("ses.restore")}</button></div>
        <p data-source></p>
        <details><summary>${t("ses.history")}</summary><ol data-history></ol></details>
      </section>
      <section data-pane="lab" class="wh_cards">
        <button data-compare><b>${t("ses.compare")}</b><span>${t("ses.compare.text")}</span></button>
        <button data-repeat><b>${t("ses.repeat")}</b><span>${t("ses.repeat.text")}</span></button>
        <button data-disrupt><b>${t("ses.disrupt")}</b><span>${t("ses.disrupt.text")}</span></button>
        <button data-last hidden><b>${t("ses.last")}</b><span>${t("ses.last.text")}</span></button>
      </section>
      <section data-pane="metric">
        <div data-metrics></div>
        <p>${t("ses.metric.hint")}</p>
        <div class="wh_actions"><button data-pin>${t("ses.pin")}</button><button data-csv>${t("ses.csv")}</button></div>
        <p data-pin-note></p>
      </section>
      <section data-pane="fresh">
        <p>${t("ses.fresh.note")}</p>
        <h3>${t("ses.basic")}</h3>
        <div class="wh_fields">
          <label>${t("ses.seed")}<input data-seed type="number" min="0" max="4294967295" required></label>
          <label>${t("ses.stock")}<input data-stock type="number" min="0" max="4294967295" required></label>
          <label>${t("ses.lifts")}<select data-lifts><option>1</option><option>2</option></select></label>
          <label>${t("ses.policy")}<select data-policy><option value="shipped">${t("ses.policy.shipped")}</option><option value="frozen-shortest">${t("ses.policy.frozen")}</option></select></label>
        </div>
        <h3>${t("ses.rules")}</h3>
        <button type="button" data-field-mode>${t("ses.field")}</button>
        <label>${t("ses.packflow")}<select data-pack-flow><option value="line">${t("ses.packflow.line")}</option><option value="handled">${t("ses.packflow.handled")}</option><option value="direct">${t("ses.packflow.direct")}</option></select></label>
        <div data-rules>${Object.entries(rules).map(([k,r])=>'<label><b>'+r.name+'</b><select data-rule="'+k+'">'+
          Object.entries(r.options).map(([v,name])=>'<option value="'+v+'">'+name+'</option>').join("")+'</select><small>'+r.text+'</small></label>').join("")}</div>
        <button data-new class="accent">${t("ses.new")}</button>
      </section>
    </div><footer role="status"></footer>`;
  tl.w.container.appendChild(dialog);
  const q = sel => dialog.querySelector(sel);
  // An experiment covers the panes below it; its own return button stops a running calculation first.
  function pane(id) {
    dialog.querySelector(".wm_compare:not([hidden]) [data-return]")?.click();
    for (const el of dialog.querySelectorAll("[data-pane]")) el.hidden = el.dataset.pane !== id;
    for (const el of dialog.querySelectorAll("[data-pane-tab]")) el.setAttribute("aria-current",String(el.dataset.paneTab === id));
  }
  for (const el of dialog.querySelectorAll("[data-pane-tab]")) el.onclick = () => pane(el.dataset.paneTab);
  dialog.addEventListener("click",e=>{ if (e.target.closest(".wh_cards button")) pane("lab"); },true);
  const note = text => { q("footer").textContent = text; };
  const guard = fn => async () => {
    try { await fn(); } catch (err) { note(shown(err.message)); }
  };
  const current = () => validate(tl.recording.file(tl.sim,window.__BUILD__),window.__BUILD__);
  const now = () => initialOf(tl.sim,tl.w.meta.strategy);
  const time = tick => t("time.secs", { n: num(tick*FIXED_DT) });
  let file, pinned, resume = false, target;
  // The run on screen before the first jump. Later jumps from that preview (explored) must not replace it.
  let original, explored;
  function keepOriginal() {
    if (tl.recording === explored) return;
    try { original = current(); } catch { original = null; }
  }
  const slider = q("[data-seek]");
  const seek = tick => {
    slider.value = tick;
    q("[data-time]").textContent = time(+slider.value) + " / " + time(+slider.max);
  };
  function select(input, title) {
    file = input;
    target = null;
    slider.max = input?.endTick || 0;
    seek(slider.max);
    for (const el of dialog.querySelectorAll("[data-seek],[data-back],[data-forward],[data-jump]")) el.disabled = !input;
    q("[data-source]").textContent = title;
    const history = q("[data-history]");
    history.replaceChildren();
    for (const a of (input?.commands || []).slice(-100)) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.textContent = time(a.tick) + " · " + (commandNames[a.type] || a.type) + " " + (a.value === undefined ? "" : JSON.stringify(a.value));
      btn.onclick = () => seek(a.tick);
      li.append(btn);
      history.append(li);
    }
    if (!history.childElementCount) history.textContent = t("ses.nohistory");
  }
  function showMetrics() {
    const target = q("[data-metrics]");
    target.replaceChildren();
    for (const [id,label,value,unit,definition] of metrics(tl.sim,tl.recording)) {
      const row = document.createElement("details");
      const header = document.createElement("summary");
      const amount = document.createElement("b");
      amount.textContent = (value ?? "—") + " " + unit;
      const base = pinned?.values[id];
      if (base != null && value != null) {
        const change = +(value-base).toFixed(2);
        amount.textContent += " (" + (change > 0 ? "+" : "") + change + ")";
      }
      header.append(label,amount);
      row.append(header,definition);
      target.append(row);
    }
    q("[data-pin-note]").textContent = pinned ? t("ses.pin.note", { name: pinned.name }) : "";
    q("[data-pin]").textContent = pinned ? t("ses.unpin") : t("ses.pin");
  }
  function refresh() {
    const s = now();
    q("[data-context]").textContent = t("ses.context", { strategy: s.strategy, time: time(tl.sim.tickCount), pickers: s.pickers, packers: s.packers, forklifts: s.forklifts, rules: Object.keys(rules).filter(k=>rules[k].fixed && s.settings[k] !== "original").map(k=>rules[k].options[s.settings[k]]+" · ").join(""), count: tl.recording.commands.length });
    q("[data-seed]").value = s.seed;
    q("[data-stock]").value = s.stockSeed;
    q("[data-lifts]").value = s.forklifts;
    q("[data-pack-flow]").value=s.settings.packFlow || "direct";
    for (const el of dialog.querySelectorAll("[data-rule]")) el.value = s.settings[el.dataset.rule];
    q("[data-policy]").value = s.dispatchPolicy;
    showMetrics();
  }
  panel.querySelector("[data-session]").onclick = () => {
    if (dialog.open) return;
    resume = !tl.paused;
    tl.paused = true;
    refresh();
    pane("record");
    try {
      select(current(),t("ses.recalc"));
      note(t("ses.restore.note"));
    } catch (err) { select(null,t("ses.cannot")); note(shown(err.message)); }
    dialog.showModal();
  };
  // The event arrives after close() returns; the dialog may be open again by then.
  dialog.onclose = () => { if (dialog.open) return; tl.paused = !resume; tl.display(); };
  q("[data-close]").onclick = () => dialog.close();
  q("[data-pin]").onclick = () => {
    pinned = pinned ? null : {name:time(tl.sim.tickCount)+" / seed "+tl.sim.config.seed, values:Object.fromEntries(metrics(tl.sim,tl.recording).map(r=>[r[0],r[2]]))};
    showMetrics();
  };
  q("[data-save-run]").onclick = guard(() => {
    download("warehouse-"+tl.sim.tickCount+".json",JSON.stringify(current(),null,2),"application/json");
    note(t("ses.saved"));
  });
  q("[data-csv]").onclick = () => {
    const rows = [["tick","id",t("ses.col.metric"),t("ses.col.value"),t("ses.col.unit"),t("ses.col.definition")], ...metrics(tl.sim,tl.recording).map(r=>[tl.sim.tickCount,...r])];
    download("metrics-"+tl.sim.tickCount+".csv","\uFEFF"+rows.map(r=>r.map(c=>'"'+String(c??"").replaceAll('"','""')+'"').join(",")).join("\r\n"),"text/csv;charset=utf-8");
  };
  q("[data-open-run]").onclick = () => q("[data-file]").click();
  q("[data-file]").onchange = guard(async () => {
    const el = q("[data-file]"), blob = el.files[0];
    if (!blob) return;
    el.value = "";
    if (blob.size > 8*1024*1024) throw Error(t("ses.err.size"));
    const json = JSON.parse(await blob.text()), run = json.format === FORMAT ? json.run : json;
    // A run of another engine version is refused by validate as it always was (recording.js); said here in plain words. Saved runs come from this
    // page, so one of another version is from before the engine last changed: an older version.
    if (run && run.format === "warehouse-run/1" && window.__BUILD__ && (run.model !== window.__BUILD__.model || run.data !== window.__BUILD__.data)) throw Error(t("ses.err.older"));
    const input = validate(run,window.__BUILD__);
    if (input.initial.strategy !== tl.w.meta.strategy) throw Error(t("ses.err.strategy", { strategy: input.initial.strategy }));
    select(input,t("ses.file", { name: blob.name, pickers: input.initial.pickers, seed: input.initial.seed }));
    note(t("ses.file.ok"));
  });
  slider.oninput = () => seek(slider.value);
  q("[data-back]").onclick = () => seek(+slider.value-30/FIXED_DT);
  q("[data-forward]").onclick = () => seek(+slider.value+30/FIXED_DT);
  function load(s,source,tick) {
    resume = false;
    const result = tl.loadScenario(s,source,tick);
    syncControls(tl);
    refresh();
    if (source) {
      seek(tick);
      q("[data-source]").textContent = t("ses.source");
    } else select(current(),t("ses.fresh"));
    note(result?.matched === false ? t("ses.mismatch") :
      result?.matched ? t("ses.match") : t("ses.ready"));
  }
  function jump() {
    keepOriginal();
    q("[data-restore]").hidden = !original;
    load(file.initial,file,+slider.value);
    explored = tl.recording;
  }
  function restore() {
    if (!original) return;
    select(original,t("ses.original"));
    load(original.initial,original,original.endTick);
    original=null;
    q("[data-restore]").hidden=true;
    note(t("ses.restored"));
  }
  q("[data-jump]").onclick = guard(() => { jump(); if (target) tl.showTarget(target); });
  q("[data-restore]").onclick = guard(restore);
  tl.session = {
    canRestore:()=>!!original, restore,
    back(seconds) {
      select(current(),t("ses.current"));
      seek(Math.max(0,tl.sim.tickCount-seconds/FIXED_DT));
      jump();
    }
  };
  tl.openSessionAt = (seconds, from) => {
    panel.querySelector("[data-session]").click();
    if (!file) return;
    target = from || null;
    seek(Math.round(seconds/FIXED_DT));
    note(t("ses.jump.note"));
  };
  bindRepeat(dialog,tl,{note,now});
  tl.openRepeat = () => {
    panel.querySelector("[data-session]").click();
    q("[data-repeat]").click();
  };
  tl.saveEvidence = build => {
    try { download("findings-"+tl.sim.tickCount+".json",JSON.stringify(build(current()),null,1),"application/json"); }
    catch (err) { alert(shown(err.message)); }
  };
  bindComparison(dialog,tl,now,current,download,(input,tick,label,from)=>{
    pane("record");
    select(input,label);
    target = from;
    seek(tick);
    note(t("ses.jump.note2"));
  });
  bindDisruptions(dialog,tl,{note,changed:()=>{ select(current(),t("ses.current")); refresh(); },
    compare:(value,label)=>tl.openComparison(null,{value,label})});
  tl.openDisruptions = () => {
    panel.querySelector("[data-session]").click();
    q("[data-disrupt]").click();
  };
  dialog.addEventListener("keydown",event=>event.stopPropagation());
  q("[data-field-mode]").onclick=()=>{
    for(const [key,value] of Object.entries({moveRule:"autonomous",scanRule:"physical",liftRule:"two-stop"}))
      q('[data-rule="'+key+'"]').value=value;
    q("[data-pack-flow]").value="line";
    note(t("ses.field.note"));
  };
  q("[data-new]").onclick = guard(() => load(normalize({...now(),seed:q("[data-seed]").valueAsNumber,
    stockSeed:q("[data-stock]").valueAsNumber,forklifts:+q("[data-lifts]").value,
    settings:{...now().settings,packFlow:q("[data-pack-flow]").value,...Object.fromEntries([...dialog.querySelectorAll("[data-rule]")].map(el=>[el.dataset.rule,el.value]))},dispatchPolicy:q("[data-policy]").value})));
}
