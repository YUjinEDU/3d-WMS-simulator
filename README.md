<h1 align="center">warehouse-whatif</h1>

<p align="center"><b>Drop in your order file. See what happens before you hire people or move shelves.</b></p>

<p align="center">
  <a href="#try-it-with-your-own-orders">Try it</a> ·
  <a href="#walk-through-the-warehouse">3D warehouse</a> ·
  <a href="#how-far-can-you-trust-it">How far to trust it</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="README.ko.md">한국어</a>
</p>

<!-- Film: npm run film:race, drawn from the engine's own runs of the example day; its numbers are in docs/img/film/race.json. -->
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/img/film/race-dark-en.png">
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/img/film/race-phone-dark-en.webp">
  <source media="(max-width: 600px)" srcset="docs/img/film/race-phone-light-en.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/film/race-dark-en.webp">
  <img src="docs/img/film/race-light-en.webp" alt="The same 208 orders played with 2, 3 and 4 pickers side by side. Two finish at 13:41, three at 12:22, four at 12:18: 3 pickers and 2 packers are enough" width="100%">
</picture>

### The third picker saves 79 minutes. The fourth saves 4.

That is one real day of a shoe warehouse: 208 orders, played through person by person. Which picker is the last one worth
hiring in *your* warehouse? Give it a day of your orders and it tells you, in a minute or two, on your own computer.

<sub>The film shows one try of three. Over all three, 3 pickers and 2 packers are done at 12:24 (12:17 to 12:32) and a fourth picker saves 5 minutes. <a href="src/ask/answers/example.json">The full answer</a>.</sub>

## Drop a file, read the answer

<!-- Film: CI artifact "ask-film" (npm run test:ask:film). It is taken again when the page changes. -->
<img src="docs/img/readme/ask-en.gif" alt="An order file is dropped on the page, results appear crew by crew, then the answer: how many pickers and packers are enough" width="100%">

<sub>A day this page had never seen. Shortened: the page worked 40 s on this file, the film shows it in 6 s.</sub>

A CSV or Excel export from your shop or WMS is enough. **Your file never leaves your computer:** the whole simulation runs
in the browser tab, there is no server behind it and no account.

## What a spreadsheet cannot see

<img src="docs/img/readme/wait.webp" alt="Two pickers with trolleys want the same aisle; the second waits outside until the first has come out" width="100%">

A spreadsheet adds up metres and minutes. It does not see two people who want the same narrow aisle, the 49 orders that
come in together at 11:30, or the picker who takes a break just before them. Here every
picker walks, waits, picks and brings the orders to packing, step by step, for the whole day.

| You ask | It answers, for the example day | |
|---|---|---|
| **How many people do I need?** | *3 pickers and 2 packers are enough: the last order is packed at 12:24.* | works |
| **Why are my orders late?** | *With 2 pickers, a late order spends 91 % of its time waiting for a free picker. With a third, 185 of 191 late orders are on time.* | works |
| **What if I move my shelves?** | Your room beside your room after the change, on your own orders. | [being built](docs/design/two-rooms.md) |

## Try it with your own orders

You need [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org/) 20 or newer.

```bash
git clone https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
node lab/cli.js people orders.csv
```

`orders.csv` is your export, copied into that folder. No export at hand? Take the
[example day](src/ask/examples/footwear-2023-01-12.csv): `node lab/cli.js people src/ask/examples/footwear-2023-01-12.csv`.
There is nothing to install for this command.

**In your browser**, with the page from the film and the 3D warehouse:

```bash
npm ci
npm run build
npm start
```

Then open <http://localhost:3001/ask/> and drop your file. The 3D warehouse is at <http://localhost:3001/>.

<details>
<summary><b>What the file needs, other questions, and Windows</b></summary>

- **The file:** one row per order line, with an order number and a product code (SKU); a time and a quantity column help.
  Excel works too (`orders.xlsx`). The column names of Shopify, Amazon, eBay, Odoo, Cafe24, Naver Smart Store and Coupang exports are known.
  If the reader does not know yours, it stops and names the column it could not find. Then rename those headers to
  `order_id`, `sku`, `qty` and `order_time`.
- **See how a file is read,** without simulating: `node lab/cli.js check_orders orders.csv`
- **Everything packed by 16:00, six of your items to a shoe box:** `node lab/cli.js people orders.csv --deadline 16:00 --perShoeBox 6`
- **Why orders are late with 2 pickers, and what would help:** `node lab/cli.js why orders.csv --pickers 2 --deadline 16:00`
- **Windows:** press Start, type `cmd`, press Enter, and use that window.

</details>

<!-- When the page is published and the package is on npm, uncomment this block, put in the real address, and move it to the top of this section.
**Nothing to install:** open https://<owner>.github.io/<repository>/ and drop your file. Or, with Node 20 or newer:

```bash
npx warehouse-whatif people orders.csv
npx warehouse-whatif
```
-->

## Walk through the warehouse

The answers come from this simulator, not from a formula. Open it, follow one picker, look from above, or speed the day up.
It is the shoe warehouse of a public dataset, with its real racks, products and orders.

<!-- Picture: CI artifact "appearance" (words/en-1440-scene.png), cropped to the 3D view. -->
<img src="docs/img/readme/hall.jpg" alt="The simulated shoe warehouse with its roof off: racks, packing benches, pallets, docks and the yard" width="100%">

<table>
  <tr>
    <td width="50%"><img src="docs/img/readme/corner.webp" alt="Following a picker who turns a trolley into an aisle" width="100%"></td>
    <td width="50%"><img src="docs/img/readme/packing.webp" alt="Packing benches with people and trolleys" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><b>Follow a picker</b> round the corner and into the aisle</td>
    <td align="center"><b>Packing benches</b> fill up when everybody comes back at once</td>
  </tr>
  <tr>
    <td><img src="docs/img/readme/scan.webp" alt="A picker takes a box from the shelf, scans it and puts it on the trolley" width="100%"></td>
    <td><img src="docs/img/readme/dock.webp" alt="A fork truck and the shipping doors" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><b>Reach, scan, tote:</b> every pick is played, one by one</td>
    <td align="center"><b>Trucks and docks:</b> cartons leave by the shipping doors</td>
  </tr>
</table>

Controls, more pictures and a three-minute video: [docs/simulator.md](docs/simulator.md).

## How far can you trust it

We would rather tell you than have you find out.

- **It is not your building yet.** Your orders are played in the shoe warehouse above: 1.47 m aisles, 1 to 8 pickers and as many packers.
  Compare crew sizes with each other; do not read the clock times as a forecast.
- **Checked against 2 million real picks.** One person's pace agrees. A colleague in the same aisle costs 7 s a pick here and
  2 s there, so read our crowding as the worst case, for narrow aisles. [How we checked](docs/data/model-check.md)
- **The size of your items can halve the answer.** For one day of a [gift shop](docs/data/public-datasets.md), 6 pickers when one item fills a shoe box, 3 when
  four fit in it. Say it with `--perShoeBox`. [What moves the answer](docs/design/people-review.md)
- **The reader can misread a file.** On 57 exports it had never seen (column names of real programs, rows we made up) it read
  27 right at once, asked the right question for 21, refused 6 and got 3 wrong without saying so (repaired since). Every answer begins with the columns it read: check them.

Everything you did not give is listed beside the answer. All known gaps: [docs/product.md](docs/product.md#known-gaps-in-the-model).

## For developers

```python
from warehouse_lab import Lab            # lab/python/warehouse_lab.py, standard library only
print(Lab().people("orders.csv", deadline="16:00")["text"])
```

```bash
claude mcp add warehouse-lab -- node lab/cli.js mcp    # the same 20 tools for an AI agent
```

- **One engine** behind the page, the command line, Python and MCP: plain JavaScript, no dependencies at run time, never touches the page. [Architecture](docs/architecture.md)
- **Same file, same answer,** on every machine: a 0.25 s tick and named random streams, held by 11 runs that must stay byte-identical. [Testing](docs/testing.md)
- **Swap the rules:** write your own dispatch policy and compare it with ours on the same luck. [lab/README.md](lab/README.md)

New here? [CONTRIBUTING.md](CONTRIBUTING.md) takes you from clone to the first green test. Security reports: [SECURITY.md](SECURITY.md).

## Licence and data

Code: [MIT](LICENSE). The warehouse in `data/` and the example day are derived from Furlan de Assis, R. (2024),
*Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company* (Version 1), Mendeley Data,
https://doi.org/10.17632/pf2w725pw3.1, licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The files
were converted and reduced, and the stock quantities are synthetic. Third-party parts we ship and where the project
started: [NOTICE.md](NOTICE.md).
