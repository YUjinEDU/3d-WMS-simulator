<h1 align="center">warehouse-whatif</h1>

<p align="center">
  <a href="https://github.com/YUjinEDU/3d-WMS-simulator/actions/workflows/warehouse.yml?query=branch%3Amain"><img src="https://github.com/YUjinEDU/3d-WMS-simulator/actions/workflows/warehouse.yml/badge.svg?branch=main" alt="The checks on main" height="20"></a>
  <a href="LICENSE"><img src="docs/img/readme/badge-mit.svg" alt="Licence: MIT" height="20"></a>
</p>

<p align="center"><b>Drop in your order file, draw your warehouse, and see how the day goes before you hire people or move shelves.</b></p>

<!-- published: open both blocks marked so (here and at the top of "Try it") when the page answers at its address.
<h3 align="center"><a href="https://yujinedu.github.io/3d-WMS-simulator/">Open it in your browser</a></h3>
published -->

<p align="center">
  <a href="#try-it-with-your-own-orders">Try it</a> ·
  <a href="#walk-through-the-warehouse">3D warehouse</a> ·
  <a href="#how-far-can-you-trust-it">How far to trust it</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="README.ko.md">한국어</a>
</p>

<!-- Film: npm run film:race, drawn from the engine's own runs of the example day; its numbers are in docs/img/film/race.json. -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/film/race-dark-en.webp">
  <img src="docs/img/film/race-light-en.webp" alt="The same 208 orders played with 2, 3 and 4 pickers side by side. Two finish at 13:41, three at 12:22, four at 12:18: 3 pickers and 2 packers are enough" width="100%">
</picture>

### The third picker saves 79 minutes. The fourth saves 4.

One real day of a shoe warehouse, 208 orders, played person by person with 2, 3 and 4 pickers. Which person is the last
one worth hiring in *your* warehouse? Give it a day of your orders and the size of your room, and it tells you in a minute
or two, on your own computer.

<sub>The film shows one try of three. Over all three, 3 pickers and 2 packers are done at 12:24 (12:17 to 12:32) and a fourth picker saves 5 minutes. <a href="src/ask/answers/example.json">The full answer</a>.</sub>

## Your orders, your room

<!-- Films: CI job film-page (npm run film:page, docs/img/film/page-*; page.json says how the page's waiting was shortened). -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/film/page-room-dark-en.webp">
  <img src="docs/img/film/page-room-light-en.webp" alt="The answer page: the candle shop's file dropped with a deadline of 16:00, the garage drawn from the form, four aisles of 3.6 m with one real round of the file walked through it, then the answer" width="100%">
</picture>

<sub>The film is the page itself, only its waiting shortened. It adds an aisle, makes the aisles one bay longer (4.8 m) and chooses a cart.</sub>

**A cart or a basket:** in the film's garage, with a cart, *"1 picker and 1 packer hold your deadline of 16:00 on a
normal day (16 December, 360 units) and on your busiest day (14 December, 506 units) alike."* With a small basket of 4,
which the page counts when nothing is chosen, the busiest day needs 2 pickers and 2 packers.

```bash
node lab/cli.js people candles.csv --room "aisles=5 length=4.8 width=1.2 shelves=3 per-shelf=6 carry=24" --deadline 16:00   # a cart
node lab/cli.js people candles.csv --room "aisles=5 length=4.8 width=1.2 shelves=3 per-shelf=6" --deadline 16:00            # a basket of 4
```

Drop a CSV or Excel export from your shop or WMS on the page, then give the room: how many aisles, how long and wide,
how many shelves one above the other, what people carry and, if you know it, how many order lines one person picks in
an hour. The drawing follows every number, and the answer is for that room. **Your file never leaves your computer:** the whole simulation runs in the browser tab, with no server and no
account.

**What to measure:** seven numbers, ten minutes with a tape measure or your own steps. [Put in your own warehouse](docs/your-warehouse.md)

**Then watch it:** the answer's day is played in 3D in the room you drew. Follow a person, walk an aisle, or look from above.

<!-- Film: CI job film-room3d (npm run film:room3d, docs/img/film/room3d-*): a visitor's room, 6 aisles of 9.6 m, with the example day. -->
<picture>
  <img src="docs/img/film/room3d-en.webp" alt="A room drawn in the form, six aisles, stood up in 3D and seen from above: pickers with totes walk the aisles, two packers work at their tables" width="100%">
</picture>

<sub>The film: a room of 6 aisles of 9.6 m drawn in the form, with the example's day (5 pickers and 2 packers) at 60 times.</sub>

<sub>The candle shop in the films is made up: 5 days before Christmas, 158 to 236 orders a day, 65 products. Make its file with <code>node src/ask/make/candles_csv.js candles.csv</code>.</sub>

## Three questions it answers

### How many people do I need?

*"3 pickers and 2 packers are enough: the last order is packed at 12:24."* For the candle shop's garage, with baskets and
the van at 16:00: 1 picker and 1 packer on a normal day, 2 and 2 on the busiest (a cart changes that: the film above).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/readme/answer-dark-en.webp">
  <img src="docs/img/readme/answer-light-en.webp" alt="The answer card: 3 pickers and 2 packers are enough, and when the last order is packed for 1 to 8 pickers">
</picture>

### Why are my orders late?

The example day with 2 pickers, 4 packers and every order due by 12:30: a late order spends 93 % of its time *waiting for
a free picker*. With a third picker, every one of them is on time. The page shows this for the example; for your own file it
is one command: `node lab/cli.js why orders.csv --pickers 2 --deadline 12:30`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/readme/why-dark-en.webp">
  <img src="docs/img/readme/why-light-en.webp" alt="Where the late orders' time went: waiting for a free picker 2 h 23 min, 93 %; walking 4 %; picking 2 %; packing 1 %">
</picture>

### What if I move my shelves?

Press <em>What if I change it?</em> and the changed room is drawn beside yours, on your own orders. In the garage, if the
products stand in no particular order today, moving the best sellers into the aisles beside packing halves the walking:
49 % less, about 23 minutes a day for everybody together.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/film/page-whatif-dark-en.webp">
  <img src="docs/img/film/page-whatif-light-en.webp" alt="What if I change it? pressed, Best sellers next to packing chosen: the changed room is drawn beside yours with the same round of the file, and the answer: 49 % less walking" width="100%">
</picture>

## Try it with your own orders

<!-- published
**Nothing to install:** open <https://yujinedu.github.io/3d-WMS-simulator/> and drop your file. It runs in your browser tab, and the file stays on your computer.

**Or on your computer,** with the command line and the same engine:
published -->
You need [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org/) 20 or newer.

```bash
git clone --depth 1 https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
node lab/cli.js people orders.csv
```

`orders.csv` is your export, copied into that folder. No export at hand? Take the
[example day](src/ask/examples/footwear-2023-01-12.csv): `node lab/cli.js people src/ask/examples/footwear-2023-01-12.csv`.
There is nothing to install for this command.

**In your own room:** `node lab/cli.js people orders.csv --room "aisles=8 length=12 shelves=3 carry=24 pace=80" --deadline 16:00`

**In your browser**, with the page from the pictures and the 3D warehouse:

```bash
npm ci
npm run build
npm start
```

Then open <http://localhost:3001/> and drop your file. The 3D warehouse is at <http://localhost:3001/3d/>.

<details>
<summary><b>What the file needs, other questions, and Windows</b></summary>

- **The file:** one row per order line, with an order number and a product code (SKU); a time and a quantity column help.
  Excel works too (`orders.xlsx`). The column names of Shopify, Amazon, eBay, Odoo, Cafe24, Naver Smart Store and Coupang exports are known.
  If the reader does not know yours, it stops and names the column it could not find. Then rename those headers to
  `order_id`, `sku`, `qty` and `order_time`.
- **See how a file is read,** without simulating: `node lab/cli.js check_orders orders.csv`
- **Why orders are late with 2 pickers, and what would help:** `node lab/cli.js why orders.csv --pickers 2 --deadline 16:00`
- **Whether a change to the room makes people walk less:** `node lab/cli.js rooms orders.csv --now "aisles=8 length=12 shelves=5" --then aisles=9`
- **Windows:** press Start, type `cmd`, press Enter, and use that window.

</details>

<!-- When the package is on npm (not decided), add:
```bash
npx warehouse-whatif people orders.csv
npx warehouse-whatif
```
-->

## Walk through the warehouse

The answers come from a simulator, not from a formula. Open it and the day is already running: follow one picker, look
from above, or speed the day up. It is the shoe warehouse of a public dataset, with its real racks, products and orders.

<!-- Film: CI job film-3d (docs/img/film/3d-picker.*). -->
<picture>
  <img src="docs/img/film/3d-picker.webp" alt="Following a picker with a trolley through the aisles of the simulated shoe warehouse, picking boxes from the shelves" width="100%">
</picture>

Controls, more pictures and a three-minute video: [docs/simulator.md](docs/simulator.md).

## How far can you trust it

We would rather tell you than have you find out.

- **Your room is drawn, not your building.** Aisles, shelves and what people carry are yours; walls, doors, stock and
  refilling are not in it. Compare crew sizes with each other; read the clock times as a guide, not a forecast.
- **Crowding: the best case in your room, the worst case in the shoe warehouse.** In a room you draw, people pass each
  other freely and nobody waits for anybody. If your aisles take one person or one cart at a time, the answer is
  optimistic: you may need more people than it says. In the shoe warehouse of the example, two trolleys cannot pass, and
  meeting somebody costs more than it did in real warehouse work (below): read it there as the narrow-aisle worst case.
- **The pace is yours if you give it.** Say how many order lines one person picks in an hour and the day is played at that
  pace. If you do not, it is a real warehouse's: 50 to 100 lines an hour is ordinary on shelves; ours picks about 72 with
  a tote, about 117 with a cart. [The measurements](docs/data/pick-rates.md)
- **Checked against 2 million real picks** from another warehouse (129 days, about 80 pickers a day), data it was never
  built from: one person's pace agrees; a colleague in the same aisle cost 2 s a pick there and 7 s here.
  [How we checked](docs/data/model-check.md)
- **The size of your items can halve the answer.** For one day of a [gift shop](docs/data/public-datasets.md), 6 pickers when one item fills a shoe box, 3 when
  four fit in it. Say it with `--perShoeBox`. [What moves the answer](docs/design/people-review.md)
- **The reader can misread a file.** On 57 exports it had never seen, it read 27 right at once, asked the right question
  for 21, refused 6 and got 3 wrong without saying so (repaired since). Every answer begins with the columns it read: check them.

Everything you did not give is listed beside the answer. All known gaps: [docs/product.md](docs/product.md#known-gaps-in-the-model).

## For developers

```python
import sys; sys.path.insert(0, "lab/python")    # run from the repository's folder; standard library only
from warehouse_lab import Lab
print(Lab().people("orders.csv", deadline="16:00")["text"])
```

```bash
claude mcp add warehouse-lab -- node lab/cli.js mcp    # the same 21 tools for an AI agent
```

- **One engine** behind the page, the command line, Python and MCP: plain JavaScript, no dependencies at run time. [Architecture](docs/architecture.md)
- **Same file, same answer,** on every machine: a 0.25 s tick and named random streams, held by 11 runs that must stay byte-identical. [Testing](docs/testing.md)
- **Swap the rules:** write your own dispatch policy and compare it with ours on the same luck. [lab/README.md](lab/README.md)

New here? [CONTRIBUTING.md](CONTRIBUTING.md) takes you from clone to the first green test. Security reports: [SECURITY.md](SECURITY.md).

## Licence and data

Code: [MIT](LICENSE). The warehouse in `data/` and the example day are derived from Furlan de Assis, R. (2024),
*Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company* (Version 1), Mendeley Data,
https://doi.org/10.17632/pf2w725pw3.1, licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The files
were converted and reduced, and the stock quantities are synthetic. Third-party parts we ship and where the project
started: [NOTICE.md](NOTICE.md).

<!-- Every number above, with the command that makes it again: node scripts/readme_numbers.js (--run also plays the garage).
     Pictures: docs/img/readme/{answer,why}-*.webp are crops of the CI artifact ask-page-screenshots;
     the check of this page as GitHub shows it: npm run test:readme:screen (CI artifact readme-screenshots). -->
