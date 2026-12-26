# The answer page

The first page a visitor sees (goal: [`../product.md`](../product.md)). Code: `src/ask/`. Checked in Node by
`scripts/test_ask_page.js`, in Chrome by `scripts/e2e/ask.js`.

## Who comes, and the first ten seconds

Someone who runs a small warehouse where people pick by hand, has an order export from a shop or a WMS, and decides
staff with a spreadsheet. They have never seen a simulator. In ten seconds they want to know: *what does this tell
me, is it about my kind of problem, and what do I have to give it?* So the page opens on a finished answer, written
as a sentence they could say in a meeting, with the crew sizes beside it, and the place for their own file right
below. The 3D view comes last: it makes the answer believable, it is not the reason to come.

## Layout (one column on a phone, two from 900 px)

1. **Answer** (top). A label says whose orders these are ("Example: one day of a shoe warehouse"). The answer in one
   sentence, large. The sentence on what limits the finish. A bar per crew size 1 to 8: when the last order is
   packed, the range over the tries as a thin line, the deadline as a vertical line. Crew sizes the search did not
   need are shown as "not simulated", never drawn. The same numbers as a table below the chart (the chart is hidden
   from screen readers; the table is not).
2. **What was assumed** and **What this answer does not cover**, as two short lists beside the answer.
3. **Your own orders.** A drop zone that is also a button (opens the file picker), a "paste rows" box, an optional
   deadline, and one line: the file is read on this computer and not sent anywhere.
4. **Coming later**: "Why are we late?" and "Which products should I move?", said plainly as not working yet.
5. **Watch the day in 3D**: a link to the 3D page.
6. Footer: data credit (CC BY 4.0), licence, language switch also at the top.

Light and dark follow the system setting. Everything a file brings (file name, column names, order numbers, SKUs,
the engine's error text) is set as text, never as HTML.

## States

One region holds the answer; a status line (`aria-live`) says what changed.

| State | What shows | Next step offered |
|---|---|---|
| example | the saved footwear answer | drop your own file |
| reading | "Reading orders.csv …" | cancel |
| refused | the reason(s) from `lab/lib/orders.js`, as a list | fix the rows, or choose the columns |
| columns | "Which column is the order, which the product?" two lists of the file's own headers | run with these |
| days | the answer for the busiest day, and the other days with their pairs | run another day |
| running | which crew sizes are done, progress by trials, cancel | cancel |
| coming in | the chart fills crew by crew, the sentence says "so far" | wait or cancel |
| final | as the example, with "your file" as the label | back to the example |
| not enough | the answer says 8 is the most the model can simulate, or no crew meets the deadline | split the file, or a later deadline |
| cannot trust | no time given, why (short picks) | check the SKUs |
| engine error | the error text, said to be our fault, not the file's | try again; report it |

## What the page needs that `people --json` does not give

1. **Korean.** The JSON carries finished English sentences, and the tool takes `lang: "en"` only. A page in Korean
   needs either the sentences in the page's language (the tool's `lang` accepting `ko`, with the Korean table of
   `src/ask/crew.ko.js`, key for key the one of `crewWords.js`), or `render()`'s `ctx` beside `decision`, so that the
   page can word the decision itself. The saved answers here carry `words.ko`, made by `src/ask/make/answers.js` with
   the real `render()` and a rebuilt `ctx`.
2. **A refusal as data.** A refused file makes the tool throw; the command line prints `Error: …` and gives no JSON.
   The page needs `{ refused: { reasons: [...], next: "..." } }` with a code per reason, and for a missing column the
   file's headers as a list (today they are inside a sentence).
3. **Partial results per crew.** `onProgress(done, total)` counts trials, and `total` grows round by round, so no
   percentage can be drawn. The page needs, after each round, the rows of `decide()` so far, and the most trials the
   search can still ask for.
4. **Cancel.** `ask(file, options, onProgress)` takes `options.signal` (an `AbortSignal`); the engine must stop at the
   next trial.
5. **The orders' own warnings** (`orders.js`: header on line 3, rows left out, dates read day first) reach the page as
   English sentences inside `assumptions`, so a Korean page shows them in English. They need codes and values.
6. **A day in the 3D view.** The 3D page has no address for a day of the dataset, so the link opens the depot list.
7. **The answer as sentences, not one string.** `answer` joins its sentences; the page cuts off the first one at the
   first full stop outside brackets. An array would be safer.
8. **Words in the table.** `render()` writes the range as `"12:40 to 13:26"` and percentages as `"26 %"` itself, not
   through a word key, so a Korean table still says "to".

## Saved answers

`src/ask/answers/`, written by `node src/ask/make/answers.js` (`--check` compares):

| Answer | Made how |
|---|---|
| `example`, `late` | `node lab/cli.js people src/ask/examples/footwear-2023-01-12.csv --jobs 1 --json` (late: `--deadline 12:00`; its 9 trials all came from the store, none was simulated again) |
| `refused`, `columns` | the command line's refusal of `examples/refused.csv` and `examples/columns.csv`, two hostile files; nothing simulated |
| `days` | the example's answer, worded as if its file had held three days |
| `deadline`, `impossible`, `atmost`, `unfinished`, `untrusted`, `stuck`, `partial` | `crew.js` `nextTrials`/`decide` and `crewWords.js` `render` on a made-up shift: the engine's own search and sentences, not a simulated day (field `synthetic`) |

The example file is one lab day of the public dataset written as an order file (`src/ask/make/footwear_csv.js`): 1,574
of 1,613 pairs; the lines of 16 SKUs that have no pick place in the 3D warehouse are left out, or the tool would map every
SKU by demand, or count short picks.

## Checks

- `node scripts/test_ask_page.js` (Node, under a second): words of both languages complete, saved answers as the maker
  writes them and equal to the command line's English, every state in both languages, the view on a fake document with
  hostile file text (only ever text, never an attribute or HTML), `page.js` in a fake window (opens on the example, language,
  paste, bad deadline, stop, every state), the stand-in, size (50 KB of 60) and no other host.
- `node scripts/e2e/ask.js [outDir]` (Chrome, CI): serves `src/ask/` itself, screenshots of the states at 360, 768 and
  1440 px in light and dark (English, Korean for some), no console or CSP error, no sideways scrolling, labels, Tab order,
  a chosen file and Stop. `node scripts/e2e/ask.js --serve` only serves it, on `http://localhost:3042/ask/`.

## Sentences that are bad on a page

Not edited; for the owner. From `lab/tools/people.js` and `lab/lib/orders.js`:

- "Fix these rows, or name your columns with columns, e.g. {"order": …}; check_orders shows how the file is read." JSON
  and a tool name; the page shows its own next step instead.
- "no order column in: … Name it with columns: {"order": "<header>"}" JSON; the page offers two lists instead.
- "… 12/22/2026 09:10 AM, 09:10, or minutes)": "or minutes" says nothing to a stranger.

From `lab/lib/crewWords.js`:

- `untrusted`, `unfinished`: "check_orders lists them", "check it with check_orders": a command, on a page.
- `noStart`: "give start (e.g. 08:00)"; `day`: "give day for another": options of the command line. The page has a day
  list but no start field.
- `mapping`: "(by-demand)"; `scout` and the table: "1 (finding the way)"; `stock`: "reach truck", not explained.
- `waves`: "up to 24 pairs": pairs, for a file that is not shoes; `layout`: "three corridors" beside "aisles".
- `oneMoreLittle` with a negative saving: "An eighth picker would save 0 min" when 8 finish 11 min *later* on average.
- `nextHelps` when the next crew had a stuck try: "A sixth picker would still bring it 0 min earlier, if you want room to
  spare" (`crew.js` `limitOf` leaves `beyond` null when `up` is not ok; see `answers/stuck.json`).
- `packingUntested`: "8 packers is the most this model has".

## Read as a stranger with an order file and no patience

1. *Why seven?* The table shows 6 pickers finishing later than 5, and 8 later than 7; the tries overlap by half an hour.
   The sentence is sure, the numbers are not.
2. *Would 4 do?* Rows 1 to 4 say "not simulated", and nothing says why they could not be the answer.
3. Five hours for 1,574 pairs with seven people: is this warehouse slow, or is it me? Nothing says what a pick costs.
4. Ten assumptions, some about options the page does not have (start, day).
5. "Excel" is welcome in the text; part 1 cannot read any file it has not seen before, and says so only after the drop.
6. "Pairs", "pick trip", "reach truck": a shoe warehouse's words for someone who sells tea.
