# Notice

The code of this repository is under the [MIT licence](LICENSE), Copyright (c) 2026 the 3D WMS Simulator contributors.
The files in `data/` are derived from a public dataset and stay under **CC BY 4.0** (see "Data" below). Parts we use
that are not ours keep their own licences, listed here.

## Origin of the idea

This repository started in December 2026 as a fork of [confxsd/3d-warehouse-simulator](https://github.com/confxsd/3d-warehouse-simulator)
("Visualisation for slotting in logistics warehouses", Serhat Vural), a three.js page that shows the stock of depots on a grid. That
project is the origin of the idea of a 3D browser view of a warehouse. None of its files is in the working tree any
more: its code was replaced by our own in December 2026. `node scripts/upstream_remains.js` compares the working tree with the
last upstream commit (tag `upstream-confxsd`); `docs/design/upstream-inventory.md` explains the one-line coincidences that are left (the script counts them; the
idiom of the platform, such as `module.exports = {`) and what the comparison cannot see. The git history still holds the upstream files. The upstream repository
has no licence file; it is credited here as the origin of the idea, not as a source of code we ship.

## Data

`data/footwear.json`, `data/waves.json` and `data/cad_layout.json` are derived from

> Furlan de Assis, R. (2024). *Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company* (Version 1) [Data set].
> Mendeley Data. https://doi.org/10.17632/pf2w725pw3.1 — licence **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/).

The files were converted and reduced (`scripts/convert_footwear.py`, `scripts/convert_waves.py`, `scripts/extract_cad.py`); stock
quantities are synthetic. If you reuse them, keep this attribution and say that they were changed. The original dataset files are
not redistributed. `src/ask/examples/footwear-2023-01-12.csv` and the answers in `src/ask/answers/` come from the same dataset (one day as an
order file; the lines of 16 SKUs without a pick place left out), CC BY 4.0. The article that describes the dataset (Furlan de Assis, de Paula Ferreira and Ouhimmou, 2025, *Data in Brief* 61,
111837, https://doi.org/10.1016/j.dib.2025.111837, CC BY-NC 4.0) is cited, not copied.

## Third-party parts we ship

| Part | Version | Licence | Where it is |
|---|---|---|---|
| [three.js](https://threejs.org/) (`three`), including `examples/jsm/controls/OrbitControls.js` | 0.124.0 | MIT, Copyright © 2010-2020 three.js authors | bundled into `dist/app.js`; licence text in `dist/licenses/three.txt` |
| [Pretendard](https://github.com/orioncactus/pretendard) (`pretendard`), the web font | 1.3.9 | SIL Open Font License 1.1, Copyright (c) 2021 Kil Hyung-jin, with Reserved Font Name Pretendard | `dist/type/` with its `LICENSE.txt` |
| webpack runtime code (`webpack`) | 5.114.4 | MIT | inside the bundles |

## Tools we use and do not ship

webpack, webpack-cli, copy-webpack-plugin (MIT), typescript (Apache-2.0), express (MIT, used by the fake Sentry server of the tests).
[Sentry WMS](https://github.com/hightower-systems/sentry-wms) (Apache-2.0) is a workflow reference only; none of its code is here.
