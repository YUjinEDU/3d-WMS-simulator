# Changelog

All notable changes. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

**Repaired**
- *My orders*: of a file of several days, the room form now follows the day chosen under the answer (its drawing, the one round it
  walks and the pace it suggests); it stayed on the file's first day.
- The simulator on a phone in English: the choice of role shows "Researcher" whole; it said "Researc".
- The README's film of an own room: the line cut at the top of the form is gone.

## [0.1.0] - 2026-12-28

The first release. A warehouse at work in 3D in your browser. Give it a day of your orders and your room, and it plays the day through,
person by person, to answer: how many pickers and packers you need, why orders are late, and whether moving shelves would change how far
people walk.

**Open it:** <https://yujinedu.github.io/3d-WMS-simulator/>, nothing to install.

**What you can do**
- **Watch a warehouse work**: the page opens on one real day of a shoe warehouse in 3D, already running, on a phone too. Follow a picker,
  walk the aisles, see where people wait, compare two runs.
- **Drop a day of orders** (CSV or Excel, from a shop or a WMS) on *My orders* and read the crew that packs every order by your deadline (without a deadline: up to three crews and when each is done),
  with the range over three tries, a chart by crew size, and everything that was assumed. *Copy as text* and *Print* take the answer along. With a deadline: which orders are late and
  where their time went. The day is played through with 2, 3 and 4 pickers side by side under one clock. The file is read and computed
  in your browser; nothing is uploaded. English or Korean.
- **Describe your own warehouse** in a form on that page: aisles, their length and width, shelves, how many products stand on a shelf,
  what one person carries, how many order lines one person picks in an hour, where your best sellers stand. The plan is drawn as you type, it says whether your products fit, and the
  button *How many people does this room need?* answers for your room. *What if I change it?* puts a second room beside it (one aisle
  more, wider aisles, best sellers next to packing), counts how far people walk in each, and *How many people would the changed room need?* asks the same of it. Rooms of 1 to 20 aisles of 2.4 to 30 m.
  What to measure and what does not fit: `docs/your-warehouse.md`.
- **Ask the same in a terminal**, with no install step beyond Node: `node lab/cli.js people orders.csv`, `why`, `rooms` (does a
  change to your room make people walk less?) and `check_orders` (how your file is read). Add `--room "aisles=8 length=12 shelves=3"`
  for your room (`pace=50` says how many order lines one person picks in an hour; `packing=left` or `right` puts the packing table at an end of the front wall), `--where stock.csv` for your own list of where each product stands, `--lang ko` for Korean. Same file, same answer,
  on every machine.
- **Shop exports are read as they come**: columns found by the parts of their names (published shop words in more than 25 languages), dates
  with month names and two-digit years, Excel workbooks, files of months (it answers for a normal day and your busiest day).
  Orders placed round the clock wait for the morning: you say when work starts and when the day's orders close, and the answer says
  how many hours each crew is paid.
- **Watch your own day in 3D**: under an answer for your own orders and room, *Watch this day in 3D* opens **your** room as the form drew it,
  with your crew and your orders coming in at their times. Drive the same engine from Python or an AI agent (MCP).
- How fast do people really pick, and what does our picker do beside them: `docs/data/pick-rates.md`.

**What it does not do**
- Every room is **one rectangular block** of parallel aisles with packing at the front wall (in the middle or at either end): two blocks, an L, packing
  at the side, pallets on the floor and two storeys are not drawn, and `docs/your-warehouse.md` says which way the answer errs for each.
  People pass each other in the aisles at no cost. 1 to 8 pickers and as many packers, in your own room only as many as its front has space for (the example's orders in 2 aisles of 4.8 m: 3 pickers and 2 tables); a person carries 1 to 24 boxes (more is refused: a trip is closed after 24 units of orders).
- The 3D view of your own room has no door, windows or columns, the shelves are the engine's (bays of 1.2 m, a shoe box of one size to a product), they are empty at the end because nobody refills, and a cart is a picture.
  An answer for a file without a room is played in the footwear warehouse of the example (three corridors, 1.47 m aisles, packing in the middle); compare crew sizes with each other rather than reading the
  clock times as a forecast.
- Moving shelves is counted in steps walked. The crew and the finish of the changed room come from asking the question of it (a second day played), and no single answer sets the two finishes side by side with a range.
- Stock: every ordered product is assumed to be on its shelf; nobody refills.

**Known faults**
- The rooms line "closing up all N products on the N places nearest packing would walk X % less" counts only the products in your file unless you say how
  many you keep (`--products`); it says so, but the form has no place for the number yet, so do not act on it when you keep many more.
- Crowding costs too much in the example warehouse: against a real pick log, a colleague in the same aisle costs 7 s a pick here and
  2 s there (`docs/data/model-check.md`). Read a crowding loss as a worst case for narrow aisles.
- The order reader can be wrong without saying so: 2 of 51 test files with real programs' column names. Check the columns named
  at the start of every answer.
- How much of a trolley one piece takes moves the answer most, and the choices offered for it are guesses.
- Packers do not rest in the model; a small step ("a fourth picker saves little") can hide a larger gain from two more.

### Changed
- The front door: `/` is the simulator, *My orders* (the people answer) is one of its functions at `/ask/`, and `/3d/` forwards to `/` with the query string and the part behind the # kept;
  every address stays relative (root of a host, sub-path, npm package). `docs/design/static-site.md`.

### Added
- Answers are also checked by changing a file in ways whose consequence is known (twice the orders, an hour later, other names for the same products): 256 checks on 12 files, 5 of them broken and said (`docs/design/relations.md`, `lab/test/relations.js`).
- On a phone the simulator opens on a packer at work, large in the part of the picture the card leaves free (`src/core/openingView.js`); your own room in 3D has the look of the hall, with a person to follow.
- A link with a room (`?room=`, `#room=`) of the time when *My orders* was the root of the site goes on to it.
- Orders that the file itself says are cancelled (a filled cancellation date such as "Cancelled at", a status that plainly says cancelled, or a column named cancelled that holds only yes and no; a count of cancelled units is not taken for one) are left out before anything is counted, and the first note says how many and by which column, in English and Korean; a file of only cancelled orders is refused; `--column "cancelled=none"` keeps them. A Shopify export with a voided order gave 3 orders and 12 units where 2 orders and 4 units are right (`lab/README.md`, "Your orders").
- Your own warehouse: the room form on *My orders* (`src/ask/room.js`), `people --room` and `rooms --now / --then` in the terminal, with the room's
  own sentences in English and Korean; a block of 1 to 20 aisles of 2.4 to 30 m is filled with your products and walked.
  `docs/your-warehouse.md` (and `.ko.md`) says what to measure, shows three runs and what does not fit; `docs/design/two-rooms.md`.
- `--where stock.csv` in `people`, `why` and `rooms`: your own list of where each product stands, read with the parts of a place code asked, never guessed;
  the answer says how many ordered products the list places and how its bays were taken (`docs/data/locations.md`, `docs/your-warehouse.md`).
- The visitor's pace is an input: the form asks "How many order lines does one person pick in an hour?" and `pace=` takes it in `--room` (people, why, rooms, MCP). It becomes the seconds of a pick by arithmetic from the room and the carrier, checked within 3 % against the engine; without it the answer says how many lines an hour the simulation's own pace makes in your room, and with it that the crew errs on the side of one too many (`docs/design/pace.md`).
- The answer says how one code of your list of places was read ("B-02-3" was read as aisle B, bay 2, shelf 3: ...), and what it could not know.
- The packing table at the left or the right end of the front wall (`packing=left|right`), and `--then packing=…` to count a move of the table alone.
- A crew counts one more person from 15 minutes saved; a day without a deadline names up to three crews; the first sentence of an answer is the crew.
- *Copy as text* and *Print* under a finished answer (print fits one or two pages); the 3D view of a *why* answer opens at the minute most late orders wait.
- The race on *My orders*: the same orders with three plans under one clock, for the example and for your own day.
- The 3D page opens on a warehouse already at work, with one card and one choice for storage; `/?depot=NAME` is a warehouse standing still,
  `/?list` the list. `docs/design/static-site.md`.
- The shop's working day: orders placed round the clock wait for the start, a cutoff sends later ones to the next day, hours paid per crew.
- The order reader's rounds: columns read by the parts of their names, published shop words in more than 25 languages, dates with month names,
  titles and totals around a table, a planned date is not the order date; `check_orders` says how a file is read.
- `--help` in plain words for every tool, `--version`, `--column`, exit code 2 for wrong use; `docs/data/pick-rates.md`,
  `docs/data/locations.md` and `docs/design/what-to-ask.md` (what the form must ask).
- Link previews and a 404 page for the public site: title, description and a 1200 x 630 picture (`og.jpg`) for `/` and `/ask/`, a self-contained `404.html`, absolute addresses when `PAGES_BASE_URL` is set;
  `pages.yml` on current actions (`checkout` v7, `setup-node` v7, `configure-pages` v6, `upload-pages-artifact` v5, `deploy-pages` v5). `docs/design/static-site.md`.
- *My orders* (`/ask/` of the built site): drop an order file and read how many pickers are needed and why orders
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
- `scripts/e2e/film_ask.js` (`npm run test:ask:film`, CI artifact `ask-film`): a short film of *My orders* with a dropped file, English and Korean.

### Changed
- `README.md` and `README.ko.md` introduce the simulator with films of it at work, then your own orders and your own room, how to try it,
  and how far to trust it (`docs/product.md`). The 3D gallery, controls, movement and study 1 moved to `docs/simulator.md`.
- Licence: MIT (`LICENSE`); `data/` stays CC BY 4.0 (`NOTICE.md`).
- The page's stylesheet base is written from what the page needs; no style rule equals one of the upstream project.
- webpack 5.114, webpack-cli 7, copy-webpack-plugin 14, express 5 (tests only); the build needs no `--openssl-legacy-provider`;
  `dist/` is cleaned by the build; Node 20.9 or newer to build.
- Loading cover shown with the `hidden` attribute instead of the class `closed`.

### Removed
- The demo of the upstream project (its A-J routing demo, history popup, mock `/api`, `axios`, `server.js`, `express` in the page's
  server, the copy of `OrbitControls`, the font file `helvetiker.json`) and every file of it. `docs/design/upstream-inventory.md`.

[Unreleased]: https://github.com/YUjinEDU/3d-WMS-simulator/compare/v0.1.0...main
[0.1.0]: https://github.com/YUjinEDU/3d-WMS-simulator/releases/tag/v0.1.0
