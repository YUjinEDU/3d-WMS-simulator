// The simulator, the front page of the site: the page around the 3D scene: the opening of the warehouse (a visitor lands in it, moving), the list of warehouses for whoever asks for it, the loading cover, the legend of the opened one.
// Everything is read from files next to the page (footwearLayout.js, waves.json); there is no server to ask.
//   /                      the class-based warehouse opens and the day starts by itself (the welcome); with a day of the visitor's own left by the answer page (ask/)
//                          (localStorage, read once: src/core/OwnDay.js) it is that day instead, with the answer's crew, stopping where the answer's try ended
//   /?depot=RANDOM         that warehouse (random, class-based, dedicated, hybrid, or FOOTWEAR-RANDOM), standing still at the start, as the experts and the checks have it
//   /?list                 the list of warehouses (an unknown name shows it too)
import FootwearSimulator, { CLASS_COLORS } from "./FootwearSimulator";
import { depotIds, loadFootwearLayout, FILES } from "./footwearLayout";
import { t, shown, getLang } from "./words";
import { signFonts } from "./words/dom";
import { takeDay, cannot, dayCard, lockDay, momentNow } from "./OwnDay";
import { peopleAddress, answerAddress } from "./people";

// label shown in the list, by depot id
const STORAGE_NAMES = new Map([
  ["FOOTWEAR-RANDOM", t("page.storage.RANDOM")],
  ["FOOTWEAR-CLASS-BASED", t("page.storage.CLASS-BASED")],
  ["FOOTWEAR-DEDICATED", t("page.storage.DEDICATED")],
  ["FOOTWEAR-HYBRID", t("page.storage.HYBRID")],
]);

// The day a visitor lands in: ten minutes in (the pickers are in the aisles, the first orders are at the packing benches), five times faster than life.
// The ten minutes are played before the first picture (Replay.update, as a Play of ten minutes: about a second on a phone, measured in docs/design/static-site.md).
const DEFAULT_DEPOT = "FOOTWEAR-CLASS-BASED";
const WARM_SECONDS = 600;
const WELCOME_SPEED = 5;
const DAY_SPEED = 20; // the example day is 4 3/4 hours: at 20x about 14 minutes; the speed stays the visitor's to change
const MOMENT_SPEED = 5; // a day shown from a moment (the answer to "Why are we late?") is something to follow with the eye: five times life
// the moments of the opening, for whoever measures it (scripts/e2e/first_visit.js reads them): performance.getEntriesByType("mark")
const mark = (name) => { try { performance.mark("wms:" + name); } catch (e) { /* no marks: nothing to measure */ } };

/** What the address asks for: { named: depot id or null, list: show the list }. An unknown name shows the list. */
export function depotFromAddress(search) {
  const p = new URLSearchParams(search), raw = (p.get("depot") || p.get("storage") || "").trim().toUpperCase();
  if (!raw) return { named: null, list: p.has("list") };
  const id = depotIds().find((d) => d === raw || d === "FOOTWEAR-" + raw);
  return { named: id || null, list: p.has("list") || !id };
}

const byId = (id) => document.getElementById(id);
const nextFrames = (n) => new Promise((resolve) => {
  const tick = (left) => (left ? requestAnimationFrame(() => tick(left - 1)) : resolve());
  tick(n);
});

async function fetchJson(name) {
  const response = await fetch(name);
  if (!response.ok) throw new Error(t("page.load.file", { name, status: response.status }));
  return response.json();
}

export default class Page {
  // ids of the elements of index.html this page drives
  constructor({ listScene, simScene, container, depotInfo }) {
    this.listScene = byId(listScene);
    this.simScene = byId(simScene);
    this.container = byId(container);
    this.depotInfo = byId(depotInfo);
    this.cover = byId("Loading");
    this.coverText = this.cover.querySelector("p");
    this.depotId = null;
    this.startedAt = 0; // the sim second the visitor's own run began (after the minutes played for the welcome)
    this.simulator = null;
  }

  start() {
    const list = this.listScene.querySelector("ul");
    const notice = byId("DepotNotice");
    const search = byId("DepotSearch");
    const rows = depotIds().map((id) => {
      const row = document.createElement("li");
      const button = document.createElement("button");
      button.textContent = id;
      button.dataset.label = STORAGE_NAMES.get(id) || id;
      button.dataset.type = t("page.list.kind.research");
      button.setAttribute("aria-label", `${button.dataset.label} ${id}`);
      row.className = "research_depot";
      row.append(button);
      row.addEventListener("click", () => this.open(id));
      list.append(row);
      return row;
    });
    const narrow = () => {
      const words = search.value.trim().toLowerCase();
      let shown = 0;
      for (const row of rows) {
        const button = row.firstElementChild;
        row.hidden = !(button.dataset.label + " " + button.textContent).toLowerCase().includes(words);
        if (!row.hidden) shown++;
      }
      notice.textContent = t("page.list.shown", { shown });
    };
    search.oninput = narrow;
    byId("DepotClear").onclick = () => { search.value = ""; narrow(); };
    narrow();
    const { named, list: wantList } = depotFromAddress(location.search);
    if (wantList) { byId("FirstLoad")?.remove(); this.listScene.style.display = "flex"; return; }
    // One way in. The welcome plays the dataset's first day in the default warehouse (class-based, the one a visitor's own day needs too); a day left
    // by the answer page ("Watch this day in 3D", docs/design/see-your-day.md) takes its place: the same warehouse, the day's waves, its crew.
    const day = named ? null : takeDay();
    this.open(named || (day.ok ? day.depot : DEFAULT_DEPOT), { welcome: !named, day });
  }

  setCover(on, text) {
    this.cover.hidden = !on;
    if (text) this.coverText.textContent = text;
  }

  async open(depotId, { welcome = false, day = null } = {}) {
    mark("open");
    this.listScene.style.display = "none";
    byId("FirstLoad")?.remove();
    this.depotId = depotId;
    this.setCover(true);
    try {
      // the visitor's own room (docs/design/room-in-3d.md): its own scene and clock, none of the hall's
      if (depotId === "ROOM") { const { openRoom } = await import("./room/openRoom"); await openRoom({ scene: this.simScene, cover: (on, text) => this.setCover(on, text), seen: day, home: answerAddress() }); return; }
      this.simScene.style.display = "block";
      this.setCover(true, t("page.cover.layout"));
      // the order waves are needed next: ask for them while the layout loads
      // the welcome plays the first day only: the file of that day (21 kB) instead of the whole dataset (2.4 MB, 545 kB sent); a warehouse opened by name has all of it
      const waves = fetch(welcome ? FILES.wavesFirst : FILES.waves);
      waves.catch(() => {});
      const layout = await this.load();
      mark("layout");
      this.setCover(true, t("page.cover.waves"));
      const response = await waves;
      if (!response.ok) {
        this.setCover(true, t("page.cover.waves.missing"));
        throw new Error(t("page.load.file", { name: welcome ? FILES.wavesFirst : FILES.waves, status: response.status }));
      }
      layout.meta.replay = await response.json();
      // the demand stays the dataset's; the waves and the products are the visitor's (docs/design/see-your-day.md, 2)
      if (day?.ok) layout.meta.replay = { ...layout.meta.replay, waves: day.day.waves, skus: day.day.skus };
      mark("waves");
      this.setCover(true, t("page.cover.building"));
      await nextFrames(2); // let the browser paint the cover before the scene is built
      await signFonts(); // the signs are painted once, in the page's font
      this.show(layout, { welcome, day });
      mark("scene");
      this.setCover(true, t("page.cover.loading"));
    } catch (error) {
      console.error(error);
      this.setCover(true, t("page.cover.loading"));
      this.simScene.style.display = "none";
      this.simScene.classList.remove("footwear");
      this.listScene.style.display = "flex";
      byId("FirstLoad")?.remove();
      alert(error && error.message ? shown(error.message) : t("page.load.failed"));
    } finally {
      this.setCover(false);
    }
  }

  // a fresh parse of the files on every call: nothing the scene does to the layout can reach the next load
  async load() {
    const body = await loadFootwearLayout(this.depotId, fetchJson);
    return { data: body.info, meta: body.meta };
  }

  async reloadLayout() {
    if (this.simulator.timeline.day) { this.simulator.timeline.startDay(false); return; } // a plain reload would rebuild the day's stock from the waves that came in
    this.setCover(true);
    try {
      this.simulator.refreshLayout((await this.load()).data);
    } finally {
      this.setCover(false);
    }
  }

  show(layout, { welcome = false, day = null } = {}) {
    this.simScene.classList.add("footwear");
    this.depotInfo.querySelector(".depot_id").textContent = this.depotId;

    const home = document.createElement("button");
    home.className = "fw_legend_toggle";
    home.textContent = t("page.list.label");
    home.onclick = () => {
      if (!this.simulator?.sim?.tickCount || this.simulator.sim.simTime <= this.startedAt || confirm(t("page.leave.confirm"))) {
        const to = new URL(location.href); // the list of warehouses is the address with ?list
        to.searchParams.set("list", "1");
        to.searchParams.delete("depot");
        location.assign(to.href);
      }
    };
    this.depotInfo.append(home);

    const legend = this.legend(layout);
    const toggle = document.createElement("button");
    toggle.className = "fw_legend_toggle";
    toggle.textContent = t("legend.toggle");
    toggle.onclick = () => { legend.hidden = !legend.hidden; };
    this.depotInfo.append(toggle, legend);

    this.simulator = new FootwearSimulator({
      data: layout.data,
      meta: { ...layout.meta, strategy: this.depotId.slice("FOOTWEAR-".length) },
      container: this.container,
    });
    this.simulator.reloadLayout = () => this.reloadLayout();

    legend.querySelectorAll("button[data-mode]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const mode = btn.dataset.mode;
        legend.querySelectorAll("button[data-mode]").forEach((b) => b.classList.toggle("active", b === btn));
        legend.querySelectorAll(".items").forEach((el) => (el.style.display = el.classList.contains(mode) ? "" : "none"));
        this.simulator.setColorMode(mode);
        btn.blur();
      })
    );
    legend.querySelectorAll("button[data-view]").forEach((btn) =>
      btn.addEventListener("click", () => {
        legend.querySelectorAll("button[data-view]").forEach((b) => b.classList.toggle("active", b === btn));
        this.simulator.setViewMode(btn.dataset.view);
        btn.blur();
      })
    );
    this.simulator.init();
    this.addStorageChoice();
    if (day?.ok) this.ownDay(day);
    else if (welcome) this.welcome(layout, cannot(day || { ok: false, why: "none" }));
  }

  // One choice among the four ways to store, in words, in the panel of the run settings (Tools on a phone): it opens the warehouse of that name, as the address does.
  addStorageChoice() {
    const control = this.simulator.timeline.panel.querySelector(".fw_control");
    if (!control) return;
    const label = document.createElement("label"), select = document.createElement("select");
    label.className = "fw_storage";
    select.setAttribute("data-storage", "");
    select.setAttribute("aria-label", t("ws.storage"));
    for (const id of depotIds()) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = STORAGE_NAMES.get(id) || id;
      option.selected = id === this.depotId;
      select.append(option);
    }
    select.onchange = () => {
      const run = this.simulator.sim;
      if (run && run.simTime > this.startedAt + 600 && !confirm(t("ws.storage.confirm"))) { select.value = this.depotId; return; }
      const to = new URL(location.href);
      to.searchParams.set("depot", select.value);
      to.searchParams.delete("list");
      location.assign(to.href);
    };
    label.append(document.createTextNode(t("ws.storage")), select);
    control.append(label);
  }

  // The welcome: the day has started when the picture comes (ten minutes played, then five times faster than life), the camera is at the packing benches, a note says what one sees.
  // With reduced motion asked for, the same minute stands still with a large Play.
  welcome(layout, trouble = "") {
    const sim = this.simulator, timeline = sim.timeline, panel = timeline.panel;
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    sim.goWelcome();
    mark("built"); // the scene is there; what follows until "warm" is the ten minutes of the day
    panel.querySelector("[data-play]").click(); // Play, as the visitor's own press (a recording holds it as that)
    timeline.update(WARM_SECONDS);
    this.startedAt = timeline.sim.simTime;
    mark("warm");
    const speed = panel.querySelector("[data-speed]");
    speed.value = String(WELCOME_SPEED);
    speed.dispatchEvent(new Event("change"));
    if (reduced) { timeline.paused = true; timeline.display(); }
    else { const first = timeline.sim.tickCount, wait = () => (timeline.sim.tickCount > first ? mark("moving") : requestAnimationFrame(wait)); requestAnimationFrame(wait); }
    sim.hoverDirty = true;
    this.introCard(layout, reduced, trouble);
  }

  // The visitor's own day (docs/design/see-your-day.md): the warehouse of the answer, the day's waves, its crew; starts at its first minute at 20x, the card says
  // whose day it is and what the answer said, what would change the run is locked, and at the try's last tick it stops and says how it ended.
  ownDay(seen) {
    const sim = this.simulator, timeline = sim.timeline, panel = timeline.panel, moment = seen.moment;
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const follows = !reduced && (!moment || moment.kind === "start"); // the camera follows a picker: the day always has somebody moving in the picture
    if (moment) sim.goMoment(moment); else sim.goWelcome();
    mark("built");
    timeline.day = seen;
    const card = dayCard(seen, { reduced, follows, again: () => timeline.startDay(true) });
    timeline.onDayEnd = (end) => { card.finish(end); sim.hoverDirty = true; };
    timeline.onDayStart = () => card.reopen();
    if (moment) {
      // played to the moment without drawing (the card says how far), then the camera stands where it happens and the card says what waits there, counted in the sim
      timeline.onDaySeeking = (fraction) => card.seeking(fraction);
      timeline.onDaySeen = () => { sim.goMoment(moment); card.seen(momentNow(timeline.sim, moment, timeline.log.current)); sim.hoverDirty = true; mark("moment"); };
    }
    const speed = panel.querySelector("[data-speed]");
    speed.value = String(moment ? MOMENT_SPEED : DAY_SPEED);
    speed.dispatchEvent(new Event("change"));
    lockDay(document);
    this.simScene.append(card.element);
    timeline.startDay(!reduced);
    if (follows && !moment) sim.followFirstPicker();
    this.startedAt = timeline.sim.simTime;
    mark("warm");
    if (reduced) this.bigPlay(timeline);
    else if (moment) { /* moving is marked at the moment */ }
    else { const first = timeline.sim.tickCount, wait = () => (timeline.sim.tickCount > first ? mark("moving") : requestAnimationFrame(wait)); requestAnimationFrame(wait); }
    sim.hoverDirty = true;
  }

  // reduced motion: the picture stands still under one large Play
  bigPlay(timeline) {
    const big = document.createElement("button"), play = timeline.panel.querySelector("[data-play]");
    big.className = "fw_bigplay"; big.textContent = "▶ " + t("ws.play");
    big.onclick = () => { play.click(); big.remove(); };
    this.simScene.append(big);
  }

  introCard(layout, reduced, trouble = "") {
    const sim = this.simulator, timeline = sim.timeline, waves = layout.meta.replay.waves;
    const day = ((waves[0] || [])[1] || "").slice(0, 10);
    // the orders the sim plays: those with at least one line it can pick (the data names 269 order numbers that day, 254 have lines); the sim holds the whole day since the welcome loads that day only
    const orders = { size: timeline.sim.orderLines.size };
    const date = day ? new Date(day + "T00:00:00Z").toLocaleDateString(getLang() === "ko" ? "ko-KR" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "";
    const card = document.createElement("aside"), close = document.createElement("button"), line = document.createElement("p"), note = document.createElement("p"), go = document.createElement("p");
    card.className = "fw_welcome";
    card.setAttribute("aria-label", t("welcome.label"));
    close.className = "close"; close.textContent = "×"; close.setAttribute("aria-label", t("welcome.close"));
    line.className = "line";
    line.textContent = t("welcome.line", { date, pickers: timeline.pickerCount, packers: timeline.packStationCount, orders: orders.size.toLocaleString(getLang() === "ko" ? "ko-KR" : "en-US") });
    note.className = "note"; note.textContent = reduced ? t("welcome.still") : t("welcome.note");
    const follow = document.createElement("button"), ask = document.createElement("a");
    follow.className = "primary"; follow.setAttribute("data-follow", ""); follow.textContent = t("welcome.follow");
    ask.href = peopleAddress(); ask.textContent = t("welcome.ask");
    go.className = "go"; go.append(follow, ask);
    card.append(close, line);
    if (trouble) { const warn = document.createElement("p"); warn.className = "warn"; warn.setAttribute("role", "status"); warn.textContent = trouble; card.append(warn); }
    card.append(note, go);
    this.simScene.append(card);
    const hide = () => { card.hidden = true; };
    close.onclick = hide;
    follow.onclick = () => { sim.cycleFollowAgent(); hide(); };
    if (reduced) this.bigPlay(timeline);
  }

  // the colour and view switches, the data note and the coverage of the pick lines
  legend({ data, meta }) {
    const codes = [...new Set(data.map((l) => l.code))].sort();
    const { pickLines, unmappedLines, unmappedIds } = meta;
    const coverage = t("legend.coverage", { picked: pickLines.toLocaleString(), missing: unmappedLines.toLocaleString(), pct: Math.round(100 * unmappedLines / pickLines), ids: unmappedIds });
    const legend = document.createElement("div");
    legend.className = "footwear_legend";
    legend.innerHTML =
      `<p class="modes">${t("legend.view")} <button data-view="boxes" class="active">${t("legend.view.boxes")}</button>` +
      `<button data-view="blocks">${t("legend.view.blocks")}</button></p>` +
      `<p class="modes">${t("legend.colour")} <button data-mode="real" class="active">${t("legend.colour.real")}</button>` +
      `<button data-mode="class">${t("legend.colour.class")}</button><button data-mode="picks">${t("legend.colour.picks")}</button><button data-mode="stock">${t("legend.colour.stock")}</button></p>` +
      `<p class="items real">${t("legend.note.real")}</p>` +
      `<p class="items stock" style="display:none">${t("legend.note.stock")}</p>` +
      `<p class="items class" style="display:none">` +
      codes.map((c) => `<span><i style="background:${CLASS_COLORS[c] || CLASS_COLORS["?"]}"></i>${c}</span>`).join("") +
      `</p>` +
      (meta.classNote ? `<p class="source items class" style="display:none">${meta.classNote}</p>` : "") +
      `<p class="items picks" style="display:none"><span><i style="background:#e2e2e2"></i>0</span>` +
      `<span class="ramp"></span>${t("legend.picks.max", { maxPicks: meta.maxPicks })}</p>` +
      `<p class="coverage">${coverage}</p>` +
      `<details><summary>${t("legend.assumptions")}</summary>` +
      `<p>${t("legend.assumptions.stock")}</p>` +
      `<p>${t("legend.assumptions.layout")}</p>` +
      `<p class="source">Data: ${meta.source}</p></details>`;
    return legend;
  }
}
