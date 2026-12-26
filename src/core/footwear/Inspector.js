import { t } from "../words";
// Read-only projection. Never release a reservation or create a replenishment on inspection.
export function locationRows(sim, id) {
  const queued = new Set(sim.replenishQueue.map(t => t.key));
  const active = new Set(sim.forklifts.filter(f => f.service === "replenish").flatMap(f => f.tasks.map(t => t.key)));
  return (sim.trueInventory.locations.get(id) || []).map(c => ({
    key: c.key, physical: c.qty, system: sim.wms.getSystemQty(c),
    reserved: sim.reserved.get(c) ?? 0,
    refill: active.has(c.key) ? t("state.refill.active") : queued.has(c.key) ? t("state.refill.queued") : t("mv.none")
  }));
}

export function bindInspector(tools, w) {
  const panel = tools.querySelector(".fw_cells");
  const body = panel.querySelector("tbody");
  const progress = tools.querySelector("[data-picker-progress]");
  const track = tools.querySelector("[data-track-picker]");
  const top = tools.querySelector("[data-track-top]");
  const next = tools.querySelector("[data-next-bin]");
  const openLocation = id => {
    tools.querySelector("form input").value = id;
    tools.querySelector("form").requestSubmit();
    panel.open = true;
  };
  next.onclick = () => openLocation(next.dataset.nextBin);
  track.onchange = () => {
    if (track.value) w.followAgent(track.value);
    else w.nav.clearFollow();
  };
  top.onclick = () => w.followAgent(track.value, w.nav.followStyle === "top" ? "shoulder" : "top");
  let choices, previousTop, lastFollow, lastStyle, lastCount;
  const filter = tools.querySelector("[data-only-drift]");
  filter.onclick = () => {
    const on = filter.getAttribute("aria-pressed") !== "true";
    filter.setAttribute("aria-pressed", String(on));
    panel.classList.toggle("only-drift", on);
    body.closest("div").scrollTop = 0;
  };
  tools.querySelector("[data-find-drift]").onclick = () => {
    const { sim, locs } = w;
    const start = locs.indexOf(w.focus);
    for (let i = 1; i <= locs.length; i++) {
      const loc = locs[(start + i) % locs.length];
      const cells = sim.trueInventory.locations.get(loc.id);
      if (!cells?.some(c => c.qty !== sim.wms.getSystemQty(c))) continue;
      openLocation(loc.id);
      return;
    }
    tools.querySelector("output").textContent = t("ins.nodrift");
  };
  let lastId, lastTick, lastSim, previous;
  panel.ontoggle = () => { if (panel.open) { lastTick = null; w.hoverDirty = true; } };
  return loc => {
    const sim = w.sim;
    const follow = w.nav.followAgent?.id;
    if (lastSim === sim && lastTick === sim.tickCount && lastId === loc?.id &&
        lastFollow === follow && lastStyle === w.nav.followStyle && lastCount === sim.pickerCount &&
        !w.timeline.manualActive) return;
    lastFollow = follow;
    lastStyle = w.nav.followStyle;
    lastCount = sim.pickerCount;
    const p = w.picking.pickers.find(p => p.agentId === follow);
    const ids = w.picking.pickers.filter((a, i) => i < sim.pickerCount || a.active).map(a => a.agentId);
    if (choices !== ids.join()) {
      choices = ids.join();
      track.replaceChildren(new Option(t("common.select"), ""), ...ids.map(id => new Option(id, id)));
    }
    if (track.value !== (p?.agentId || "")) track.value = p?.agentId || "";
    if (top.disabled !== !track.value) top.disabled = !track.value;
    const isTop = w.nav.followStyle === "top";
    if (previousTop !== isTop) {
      top.textContent = isTop ? t("ins.shoulder") : t("ws.top");
      previousTop = isTop;
    }
    const label = p ? p.agentId + (p.active && !p.manual ?
      t("ins.trip", { stopCursor: p.stopCursor, length: p.orderedStops.length, count: p.trolley.count, v: p.isBlocked ? t("ins.waiting", { reason: p.blockedReason || t("ops.cause.unknown") }) : "" }) : " · " + p.phase) : "";
    if (label !== progress.textContent) progress.textContent = label;
    const stop = p?.active && !p.manual ? p.orderedStops[p.stopCursor] : null;
    const id = stop?.loc?.id || "";
    if (next.dataset.nextBin !== id) {
      next.dataset.nextBin = id;
      next.hidden = !id;
      tools.querySelector("[data-next-order]").hidden = !id;
      next.textContent = t("ins.next", { id });
    }
    if (lastId === loc?.id && lastTick === sim.tickCount && lastSim === sim) return;
    const changed = lastId !== loc?.id;
    lastTick = sim.tickCount;
    lastSim = sim;
    lastId = loc?.id;
    panel.hidden = !loc;
    if (!loc) return;
    if (changed) {
      panel.open = true;
      body.closest("div").scrollTop = 0;
    }
    if (!panel.open) return;
    const rows = locationRows(sim, loc.id);
    const signature = JSON.stringify(rows);
    if (!changed && signature === previous) return;
    previous = signature;
    const drift = rows.filter(r => r.physical !== r.system).length;
    panel.querySelector("summary").textContent = rows.length ? t("ins.stock", { drift, total: rows.length }) : t("ins.stock.unchecked");
    body.replaceChildren(...rows.map(r => {
      const tr = document.createElement("tr");
      if (r.physical !== r.system) tr.className = "drift";
      for (const value of [r.key, r.physical, r.system, r.reserved, r.refill]) {
        tr.insertCell().textContent = value ?? t("ins.unchecked");
      }
      return tr;
    }));
    if (changed && drift) {
      const container = body.closest("div");
      container.scrollTop = Math.max(0, body.querySelector(".drift").getBoundingClientRect().top -
        container.getBoundingClientRect().top - 42);
    }
  };
}
