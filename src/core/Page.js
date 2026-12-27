// The page around the 3D scene: the list of warehouses, the loading cover, the legend of the opened one.
// Everything is read from files next to the page (footwearLayout.js, waves.json); there is no server to ask.
import FootwearSimulator, { CLASS_COLORS } from "./FootwearSimulator";
import { depotIds, loadFootwearLayout, FILES } from "./footwearLayout";
import { t, shown } from "./words";
import { signFonts } from "./words/dom";

// label shown in the list, by depot id
const STORAGE_NAMES = new Map([
  ["FOOTWEAR-RANDOM", t("page.storage.RANDOM")],
  ["FOOTWEAR-CLASS-BASED", t("page.storage.CLASS-BASED")],
  ["FOOTWEAR-DEDICATED", t("page.storage.DEDICATED")],
  ["FOOTWEAR-HYBRID", t("page.storage.HYBRID")],
]);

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
  }

  setCover(on, text) {
    this.cover.hidden = !on;
    if (text) this.coverText.textContent = text;
  }

  async open(depotId) {
    this.listScene.style.display = "none";
    this.depotId = depotId;
    this.setCover(true);
    try {
      this.simScene.style.display = "block";
      this.setCover(true, t("page.cover.layout"));
      // the order waves are needed next: ask for them while the layout loads
      const waves = fetch(FILES.waves);
      waves.catch(() => {});
      const layout = await this.load();
      this.setCover(true, t("page.cover.waves"));
      const response = await waves;
      if (!response.ok) {
        this.setCover(true, t("page.cover.waves.missing"));
        throw new Error(t("page.load.file", { name: FILES.waves, status: response.status }));
      }
      layout.meta.replay = await response.json();
      this.setCover(true, t("page.cover.building"));
      await nextFrames(2); // let the browser paint the cover before the scene is built
      await signFonts(); // the signs are painted once, in the page's font
      this.show(layout);
      this.setCover(true, t("page.cover.loading"));
    } catch (error) {
      console.error(error);
      this.setCover(true, t("page.cover.loading"));
      this.simScene.style.display = "none";
      this.simScene.classList.remove("footwear");
      this.listScene.style.display = "flex";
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
    this.setCover(true);
    try {
      this.simulator.refreshLayout((await this.load()).data);
    } finally {
      this.setCover(false);
    }
  }

  show(layout) {
    this.simScene.classList.add("footwear");
    this.depotInfo.querySelector(".depot_id").textContent = this.depotId;

    const home = document.createElement("button");
    home.className = "fw_legend_toggle";
    home.textContent = t("page.list.label");
    home.onclick = () => {
      if (!this.simulator?.sim?.tickCount || confirm(t("page.leave.confirm"))) location.reload();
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
