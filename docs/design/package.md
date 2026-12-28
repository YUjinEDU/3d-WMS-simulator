# The npm package (built and proven here, not published)

Goal (`docs/product.md`): drop in an order file and see what happens. For a person who has Node and nothing else:

```bash
npx <name> people orders.csv        # how many pickers do you need; every other tool of the lab works the same way
npx <name>                          # the 3D simulator and, one link away (/ask/), "My orders", from a small server on this computer (localhost:3001)
```

Nothing is installed beforehand and nothing leaves the computer. `<name>` is `warehouse-whatif` (chosen by the owner on
2026-12-27). **Nothing was published and no name was reserved**: putting it on npm is a step of its own that the owner starts.

## What is in the package
`npm pack` makes a tarball of **3.0 MB** (limit 5 MB; 10 MB unpacked, 180 files). `files` in `package.json` names what is in it, no
`dependencies` (three.js is inside the bundle), `engines.node >= 20`, one `bin`:

| part | what | why |
|---|---|---|
| `bin/cli.js` | the command: no argument or `serve` opens the page, everything else goes to the lab | the only entry |
| `serve.js` | the small server (also `npm start` in the repository); 127.0.0.1 only unless `--host`; the next free port from 3001 | the page needs a server only to read its files |
| `dist-package/` | the page: `app.js`, `comparison.js`, the styles, the split data of the four layouts, the picture, 24 fonts | built by `npm run build:package` (the `prepack` hook of `npm pack`) |
| `data/` | `footwear.json`, `waves.json`, `cad_layout.json`; the lab reads them, and the server sends them to the page under the same names | held once, not in `dist-package/` as well |
| `lab/`, `src/core/sim`, `src/core/session`, 4 files of `src/core/footwear`, 3 files of `scripts`, `research/study1/tuned_matched.json` | what the lab needs to run the simulator (found by following the `require`s of a `people` run and then by the test below) | no tests, no research, no documents beyond `lab/README.md` and `lab/recipes` |

Before this work `npm pack` gave **47.5 MB**: 45 MB of pictures and a video of `docs/img`, the research folders, the goldens, all
tests, and the whole `dist/`.

## What the data files cost, and what a smaller form would
Gzipped, as the tarball holds them: `waves.json` 534 KB, `footwear.json` 311 KB, the split copies of `footwear.json` for the page
(one per layout) 310 KB, so **1.15 MB of the 3.0 MB (37 %)** are the dataset, and the fonts 635 KB (already compressed), the bundle
548 KB, the engine and the lab 450 KB.
- The split files hold what `footwear.json` holds, cut by layout. The server could cut them at start-up with `splitFootwear`
  (`src/core/footwearLayout.js`) and the package would be 0.3 MB smaller. Not done: 0.3 MB is not needed to be under 5 MB, and a
  second way to the same files is one more thing to keep equal to the build.
- `waves.json` is the order history (the lab uses the first weeks of it). A form with numbers instead of keys and one array per
  column would be about half as large; the readers of it (`lab/lib/engine.js`, the page) would change and the goldens must stay
  byte-identical. Not done.
- Fonts: the page ships 24 of the 92 dynamic subsets of Pretendard (3.1 MB to 0.63 MB). The subsets are chosen by the characters that
  `src/` writes plus ASCII (`scripts/lib/fontSubset.js`); the data holds no other character than ASCII. A character outside them (a
  Korean note inside a file a person loads) is drawn by the system font that the stylesheet names after Pretendard. The static-site
  build (`dist/`) keeps all 92: only the package is reduced.

## Where the results go
The lab keeps every result (`lab/lib/store.js`). It used to write into `lab/out` of the package, which is wrong for an installed
package (a read-only folder, or the cache of `npx`). Now: `WAREHOUSE_LAB_OUT` if set; in a checkout of the repository `lab/out` as
before; in an installed package (the folder is under `node_modules`, or cannot be written) **`./lab-results` of the folder the
command is run in**. The command says so on standard error after a run.

## What was proven (`npm run test:package`, `scripts/test_package.js`, CI job `package` on Linux and Windows)
`npm pack`, then in a temporary folder outside the repository: (1) the tarball is under 5 MB; (2) `npx --package <tarball> -- <name>
people orders.csv` from an empty folder answers, and its results are in that folder's `lab-results`; (3) the same after `npm install
<tarball>`, with the package folder made unwritable (`chmod` on Linux, a deny entry with `icacls` on Windows; the test first checks
that a write fails) and nothing in it changed afterwards; (4) the server answers for the page, its scripts and styles, every font its
stylesheet names, and the three data files, and answers 404 for `/package.json`, `/../package.json`, `/lab/cli.js`, `/data/waves.json`;
(5) the package has no `dependencies`. It passes on the development PC (Windows, Node 26, 35 s) and in CI on `ubuntu-latest` and `windows-latest` (Node 22; run 52001770538, 2.98 MB packed on both).
Not proven: a browser rendering the page of the package (the browser jobs test `dist/`, the same files except the fonts and the
data paths), macOS, Node 20 and 24 for the package job (the quick job covers them for the sources), and `npx <name>` from the registry,
which needs a published package.

## Names
Free on the registry today (read only, `GET registry.npmjs.org/<name>` gave 404 for each on 2026-12-27; nothing reserved; npm
can still refuse a name that is too like an existing one when it is published):
1. **`warehouse-lab`**: says what the person gets, and `npx warehouse-lab people orders.csv` reads well. Also free: `warehouselab`.
2. **`pickwise`**: short, easy to type; says nothing about warehouses until the description is read.
3. **`warehouse-whatif`**: the product goal in a word.
`3d-wms-simulator` (the old working name) named the page, not the thing a person runs. The owner chose `warehouse-whatif` on
2026-12-27; the package and its command carry that name.

## What the owner has to decide before a first publish
`private: true` is set, so that nobody publishes by mistake (take it out for the release); the `author` field is left out on purpose; the
version (0.1.0 since the GitHub release of 2026-12-28, which does not publish to npm); whether the licence of the fonts (OFL, `type/LICENSE.txt`) and of three.js (`licenses/three.txt`) in `dist-package/`
are enough next to `LICENSE` and `NOTICE.md` (they are copied the same way as for the static site).
