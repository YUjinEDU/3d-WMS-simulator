# Changelog

All notable changes. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); there is no release yet, so everything
is under Unreleased.

## [Unreleased]

The first release. It answers one question from your own order file: how many pickers you need, and why orders are late.

**What you can do**
- Drop a day of orders (CSV or Excel, from a shop or a WMS) on the answer page and read the smallest crew that packs every order,
  with the range over three tries, a chart by crew size, and everything that was assumed. With a deadline: which orders are late
  and where their time went. The file is read and computed in your browser; nothing is uploaded.
- Ask the same in a terminal: `node lab/cli.js people orders.csv` and `node lab/cli.js why orders.csv --pickers 2`, with no
  install step. Same file, same answer, on every machine.
- Watch the day in a 3D warehouse, drive the same engine from Python or an AI agent (MCP).

**What it does not do**
- Your own building: the orders are played in one footwear warehouse of a public dataset (three corridors, 1.47 m aisles, packing in
  the middle), with 1 to 8 pickers and 4 packers. Compare crew sizes with each other rather than reading the clock times as a forecast.
- Stock: every ordered product is assumed to be on its shelf. Which products to move, and the comparison of your room with the same
  room after moving shelves, are not built yet.

**Known faults**
- Crowding costs too much: against a real pick log, a colleague in the same aisle costs 7 s a pick here and 2 s there
  (`docs/data/model-check.md`). Read a crowding loss as a worst case for narrow aisles.
- The order reader can be wrong without saying so: 2 of 51 test files with real programs' column names. Check the columns named
  at the start of every answer.
- How much of a trolley one piece takes moves the answer most, and the choices offered for it are guesses.
- Packers do not rest in the model; a small step ("a fourth picker saves little") can hide a larger gain from two more.
- The answer for your own file in the terminal is in English only.

### Changed
- The front door: `/` is the answer page, the 3D page is at `/3d/`, and `/ask/` forwards to `/` with the query string kept. The two pages link to each other;
  every address stays relative (root of a host, sub-path, npm package). `docs/design/static-site.md`.

### Added
- Link previews and a 404 page for the public site: title, description and a 1200 x 630 picture (`og.jpg`) for `/` and `/3d/`, a self-contained `404.html`, absolute addresses when `PAGES_BASE_URL` is set;
  `pages.yml` on current actions (`checkout` v7, `setup-node` v7, `configure-pages` v6, `upload-pages-artifact` v5, `deploy-pages` v5). `docs/design/static-site.md`.
- The answer page (`/` of the built site): drop an order file and read how many pickers are needed and why orders
  are late, computed in the browser; the file is not uploaded (`docs/design/screen.md`).
- `node lab/cli.js people <file>` and `node lab/cli.js why <file> --pickers N`: the same answers in a terminal, with every
  assumption listed (`lab/README.md`, `docs/design/why-late.md`).
- The page speaks English first, Korean second: `?lang=`, else the choice kept in the browser, else the browser's language, else English; a switch on the home page and in the opened
  warehouse. The words are in `src/core/words/` (`en.js`, `ko.js`, `t(key, values)`); nothing in the engine changed, and the Korean sentences it stores are translated at the screen.
  `docs/glossary.md`, `docs/design/languages.md`, `scripts/test_words.js`.
- `npx warehouse-whatif people orders.csv` and `npx warehouse-whatif`: the command of the npm package (`bin/cli.js`), a small local server for the page
  and the lab's tools; the package is 3.0 MB (it was 47.5 MB). Not published. `docs/design/package.md`.
- The lab keeps its results in `./lab-results` of the working folder when it is installed as a package (`lab/out` in a checkout).
- The page runs from any static web host, without our server: shared layout loader, one data file per layout
  (`docs/design/static-site.md`).
- CI: the quick job on Node 20, 22 and 24; a `package` job (Linux, Windows); an `appearance` job that stores screenshots and the
  computed style of the page.
- `docs/design/three-upgrade-plan.md`: the plan for the jump from three.js 0.124.
- CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, issue and pull request templates, `.editorconfig`.
- `scripts/e2e/film_ask.js` (`npm run test:ask:film`, CI artifact `ask-film`): a short film of the answer page with a dropped file, English and Korean.

### Changed
- `README.md` and `README.ko.md` are written for the product goal (`docs/product.md`): the answer, how to try it with your
  own file, what the answer does not cover. The 3D gallery, controls, movement and study 1 moved to `docs/simulator.md`.
- Licence: MIT (`LICENSE`); `data/` stays CC BY 4.0 (`NOTICE.md`).
- The page's stylesheet base is written from what the page needs; no style rule equals one of the upstream project.
- webpack 5.114, webpack-cli 7, copy-webpack-plugin 14, express 5 (tests only); the build needs no `--openssl-legacy-provider`;
  `dist/` is cleaned by the build; Node 20 or newer.
- Loading cover shown with the `hidden` attribute instead of the class `closed`.

### Removed
- The demo of the upstream project (its A-J routing demo, history popup, mock `/api`, `axios`, `server.js`, `express` in the page's
  server, the copy of `OrbitControls`, the font file `helvetiker.json`) and every file of it. `docs/design/upstream-inventory.md`.
