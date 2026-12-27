# Contributing

Thank you for looking. The goal of the project is in [`docs/product.md`](docs/product.md): drop in an order file and see what
happens before hiring people or moving shelves. A change that serves it is welcome; one that does not may wait. Where the project
stands: the table "Work" at the end of the same page. All documents: [`docs/README.md`](docs/README.md).

## Set up
[Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org/) 20.9 or newer (CI runs the latest 20, 22 and 24), and nothing else for the simulator and the lab.

```bash
git clone https://github.com/YUjinEDU/3d-WMS-simulator.git
cd 3d-WMS-simulator
npm ci
npm run build        # the page, into dist/
npm start            # http://localhost:3001/ (the simulator) and http://localhost:3001/ask/ (My orders)
node lab/cli.js people lab/samples/people/webshop.csv   # the lab, on a sample
```

`npm ci` ends with "1 high severity vulnerability": it is `three` 0.124, known and not reachable here ([`docs/design/three-upgrade-plan.md`](docs/design/three-upgrade-plan.md)); do not run `npm audit fix --force`.
The lab (`node lab/cli.js`) needs neither `npm ci` nor the build. If port 3001 is taken, `PORT=3002 npm start` (PowerShell: `$env:PORT=3002; npm start`).
Chrome is needed only for the browser checks (`CHROME_PATH`); they also run in CI.

## Tests, by how long they take
| command | time | when |
|---|---|---|
| `npm run check` | about 3 min | on every change: types, doc links, clearance, two goldens, build, static site |
| `npm run test:golden` | 12 s | before every commit that touches `src/core/sim` or `src/core/session` |
| `npm test` | about 3 min | before every push: the goldens and the headless checks in reduced form |
| `npm run test:session`, `test:gates`, `test:lab` | about 4, 6 and 5 min (CI, Windows runner) | what CI runs besides the above; `test:lab` can be held to few processes (`LAB_TEST_JOBS=1`) |
| `npm run test:package` | 40 s | a change of `package.json`, `bin/`, `serve.js` or the lab's files |
| `npm run test:full` | about 20 min | before a merge: the full forms, the mutation runner, the browser checks |

What each test catches and why it is in the fast or the slow gate: [`docs/testing.md`](docs/testing.md). Each simulator process takes one
core: on a machine you share, hold them to fewer (`VERIFY_JOBS=N`, `--jobs=N`, `LAB_TEST_JOBS=N`).

## Rules
- **Goldens.** A change that should not alter behaviour (a refactor, a speed-up) must keep `npm run test:golden` byte-identical. Do
  not re-record `scripts/golden/` to make a change pass. Re-record only for a behaviour change you intend, in a commit of its own
  that says so and why.
- **Per-tick objects keep one hidden class**: declare every field in the literal or factory (`undefined` until set), add no field
  later, never `delete` (`docs/architecture.md`, Performance).
- **The study is finished.** Seeds 15001 and up and the test tapes were used once (2026-12-19); do not run them to tune anything.
  Records of the study are tied to the code they ran on: a change under `src/core` or `scripts/research` makes them stale, say so
  in the pull request.
- **A run that deadlocks is a failed run**; it stays in the analysis.
- **Simulator and page.** `src/core/sim` and `src/core/session` never import three.js or touch the DOM.
- **Model what real warehouses and people do, kept simple.** Do not add realism the question does not need.
- **Data and licences.** The code is MIT (`LICENSE`); `data/` derives from a CC BY 4.0 dataset (`NOTICE.md`). Do not add third-party
  data or code without its licence in `NOTICE.md`. Never commit personal data or secrets.

## Pull requests
Small, one idea each, with the tests above that fit it and what you did not run. Fill in the template. Describe the behaviour, not
the diff. A pull request that changes how the page looks should say so and attach a screenshot; CI's `appearance` job stores
screenshots and the computed style of the page (`scripts/e2e/appearance_diff.js` compares two runs).

By contributing you agree that your contribution is under the MIT licence of the project. Be kind: [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).
