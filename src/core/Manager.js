import Simulator from "./Simulator";
import FootwearSimulator, { CLASS_COLORS } from "./FootwearSimulator";
import DataController from './DataController';
import { depotIds as footwearDepotIds, loadFootwearLayout, strategyOf, FILES } from './footwearLayout';
const util = require("../util")


class Manager {
  constructor({ depotSelectionId, simulationSceneId, panelId, simulatorId, depotInfoId, remoteUrl }) {
    this.depotSelectionId = depotSelectionId;
    this.simulationSceneId = simulationSceneId;
    this.panelId = panelId;
    this.simulatorId = simulatorId;
    this.depotInfoId = depotInfoId;
    this.remoteUrl = remoteUrl;
    this.selectedDepotId = null;

    this.selectedFilters = {
      weight: [],
      product: [],
      location: false
    }

    this.getHistory = this.getHistory.bind(this);
    this.updateStock = this.updateStock.bind(this);
  }

  init() {
    this.dataController = new DataController({
      url: this.remoteUrl
    });

    this.initDepotSelection();
  }

  async initDepotSelection() {
    let depotIds = footwearDepotIds().map((DepoId) => ({ DepoId }));
    if (this.remoteUrl) {
      // A server is present (mock-server.js or ?api=): it adds the A-J demo depots. Without one they are not offered.
      const remote = await this.dataController.getDepots();
      if (Array.isArray(remote)) depotIds = depotIds.concat(remote.filter((d) => !strategyOf(d.DepoId)));
      else console.log("The server did not list the demo depots; only the footwear depots are offered.");
    }

    const depotSelectionList = document.querySelector(`#${this.depotSelectionId} ul`);

    document.getElementById("DepotNotice").textContent = depotIds.length ? "기존 데모에는 WMS 연구 기능이 없습니다." : "등록된 창고가 없습니다.";
    const names = new Map([
      ["FOOTWEAR-RANDOM","무작위 배치"],
      ["FOOTWEAR-CLASS-BASED","등급별 배치"],
      ["FOOTWEAR-DEDICATED","상품별 고정 배치"],
      ["FOOTWEAR-HYBRID","혼합 배치"]
    ]);
    const group = document.getElementById("DepotGroup");
    const search = document.getElementById("DepotSearch");
    const filter = () => {
      let count = 0;
      for (const li of depotSelectionList.children) {
        const b = li.firstElementChild;
        const match = (group.value === "all" || group.value === li.dataset.group) &&
          (b.dataset.label + " " + b.textContent).toLowerCase().includes(search.value.trim().toLowerCase());
        li.hidden = !match;
        if (match) count++;
      }
      document.getElementById("DepotNotice").textContent = count + "건 조회  /  기존 데모는 WMS 연구 기능을 지원하지 않습니다.";
    };
    group.onchange = search.oninput = filter;
    document.getElementById("DepotClear").onclick = () => { group.value="all"; search.value=""; filter(); };
    depotIds.sort((a,b)=>Number(names.has(b.DepoId))-Number(names.has(a.DepoId))).forEach(item => {
      let depot = document.createElement("li");
      const button = document.createElement("button");
      const name = names.get(item.DepoId);
      button.dataset.label = name || "기존 데모";
      depot.dataset.group = name ? "research" : "demo";
      button.dataset.type = name ? "연구" : "데모";
      button.setAttribute("aria-label",button.dataset.label + " " + item.DepoId);
      button.textContent = item.DepoId;
      if (name) depot.className = "research_depot";
      depot.append(button);
      depot.addEventListener('click', () => this.goToSimulationScene(item.DepoId));
      depotSelectionList.appendChild(depot);
    });
    filter();
  }

  async goToSimulationScene(selectedDepotId) {
    const depotSelectionScene = document.querySelector(`#${this.depotSelectionId}`);
    depotSelectionScene.style.display = "none";
    this.selectedDepotId = selectedDepotId;

    this.toggleLoading();
    try {
      await this.initSimulation();
      this.setDepotId(selectedDepotId);
    } catch (error) {
      console.error(error);
      const loading = document.querySelector("#Loading p");
      if (loading) loading.textContent = "Loading...";
      if (this.simulationScene) {
        this.simulationScene.style.display = "none";
        this.simulationScene.classList.remove("footwear");
      }
      depotSelectionScene.style.display = "flex";
      alert(error && error.message ? error.message : "Failed to load depot simulation.");
    } finally {
      this.toggleLoading();
    }
  }

  resetSelectedFilters() {
    this.selectedFilters = {
      weight: [],
      product: [],
      location: false
    };
    this.filterSwitchProductCategory(false);
    this.filterSwitchWeightCategory(false);
    this.updateFilterOptions("weight");
    this.updateFilterOptions("product");

    const inputs = document.querySelectorAll("#MainOps .filters_container input");
    Array.from(inputs).forEach((i) => i.checked = false);
  }

  setDepotId(id) {
    const idField = document.querySelector("#DepotInfo .depot_id");
    idField.textContent = id;
  }

  formatLayoutData(layoutData, type) {
    return util.toGridLayout(layoutData, type);
  }

  async initSimulation() {
    this.simulationScene = document.getElementById(this.simulationSceneId);
    this.simulationScene.style.display = "block";
    this.depotInfoContainer = document.getElementById(this.depotInfoId);

    const loading = document.querySelector("#Loading p");
    if (this.selectedDepotId.startsWith("FOOTWEAR-")) loading.textContent = "Loading location data...";
    // order waves are needed next, so ask for them while the layout loads
    const wavesRequest = strategyOf(this.selectedDepotId) ? fetch(FILES.waves) : null;
    if (wavesRequest) wavesRequest.catch(() => {});
    const layout = await this.getLayout(this.selectedDepotId);
    if (!layout) {
      throw new Error(`Could not load layout for ${this.selectedDepotId}.`);
    }
    if (layout.layoutType === "footwear") {
      this.simulationScene.classList.add("footwear");
      loading.textContent = "Loading order waves...";
      const response = await wavesRequest;
      if (!response.ok) {
        loading.textContent = "Missing waves.json. Run scripts/convert_waves.py and rebuild.";
        throw new Error(loading.textContent);
      }
      const replay = await response.json();
      layout.meta.replay = replay;
      if (!layout.meta.pickLines) {
        layout.meta.pickLines = replay.pickLines;
        layout.meta.unmappedLines = replay.pickLines - layout.data.reduce((total, l) => total + l.picks, 0);
        layout.meta.unmappedIds = replay.unmappedIds[this.selectedDepotId.slice("FOOTWEAR-".length)];
      }
      loading.textContent = "Building racks and cartons...";
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      this.initFootwearSimulation(layout);
      loading.textContent = "Loading...";
      return;
    }
    const layoutData = this.formatLayoutData(layout.data, "get");
    this.setFillRate(layout.fillRate);

    this.simulator = new Simulator({
      data: layoutData,
      containerId: this.simulatorId,
      size: {
        x: 39, y: 38
      },
      getHistory: this.getHistory,
      updateStock: this.updateStock,
    });

    this.handlePanel();
    this.handleFilters();
    this.handleLayoutUpload();
    this.handleReplenishmentUpload();
    this.handleZoomBtn();
    this.handleCancelRoutingBtn();
    this.handleResetFiltersBtn();
    this.handleCloseRoutingOptionsBtn();

    this.simulator.init();
    this.isLoading = false;
  }

  // Footwear dataset depots: real coordinates, read-only. The dataset has no stock quantities,
  // weight categories or editable stock, so filters / routing / uploads are hidden for these depots.
  initFootwearSimulation(layout) {
    document.querySelector("#Title h3").textContent = "WMS Studio";
    const home = document.createElement("button");
    home.className = "fw_legend_toggle";
    home.textContent = "창고 선택";
    home.onclick = () => {
      if (!this.simulator?.sim?.tickCount || confirm("현재 실행을 종료하고 창고 선택으로 돌아갈까요? 저장하지 않은 실행 기록은 사라집니다.")) location.reload();
    };
    this.depotInfoContainer.appendChild(home);
    this.isFootwear = true;

    ["#MainOps .filters_container", "#Routing", "#UploadLayout", "#UploadReplenisment"].forEach((sel) => {
      const el = document.querySelector(sel);
      if (el) el.style.display = "none";
    });

    const codes = [...new Set(layout.data.map((l) => l.code))].sort();
    const fillRateBox = this.depotInfoContainer.querySelector(".fill_rate");
    fillRateBox.style.display = "none";
    const legend = document.createElement("div");
    legend.className = "footwear_legend";
    const toggle = document.createElement("button");
    toggle.className = "fw_legend_toggle";
    toggle.textContent = "Display";
    toggle.onclick = () => { legend.hidden = !legend.hidden; };
    this.depotInfoContainer.appendChild(toggle);
    const { pickLines, unmappedLines, unmappedIds } = layout.meta;
    const coverage = pickLines ? `전체 ${pickLines.toLocaleString()}라인 중 ${unmappedLines.toLocaleString()}라인(${Math.round(100 * unmappedLines / pickLines)}%)과 배치 ID ${unmappedIds}건에 좌표가 없습니다.` : "좌표 누락 정보 없음";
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
      (layout.meta.classNote ? `<p class="source items class" style="display:none">${layout.meta.classNote}</p>` : "") +
      `<p class="items picks" style="display:none"><span><i style="background:#e2e2e2"></i>0</span>` +
      `<span class="ramp"></span>최대 ${layout.meta.maxPicks}회 (로그 눈금)</p>` +
      `<p class="coverage">${coverage}</p>` +
      `<details><summary>데이터와 가정</summary>` +
      `<p>위치마다 품번·사이즈 조합이 18개입니다. 수량은 합성값입니다. 도면 기준 피킹 위치는 36상자(3×6×2), 예비 위치는 28케이스(7×4)까지 적재합니다. 웨이브에는 가장 이른 주문 시각을 적용하고 선택한 배치 방식으로 품번과 사이즈를 찾습니다.</p>` +
      `<p>여러 랙 행이 한 통로를 공유합니다. 도면 기준 양면 랙 깊이 1.52m, 간격 3m, 통로 폭 1.47m입니다. 도면의 랙 동쪽은 빈 공간으로 포장대·합포장·장비·대기장 배치는 예시입니다. 주문은 Customer_Order.csv를 따릅니다. K-23-40은 원본 높이가 K-23-30과 중복돼 4단으로 추정했습니다.</p>` +
      `<p class="source">Data: ${layout.meta.source}</p></details>`;
    this.depotInfoContainer.appendChild(legend);

    this.simulator = new FootwearSimulator({
      data: layout.data,
      meta: { ...layout.meta, strategy: this.selectedDepotId.slice("FOOTWEAR-".length) },
      containerId: this.simulatorId,
    });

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

    this.handlePanel();
    this.handleZoomBtn();
    this.simulator.init();
  }

  toggleLoading() {
    const loadingBox = document.getElementById("Loading");
    loadingBox.classList.toggle("closed");
    this.isLoading = !this.isLoading;
  }

  handleResetFiltersBtn() {
    const btn = document.querySelector("#MainOps span.reset");

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      this.resetSelectedFilters();
    })
  }


  handlePanel() {
    const panel = document.getElementById(this.panelId);
    panel.addEventListener('click', async (e) => {
      if (e.target.id === 'Reload') {
        this.toggleLoading();
        await this.btnRefreshLayout();
        this.toggleLoading();
      }
      else if (e.target.id === 'BtnRouting') {
        await this.initRouting();
      }
      else if (e.target.id === 'BtnRoutingClear') {
        this.clearRouting();
      }
    });
  }

  handleLayoutUpload() {
    const form = document.querySelector('#UploadLayout form');
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fileInput = form.querySelector("input[type=file]");
      if (!fileInput.files || fileInput.files.length !== 1) {
        alert("Select a json file");
        return;
      }

      this.toggleLoading();

      const file = fileInput.files[0];
      try {
        const uploadedLayout = await this.dataController.uploadNewLayout(this.selectedDepotId, file);
        const formattedLayoutData = await this.formatLayoutData(uploadedLayout.info, "get");
        this.simulator.refreshLayout(formattedLayoutData);
        this.toggleLoading();
        alert("Layout updated");
      } catch (error) {
        console.log(error)
        alert("Something went wrong");
        this.toggleLoading();
      }


    })
  }

  handleReplenishmentUpload() {
    const form = document.querySelector('#UploadReplenisment form');
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fileInput = form.querySelector("input[type=file]");
      if (!fileInput.files || fileInput.files.length !== 1) {
        alert("Select an .xlsx file");
        return;
      }
      const file = fileInput.files[0];

      this.toggleLoading();

      try {
        const res = await this.dataController.uploadReplenishmentData(this.selectedDepotId, file);

        if (res && res.indexOf("success") === -1) {
          console.log(res);
          alert("Something went wrong");
        }

        await this.btnRefreshLayout();
      } catch (error) {
        console.log(error)
        alert("Something went wrong");
      }

      this.toggleLoading();
    })
  }


  filterSwitchWeightCategory(checked) {
    const container = document.querySelector(`#${this.panelId} .filters_container .weight_category_container`);
    if (checked) {
      container.style.display = "block";
    } else {
      this.selectedFilters.weight = [];
      container.style.display = "none";
    }
  }

  filterSwitchProductCategory(checked) {
    const container = document.querySelector(`#${this.panelId} .filters_container .product_category_container`);
    if (checked) {
      container.style.display = "block";
    } else {
      this.selectedFilters.product = [];
      container.style.display = "none";
    }
  }

  updateFilterOptions(type) {
    const weightOptions = document.querySelectorAll(`#${this.panelId} .filters_container .weight_category_container fieldset input`);
    const productOptions = document.querySelectorAll(`#${this.panelId} .filters_container .product_category_container fieldset input`);

    if (type === "weight") {
      if (this.selectedFilters.weight.length === 0) {
        for (let i = 0; i < productOptions.length; i++) {
          const op = productOptions[i]; op.disabled = false;
        }
      } else {
        let enabledProductOptions = new Set();
        this.selectedFilters.weight.forEach((id) => {
          this.allCategories.weight[id].forEach(enabledProductOptions.add, enabledProductOptions);
        });

        for (let i = 0; i < productOptions.length; i++) {
          const op = productOptions[i];

          if ([...enabledProductOptions].indexOf(op.value) === -1) {
            op.disabled = true;
            op.checked = false;
          } else {
            op.disabled = false;
          }
        }
      }

    }
    else if (type === "product") {
      if (this.selectedFilters.product.length === 0) {
        for (let i = 0; i < weightOptions.length; i++) {
          const op = weightOptions[i];
          op.disabled = false;
        }

      } else {
        let enabledWeightOptions = new Set();
        this.selectedFilters.product.forEach((name) => {
          console.log(name, this.allCategories.product[name])
          this.allCategories.product[name].map(p => String(p)).forEach(enabledWeightOptions.add, enabledWeightOptions);
        });


        for (let i = 0; i < weightOptions.length; i++) {
          const op = weightOptions[i];

          if ([...enabledWeightOptions].indexOf(op.value) === -1) {
            op.disabled = true;
            op.checked = false;
          } else {
            op.disabled = false;
          }
        }
      }
    }
  }

  filterConstructOptions() {
    const weightCategories = this.allCategories.weight;
    const productCategories = this.allCategories.product;

    const weightContainer = document.querySelector(`#${this.panelId} .filters_container .weight_category_container fieldset`);
    const productContainer = document.querySelector(`#${this.panelId} .filters_container .product_category_container fieldset`);

    let id = 0
    Object.keys(weightCategories).forEach((name) => {
      const inputElem = document.createElement("input");
      inputElem.type = "checkbox"
      inputElem.name = "weight_category_filter"
      inputElem.id = id
      inputElem.value = name

      const labelElem = document.createElement("label")
      labelElem.textContent = name
      labelElem.htmlFor = id

      inputElem.addEventListener("click", (e) => {
        if (e.target.checked) {
          this.selectedFilters.weight.push(e.target.value)
        } else {
          this.selectedFilters.weight = this.selectedFilters.weight.filter(item => item !== e.target.value);
        }
        this.updateFilterOptions("weight")
      })

      weightContainer.appendChild(inputElem)
      weightContainer.appendChild(labelElem)
      id += 1
    });



    id = 0
    Object.keys(productCategories).forEach((name) => {
      const inputElem = document.createElement("input");
      inputElem.type = "checkbox"
      inputElem.name = "product_category_filter"
      inputElem.id = id
      inputElem.value = name

      const labelElem = document.createElement("label")
      labelElem.textContent = name
      labelElem.htmlFor = id

      inputElem.addEventListener("click", (e) => {
        if (e.target.checked) {
          this.selectedFilters.product.push(e.target.value)
        } else {
          this.selectedFilters.product = this.selectedFilters.product.filter(item => item !== e.target.value);
        }
        this.updateFilterOptions("product") //TODO: discuss this later on
      })

      const br = document.createElement("br")

      productContainer.appendChild(inputElem)
      productContainer.appendChild(labelElem)
      productContainer.appendChild(br)
      id += 1
    });
  }

  async filterLayout() {
    const whichFilters = [];
    if (this.selectedFilters.weight.length > 0) whichFilters.push("1");
    if (this.selectedFilters.product.length > 0) whichFilters.push("2");
    if (this.selectedFilters.location) whichFilters.push("3");

    const filteredLayout = await this.dataController.filterLayout(this.selectedDepotId, whichFilters, this.selectedFilters.weight, this.selectedFilters.product);
    const formattedLayoutData = await this.formatLayoutData(filteredLayout.data, "filter");
    this.setFillRate(filteredLayout.fillRate);

    this.simulator.refreshLayout(formattedLayoutData);
  }

  async prepareCategories() {
    const categories = await this.dataController.getCategories(this.selectedDepotId);
    return {
      product: categories.Categories,
      weight: categories.Weigths
    }
  }

  async handleFilters() {
    this.allCategories = await this.prepareCategories();
    this.filterConstructOptions();

    const filters = document.querySelectorAll(`#${this.panelId} .filters_container input`);
    filters.forEach((filter) => {
      filter.addEventListener("click", (e) => {
        const item = e.target;

        if (item.id === "weight_category") {
          this.filterSwitchWeightCategory(item.checked);
        }
        else if (item.id === "product_category") {
          this.filterSwitchProductCategory(item.checked);
        } else if (item.id === "location_weight") {
          this.selectedFilters.location = item.checked;
        }
      })
    })

    const btnSubmit = document.querySelector(`#${this.panelId} .filters_container button`);
    btnSubmit.addEventListener("click", async (e) => {
      const { weight, product, location } = this.selectedFilters

      if (weight.length == 0 && product.length == 0 && !location) {
        alert("select some filters");
      } else {
        this.toggleLoading()
        try {
          await this.filterLayout()
          this.toggleLoading()
        } catch (error) {
          console.log(error);
          this.toggleLoading()
          alert("Server didn't response")
        }
      }
    })

  }

  async getRouting(startDate, endDate) {
    try {
      const res = await this.dataController.getRouting(this.selectedDepotId, startDate, endDate);
      return res;
    } catch (error) {
      throw error;
    }
  }

  async updateStock(type, loc, amount, productId) {
    let opType;
    if (type === "add") {
      opType = "Add"
    } else if (type === "remove") {
      opType = "Delete"
    }

    this.toggleLoading();

    const res = await this.dataController.updateStock(this.selectedDepotId, opType, loc, amount, productId);
    if (res) {
      await this.btnRefreshLayout();
    } else {
      alert("Something went wrong")
    }

    this.toggleLoading();
    return res;
  }

  async initRouting() {
    const startDate = document.querySelector(`#Routing input[name="start_date"]`)
    const endDate = document.querySelector(`#Routing input[name="end_date"]`)

    if (!util.checkDate(startDate.value) || !util.checkDate(endDate.value)) {
      alert("Wrong date format");
      return;
    }

    this.toggleLoading();

    try {
      const res = await this.getRouting(startDate.value, endDate.value);
      if (res.length === 0) {
        alert("No order found.")
        this.toggleLoading();
        return;
      }

      this.toggleLoading();

      const ordersMapped = res.map((r) => {
        return { [r.name]: r };
      })
      this.showRoutingOptions();
      this.fillRoutingOrderSelection(ordersMapped);
    } catch (error) {
      console.log(error);
      if (res) console.log(res);
      alert("Network request error.");
      this.toggleLoading();
    }
  }

  showRoutingOptions() {
    const routingOptions = document.querySelector("#Routing .options");
    routingOptions.style.display = "block";
  }

  hideRoutingOptions() {
    const routingOptions = document.querySelector("#Routing .options");
    const list = routingOptions.getElementsByClassName("list")[0];
    routingOptions.style.display = "none";
    list.innerHTML = "";
  }

  async drawRouting(order) {
    this.clearRouting();

    if (this.simulator.isRoutingWorking()) {
      return;
    }

    this.togglePanelActivity();
    this.toggleCancelRoutingBtn();
    this.hideRoutingOptions();

    this.updateRoutingInfo({ origLen: order.origLen.toFixed(1), optLen: order.optLen.toFixed(1), orderName: order.name });
    const speed = document.querySelector(`#Routing input[name="speed"]:checked`)
    await this.simulator.drawRouting(order, parseInt(speed.id));

    this.toggleCancelRoutingBtn();
    this.togglePanelActivity();
  }

  fillRoutingOrderSelection(orders) {
    const routingOptions = document.querySelector("#Routing .options");
    routingOptions.style.display = "block";

    const routingOrderList = document.querySelector("#Routing .list");
    routingOrderList.innerHTML = "";

    orders.forEach((o) => {
      const name = Object.keys(o)[0];
      const order = o[name];
      const p = document.createElement("p");
      p.innerHTML = "&#9654; " + name;
      p.addEventListener("click", (e) => {
        this.drawRouting(order);
      });

      routingOrderList.appendChild(p);
    })
  }

  handleZoomBtn() {
    const zoomBtn = document.querySelector("#ResetZoom");
    zoomBtn.addEventListener("click", (e) => {
      this.simulator.resetZoom();
    })
  }

  handleCancelRoutingBtn() {
    const cancelBtn = document.querySelector("#CancelRouting");
    cancelBtn.addEventListener("click", (e) => {
      this.simulator.cancelRouting();
    })
  }

  toggleCancelRoutingBtn() {
    const cancelBtn = document.querySelector("#CancelRouting");
    
    if (cancelBtn.style.display === "block") {
      cancelBtn.style.display = "none"
    } else {
      cancelBtn.style.display = "block"
    }
  }

  clearRouting() {
    this.simulator.clearRouting();
    this.hideRoutingOptions();
    this.hideRoutingInfo();
  }

  // Footwear depots open from the files next to the page; only the A-J demo depots ask the server.
  async getLayout(depotId) {
    if (!strategyOf(depotId)) return this.dataController.getLayout(depotId);
    const body = await loadFootwearLayout(depotId, async (name) => {
      const response = await fetch(name);
      if (!response.ok) throw new Error(`Could not load ${name} (${response.status}).`);
      return response.json();
    });
    return { fillRate: body.DepoDoluluk, data: body.info, layoutType: body.layoutType, meta: body.meta };
  }

  async btnRefreshLayout() {
    const layout = await this.getLayout(this.selectedDepotId);
    if (this.isFootwear) {
      this.simulator.refreshLayout(layout.data);
      return;
    }
    const layoutData = this.formatLayoutData(layout.data, "get");
    this.simulator.refreshLayout(layoutData);
    this.setFillRate(layout.fillRate);
  }


  handleCloseRoutingOptionsBtn() {
    const btn = document.querySelector("#Routing .options .title .close");
    btn.addEventListener("click", (e) => {
      e.preventDefault();

      this.hideRoutingOptions();
    })
  }

  async updateRoutingInfo({ orderName, origLen, optLen }) {
    const diff = (origLen - optLen).toFixed(1);
    const diffPercentage = (diff / origLen * 100).toFixed(1);

    const routingInfo = document.querySelector('#Title .routing_info');
    routingInfo.style.display = "block";

    const orderNameField = routingInfo.getElementsByClassName("order_name")[0];
    const origLenField = routingInfo.getElementsByClassName("orig_len")[0];
    const optLenField = routingInfo.getElementsByClassName("opt_len")[0];
    const diffField = routingInfo.getElementsByClassName("diff")[0];
    const diffPercentageField = routingInfo.getElementsByClassName("diff_percentage")[0];

    orderNameField.textContent = orderName;
    origLenField.textContent = origLen;
    optLenField.textContent = optLen;
    diffField.textContent = diff;
    diffPercentageField.textContent = diffPercentage;
  }

  hideRoutingInfo() {
    const routingInfo = document.querySelector('#Title .routing_info');
    routingInfo.style.display = "none";
  }

  async setFillRate(fillRate) {
    const fillRateBox = this.depotInfoContainer.querySelector('.fill_rate span');
    fillRateBox.textContent = `${fillRate.toFixed(1)}%`;
    fillRateBox.style.width = `${fillRate.toFixed(1)}%`;
  }

  async setDepotInfo() {
    const depotInfo = await this.dataController.getDepotInfo();

    const depotIdBox = this.depotInfoContainer.querySelector('.id span');
    const depotNameBox = this.depotInfoContainer.querySelector('.name span');

    depotIdBox.textContent = `${depotInfo.id}`;
    depotNameBox.textContent = `${depotInfo.name}`;
  }

  async getHistory(loc, startDate, endDate) {
    this.toggleLoading();

    try {
      const history = await this.dataController.getLocHistory(this.selectedDepotId, loc, startDate, endDate);
      this.toggleLoading();
      return history;
    } catch (error) {
      console.log(error);
      this.toggleLoading();
      alert("Something went wrong")
    }
  }

  togglePanelActivity() {
    const hider = document.querySelector("#MainOps div:first-child");
    if (hider.style.display === "block") {
      hider.style.display = "none";
    } else {
      hider.style.display = "block";
    }
  }

}

export default Manager;
