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

Step 3 and 4 share the commit `1c59b85` with a small change of `FootwearSimulator.js`; the licence files can be removed by hand as listed under the state.

How "nothing visible changed" is proved. The goldens cover the simulation only, so they say nothing about the page; for the page there
are three proofs: `scripts/golden/footwear_layout_api.json` (the object the engine gets is byte for byte the one of the old server),
`scripts/test_static_site.js` (every file the page asks for exists, at any sub-path) and the browser checks of CI
(`observation replay monitor operations roles experiments autonomous scanning shipment:screen handling`), which click through the
list, the scene, the panels and the PDA window and fail on any console error. What none of them see is a changed colour or margin;
that needs a person to look at the screenshots of a CI run (`scripts/e2e/out` of the browser jobs) against an earlier one.

| # | Step | Size | Risk | Proof |
|---|---|---|---|---|
| 1 | **Done.** Remove the A-J demo: the fake `/api`, uploads, routing demo, filters, history popup, `DataController`, axios, `express`, `util`, the map, `Simulator.js` (`FootwearSimulator` no longer extends it), `server.js`, `start:static`. New `src/core/Page.js` and `src/app.js` (list, loading, legend, reload), written from what the page does. `index.html` and `styles.css` carry only what the page uses. `mock-server.js` is `serve.js` (static files and the stale-bundle guard, no `express`) | about 4,700 lines removed | medium: the scene hangs on DOM ids the old code hid (`#Reload`, `#DepotInfo`) | golden; layout hash; static-site test; CI browser jobs; `upstream_remains.js` counts |
| 2 | **Done.** `OrbitControls` from `three/examples/jsm/controls/OrbitControls.js` (same version 0.124, the same code); delete `src/lib/OrbitControls.js` and the unused `helvetiker.json` | 2 imports, 1,100 lines removed | low: same code | the browser jobs that move the camera (`observation`, `monitor`) |
| 3 | **Done.** Own text for what still matched: `styles.css` is `page.css` with only the rules the page uses (the globals it relies on are restated), `webpack.config.js` is a list of copied files, `app.js` starts the page, `FootwearSimulator` takes its container as an element | small | low, visible only as a pixel difference | CI browser jobs; screenshots against an earlier run |
| 4 | **Done** (limits and reasons below; after the CSS rewrite the script exits 0 with no CSS pair and no window of three lines left): `LICENSE` (MIT, Copyright (c) 2026 the 3D WMS Simulator contributors), `NOTICE.md`, README licence section (English and Korean), `"license": "MIT"` | text | none | the script, `npm run test:docs` |

## State after the steps (2026-12-27)

`node scripts/upstream_remains.js`, working tree against tag `upstream-confxsd`:

| File of the tag | Now |
|---|---|
| `server.js`, `src/core/DataController.js`, `Manager.js`, `Simulator.js`, `src/lib/OBJLoader.js`, `OrbitControls.js`, `src/maps/LAYOUT_CORRIDOR_MAP.js`, `src/static/collector_guy.obj`, `helvetiker.json`, `styles.css`, `src/util/index.js` | not in the tree |
| `src/app.js` | rewritten; 0 of its 9 lines remain |
| `src/static/index.html` | rewritten; 4 of 82 lines remain (below) |
| `webpack.config.js` | rewritten; 2 of 10 lines remain (below) |
| `package.json` | the same project name is gone, `axios` is gone; 7 of 17 lines remain: the JSON frame and the names and version ranges of `three`, `webpack`, `webpack-cli` and `copy-webpack-plugin`, which we use as well. Dependency names are facts, not text |
| `package-lock.json` | written by npm, no code |
| `README.md`, `.gitignore` | `README.md` is ours (0 of 35 lines); `.gitignore` holds no line of 15 characters |

The remaining coincidences are 91 single lines in 54 files:

- the idiom of the platform, in the other 48 files: `module.exports = {`, `} from "three";`, `const path = require("path");`, `e.preventDefault();`, `catch (error) {`, `const frames = [];`, `const tr = document.createElement("tr");` and the like. They are in the upstream files because every JavaScript project has them;
- lines of `page.css`: one CSS declaration each (`position: absolute;`, `border: 1px solid #ccc;`, `cursor: pointer;`), found in rules of other selectors;
- 4 lines of `index.html`: the element ids the page and the e2e scripts use (`SceneDepotSelection`, `SceneSimulation`, `SimulationContainer`) and `<script src="app.js">`;
- 4 lines of `FootwearSimulator.js`: standard three.js calls (`this.scene = new Scene();`, `this.renderer.render(this.scene, this.camera);`).

None of it is a block, a function or an expression of a design.

**What the comparison can and cannot see, and why its limits are what they are.** The first version of the script counted
single lines of 15 or more characters and gave them limits (25% of a file, 20 lines in a file); I set those after I had seen the
result, and said so. They are gone. The script (`node scripts/upstream_remains.js`) now exits 1 on three things, each fixed by a
reason before it was run against the tree:

- **(a)** a file of the tag byte-identical to the file of the same path: a copy by definition;
- **(b)** three consecutive lines (blanks skipped, 60 characters together) of a tracked file that are also three consecutive lines
  of an upstream file. Two people write `module.exports = {` alone; they do not write the same three lines in a row. Result: 0.
  `package.json` is exempt: names and versions of dependencies are facts. Single lines are counted and reported, not limited;
- **(c)** a CSS selector + declaration pair equal to one of the upstream stylesheet, however ordinary. This is the owner's rule
  (equal text is not acceptable without upstream's licence) and a stylesheet has no smaller unit. Result: 0 of 611 in `page.css`,
  0 of 1,644 in `studio.css`. Before the rewrite of its base block it was 46 of 620.

It was run against 40 commits back to show it fails when it should (exit 1: 122 identical files, 38,368 windows, 1,795 CSS pairs).
It cannot see renaming and reordering: a copied function with other names, a rule with another selector but the same meaning,
and so on; nor anything that is not text. For CSS it splits a selector list inside parentheses (`:is(th, td)`) at its comma and
reads @-rules only through the plain rules inside them. What the base block of `page.css` did to reach 0: the rules were written
again from what the page needs (frame, scene layers, canvas, legend slot, loading cover) on classes of its own (`scene`,
`legend_slot`, `cover`, ...) in logical properties; what belongs to one panel moved to it (`fieldset` to `.wm_repeat`); what was
dead was dropped (`a`, `h4`, the file input, the font of `body`, all overridden by `studio.css`). A rule that says the same with
other words is still the same idea; that is what a style sheet is, and the rewrite is the judgement of what is mine. Files of the licence step: `LICENSE`, `NOTICE.md`,
the licence sections of `README.md` and `README.ko.md`, and `"license"` in `package.json`; remove them if the owner disagrees.

**The page before and after the rewrite of the base block** (CI job `appearance`, `scripts/e2e/appearance.js`, compared with
`scripts/e2e/appearance_diff.js`; runs 51999832274 and 51999845593 of 2026-12-27; Chrome on Linux, no browser on the development
PC). It photographs the list at 1280 and 390 px, the loading cover over the scene, and the opened warehouse at 1280 and 390 px, and
saves the computed style and the box of every element (39 on the list, 1,121 in the warehouse). Result: **no box moved by a
fraction of a pixel; the screenshots are the same pixel for pixel except the 8 px stamp of the build at the bottom right (270 to 315
pixels, the commit id in it), which differs just as much between two runs of the same code.** The computed style differs in four
things, all intended: `transition-timing-function` of every button (the former curve `cubic-bezier(.45, .05, .55, .95)` is now
`ease-in-out`, 150 ms), `text-align` of the table cells (`left` is now `start`, the same in a left-to-right page), `body` is no longer
`position: relative` (`html` is, and the body has no margin, so it is the same box), and the hidden cover has `opacity: 1` instead of
`0` (it is `display: none`). Not photographed: the panels' other tabs, hover and focus, the repeat panel's fieldsets, the narrow
warehouse with the side panel closed, and anything after the first screen of each; those rest on the selectors being the same and
on the browser jobs that click through them.

What this does not cover, for the owner to decide:

1. **Git history keeps the upstream files**, among them the nine request keys of `DataController.js` (in every commit up to the
   removal, and in the tag). They belonged to the upstream author's Azure backend, which is offline. They are not in the working tree.
   One key value was printed once in the terminal output of the session that did this work (an unredacted `sed`); it is in no file, commit
   or message, but it is in that session's log. If the repository is public, treat all nine as published. Rewriting history was not
   asked and not done.
2. **`src/core` changed, so recorded study runs no longer match the code hash** (`CLAUDE.md`, rule on study records): `Page.js`,
   `footwearLayout.js`, `FootwearSimulator.js` and the worker are under `src/core`. The simulator core and the goldens are untouched
   (byte-identical after every step); the manifests of fit, tune and env-check runs name the code they ran on, and `scripts/research`
   hashes `src/core` as a whole. The fast gate does not compare them (checked by search, not by running it). If the owner wants those records to stay valid, the hash
   must be taken over `src/core/sim` and `src/core/session` instead.
3. **Look at the page once.** The browser jobs of CI click through the list, the scene and the panels and fail on console errors.
   They do not compare pixels. The CSS of the removed demo is gone and the globals the panels relied on (`td`, `h4`, `fieldset`,
   `button`) were restated; a person should open a CI screenshot (or the Pages site) and compare it with an older one.
4. `express` stays as a devDependency because `scripts/sentry/fake_sentry.js` needs it; `npm start` no longer does.
