// Read-only projection. Never release a reservation or create a replenishment on inspection.
export function locationRows(sim, id) {
  const queued = new Set(sim.replenishQueue.map(t => t.key));
  const active = new Set(sim.forklifts.filter(f => f.service === "replenish").flatMap(f => f.tasks.map(t => t.key)));
  return (sim.trueInventory.locations.get(id) || []).map(c => ({
    key: c.key, physical: c.qty, system: sim.wms.getSystemQty(c),
    reserved: sim.reserved.get(c) ?? 0,
    refill: active.has(c.key) ? "진행" : queued.has(c.key) ? "대기" : "없음"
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
    tools.querySelector("output").textContent = "현재 불일치한 위치가 없습니다.";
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
      track.replaceChildren(new Option("선택", ""), ...ids.map(id => new Option(id, id)));
    }
    if (track.value !== (p?.agentId || "")) track.value = p?.agentId || "";
    if (top.disabled !== !track.value) top.disabled = !track.value;
    const isTop = w.nav.followStyle === "top";
    if (previousTop !== isTop) {
      top.textContent = isTop ? "어깨 시점" : "위에서 보기";
      previousTop = isTop;
    }
    const label = p ? p.agentId + (p.active && !p.manual ?
      " · 방문 처리 " + p.stopCursor + "/" + p.orderedStops.length + " · 카트 " + p.trolley.count +
      (p.isBlocked ? " · 대기 " + (p.blockedReason || "원인 미확인") : "") : " · " + p.phase) : "";
    if (label !== progress.textContent) progress.textContent = label;
    const stop = p?.active && !p.manual ? p.orderedStops[p.stopCursor] : null;
    const id = stop?.loc?.id || "";
    if (next.dataset.nextBin !== id) {
      next.dataset.nextBin = id;
      next.hidden = !id;
      tools.querySelector("[data-next-order]").hidden = !id;
      next.textContent = "피킹 위치 " + id + " 재고 확인 →";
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
    panel.querySelector("summary").textContent = rows.length ? "위치 재고 · 불일치 " + drift + " / " + rows.length : "위치 재고 미확인";
    body.replaceChildren(...rows.map(r => {
      const tr = document.createElement("tr");
      if (r.physical !== r.system) tr.className = "drift";
      for (const value of [r.key, r.physical, r.system, r.reserved, r.refill]) {
        tr.insertCell().textContent = value ?? "미확인";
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
