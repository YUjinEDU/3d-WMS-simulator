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
| Addresses | **The simulator is the front page** (the owner, 2026-12-27, evening: "a simulator, into which you can put your orders"). `/` is the 3D page (`src/static/index.html`, no `<base>`; its scripts, styles and data are beside it at the root of `dist/`). `ask/` is the people page, *My orders* (`src/ask/index.html`, written to `dist/ask/index.html`, with its scripts, data and engine beside it). `3d/` is a small page that forwards to `/` with the query string and the hash kept (old links, `?depot=`). A root address that carries a room (`?room=`, `#room=`: a link of the time when *My orders* was the root) goes on to `ask/` the same way, by one line in the head of `src/static/index.html`; every other root address stays. Every address is relative: the same files work at the root of a host, under a sub-path and in the npm package. The simulator leads to the people page by *My orders* in its header and the link of its card (`ask/?lang=<language>`, `src/core/people.js`); the people page leads back by a link made from its own script address (`new URL("../", page.js)`); "Back to the answer" on the day's card is the address the answer page left (`sessionStorage` `warehouse-answer`, the room behind its `#`), or `ask/`. A device with no WebGL gets one sentence and the link to `ask/` instead of the warehouse (`src/app.js`). The checks' addresses are in `scripts/e2e/addresses.js`. **One wordmark** is in the header of the simulator (`src/core/footwear/Monitor.js`) and above its list of warehouses (`src/static/index.html`), the people page's header carries the same: the whole name from 1280 px and from 800 to 1100 px (`brand.full`, *3D WMS Simulator* / *3D WMS 시뮬레이터*), *3D WMS* between and below (`brand.short`), the mark alone on a phone; the tabs of the header go at 1100 px (the menu ☰ has them), so that *My orders* fits. `scripts/e2e/appearance.js` (`front`, CI) takes the front page in both languages at 1440, 1280, 1024, 768 and 390 px (`front/` in the artifact) and fails when the header loses an entry, wraps, or says another name. |
| `serve.js` (`npm start`) | Serves `dist/` and nothing else, with the stale-bundle guard; a folder asked for without its closing slash (`/ask`, `/3d`) is sent on to `/ask/`, `/3d/` with the query kept, as every static host does. There is no `/api`: the A-J demo depots of the upstream project were removed on 2026-12-27 (`upstream-inventory.md`). |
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

## Titles, previews and 404 (2026-12-27)

The owner's decision: main is merged once the answer page, the people answer and the README are in, and the page goes on GitHub Pages right after, by hand (`pages.yml`).

- **Every page has a title, a description and a picture for link previews** (Open Graph and `twitter:card summary_large_image`): `scripts/lib/pagesMeta.js` adds them to `/` and `ask/` when `webpack.config.js` writes `dist/`.
  The title is the page's own (*3D WMS Simulator* for the simulator; the people page's title is its own, `src/ask/index.html`); `og:site_name`, the title of 404.html and the `<title>` of the sign are the same name. The description is English (a static tag cannot follow the visitor's language); the simulator's says what it shows and that your own orders can be put in, the people page's says what the project promises: "Drop in your order file and see what happens before you hire people or move shelves". The picture, the same for both and still the warehouse, is `src/static/og.jpg`, 1200 x 630, 126 KB, a crop of a picture the CI appearance job took of the opened warehouse
  (`en-1440-scene.png`, an earlier run of this branch); it must stay under 300 KB.
- **Addresses.** A program that reads a preview does not run the page and wants the picture's address in full, which a folder that works under any sub-path cannot know. So the build has two forms:
  with no `PAGES_BASE_URL` everything is relative (`og.jpg`, and one folder up from the `ask/` page) and works from any folder; with `PAGES_BASE_URL` (`pages.yml` sets it from `actions/configure-pages`,
  `https://<owner>.github.io/<repository>`) the picture, `og:url`, the canonical link and the links of `404.html` are absolute under it. The build refuses a value that is not an http(s) address.
- **`404.html`** is served by Pages for any address that is not a file, at that address, so it is self-contained (one inline style, no script) and its two links (the simulator and *My orders*) are the site's address, or `/` when unknown.
  It is English only: nothing under `src/` outside `ko.js` may hold Korean text. `serve.js` (`npm start`, `npx`) answers a missing address with this same page and the status 404, as Pages does.
- **The sign** (favicon): `src/static/favicon.svg`, a pallet rack with two cartons in the page's orange, drawn by us, thick enough to read at 16 px, and `src/static/apple-touch-icon.png`, 180 x 180, for the home screen of a phone
  (`scripts/make_favicon.py` draws it from the same shapes without a browser; the PNG is committed). Both pages, the forwarding `3d/` page and `404.html` name them (`404.html` by the site's address).
- **Tested** by `scripts/test_static_site.js`, at `/`, `/some-repo/` and `/a-user/Some_Repo.v2/`: title; description of 60 to 200 characters; `og:title` and `og:description` equal to them; the picture is there, under 300 KB, 1200 x 630, its type as it says, with alt text;
  `404.html` has a title, loads nothing, has no relative link and names the sign by the site's address; both icons are files of the build, the PNG 180 x 180.
- **The dry run of `pages.yml`** is part of the same test: it builds `dist/` as the workflow does (`PAGES_BASE_URL=https://owner.github.io/some-repo`, without the closing slash, into a folder of its own, `WMS_OUT_DIR`), serves it under `/some-repo/` only and asks for
  every file again, and then every address in the head of a page (picture, `og:url`, canonical) and in `404.html` must be under the site's address. It was done by hand before (the build, then the test with the variable set). It found a real fault of `pages.yml`:
  its test step ran without `PAGES_BASE_URL`, so on Pages the absolute picture would have failed it; the step has the variable now. `node scripts/test_static_site.js --no-public` leaves the second build out (about 20 seconds less).
  What it cannot show is the host: GitHub's headers and compression, the redirect of `/ask` to `/ask/` and of `/3d` to `/3d/`, and what `configure-pages` answers (its `base_url` is taken to be the site's address, with or without the closing slash).
- **Actions in `pages.yml`**, checked 2026-12-27 against the latest releases: `checkout` v7, `setup-node` v7, `configure-pages` v6, `upload-pages-artifact` v5, `deploy-pages` v5 (v3 of the upload action used the retired `upload-artifact` v3 and would fail; v4 and later leave dotfiles out of the artifact, and `dist/` has none).
  The build job has `pages: write` (configure-pages reads the Pages settings); the other workflow file, `warehouse.yml`, still uses v4 of `checkout`, `setup-node` and `upload-artifact`, which work.
- **Not done:** `/favicon.ico` (browsers that find the `<link>` do not ask for it); a Korean description (a static tag); `robots.txt` and a sitemap.

## The first visit to the people page, `ask/` (measured 2026-12-27; it was the front page `/` until the evening)

`scripts/e2e/first_visit.js` (`npm run test:visit`; CI only, in the appearance job, the tables and the raw list of requests in the artifact of that job) serves `dist/` as Pages does, from the root, text gzipped (level 6), nothing cached, and counts every request, the workers' too,
with the bytes sent (the body; headers add about 300 bytes a request). The network is the script's: *4G* is 9 Mbit/s and 170 ms before each answer, *slow* 1.6 Mbit/s and 300 ms, the bandwidth shared by all requests. Chrome says when the page shows its example answer
and when a dropped file (`footwear-2023-01-12.csv`) has its first trial computed. The times are what a CI machine did with that network: the bytes and the requests are exact, the seconds of the last column are mostly computing, not downloading.
Run 52109373660, commit a697ed5a, page at `ask/` (the numbers before, run 52047099700, commit f6afe1b, were taken with the engine loaded before the page; one run each, the seconds move by up to a quarter between runs):

| Visit | Network | Until the example shows: requests, kB | seconds | Dropped file, added: requests, kB | page reacts | first trial |
|---|---|---:|---:|---:|---:|---:|
| English | none | 24, 537 | 0.3 | 4, 1,100 | 0.2 s | 5.8 s |
| English | 4G | 20, 154 | 1.6 | 4, 1,100 | 0.02 s | 6.8 s |
| English | slow | 20, 211 | 2.9 | 4, 1,100 | 0.02 s | 11.5 s |
| Korean | none | 33, 780 | 0.3 | 4, 1,100 | 0.02 s | 5.4 s |
| Korean | 4G | 31, 455 | 2.2 | 4, 1,100 | 0.01 s | 6.5 s |
| Korean | slow | 30, 479 | 4.3 | 4, 1,100 | 0.01 s | 11.9 s |

The engine (`ask/engine.js`, now 325 kB sent) no longer comes before the example: on a network with a delay the example shows with 154 kB (English, 4G; it was 407 kB) and the engine follows; the "none" rows are a machine that has the engine too before the page says it is ready (24 requests, 537 kB). The Korean visit asks for more font subsets (the Hangul).
The people page's own files have grown with the answers it shows (`ask/answers/race.json` 33 kB sent for the three rooms). A dropped file adds `waves.json` 545 kB, `footwear.json` 318 kB, `cad_layout.json` 17 kB and the worker `ask/trial.js` 221 kB.

**The largest thing a visitor waits for, and whether he needs it.**
- *Before the example:* nothing that is only for a dropped file any more. The engine was a script read before `page.js` ran (242 kB then, 1.2 of 4.4 seconds on a slow phone) and the example answer is a file made beforehand. Made on 2026-12-27 (YUjinEDU/product-screen): `index.html` no longer loads `engine.js`; `page.js` loads it once the example is drawn, a file chosen earlier waits for it, and touching the file chooser or dragging a file over the page has the engine fetch the warehouse data (`AskEngine.prepare`). Measured above: the example shows after 2.9 s on the slow network, it was 4.4.
- *For Korean:* the Hangul font subsets (446 kB, a visit with no Korean text asks for none of them). They are needed for the text to show in Pretendard; until they arrive the browser shows its own font.
- *For a dropped file:* 1.1 MB, of which the worker (221 kB) and the data (880 kB). The engine reads all three data files (`lab/lib/engine.js`); whether an answer needs all of `waves.json` (545 kB) was not checked. These could be fetched while the visitor chooses a file.
- *Not counted:* parsing and running, which is the 5.5 to 11.8 seconds of the last column.

## First sight of the simulator (measured 2026-12-27, twice; the page was `3d/` then and is `/` now)

What a visitor meets at `/`: the class-based warehouse opens by itself, ten minutes into the first day of the data (5 January 2023, 07:42 + 10 min, when the first packers are at the benches), the camera on the packing benches, five times faster than life, one card ("One day of a shoe warehouse (5 January 2023): 3 pickers, 4 packers, 254 orders.": the orders the sim plays that day, the data names 269 order numbers and 254 have a line to pick) with *Follow a picker* and *How many people do your orders need?* (the people page, `ask/`; *My orders* is in the header too). With `prefers-reduced-motion` the same minute stands still under a large *Play*. With a day of the visitor's own left by the answer page it is that day instead (`docs/design/see-your-day.md`).
**The first picture on a phone** (2026-12-28). The camera of the wide screen (22.8, 2.7, 10.6 looking at 17, 1.05, 5.0) shows the take-away line and an empty bench on a canvas taller than wide: with the lens's 55° across the height, a phone upright (390 x 580 px of canvas, the card over its top 190 px) sees 39° across, and the packer at the right end of the bench row, who stands large at the right on a wide screen, is off to the right of it. On a canvas taller than wide (`src/core/openingView.js`, set by `FootwearSimulator.goWelcome`) the camera instead stands in the same hall at the packer nearest to the wide view's place: east along the bench row and a little south, 1.7 m up (eye height), about 2.7 m from that packer, who stands right of the middle with head and feet between the card and the bottom edge (turned to the line with a carton, 0.76 m to the left, he is still wholly in the picture: the first CI picture at 390 px in Korean had him at the left edge, cut, when the camera was placed for the bench alone), in the profile with the hands at the bench, the other benches and packers receding to the left, the take-away line in front and the racks behind. The distance and the tilt are computed from the canvas (the card's height in px, the head and the feet where the free part of the picture has them), not set by hand; the place and the side were chosen from CI pictures of seven sides of the same packer (from the south-east, where the wide view stands, the packer is seen from the back). A canvas at least as wide as high keeps the wide view: through it a packer stands in the free part down to the aspect 1, which is why 768 px (508 x 485) needs no view of its own. The same day, the same minute, the same card and header; Follow a picker and the numbered views are as they were. When the phone is turned the camera is put where the opening view of the new shape is, as long as nobody has moved it; one that was dragged, zoomed, moved by a key, a preset, a flight or Follow stays where the visitor left it (`FootwearSimulator.reopen`). Two checks hold it: `scripts/test_opening_view.js` (in `npm run check`) projects the packers through a three.js camera with the simulator's lens at ten canvas sizes and fails when the nearest one is not large (30 % of the canvas's height), with head, hands and feet in the picture and head and hands outside the card, or when he is not wholly in the picture at the line either, or when the wide view would have been enough on a phone (the rule has teeth); the `front` pass of `scripts/e2e/appearance.js` (CI) projects the people's positions through the camera the page really has, in both languages at five widths, fails on a canvas taller than wide when nobody is large in its free part, writes who is there into `front/front.json`, and turns the phone (390 x 844, 844 x 390 and back, with a drag between) to see the camera follow and stay. No pixel is judged.

Addresses: `/` is this; `/?depot=RANDOM` (or `FOOTWEAR-RANDOM`, or `?storage=`) is that warehouse standing still at the start, no card, and the whole dataset (what the browser checks use: `scripts/e2e/depotUrl.js`); `/?list` is the list of warehouses, as is a name that does not exist. The four storage ways are one choice in the run settings (Tools on a phone), in words ("Best sellers near packing" is `CLASS-BASED`), and the header says it in words too; a change opens that address (asking first when more than ten minutes of the day have run). Everything else stays where it was.
The page marks `wms:open`, `layout`, `waves`, `built` (the scene is there), `warm` (ten minutes played: 0.3 to 0.7 s of computing, so not a reason to start earlier) and `moving` (the first tick that advanced after a frame); `first_visit.js` reads them. Same method, same caveats as the table above (a CI machine, the server's 4G).

**The welcome plays one day, from a file of one day.** `waves.json` is 545 kB sent of 2.36 MB, 39 % of the bytes of the first visit, and the first picture needs 94 waves of it (21 kB). The welcome now fetches `waves-first.json` (`firstDay()` of `src/core/footwearLayout.js`, written by webpack: `waves.json` with its first day only, 57 kB sent) and plays that day; where the day ends the sim stands idle ("all done"), as a day does. Everything that reads many days still has them: a warehouse opened by name (`?depot=`), the comparison, repeat and disruption windows (their workers read `waves.json`). The sim builds its per-order tables from the waves it is given, so adding the rest of the waves later is not safe without a change in `src/core/sim`, which would change the model version; a day that ends is the honest form.

| Visit | Network | Requests | kB (gzip) | Until the first moving picture | scene built at | before (run 52061916329, the page at `3d/`: s) |
|---|---|---:|---:|---:|---:|---|
| English | none | 21 | 911 | 7.3 s | 4.8 s | 4.2 |
| English | 4G | 21 | 911 | 7.1 s | 3.9 s | 4.3 |
| English | slow | 21 | 911 | 10.6 s | 8.1 s | 7.4 |
| Korean | none | 25 | 1,020 | 6.0 s | 2.6 s | 3.6 |
| Korean | 4G | 24 | 1,020 | 7.4 s | 6.8 s | 4.9 |

Run 52109373660, commit a697ed5a, page at `/` (the same page that was at `3d/`; before: run 52061916329, commit 38018b2). The Korean slow line is not taken (the job has a time limit). The seconds move between runs by a third or more; the bytes and requests are exact.
**What changed in the table:** the bytes are the same as before to 6 kB (the header's new entry, the address helper), the requests are the same. The seconds of this run are 1.6 to 3.1 s more on every line, and that is the machine, not the move: the same job also times pure computing (the people page's first trial, English, 4G), and the first moving picture keeps to it. Before the move, runs 52099053261, 52110208275 and 52114002536: 5.3, 4.2 and 5.6 s against 5.2, 4.1 and 6.1 s of computing (0.93 to 1.03 of it). After it, runs 52109373660 (this table), 52118382533 and 52119322881: 7.1, 4.8 and 5.2 s against 6.8, 5.2 and 5.4 s (0.92 to 1.05). Compare runs by that ratio, not by their seconds.

**The largest thing now, and whether the first picture needs it.** `app.js` (416 kB sent of 1.38 MB: the three.js scene and the page; needed), then `footwear-CLASS-BASED.json` (105 kB, needed), `waves-first.json` (57 kB), the words file (27 kB English); Korean adds four fonts. In time the largest thing is not a download at all: building the scene takes 2.8 to 5 s of the 3.6 to 4.9 on this CI machine (the three.js geometry, textures and racks), a phone will be slower, and during it the page shows the words "Opening the warehouse…". What would shorten it, not done: building the scene in parts (the racks in view first).
Not looked at: a real phone (touch, a slower processor), the page with a warm cache.

## What a visitor downloads (raw / gzip, bytes)

GitHub Pages compresses text; gzip here is `zlib` level 9, a host may differ by a few per cent.

| File | Raw | gzip | Needed |
|---|---:|---:|---|
| `index.html` (the simulator) | 1,958 | 1,032 | at once |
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

## After a publication (2026-12-27)

First published 2026-12-27 from `main` 7455aa51: 177 files, 14.5 MB, every one compared byte for byte with a build of the same tree (only the two scripts that carry the build stamp differ, by the stamp).

1. `node scripts/check_published.js https://yujinedu.github.io/3d-WMS-simulator/ --commit=<the commit that was published>` (Node 20, no browser, one process, under a minute); `--dist=<folder>` names the build to compare sizes with (default `dist/`: run `npm run build` first; the line ends of a build made on Windows are not a difference).
2. One line per thing, exit 1 when any is wrong: the simulator (`/`), `/ask/` (the people page), `/3d/` (it forwards), a missing address (404 with the page that says so), `?lang=ko`; every script, style, font, image, json and worker found by reading the pages and the built files, and what loads later and fails in silence (the answer engine and its worker, `ask/days/*.json`, the example's csv, the simulator's data); the whole addresses of the link preview and of `404.html`; the build stamp equal to `--commit` (a short sha is enough); nothing asked of another origin. Each file must answer 200 with a content type that fits its name and a size like `dist/`'s.
3. If it says the site is not there, Pages has not finished or the address is not the one the deployment shows; if a file is wrong, the line names it. `scripts/test_check_published.js` (in `npm run check`) serves `dist/` under `/3d-WMS-simulator/` and shows that each fault above is found; a build made without `PAGES_BASE_URL` is accepted on a local port only.

## What only a browser can confirm (to look at in CI after a push)

1. The page at `/` of `npm start` and at the sub-path of a Pages deployment shows the four depots.
2. Choosing each footwear depot opens the scene with no error in the console, and no request to `/api` in the network list on a static host.
3. The Pretendard subsets that load are the 7 or so the text needs, and the text is not shown in a fallback font.
4. A comparison (the worker) runs under the sub-path and finds `footwear.json`, `cad_layout.json` and `waves.json`.
5. `?debug&assets` loads `738.js` under the sub-path (publicPath is taken from the script address).
