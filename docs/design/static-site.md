# The page without a server

Version 1 of the product ([`../product.md`](../product.md)) needs a public page with no server behind it. The footwear
warehouses open from the files in `dist/` alone, at the root of a host or under a sub-path such as `/some-repo/`.
Measured 2026-12-27 on the build of this branch.

## How it works

| Piece | What it does |
|---|---|
| `src/core/footwearLayout.js` | The one reshaping of `footwear.json` + `cad_layout.json` into the layout object (once the body of `/api/GetLayout`). Used by the browser and the tests. |
| `webpack.config.js` | Writes `footwear-base.json` (what the four depots share, 216 KB) and one `footwear-<STRATEGY>.json` per strategy (about 420 KB each) next to the whole `footwear.json`, which the comparison worker still reads. |
| `src/core/Page.js` | Lists the four depots itself. Loads one with relative addresses (`fetch("footwear-HYBRID.json")`), and asks for `waves.json` at the same time. |
| Addresses | `/` is the answer page (`src/ask/index.html`, written to `dist/index.html` with its relative addresses re-based onto `ask/`; its scripts, data and engine stay in `dist/ask/`). `/3d/` is the 3D page (`src/static/index.html` carries `<base href="../">`, so its scripts, styles and data stay at the root of `dist/`). `/ask/` is a forwarder that keeps the query string and the hash. Every address is relative: the same files work at the root of a host, under a sub-path and in the npm package. The two pages link to each other (the 3D page's `./`, the answer page's link to `3d/` made from its own script address). |
| `serve.js` (`npm start`) | Serves `dist/` and nothing else, with the stale-bundle guard; a folder asked for without its closing slash (`/3d`) is sent on to `/3d/` with the query kept, as every static host does. There is no `/api`: the A-J demo depots of the upstream project were removed on 2026-12-27 (`upstream-inventory.md`). |
| `.github/workflows/pages.yml` | Builds, uploads `dist/` and deploys it. Started by hand only; the static-site test fails if another trigger is added. |

The e2e scripts, the stale-bundle guard and `scripts/verify.sh` work as before through `serve.js`.

## Tests (no browser)

- `scripts/test_footwear_layout.js`: the object the engine receives is the same as before. `scripts/golden/footwear_layout_api.json`
  holds the SHA-256 and length of the `/api/GetLayout` body of the **unchanged** server for the four strategies. The test
  rebuilds it from `data/` and through the split files and the loader (the browser path).
  It also checks that nothing JSON would drop (`undefined`, `-0`) reaches the engine, and that a load shares no object with the next.
  (The server that produced the recorded answers was removed; the fixture is its record.)
  Do not re-record that fixture to make a change pass; a changed hash means the engine input changed.
- `scripts/test_static_site.js` (after `npm run build`; part of `npm run check`): serves `dist/` at `/`, `/some-repo/` and
  `/a-user/Some_Repo.v2/` with a plain file server (case-sensitive, 404 outside the sub-path, no fallback page) and asks
  for every file found from the references: tags in `index.html`, every `url()` of the stylesheets (92 font files), the
  worker and chunk names in the bundles, the data files named in `footwearLayout.js`. Then it opens the four depots with the loader of
  the browser against that server and compares with the recorded hash, and checks that `serve.js` serves `dist/` and nothing else.
  `--sizes` prints the table below.
  It also fails if `pages.yml` starts from anything but `workflow_dispatch`.

## What a visitor downloads (raw / gzip, bytes)

GitHub Pages compresses text; gzip here is `zlib` level 9, a host may differ by a few per cent.

| File | Raw | gzip | Needed |
|---|---:|---:|---|
| `3d/index.html` | 1,958 | 1,032 | at once |
| `page.css`, `studio.css`, `type/pretendard.css` | 118,812 | 28,113 | at once |
| `warehouse.jpg` | 215,691 | 211,513 | at once (the picture; a jpg does not compress) |
| `app.js` (three.js, scene, engine, UI) | 1,419,042 | 433,984 | at once; the depot list is drawn by it |
| Pretendard subsets for the text of the first screen | about 183,000 | (woff2) | at once; 7 of 92 files (estimate from the unicode ranges) |
| **Before the first useful picture** | **about 1.94 MB** | **about 0.86 MB** | |
| `footwear-base.json` | 216,013 | 21,113 | when a depot is opened |
| `footwear-<STRATEGY>.json` | 417,000 to 438,000 | 43,000 to 106,000 | when a depot is opened (only the chosen one) |
| `cad_layout.json` | 73,624 | 17,402 | when a depot is opened |
| `waves.json` | 2,412,767 | 546,938 | when a depot is opened |
| **Opening a depot** | **about 3.1 MB** | **about 0.63 to 0.69 MB** | |
| `comparison.js` and the three data files again | 404,032 + 4.4 MB | 142,000 + 0.88 MB | only when a comparison is run (worker) |
| `738.js` (asset gallery) | 8,470 | 3,697 | only with `?debug&assets` |

Before the work of 2026-12-27 the page was `index.html` 7,515 / 2,027, `styles.css` 22,587 / 5,275 and `app.js` 1,531,685 / 469,144 (raw / gzip); removing the A-J demo code
(its scene, axios, the grid map) took 112,000 bytes (35,000 gzip) out of `app.js`. Before it, opening a depot through `/api` cost the layout (702 to 722 KB, not compressed by the server) and `waves.json`;
a static copy would have needed the whole `footwear.json` (1.9 MB, 319 KB gzip) for any depot. Splitting it by strategy saves
1.4 MB raw and about 190 to 250 KB gzip per visit.

## Done (cheap)

- No data at the start: the depot list is known to the code (four ids, checked against the dataset by the test), so nothing but the
  page and its code is loaded before a depot is chosen.
- One file per strategy instead of the four in one (above).
- `waves.json` is requested while the layout loads, not after it.

## Not done (expensive), with the gain

| Step | Gain | Cost |
|---|---|---|
| Draw the depot list from a small entry script and load the scene (three.js, engine) only when a depot is opened | the first useful picture comes after about 0.24 MB gzip instead of 0.86; 434 KB gzip moves to the click | splitting `Manager`/`FootwearSimulator` into an entry and a chunk, and the same on every e2e script that waits for the scene |
| A smaller `waves.json` (numbers instead of repeated words and objects, or the first hours first) | about 250 to 400 KB gzip of the 547 | changes the file the engine, the worker and the lab read; goldens and the study code hash are affected |
| A smaller `warehouse.jpg` (a modern format, 1600 px) | about 150 KB | an image tool is not installed in the repository; it is a design choice for the picture |
| The worker keeps the data it fetched (it asks for 4.4 MB again on every comparison, `no-store`) | 0.9 MB gzip per comparison after the first | a cache rule for the dataset files, which are the same for a whole deployment |
| Fewer three.js parts in `app.js` | unknown, imports are already named so unused classes are dropped | measure with a bundle analyser first |
| Pre-compress (brotli) in the build for hosts that serve it | about 15 to 20 per cent of the text files | GitHub Pages does its own compression; needed only for other hosts |

## What only a browser can confirm (to look at in CI after a push)

1. The page at `/` of `npm start` and at the sub-path of a Pages deployment shows the four depots.
2. Choosing each footwear depot opens the scene with no error in the console, and no request to `/api` in the network list on a static host.
3. The Pretendard subsets that load are the 7 or so the text needs, and the text is not shown in a fallback font.
4. A comparison (the worker) runs under the sub-path and finds `footwear.json`, `cad_layout.json` and `waves.json`.
5. `?debug&assets` loads `738.js` under the sub-path (publicPath is taken from the script address).
