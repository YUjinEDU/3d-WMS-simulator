<h1 align="center">3D WMS Simulator</h1>

<p align="center">
  <a href="https://github.com/YUjinEDU/3d-WMS-simulator/actions/workflows/warehouse.yml?query=branch%3Amain"><img src="https://github.com/YUjinEDU/3d-WMS-simulator/actions/workflows/warehouse.yml/badge.svg?branch=main" alt="The checks on main" height="20"></a>
  <a href="LICENSE"><img src="docs/img/readme/badge-mit.svg" alt="Licence: MIT" height="20"></a>
</p>

<p align="center"><b>A warehouse at work in your browser: people pick, pack and ship a real day of orders in 3D, step by step, and you can put in your own orders and your own room.</b></p>

<h3 align="center"><a href="https://yujinedu.github.io/3d-WMS-simulator/">Open it in your browser</a></h3>

<p align="center">
  <a href="#your-own-orders-and-your-own-room">Your own orders</a> ·
  <a href="#what-you-can-do-in-it">What you can do</a> ·
  <a href="#try-it">Try it</a> ·
  <a href="#how-far-to-trust-it">How far to trust it</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="README.ko.md">한국어</a>
</p>

<!-- The first film: cuts from the frames of film:3d (picker and hall, CI run 52110718469; the bench view the site opens with, run 52108244160): python -I scripts/readme/opening_film.py docs/img/film/3d-opening.webp 800 50 67 30 <picker>/src-picker:66:120:1 <bench>/src-packing:1:45:1 <hall>/src-hall:1:31:3:200 (the hall at 5 a second). Films of the 3D page: npm run film:3d (scripts/e2e/film_3d.js, CI job film-3d, a commit with [film:3d]); cameras and minutes in docs/simulator.md. -->
<img src="docs/img/film/3d-opening.webp" alt="Three cuts from the simulator: a picker beside the trolley takes a shoe box from the shelf; a packer at the bench puts a carton on the belt; the whole hall from above with people at work" width="100%">

## Your own orders and your own room

Drop an order file from your shop or WMS, draw your room in seven numbers, and the simulator plays your day: how many
people you need, why orders are late, and what changes if the shelves move. Your file stays on your computer.
**[Try it with your orders](https://yujinedu.github.io/3d-WMS-simulator/ask/)** · [What to measure in your warehouse](docs/your-warehouse.md)

<!-- Film: npm run film:room3d (scripts/e2e/film_room3d.js); its room and numbers are in docs/img/film/room3d.json. -->
<img src="docs/img/film/room3d-en.webp" alt="Three cuts of your own room: in 3D a picker followed from behind takes a box from the shelf into the tote; on the people page the aisles are pressed up from 3 to 6 and the drawing grows; the same room in 3D from above with the crew of the answer at work" width="100%">

<!-- Film: npm run film:race, drawn from the engine's own runs of the example day; its numbers are in docs/img/film/race.json. -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/film/race-dark-en.webp">
  <img src="docs/img/film/race-light-en.webp" alt="The same 208 orders played with 2, 3 and 4 pickers side by side. Two finish at 13:41, three at 12:22, four at 12:18: 3 pickers and 2 packers are enough" width="100%">
</picture>

<sub>The third picker saves 79 minutes. The fourth saves 4. One real day of a shoe warehouse, 208 orders; over three tries the answer is *"3 pickers and 2 packers are enough: the last order is packed at 12:24 (12:17 to 12:32 over 3 tries)."*</sub>

## What you can do in it

### Follow a picker

Every picker is a person with a trolley, a pick list and a route. Follow one through the aisles and watch every box come
off the shelf.

<img src="docs/img/film/3d-picker.webp" alt="Following a picker with a trolley along an aisle of shoe racks; the picker stops, takes a box from the shelf and turns to the tote" width="100%">

<table>
  <tr>
    <td width="50%" valign="top"><b>Two trolleys, one aisle</b><br>Aisles are 1.47 m: one picker waits at the end while the other comes out.<br><img src="docs/img/film/3d-wait.webp" alt="A picker waits at the end of an aisle while another comes out of it with a trolley and turns away; then the first one goes in" width="100%"></td>
    <td width="50%" valign="top"><b>The reach truck refills</b><br>Two reach trucks bring cases to the shelves, and people step aside for them.<br><img src="docs/img/film/3d-lift.webp" alt="A reach truck in an aisle lifts a case up to a shelf and lowers its forks again" width="100%"></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top"><b>The supervisor's office</b><br>The WMS board on the wall shows what the system knows, not what is true.<br><img src="docs/img/readme/office-en.webp" alt="The supervisor office in 3D: desks with screens and a wall board with orders released, in progress, packed and short" width="100%"></td>
    <td width="50%" valign="top"><b>Compare two runs</b><br>Change one thing, such as one picker more, and see both days side by side.<br><img src="docs/img/readme/compare-en.webp" alt="The comparison of two runs, 6 pickers against 7: picks, short picks, packed and shipped orders and the pickers' waiting of both, with the difference" width="100%"></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top"><b>Pick box by box</b><br>A box counts once its label is scanned on the PDA, and the WMS can be wrong about what is on the shelf.<br><img src="docs/img/film/3d-pda.webp" alt="Close up: a picker at the shelf takes shoe boxes one by one and puts them into the totes on the trolley" width="100%"></td>
    <td width="50%" valign="top"><b>Pack and ship</b><br>Packers at their benches, and a belt that takes the cartons to the build area.<br><img src="docs/img/film/3d-packing.webp" alt="Packers working at a row of packing benches; boxes ride a belt behind them towards the cages and pallets of the build area" width="100%"></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top"><b>Floor plan</b><br>Where everybody is, who waits for whom, and why.<br><img src="docs/img/readme/floor-en.webp" alt="The floor plan: racks as grey rows, pickers as numbered dots, the list of workers and what each one is doing" width="100%"></td>
    <td width="50%" valign="top"><b>Congestion map</b><br>The minutes lost in each aisle, darker where people waited longest.<br><img src="docs/img/readme/heat-en.webp" alt="The congestion map: aisles coloured by the waiting in them, and the list of aisles with their minutes" width="100%"></td>
  </tr>
</table>

## Try it

**In your browser:** <https://yujinedu.github.io/3d-WMS-simulator/>. Nothing to install; the day is already running.

**On your computer,** with [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org/) 20.9 or newer:

```bash
git clone --depth 1 https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
npm ci && npm run build && npm start
```

Then open <http://localhost:3001/>. Keys: <kbd>V</kbd> follow a person, <kbd>T</kbd> from above, <kbd>F</kbd> walk,
<kbd>M</kbd> congestion map. More in [docs/simulator.md](docs/simulator.md).

**Without the browser,** your own orders on the command line (no `npm ci` needed):
`node lab/cli.js people src/ask/examples/footwear-2023-01-12.csv`. Put your own file in its place.

## How far to trust it

- **The warehouse is a real one:** racks, products and orders of a public dataset of a shoe warehouse. The stock is made up.
- **Checked against 2 million real picks** from another warehouse, data it was never built from: one person's pace comes
  close, but meeting a colleague in an aisle costs two to three times more here than it did there. Read the waiting as
  the worst case, aisles too narrow to pass. [How we checked](docs/data/model-check.md)
- **Your own room is simpler than your building:** no pillars, inner walls, doors or refilling, and people pass each other freely there.
  Compare crew sizes with each other; read the clock times as a guide.

All known gaps: [docs/product.md](docs/product.md#known-gaps-in-the-model).

## For developers

- **One deterministic engine** behind the 3D page, the command line, Python and MCP (21 tools for an AI agent): a 0.25 s
  tick and named random streams, the same run on every machine. [Architecture](docs/architecture.md) · [Testing](docs/testing.md)
- **Your own rules:** write a dispatch policy and compare it with ours on the same luck. [lab/README.md](lab/README.md)

New here? [CONTRIBUTING.md](CONTRIBUTING.md). Security reports: [SECURITY.md](SECURITY.md).

## Licence and data

Code: [MIT](LICENSE). The warehouse in `data/` and the example day are derived from Furlan de Assis, R. (2024),
*Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company* (Version 1), Mendeley Data,
https://doi.org/10.17632/pf2w725pw3.1, licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); converted and
reduced, the stock quantities synthetic. Third-party parts: [NOTICE.md](NOTICE.md).

<!-- Every number above, with the command that makes it again: node scripts/readme_numbers.js.
     Stills docs/img/readme/{floor,heat,office}-*.webp: CI job readme-stills (scripts/e2e/readme_stills.js); compare-*: CI artifact appearance (words/*-compare-result.png).
     Films 3d-{packing,wait,lift,pda}.webp: the frames of CI run 52110718469 (film-3d, src-*/*.jpg) encoded again to stay under 2 MB, 600 px, packing at every second frame (7.5 a second); film:3d's own WebP of packing is over its limit.
     The check of this page as GitHub shows it: npm run test:readme:screen (CI artifact readme-screenshots). -->
