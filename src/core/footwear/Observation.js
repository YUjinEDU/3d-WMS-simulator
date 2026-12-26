import { stockSeedOf } from "../sim/parameters";
import { locationRows } from "./Inspector";
import { t, shown } from "../words";

// Capture on demand. Never keep live engine references in a shared report.
export function captureObservation(timeline, depot, build, followId) {
  const { sim } = timeline;
  const { config } = sim;
  const agents = timeline.getAgents();
  const focus = agents.find(a => a.id === followId);
  const lines = [
    t("obs.head"),
    t("obs.depot", { depot, build: build || t("obs.nobuild") }),
    t("obs.elapsed", { simTime: sim.simTime, tickCount: sim.tickCount, speed: timeline.speed }),
    t("obs.crew", { pickerCount: sim.pickerCount, packStationCount: sim.packStationCount, count: sim.forklifts.length }),
    "seed " + config.seed + " | stockSeed " + stockSeedOf(config) + " | RNG " + (config.rngMode || "isolated"),
    t("obs.settings", { enabled: config.enabled, autoRelease: config.autoRelease, manual: !!timeline.manualActive }),
    t("obs.focus", { focus: focus ? focus.label + " · " + focus.statusText : t("mv.none") }),
    "",
    t("obs.waves")
  ];
  if (!sim.activeWaves.size) lines.push(t("mv.none"));
  for (const [id, wave] of sim.activeWaves) {
    lines.push(t("obs.wave", { id, pickedLines: wave.pickedLines, shortLines: wave.shortLines, totalLines: wave.totalLines }));
  }
  const loc = timeline.w.focus;
  const picker = timeline.w.picking.pickers.find(p => p.agentId === followId);
  const stop = picker?.active && !picker.manual ? picker.orderedStops[picker.stopCursor] : null;
  if (stop) lines.push(t("obs.stop", { id: stop.loc.id, key: stop.cell.key, orderId: stop.orderId }));
  const kpi = sim.trueInventory.kpi;
  lines.push(t("obs.short", { shortWaitingReplenish: kpi.shortWaitingReplenish, shortStockout: kpi.shortStockout, shortNoPickFace: kpi.shortNoPickFace, shortUnslotted: kpi.shortUnslotted }));
  if (loc) {
    lines.push("", t("obs.loc", { id: loc.id }));
    for (const r of locationRows(sim, loc.id)) {
      lines.push([r.key, r.physical, r.system, r.reserved, r.refill].join(" / "));
    }
  }
  lines.push("", t("obs.workers"));
  for (const a of agents) lines.push(a.label + " · " + a.statusText);
  lines.push("", t("obs.events"));
  const events = sim.bus.recentEvents(12);
  if (!events.length) lines.push(t("mv.none"));
  for (const e of events) lines.push("+" + e.simTime + "s " + e.type + " " + (e.actorId ?? "") + " " + shown(e.detail ?? ""));
  return lines.join("\n");
}

export function bindObservation(tools, timeline, nav) {
  const field = tools.querySelector("[data-observation]");
  const note = tools.querySelector("[data-copy-note]");
  const copy = tools.querySelector("[data-copy]");
  tools.querySelector("[data-capture]").onclick = () => {
    const depot = document.querySelector("#DepotInfo .depot_id").textContent;
    field.value = captureObservation(timeline, depot, document.getElementById("BuildInfo")?.textContent, nav.followAgent?.id);
    field.hidden = false;
    copy.disabled = false;
    note.textContent = t("obs.fixed");
  };
  copy.onclick = async () => {
    const report = field.value;
    try {
      await navigator.clipboard.writeText(report);
      if (report === field.value) note.textContent = t("obs.copied");
    } catch {
      if (report !== field.value) return;
      field.focus();
      field.select();
      note.textContent = t("obs.select");
    }
  };
}
