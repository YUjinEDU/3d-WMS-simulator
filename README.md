# warehouse-whatif

**English** · [한국어](README.ko.md)

**Drop in your order file and see how many pickers you need, and why orders are late, before you hire people or move shelves.**

It is for the person who runs a small or medium warehouse where orders are picked by hand and who plans the crew in a
spreadsheet today. The order file is a CSV or Excel export of your shop or WMS. It stays on your computer: the
simulation runs in your browser or in Node, and nothing is uploaded.

<!-- Picture: CI (workflow Warehouse checks), artifact ask-page-screenshots (gh run download <id> -n ask-page-screenshots),
     example-en-1440-light.png cropped to the box (120, 0, 1310, 668) with Pillow, saved as PNG. -->
<img src="docs/img/ask/answer-en.png" alt="The answer page: how many pickers a day of orders needs, one dot per crew size from 1 to 8, with what was assumed beside it" width="100%">

<sub>The built-in example, one real day of a shoe warehouse (12 January 2023, 208 orders): <b>3 pickers are enough, the last order is packed at 12:20 (12:13 to 12:29 over 3 tries), and a fourth picker would save 7 min</b> (<code>src/ask/answers/example.json</code>).</sub>

<!-- Film, after the answer page and the site are merged: ask-en.gif of the CI artifact ask-film (npm run test:ask:film) as
     docs/img/ask/film-en.gif under the picture, and under it the "readme" sentence of its film.json ("Shortened: ..."). -->

## Try it with your own file

You need [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org/) 20 or newer. Open a terminal (on Windows:
Start, type `cmd`, Enter) and run:

```bash
git clone https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
```

Copy your export into the new `3d-WMS-simulator` folder (inside the folder the terminal opened in) as `orders.csv`, or an
Excel file as `orders.xlsx` with that name in the command. Then:

```bash
node lab/cli.js people orders.csv
```

Nothing has to be installed for this command; if the file is not there, it says in which folder it looked. It plays the
day with 1 to 8 pickers, up to three tries each, and prints the answer, a table and everything it assumed, in about a
minute. Two more questions: the smallest crew that has every order packed by 16:00 when
the items fit in a hand, and, with 2 pickers, why orders are late and what would help:

```bash
node lab/cli.js people orders.csv --deadline 16:00 --itemSize hand
node lab/cli.js why orders.csv --pickers 2 --deadline 16:00
```

**What the file needs:** one row per order line, with an order number and a product code (SKU); a time and a quantity
column help. The column names of Shopify, Amazon, eBay, Odoo, Cafe24, Naver Smart Store and Coupang exports are known
(`lab/lib/orders.js`). If the reader does not know yours, it stops and names the column it could not find. Then rename
the headers of those columns to `order_id`, `sku`, `qty` and `order_time` and leave the others as they are, as in the
[example file](src/ask/examples/footwear-2023-01-12.csv).
`node lab/cli.js check_orders orders.csv` shows how a file is read, without simulating.

**The same in your browser.** This needs one install and a build:

```bash
npm ci
npm run build
npm start
```

Open <http://localhost:3001/ask/> and drop your file on the page. CI checks in Chrome that a dropped file gives the same
answer as the command. The 3D warehouse is at <http://localhost:3001/>.

<!-- After the first release (package published, page deployed), uncomment this block and put in the real address.
## Without cloning

With Node 20 or newer and nothing else: the answer for your file, then the page and the 3D warehouse on
http://localhost:3001.

```bash
npx warehouse-whatif people orders.csv
npx warehouse-whatif
```

Or open the page, nothing to install: https://<owner>.github.io/<repository>/ask/
-->

## What the answer says, and what it does not

- **Checked against real picks, and it disagrees on crowding.** Against 2 million picks of another warehouse (data of
  warehouse-science.com), one person's pace agrees. A colleague in the same aisle costs 7 s a pick here and 2 s there, so
  read the crowding loss as a worst case for narrow aisles. [Model check](docs/data/model-check.md)
- **It is not your building yet.** Your orders are played in the footwear warehouse of a public dataset: three corridors,
  1.47 m aisles that two trolleys cannot pass in, packing in the middle, 1 to 8 pickers and 4 packers. Your products take
  the places of its products by how often they are ordered. Compare crew sizes with each other; do not read the clock
  times as a forecast. [Known gaps](docs/product.md#known-gaps-in-the-model)
- **What you did not give is assumed and listed beside the answer.** Every ordered product is on its shelf, and a piece
  takes the room of a shoe box unless you give `--itemSize`. That room moves the answer most: on one day, 1, 2 or 4 pieces
  in a shoe box's place gave 5, 3 and 2 pickers. [Review of the people answer](docs/design/people-review.md)
- **The reader can still misread your file.** We tested it on 51 exports it had never seen: the column names of real
  shop and warehouse programs, with rows we made up. It read 29 right at once, asked the right question for 12, refused 8
  and read 2 wrong without saying so. Every answer begins with the columns it
  read: check them.
  [Known gaps](docs/product.md#known-gaps-in-the-model)

Not there yet ([product goal](docs/product.md)): your own room, compared with the same room after you move the
shelves ([design](docs/design/two-rooms.md)), and a 3D view that opens at the moment orders fell behind.

## What is inside, for developers

<img src="docs/img/intro/topview-routes.jpg" alt="Top view of the 3D warehouse: each picker's route in its own colour, with numbered stops" width="100%">

- **One engine, four ways in:** the page, a command line with 20 tools (`node lab/cli.js --help`), a Python module that
  needs only the standard library, and an MCP server for AI agents. [lab/README.md](lab/README.md)
- **Deterministic.** A 0.25 s tick and named random streams: the same file and seeds give the same answer on every
  machine. The engine never touches three.js or the page ([architecture](docs/architecture.md)).
- **Tested.** 11 golden runs must stay byte-identical; `npm run check` is the quick check and `npm test` the gate before
  a commit ([testing](docs/testing.md)).
- **The 3D simulator** behind the answers, with its controls, how pickers wait and give way, and the research study it
  was built for: [docs/simulator.md](docs/simulator.md). All documents: [docs/README.md](docs/README.md).

## Licence, data and contributing

Code: [MIT](LICENSE). The warehouse in `data/` and the example day are derived from Furlan de Assis, R. (2024),
*Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company* (Version 1), Mendeley Data,
https://doi.org/10.17632/pf2w725pw3.1, licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The files
were converted and reduced, and the stock quantities are synthetic. Third-party parts we ship and where the project
started: [NOTICE.md](NOTICE.md).

Questions and fixes are welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Security reports: [SECURITY.md](SECURITY.md).
