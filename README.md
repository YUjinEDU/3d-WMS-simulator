# 3D WMS Simulator

A browser-based 3D digital-twin style simulator of a footwear order-picking warehouse (three.js).
The rack layout is calibrated to the CAD drawing that ships with a public order-picking dataset. Wave picking replays the real pick lines, and a synthetic inventory model drives picking, forklift replenishment and receiving.

> **Data honesty.** Pick lines, waves, orders, locations and the rack layout come from the dataset.
> Stock quantities are **synthetic**: the dataset has none, and the model assumes 1 pair per shoe box and 6 per case.
> The packing/consolidation area, floor zones and props are **illustrative** additions that are not in the CAD drawing.
> See `scripts/e2e/REPORT.md` for the full breakdown.

## Features
- Wave-batch picking with routing along the aisle graph and up to 27 items per trolley; several pickers at once.
- Demand-driven SKU replenishment by forklift, aisle-batched trips, and batched receiving trucks.
- Order consolidation and cartonisation at packing tables, then pallets to the shipping bays (illustrative).
- Top view (`T`), follow camera (`V` cycles agents, `C` changes the camera), walk mode (`F`), and a mini-map.
- Instanced rendering: tens of thousands of boxes at about 230 draw calls in the overview.

## Run
```bash
npm install
NODE_OPTIONS=--openssl-legacy-provider npm run build   # webpack 5 on Node >= 17
npm start                                              # mock backend + static files on http://localhost:3001
npm test                                               # golden regression check, then build + all headless tests
```
`npm test` runs `test:golden` (KPIs and state digest byte-identical to `scripts/golden/`) and `verify` (build + all headless tests). `npm run test:e2e` adds the browser checks on port 3041; `test:liveness` (528-run sweep) and `test:mutation` are the slow gates. Code layout and module ownership: [`docs/architecture.md`](docs/architecture.md); working rules for agents: [`CLAUDE.md`](CLAUDE.md).

The browser tests are in `scripts/e2e/` (`fw2.js`, `flow.js`; they need Chrome, set with `CHROME_PATH`).

## Sources, credits and licences

### Dataset (the data behind the simulation)
> Furlan de Assis, R. (2024). *Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company* (Version 1) [Data set]. Mendeley Data. https://doi.org/10.17632/pf2w725pw3.1 — licence **CC BY 4.0**.

Files in `data/` are **derived** from it, with changes:
- `footwear.json` and `waves.json` are built by `scripts/convert_footwear.py` (from `Storage_Location.csv`, the four `*_Storage.csv` strategies, `Support_Points_Navigation.csv` and `Product.csv`) and `scripts/convert_waves.py` (from `Picking_Wave.csv` and `Customer_Order.csv`).
- `cad_layout.json` is extracted from `Full layout.dwg` by `scripts/extract_cad.py`. The DWG is first converted to DXF with LibreDWG; LibreDWG is used as an external tool only and is not distributed.

The original dataset files are not redistributed here. Download them from the DOI above.

### Data article (process description, rack and box dimensions)
> Furlan de Assis, R., de Paula Ferreira, W., & Ouhimmou, M. (2025). Order picking dataset from a warehouse of a footwear manufacturing company. *Data in Brief*, 61, 111837. https://doi.org/10.1016/j.dib.2025.111837 — article licence **CC BY-NC 4.0** (per Crossref), unlike the dataset (CC BY 4.0). We only cite facts from it (process description, dimensions); no article text or figures are reproduced.

### Original code base
This project started as a fork of **[confxsd/3d-warehouse-simulator](https://github.com/confxsd/3d-warehouse-simulator)** ("Visualisation for slotting in logistics warehouses", Serhat Vural).
- The upstream history is kept in this repository, and its last upstream commit is tagged `upstream-confxsd`.
- The upstream repository has no LICENSE file; its `package.json` declares `"license": "ISC"`.
- `src/static/collector_guy.obj` (a 3ds Max export used by the legacy `Simulator.js`) comes from upstream, and its origin and licence are unknown. It is not used by the footwear simulator and is planned for removal.

### Referenced software
- [three.js](https://threejs.org/) r124 — MIT. [Express](https://expressjs.com/) — MIT. webpack — MIT.
- [Sentry WMS](https://github.com/hightower-systems/sentry-wms) — Apache-2.0, © hightower-systems. Planned optional WMS backend. It runs as a separate service through its REST API, and none of its code is copied into this repository. Its receiving, put-away, picking, packing and shipping process is used as the reference for the simulated workflow.

### What is real, synthetic or illustrative
- **Real (dataset):** locations, slotting strategies, waves, customer orders, the navigation graph, and the CAD rack/hall geometry.
- **Synthetic (model assumptions):** on-hand quantities (seeded), pick and travel times, the replenishment and receiving rules, and congestion.
- **Illustrative (not in the CAD drawing):** the packing/consolidation area, floor zones, equipment models and props.

The detailed breakdown is in `scripts/e2e/REPORT.md`.

## License
- New code in this repository: ISC, following the original project's declaration.
- Derived data in `data/`: CC BY 4.0, with attribution as above. Changes: format conversion, CAD extraction, and the synthetic fields added by the simulator, which are marked as such.
- Third-party components keep their own licences.
