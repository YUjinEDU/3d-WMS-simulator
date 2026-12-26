# What we inherited from the upstream project

Goal (owner, 2026-12-27): the licence of the whole repository is clear, so the code of the upstream project must not be in it.
The upstream project is `confxsd/3d-warehouse-simulator` ("Visualisation for slotting in logistics warehouses", Serhat Vural), a three.js
page that shows depots of an A-J grid and asks an Azure backend for them. This repository started as a fork of it. Its tag
`upstream-confxsd` (`dcac572`, 2023-01-29, 51 commits, 18 files) is the reference. The upstream repository has no licence file;
its `package.json` says `ISC` with an empty author, which is not a grant by a named holder. Until nothing of it is left, we
cannot say the repository is ours to license.

Decisions of the owner (2026-12-27): the upstream demo is deleted and what we still need of it is rewritten as our own code; the
licence of the repository will be MIT; the credit to the upstream author stays in the README; `data/` stays CC BY 4.0; history is not rewritten.

`node scripts/upstream_remains.js` is the proof: it compares every file of the tag and every tracked file with the lines of the
upstream files (trimmed, spaces collapsed, 15 characters or more, so `}` and `return x;` are not counted) and prints counts only.
It never prints a line, because some upstream lines are request keys.

## Where each upstream piece stood (tag `upstream-confxsd` against `a4d324e`, the start of this work)

| Upstream file | Size | What it was | Lines of it still in the tree | Who depended on it |
|---|---:|---|---|---|
| `src/core/Simulator.js` | 26.8 KB | the scene of the A-J depots (boxes, tooltip, action bar, routing, history table) | 536 of 566 | `FootwearSimulator extends Simulator`; used it for the container and the `renderer`, `scene`, `camera`, `controls` fields only. Every method it used it overrode |
| `src/core/Manager.js` | 19.4 KB | depot list, loading, filters, uploads, routing, the footwear start-up added by us | 376 of 383 | `src/app.js`; `#Reload`, `#DepotInfo` read by `Monitor.js` and `Observation.js` |
| `src/core/DataController.js` | 5.4 KB | the REST calls of the old backend through axios, each with an embedded request key (**nine different keys**; values are not printed anywhere) | 120 of 121 | `Manager.js`; the old server answered it |
| `src/util/index.js`, `src/maps/LAYOUT_CORRIDOR_MAP.js` | 8.0 + 1.0 KB | the A-J grid: location id to coordinates | 166 of 166, 17 of 17 | `Manager.js`, `Simulator.js` and the demo server only |
| `src/lib/OrbitControls.js` | 31.0 KB | a copy of three.js `examples/jsm/controls/OrbitControls.js`, reformatted (checked: the same code token by token apart from added parentheses) | 548 of 548 | `FootwearSimulator`'s `NavigationControls.js`, the asset gallery |
| `src/lib/OBJLoader.js`, `src/static/collector_guy.obj` | 21 KB, 3.2 MB | a loader and a model of a person (no licence given) | removed 2026-12 (procedural figures) | none |
| `src/static/helvetiker.json` | 63 KB | a three.js text font | identical | `Simulator.js` only: nothing of ours draws text with it |
| `src/static/index.html` | 5.8 KB | the page: depot list, popup, filters, routing panel, uploads | 77 of 82 | `app.js`, the e2e scripts (`#Depots`, `#DepotInfo`, `#Loading`, `#SimulationContainer`, `#BuildInfo`) |
| `src/static/styles.css` | 6.9 KB | the style of that page | 196 of 196 | the page; `studio.css` and our own rules sit on top |
| `src/app.js` | 0.4 KB | entry | 8 of 9 | webpack |
| `server.js` | 0.5 KB | express static server on 3001 | identical | `npm run start:static` |
| `webpack.config.js` | 0.6 KB | bundle and copy of the static files | 7 of 10 | the build |
| `package.json`, `package-lock.json` | 0.5 KB, 68 KB | name, scripts, dependencies `axios`, `three`, `express`, `webpack`, `copy-webpack-plugin` | 10 of 17; the lock file shares no package version with the original | everything |
| `README.md`, `.gitignore` | 2.3 KB | text | none | |

Besides the files, the old project's server lived on in our `mock-server.js` (the fake `/api` for the A-J depots with random
stock, a routing demo, uploads, and `footwearLayout()` which is ours). Its CAD, dataset and footwear parts are all ours.

## What is third party and stays

| Part | Licence | Where |
|---|---|---|
| three.js 0.124 (`three`) | MIT | bundled in `dist/app.js`; `OrbitControls` is taken from the same package after step 2 |
| Pretendard (`pretendard` 1.3.9, fonts and css) | SIL Open Font License 1.1 | `dist/type/`, its `LICENSE.txt` is copied next to the fonts |
| webpack, webpack-cli, copy-webpack-plugin, typescript | MIT, MIT, MIT, Apache-2.0 | build tools, not shipped |
| the footwear dataset (Mendeley Data), derived files in `data/` | CC BY 4.0 | `data/`, attribution in `README.md` and the NOTICE file |

## Steps (each one commit, golden byte-identical, pushed, CI read)

How "nothing visible changed" is proved. The goldens cover the simulation only, so they say nothing about the page; for the page there
are three proofs: `scripts/golden/footwear_layout_api.json` (the object the engine gets is byte for byte the one of the old server),
`scripts/test_static_site.js` (every file the page asks for exists, at any sub-path) and the browser checks of CI
(`observation replay monitor operations roles experiments autonomous scanning shipment:screen handling`), which click through the
list, the scene, the panels and the PDA window and fail on any console error. What none of them see is a changed colour or margin;
that needs a person to look at the screenshots of a CI run (`scripts/e2e/out` of the browser jobs) against an earlier one.

| # | Step | Size | Risk | Proof |
|---|---|---|---|---|
| 1 | **Done.** Remove the A-J demo: the fake `/api`, uploads, routing demo, filters, history popup, `DataController`, axios, `express`, `util`, the map, `Simulator.js` (`FootwearSimulator` no longer extends it), `server.js`, `start:static`. New `src/core/Page.js` and `src/app.js` (list, loading, legend, reload), written from what the page does. `index.html` and `styles.css` carry only what the page uses. `mock-server.js` is `serve.js` (static files and the stale-bundle guard, no `express`) | about 4,700 lines removed | medium: the scene hangs on DOM ids the old code hid (`#Reload`, `#DepotInfo`) | golden; layout hash; static-site test; CI browser jobs; `upstream_remains.js` counts |
| 2 | `OrbitControls` from `three/examples/jsm/controls/OrbitControls.js` (same version 0.124, the same code); delete `src/lib/OrbitControls.js` and the unused `helvetiker.json` | 2 imports, 1,100 lines removed | low: same code | the browser jobs that move the camera (`observation`, `monitor`) |
| 3 | Rewrite what is still upstream text: the lines of `styles.css`, `index.html`, `app.js`, `webpack.config.js` and `package.json` that match | small | low, visible only as a pixel difference | CI screenshots against an earlier run |
| 4 | `LICENSE` (MIT), a NOTICE file, README licence section, `"license": "MIT"` | text | none; done only when `upstream_remains.js` is clean | the script, `npm run test:docs` |

## State after the steps

(see the end of this file, written when the last step was done)
