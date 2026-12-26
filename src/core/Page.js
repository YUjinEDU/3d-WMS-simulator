// The page around the 3D scene: the list of warehouses, the loading cover, the legend of the opened one.
// Everything is read from files next to the page (footwearLayout.js, waves.json); there is no server to ask.
import FootwearSimulator, { CLASS_COLORS } from "./FootwearSimulator";
import { depotIds, loadFootwearLayout, FILES } from "./footwearLayout";

// label shown in the list, by depot id
const STORAGE_NAMES = new Map([
  ["FOOTWEAR-RANDOM", "무작위 배치"],
  ["FOOTWEAR-CLASS-BASED", "등급별 배치"],
  ["FOOTWEAR-DEDICATED", "상품별 고정 배치"],
  ["FOOTWEAR-HYBRID", "혼합 배치"],
]);

const byId = (id) => document.getElementById(id);
const nextFrames = (n) => new Promise((resolve) => {
  const tick = (left) => (left ? requestAnimationFrame(() => tick(left - 1)) : resolve());
  tick(n);
});

async function fetchJson(name) {
  const response = await fetch(name);
  if (!response.ok) throw new Error(`Could not load ${name} (${response.status}).`);
  return response.json();
}

export default class Page {
  // ids of the elements of index.html this page drives
  constructor({ listScene, simScene, container, depotInfo }) {
    this.listScene = byId(listScene);
    this.simScene = byId(simScene);
    this.containerId = container;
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
      button.dataset.type = "연구";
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
      notice.textContent = `${shown}건 조회`;
    };
    search.oninput = narrow;
    byId("DepotClear").onclick = () => { search.value = ""; narrow(); };
    narrow();
  }

  setCover(on, text) {
    this.cover.classList.toggle("closed", !on);
    if (text) this.coverText.textContent = text;
  }

  async open(depotId) {
    this.listScene.style.display = "none";
    this.depotId = depotId;
    this.setCover(true);
    try {
      this.simScene.style.display = "block";
      this.setCover(true, "Loading location data...");
      // the order waves are needed next: ask for them while the layout loads
      const waves = fetch(FILES.waves);
      waves.catch(() => {});
      const layout = await this.load();
      this.setCover(true, "Loading order waves...");
      const response = await waves;
      if (!response.ok) {
        this.setCover(true, "Missing waves.json. Run scripts/convert_waves.py and rebuild.");
        throw new Error(`Could not load ${FILES.waves} (${response.status}).`);
      }
      layout.meta.replay = await response.json();
      this.setCover(true, "Building racks and cartons...");
      await nextFrames(2); // let the browser paint the cover before the scene is built
      this.show(layout);
      this.setCover(true, "Loading...");
    } catch (error) {
      console.error(error);
      this.setCover(true, "Loading...");
      this.simScene.style.display = "none";
      this.simScene.classList.remove("footwear");
      this.listScene.style.display = "flex";
      alert(error && error.message ? error.message : "Failed to load depot simulation.");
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
    home.textContent = "창고 선택";
    home.onclick = () => {
      if (!this.simulator?.sim?.tickCount || confirm("현재 실행을 종료하고 창고 선택으로 돌아갈까요? 저장하지 않은 실행 기록은 사라집니다.")) location.reload();
    };
    this.depotInfo.append(home);

    const legend = this.legend(layout);
    const toggle = document.createElement("button");
    toggle.className = "fw_legend_toggle";
    toggle.textContent = "Display";
    toggle.onclick = () => { legend.hidden = !legend.hidden; };
    this.depotInfo.append(toggle, legend);

    this.simulator = new FootwearSimulator({
      data: layout.data,
      meta: { ...layout.meta, strategy: this.depotId.slice("FOOTWEAR-".length) },
      containerId: this.containerId,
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
    const coverage = `전체 ${pickLines.toLocaleString()}라인 중 ${unmappedLines.toLocaleString()}라인(${Math.round(100 * unmappedLines / pickLines)}%)과 배치 ID ${unmappedIds}건에 좌표가 없습니다.`;
    const legend = document.createElement("div");
    legend.className = "footwear_legend";
    legend.innerHTML =
      `<p class="modes">표시 <button data-view="boxes" class="active">상자</button>` +
      `<button data-view="blocks">위치</button></p>` +
      `<p class="modes">색상 <button data-mode="real" class="active">기본</button>` +
      `<button data-mode="class">등급</button><button data-mode="picks">피킹</button><button data-mode="stock">재고</button></p>` +
      `<p class="items real">품번별 색상입니다. 한 상자에 한 켤레, 한 케이스에 최대 여섯 켤레로 가정합니다.</p>` +
      `<p class="items stock" style="display:none">합성 재고 · 빨강은 비어 있음, 주황은 절반, 초록은 가득 참</p>` +
      `<p class="items class" style="display:none">` +
      codes.map((c) => `<span><i style="background:${CLASS_COLORS[c] || CLASS_COLORS["?"]}"></i>${c}</span>`).join("") +
      `</p>` +
      (meta.classNote ? `<p class="source items class" style="display:none">${meta.classNote}</p>` : "") +
      `<p class="items picks" style="display:none"><span><i style="background:#e2e2e2"></i>0</span>` +
      `<span class="ramp"></span>최대 ${meta.maxPicks}회 (로그 눈금)</p>` +
      `<p class="coverage">${coverage}</p>` +
      `<details><summary>데이터와 가정</summary>` +
      `<p>위치마다 품번·사이즈 조합이 18개입니다. 수량은 합성값입니다. 도면 기준 피킹 위치는 36상자(3×6×2), 예비 위치는 28케이스(7×4)까지 적재합니다. 웨이브에는 가장 이른 주문 시각을 적용하고 선택한 배치 방식으로 품번과 사이즈를 찾습니다.</p>` +
      `<p>여러 랙 행이 한 통로를 공유합니다. 도면 기준 양면 랙 깊이 1.52m, 간격 3m, 통로 폭 1.47m입니다. 도면의 랙 동쪽은 빈 공간으로 포장대·합포장·장비·대기장 배치는 예시입니다. 주문은 Customer_Order.csv를 따릅니다. K-23-40은 원본 높이가 K-23-30과 중복돼 4단으로 추정했습니다.</p>` +
      `<p class="source">Data: ${meta.source}</p></details>`;
    return legend;
  }
}
