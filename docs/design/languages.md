# Languages: English first, Korean second

The 3D page is written in English and in Korean. English is the default; Korean is a full second language, not a fallback.
The words of the page are in one place: `src/core/words/` (`en.js`, `ko.js`, `index.js`, `dom.js`). The terms and why they were chosen: [../glossary.md](../glossary.md).

## Which language

First that applies:

1. `?lang=en` or `?lang=ko` in the address.
2. The visitor's own choice, kept in the browser (`localStorage`, key `wms-lang`). The switch on the page sets it: the button shows the *other* language's own name
   ("한국어" on an English page, "English" on a Korean one), so a visitor who cannot read the page can find it. It is on the home page and in the header of
   the opened warehouse (there it asks first, because the page reloads and the run starts again).
3. The first language of the browser that is Korean or English; Korean if it is Korean, English otherwise.
4. English.

`<html lang>`, the title and the labels for screen readers (`aria-label`, `alt`, `title`) follow. The language is read once when the page loads; the switch reloads it,
so a `t()` call at the top of a module is right. The comparison worker gets the language in its address (`comparison.js?lang=`).

Where there is no page (Node: tests, the lab, the CLI; a worker; a context a test builds) the default is Korean, as before, so nothing that reads a Korean sentence changed, the engine of the answer page (`src/ask/engine`) included; `WMS_LANG=en` gives English, and a worker follows the `?lang=` of its own address.

## Where the words are loaded from

- **The 3D page: one table per visit** (measured 2026-12-27). `words.js` (1 KB) is the first script of `3d/index.html`; it writes the tag of `words-en.js` or `words-ko.js`
  (76 KB / 25 KB gzip each), chosen by the same `lang.js` the words use, so the file is read and run before `app.js` and there is no flash of the other language
  (it is a blocking script, not a swap afterwards). The English file also holds the Korean `stored.*` sentences, which `shown()` needs. `app.js` went from
  1,539,679 to 1,390,835 bytes (gzip 465,842 to 416,108) and `comparison.js` from 535,878 to 387,051 (183,481 to 134,138); with the file of the visit a visitor
  downloads 71 KB less raw, 24 KB less gzip, and one more request. The comparison worker (`comparison.js?lang=`) loads the same file with `importScripts`.
  `src/core/words/tables.browser.js` is what the page build puts in place of `tables.js`; Node and the tests still have both tables. A sentence the engine stores in Korean must be a `stored.*` key (`stored()` refuses any other), because the English file holds only those of the Korean table: a first version kept `kind.*` for the names of the workers in the run log, and the English page never drew (found by the `words:screen` and appearance jobs, not by the first tests; `scripts/test_static_site.js` now loads the session modules with the tables of each file alone). `scripts/test_static_site.js` runs `words.js`
  in a context for six language cases and compares the files with the tables, and fails if a bundle holds a table again.
- **The answer page's engine** (`dist/ask/engine.js`, `trial.js`) is built with `src/core/words/korean.js`, the same calls in Korean only (the engine says what it says
  on the command line, and a trial's record holds those sentences): 708,093 to 632,409 bytes and 635,525 to 559,843, where it was 557 and 485 KB before the words
  came into `src/core/session`. The 75 KB left is the whole Korean table; cutting it to the keys the engine can reach needs a list that grows stale
  (keys are also made from variables), so it is not done. Looked at again 2026-12-27: the calls in the 18 modules the engine reaches name 542 distinct keys as text, and 19 calls pass a variable (`labels.js`, `congestion.js`,
  `shipment.js`, `orderTimeline.js`, `findings.js`, `floorPlan.js`, `roleView.js`); keeping only the 542 would save about half of the 75 KB (about 15 KB gzip, in a script that is only needed when a file is dropped), and one key
  missed there changes a sentence a record stores, and with it the digest. Not worth that risk. `scripts/test_words.js` checks `korean.js` against `index.js` for every key.

## Words in code

- `t("key", { values })` returns the text; `{name}` is filled from `values`. A text is a string, or `{ one, other }` for a plural (the number is `count`; a `{count}` in
  the text is written with the language's own thousands separator). A missing key falls back to the other language, then to the key itself, so a gap is visible.
- Keys say what the text is for: `ops.find.needrepeat`, `rep.count`, `wait.aisle`. A key is used in one meaning only.
- Numbers go through `num()`, not `toLocaleString("ko-KR")`.
- Where a variable is called `t` in a function that needs `t()`, the variable is renamed.
- Korean text may stay in comments. It may not stay in a string under `src/`, outside `words/ko.js`.

## What the engine keeps

Nothing in `src/core/sim` changed. Saved recordings carry a model hash made of the files reachable from `src/core/sim`, `session/scenario.js` and `session/recording.js`
(`scripts/model_version.js`); so those files keep their Korean sentences and may not require `words/`. The screen translates them: `shown(text)`. The list of such sentences and the
names in the run log is in [../glossary.md](../glossary.md#stored-sentences). Engine and session code that makes *codes* (a wait reason, a state) is turned into words at the screen
(`session/labels.js`, `session/*Text.js`).

## Not translated

- The parameter labels and sources of `src/core/sim/parameters.js` (English only, a model file; they show in the parameter list of the replay panel).
- The asset gallery (`assets/gallery.js`, a developer page) and names of objects in the 3D scene.
- Words that are names: WMS, PDA, SKU, RF, the codes of locations (`A-01-01`), the file names.

## Tests

- `scripts/test_words.js` (in `npm run check` and `verify`): the same keys in both files; the same `{placeholders}`; no Korean letter in English; no Korean string under `src/` outside `ko.js`
  (the model files excepted, and each of their Korean pieces must be in a `stored.*` key); every `t("key")` exists and is called with the values its message takes; `index.html` equals `en.js`;
  the choice of language; plurals and missing keys.
- `scripts/e2e/words.js` (CI, with Chrome): the main screens in English have no Korean letter outside an element marked `lang`; in Korean no key name shows.
- The other browser scripts open the page with `?lang=ko`, because they look for Korean words.
- `scripts/e2e/appearance.js` shoots both languages at 1440 and 390 px: the list, the scene, every panel and tab, and what is only there in use: the three role views, the manual pick and its replay, the comparison (with its result), repeat and disruption windows, and the signs painted in the 3D scene (the textures themselves and the camera in front of the five largest). A window that does not open is written to `words/failed.json` and the others are still taken. English words are longer, so look for cut or overlapping text (`gh run download` into a new folder under `external-data/`, artifact `appearance`).

## Adding a text

Write the key in `en.js` and `ko.js` with the same placeholders, call `t()`, run `node scripts/test_words.js`. For a new warehouse term, add it to the list in `en.js` first.
