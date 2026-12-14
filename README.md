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
npm test                                               # synthetic inventory checks (add --all for all 9,707 waves)
```
The browser tests are in `scripts/e2e/` (`fw2.js`, `flow.js`; they need Chrome, set with `CHROME_PATH`).

## Data sources and credits
- **Dataset:** R. Furlan de Assis, *Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company*, Mendeley Data, V1, 2024. doi:[10.17632/pf2w725pw3.1](https://doi.org/10.17632/pf2w725pw3.1). Licensed **CC BY 4.0**. The files in `data/` are derived from it: `footwear.json` and `waves.json` come from the CSVs, `cad_layout.json` from `Full layout.dwg` via `scripts/extract_cad.py`.
- **Original code base:** this project started as a fork of [confxsd/3d-warehouse-simulator](https://github.com/confxsd/3d-warehouse-simulator) ("Visualisation for slotting in logistics warehouses", by Serhat; `package.json` declares ISC). The original history is preserved, and its last upstream commit is tagged `upstream-confxsd`.

## License
New code in this repository: ISC, following the original project's `package.json`. Derived data in `data/`: CC BY 4.0 (see above).
